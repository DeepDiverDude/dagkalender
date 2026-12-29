// Weekday colours. Setting: { mode: "weekday" | "same", same: "#rrggbb", days: "#rrggbb,..." (Monday first) }
(function () {
  "use strict";
  const DEFAULT_DAYS = ["#1c7a40", "#1c5cab", "#ffffff", "#7b4a25", "#ffd335", "#f7a3c1", "#c3202b"];
  const DEFAULT_SAME = "#1c5cab";
  const DARK = "#1b2433", LIGHT = "#ffffff";
  const isColor = c => /^#[0-9a-f]{6}$/i.test(c || "");

  function luminance(hex) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const contrast = (a, b) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
  };
  // Dark or light text, whichever is easier to read on the colour.
  const textOn = color => (contrast(color, LIGHT) >= contrast(color, DARK) ? LIGHT : DARK);

  function read(setting) {
    const saved = String(setting?.days || "").split(",");
    return {
      mode: setting?.mode === "same" ? "same" : "weekday",
      same: isColor(setting?.same) ? setting.same : DEFAULT_SAME,
      days: DEFAULT_DAYS.map((d, i) => (isColor(saved[i]) ? saved[i] : d))
    };
  }
  function apply(setting) {
    const colors = read(setting), root = document.documentElement.style;
    colors.days.forEach((c, i) => {
      root.setProperty(`--d${i + 1}`, c);
      root.setProperty(`--t${i + 1}`, textOn(c));
    });
    return colors;
  }
  window.Colors = { read, apply, textOn, DEFAULT_DAYS, DEFAULT_SAME };
})();
