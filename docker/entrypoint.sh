#!/bin/sh
set -eu

export DISPLAY=:99
Xvfb "$DISPLAY" -screen 0 1440x960x24 -nolisten tcp &
for attempt in $(seq 1 50); do
  if xdpyinfo -display "$DISPLAY" >/dev/null 2>&1; then
    break
  fi
  sleep 0.2
done
xdpyinfo -display "$DISPLAY" >/dev/null

x11vnc -display "$DISPLAY" -localhost -forever -shared -nopw -rfbport 5900 &
websockify --web=/usr/share/novnc/ 6080 127.0.0.1:5900 &

exec node node_modules/vite/bin/vite.js preview
