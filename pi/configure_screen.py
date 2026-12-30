#!/usr/bin/env python3
"""Settings for the desktop (labwc) on the Raspberry Pi.

configure_screen.py CONFIG ROTATION   saves the rotation and connects the touch panel to the screen
configure_screen.py --cursor          only adds the key that hides the mouse pointer
"""
import glob
import json
import os
import sys
import xml.etree.ElementTree as ET

CURSOR_KEY = "W-F12"


def connected_output():
    for path in sorted(glob.glob("/sys/class/drm/card*-*/status")):
        with open(path, encoding="ascii") as f:
            if f.read().strip() == "connected":
                return os.path.basename(os.path.dirname(path)).split("-", 1)[1]
    return "HDMI-A-1"


def open_rc(rc_path):
    if os.path.exists(rc_path):
        root = ET.parse(rc_path).getroot()
    else:
        root = ET.Element("labwc_config")
    prefix = root.tag[:root.tag.index("}") + 1] if root.tag.startswith("{") else ""
    if prefix:
        ET.register_namespace("", prefix[1:-1])
    return root, prefix


def save_rc(rc_path, root):
    os.makedirs(os.path.dirname(rc_path), exist_ok=True)
    ET.ElementTree(root).write(rc_path, encoding="utf-8", xml_declaration=True)


def write_cursor_key(rc_path):
    """kiosk.sh presses this key after start. It moves the pointer to the corner and hides it."""
    root, prefix = open_rc(rc_path)
    keyboard = root.find(prefix + "keyboard")
    if keyboard is None:
        keyboard = ET.SubElement(root, prefix + "keyboard")
    for old in keyboard.findall(prefix + "keybind"):
        if old.get("key") == CURSOR_KEY:
            keyboard.remove(old)
    key = ET.SubElement(keyboard, prefix + "keybind", {"key": CURSOR_KEY})
    ET.SubElement(key, prefix + "action", {"name": "WarpCursor", "to": "output", "x": "-1", "y": "-1"})
    ET.SubElement(key, prefix + "action", {"name": "HideCursor"})
    save_rc(rc_path, root)


def write_touch(rc_path, output):
    root, prefix = open_rc(rc_path)
    for old in root.findall(prefix + "touch"):
        root.remove(old)
    # No deviceName: applies to every touch panel. No mouse emulation: the page gets real touches.
    ET.SubElement(root, prefix + "touch", {"mapToOutput": output, "mouseEmulation": "no"})
    save_rc(rc_path, root)


def main():
    rc_path = os.path.expanduser("~/.config/labwc/rc.xml")
    write_cursor_key(rc_path)
    if sys.argv[1:] == ["--cursor"]:
        print("Mouse pointer will be hidden after restart")
        return
    config_path, rotation = sys.argv[1:3]
    with open(config_path, encoding="utf-8") as f:
        config = json.load(f)
    config["rotation"] = rotation
    with open(config_path, "w", encoding="utf-8") as f:
        json.dump(config, f, indent=2)
    output = connected_output()
    write_touch(rc_path, output)
    print(f"Screen {output}, rotation {rotation}")


if __name__ == "__main__":
    main()
