(function () {
  "use strict";
  const S = Schedule;
  const $ = id => document.getElementById(id);
  const DEFAULT_PIN = "1234";
  const LOCK_AFTER_MS = 5 * 60000;
  const ICONS = ["", "💊", "🥣", "🍽️", "🍲", "☕", "🚿", "🪥", "👕", "🚶", "🏠", "👩‍⚕️", "🏥", "🦷", "💇", "📞", "👪", "🎂", "🎵", "📺", "📖", "🛒", "🧹", "🧽", "🧺", "🛏️", "🏋️", "🤸", "🚴", "🏊", "🗑️", "🐕", "🌷", "🚗", "🚌", "⛪", "🎣", "😴"];

  const store = createStore();
  const state = { activities: {}, settings: {}, done: {}, status: null, weekOf: S.weekStart(S.today()), tab: "week", unlocked: false, pin: undefined, connected: false };

  let lang = "en";
  try { lang = localStorage.getItem("admin-lang") || "en"; } catch {}
  const t = (key, ...args) => ADMIN_TEXTS[lang][key].replace(/\{(\d)\}/g, (_, i) => args[i]);
  const formatDate = (ds, options) => new Date(ds + "T12:00:00Z").toLocaleDateString(t("locale"), { timeZone: "UTC", ...options });
  const cap = s => s[0].toUpperCase() + s.slice(1);
  const dayName = (ds, weekday = "long") => cap(formatDate(ds, { weekday }));
  const shortDate = ds => formatDate(ds, { day: "numeric", month: "long" });

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  let toastTimer;
  function toast(text) {
    // An open dialog covers the page, so the message has to be placed inside it.
    ($("editor").open ? $("editor") : document.body).append($("toast"));
    $("toast").textContent = text;
    $("toast").hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $("toast").hidden = true; }, 3500);
  }
  // Firebase queues writes while offline, which would look like nothing happened. Report that as a failure instead.
  async function save(path, value, message) {
    try {
      if (!state.connected) throw new Error("offline");
      await store.set(path, value);
      if (message) toast(message);
      return true;
    } catch (err) { console.error(err); toast(t("saveFailed")); return false; }
  }

  // ---- Rendering ----
  function applyTexts() {
    document.documentElement.lang = lang;
    document.title = t("pageTitle");
    document.querySelectorAll("[data-t]").forEach(n => { n.textContent = t(n.dataset.t); });
    document.querySelectorAll("[data-label]").forEach(n => n.setAttribute("aria-label", t(n.dataset.label)));
    $("lang").textContent = t("other");
    $("icons").replaceChildren(...ICONS.map(i => choice("radio", "icon", i, i || t("noIcon"))));
    const monday = S.weekStart(S.today());
    const picked = [...document.querySelectorAll("#day-colors input")].map(i => i.value);
    $("day-colors").replaceChildren(...Colors.DEFAULT_DAYS.map((c, i) => {
      const n = el("label", "", dayName(S.addDays(monday, i))), input = el("input");
      Object.assign(input, { type: "color", name: "dayColor", value: picked[i] || c });
      n.append(input);
      return n;
    }));
    $("weekdays").replaceChildren(...[1, 2, 3, 4, 5, 6, 7].map(d => {
      const n = choice("checkbox", "days", d, dayName(S.addDays(monday, d - 1), "short"));
      n.dataset.day = d;
      return n;
    }));
    render();
  }
  function choice(type, name, value, label) {
    const n = el("label"), input = el("input");
    Object.assign(input, { type, name, value });
    n.append(input, el("span", "", label));
    return n;
  }
  function render() {
    $("demo").hidden = !store.demo;
    $("app").hidden = !state.unlocked;
    if (!state.unlocked) return;
    document.querySelectorAll("#tabs button").forEach(b => {
      if (b.dataset.tab === state.tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
      $("tab-" + b.dataset.tab).hidden = b.dataset.tab !== state.tab;
    });
    const st = state.status, status = $("screen-status");
    status.className = !st ? "" : st.online ? "on" : "off";
    status.textContent = !st ? t("screenNever") : st.online ? t("screenOn")
      : t("screenOff", new Date(st.seen).toLocaleString(t("locale"), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }));
    renderWeek();
    renderAll();
    $("pin-default").hidden = (state.pin || DEFAULT_PIN) !== DEFAULT_PIN;
  }
  function repeatText(a) {
    if (a.repeat === "weekly") {
      const monday = S.weekStart(S.today());
      const days = [...String(a.days)].map(d => dayName(S.addDays(monday, d - 1), "short")).join(", ");
      return `${days}, ${t("every" + (a.interval || 1)).toLowerCase()}`;
    }
    if (a.repeat === "once") return `${dayName(a.date)} ${formatDate(a.date, { day: "numeric", month: "long", year: "numeric" })}`;
    if (a.repeat === "daily") return t("daily");
    return `${t(a.repeat)}: ${formatDate(a.date, a.repeat === "yearly" ? { day: "numeric", month: "long" } : { day: "numeric" })}`;
  }
  function activityButton(a, sub, right) {
    const b = el("button", "act");
    b.type = "button";
    const text = el("span", "", a.title);
    if (sub) text.append(el("small", "", sub));
    const time = el("b", "", a.time || t("allDay").split(",")[0]);
    if (a.time && a.endTime) time.append(el("small", "", t("until", a.endTime)));
    b.append(time, el("span", "", a.icon || ""), text);
    if (right) b.append(el("span", "ok", right));
    return b;
  }
  function renderWeek() {
    const dates = S.weekDates(state.weekOf);
    $("week-title").textContent = t("weekNo", S.isoWeek(state.weekOf));
    $("week-range").textContent = `${shortDate(dates[0])} – ${shortDate(dates[6])}`;
    $("this-week").hidden = state.weekOf === S.weekStart(S.today());
    $("days").replaceChildren(...dates.map(ds => {
      const day = el("section", "day"), name = el("h2", "", dayName(ds)), list = el("div", "day-list");
      name.dataset.day = S.weekday(ds);
      name.append(el("span", "", ds === S.today() ? `${t("today")}, ${shortDate(ds)}` : shortDate(ds)));
      if (ds === S.today()) day.classList.add("is-today");
      const items = S.activitiesOn(state.activities, ds);
      for (const a of items) {
        const at = state.done[ds]?.[a.id];
        const b = activityButton(a, a.note, at ? "✓ " + t("doneAt", S.timeOf(new Date(at))) : "");
        b.addEventListener("click", () => openEditor(a.id, ds));
        list.append(b);
      }
      if (!items.length) list.append(el("p", "nothing", t("nothing")));
      const add = el("button", "add-day", "+ " + t("add"));
      add.addEventListener("click", () => openEditor(null, ds));
      list.append(add);
      day.append(name, list);
      return day;
    }));
  }
  function renderAll() {
    const today = S.today();
    const isOld = a => (a.repeat === "once" ? a.date < today : !!a.end && a.end < today);
    const items = Object.entries(state.activities).map(([id, a]) => ({ id, ...a, old: isOld(a) }))
      .sort((x, y) => x.old - y.old || (x.time || "").localeCompare(y.time || "") || x.title.localeCompare(y.title, "sv"));
    $("all").replaceChildren(...items.map(a => {
      const b = activityButton(a, repeatText(a) + (a.old ? ` (${t("ended").toLowerCase()})` : ""));
      if (a.old) b.classList.add("old");
      b.addEventListener("click", () => openEditor(a.id));
      return b;
    }));
    if (!items.length) $("all").append(el("p", "nothing", t("noActivities")));
  }
  function fillSettings() {
    const f = $("settings").elements, n = state.settings.night || {};
    f.enabled.checked = !!n.enabled;
    f.start.value = n.start || "22:00";
    f.end.value = n.end || "07:00";
    f.holdSeconds.value = state.settings.holdSeconds || 1.5;
    fillColors(state.settings.colors);
  }

  function fillColors(setting) {
    const colors = Colors.read(setting), f = $("settings").elements;
    f.colorMode.value = colors.mode;
    f.same.value = colors.same;
    document.querySelectorAll("#day-colors input").forEach((input, i) => { input.value = colors.days[i]; });
    showColorMode();
  }
  function showColorMode() {
    const mode = $("settings").elements.colorMode.value;
    $("day-colors").hidden = mode !== "weekday";
    $("same-color").hidden = mode !== "same";
  }

  // ---- Editor ----
  const form = $("form"), f = form.elements;
  let editing = null; // { id, ds }
  function openEditor(id, ds) {
    const a = id ? state.activities[id] : null;
    editing = { id, ds };
    form.reset();
    form.querySelector(".error").textContent = "";
    $("form-title").textContent = t(id ? "editActivity" : "addActivity");
    $("delete").hidden = !id;
    const start = a?.date || ds || S.today();
    f.title.value = a?.title || "";
    f.note.value = a?.note || "";
    f.allDay.checked = !!a && !a.time;
    f.time.value = a?.time || "";
    f.endTime.value = a?.endTime || "";
    f.repeat.value = a?.repeat || "once";
    f.date.value = start;
    f.end.value = a?.end || "";
    f.interval.value = a?.interval || 1;
    const icon = a?.icon || "";
    if (![...form.querySelectorAll("[name=icon]")].some(i => i.value === icon)) $("icons").append(choice("radio", "icon", icon, icon));
    form.querySelectorAll("[name=icon]").forEach(i => { i.checked = i.value === icon; });
    const days = a?.days || String(S.weekday(start));
    form.querySelectorAll("[name=days]").forEach(d => { d.checked = days.includes(d.value); });
    $("occurrence").hidden = !(id && ds);
    if (id && ds) {
      $("occurrence-date").textContent = `${dayName(ds)} ${shortDate(ds)}`;
      $("toggle-done").textContent = t(state.done[ds]?.[id] ? "unmarkDone" : "markDone");
      $("skip").hidden = a.repeat === "once";
    }
    updateForm();
    $("editor").showModal();
    if (!id) f.title.focus();
  }
  function updateForm() {
    const once = f.repeat.value === "once";
    $("time-field").hidden = f.allDay.checked;
    $("weekly").hidden = f.repeat.value !== "weekly";
    $("end-field").hidden = once;
    $("date-label").textContent = t(once ? "date" : "startDate");
    $("night-warning").hidden = f.allDay.checked || !f.time.value || !S.isNight(f.time.value, state.settings.night);
  }
  form.addEventListener("input", updateForm);
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const fail = key => { form.querySelector(".error").textContent = t(key); };
    const days = [...form.querySelectorAll("[name=days]:checked")].map(d => d.value).join("");
    const repeat = f.repeat.value;
    if (!f.title.value.trim()) return;
    if (!f.allDay.checked && !f.time.value) return fail("pickTime");
    if (!f.allDay.checked && f.endTime.value && f.endTime.value <= f.time.value) return fail("endTimeBefore");
    if (repeat === "weekly" && !days) return fail("pickDay");
    if (repeat !== "once" && f.end.value && f.end.value < f.date.value) return fail("endBefore");
    const a = {
      title: f.title.value.trim(), icon: form.querySelector("[name=icon]:checked")?.value || "", note: f.note.value.trim(),
      time: f.allDay.checked ? "" : f.time.value, repeat, date: f.date.value
    };
    if (a.time && f.endTime.value) a.endTime = f.endTime.value;
    if (repeat === "weekly") { a.days = days; a.interval = +f.interval.value; }
    if (repeat !== "once" && f.end.value) a.end = f.end.value;
    const old = editing.id && state.activities[editing.id];
    if (repeat !== "once" && old?.skip) a.skip = old.skip;
    if (await save("activities/" + (editing.id || store.newId()), a, t("saved"))) $("editor").close();
  });
  $("cancel").addEventListener("click", () => $("editor").close());
  $("editor").addEventListener("close", () => document.body.append($("toast")));
  $("delete").addEventListener("click", async () => {
    if (!confirm(t("confirmDelete", state.activities[editing.id].title))) return;
    if (await save("activities/" + editing.id, null, t("deleted"))) $("editor").close();
  });
  $("toggle-done").addEventListener("click", async () => {
    const { id, ds } = editing, at = state.done[ds]?.[id];
    if (await save(`done/${ds}/${id}`, at ? null : Date.now(), t("saved"))) $("editor").close();
  });
  $("skip").addEventListener("click", async () => {
    if (await save(`activities/${editing.id}/skip/${editing.ds}`, true, t("skipped"))) $("editor").close();
  });

  // ---- Settings ----
  $("settings").addEventListener("input", showColorMode);
  $("reset-colors").addEventListener("click", () => fillColors(null));
  $("settings").addEventListener("submit", e => {
    e.preventDefault();
    const s = e.target.elements;
    const colors = {
      mode: s.colorMode.value, same: s.same.value,
      days: [...document.querySelectorAll("#day-colors input")].map(i => i.value).join(",")
    };
    save("settings", { colors, holdSeconds: +s.holdSeconds.value, night: { enabled: s.enabled.checked, start: s.start.value, end: s.end.value } }, t("saved"));
  });
  $("change-pin").addEventListener("submit", async e => {
    e.preventDefault();
    const p = e.target.elements, error = e.target.querySelector(".error");
    error.textContent = "";
    if (p.a.value !== p.b.value) { error.textContent = t("pinMismatch"); return; }
    try {
      if (!state.connected) throw new Error("offline");
      await store.setPin(p.a.value);
      state.pin = p.a.value;
      e.target.reset();
      render();
      toast(t("saved"));
    } catch (err) { console.error(err); toast(t("saveFailed")); }
  });

  // ---- Navigation ----
  let stopDone = [];
  function goToWeek(ds) {
    state.weekOf = S.weekStart(ds);
    stopDone.forEach(stop => stop());
    stopDone = S.weekDates(ds).map(d => store.watch("done/" + d, v => { state.done[d] = v || {}; render(); }, console.error));
    render();
  }
  $("prev").addEventListener("click", () => goToWeek(S.addDays(state.weekOf, -7)));
  $("next").addEventListener("click", () => goToWeek(S.addDays(state.weekOf, 7)));
  $("this-week").addEventListener("click", () => goToWeek(S.today()));
  $("add").addEventListener("click", () => openEditor(null));
  $("tabs").addEventListener("click", e => {
    const tab = e.target.dataset.tab;
    if (!tab) return;
    state.tab = tab;
    if (tab === "settings") fillSettings();
    render();
  });
  $("lang").addEventListener("click", () => {
    lang = lang === "en" ? "sv" : "en";
    try { localStorage.setItem("admin-lang", lang); } catch {}
    applyTexts();
  });

  // ---- Login and PIN ----
  $("login").addEventListener("submit", async e => {
    e.preventDefault();
    const form = e.target, error = form.querySelector(".error");
    error.textContent = "";
    try { await store.signIn(form.elements.email.value, form.elements.password.value); form.reset(); }
    catch (err) { console.error(err); error.textContent = t("loginFailed"); }
  });
  let wrong = 0, waitUntil = 0;
  $("pin").addEventListener("submit", e => {
    e.preventDefault();
    const input = e.target.elements.pin, error = e.target.querySelector(".error"), typed = input.value;
    input.value = "";
    if (Date.now() < waitUntil) { error.textContent = t("pinWait"); return; }
    if (state.pin === undefined) { error.textContent = t("noConnection"); return; }
    if (typed !== (state.pin || DEFAULT_PIN)) {
      error.textContent = t("wrongPin");
      if (++wrong >= 5) { wrong = 0; waitUntil = Date.now() + 30000; error.textContent = t("pinWait"); }
      return;
    }
    wrong = 0;
    error.textContent = "";
    lastUse = Date.now();
    state.unlocked = true;
    $("pin").hidden = true;
    startData();
    goToWeek(state.weekOf);
  });
  function lock() {
    if ($("editor").open) $("editor").close();
    state.unlocked = false;
    $("pin").hidden = false;
    render();
    $("pin").elements.pin.focus();
  }
  $("lock").addEventListener("click", lock);
  const logout = () => store.demo ? lock() : store.signOut().then(() => location.reload());
  $("logout").addEventListener("click", logout);
  $("pin-logout").addEventListener("click", logout);
  let lastUse = Date.now();
  ["pointerdown", "keydown"].forEach(type => addEventListener(type, () => { lastUse = Date.now(); }, true));
  const checkIdle = () => { if (state.unlocked && Date.now() - lastUse > LOCK_AFTER_MS) lock(); };
  setInterval(checkIdle, 5000);
  document.addEventListener("visibilitychange", checkIdle);

  let started = false;
  function startData() {
    if (started) return;
    started = true;
    store.watch("activities", v => { state.activities = v || {}; render(); }, console.error);
    store.watch("settings", v => { state.settings = v || {}; Colors.apply(state.settings.colors); }, console.error);
    store.watch("status", v => { state.status = v; render(); }, console.error);
  }
  applyTexts();
  store.onConnected(up => { state.connected = up; });
  store.onUser(user => {
    $("login").hidden = !!user;
    if (!user) return;
    const denied = async () => { await store.signOut(); $("login").querySelector(".error").textContent = t("noAccess"); };
    store.watchRole(user.uid, role => {
      if (role !== "admin") return denied();
      if (state.unlocked) return;
      $("pin").hidden = false;
      $("pin").elements.pin.focus();
      store.watchPin(pin => { state.pin = pin; if (state.unlocked) render(); }, console.error);
    }, denied);
  });
})();
