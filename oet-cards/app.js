// OET picture cards: the page. Words: words.json · pictures: pics.json + pics/*.jpg (sheets) · schedule: srs.js
import * as S from "./srs.js?v=3";
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
const btn = (text, cls, fn) => { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; };
const num = (n) => Number(n).toLocaleString("en");
const TOUCH = matchMedia("(pointer: coarse)").matches;
const root = $("#app");
const DECKS = { r: ["ملف القراءة", "Reading"], l: ["ملف الاستماع", "Listening"] }; // one deck per file: its own words, numbers, rounds and search
const GROUPS = { 0: "كل الكلمات", 1: "من امتحانات سابقة", 2: "من نماذج التدريب", 3: "كلمات إضافية" };
const NEW = [5, 10, 20, 30, 0], REVIEWS = [10, 20, 50, 0], ROUND = 20, GAP = 3, PILE = 50;

let words = [], byId = new Map(), pics = { cols: 1, rows: 1, items: {} };
let P = {}, T = {}, prefs = { deck: "r", group: 0, per: 20, reviews: 0, ar: false }, screen = null, onKey = null;

// ───── what is kept: at once in this browser, and in the page's own private store so every device has it ─────
const KEY = "oet-cards:1", PREFS = "oet-cards:prefs", CHUNK = 100;
const local = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or blocked */ } } };
let docs = null, dirty = new Set(), timer = 0, writing = false;
const chunkOf = (id) => Math.floor(id / CHUNK);
const syncLine = (t) => { const n = $("#sync"); if (n) n.textContent = t; };
let syncText = "التقدّم محفوظ في هذا المتصفح.";
const setSync = (t) => { syncText = t; syncLine(t); };
// T: words whose answer was undone (kept with its time, so another device does not bring the answer back)
const sift = (all) => { P = {}; T = {}; for (const [k, v] of Object.entries(all || {})) (v.gone ? T : P)[k] = v; };
function keep(id, p) {
  delete P[id]; delete T[id]; (p.gone ? T : P)[id] = p; local.set(KEY, { ...P, ...T }); dirty.add(chunkOf(id));
  clearTimeout(timer); timer = setTimeout(flush, 1500);
}
const savePrefs = () => local.set(PREFS, prefs);
async function flush() {
  if (!docs || writing || !dirty.size) return;
  writing = true;
  for (const c of [...dirty]) {
    dirty.delete(c);
    const part = Object.fromEntries(Object.entries({ ...P, ...T }).filter(([id]) => chunkOf(+id) === c));
    try { await docs(c).set({ w: JSON.stringify(part) }); setSync("التقدّم محفوظ في حسابك، ويظهر على كل أجهزتك."); }
    catch { dirty.add(c); setSync("تعذّر الحفظ في حسابك الآن. التقدّم محفوظ في هذا المتصفح، وتُعاد المحاولة."); clearTimeout(timer); timer = setTimeout(flush, 30000); break; }
  }
  writing = false;
}
async function connect() {
  const c = window.claude; if (!c?.use) return;
  const [db, user] = await Promise.all([c.use("db"), c.use("user")]);
  const me = db && user ? await user.id() : null;
  if (!me) return;
  const at = (n) => db.doc(`data/users/${me}/p${String(n).padStart(2, "0")}`);
  const pull = async () => {
    const got = await Promise.all([...new Set(words.map((w) => chunkOf(w.id)))].map((n) => at(n).get()));
    let theirs = {};
    for (const s of got) if (s.exists) { try { Object.assign(theirs, JSON.parse(s.data().w)); } catch { /* not ours */ } }
    const mine = { ...P, ...T }; sift(S.merge(theirs, mine)); local.set(KEY, { ...P, ...T });
    for (const id of Object.keys(mine)) if ((theirs[id]?.at || 0) < (mine[id].at || 0)) dirty.add(chunkOf(+id));
  };
  await pull(); docs = at; setSync("التقدّم محفوظ في حسابك، ويظهر على كل أجهزتك."); flush();
  if (screen === "home" && !typing()) home();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flush(); else pull().then(() => { flush(); if (screen === "home" && !typing()) home(); }).catch(() => {});
  });
}
const typing = () => !!document.activeElement?.matches?.("input");

// ───── sound: a recorded clip per word (audio/w<id>.mp3) and per sentence (audio/x<id>.mp3); the device's own voice only if a clip is missing ─────
let voice = null;
const synth = window.speechSynthesis;
const pickVoice = () => { const v = synth?.getVoices() || []; voice = v.find((x) => x.lang === "en-US") || v.find((x) => /^en/.test(x.lang)) || null; };
if (synth) { pickVoice(); synth.addEventListener?.("voiceschanged", pickVoice); }
try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch { /* older iOS */ } // heard with the silent switch on too
const player = new Audio(); player.preload = "auto"; // one element for everything: iOS lets it play later once a tap has played it
const clips = new Map(); // clip name → blob address, loaded before it is needed
const clipUrl = (n) => `audio/${n[0]}${byId.get(+n.slice(1))?.src ?? n.slice(1)}.mp3?v=2`; // src: the same card in the other file, whose clips are used
const hearAhead = (...names) => { for (const n of names) if (!clips.has(n)) { clips.set(n, ""); fetch(clipUrl(n)).then((r) => (r.ok ? r.blob() : Promise.reject())).then((b) => clips.set(n, URL.createObjectURL(b)), () => clips.delete(n)); } };
const speak = (t) => { if (!synth) return; synth.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = voice?.lang || "en-US"; if (voice) u.voice = voice; u.rate = 0.92; synth.speak(u); };
let turn = 0;
/** say(w, "w") the word · say(w, "x") the sentence · say(w, "w", "x") both */
const say = (w, ...what) => {
  const me = ++turn; synth?.cancel(); player.pause();
  const next = () => {
    const k = what.shift(); if (!k || me !== turn) return;
    let failed = false;
    const spare = () => { if (failed || me !== turn) return; failed = true; speak(k === "x" ? w.x : spoken(w)); };
    player.onended = next; player.onerror = spare;
    player.src = clips.get(k + w.id) || clipUrl(k + w.id);
    player.play().catch((e) => { if (e.name === "NotSupportedError") spare(); }); // blocked before the first tap, or cut by the next one: stay quiet
  };
  next();
};
const hush = () => { turn++; player.pause(); synth?.cancel(); };
const spoken = (w) => S.formsOf(w.w)[0];
const ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/></svg>';
const ear = (label, w, k) => { const b = btn("", "ear", () => say(w, k)); b.innerHTML = ICON; b.setAttribute("aria-label", label); return b; };

// ───── a card's parts ─────
const sheetUrl = (n) => `pics/s${String(n).padStart(3, "0")}.jpg`;
const loaded = new Map();
const sheet = (n) => { if (!loaded.has(n)) loaded.set(n, new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(); i.onerror = () => { loaded.delete(n); no(); }; i.src = sheetUrl(n); })); return loaded.get(n); };
const ahead = (ids) => { for (const id of ids) { const p = pics.items[id]; if (p) sheet(p.s).catch(() => {}); } };
function picture(w, named) {
  const box = el("figure", "pic"), p = pics.items[w.id];
  if (!p) { box.classList.add("none"); box.append(el("span", "", "لا توجد صورة لهذه الكلمة بعد")); return box; }
  const img = el("div", "img"), { cols, rows } = pics;
  img.setAttribute("role", "img"); img.setAttribute("aria-label", named ? w.w : "Picture for this word");
  img.style.backgroundSize = `${cols * 100}% ${rows * 100}%`;
  img.style.backgroundPosition = `${cols > 1 ? (100 * (p.i % cols)) / (cols - 1) : 0}% ${rows > 1 ? (100 * Math.floor(p.i / cols)) / (rows - 1) : 0}%`;
  box.append(img); box.classList.add("wait");
  sheet(p.s).then(() => { img.style.backgroundImage = `url("${sheetUrl(p.s)}")`; box.classList.remove("wait"); }, () => { box.classList.remove("wait"); box.classList.add("none"); box.replaceChildren(btn("لم تُحمّل الصورة. أعد المحاولة", "tool", () => box.replaceWith(picture(w, named)))); });
  if (p.u && /^https:\/\//.test(p.u)) { const a = el("a", "credit", p.c || "Source"); a.href = p.u; a.target = "_blank"; a.rel = "noopener noreferrer"; a.dir = "ltr"; box.append(a); }
  return box;
}
function sentence(w, hide) {
  const p = el("p", "sentence");
  if (!w.gp) { p.append(hide ? "" : w.x); return p; }
  const [a, b] = w.gp;
  p.append(w.x.slice(0, a), hide ? Object.assign(el("span", "gap"), { ariaLabel: "missing word" }) : el("mark", "", w.x.slice(a, b)), w.x.slice(b));
  return p;
}
function arabic(w) {
  const box = el("div", "ar"), text = el("p", "", w.ar);
  const b = btn("", "tool", () => { prefs.ar = !prefs.ar; savePrefs(); paint(); });
  const paint = () => { text.hidden = !prefs.ar; b.textContent = prefs.ar ? "أخفِ العربية" : "أظهر العربية"; b.setAttribute("aria-expanded", String(prefs.ar)); };
  box.append(b, text); paint(); return box;
}
const card = (cls = "") => { const c = el("article", `card ${cls}`); c.dir = "ltr"; c.lang = "en"; return c; };
function back(w, c) {
  const head = el("div", "head"); head.append(el("h2", "word", w.w), ear("استمع إلى الكلمة", w, "w"));
  const s = sentence(w, false); s.append(" ", ear("استمع إلى الجملة", w, "x"));
  c.append(head, picture(w, true), el("p", "def", w.d), s);
  if (w.sy) { const p = el("p", "similar"); p.append(el("b", "", "Similar: "), w.sy); c.append(p); }
  c.append(arabic(w));
}
const show = (name, ...nodes) => { screen = name; root.className = name; root.replaceChildren(...nodes); scrollTo(0, 0); };
const topBar = (close, text, extra) => { const t = el("div", "top"); const x = btn("إغلاق", "tool", close); t.append(x, el("span", "", text)); if (extra) t.append(extra); return t; };

// ───── numbers ─────
const deckOf = (w) => (w.g === 4 ? "l" : "r");
const mine = (deck = prefs.deck) => words.filter((w) => deckOf(w) === deck && (deck === "l" || !prefs.group || w.g === prefs.group));
function counts(list = mine(), day = S.dayOf()) {
  const c = { total: list.length, fresh: 0, learning: 0, learned: 0, due: 0, newToday: 0, today: 0 };
  for (const w of list) {
    const p = P[w.id];
    if (!p) { c.fresh++; continue; }
    if (S.isLearned(p)) c.learned++; else c.learning++;
    if (S.isDue(p, day)) c.due++;
    if (p.first === day && !p.known) c.newToday++;
    if (p.last === day) c.today++;
  }
  return c;
}
function plan(more = false) {
  const day = S.dayOf(), list = mine(), c = counts(list, day);
  const due = list.filter((w) => S.isDue(P[w.id], day)).sort((a, b) => (P[a.id].due < P[b.id].due ? -1 : P[a.id].due > P[b.id].due ? 1 : a.id - b.id)).map((w) => w.id);
  const room = due.length > PILE ? 0 : prefs.per === 0 || more ? ROUND : Math.max(0, prefs.per - c.newToday);
  return { due: prefs.reviews ? due.slice(0, prefs.reviews) : due, waiting: due.length, fresh: list.filter((w) => !P[w.id]).slice(0, room).map((w) => w.id) };
}

// ───── home ─────
let query = "", shown = 30;
function home() {
  onKey = null; run = null; flip = null; quick = null; hush();
  const c = counts(), p = plan(), n = p.due.length + p.fresh.length;
  const stats = el("div", "stats");
  for (const [v, t, k] of [[c.learned, "تعلّمتها", "ok"], [c.learning, "قيد التعلّم", ""], [c.fresh, "جديدة", ""]]) { const s = el("div", k); s.append(el("b", "", num(v)), el("span", "", t)); stats.append(s); }
  const bar = el("div", "bar"); bar.setAttribute("aria-hidden", "true");
  for (const [v, k] of [[c.learned, "ok"], [c.learning, "mid"]]) { const i = el("i", k); i.style.width = `${(100 * v) / (c.total || 1)}%`; bar.append(i); }
  const go = btn(n ? `ابدأ: ${num(p.due.length)} مراجعة و${num(p.fresh.length)} جديدة` : c.fresh && p.waiting === 0 ? "أنهيت بطاقات اليوم. خذ كلمات أخرى" : "أنهيت بطاقات اليوم", "key", () => start(!n));
  go.disabled = !n && !c.fresh;
  const look = btn("تصفّح سريع: أعرفها أو لا أعرفها", "cap", browse); look.disabled = !c.fresh;
  const fast = quickSet(), race = btn("", "cap", () => startQuick()); race.innerHTML = WATCH; race.classList.add("race"); race.disabled = !fast.length;
  race.append(fast.length ? `جولة سرعة: ${wordsOf(fast.length)}، قل كل كلمة خلال ${QUICK_SEC} ثوانٍ` : "جولة سرعة: تُفتح بعد أول كلمة تتذكّرها");
  const decks = el("div", "decks"); decks.setAttribute("role", "group"); decks.setAttribute("aria-label", "اختر الملف");
  for (const [k, [t, en]] of Object.entries(DECKS)) {
    const list = words.filter((w) => deckOf(w) === k), due = list.filter((w) => S.isDue(P[w.id])).length, b = btn("", k === prefs.deck ? "on" : "", () => { if (k === prefs.deck) return; prefs.deck = k; savePrefs(); query = ""; shown = 30; home(); });
    const e = el("bdi", "", en); e.lang = "en"; b.append(el("b", "", t), e, el("small", "", `${num(list.length)} كلمة${due ? ` · ${num(due)} للمراجعة` : ""}`)); b.setAttribute("aria-pressed", String(k === prefs.deck)); decks.append(b);
  }
  const seg = (title, items, now, set) => {
    const f = el("fieldset", "seg"); f.append(el("legend", "", title));
    for (const [v, t] of items) { const b = btn(t, v === now ? "on" : "", () => { set(v); savePrefs(); home(); }); b.setAttribute("aria-pressed", String(v === now)); f.append(b); }
    return f;
  };
  const opts = el("details", "opts"); opts.append(el("summary", "", "إعدادات الجولة"),
    seg("كلمات جديدة في اليوم", NEW.map((k) => [k, k ? num(k) : "بلا حدّ"]), prefs.per, (v) => { prefs.per = v; optsOpen = true; }),
    seg("مراجعات في الجولة", REVIEWS.map((k) => [k, k ? num(k) : "الكل"]), prefs.reviews, (v) => { prefs.reviews = v; optsOpen = true; }));
  opts.open = optsOpen; opts.ontoggle = () => { optsOpen = opts.open; };
  const find = el("input"); find.id = "find"; find.type = "search"; find.placeholder = "ابحث بالإنجليزية أو العربية"; find.setAttribute("aria-label", "ابحث في الكلمات"); find.value = query; find.dir = "auto"; find.autocapitalize = "off";
  const list = el("div", "list"); find.oninput = () => { query = find.value; shown = 30; drawList(list); };
  const side = el("section", "side"), lib = el("section", "lib");
  side.append(decks, stats, bar, go, look, race, ...(prefs.deck === "r" ? [seg("أيّ كلمات؟", Object.entries(GROUPS).map(([k, t]) => [+k, t]), prefs.group, (v) => { prefs.group = v; shown = 30; })] : []), opts,
    el("p", "note", p.waiting > PILE ? `لديك ${num(p.waiting)} مراجعة منتظرة، فلن تُضاف كلمات جديدة حتى تنزل إلى ${PILE} أو أقل.` : "«تعلّمتها» تعني أنك تذكّرت الكلمة بعد ثلاثة أسابيع أو أكثر."), Object.assign(el("p", "note", syncText), { id: "sync" }));
  lib.append(el("h2", "", `كلمات ${DECKS[prefs.deck][0]}`), find, list); drawList(list);
  show("home", side, lib);
}
let optsOpen = false;
const stateOf = (w) => { const p = P[w.id]; return !p ? ["new", "جديدة"] : S.isLearned(p) ? ["ok", "تعلّمتها"] : S.isDue(p) ? ["due", "مستحقّة"] : ["mid", "قيد التعلّم"]; };
function drawList(box) {
  const q = query.trim().toLowerCase(), hit = mine().filter((w) => !q || w.w.toLowerCase().includes(q) || w.ar.includes(q));
  if (q) hit.sort((a, b) => b.w.toLowerCase().startsWith(q) - a.w.toLowerCase().startsWith(q));
  const rows = hit.slice(0, shown).map((w) => { const b = btn("", "row", () => one(w.id)), [k, t] = stateOf(w), n = el("b", "", w.w); n.dir = "ltr"; n.lang = "en"; b.append(n, el("span", `state ${k}`, t)); return b; });
  if (!hit.length) rows.push(el("p", "note", "لا توجد كلمة بهذا البحث. جرّب جزءاً أقصر منها."));
  if (hit.length > shown) rows.push(btn(`أظهر المزيد (باقي ${num(hit.length - shown)})`, "tool wide", () => { shown += 60; drawList(box); }));
  box.replaceChildren(...rows);
}
function one(id) {
  const w = byId.get(id), c = card(), f = el("div", "foot"), p = P[id];
  back(w, c);
  if (p) f.append(btn(p.known ? "أعدها إلى المراجعة" : "نسيتها: أعدها إلى المراجعة", "cap", () => { const q = { ...p }; delete q.known; keep(id, { ...S.rate(q, "again"), due: S.dayOf() }); home(); }));
  else f.append(btn("أضفها إلى مراجعتي", "key", () => { keep(id, S.rate(null, "again")); home(); }));
  show("one", topBar(home, stateOf(w)[1]), c, f); say(w, "w");
  onKey = (e) => { if (e.key === "Escape") home(); };
}

// ───── fast browse: right = I know it (back tomorrow, then further away) · left = I don't ─────
let flip = null;
function browse() { const ids = mine().filter((w) => !P[w.id]).map((w) => w.id); flip = { ids, i: 0, yes: 0, no: 0, last: null }; drawFlip(); }
function drawFlip() {
  const f = flip, id = f.ids[f.i]; hush(); if (id !== undefined) hearAhead("w" + id, "x" + id);
  const undo = btn("تراجع", "tool", () => { const l = f.last; if (!l) return; f.i--; f[l.side === "no" ? "no" : "yes"]--; f.last = null; keep(l.id, { gone: 1, at: Date.now() }); drawFlip(); }); undo.disabled = !f.last;
  const top = topBar(home, `أعرفها ${num(f.yes)} · لا أعرفها ${num(f.no)} · باقي ${num(f.ids.length - f.i)}`, undo);
  if (id === undefined) return show("done", top, el("h2", "", "أنهيت تصفّح هذه الكلمات"), el("p", "note", "ستعود إليك في موعد مراجعتها."), btn("رجوع", "key", home));
  const w = byId.get(id), c = card("flip"); back(w, c); ahead(f.ids.slice(f.i + 1, f.i + 25));
  let gone = false;
  const go = (side) => {
    if (gone) return; gone = true; c.classList.add(side === "no" ? "left" : "right");
    keep(id, side === "done" ? S.known(null) : S.rate(null, side === "no" ? "again" : "hard"));
    f[side === "no" ? "no" : "yes"]++; f.last = { id, side }; f.i++; setTimeout(() => { if (flip === f) drawFlip(); }, 140);
  };
  let x0 = null, dx = 0;
  c.onpointerdown = (e) => { if (e.target.closest("button, a")) return; x0 = e.clientX; dx = 0; };
  c.onpointermove = (e) => { if (x0 === null) return; dx = e.clientX - x0; if (Math.abs(dx) > 8) c.setPointerCapture(e.pointerId); c.style.transform = `translateX(${dx}px) rotate(${dx / 30}deg)`; c.dataset.side = dx > 70 ? "yes" : dx < -70 ? "no" : ""; };
  c.onpointerup = c.onpointercancel = (e) => { if (x0 === null) return; x0 = null; c.style.transform = ""; c.dataset.side = ""; if (e.type === "pointerup" && Math.abs(dx) > 70) go(dx > 0 ? "yes" : "no"); };
  const row = el("div", "two"); row.dir = "ltr"; row.append(btn("لا أعرفها", "cap", () => go("no")), btn("أعرفها", "key", () => go("yes")));
  const foot = el("div", "foot"); foot.append(row, btn("أعرفها تماماً: لا تُظهرها بعد", "tool wide", () => go("done")));
  show("flip", top, c, foot);
  onKey = (e) => { if (e.key === "ArrowRight") go("yes"); else if (e.key === "ArrowLeft") go("no"); else if (e.key === "Escape") home(); };
}

// ───── a round: look at the picture, recall the word, then Again / Hard / Good ─────
let run = null;
function start(more) {
  const p = plan(more), q = p.due.map((id) => ({ id })), every = p.fresh.length ? Math.max(1, Math.round(q.length / p.fresh.length)) : 0, out = [], f = [...p.fresh];
  q.forEach((x, i) => { out.push(x); if (every && (i + 1) % every === 0 && f.length) out.push({ id: f.shift(), fresh: 1 }); });
  for (const id of f) out.push({ id, fresh: 1 });
  run = { q: out, i: 0, graded: [], right: 0, again: 0 }; draw();
}
const later = (x) => run.q.splice(Math.min(run.q.length, run.i + 1 + GAP), 0, x);
function draw() {
  const r = run, step = r.q[r.i];
  const top = topBar(home, step ? `بطاقة ${num(r.i + 1)} من ${num(r.q.length)}` : "انتهت الجولة");
  if (!step) {
    const p = plan(), n = p.due.length + p.fresh.length;
    onKey = null;
    return show("done", top, el("h2", "", `تذكّرت ${num(r.right)} من ${num(r.right + r.again)}`), el("p", "note", r.again ? "الكلمات التي نسيتها تعود إليك غداً." : "كل كلمة تعود إليك قبل أن تنساها."), btn(n ? "جولة أخرى" : "رجوع", "key", n ? () => start() : home), ...(n ? [btn("رجوع", "cap", home)] : []));
  }
  const w = byId.get(step.id); ahead(r.q.slice(r.i + 1, r.i + 6).map((x) => x.id)); hearAhead(...r.q.slice(r.i, r.i + 3).flatMap((x) => ["w" + x.id, "x" + x.id]));
  if (step.fresh) { // first meeting: learn it; the test comes a few cards later
    const c = card(), foot = el("div", "foot"); c.append(el("p", "kind", "New word")); back(w, c);
    const ok = () => { later({ id: w.id, test: 1 }); r.i++; draw(); };
    foot.append(btn("فهمتها. اختبرني بعد قليل", "key", ok), btn("أعرفها تماماً: لا تُظهرها بعد", "tool wide", () => { keep(w.id, S.known(P[w.id])); r.i++; draw(); }));
    show("run", top, c, foot); say(w, "w", "x"); onKey = (e) => { if (e.key === "Enter") { e.preventDefault(); ok(); } }; return;
  }
  const c = card(), foot = el("div", "foot"); let hinted = false;
  c.append(el("p", "kind", step.again ? "Again" : step.test ? "Do you remember it?" : "Review"), picture(w), el("p", "def", w.d), sentence(w, true));
  const form = el("form", "answer"), inp = el("input"); inp.id = "answer"; inp.placeholder = "Type the word"; inp.setAttribute("aria-label", "Type the word"); inp.autocomplete = "off"; inp.autocapitalize = "off"; inp.spellcheck = false; inp.dir = "ltr"; inp.enterKeyHint = "done";
  const ok = el("button", "key", "تحقّق"); ok.type = "submit"; form.append(inp, ok); form.onsubmit = (e) => { e.preventDefault(); reveal(inp.value.trim() ? S.check(w, inp.value) : "skip", inp.value.trim()); };
  const tools = el("div", "tools"), pick = el("div", "picks"); pick.dir = "ltr";
  const hint = btn("تلميح", "cap", () => { hinted = true; const t = spoken(w); inp.value = ""; inp.placeholder = t.split(" ").map((x) => x[0] + "_".repeat(Math.max(0, x.length - 1))).join(" "); hint.disabled = true; });
  const some = btn("خيارات", "cap", () => { hinted = true; inp.blur(); some.disabled = true; pick.replaceChildren(...choices(w).map((x) => btn(spoken(x), "cap", () => reveal(x.id === w.id ? "right" : "wrong", spoken(x))))); });
  tools.append(hint, some, btn("أرني", "cap", () => reveal("skip", "")));
  foot.append(pick, form, tools); show("run", top, c, foot); if (!TOUCH) inp.focus({ preventScroll: true });
  onKey = null;
  function reveal(v, said) {
    const c = card(), foot = el("div", "foot"), best = v === "right" ? (hinted ? "hard" : "good") : v === "close" ? "hard" : "again";
    if (v !== "skip") c.append(el("p", `verdict ${v}`, v === "right" ? "Right" : v === "close" ? `Almost: you wrote “${said}”` : `Not this time: you answered “${said}”`));
    back(w, c);
    const g = el("div", "grades"); g.dir = "ltr";
    for (const [k, t] of [["again", "Again"], ["hard", "Hard"], ["good", "Good"]]) { const b = btn("", k === best ? "key" : "cap", () => grade(k)); b.append(el("b", "", t), el("small", "", k === "again" ? "soon" : S.inWords(S.rate(P[w.id], k).interval))); g.append(b); }
    foot.append(g); show("run", top, c, foot); say(w, "w"); if (!TOUCH) $(".key", g).focus({ preventScroll: true });
    onKey = (e) => { const k = { 1: "again", 2: "hard", 3: "good" }[e.key]; if (k) grade(k); };
  }
  function grade(k) {
    if (!r.graded.includes(w.id)) { r.graded.push(w.id); keep(w.id, S.rate(P[w.id], k)); if (k === "again") r.again++; else r.right++; } // only the first answer sets the date
    if (k === "again") later({ id: w.id, again: 1 });
    r.i++; draw();
  }
}

// ───── speed round («Sada» has the same): picture and definition only, a few seconds to SAY the word. It trains speed: review dates do not change ─────
const QUICK_N = 12, QUICK_SEC = 4, QUICK_AGAIN_SEC = 3, QUICK_GAP = 4, TIMES = "oet-cards:times", LAST = "oet-cards:quick";
const WATCH = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9.5M9.5 2.5h5M12 2.5V6M18.5 6.5l1.2 1.2"/></svg>';
const wordsOf = (n) => (n === 1 ? "كلمة واحدة" : n === 2 ? "كلمتان" : `${n} ${n <= 10 ? "كلمات" : "كلمة"}`);
let quick = null;
/** Words remembered at least once: missed last time, then never timed, then the slowest, then the fast ones. */
function quickSet(sec = QUICK_SEC) {
  const t = local.get(TIMES) || {}, rank = (id) => (t[id] === -1 ? 0 : !t[id] ? 1 : t[id] > sec * 1000 ? 2 : 3);
  return mine().filter((w) => { const p = P[w.id]; return p && !p.known && p.reps && (p.reps > 1 || p.s > 1); })
    .map((w) => [rank(w.id), w.id]).sort((a, b) => a[0] - b[0] || (a[0] === 2 ? t[b[1]] - t[a[1]] : 0) || (P[b[1]].at || 0) - (P[a[1]].at || 0)).slice(0, QUICK_N).map((x) => x[1]);
}
function startQuick(ids = quickSet(), sec = QUICK_SEC) { if (!ids.length) return home(); quick = { ids, sec, q: ids.map((id) => ({ id })), i: 0, answers: [] }; drawQuick(); }
function drawQuick() {
  const r = quick, step = r.q[r.i]; hush(); onKey = null;
  if (!step) return quickDone();
  const w = byId.get(step.id), c = card(), foot = el("div", "foot"), row = el("div", "two"), limit = r.sec * 1000;
  ahead(r.q.slice(r.i, r.i + 5).map((x) => x.id)); hearAhead(...r.q.slice(r.i, r.i + 3).map((x) => "w" + x.id));
  const bar = el("div", "clock"), fill = el("i"); fill.style.animationDuration = `${r.sec}s`; bar.append(fill);
  c.append(bar, picture(w), el("p", "def", w.d)); row.dir = "ltr";
  let t0 = performance.now(), done = false; const art = pics.items[w.id];
  if (art) { fill.style.animationPlayState = "paused"; const go = () => { if (done) return; t0 = performance.now(); fill.style.animationPlayState = "running"; }; sheet(art.s).then(go, go); } // the clock waits for the picture
  const next = (ms, right) => {
    if (quick !== r) return;
    if (!step.again) {
      r.answers.push({ id: w.id, ms, right }); local.set(TIMES, { ...local.get(TIMES), [w.id]: right ? Math.max(1, Math.round(ms)) : -1 });
      if (!right || ms > limit) r.q.splice(Math.min(r.q.length, r.i + 1 + QUICK_GAP), 0, { id: w.id, again: 1 });
    }
    r.i++; drawQuick();
  };
  const reveal = (said) => {
    if (done || quick !== r) return; done = true;
    const ms = performance.now() - t0, head = el("div", "head"); fill.style.animationPlayState = "paused";
    head.append(el("h2", "word", w.w), ear("استمع إلى الكلمة", w, "w")); bar.after(head); say(w, "w");
    if (said) {
      c.append(el("p", `verdict ${ms > limit ? "wrong" : "right"}`, `${(ms / 1000).toFixed(1)} s${ms > limit ? " · late" : ""}`));
      row.replaceChildren(btn("ليست هي", "cap", () => next(ms, false)), btn("هي نفسها", "key", () => next(ms, true)));
    } else row.replaceChildren(btn("التالي", "key both", () => next(ms, false)));
    onKey = (e) => { if (e.key === "Escape") home(); else if (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") { e.preventDefault(); next(ms, said); } else if (e.key === "ArrowLeft") next(ms, false); };
  };
  row.append(btn("لم تخطر", "cap", () => reveal(false)), btn("قلتها", "key", () => reveal(true)));
  foot.append(row); if (!r.i) foot.prepend(el("p", "note", "قل الكلمة بصوت عالٍ، واضغط «قلتها» في اللحظة نفسها. مواعيد مراجعتك لا تتغيّر."));
  show("run", topBar(home, `جولة سرعة · ${r.i + 1} من ${r.q.length}${step.again ? " · مرة أخرى" : ""}`), c, foot);
  onKey = (e) => { if (e.key === "Escape") home(); else if (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") { e.preventDefault(); reveal(true); } else if (e.key === "ArrowLeft") reveal(false); };
}
function quickDone() {
  const r = quick, limit = r.sec * 1000, ok = r.answers.filter((a) => a.right), fast = ok.filter((a) => a.ms <= limit).length, late = ok.length - fast, miss = r.answers.length - ok.length;
  const avg = ok.length ? ok.reduce((n, a) => n + a.ms, 0) / ok.length : 0, last = local.get(LAST), secs = (ms) => (ms / 1000).toFixed(1);
  local.set(LAST, { avg });
  const slow = [...r.answers.filter((a) => !a.right), ...ok.filter((a) => a.ms > limit).sort((a, b) => b.ms - a.ms)].slice(0, 5), list = el("div", "slow"); list.dir = "ltr"; list.lang = "en";
  for (const a of slow) { const w = byId.get(a.id), p = el("p"); p.append(ear("استمع إلى الكلمة", w, "w"), el("b", "", w.w), ` ${w.d}`); list.append(p); }
  show("done", topBar(home, "انتهت جولة السرعة"), el("h2", "", `${fast} من ${r.answers.length} خطرت خلال ${r.sec} ثوانٍ`),
    el("p", "note", [avg && `معدّل الوقت: ${secs(avg)} ثانية${last?.avg ? ` (الجولة السابقة: ${secs(last.avg)})` : ""}`, late && `خطرت متأخرة: ${late}`, miss && `لم تخطر: ${miss}`].filter(Boolean).join(" · ")),
    ...(slow.length ? [list] : []), btn(`الكلمات نفسها مرة أخرى، خلال ${QUICK_AGAIN_SEC} ثوانٍ`, "key", () => startQuick(r.ids, QUICK_AGAIN_SEC)), btn("رجوع", "cap", home));
}
function choices(w) {
  const t = spoken(w), many = t.includes(" "), near = words.filter((x) => deckOf(x) === deckOf(w) && x.id !== w.id && spoken(x).includes(" ") === many && Math.abs(spoken(x).length - t.length) < 4 && spoken(x).slice(0, 5).toLowerCase() !== t.slice(0, 5).toLowerCase() && !(w.sy || "").includes(spoken(x).toLowerCase()));
  const out = [w]; while (out.length < 4 && near.length) out.push(near.splice(Math.floor(Math.random() * near.length), 1)[0]);
  return out.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}

document.addEventListener("keydown", (e) => { if (!e.target.matches?.("input") && !(e.key === "Enter" && e.target.matches?.("button"))) onKey?.(e); });
async function boot(saved) {
  const get = async (f) => { const r = await fetch(f); if (!r.ok) throw new Error(f); return r.json(); };
  try { words = (await Promise.all([get("words.json"), get("words-listening.json")])).flat(); } catch { root.replaceChildren(el("p", "note", "لم تُحمّل الكلمات. تحقّق من الاتصال ثم أعد فتح الصفحة.")); return; }
  try { pics = await get("pics.json?v=3"); } catch { /* the cards work without pictures */ }
  byId = new Map(words.map((w) => [w.id, w])); sift(local.get(KEY)); prefs = { ...prefs, ...local.get(PREFS) }; if (!DECKS[prefs.deck]) prefs.deck = "r";
  if (saved?.run?.q?.length) { run = saved.run; draw(); } else if (saved?.flip) { flip = saved.flip; drawFlip(); } else home();
  connect().catch(() => {});
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ run: screen === "run" ? run : null, flip: screen === "flip" ? flip : null }));
if (hot?.ready) hot.ready(boot); else boot(hot?.data);
