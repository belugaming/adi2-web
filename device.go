package main

// 通过 ALSA rawmidi 和 RME ADI-2 系列通信，协议见 ref/proto/MIDITable_ADI-2_261030.ods。

import (
	"bufio"
	"fmt"
	"log"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	cmdToRemote  = 0x01
	cmdToDevice  = 0x02
	cmdRequest   = 0x03
	cmdPreset    = 0x04
	cmdNameToRem = 0x05
	cmdNameToDev = 0x06
	cmdStatus    = 0x07
)

var vendor = []byte{0x00, 0x20, 0x0d}

// EQ 地址（1,2,4,5,7,8,10,11,13,14）里的频率参数，传输时可能带 ×10 标志
var freqIdx = map[int]bool{5: true, 8: true, 11: true, 14: true, 18: true, 22: true, 25: true}

func isEQAddr(a int) bool {
	switch a {
	case 1, 2, 4, 5, 7, 8, 10, 11, 13, 14:
		return true
	}
	return false
}

type Param struct{ Addr, Idx, Val int }

func (p Param) Key() string { return fmt.Sprintf("%d.%d", p.Addr, p.Idx) }

func encodeParam(p Param) []byte {
	if p.Addr == 12 {
		v := p.Val & 0x7ff
		return []byte{byte(12<<3 | (p.Idx>>3)&7), byte((p.Idx&7)<<4 | (v>>7)&0xf), byte(v & 0x7f)}
	}
	b1 := byte(p.Addr<<3 | (p.Idx>>2)&7)
	b2 := byte((p.Idx & 3) << 5)
	v := p.Val
	if isEQAddr(p.Addr) && freqIdx[p.Idx] && v > 2047 {
		f := (v + 5) / 10
		return []byte{b1, b2 | 0x10 | byte((f>>7)&0xf), byte(f & 0x7f)}
	}
	u := v & 0xfff
	return []byte{b1, b2 | byte((u>>7)&0x1f), byte(u & 0x7f)}
}

func decodeParam(b []byte) Param {
	addr := int(b[0]>>3) & 0xf
	if addr == 12 {
		idx := int(b[0]&7)<<3 | int(b[1]>>4)&7
		return Param{addr, idx, int(b[1]&0xf)<<7 | int(b[2])}
	}
	idx := int(b[0]&7)<<2 | int(b[1]>>5)&3
	if isEQAddr(addr) && freqIdx[idx] {
		v := int(b[1]&0xf)<<7 | int(b[2])
		if b[1]&0x10 != 0 {
			v *= 10
		}
		return Param{addr, idx, v}
	}
	v := int(b[1]&0x1f)<<7 | int(b[2])
	if v >= 2048 {
		v -= 4096
	}
	return Param{addr, idx, v}
}

type Preset struct {
	Empty  bool           `json:"empty"`
	Params map[string]int `json:"p"`
}

type Device struct {
	mu        sync.Mutex
	wmu       sync.Mutex
	f         *os.File
	id        byte
	name      string
	conn      string // connected / no response / disconnected
	params    map[string]int
	eqNames   [20]string
	setupName [9]string
	presets   [20]*Preset
	curPreset int // 正在接收的 EQ 预设（0 起），-1 表示没有
	status    []int
	lastRx    time.Time
	gotAll    bool

	pmu     sync.Mutex
	pending map[string]Param

	onEvent func(ev map[string]any)
}

func NewDevice(onEvent func(map[string]any)) *Device {
	d := &Device{params: map[string]int{}, conn: "disconnected", curPreset: -1, pending: map[string]Param{}, onEvent: onEvent}
	go d.loop()
	go d.flusher()
	return d
}

var cardRe = regexp.MustCompile(`^\s*(\d+)\s+\[[^\]]*\]:\s*USB-Audio - (.*)$`)

func findCard() (int, string, byte) {
	f, err := os.Open("/proc/asound/cards")
	if err != nil {
		return -1, "", 0
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		m := cardRe.FindStringSubmatch(sc.Text())
		if m == nil || !strings.Contains(m[2], "ADI-2") {
			continue
		}
		n, _ := strconv.Atoi(m[1])
		name := strings.TrimSpace(m[2])
		id := byte(0x71)
		switch {
		case strings.Contains(name, "ADI-2/4"):
			id = 0x73
		case strings.Contains(name, "Pro"):
			id = 0x72
		}
		return n, name, id
	}
	return -1, "", 0
}

func (d *Device) setConn(s string) {
	d.mu.Lock()
	changed := d.conn != s
	d.conn = s
	name := d.name
	d.mu.Unlock()
	if changed {
		log.Printf("device %s: %s", name, s)
		d.onEvent(map[string]any{"t": "conn", "conn": s, "name": name})
	}
}

func (d *Device) loop() {
	for {
		card, name, id := findCard()
		if card < 0 {
			d.setConn("disconnected")
			time.Sleep(2 * time.Second)
			continue
		}
		f, err := os.OpenFile(fmt.Sprintf("/dev/snd/midiC%dD0", card), os.O_RDWR, 0)
		if err != nil {
			log.Printf("open midi: %v", err)
			time.Sleep(2 * time.Second)
			continue
		}
		d.mu.Lock()
		d.f, d.id, d.name, d.gotAll = f, id, name, false
		d.lastRx = time.Time{}
		d.mu.Unlock()
		d.setConn("no response")
		d.RequestAll()
		done := make(chan struct{})
		go d.watchdog(done)
		d.reader(f)
		close(done)
		d.mu.Lock()
		d.f = nil
		d.mu.Unlock()
		f.Close()
		d.setConn("disconnected")
		time.Sleep(time.Second)
	}
}

// 没收到任何东西时反复请求全部设置；状态消息每秒一次，超过 3 秒没动静就算 no response。
func (d *Device) watchdog(done chan struct{}) {
	t := time.NewTicker(time.Second)
	defer t.Stop()
	var lastReq time.Time
	for {
		select {
		case <-done:
			return
		case <-t.C:
		}
		d.mu.Lock()
		silent := time.Since(d.lastRx) > 3*time.Second
		d.mu.Unlock()
		if silent {
			d.setConn("no response")
			if time.Since(lastReq) > 3*time.Second {
				lastReq = time.Now()
				d.RequestAll()
			}
		}
	}
}

func (d *Device) RequestAll() {
	d.send(cmdRequest, []byte{0x09})
	go func() {
		time.Sleep(400 * time.Millisecond)
		for n := 1; n <= 20; n++ {
			d.RequestPreset(n)
			time.Sleep(60 * time.Millisecond)
		}
	}()
}

func (d *Device) RequestPreset(n int) { d.send(cmdRequest, []byte{byte(0x09 + n)}) }

func (d *Device) send(cmd byte, payload []byte) error {
	d.mu.Lock()
	f, id := d.f, d.id
	d.mu.Unlock()
	if f == nil {
		return fmt.Errorf("no device")
	}
	msg := append([]byte{0xf0}, vendor...)
	msg = append(msg, id, cmd)
	msg = append(msg, payload...)
	msg = append(msg, 0xf7)
	d.wmu.Lock()
	defer d.wmu.Unlock()
	_, err := f.Write(msg)
	return err
}

func (d *Device) reader(f *os.File) {
	buf := make([]byte, 4096)
	var msg []byte
	in := false
	for {
		n, err := f.Read(buf)
		if err != nil {
			log.Printf("midi read: %v", err)
			return
		}
		for _, b := range buf[:n] {
			switch {
			case b == 0xf0:
				msg, in = msg[:0], true
			case b == 0xf7:
				if in {
					d.handle(msg)
				}
				in = false
			case b >= 0xf8: // realtime
			case b&0x80 != 0:
				in = false
			case in && len(msg) < 512:
				msg = append(msg, b)
			}
		}
	}
}

func (d *Device) handle(m []byte) {
	if len(m) < 5 || m[0] != 0 || m[1] != 0x20 || m[2] != 0x0d {
		return
	}
	d.mu.Lock()
	if m[3] != d.id {
		d.mu.Unlock()
		return
	}
	d.lastRx = time.Now()
	d.mu.Unlock()
	d.setConn("connected")
	body := m[5:]
	switch m[4] {
	case cmdToRemote:
		d.handleParams(body)
	case cmdNameToRem:
		if len(body) < 1 {
			return
		}
		nr := int(body[0])
		var sb []byte
		for _, c := range body[1:] {
			if c == 0 {
				break
			}
			sb = append(sb, c)
		}
		s := strings.TrimSpace(string(sb))
		d.mu.Lock()
		kind := ""
		switch {
		case nr >= 1 && nr <= 20:
			d.eqNames[nr-1], kind = s, "eq"
		case nr >= 0x21 && nr <= 0x29:
			nr -= 0x20
			d.setupName[nr-1], kind = s, "setup"
		}
		d.mu.Unlock()
		if kind != "" {
			d.onEvent(map[string]any{"t": "name", "kind": kind, "n": nr, "s": s})
		}
	case cmdStatus:
		st := make([]int, len(body))
		for i, b := range body {
			st[i] = int(b)
		}
		d.mu.Lock()
		same := fmt.Sprint(st) == fmt.Sprint(d.status)
		d.status = st
		d.mu.Unlock()
		if !same {
			d.onEvent(map[string]any{"t": "status", "b": st})
		}
	}
}

func (d *Device) handleParams(body []byte) {
	changed := map[string]int{}
	for i := 0; i+2 < len(body); i += 3 {
		p := decodeParam(body[i : i+3])
		if p.Addr == 13 || p.Addr == 14 {
			d.mu.Lock()
			if p.Addr == 13 && p.Idx == 1 { // EQ-Preset-Flags（文档写 2，实测是 1）：开始一个预设
				n := (p.Val >> 4) & 0x1f
				if n < 20 {
					d.curPreset = n
					d.presets[n] = &Preset{Empty: p.Val&0xf == 0xf, Params: map[string]int{"13.1": p.Val}}
					pr := d.presets[n]
					d.mu.Unlock()
					d.emitPreset(n, pr)
					continue
				}
			}
			if d.curPreset >= 0 && d.presets[d.curPreset] != nil {
				pr := d.presets[d.curPreset]
				pr.Params[p.Key()] = p.Val
				n := d.curPreset
				d.mu.Unlock()
				d.emitPreset(n, pr)
				continue
			}
			d.mu.Unlock()
			continue
		}
		d.mu.Lock()
		d.params[p.Key()] = p.Val
		d.mu.Unlock()
		changed[p.Key()] = p.Val
	}
	if len(changed) > 0 {
		d.onEvent(map[string]any{"t": "params", "p": changed})
	}
}

// 预设数据是一条条来的，合并成一次推送，避免刷屏
var presetTimers = map[int]*time.Timer{}
var presetTimersMu sync.Mutex

func (d *Device) emitPreset(n int, pr *Preset) {
	presetTimersMu.Lock()
	defer presetTimersMu.Unlock()
	if t, ok := presetTimers[n]; ok {
		t.Stop()
	}
	presetTimers[n] = time.AfterFunc(120*time.Millisecond, func() {
		d.mu.Lock()
		cp := map[string]int{}
		for k, v := range pr.Params {
			cp[k] = v
		}
		empty := pr.Empty
		d.mu.Unlock()
		d.onEvent(map[string]any{"t": "preset", "n": n + 1, "empty": empty, "p": cp})
	})
}

// Set 把参数放进待发队列，25ms 内同一参数只发最后一个值（拖旋钮时不会塞爆 MIDI）
func (d *Device) Set(ps []Param) {
	d.pmu.Lock()
	for _, p := range ps {
		d.pending[p.Key()] = p
	}
	d.pmu.Unlock()
	changed := map[string]int{}
	d.mu.Lock()
	for _, p := range ps {
		if p.Addr == 12 && p.Idx == 63 { // Do Toggle：命令，不是状态
			continue
		}
		d.params[p.Key()] = p.Val
		changed[p.Key()] = p.Val
	}
	d.mu.Unlock()
	if len(changed) > 0 {
		d.onEvent(map[string]any{"t": "params", "p": changed})
	}
}

func (d *Device) flusher() {
	t := time.NewTicker(25 * time.Millisecond)
	for range t.C {
		d.pmu.Lock()
		if len(d.pending) == 0 {
			d.pmu.Unlock()
			continue
		}
		var list []Param
		for _, p := range d.pending {
			list = append(list, p)
		}
		d.pending = map[string]Param{}
		d.pmu.Unlock()
		d.sendParams(list)
	}
}

func (d *Device) sendParams(list []Param) {
	for len(list) > 0 {
		n := len(list)
		if n > 80 {
			n = 80
		}
		var pl []byte
		for _, p := range list[:n] {
			pl = append(pl, encodeParam(p)...)
		}
		if err := d.send(cmdToDevice, pl); err != nil {
			log.Printf("send: %v", err)
		}
		list = list[n:]
	}
}

// StorePreset 把一组 13/14 地址参数写进第 n 个 EQ 预设（1 起）
func (d *Device) StorePreset(n int, dual bool, params map[string]int) {
	var list []Param
	for k, v := range params {
		var a, i int
		fmt.Sscanf(k, "%d.%d", &a, &i)
		if (a != 13 && a != 14) || (a == 13 && i == 1) {
			continue
		}
		list = append(list, Param{a, i, v})
	}
	d.sendParams(list)
	flag := (n - 1) << 4
	if dual {
		flag |= 1
	}
	time.Sleep(30 * time.Millisecond)
	d.sendParams([]Param{{13, 1, flag}})
	time.Sleep(150 * time.Millisecond)
	d.RequestPreset(n)
}

func (d *Device) SetName(kind string, n int, s string) {
	if len(s) > 14 {
		s = s[:14]
	}
	nr := n
	if kind == "setup" {
		nr = 0x20 + n
	}
	clean := make([]byte, 0, 16)
	for _, c := range []byte(fmt.Sprintf("%14s", s)) {
		if c < 0x20 || c > 0x7e {
			c = ' '
		}
		clean = append(clean, c)
	}
	pl := append([]byte{byte(nr)}, clean...)
	pl = append(pl, 0, 0)
	d.send(cmdNameToDev, pl)
	d.mu.Lock()
	if kind == "eq" && n >= 1 && n <= 20 {
		d.eqNames[n-1] = strings.TrimSpace(s)
	} else if kind == "setup" && n >= 1 && n <= 9 {
		d.setupName[n-1] = strings.TrimSpace(s)
	}
	d.mu.Unlock()
	d.onEvent(map[string]any{"t": "name", "kind": kind, "n": n, "s": strings.TrimSpace(s)})
}

func (d *Device) Snapshot() map[string]any {
	d.mu.Lock()
	defer d.mu.Unlock()
	p := map[string]int{}
	for k, v := range d.params {
		p[k] = v
	}
	presets := map[string]any{}
	for i, pr := range d.presets {
		if pr == nil {
			continue
		}
		cp := map[string]int{}
		for k, v := range pr.Params {
			cp[k] = v
		}
		presets[strconv.Itoa(i+1)] = map[string]any{"empty": pr.Empty, "p": cp}
	}
	return map[string]any{
		"t": "full", "conn": d.conn, "name": d.name, "id": d.id, "p": p,
		"eqNames": d.eqNames, "setupNames": d.setupName, "presets": presets, "status": d.status,
	}
}
