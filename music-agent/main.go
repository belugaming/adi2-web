// music-agent：在 Mac 上用 JXA 控制 Music.app，给 adi2-web 当遥控后端。
// 以 LaunchAgent 方式运行在登录用户的图形会话里（控制 Music 需要）。
package main

import (
	"crypto/subtle"
	"encoding/json"
	"flag"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

var version = "dev"

// JXA 脚本：run(argv) 第一个参数是命令，第二个是 JSON 参数，返回 JSON 字符串
const jxa = `
function run(argv) {
  const cmd = argv[0], arg = argv[1] ? JSON.parse(argv[1]) : {};
  const m = Application('Music');
  const J = JSON.stringify;
  const safe = (f, d) => { try { return f(); } catch (e) { return d; } };
  if (cmd === 'state') {
    if (!m.running()) return J({ running: false });
    let t = null;
    try {
      const c = m.currentTrack;
      t = { name: c.name(), artist: c.artist(), album: c.album(), duration: c.duration(), id: c.persistentID(),
            arts: safe(() => c.artworks.length, 0) };
    } catch (e) {}
    return J({ running: true, state: m.playerState(), pos: safe(() => m.playerPosition(), 0), vol: m.soundVolume(),
      shuffle: safe(() => m.shuffleEnabled(), false), repeat: safe(() => m.songRepeat(), 'off'), track: t,
      devices: safe(() => m.airplayDevices().map(d => ({ name: d.name(), kind: d.kind(), avail: d.available() })), []) });
  }
  if (!m.running()) { m.activate(); delay(2); }
  const lib = m.libraryPlaylists[0];
  switch (cmd) {
    case 'playpause': m.playpause(); break;
    case 'play': m.play(); break;
    case 'pause': m.pause(); break;
    case 'next': m.nextTrack(); break;
    case 'prev': m.backTrack(); break;
    case 'volume': m.soundVolume = Math.max(0, Math.min(100, arg.v | 0)); break;
    case 'seek': m.playerPosition = +arg.v; break;
    case 'shuffle': m.shuffleEnabled = !!arg.v; break;
    case 'repeat': m.songRepeat = arg.v; break;
    case 'playlists':
      return J(m.userPlaylists().filter(p => safe(() => !p.smart(), true) || true).map(p => ({ name: p.name(), id: p.persistentID(), n: safe(() => p.tracks.length, 0) })));
    case 'search': {
      const r = m.search(lib, { for: arg.q }) || [];
      return J(r.slice(0, 60).map(t => ({ name: t.name(), artist: t.artist(), album: t.album(), duration: t.duration(), id: t.persistentID() })));
    }
    case 'playTrack': m.play(lib.tracks.whose({ persistentID: arg.id })[0]); break;
    case 'playPlaylist': m.play(m.userPlaylists.whose({ persistentID: arg.id })[0]); break;
    case 'playAlbum': { // 用一个专用播放列表按曲序放整张专辑；任何一步失败就只放点的那首
      let step = 'find track';
      const pick = lib.tracks.whose({ persistentID: arg.id })();
      try {
        const name = 'Web Remote';
        step = 'playlist';
        let pl = m.userPlaylists.whose({ name: name })();
        pl = pl.length ? pl[0] : m.make({ new: 'userPlaylist', withProperties: { name: name } });
        step = 'clear';
        const old = pl.tracks();
        for (let i = old.length - 1; i >= 0; i--) old[i].delete();
        step = 'album tracks';
        let list = lib.tracks.whose({ album: arg.album })();
        if (arg.artist && list.length > 1) {
          const same = list.filter(t => safe(() => t.artist(), '') === arg.artist || safe(() => t.albumArtist(), '') === arg.artist);
          if (same.length) list = same;
        }
        if (!list.length) throw new Error('album not found');
        step = 'sort';
        list.sort((a, b) => (safe(() => a.discNumber(), 0) - safe(() => b.discNumber(), 0)) || (safe(() => a.trackNumber(), 0) - safe(() => b.trackNumber(), 0)));
        step = 'fill';
        list.forEach(t => t.duplicate({ to: pl }));
        step = 'play';
        const ids = pl.tracks.persistentID();
        const idx = Math.max(0, ids.indexOf(arg.id));
        // 直接 play 某一首（尤其是 Apple Music 云端曲目）不生效，play 播放列表可以：先放列表再跳到那一首
        m.shuffleEnabled = false;
        m.play(pl);
        for (let i = 0; i < idx; i++) { delay(0.3); m.nextTrack(); }
        delay(0.8);
        if (m.playerState() !== 'playing') m.play();
      } catch (e) {
        if (!pick.length) return J({ error: 'track not found' });
        m.play(pick[0]);
        return J({ ok: true, fallback: step + ': ' + e.message });
      }
      break;
    }
    default: return J({ error: 'unknown command' });
  }
  return J({ ok: true });
}`

// AirPlay 输出：JXA 读写 current AirPlay devices 有 bug（-10001），用 AppleScript
const airplayGet = `tell application "Music"
  if not running then return ""
  set AppleScript's text item delimiters to linefeed
  return (name of every AirPlay device whose selected is true) as text
end tell`

const airplaySet = `on run argv
  tell application "Music"
    set devs to {}
    repeat with n in argv
      set end of devs to (first AirPlay device whose name is (n as text))
    end repeat
    set current AirPlay devices to devs
  end tell
  return "ok"
end run`

// 封面：JXA 拿不到原始数据，用 AppleScript 写到临时文件
const artScript = `
on run argv
  set p to item 1 of argv
  tell application "Music"
    if (count of artworks of current track) is 0 then return "none"
    set d to raw data of artwork 1 of current track
  end tell
  set f to open for access (POSIX file p) with write permission
  set eof f to 0
  write d to f
  close access f
  return "ok"
end run`

func osa(lang, script string, args ...string) ([]byte, error) {
	a := []string{}
	if lang != "" {
		a = append(a, "-l", lang)
	}
	a = append(a, "-e", script)
	a = append(a, args...)
	cmd := exec.Command("/usr/bin/osascript", a...)
	out, err := cmd.Output()
	if ee, ok := err.(*exec.ExitError); ok {
		log.Printf("osascript: %s", strings.TrimSpace(string(ee.Stderr)))
	}
	return out, err
}

type agent struct {
	mu      sync.Mutex
	state   json.RawMessage
	stateAt time.Time
	artID   string
	art     []byte
	token   string
}

func (a *agent) run(cmd string, arg any) (json.RawMessage, error) {
	b, _ := json.Marshal(arg)
	out, err := osa("JavaScript", jxa, cmd, string(b))
	if err != nil {
		return nil, err
	}
	return json.RawMessage(strings.TrimSpace(string(out))), nil
}

func (a *agent) getState() (json.RawMessage, error) {
	a.mu.Lock()
	if time.Since(a.stateAt) < 700*time.Millisecond && a.state != nil {
		s := a.state
		a.mu.Unlock()
		return s, nil
	}
	a.mu.Unlock()
	s, err := a.run("state", nil)
	if err != nil {
		return nil, err
	}
	var m map[string]any
	if json.Unmarshal(s, &m) == nil && m["running"] == true {
		names := []string{}
		if out, err := osa("", airplayGet); err == nil {
			for _, n := range strings.Split(strings.TrimSpace(string(out)), "\n") {
				if n = strings.TrimSpace(n); n != "" {
					names = append(names, n)
				}
			}
		}
		m["airplay"] = names
		s, _ = json.Marshal(m)
	}
	a.mu.Lock()
	a.state, a.stateAt = s, time.Now()
	a.mu.Unlock()
	return s, nil
}

func (a *agent) artwork(id string) []byte {
	a.mu.Lock()
	if id != "" && id == a.artID {
		b := a.art
		a.mu.Unlock()
		return b
	}
	a.mu.Unlock()
	tmp := filepath.Join(os.TempDir(), "music-agent-art")
	out, err := osa("", artScript, tmp)
	var b []byte
	if err == nil && strings.TrimSpace(string(out)) == "ok" {
		b, _ = os.ReadFile(tmp)
	}
	a.mu.Lock()
	a.artID, a.art = id, b
	a.mu.Unlock()
	return b
}

func (a *agent) auth(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Token")), []byte(a.token)) != 1 {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		h(w, r)
	}
}

func writeJSON(w http.ResponseWriter, b json.RawMessage, err error) {
	if err != nil {
		w.WriteHeader(http.StatusBadGateway)
		json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write(b)
}

func main() {
	listen := flag.String("listen", ":8203", "listen address")
	tokenFile := flag.String("token-file", "", "file holding the shared token")
	showVer := flag.Bool("version", false, "print version")
	flag.Parse()
	if *showVer {
		println("music-agent", version)
		return
	}
	tok, err := os.ReadFile(*tokenFile)
	if err != nil || len(strings.TrimSpace(string(tok))) < 16 {
		log.Fatalf("need a token file with at least 16 characters: %v", err)
	}
	a := &agent{token: strings.TrimSpace(string(tok))}

	mux := http.NewServeMux()
	mux.HandleFunc("/state", a.auth(func(w http.ResponseWriter, r *http.Request) {
		s, err := a.getState()
		writeJSON(w, s, err)
	}))
	mux.HandleFunc("/art", a.auth(func(w http.ResponseWriter, r *http.Request) {
		b := a.artwork(r.URL.Query().Get("id"))
		if len(b) == 0 {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", http.DetectContentType(b))
		w.Header().Set("Cache-Control", "max-age=3600")
		w.Write(b)
	}))
	mux.HandleFunc("/cmd", a.auth(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Cmd string          `json:"cmd"`
			Arg json.RawMessage `json:"arg"`
		}
		if r.Method != http.MethodPost || json.NewDecoder(r.Body).Decode(&req) != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		var arg any
		if len(req.Arg) > 0 {
			json.Unmarshal(req.Arg, &arg)
		}
		var res json.RawMessage
		var err error
		if req.Cmd == "airplay" {
			var x struct{ Names []string `json:"names"` }
			json.Unmarshal(req.Arg, &x)
			_, err = osa("", airplaySet, x.Names...)
			res = json.RawMessage(`{"ok":true}`)
		} else {
			res, err = a.run(req.Cmd, arg)
			if err != nil {
				log.Printf("command %q failed", req.Cmd)
			} else if strings.Contains(string(res), `"fallback"`) {
				log.Printf("command %q fell back: %s", req.Cmd, res)
			}
		}
		a.mu.Lock()
		a.stateAt = time.Time{} // 下次读状态时刷新
		a.mu.Unlock()
		writeJSON(w, res, err)
	}))
	log.Printf("music-agent %s listening on %s", version, *listen)
	log.Fatal(http.ListenAndServe(*listen, mux))
}
