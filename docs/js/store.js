// Data access. Same interface for Firebase and for demo mode (localStorage).
(function () {
  "use strict";
  const ROOT = "calendar";
  const cfg = window.FIREBASE_CONFIG || {};
  const isDemo = !cfg.apiKey || new URLSearchParams(location.search).has("demo");

  function firebaseStore() {
    const app = FB.initializeApp(cfg);
    const auth = FB.getAuth(app);
    const db = FB.getDatabase(app);
    if (cfg.emulator) {
      FB.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
      FB.connectDatabaseEmulator(db, "127.0.0.1", 9000);
    }
    const at = path => FB.ref(db, `${ROOT}/${path}`);
    return {
      demo: false,
      onUser: cb => FB.onAuthStateChanged(auth, cb),
      signIn: (email, password) => FB.signInWithEmailAndPassword(auth, email, password),
      signOut: () => FB.signOut(auth),
      watchRole: (uid, cb, fail) => FB.onValue(FB.ref(db, `members/${uid}`), s => cb(s.val()), fail),
      watch: (path, cb, fail) => FB.onValue(at(path), s => cb(s.val()), fail),
      set: (path, value) => FB.set(at(path), value),
      // The PIN lives outside "calendar" so the wall screen's account cannot read it.
      watchPin: (cb, fail) => FB.onValue(FB.ref(db, "admin/pin"), s => cb(s.val()), fail),
      setPin: pin => FB.set(FB.ref(db, "admin/pin"), pin),
      newId: () => FB.push(at("activities")).key,
      onConnected: cb => FB.onValue(FB.ref(db, ".info/connected"), s => cb(!!s.val())),
      // Lets the admin page show whether the wall screen is running.
      reportOnline: () => Promise.all([
        FB.onDisconnect(at("status")).set({ online: false, seen: FB.serverTimestamp() }),
        FB.set(at("status"), { online: true, seen: FB.serverTimestamp() })
      ])
    };
  }

  function demoStore() {
    const KEY = "calendar-demo";
    const watchers = new Set();
    const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
    let memory = read() || seed();
    const get = path => path.split("/").reduce((n, k) => (n == null ? null : n[k] ?? null), memory);
    const notify = () => watchers.forEach(w => w.cb(get(w.path)));
    window.addEventListener("storage", e => { if (e.key === KEY) { memory = read() || seed(); notify(); } });
    return {
      demo: true,
      onUser: cb => setTimeout(() => cb({ uid: "demo", email: "demo" })),
      signIn: async () => {}, signOut: async () => {},
      watchRole: (uid, cb) => { setTimeout(() => cb("admin")); return () => {}; },
      watch: (path, cb) => {
        const w = { path, cb };
        watchers.add(w);
        setTimeout(() => watchers.has(w) && cb(get(path)));
        return () => watchers.delete(w);
      },
      set: async (path, value) => {
        const keys = path.split("/"), last = keys.pop();
        const parent = keys.reduce((n, k) => (n[k] ??= {}), memory);
        if (value == null) delete parent[last]; else parent[last] = value;
        try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch {}
        notify();
      },
      watchPin: cb => { setTimeout(() => cb(memory.pin || null)); return () => {}; },
      setPin: async pin => { memory.pin = pin; try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch {} },
      newId: () => "a" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      onConnected: cb => setTimeout(() => cb(true)),
      reportOnline: async () => {}
    };
  }

  function seed() {
    const start = Schedule.addDays(Schedule.weekStart(Schedule.today()), -14);
    const daily = (time, title, icon, note = "") => ({ time, title, icon, note, repeat: "daily", date: start });
    const weekly = (time, title, icon, days, interval = 1, note = "") => ({ time, title, icon, note, repeat: "weekly", days, interval, date: start });
    return {
      activities: {
        a1: daily("08:00", "Frukost", "🥣"),
        a2: daily("08:30", "Ta medicin", "💊", "Ligger i den blå dosetten"),
        a3: daily("12:00", "Lunch", "🍽️"),
        a4: weekly("14:00", "Promenad", "🚶", "246", 1, "Eva kommer och hämtar"),
        a5: weekly("10:00", "Hemtjänsten kommer", "🏠", "15"),
        a6: daily("17:30", "Middag", "🍲"),
        a7: weekly("15:00", "Fika med Karin", "☕", "3", 2),
        a8: weekly("19:00", "Ring Daniel", "📞", "27")
      },
      settings: { holdSeconds: 1.5, night: { enabled: true, start: "22:00", end: "07:00" } },
      status: { online: true, seen: Date.now() },
      done: {}
    };
  }

  window.createStore = () => (isDemo ? demoStore() : firebaseStore());
})();
