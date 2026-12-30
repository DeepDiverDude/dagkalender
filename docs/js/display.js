// The wall screen. Texts on this page are in Swedish because the person using it reads Swedish.
(function () {
  "use strict";
  const S = Schedule;
  const $ = id => document.getElementById(id);
  const DAYS = ["", "Måndag", "Tisdag", "Onsdag", "Torsdag", "Fredag", "Lördag", "Söndag"];
  const MONTHS = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"];
  const HINT = "Håll fingret på en aktivitet när den är klar";
  const HINT_KEEP = "Håll kvar fingret lite längre";
  const AWAKE_MS = 60000;   // how long the screen stays on after a touch at night
  const IDLE_MS = 90000;    // the week view returns to today after this long without a touch
  const NEXT_GRACE_MIN = 60; // without an end time, an activity counts as current for this long after its start

  const store = createStore();
  const isKioskHost = ["localhost", "127.0.0.1"].includes(location.hostname);
  const state = {
    activities: {}, settings: {}, done: {}, pending: {}, loaded: false,
    clockOk: true, connected: false, kiosk: false, date: "", view: "today", weekOf: "", openDay: "",
    lastTouch: 0, asleep: false, version: null
  };

  // ---- Local cache, so the screen works after a restart without internet ----
  const cacheKey = store.demo ? "display-demo" : "display";
  function loadCache() {
    try {
      const c = JSON.parse(localStorage.getItem(cacheKey));
      if (!c) return;
      Object.assign(state, { activities: c.activities || {}, settings: c.settings || {}, done: c.done || {}, pending: c.pending || {} });
      state.loaded = true;
    } catch {}
  }
  function saveCache() {
    const keep = S.addDays(S.today(), -14);
    const recent = o => Object.fromEntries(Object.entries(o).filter(([d]) => d >= keep));
    try {
      localStorage.setItem(cacheKey, JSON.stringify({
        activities: state.activities, settings: state.settings, done: recent(state.done), pending: state.pending
      }));
    } catch {}
  }

  // ---- Small helpers ----
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  const setText = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
  const dayMonth = ds => `${+ds.slice(8)} ${MONTHS[+ds.slice(5, 7) - 1]}`;
  const longDate = ds => `${dayMonth(ds)} ${ds.slice(0, 4)}`;
  const isDone = (ds, id) => !!(state.done[ds]?.[id] || state.pending[ds]?.[id]);
  const minutes = t => +t.slice(0, 2) * 60 + +t.slice(3);
  function dayPart(h) {
    if (h < 5) return "natt";
    if (h < 9) return "morgon";
    if (h < 12) return "förmiddag";
    if (h < 18) return "eftermiddag";
    if (h < 23) return "kväll";
    return "natt";
  }
  function relativeDay(ds) {
    const n = S.diffDays(ds, S.today());
    return { "-1": "igår", 0: "idag", 1: "imorgon" }[n] || (n > 0 ? `om ${n} dagar` : `för ${-n} dagar sedan`);
  }
  function relativeWeek(ds) {
    const n = S.diffDays(S.weekStart(ds), S.weekStart(S.today())) / 7;
    return { "-1": "Förra veckan", 0: "Den här veckan", 1: "Nästa vecka" }[n] || (n > 0 ? `Om ${n} veckor` : `För ${-n} veckor sedan`);
  }

  function applyColors() {
    const colors = Colors.apply(state.settings.colors), today = $("today").style;
    if (colors.mode === "same") {
      today.setProperty("--day", colors.same);
      today.setProperty("--on-day", Colors.textOn(colors.same));
    } else {
      today.removeProperty("--day");
      today.removeProperty("--on-day");
    }
  }

  // ---- Today ----
  function renderClock() {
    const now = new Date(), ds = S.today(now);
    const today = $("today"), clock = $("clock");
    clock.classList.toggle("waiting", !state.clockOk);
    if (!state.clockOk) {
      // A wrong time is worse than no time: the Pi has no clock of its own after a power cut.
      today.removeAttribute("data-day");
      setText("clock", "Klockan ställs in. Vänta lite.");
      ["weekday", "daypart", "date"].forEach(id => setText(id, ""));
      return;
    }
    if (today.dataset.day !== String(S.weekday(ds))) today.dataset.day = S.weekday(ds);
    setText("weekday", DAYS[S.weekday(ds)]);
    setText("daypart", dayPart(now.getHours()));
    setText("clock", S.timeOf(now));
    setText("date", longDate(ds));
  }

  function findNext(items, ds) {
    const now = minutes(S.timeOf());
    const isOver = a => (a.endTime ? minutes(a.endTime) <= now : minutes(a.time) < now - NEXT_GRACE_MIN);
    return items.find(a => a.time && !isDone(ds, a.id) && !isOver(a));
  }

  function row(a, ds, interactive) {
    const n = el(interactive ? "button" : "div", "act");
    n.dataset.id = a.id;
    if (interactive) n.append(el("span", "fill"));
    const time = el("span", a.time ? "time" : "time allday", a.time || "Hela dagen");
    if (a.time && a.endTime) time.append(el("span", "until", "till " + a.endTime));
    n.append(time);
    n.append(el("span", "icon", a.icon || ""));
    const text = el("span");
    text.append(el("div", "title", a.title));
    if (a.note) text.append(el("div", "note", a.note));
    const mark = el("span", "mark");
    n.append(text, mark);
    if (isDone(ds, a.id)) {
      n.classList.add("done");
      const c = el("span", "check");
      c.setAttribute("role", "img");
      c.setAttribute("aria-label", "Klar");
      c.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 13l5 5L20 6"/></svg>';
      mark.append(c);
    }
    return n;
  }

  // ---- Making everything fit without scrolling ----
  // Finds the largest text size (and number of columns) at which nothing overflows.
  function overflows(boxes, texts) {
    return boxes.some(b => b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1) ||
      texts.some(t => t.scrollWidth > t.clientWidth + 1);
  }
  // Every test forces the browser to redo the layout, which is slow on a Raspberry Pi 3.
  // So tests are few, and results are remembered per content.
  function fit(host, boxes, max, columnChoices, setColumns) {
    const texts = [...host.querySelectorAll(".title")];
    boxes = [...boxes, ...host.querySelectorAll(".act")];
    const fits = px => { host.style.setProperty("--fit", px + "px"); return !overflows(boxes, texts); };
    let best = { size: 2, columns: columnChoices[0], split: false };
    // Words are kept whole unless a very long one would make all the text much smaller.
    for (const split of [false, true]) {
      host.classList.toggle("split-words", split);
      for (const columns of columnChoices) {
        setColumns(columns);
        // More columns must give clearly larger text, otherwise one test is enough to rule them out.
        let low = best.size * (split ? 1.6 : 1.12), high = max;
        if (low >= max || !fits(low)) continue;
        if (fits(high)) low = high;
        while (high / low > 1.025) {
          const middle = Math.sqrt(low * high);
          if (fits(middle)) low = middle; else high = middle;
        }
        best = { size: low, columns, split };
      }
    }
    return best;
  }
  const remembered = new Map();
  function fitOnce(key, host, boxes, setColumns, search) {
    key += `|${innerWidth}x${innerHeight}`;
    const use = best => {
      host.classList.toggle("split-words", best.split);
      setColumns(best.columns);
      host.style.setProperty("--fit", best.size + "px");
      return best;
    };
    // A remembered size is always checked: fonts may have loaded or the space may have changed since then.
    const known = remembered.get(key);
    if (known) use(known);
    if (known && !overflows([...boxes, ...host.querySelectorAll(".act")], [...host.querySelectorAll(".title")])) return known;
    const best = search();
    if (remembered.size > 60) remembered.clear();
    remembered.set(key, best);
    return use(best);
  }
  const contentKey = items => JSON.stringify(items.map(a => [a.title, a.note, a.icon, a.time, a.endTime]));
  function fitList(list, items, where) {
    const count = items.length;
    if (!count || !list.clientHeight) return null;
    const setColumns = columns => {
      list.style.setProperty("--columns", columns);
      list.style.setProperty("--rows", Math.ceil(count / columns));
    };
    return fitOnce(where + contentKey(items), list, [list], setColumns, () => {
      const max = Math.min(list.clientWidth / 11, list.clientHeight / 7);
      return fit(list, [list], max, [1, 2, 3].filter(c => c <= count), setColumns);
    });
  }

  let holding = null, renderedKey = "", fittedKey = "", rerenderWanted = false;
  function renderToday(force) {
    if (holding) { rerenderWanted = true; return; }
    const ds = S.today(), list = $("list");
    const items = state.clockOk ? S.activitiesOn(state.activities, ds) : [];
    const next = findNext(items, ds);
    const isNow = next && minutes(next.time) <= minutes(S.timeOf());
    const key = JSON.stringify([ds, state.clockOk, state.loaded, items, items.map(a => isDone(ds, a.id)), next?.id, isNow]);
    if (key === renderedKey && !force) return;
    renderedKey = key;
    list.replaceChildren(...items.map(a => {
      const n = row(a, ds, true);
      if (next && a.id === next.id) {
        n.classList.add("next");
        n.querySelector(".mark").append(el("span", "tag", isNow ? "Nu" : "Härnäst"));
      }
      return n;
    }));
    if (!items.length && state.clockOk) list.append(el("p", "empty", state.loaded ? "Inget inplanerat idag" : "Hämtar dagens aktiviteter"));
    if (!$("hint").classList.contains("loud")) $("hint").textContent = items.some(a => !isDone(ds, a.id)) ? HINT : "";
    const newFit = contentKey(items) + innerWidth + "x" + innerHeight;
    if (newFit !== fittedKey || force) {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      $("today").classList.remove("compact");
      const best = fitList(list, items, "today");
      if (best && best.size < 1.6 * rem) { $("today").classList.add("compact"); fitList(list, items, "compact"); }
      fittedKey = newFit;
    }
  }

  // ---- Press and hold to mark as done ----
  let hintTimer;
  // The instruction is for the person at the wall screen, not for family looking in from a phone.
  function showHint() { $("hint").hidden = !(state.kiosk || role === "display"); }
  function cancelHold(tooShort) {
    if (!holding) return;
    clearTimeout(holding.timer);
    holding.node.classList.remove("holding");
    holding = null;
    if (tooShort) {
      $("hint").textContent = HINT_KEEP;
      $("hint").classList.add("loud");
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => { $("hint").classList.remove("loud"); renderToday(true); }, 4000);
    }
    if (rerenderWanted) { rerenderWanted = false; renderToday(); }
  }
  $("list").addEventListener("pointerdown", e => {
    const node = e.target.closest(".act");
    if (!node || node.classList.contains("done") || holding || !e.isPrimary) return;
    const seconds = Math.min(5, Math.max(0.5, +state.settings.holdSeconds || 1.5));
    node.style.setProperty("--hold", seconds + "s");
    const ds = S.today(), id = node.dataset.id;
    holding = { node, x: e.clientX, y: e.clientY, timer: setTimeout(() => { cancelHold(false); ask(ds, id); }, seconds * 1000) };
    node.classList.add("holding");
  });
  addEventListener("pointermove", e => {
    if (holding && Math.hypot(e.clientX - holding.x, e.clientY - holding.y) > 40) cancelHold(false);
  });
  addEventListener("pointerup", () => cancelHold(true));
  addEventListener("pointercancel", () => cancelHold(false));
  addEventListener("contextmenu", e => { if (!e.target.closest("input")) e.preventDefault(); });

  // The question must be answered before anything is saved.
  let asked = null;
  function ask(ds, id) {
    const a = state.activities[id];
    if (!a) return;
    asked = { ds, id, at: Date.now() };
    $("ask-icon").textContent = a.icon || "";
    $("ask-title").textContent = a.title;
    $("ask").hidden = false;
  }
  function closeAsk() { asked = null; $("ask").hidden = true; }
  // The finger is still down when the question appears; ignore taps until it has settled.
  const answer = fn => () => { if (asked && Date.now() - asked.at > 500) fn(); };
  $("ask-no").addEventListener("click", answer(closeAsk));
  $("ask-yes").addEventListener("click", answer(() => { const { ds, id } = asked; closeAsk(); markDone(ds, id); }));

  function markDone(ds, id) {
    (state.pending[ds] ??= {})[id] = Date.now();
    saveCache();
    renderAll();
    sendPending();
  }
  // Marks made while offline are kept locally and sent when the connection returns.
  function sendPending() {
    for (const [ds, ids] of Object.entries(state.pending)) {
      for (const [id, at] of Object.entries(ids)) {
        store.set(`done/${ds}/${id}`, at).then(() => {
          (state.done[ds] ??= {})[id] = at;
          forget(ds, id);
        }).catch(err => { console.error("Could not save", err); if (err.code === "PERMISSION_DENIED") forget(ds, id); });
      }
    }
  }
  function forget(ds, id) {
    if (!state.pending[ds]) return;
    delete state.pending[ds][id];
    if (!Object.keys(state.pending[ds]).length) delete state.pending[ds];
    renderSoon();
  }

  // ---- Week ----
  let stopWeek = [];
  function openWeek(ds) {
    state.view = "week";
    state.weekOf = S.weekStart(ds);
    state.openDay = "";
    stopWeek.forEach(stop => stop());
    stopWeek = S.weekDates(ds).filter(d => d !== state.date).map(d => watchDone(d));
    renderAll();
  }
  function closeWeek() {
    stopWeek.forEach(stop => stop());
    stopWeek = [];
    state.view = "today";
    renderAll();
  }
  let weekKey = "";
  function renderWeek() {
    const body = $("week-body"), single = !!state.openDay;
    const days = (single ? [state.openDay] : S.weekDates(state.weekOf))
      .map(ds => ({ ds, items: S.activitiesOn(state.activities, ds) }));
    const key = JSON.stringify([S.today(), single, innerWidth, innerHeight, days.map(d => [d, d.items.map(a => isDone(d.ds, a.id))])]);
    if (key === weekKey) return;
    weekKey = key;
    body.classList.toggle("single", single);
    if (single) {
      const { ds, items } = days[0];
      $("week-title").textContent = `${DAYS[S.weekday(ds)]} ${dayMonth(ds)}`;
      $("week-range").textContent = relativeDay(ds);
      $("week-prev").textContent = "Tillbaka till veckan";
      $("week-next").hidden = true;
      const stripe = el("div", "stripe"), list = el("div", "list");
      stripe.dataset.day = S.weekday(ds);
      list.append(...(items.length ? items.map(a => row(a, ds, false)) : [el("p", "empty", "Inget inplanerat")]));
      body.replaceChildren(stripe, list);
      fitList(list, items, "day");
      return;
    }
    const dates = S.weekDates(state.weekOf);
    $("week-title").textContent = relativeWeek(state.weekOf);
    $("week-range").textContent = `Vecka ${S.isoWeek(state.weekOf)}` +
      (innerHeight > innerWidth ? "" : `, ${dayMonth(dates[0])} till ${dayMonth(dates[6])}`);
    $("week-prev").textContent = "← Veckan före";
    $("week-next").textContent = "Veckan efter →";
    $("week-next").hidden = false;
    body.replaceChildren(...days.map(({ ds, items: planned }) => {
      const d = el("button", "day");
      d.dataset.date = ds;
      const name = el("div", "day-name", DAYS[S.weekday(ds)]);
      name.dataset.day = S.weekday(ds);
      name.append(el("span", "", ds === S.today() ? "Idag" : dayMonth(ds).replace(/(\s\S{3})\S+/, "$1")));
      if (ds === S.today()) d.classList.add("is-today");
      const items = el("div", "day-items");
      items.append(...planned.map(a => {
        const n = el("div", isDone(ds, a.id) ? "item done" : "item");
        n.append(el("b", "", a.time ? a.time + (a.endTime ? "–" + a.endTime : "") : "Hela dagen"), el("i", "", isDone(ds, a.id) ? "✓" : a.icon || ""), el("span", "title", a.title));
        return n;
      }));
      d.append(name, items);
      return d;
    }));
    // One text size for the whole week, as large as the fullest day allows.
    const boxes = [...body.querySelectorAll(".day-items")];
    if (!boxes.some(b => b.children.length)) return;
    const upright = innerHeight > innerWidth;
    const setColumns = columns => boxes.forEach(b => {
      b.style.setProperty("--columns", columns);
      b.style.setProperty("--rows", Math.max(1, Math.ceil(b.children.length / columns)));
    });
    fitOnce("week" + days.map(d => contentKey(d.items)).join(), body, boxes, setColumns, () =>
      fit(body, boxes, upright ? innerWidth / 26 : innerWidth / 60, upright ? [1, 2, 3, 4] : [1, 2], setColumns));
  }
  $("open-week").addEventListener("click", () => openWeek(S.today()));
  $("week-close").addEventListener("click", closeWeek);
  $("week-prev").addEventListener("click", () => {
    if (state.openDay) { state.openDay = ""; renderWeek(); } else openWeek(S.addDays(state.weekOf, -7));
  });
  $("week-next").addEventListener("click", () => openWeek(S.addDays(state.weekOf, 7)));
  $("week-body").addEventListener("click", e => {
    const d = e.target.closest(".day");
    if (d) { state.openDay = d.dataset.date; renderWeek(); }
  });

  let renderTimer = 0;
  function renderSoon() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(() => { saveCache(); renderAll(); }, 50);
  }
  function renderAll() {
    $("today").hidden = state.view !== "today";
    $("week").hidden = state.view !== "week";
    renderClock();
    if (state.view === "week") renderWeek(); else renderToday();
  }

  // ---- Night: only the wall screen itself goes dark, never a remote browser ----
  async function local(path, body) {
    const r = await fetch(path, {
      method: body ? "POST" : "GET", headers: { "X-Kiosk": "1", "Content-Type": "application/json" },
      body: body && JSON.stringify(body), cache: "no-store"
    });
    if (!r.ok) throw new Error(path + " " + r.status);
    return r.json();
  }
  function touched() {
    state.lastTouch = Date.now();
    if (state.asleep) setAsleep(false);
  }
  let wakeTouch = false;
  // The first touch only wakes the screen; it must not press anything underneath.
  $("dark").addEventListener("pointerdown", e => { e.preventDefault(); wakeTouch = true; state.lastTouch = Date.now(); });
  $("dark").addEventListener("pointerup", () => { if (wakeTouch) { wakeTouch = false; touched(); } });
  $("dark").addEventListener("pointercancel", () => { if (wakeTouch) { wakeTouch = false; touched(); } });
  addEventListener("pointerdown", () => { state.lastTouch = Date.now(); }, true);

  function setAsleep(asleep) {
    state.asleep = asleep;
    $("dark").hidden = !asleep;
    if (asleep) { cancelHold(false); closeAsk(); if (state.view === "week") closeWeek(); } else renderAll();
    sendScreen();
  }
  let sending = false;
  async function sendScreen() {
    if (!state.kiosk || sending) return;
    sending = true;
    try {
      const r = await local("/api/screen", { on: !state.asleep });
      // The local server also listens to the touch panel, in case the browser gets no touches while the panel is off.
      if (r.touched && state.asleep) { sending = false; touched(); return; }
    } catch (err) { console.error(err); }
    sending = false;
  }

  // ---- Reminder sound: only from the wall screen, and never at night ----
  const volume = () => (state.settings.volume ?? 70) / 100;
  let chime = null;
  try { chime = JSON.parse(localStorage.getItem("chime")); } catch {}
  function checkChime(ds, time, night) {
    if (!state.kiosk || !state.clockOk || !state.loaded || night) return;
    const result = Chime.step(chime, S.activitiesOn(state.activities, ds), a => isDone(ds, a.id), ds, time, Date.now());
    if (JSON.stringify(result.state) !== JSON.stringify(chime)) {
      chime = result.state;
      try { localStorage.setItem("chime", JSON.stringify(chime)); } catch {}
    }
    if (result.ring) Chime.play(volume());
  }
  // The admin page can ask for a test sound by writing a new number here.
  let testSeen;
  function checkTestSound() {
    const test = state.settings.testSound || 0;
    if (testSeen !== undefined && test && test !== testSeen && state.kiosk) Chime.play(volume());
    testSeen = test;
  }

  // ---- Clockwork ----
  let ticks = 0, lastMinute = "";
  function tick() {
    ticks++;
    const now = new Date(), ds = S.today(now);
    if (ds !== state.date) { state.date = ds; closeAsk(); watchToday(); if (state.view === "week") closeWeek(); }
    const idle = Date.now() - state.lastTouch;
    const night = state.kiosk && state.clockOk && S.isNight(S.timeOf(now), state.settings.night);
    if (night && !state.asleep && idle > AWAKE_MS) setAsleep(true);
    if (!night && state.asleep) setAsleep(false);
    if (asked && idle > AWAKE_MS) closeAsk();
    if (!state.asleep) {
      if (state.view === "week" && idle > IDLE_MS) closeWeek();
      renderClock();
      const minute = S.timeOf(now) + state.clockOk;
      if (minute !== lastMinute) { lastMinute = minute; if (state.view === "today") renderToday(); }
    }
    if (ticks % 5 === 0) checkChime(ds, S.timeOf(now), night);
    if (state.asleep ? ticks % 2 === 0 : ticks % 30 === 0) sendScreen();
    if (state.kiosk && ticks % 20 === 0) checkLocal();
    showNotice();
  }

  async function checkLocal() {
    try {
      const s = await local("/api/status");
      state.kiosk = true;
      state.clockOk = s.clockOk;
      document.body.classList.add("kiosk");
      if (state.version && s.version !== state.version && Date.now() - state.lastTouch > AWAKE_MS) location.reload();
      state.version ??= s.version;
    } catch (err) { console.error(err); }
  }

  // Green or red dot for admins looking in from a phone or computer. Grey: this device is offline and cannot know.
  let screenStatus = null;
  function showScreenDot() {
    const dot = $("screen-dot"), known = state.connected && screenStatus;
    dot.hidden = state.kiosk || role !== "admin";
    dot.className = "screen-dot" + (known ? (screenStatus.online ? " on" : " off") : "");
    dot.title = known ? (screenStatus.online ? "Skärmen är ansluten" : "Skärmen är frånkopplad") : "Skärmens anslutning är okänd";
    dot.setAttribute("aria-label", dot.title);
  }

  let role = null, authProblem = "", offlineSince = 0;
  function showNotice() {
    offlineSince = state.connected ? 0 : offlineSince || Date.now();
    const text = store.demo ? "Demoläge" : authProblem ||
      (offlineSince && Date.now() - offlineSince > 60000 ? "Ingen internetanslutning" : "");
    setText("notice", text);
    if ($("notice").hidden !== !text) $("notice").hidden = !text;
  }

  // ---- Data ----
  const gone = err => console.error("Lost access", err);
  function watchDone(ds) {
    return store.watch(`done/${ds}`, v => { state.done[ds] = v || {}; renderSoon(); }, gone);
  }
  let stopToday = null;
  function watchToday() {
    if (!role) return;
    stopToday?.();
    stopToday = watchDone(state.date);
  }
  let started = false;
  function startData() {
    if (started) return;
    started = true;
    store.watch("activities", v => { state.activities = v || {}; state.loaded = true; renderSoon(); }, gone);
    store.watch("settings", v => { state.settings = v || {}; saveCache(); applyColors(); checkTestSound(); }, gone);
    watchToday();
    if (role === "admin" && !state.kiosk) store.watch("status", v => { screenStatus = v; showScreenDot(); }, gone);
    store.onConnected(up => {
      state.connected = up;
      showScreenDot();
      if (!up) return;
      sendPending();
      if (state.kiosk) store.reportOnline().catch(gone);
    });
  }

  async function autoLogin() {
    try {
      const c = await local("/api/credentials");
      await store.signIn(c.email, c.password);
      authProblem = "";
    } catch (err) {
      console.error(err);
      authProblem = err.code === "auth/network-request-failed" ? "" : "Skärmen är inte inloggad";
      setTimeout(autoLogin, 30000); // never show a login form on the wall
    }
  }
  $("login").addEventListener("submit", async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    $("login-error").textContent = "";
    try { await store.signIn(f.get("email"), f.get("password")); }
    catch { $("login-error").textContent = "Det gick inte att logga in. Kontrollera e-post och lösenord."; }
  });

  async function main() {
    loadCache();
    applyColors();
    state.date = S.today();
    if (isKioskHost) await checkLocal();
    $("admin-link").hidden = state.kiosk;
    showHint();
    renderAll();
    setInterval(tick, 1000);
    addEventListener("resize", () => { renderAll(); renderToday(true); });
    // Sizes measured before the fonts arrived are wrong, so measure again.
    const measureAgain = () => { remembered.clear(); weekKey = ""; renderAll(); renderToday(true); };
    document.fonts?.ready.then(measureAgain);
    document.fonts?.addEventListener("loadingdone", measureAgain);
    // Safety net: whenever the list gets another size, make sure that nothing is cut off.
    new ResizeObserver(() => {
      const list = $("list");
      if (state.view === "today" && list.clientHeight && overflows([list, ...list.querySelectorAll(".act")], [])) renderToday(true);
    }).observe($("list"));
    let stopRole = null;
    store.onUser(user => {
      stopRole?.();
      $("login").hidden = !!user || state.kiosk;
      if (!user) { if (state.kiosk) autoLogin(); return; }
      stopRole = store.watchRole(user.uid, r => {
        role = r;
        authProblem = r ? "" : "Kontot saknar behörighet";
        showHint();
        showScreenDot();
        renderToday(true);
        if (r) startData();
      }, gone);
    });
  }
  main();
})();
