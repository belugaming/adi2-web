'use strict';
// 每个设置的中文说明，依据 RME ADI-2 DAC 用户手册（v1.8）整理改写。
const HELP = {
  source: ['输入源 Source', '模拟输出播放哪个输入：Auto、SPDIF 同轴、光纤、USB，以及 USB (Rec coax/opt)。\n\nAuto：有 SPDIF 信号时优先用 SPDIF，否则用 USB。\nUSB (Rec …)：把对应的 SPDIF 输入录进电脑，同时输出播放的是 USB 的声音（两边采样率要一样）。\n\n三个输出共用同一个输入源。'],
  ref: ['参考电平 Ref Level（线路输出）', '0 dBFS（数字满幅）时线路输出的电压。RCA：-5 / +1 / +7 / +13 dBu；XLR 每档都高 6 dB（+1 到 +19 dBu）。\n\n这是硬件开关，每档 6 dB。设得刚好够用，信噪比最好：比如后级很灵敏，用低档位再把音量开大，比高档位配很低的音量噪声更小。'],
  autoref: ['Auto Ref Level', '用音量旋钮调音量时，自动切换到最合适的硬件参考电平，让信噪比保持最好。开着时音量显示为 dBr（相对值），音量刻度是连续的。\n\n切换档位时硬件继电器会动，可能有轻微咔哒声。线路和耳机同时出声时，建议线路别开 Auto，否则耳机那边会听到跳变。'],
  hipower: ['耳机功率 Lo / Hi-Power', 'Lo-Power：满幅 +7 dBu（1.73 V），适合绝大多数现代耳机。\nHi-Power：满幅 +22 dBu（10 V），高 15 dB，给很难推的耳机用。\n\n开 Hi-Power 后同样响度音量要低 15 dB，音质和底噪不变。不确定就用 Lo-Power，更安全。'],
  iem: ['IEM 输出', '前面板 3.5 mm 小插孔，专门给入耳式耳机：固定 -3 dBu（0.55 V）满幅，输出阻抗 < 0.1 Ω，底噪极低（-121 dBu(A)），很灵敏的多单元入耳也听不到底噪。没有参考电平可选。'],
  mono: ['Mono 单声道', 'OFF：正常立体声。\nON：左右混成单声道，两边都出。\nto Left：左右混合后只从左声道出（右声道静音）。'],
  width: ['Width 声场宽度', '1.00 是原始立体声，0.00 是单声道，-1.00 左右互换。介于中间就是把立体声“收窄”。'],
  ms: ['M/S Proc', 'Mid/Side 处理：普通立体声进来时，中间（L+R，单声道成分）送到左声道，两边差异（L-R，立体声成分）送到右声道；如果源本身是 M/S 编码的，就解码回立体声。\n\n听音乐时可以配合平衡（Balance）单独听左或右，看一首歌的单声道 / 立体声成分。'],
  polarity: ['Polarity 极性（反相）', '把左、右或两个声道的信号反相（正负颠倒）。用于修正接线或音箱极性接反的情况。'],
  crossfeed: ['Crossfeed 交叉馈送', '让耳机听起来更像音箱：把一部分高频交叉送到另一边并加一点延迟（Bauer 双耳法），减少耳机“声音在脑袋里、左右太开”的感觉。\n\n1：650 Hz，-13 dB（轻微）\n2：650 Hz，-9.5 dB（Jan Meier 风格）\n3：700 Hz，-6 dB（Chu Moy 风格）\n4：700 Hz，-4.5 dB（模拟 30°、3 米外的音箱）\n5：700 Hz，-3 dB（更强）'],
  filter: ['DA Filter 数模滤波器', 'DAC 芯片内的过采样滤波器，决定高频怎么滚降、冲激响应什么样：\n\nSD Sharp（默认）：高频最平、延迟最小。\nSD Slow：高频略降，滤波更缓。\nSharp / Slow：同样的幅频，但是线性相位 FIR，延迟更大。\nNOS：不做过采样，冲激响应最好，但高频衰减最多、带外噪声最多；会关掉 De-Emphasis。\nSD LD：短延迟低色散，新固件才有。\n\nSD = Short Delay（IIR）。不同滤波器的差别基本在 20 kHz 附近，靠耳朵很难分辨。'],
  deemph: ['De-Emphasis 去加重', '少数老 CD 录制时做了高频预加重（Emphasis），播放时要用对应的去加重滤波器还原。\n\nAuto：按 SPDIF 信号里的标志自动开关（推荐）。ON / OFF：手动强制。USB 播放不带这个标志。用 NOS 滤波器时不起作用。'],
  dualeq: ['Dual EQ', '打开后左右声道的 5 段参数 EQ 可以分别设置（用上面的 L / R 切换正在编辑哪一边）。适合两只耳朵听力不同，或者给音箱和房间做左右分别的校正。\n\nBass / Treble 和 Loudness 不分左右。'],
  volume: ['音量 Volume', '范围 -114.5 到 +6 dB（设备上标的常用范围是 -96 到 +6），大部分区间 0.5 dB 一步。\n\n开着 Auto Ref Level 时显示 dBr（相对值）。网页的 −/+ 按钮每下 0.5 dB，按住连续调；设置里可以给每个输出设最大音量和限制上升速度。'],
  lock: ['Lock 锁定音量', '锁住机身上的大音量旋钮，防止误碰。菜单里（和这个网页）仍然可以改音量。'],
  balance: ['Balance 平衡', '左右音量平衡，从 L 1.00 经过中间到 R 1.00。双击滑块回中。'],
  mute: ['Mute 静音', '当前输出静音。在设备上把音量调高会自动取消静音；调低则只改音量、保持静音。'],
  dim: ['Dim', '当前输出临时降低 20 dB（比如接电话）。调高音量会自动取消 Dim。'],
  recall: ['Recall', '一键把音量设到“设置”里为这个输出存的 Recall 音量（这是网页的功能，存在 R2S 上）。'],
  link: ['Link', '几个打开了 Link 的输出音量联动：调其中一个，其它的跟着变同样的 dB 数（这是网页的功能）。'],
  loopback: ['Loopback to USB', '把输出信号送回电脑，可以录下来：\npre FX：处理前（不含 EQ 等）\npost FX：处理后\npost -6dB：处理后再降 6 dB，避免 EQ 提升后削波。'],
  dcprot: ['DC Protection 数字直流保护', '检查送去 DAC 的数字信号里有没有直流成分，保护耳机和音箱。\nON：检测到就保护；Filter：用高通滤波器去掉直流；OFF：不处理。\n（耳机输出另外还有硬件直流检测和过流保护。）'],
  eq: ['参数 EQ', '5 段参数均衡，每段增益 ±12 dB（0.5 dB 一步），频率 20 Hz–20 kHz（第 4、5 段 200 Hz 起），Q 0.5–9.9（第 4、5 段到 5.0）。\n\n颜色：1 红、2 黄、3 绿、4 浅蓝、5 深蓝。三个输出各有一套 EQ。\n\n设备内部有 24 dB 余量，多段叠加大幅提升时注意降低音量，避免削波。\n\n拖旋钮调值；双击回默认；右键（手机长按）直接输入数值。'],
  band1: ['Band 1 类型', 'Peak（峰值）、Low Shelf（低架）、Hi Pass（高通 = 低切）、Hi Cut（低通）。高通 / 低通固定 12 dB/倍频程，Q 决定拐点附近的形状。'],
  band5: ['Band 5 类型', 'Peak（峰值）、High Shelf（高架）、Hi Cut（低通，200 Hz–20 kHz，12 dB/倍频程）。'],
  bt: ['Bass / Treble', '像传统功放的低音 / 高音旋钮：低音是 20–150 Hz 的低架（默认 85 Hz，Q 0.9），高音是 3–10 kHz 的高架（默认 6.5 kHz，Q 0.7）。适合随手调整不同录音的风格。\n\n“B/T 随预设载入”：载入 EQ 预设时连 Bass/Treble 一起载入。'],
  loudness: ['Loudness 等响度', '音量小的时候人耳对低频和高频没那么敏感（等响曲线）。Loudness 在小音量时自动补一点低音和高音，音量开大逐渐减为 0。\n\nBass / Treble：最大补偿量（+1 到 +10 dB，默认 +7）。\nVol-Ref：你平时最小的听音音量。音量在这里或更低时补偿最大；往上 20 dB 补偿逐渐减到 0。\n\n例：平时最小在 -35 dB，就把 Vol-Ref 设成 -35；音量到 -15 dB 时就不补偿了。配合 Auto Ref Level 用效果最好。'],
  preset: ['EQ 预设', '设备里有 20 个 EQ 预设，三个输出共用，和 Setup 分开保存。\n\nManual：当前没存的设置。\nTemp：载入某个预设后又改过的设置。\nclear：全部归零。\n\n“Store”把当前通道的 EQ 存进某个预设。'],
  muteLine: ['Mute Line 线路静音方式', 'OFF：三个输出同时出声（这时都按 Line Out 的设置处理，因为只有一个 DAC）。\nvs. Phones（默认）：插上耳机 / IEM 时自动关掉后面的线路输出。\nToggle Ph/Line：耳机可以一直插着，手动切换前 / 后（长按音量旋钮，或用 Toggle 按钮）。\nToggle plugged：再加上耳机和 IEM 之间按插入自动切换。'],
  standby: ['Auto Standby', '没有输入信号一段时间后自动待机：OFF、30 分钟、1、2、4 小时。'],
  dsdDetect: ['DSD Detection', '自动识别 USB / SPDIF 上的 DSD 信号（DoP）。一般保持打开。'],
  dsdFilter: ['DSD Filter', 'DSD 高频噪声很大，这个低通滤波器用来压住它：50 kHz 适合 DSD64，150 kHz 适合 DSD128/256，可以自己试。主要在 DSD Direct 模式下起作用。'],
  clock: ['时钟 Clock', '时钟来源由设备自动决定：USB 播放用内部时钟（INT），SPDIF 输入就跟随输入信号。SteadyClock FS 会把输入时钟的抖动清理干净。'],
  srate: ['采样率', '当前工作采样率。内部时钟支持 44.1k 到 768k；SPDIF 输入最高 192k。705.6k 及以上 DSP 能力不够：EQ 和 Crossfeed 只能开一个，Bass/Treble 和 Loudness 不可用。'],
  remap: ['Remap Keys 按键重映射', '把机身上的 4 个功能键和遥控器上的 1–4 键改成别的功能（Setup 1–9、Mono、静音、Loudness、EQ 开关、切换耳机/线路、Crossfeed 档位、滤波器、EQ 预设等）。\n\nOFF：不改。ON：机身和遥控器都改。IR-Remote：只改遥控器（默认）。\n改了以后，长按机身按键半秒仍能进原来的菜单。'],
  dispMode: ['Display Mode', 'Default：白底黑字。Dark：黑底浅灰字，晚上不刺眼。'],
  meterColor: ['Meter Color', '电平表和频谱显示的颜色。'],
  horMeter: ['Horizontal Meter', '频谱下方的水平电平表显示什么：Pre-FX（处理前，等于输入电平）、Post-FX（处理并调音量后）、Dual（两个都显示，细线是 Pre）、Post-FX dBu（按输出电压显示）。'],
  autoDark: ['Auto Dark', '10 秒没操作就关掉屏幕和按键灯（用遥控器是 3 秒）。按键、转旋钮、警告和遥控都会临时点亮。'],
  volScreen: ['Volume Screen', '转音量旋钮时是否弹出大的音量界面。'],
  lockUI: ['Lock UI', '锁住操作：Remote（遥控器）、Keys（机身按键和旋钮）、Keys+Rem.（都锁）。网页仍然可以控制。'],
  setups: ['Setups 整机设置', '把设备的全部状态存到 9 个位置之一（EQ 预设不在里面，它们单独保存；但当前 EQ 会存进去，载入时写到 Manual）。\n\n先点 Load 或 Save，再点圆圈选位置。Factory 是恢复出厂。双击名字可以改名（最多 14 个字符）。'],
  loadVol: ['Load Volume with Setup', '载入 Setup 时是否连音量一起载入。关着更安全，避免载入后突然很响。'],
  ana: ['频谱 / 波形', '显示设备实际输出的声音：R2S 通过 USB 录下 ADI-2 的 Loopback 信号，实时计算。\n\n频谱：1/6 倍频程，20 Hz–20 kHz，白线是峰值保持。瀑布图：频谱随时间往下滚，颜色越亮越响。示波器：左右声道波形，音量小时自动放大（右上角显示倍数）。电平：峰值和 RMS（dBFS），数字是 2 秒峰值保持，到 0 变红。\n\n需要当前输出打开 Loopback（post FX = 处理后的声音）。只有打开这个页面时 R2S 才在录，离开就停。'],
  panel: ['接口', '后面板：XLR 平衡输出（比 RCA 高 6 dB）、RCA 非平衡输出、SPDIF 同轴输入、光纤输入（也认 ADAT 的 1/2 声道）、USB 2.0（免驱）、锁定式 DC 电源。\n\n前面板：6.35 mm 耳机输出（Extreme Power，最高 +22 dBu）、3.5 mm IEM 输出（-3 dBu 超低噪声）。\n\n设备只有一个立体声 DAC，所有输出出的是同一路信号，只是各自有独立的驱动级；平时按插入的耳机自动切换，每个输出各自记住音量和 EQ。'],
};

function showHelp(key) {
  const it = HELP[key]; if (!it) return;
  modal(h('div', { class: 'dlg help' }, h('h3', {}, it[0]),
    h('div', { class: 'helptext' }, ...it[1].split('\n').map(t => t ? h('p', {}, t) : null)),
    h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: closeModal }, '知道了'))));
}
function info(key) {
  const b = h('button', { class: 'info', title: '说明', onclick: e => { e.stopPropagation(); showHelp(key); } }, 'i');
  return b;
}
// 带说明的标签
function lb(text, key) { return h('span', { class: 'lbl lblh' }, text, key ? info(key) : null); }
