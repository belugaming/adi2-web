package main

import (
	"context"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

//go:embed web
var webFS embed.FS

// 网页端自己的设置（对应 ADI-2 Remote 的 Settings 窗口），存在 R2S 上，所有浏览器共用
type Settings struct {
	SwitchPage   bool            `json:"switchPage"`
	DisableWheel bool            `json:"disableWheel"`
	LimitRise    bool            `json:"limitRise"`
	StoreFileEQ  bool            `json:"storeFileEQ"`
	Recall       map[string]int  `json:"recall"` // 输出地址 → 音量（0.1 dB）
	Max          map[string]int  `json:"max"`
	Link         map[string]bool `json:"link"`
}

func defaultSettings() Settings {
	return Settings{
		Recall: map[string]int{"3": -300, "6": -300, "9": -300},
		Max:    map[string]int{"3": 60, "6": 60, "9": 60},
		Link:   map[string]bool{},
	}
}

type Hub struct {
	mu       sync.Mutex
	clients  map[*websocket.Conn]chan []byte
	anaSubs  map[*websocket.Conn]bool
	settings Settings
	path     string
}

func (h *Hub) broadcast(ev map[string]any) {
	b, _ := json.Marshal(ev)
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, ch := range h.clients {
		select {
		case ch <- b:
		default: // 慢客户端丢消息，下次全量同步会补上
		}
	}
}

// 频谱数据只发给订阅了的客户端；跟不上就丢帧
func (h *Hub) sendAna(ev map[string]any) {
	b, _ := json.Marshal(ev)
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.anaSubs {
		select {
		case h.clients[c] <- b:
		default:
		}
	}
}

func (h *Hub) loadSettings() {
	h.settings = defaultSettings()
	if b, err := os.ReadFile(h.path); err == nil {
		json.Unmarshal(b, &h.settings)
	}
	if h.settings.Link == nil {
		h.settings.Link = map[string]bool{}
	}
}

func (h *Hub) saveSettings() {
	os.MkdirAll(filepath.Dir(h.path), 0755)
	b, _ := json.MarshalIndent(h.settings, "", "  ")
	os.WriteFile(h.path, b, 0644)
}

type inMsg struct {
	T      string          `json:"t"`
	P      [][3]int        `json:"p"`    // set: [[addr, idx, val], ...]
	B      []int           `json:"b"`    // req: 命令 3/4 的数据
	Cmd    int             `json:"cmd"`  // req
	Kind   string          `json:"kind"` // name
	N      int             `json:"n"`
	S      string          `json:"s"`
	Dual   bool            `json:"dual"`
	Params map[string]int  `json:"params"`
	Set    json.RawMessage `json:"settings"`
	On     bool            `json:"on"`
}

var version = "dev"

func main() {
	showVer := flag.Bool("version", false, "print version")
	addr := flag.String("listen", ":8202", "listen address")
	cfg := flag.String("settings", "/var/lib/adi2-web/settings.json", "settings file")
	flag.Parse()
	if *showVer {
		fmt.Println("adi2-web", version)
		return
	}

	h := &Hub{clients: map[*websocket.Conn]chan []byte{}, anaSubs: map[*websocket.Conn]bool{}, path: *cfg}
	h.loadSettings()
	dev := NewDevice(h.broadcast)
	ana := NewAnalyzer(dev, h.sendAna)

	sub, _ := fs.Sub(webFS, "web")
	mux := http.NewServeMux()
	mux.Handle("/", staticHandler(sub))
	newMusicProxy(filepath.Join(filepath.Dir(*cfg), "music.json")).register(mux)
	mux.HandleFunc("/ws", func(w http.ResponseWriter, r *http.Request) {
		c, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
		if err != nil {
			return
		}
		c.SetReadLimit(1 << 20)
		ch := make(chan []byte, 256)
		h.mu.Lock()
		h.clients[c] = ch
		st := h.settings
		h.mu.Unlock()
		ctx, cancel := context.WithCancel(r.Context())
		defer func() {
			cancel()
			h.mu.Lock()
			if h.anaSubs[c] {
				delete(h.anaSubs, c)
				ana.Sub(false)
			}
			delete(h.clients, c)
			h.mu.Unlock()
			c.CloseNow()
		}()
		snap := dev.Snapshot()
		snap["settings"] = st
		b, _ := json.Marshal(snap)
		ch <- b
		go func() {
			for {
				select {
				case <-ctx.Done():
					return
				case m := <-ch:
					wctx, wc := context.WithTimeout(ctx, 5*time.Second)
					err := c.Write(wctx, websocket.MessageText, m)
					wc()
					if err != nil {
						cancel()
						return
					}
				}
			}
		}()
		for {
			_, data, err := c.Read(ctx)
			if err != nil {
				return
			}
			var m inMsg
			if json.Unmarshal(data, &m) != nil {
				continue
			}
			switch m.T {
			case "set":
				var ps []Param
				h.mu.Lock()
				max := h.settings.Max
				h.mu.Unlock()
				for _, p := range m.P {
					// 音量上限在服务端也卡一次，防止误操作
					if p[1] == 12 && (p[0] == 3 || p[0] == 6 || p[0] == 9) {
						if lim, ok := max[itoa(p[0])]; ok && p[2] > lim {
							p[2] = lim
						}
					}
					ps = append(ps, Param{p[0], p[1], p[2]})
				}
				dev.Set(ps)
			case "req": // 只放行请求类命令：3 = 读取，4 = 预设读写/出厂
				if m.Cmd == 3 || m.Cmd == 4 {
					bs := make([]byte, len(m.B))
					for i, v := range m.B {
						bs[i] = byte(v & 0x7f)
					}
					dev.send(byte(m.Cmd), bs)
					if m.Cmd == 4 {
						go func() { time.Sleep(600 * time.Millisecond); dev.RequestAll() }()
					}
				}
			case "reqPreset":
				dev.RequestPreset(m.N)
			case "ana":
				h.mu.Lock()
				if m.On != h.anaSubs[c] {
					if m.On {
						h.anaSubs[c] = true
					} else {
						delete(h.anaSubs, c)
					}
					ana.Sub(m.On)
				}
				h.mu.Unlock()
			case "refresh":
				dev.RequestAll()
			case "name":
				dev.SetName(m.Kind, m.N, m.S)
			case "storePreset":
				if m.N >= 1 && m.N <= 20 {
					go dev.StorePreset(m.N, m.Dual, m.Params)
				}
			case "settings":
				var s Settings
				if json.Unmarshal(m.Set, &s) == nil {
					if s.Link == nil {
						s.Link = map[string]bool{}
					}
					h.mu.Lock()
					h.settings = s
					h.saveSettings()
					h.mu.Unlock()
					h.broadcast(map[string]any{"t": "settings", "settings": s})
				}
			}
		}
	})
	log.Printf("adi2-web %s listening on %s", version, *addr)
	log.Fatal(http.ListenAndServe(*addr, mux))
}

func itoa(i int) string {
	b, _ := json.Marshal(i)
	return string(b)
}

// staticHandler 给内嵌的网页文件加上内容指纹（ETag）并要求浏览器每次确认，
// 这样升级后不会继续用缓存里的旧脚本（iOS 主屏幕 Web App 尤其容易这样）。
func staticHandler(sub fs.FS) http.Handler {
	etags := map[string]string{}
	fs.WalkDir(sub, ".", func(p string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			if b, err := fs.ReadFile(sub, p); err == nil {
				sum := sha256.Sum256(b)
				etags["/"+p] = `"` + hex.EncodeToString(sum[:8]) + `"`
			}
		}
		return nil
	})
	fsrv := http.FileServer(http.FS(sub))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if strings.HasSuffix(p, "/") {
			p += "index.html"
		}
		w.Header().Set("Cache-Control", "no-cache")
		if tag, ok := etags[p]; ok {
			w.Header().Set("ETag", tag)
			if r.Header.Get("If-None-Match") == tag {
				w.WriteHeader(http.StatusNotModified)
				return
			}
		}
		fsrv.ServeHTTP(w, r)
	})
}
