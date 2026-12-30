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

# Hides the mouse pointer (the key is set up by configure_screen.py). Repeated, because a Pi 3 starts slowly.
if command -v wtype >/dev/null; then
  (for pause in 10 10 15 25 30; do sleep "$pause"; wtype -M logo -k F12 -m logo; done) 9>&- &
fi

# Reminder sounds come from the speakers in the screen (HDMI) at full level; the volume is set in admin.
use_screen_speakers() {
  local sink
  for _ in $(seq 30); do
    sink=$(wpctl status 2>/dev/null | awk '/Sinks:/ {on=1; next} /Sources:|Sink endpoints:/ {on=0}
      on && /HDMI/ && match($0, /[0-9]+\./) {print substr($0, RSTART, RLENGTH - 1); exit}')
    if [ -n "$sink" ]; then
      wpctl set-default "$sink"; wpctl set-mute "$sink" 0; wpctl set-volume "$sink" 1.0
      echo "Sound output: $sink"; return
    fi
    sleep 2
  done
  echo "No HDMI sound output found"
}
use_screen_speakers 9>&- &

until curl -s -o /dev/null http://localhost:8080/display.html; do sleep 1; done

browser=$(command -v chromium || command -v chromium-browser)
# Optional: "gpu": "off" in kiosk.json, if the picture stutters or shows errors.
graphics=()
if grep -Eq '"gpu": *"off"' "$HOME/.config/dagkalender/kiosk.json"; then graphics=(--disable-gpu); fi
while true; do
  "$browser" "${graphics[@]}" --kiosk --app=http://localhost:8080/display.html \
    --user-data-dir="$HOME/.config/dagkalender/browser" \
    --ozone-platform=wayland --password-store=basic --no-memcheck \
    --autoplay-policy=no-user-gesture-required \
    --no-first-run --noerrdialogs --disable-infobars --disable-session-crashed-bubble \
    --disable-extensions --disable-component-update --disable-features=Translate --disable-pinch --overscroll-history-navigation=0 \
    --disable-background-timer-throttling --disable-renderer-backgrounding \
    --disable-backgrounding-occluded-windows 9>&-
  sleep 3
done
