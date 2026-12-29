#!/bin/bash
# Started by the desktop at login. Keeps the local server and the browser running.
cd "$(dirname "$(readlink -f "$0")")" || exit 1
exec >"$HOME/.config/dagkalender/kiosk.log" 2>&1

# Only one copy at a time.
exec 9>"$HOME/.config/dagkalender/kiosk.lock"
flock -n 9 || exit 0

while true; do python3 server.py 9>&-; sleep 2; done &

# The desktop panel can show pop-up messages on top of the calendar, and uses memory.
(sleep 8; pkill -u "$USER" -f 'lwrespawn.*wf-panel-pi'; pkill -u "$USER" -x wf-panel-pi) 9>&- &

until curl -s -o /dev/null http://localhost:8080/display.html; do sleep 1; done

browser=$(command -v chromium || command -v chromium-browser)
while true; do
  "$browser" --kiosk --app=http://localhost:8080/display.html \
    --user-data-dir="$HOME/.config/dagkalender/browser" \
    --ozone-platform=wayland --password-store=basic --no-memcheck \
    --no-first-run --noerrdialogs --disable-infobars --disable-session-crashed-bubble \
    --disable-features=Translate --disable-pinch --overscroll-history-navigation=0 \
    --disable-background-timer-throttling --disable-renderer-backgrounding \
    --disable-backgrounding-occluded-windows 9>&-
  sleep 3
done
