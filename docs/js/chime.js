// Reminder sound. An activity rings when it starts. After that only the oldest one that is not done
// rings, every 30 minutes. When it is marked as done, the next one takes over.
// Activities with an end time usually happen somewhere else. While one is going on everything is silent,
// and reminders start again 30 minutes after it has ended.
(function (root) {
  "use strict";
  const REPEAT_MS = 30 * 60000;
  const TAKE_OVER_MS = 60000; // a short pause, so several activities can be marked in a row without a sound

  const minutes = t => +t.slice(0, 2) * 60 + +t.slice(3);

  // items: today's activities in chronological order, time: "HH:MM", now: the same moment in ms.
  // Returns { ring, state }. "state" must be saved between calls.
  function step(state, items, isDone, date, time, now) {
    const open = items.filter(a => a.time && a.time <= time && !isDone(a));
    const at = t => now - (now % 60000) + (minutes(t) - minutes(time)) * 60000;
    const old = state && state.date === date ? state : {};
    const result = { date, started: old.started };
    let ring = false;

    // An activity with an end time always rings when it starts, unless another one is already going on.
    const ongoing = open.filter(a => a.endTime && time < a.endTime);
    const starting = ongoing.find(a => a.sound && a.time === time);
    if (starting && old.started !== starting.id && !ongoing.some(a => a.time < time)) {
      result.started = starting.id;
      ring = true;
    }

    const quietUntil = Math.max(0, ...open.filter(a => a.endTime).map(a => at(a.endTime) + REPEAT_MS));
    const current = open.find(a => a.sound);
    if (!current) return { ring, state: result };

    const justStarted = current.time === time && !ongoing.length;
    result.id = current.id;
    result.quietUntil = quietUntil;
    result.next = old.id === current.id ? old.next : justStarted ? now : now + TAKE_OVER_MS;
    // The activity that kept things silent was marked as done early.
    if (old.quietUntil > now && quietUntil <= now && !justStarted) result.next = Math.max(result.next, now + TAKE_OVER_MS);
    if (now >= result.next && (justStarted || now >= quietUntil)) {
      ring = true;
      result.next = now + REPEAT_MS;
    }
    return { ring, state: result };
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

  root.Chime = { step, play, REPEAT_MS, TAKE_OVER_MS };
  if (typeof module !== "undefined") module.exports = root.Chime;
})(typeof window !== "undefined" ? window : globalThis);
