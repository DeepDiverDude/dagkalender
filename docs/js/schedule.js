// Shared date and recurrence logic. Dates are "YYYY-MM-DD" strings, times "HH:MM".
// Day arithmetic is done in UTC so daylight saving changes can never shift a date.
(function (root) {
  "use strict";
  const DAY = 86400000;
  const pad = n => String(n).padStart(2, "0");
  const toDayNumber = ds => {
    const [y, m, d] = ds.split("-").map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / DAY);
  };
  const fromDayNumber = n => new Date(n * DAY).toISOString().slice(0, 10);
  const addDays = (ds, n) => fromDayNumber(toDayNumber(ds) + n);
  const diffDays = (a, b) => toDayNumber(a) - toDayNumber(b);
  const today = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const timeOf = (now = new Date()) => `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  // 1 = Monday ... 7 = Sunday
  const weekday = ds => ((toDayNumber(ds) + 3) % 7 + 7) % 7 + 1;
  const weekStart = ds => addDays(ds, 1 - weekday(ds));
  const weekDates = ds => Array.from({ length: 7 }, (_, i) => addDays(weekStart(ds), i));
  const isoWeek = ds => {
    const thursday = addDays(weekStart(ds), 3);
    return Math.floor(diffDays(thursday, thursday.slice(0, 4) + "-01-01") / 7) + 1;
  };
  const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

  // Activity: { title, icon, note, time ("" = all day), endTime (optional), sound (optional), repeat, date, end, days, interval, skip }
  // "date" is the date of a one-time activity, or the first day of a recurring one.
  function occursOn(a, ds) {
    if (!a || !a.date || ds < a.date) return false;
    if (a.skip && a.skip[ds]) return false;
    if (a.repeat === "once" || !a.repeat) return ds === a.date;
    if (a.end && ds > a.end) return false;
    const [y, m, d] = ds.split("-").map(Number);
    const [, sm, sd] = a.date.split("-").map(Number);
    const sameDayOfMonth = d === Math.min(sd, daysInMonth(y, m)); // the 31st falls on the last day of short months
    switch (a.repeat) {
      case "daily": return true;
      case "weekly": {
        if (!String(a.days || "").includes(String(weekday(ds)))) return false;
        const weeks = diffDays(weekStart(ds), weekStart(a.date)) / 7;
        return weeks % (a.interval || 1) === 0;
      }
      case "monthly": return sameDayOfMonth;
      case "yearly": return m === sm && sameDayOfMonth;
    }
    return false;
  }

  // All-day activities come first, then chronological order.
  function activitiesOn(all, ds) {
    return Object.entries(all || {})
      .filter(([, a]) => occursOn(a, ds))
      .map(([id, a]) => ({ id, ...a }))
      .sort((x, y) => (x.time || "").localeCompare(y.time || "") ||
        (x.title || "").localeCompare(y.title || "", "sv") || x.id.localeCompare(y.id));
  }

  function isNight(time, night) {
    if (!night || !night.enabled || !night.start || !night.end || night.start === night.end) return false;
    return night.start < night.end
      ? time >= night.start && time < night.end
      : time >= night.start || time < night.end;
  }

  root.Schedule = { addDays, diffDays, today, timeOf, weekday, weekStart, weekDates, isoWeek, occursOn, activitiesOn, isNight };
  if (typeof module !== "undefined") module.exports = root.Schedule;
})(typeof window !== "undefined" ? window : globalThis);
