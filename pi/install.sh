#!/bin/bash
# Run once on the Raspberry Pi, as the normal user:  bash pi/install.sh
# Safe to run again, for example to change the login.
set -euo pipefail
if [ "$(id -u)" = 0 ]; then echo "Run this without sudo."; exit 1; fi
repo=$(dirname "$(dirname "$(readlink -f "$0")")")
conf="$HOME/.config/dagkalender"

if grep -q 'apiKey: ""' "$repo/docs/firebase-config.js"; then
  echo "Note: docs/firebase-config.js is empty, so the screen will run in demo mode."
fi

echo "== Installing packages"
sudo apt-get update
browser=chromium
apt-cache show chromium >/dev/null 2>&1 || browser=chromium-browser
sudo apt-get install -y "$browser" wlopm wlr-randr wtype fonts-noto-color-emoji python3 curl git cron

echo "== Login for the wall screen (the display account in Firebase)"
mkdir -p "$conf"
if [ ! -f "$conf/kiosk.json" ] || { read -r -p "A login is already saved. Replace it? [y/N] " again; [ "$again" = y ]; }; then
  read -r -p "Email: " email
  read -r -s -p "Password: " password; echo
  (umask 077; EMAIL="$email" PASSWORD="$password" python3 -c '
import json, os
print(json.dumps({"email": os.environ["EMAIL"], "password": os.environ["PASSWORD"]}, indent=2))' >"$conf/kiosk.json")
  chmod 600 "$conf/kiosk.json"
fi

echo "== Screen orientation"
echo "  1  Landscape"
echo "  2  Portrait, turned one way (recommended)"
echo "  3  Portrait, turned the other way (if 2 is upside down)"
read -r -p "Choose 1, 2 or 3 [2]: " choice
case "${choice:-2}" in 1) rotation=normal ;; 3) rotation=270 ;; *) rotation=90 ;; esac
python3 "$repo/pi/configure_screen.py" "$conf/kiosk.json" "$rotation"

echo "== System settings"
sudo raspi-config nonint do_boot_behaviour B4   # log in to the desktop automatically
# labwc is option W3 in older versions of raspi-config and W2 in newer ones
labwc=W2
if grep -q '"W3 Labwc"' "$(command -v raspi-config)"; then labwc=W3; fi
sudo raspi-config nonint do_wayland "$labwc"
sudo raspi-config nonint do_blanking 1          # the calendar controls the screen itself
sudo timedatectl set-timezone Europe/Stockholm
sudo timedatectl set-ntp true
sudo usermod -aG input,video "$USER"
echo 'SUBSYSTEM=="backlight", RUN+="/bin/chgrp video /sys%p/bl_power", RUN+="/bin/chmod g+w /sys%p/bl_power"' |
  sudo tee /etc/udev/rules.d/99-dagkalender-backlight.rules >/dev/null

echo "== Start at login"
mkdir -p "$HOME/.config/labwc"
auto="$HOME/.config/labwc/autostart"
touch "$auto"
sed -i '/# dagkalender$/d' "$auto"
echo "bash '$repo/pi/kiosk.sh' & # dagkalender" >>"$auto"

echo "== Nightly update from GitHub"
(crontab -l 2>/dev/null | grep -v '# dagkalender$' || true
 echo "30 3 * * * cd '$repo' && git pull --ff-only -q # dagkalender") | crontab -

echo
echo "Done. Restart with:  sudo reboot"
