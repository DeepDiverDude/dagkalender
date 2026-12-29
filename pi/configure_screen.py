#!/usr/bin/env python3
"""Saves the rotation and connects the touch panel to the screen, so touches follow the rotated picture."""
import glob
import json
import os
import sys
import xml.etree.ElementTree as ET


def connected_output():
    for path in sorted(glob.glob("/sys/class/drm/card*-*/status")):
        with open(path, encoding="ascii") as f:
            if f.read().strip() == "connected":
                return os.path.basename(os.path.dirname(path)).split("-", 1)[1]
    return "HDMI-A-1"


def write_touch(rc_path, output):
    if os.path.exists(rc_path):
        root = ET.parse(rc_path).getroot()
    else:
        root = ET.Element("labwc_config")
    prefix = root.tag[:root.tag.index("}") + 1] if root.tag.startswith("{") else ""
    if prefix:
        ET.register_namespace("", prefix[1:-1])
    for old in root.findall(prefix + "touch"):
        root.remove(old)
    # No deviceName: applies to every touch panel. No mouse emulation: the page gets real touches.
    ET.SubElement(root, prefix + "touch", {"mapToOutput": output, "mouseEmulation": "no"})
    os.makedirs(os.path.dirname(rc_path), exist_ok=True)
    ET.ElementTree(root).write(rc_path, encoding="utf-8", xml_declaration=True)


def main():
    config_path, rotation = sys.argv[1:3]
    with open(config_path, encoding="utf-8") as f:
        config = json.load(f)
    config["rotation"] = rotation
    with open(config_path, "w", encoding="utf-8") as f:
        json.dump(config, f, indent=2)
    output = connected_output()
    write_touch(os.path.expanduser("~/.config/labwc/rc.xml"), output)
    print(f"Screen {output}, rotation {rotation}")


if __name__ == "__main__":
    main()
