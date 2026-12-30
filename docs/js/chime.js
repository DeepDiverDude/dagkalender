// Reminder sound. Only one activity may ring at a time: the oldest one that has started and is not done.
// It rings when it starts and then every 30 minutes. When it is marked as done, the next one takes over.
(function (root) {
  "use strict";
  const REPEAT_MS = 30 * 60000;
  const TAKE_OVER_MS = 60000; // a short pause, so several activities can be marked in a row without a sound

  // items: today's activities in chronological order. time: "HH:MM".
  function waiting(items, isDone, time) {
    return items.find(a => a.sound && a.time && a.time <= time && !isDone(a)) || null;
  }

  // Returns { ring, state }. "state" is { date, id, next } and must be saved between calls.
  function step(state, current, date, time, now) {
    if (!current) return { ring: false, state: null };
    let s = state;
    if (!s || s.date !== date || s.id !== current.id) {
      s = { date, id: current.id, next: current.time === time ? now : now + TAKE_OVER_MS };
    }
    if (now < s.next) return { ring: false, state: s };
    return { ring: true, state: { ...s, next: now + REPEAT_MS } };
  }

  // Two soft bell notes, made in the browser so no sound file is needed.
  function play(volume) {
    const Context = root.AudioContext || root.webkitAudioContext;
    if (!Context || !(volume > 0)) return;
    const ctx = new Context(), start = ctx.currentTime + 1;
    ctx.resume();
    const tone = (frequency, at, length, level) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(level, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + length);
    };
    // Screens with speakers often miss the first moment of a sound, so begin with something inaudible.
    tone(60, ctx.currentTime, 1, 0.0005);
    for (const [frequency, at] of [[880, start], [659.25, start + 0.55]]) {
      tone(frequency, at, 2.2, 0.6 * volume);
      tone(frequency * 2, at, 1.4, 0.2 * volume);
      tone(frequency * 3, at, 0.7, 0.08 * volume);
    }
    setTimeout(() => ctx.close(), 5000);
  }

  root.Chime = { waiting, step, play, REPEAT_MS, TAKE_OVER_MS };
  if (typeof module !== "undefined") module.exports = root.Chime;
})(typeof window !== "undefined" ? window : globalThis);
