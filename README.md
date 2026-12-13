# ADI-2 Web Remote

在浏览器里控制 RME ADI-2 DAC / ADI-2 Pro / ADI-2/4 Pro 的网页遥控器。把 RME 用 USB 接到一台 Linux 小机器上（比如 NanoPi R2S、树莓派），家里的手机和电脑打开网页就能调。

功能基本对应 RME 官方的 ADI-2 Remote：

- **输出通道**（Line / Phones / IEM）：音量、输入源、Ref Level、平衡、Mute / Dim / Lock、Recall、Link
- **5 段参数 EQ + Bass/Treble**，带实时曲线；Dual EQ 左右分开调；选择和保存 EQ 预设
- **Advanced**：Width、Crossfeed、DA Filter、Mono、极性、M/S、DC 保护、De-Emphasis、Loopback
- **Loudness**
- **EQ 预设编辑**：20 个预设，改名、Listen 试听、Store 写回设备、复制粘贴、导入导出文件
- **Device**：Mute Line、自动待机、DSD、时钟、按键重映射、显示设置、Lock UI、9 个 Setup 的读写和改名
- **状态总览**（State Overview）：输入锁定和采样率、各输出状态
- **接口面板图**：前后面板示意，正在用的输入 / 输出接口会亮，并标出采样率、参考电平、是否被静音
- **信号流程图**：输入 → EQ → Bass/Treble → Loudness → Crossfeed → 声像 → 音量 → DA 滤波器 → 输出级，实时显示哪一环在起作用、哪一环因为高采样率或 DSD 被跳过
- **DA 滤波器图**：6 种滤波器的频率响应和冲激响应（按 RME 手册实测图建模、按当前采样率计算），点一下就能切换
- **频谱分析 / 瀑布图 / 示波器 / 电平表**：R2S 录下 ADI-2 的 Loopback 信号（设备实际输出的声音，CD 光纤输入也算）实时分析；只有打开页面时才录，CPU 占用约 8%（R2S）。输出页的音量卡里也有实时电平
- **中文说明**：每个设置旁边的 ⓘ，依据 RME 用户手册整理
- 设置：Recall 音量、每个输出的最大音量（服务端强制）、限制音量上升速度、自动切到正在输出的通道
- 整套设置和 EQ 预设可以存成文件、再载入
- 手机和电脑都能用，可以添加到手机主屏幕当 App 用；多台设备同时打开会实时同步

## 安装

需要：Linux + systemd、alsa-utils（arecord，频谱用），ADI-2 用 USB 接在这台机器上，RME 菜单里打开 **MIDI Control**（ADI-2 DAC 在 Setup → Remap Keys/Diag 里；Pro 系列在 Device Mode 里）。固件要够新（ADI-2 DAC：FPGA 81 / DSP 61 或更高）。

```bash
curl -fsSL https://raw.githubusercontent.com/belugaming/adi2-web/main/install.sh | sudo sh
```

装好后打开 `http://<这台机器的 IP>:8202`。

- 换端口：`curl -fsSL https://raw.githubusercontent.com/belugaming/adi2-web/main/install.sh | sudo PORT=9000 sh`
- 国内下载慢：在 `sudo` 后面加 `GH_PROXY=https://ghfast.top/`
- 升级：再跑一次安装命令
- 卸载：`curl -fsSL https://raw.githubusercontent.com/belugaming/adi2-web/main/install.sh | sudo sh -s -- --uninstall`

支持 arm64（R2S、树莓派 4/5 等）、armv7、amd64。

## 原理

ADI-2 通过 USB 提供一个 MIDI 口，ADI-2 Remote 用 SysEx 消息读写设置。本程序直接读写 Linux 的 ALSA rawmidi 设备（`/dev/snd/midiC*D0`），自动找到名字里带 “ADI-2” 的声卡；网页通过 WebSocket 和它通信。单个可执行文件，不依赖别的库，网页也打包在里面。

协议依据 RME 公开的 MIDI 协议表（[adi2remote_midi_protocol.zip](https://www.rme-audio.de/downloads/adi2remote_midi_protocol.zip)，2026-10-30 版）。实测和文档不一样的地方：EQ 预设的标志字（Preset Flags）在参数 1，不是文档写的 2。

网页端自己的设置（Recall、最大音量等）存在 `/var/lib/adi2-web/settings.json`。

## 注意

- 同一时间只能有一个程序占用 ADI-2 的 MIDI 口。
- 调音量要小心，尤其是耳机。建议在设置里给每个输出设一个最大音量。
- 主要在 ADI-2 DAC FS 上测试；ADI-2 Pro 和 ADI-2/4 的协议相同，但界面里的选项是按 ADI-2 DAC 的。

## 开发

```bash
go run . -listen :8202        # 在接了 ADI-2 的 Linux 机器上
./deploy.sh root@192.168.1.50 # 交叉编译后推到设备（设备上要先装过一次）
```

## 声明

这是个人项目，和 RME 没有关系，也没有经过 RME 认可。RME、ADI-2 是 RME GmbH / Audio AG 的商标。

MIT License
