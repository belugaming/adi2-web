#!/bin/sh
# ADI-2 Web Remote 一键安装 / 升级 / 卸载
#   安装或升级： curl -fsSL https://raw.githubusercontent.com/belugaming/adi2-web/main/install.sh | sudo sh
#   指定端口：   curl -fsSL .../install.sh | sudo PORT=8202 sh
#   卸载：       curl -fsSL .../install.sh | sudo sh -s -- --uninstall
# 国内网络慢可以加 GH_PROXY，例如 GH_PROXY=https://ghfast.top/
set -e

REPO=belugaming/adi2-web
BIN=/usr/local/bin/adi2-web
UNIT=/etc/systemd/system/adi2-web.service
PORT=${PORT:-8202}
GH_PROXY=${GH_PROXY:-}

say() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m错误：\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "请用 root 运行（前面加 sudo）"
command -v systemctl >/dev/null 2>&1 || die "需要 systemd"

if [ "$1" = "--uninstall" ]; then
  systemctl disable --now adi2-web 2>/dev/null || true
  rm -f "$BIN" "$UNIT"
  systemctl daemon-reload
  say "已卸载（设置文件留在 /var/lib/adi2-web，不要可以手动删）"
  exit 0
fi

case "$(uname -m)" in
  aarch64|arm64) ARCH=arm64 ;;
  x86_64|amd64) ARCH=amd64 ;;
  armv7*|armv6*) ARCH=armv7 ;;
  *) die "不支持的架构：$(uname -m)" ;;
esac

if command -v curl >/dev/null 2>&1; then DL="curl -fsSL --retry 3 -o"; else DL="wget -qO"; fi
URL="${GH_PROXY}https://github.com/$REPO/releases/latest/download/adi2-web-linux-$ARCH"
TMP=$(mktemp)
say "下载 $URL"
$DL "$TMP" "$URL" || { rm -f "$TMP"; die "下载失败；国内网络可以加 GH_PROXY=https://ghfast.top/ 再试"; }
chmod 755 "$TMP"
"$TMP" -version >/dev/null 2>&1 || { rm -f "$TMP"; die "下载的文件不能运行"; }
mv "$TMP" "$BIN"

cat > "$UNIT" <<UNIT
[Unit]
Description=ADI-2 Web Remote (RME ADI-2 control via USB MIDI)
After=sound.target network.target

[Service]
ExecStart=$BIN -listen :$PORT
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable adi2-web >/dev/null 2>&1
systemctl restart adi2-web
sleep 2
systemctl is-active --quiet adi2-web || { journalctl -u adi2-web -n 20 --no-pager; die "服务没起来"; }

say "已安装 $("$BIN" -version)"
grep -q "ADI-2" /proc/asound/cards 2>/dev/null || echo "   提示：现在没看到 ADI-2 设备，插上 USB 后会自动连接。"
IPS=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')
[ -n "$IPS" ] || IPS=$(hostname -I 2>/dev/null | awk '{print $1}')
for ip in ${IPS:-localhost}; do echo "   打开 http://$ip:$PORT"; done
echo "   记得在 RME 菜单里打开 MIDI Control（ADI-2 DAC：Setup → Remap Keys/Diag）。"
