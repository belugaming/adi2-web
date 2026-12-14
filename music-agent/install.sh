#!/bin/sh
# 在 Mac 上安装 music-agent（以登录用户身份运行的 LaunchAgent）。
#   sh install.sh /path/to/music-agent     安装或升级
#   sh install.sh --uninstall               卸载
set -e
DIR="$HOME/Library/Application Support/adi2-music-agent"
PLIST="$HOME/Library/LaunchAgents/io.github.belugaming.music-agent.plist"
LABEL=io.github.belugaming.music-agent
UIDN=$(id -u)
if [ "$1" = "--uninstall" ]; then
  launchctl bootout "gui/$UIDN/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"; rm -rf "$DIR"; echo "已卸载"; exit 0
fi
BIN=${1:?用法：sh install.sh /path/to/music-agent}
mkdir -p "$DIR" "$HOME/Library/LaunchAgents"
install -m 755 "$BIN" "$DIR/music-agent"
[ -s "$DIR/token" ] || (umask 077; LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 32 > "$DIR/token")
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array>
    <string>$DIR/music-agent</string><string>-token-file</string><string>$DIR/token</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardErrorPath</key><string>$DIR/agent.log</string>
</dict></plist>
PL
launchctl bootout "gui/$UIDN/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$UIDN" "$PLIST"
echo "已安装；token 在 $DIR/token"
