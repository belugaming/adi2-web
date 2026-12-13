#!/bin/sh
# 开发用：交叉编译后直接推到设备上（设备上要先用 install.sh 装过一次）
#   ./deploy.sh root@192.168.1.50 [ssh 选项...]
set -e
cd "$(dirname "$0")"
TARGET=${1:?用法：./deploy.sh user@host [ssh 选项]}; shift
ARCH=${ARCH:-arm64}
GOOS=linux GOARCH=$ARCH CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -X main.version=dev-$(git rev-parse --short HEAD 2>/dev/null || echo local)" -o build/adi2-web .
scp -q "$@" build/adi2-web "$TARGET:/tmp/adi2-web.new"
ssh "$@" "$TARGET" 'install -m755 /tmp/adi2-web.new /usr/local/bin/adi2-web && rm /tmp/adi2-web.new && systemctl restart adi2-web && sleep 2 && systemctl is-active adi2-web'
