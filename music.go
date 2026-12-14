package main

// 转发到 Mac 上的 music-agent（遥控 Music.app）。地址和密钥只存在服务器上，不发给浏览器。

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type musicConf struct {
	URL   string `json:"url"`
	Token string `json:"token"`
}

type musicProxy struct {
	mu   sync.Mutex
	conf musicConf
	path string
	cl   *http.Client
}

func newMusicProxy(path string) *musicProxy {
	p := &musicProxy{path: path, cl: &http.Client{Timeout: 40 * time.Second}}
	if b, err := os.ReadFile(path); err == nil {
		json.Unmarshal(b, &p.conf)
	}
	return p
}

func (p *musicProxy) get() musicConf {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.conf
}

func (p *musicProxy) register(mux *http.ServeMux) {
	mux.HandleFunc("/api/music/config", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			var c musicConf
			if json.NewDecoder(r.Body).Decode(&c) != nil {
				http.Error(w, "bad request", 400)
				return
			}
			c.URL = strings.TrimRight(strings.TrimSpace(c.URL), "/")
			p.mu.Lock()
			if c.Token == "" { // 留空表示不改密钥
				c.Token = p.conf.Token
			}
			p.conf = c
			os.MkdirAll(filepath.Dir(p.path), 0755)
			b, _ := json.Marshal(c)
			os.WriteFile(p.path, b, 0600)
			p.mu.Unlock()
		}
		c := p.get()
		json.NewEncoder(w).Encode(map[string]any{"url": c.URL, "configured": c.URL != "" && c.Token != ""})
	})
	fwd := func(method, path string) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			c := p.get()
			if c.URL == "" {
				http.Error(w, `{"error":"not configured"}`, http.StatusServiceUnavailable)
				return
			}
			var body io.Reader
			if method == http.MethodPost {
				b, _ := io.ReadAll(io.LimitReader(r.Body, 1<<16))
				body = bytes.NewReader(b)
			}
			q := ""
			if r.URL.RawQuery != "" {
				q = "?" + r.URL.RawQuery
			}
			req, _ := http.NewRequestWithContext(r.Context(), method, c.URL+path+q, body)
			req.Header.Set("X-Token", c.Token)
			resp, err := p.cl.Do(req)
			if err != nil {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusBadGateway)
				json.NewEncoder(w).Encode(map[string]string{"error": "Mac 连不上：" + err.Error()})
				return
			}
			defer resp.Body.Close()
			for _, h := range []string{"Content-Type", "Cache-Control"} {
				if v := resp.Header.Get(h); v != "" {
					w.Header().Set(h, v)
				}
			}
			w.WriteHeader(resp.StatusCode)
			io.Copy(w, resp.Body)
		}
	}
	mux.HandleFunc("/api/music/state", fwd(http.MethodGet, "/state"))
	mux.HandleFunc("/api/music/art", fwd(http.MethodGet, "/art"))
	mux.HandleFunc("/api/music/cmd", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "POST only", 405)
			return
		}
		fwd(http.MethodPost, "/cmd")(w, r)
	})
}
