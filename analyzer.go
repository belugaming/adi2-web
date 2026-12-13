package main

// 频谱 / 电平 / 波形：录 ADI-2 的 USB 录音通道（输出开 Loopback 时就是设备实际输出的声音），
// 只在有网页订阅时才录，没人看就停。用 arecord 读原始 PCM，省掉 CGO。

import (
	"bufio"
	"encoding/binary"
	"fmt"
	"io"
	"log"
	"math"
	"math/cmplx"
	"os/exec"
	"strings"
	"sync"
	"time"
)

var srTable = []int{44100, 48000, 88200, 96000, 176400, 192000, 352800, 384000, 705600, 768000}

type Analyzer struct {
	mu      sync.Mutex
	subs    int
	lastSub time.Time
	dev     *Device
	emit    func(map[string]any)
}

func NewAnalyzer(dev *Device, emit func(map[string]any)) *Analyzer {
	a := &Analyzer{dev: dev, emit: emit}
	go a.loop()
	return a
}

func (a *Analyzer) Sub(on bool) {
	a.mu.Lock()
	if on {
		a.subs++
	} else if a.subs > 0 {
		a.subs--
	}
	a.lastSub = time.Now()
	a.mu.Unlock()
}

func (a *Analyzer) wanted() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.subs > 0
}

func (a *Analyzer) rate() int {
	a.dev.mu.Lock()
	idx, ok := a.dev.params["12.16"]
	a.dev.mu.Unlock()
	if !ok || idx < 0 || idx >= len(srTable) {
		return 44100
	}
	return srTable[idx]
}

func (a *Analyzer) loop() {
	for {
		if !a.wanted() {
			time.Sleep(300 * time.Millisecond)
			continue
		}
		card, _, _ := findCard()
		if card < 0 {
			a.emit(map[string]any{"t": "ana", "err": "没找到 ADI-2"})
			time.Sleep(2 * time.Second)
			continue
		}
		if err := a.run(card, a.rate()); err != nil {
			a.emit(map[string]any{"t": "ana", "err": err.Error()})
			time.Sleep(2 * time.Second)
		}
	}
}

const fftN = 4096

func (a *Analyzer) run(card, sr int) error {
	// hw 设备，格式和设备一致（S32_LE 立体声），采样率跟着设备当前采样率
	cmd := exec.Command("arecord", "-q", "-D", fmt.Sprintf("hw:%d,0", card), "-f", "S32_LE", "-c", "2", "-r", fmt.Sprint(sr), "-t", "raw", "--buffer-time=200000")
	out, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	var stderr strings.Builder
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		return err
	}
	log.Printf("analyzer: capture %d Hz", sr)
	defer func() {
		cmd.Process.Kill()
		cmd.Wait()
		log.Printf("analyzer: stopped")
	}()

	r := bufio.NewReaderSize(out, 1<<16)
	hop := sr / 20 // 每秒 20 帧
	ring := make([]float64, fftN*2) // 交错的 L R
	buf := make([]byte, 8)
	win := make([]float64, fftN)
	for i := range win {
		win[i] = 0.5 - 0.5*math.Cos(2*math.Pi*float64(i)/float64(fftN-1))
	}
	bands := bandEdges(sr)
	pos, n := 0, 0
	var pkL, pkR, sqL, sqR float64
	lastCheck := time.Now()
	for {
		if _, err := io.ReadFull(r, buf); err != nil {
			msg := strings.TrimSpace(stderr.String())
			if msg == "" {
				msg = err.Error()
			}
			return fmt.Errorf("录音停止：%s", msg)
		}
		l := float64(int32(binary.LittleEndian.Uint32(buf[0:4]))) / 2147483648.0
		rr := float64(int32(binary.LittleEndian.Uint32(buf[4:8]))) / 2147483648.0
		ring[pos*2], ring[pos*2+1] = l, rr
		pos = (pos + 1) % fftN
		if v := math.Abs(l); v > pkL {
			pkL = v
		}
		if v := math.Abs(rr); v > pkR {
			pkR = v
		}
		sqL += l * l
		sqR += rr * rr
		n++
		if n < hop {
			continue
		}
		// 一帧
		x := make([]complex128, fftN)
		for i := 0; i < fftN; i++ {
			j := (pos + i) % fftN
			x[i] = complex((ring[j*2]+ring[j*2+1])*0.5*win[i], 0)
		}
		fftc(x)
		mag := make([]float64, fftN/2)
		for i := range mag {
			mag[i] = cmplx.Abs(x[i]) * 4 / fftN // Hann 修正，满幅正弦 ≈ 0 dB
		}
		bd := make([]int, len(bands)-1)
		for b := 0; b+1 < len(bands); b++ {
			lo, hi := bands[b], bands[b+1]
			if hi <= lo {
				hi = lo + 1
			}
			var p float64
			for k := lo; k < hi && k < len(mag); k++ {
				if mag[k] > p {
					p = mag[k]
				}
			}
			bd[b] = int(math.Round(db(p) * 2)) // 0.5 dB 精度
		}
		// 波形：最近 1024 个采样，降到 256 点
		wl, wr := make([]int, 256), make([]int, 256)
		for i := 0; i < 256; i++ {
			j := (pos - 1024 + i*4 + fftN) % fftN
			wl[i] = int(math.Round(ring[j*2] * 1000))
			wr[i] = int(math.Round(ring[j*2+1] * 1000))
		}
		a.emit(map[string]any{"t": "ana", "sr": sr,
			"b": bd, "pk": []float64{r1(db(pkL)), r1(db(pkR))},
			"rms": []float64{r1(db(math.Sqrt(sqL / float64(n)))), r1(db(math.Sqrt(sqR / float64(n))))},
			"wl": wl, "wr": wr})
		pkL, pkR, sqL, sqR, n = 0, 0, 0, 0, 0
		if time.Since(lastCheck) > time.Second {
			lastCheck = time.Now()
			if !a.wanted() || a.rate() != sr {
				return nil // 没人看了，或者采样率变了：停下，loop 会按新采样率重开
			}
		}
	}
}

// 1/6 倍频程，20 Hz – 20 kHz，返回每段的 FFT bin 边界
func bandEdges(sr int) []int {
	var e []int
	for f := 20.0; f <= 20000*1.13; f *= math.Pow(2, 1.0/6) {
		e = append(e, int(math.Round(f*fftN/float64(sr))))
	}
	return e
}

func db(v float64) float64 {
	d := 20 * math.Log10(v+1e-12)
	if d < -120 {
		d = -120
	}
	return d
}

func r1(v float64) float64 { return math.Round(v*10) / 10 }

func fftc(a []complex128) {
	n := len(a)
	for i, j := 1, 0; i < n; i++ {
		bit := n >> 1
		for ; j&bit != 0; bit >>= 1 {
			j ^= bit
		}
		j ^= bit
		if i < j {
			a[i], a[j] = a[j], a[i]
		}
	}
	for l := 2; l <= n; l <<= 1 {
		w := cmplx.Exp(complex(0, -2*math.Pi/float64(l)))
		for i := 0; i < n; i += l {
			wk := complex(1, 0)
			for k := 0; k < l/2; k++ {
				u, v := a[i+k], a[i+k+l/2]*wk
				a[i+k], a[i+k+l/2] = u+v, u-v
				wk *= w
			}
		}
	}
}
