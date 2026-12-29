#!/usr/bin/env python3
"""Local helper on the Raspberry Pi. Uses only the Python standard library.

Serves the calendar page on http://localhost:8080 (so it works without internet),
turns the screen on and off, and tells the page whether the clock can be trusted.
"""
import glob
import json
import os
import select
import shutil
import struct
import subprocess
import sys
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(REPO, "docs")
CONFIG = os.environ.get("KIOSK_CONFIG", os.path.expanduser("~/.config/dagkalender/kiosk.json"))
PORT = int(os.environ.get("KIOSK_PORT", "8080"))
WATCHDOG_SECONDS = 180  # turn the screen back on if the browser stops responding while it is off


def load_config():
    try:
        with open(CONFIG, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError) as err:
        print("Cannot read config:", err, file=sys.stderr)
        return {}


def newest_change():
    newest = 0
    for folder, _, files in os.walk(DOCS):
        for name in files:
            newest = max(newest, os.stat(os.path.join(folder, name)).st_mtime_ns)
    return str(newest)


class Clock:
    """The Pi 3 has no battery clock, so its time is wrong after a power cut until it reaches the internet."""
    trusted = False

    @classmethod
    def ok(cls):
        if not cls.trusted:
            cls.trusted = bool(load_config().get("trustClock")) or os.path.exists("/run/systemd/timesync/synchronized")
        if not cls.trusted:
            try:
                out = subprocess.run(["timedatectl", "show", "-p", "NTPSynchronized", "--value"],
                                     capture_output=True, text=True, timeout=5).stdout
                cls.trusted = out.strip() == "yes"
            except (OSError, subprocess.SubprocessError):
                pass
        return cls.trusted


class Screen:
    def __init__(self):
        self.on = True
        self.touched = False
        self.last_contact = time.monotonic()
        self.lock = threading.Lock()
        self.turned_on = threading.Event()

    def _apply(self, on):
        method = load_config().get("screenMethod") or ("wlopm" if shutil.which("wlopm") else "backlight")
        if method == "wlopm":
            subprocess.run(["wlopm", "--on" if on else "--off", "*"], timeout=10, check=False)
        elif method == "backlight":
            for path in glob.glob("/sys/class/backlight/*/bl_power"):
                with open(path, "w", encoding="ascii") as f:
                    f.write("0" if on else "4")

    def set(self, on):
        with self.lock:
            if on == self.on:
                return
            try:
                self._apply(on)
            except (OSError, subprocess.SubprocessError) as err:
                print("Cannot switch screen:", err, file=sys.stderr)
            self.on = on
            if on:
                self.turned_on.set()

    def request(self, on):
        """Called by the page. A touch that the page has not seen yet wins over 'off'."""
        self.last_contact = time.monotonic()
        if on:
            self.touched = False
            self.set(True)
            return False
        if self.touched:
            self.touched = False
            return True
        self.set(False)
        return False

    def touch(self):
        if not self.on:
            self.touched = True
            self.set(True)


def fix_rotation():
    """Turns the picture as configured. Some monitors forget it when they have been off."""
    wanted = str(load_config().get("rotation", "normal"))
    if not shutil.which("wlr-randr"):
        return
    try:
        listing = subprocess.run(["wlr-randr"], capture_output=True, text=True, timeout=10).stdout
        name, enabled = None, False
        for line in listing.splitlines():
            if line and not line[0].isspace():
                name = line.split()[0]
            elif line.strip().startswith("Enabled:"):
                enabled = line.split()[1] == "yes"
            elif line.strip().startswith("Transform:") and enabled and line.split()[1] != wanted:
                subprocess.run(["wlr-randr", "--output", name, "--transform", wanted], timeout=10, check=False)
    except (OSError, subprocess.SubprocessError) as err:
        print("Cannot rotate screen:", err, file=sys.stderr)


def watch_rotation(screen):
    while True:
        if screen.on:
            fix_rotation()
        screen.turned_on.clear()
        if screen.turned_on.wait(60):
            time.sleep(1.5)  # give the monitor time to come back


def watch_touch(screen):
    """Wakes the screen on any key, touch or mouse event, even if the browser gets none while the panel is off."""
    event = struct.Struct("llHHi")
    opened = {}
    while True:
        for path in glob.glob("/dev/input/event*"):
            if path not in opened:
                try:
                    opened[path] = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
                except OSError:
                    pass
        ready, _, _ = select.select(list(opened.values()), [], [], 10)
        for fd in ready:
            try:
                data = os.read(fd, event.size * 64)
            except BlockingIOError:
                continue
            except OSError:  # unplugged
                os.close(fd)
                opened = {p: f for p, f in opened.items() if f != fd}
                continue
            usable = len(data) - len(data) % event.size
            if any(kind in (1, 2, 3) for _, _, kind, _, _ in event.iter_unpack(data[:usable])):
                screen.touch()


def watch_health(screen):
    own_file = os.path.abspath(__file__)
    started_as = os.stat(own_file).st_mtime_ns
    while True:
        time.sleep(15)
        if not screen.on and time.monotonic() - screen.last_contact > WATCHDOG_SECONDS:
            print("No contact with the page, turning the screen on", file=sys.stderr)
            screen.set(True)
        if os.path.exists(own_file) and os.stat(own_file).st_mtime_ns != started_as:
            screen.set(True)
            os._exit(0)  # updated: kiosk.sh starts the new version


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, screen, **kwargs):
        self.screen = screen
        super().__init__(*args, directory=DOCS, **kwargs)

    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def allowed(self):
        """Only our own page: other web pages cannot send the custom header or use this host name."""
        return (self.headers.get("X-Kiosk") == "1"
                and self.headers.get("Host") in (f"localhost:{PORT}", f"127.0.0.1:{PORT}"))

    def reply(self, data, status=200):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self.path.startswith("/api/"):
            return super().do_GET()
        if not self.allowed():
            return self.reply({"error": "forbidden"}, 403)
        if self.path == "/api/status":
            return self.reply({"clockOk": Clock.ok(), "version": newest_change()})
        if self.path == "/api/credentials":
            config = load_config()
            return self.reply({"email": config.get("email", ""), "password": config.get("password", "")})
        return self.reply({"error": "not found"}, 404)

    def do_POST(self):
        if not self.allowed():
            return self.reply({"error": "forbidden"}, 403)
        try:
            data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
            on = data["on"]
        except (ValueError, KeyError, TypeError):
            return self.reply({"error": "bad request"}, 400)
        if self.path != "/api/screen" or not isinstance(on, bool):
            return self.reply({"error": "bad request"}, 400)
        return self.reply({"touched": self.screen.request(on)})


def main():
    screen = Screen()
    threading.Thread(target=watch_touch, args=(screen,), daemon=True).start()
    threading.Thread(target=watch_rotation, args=(screen,), daemon=True).start()
    threading.Thread(target=watch_health, args=(screen,), daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", PORT), partial(Handler, screen=screen)).serve_forever()


if __name__ == "__main__":
    main()
