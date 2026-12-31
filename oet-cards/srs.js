// Spaced repetition: the FSRS-4.5 step «Sada» uses for its picture cards. Pure functions, no page.
const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755];
const DECAY = -0.5, FACTOR = 19 / 81, MAX_DAYS = 365, G = { again: 1, hard: 2, good: 3 };
export const LEARNED_DAYS = 21;
const clampD = (d) => Math.min(10, Math.max(1, d));
const initD = (g) => clampD(W[4] - (g - 3) * W[5]);
const utc = (d) => Date.parse(`${d}T00:00:00Z`);
const pad = (n) => String(n).padStart(2, "0");
export const dayOf = (t = new Date()) => `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
export const addDays = (d, n) => new Date(utc(d) + n * 864e5).toISOString().slice(0, 10);

/** One answer → the word's new progress. at: when it was given (the newer copy wins between two devices). */
export function rate(p, grade, day = dayOf(), at = Date.now()) {
  const g = G[grade], old = p || { reps: 0, lapses: 0, interval: 0 };
  let s, d;
  if (!old.reps || old.s === undefined) { s = W[g - 1]; d = initD(g); }
  else {
    const gone = old.last ? Math.max(0, Math.round((utc(day) - utc(old.last)) / 864e5)) : old.s;
    const r = Math.pow(1 + (FACTOR * gone) / old.s, DECAY);
    d = clampD(W[7] * initD(4) + (1 - W[7]) * (old.d - W[6] * (g - 3)));
    s = g === 1
      ? Math.min(old.s, W[11] * Math.pow(old.d, -W[12]) * (Math.pow(old.s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)))
      : old.s * (1 + Math.exp(W[8]) * (11 - old.d) * Math.pow(old.s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * (g === 2 ? W[15] : 1));
    s = Math.max(0.1, s);
  }
  const interval = g === 1 ? 1 : Math.min(MAX_DAYS, Math.max(1, Math.round(s)));
  return {
    reps: old.reps + 1, lapses: old.lapses + (g === 1 && old.reps ? 1 : 0), interval,
    s: Math.round(s * 100) / 100, d: Math.round(d * 100) / 100, last: day, due: addDays(day, interval), first: old.first || day, at,
  };
}
export const known = (p, day = dayOf(), at = Date.now()) => ({ ...(p || { reps: 0, lapses: 0, interval: 0, first: day }), known: 1, last: day, at });
export const isLearned = (p) => !!p && (!!p.known || p.interval >= LEARNED_DAYS);
export const isDue = (p, day = dayOf()) => !!p && !p.known && !!p.due && p.due <= day;
/** Two copies of the progress → one: for each word the answer given last. A null entry is a word made new again. */
export function merge(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b || {})) if (!out[k] || (v.at || 0) > (out[k].at || 0)) out[k] = v;
  return out;
}
const clean = (s) => String(s || "").toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim();
function lev(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
/** «Amend / Amendment», «Oedema (UK) / Edema (US)» → every form that counts as the answer. */
export const formsOf = (word) => word.replace(/ = .*/, "").replace(/ \([^)]*\)/g, "").split(" / ").map((x) => x.trim()).filter(Boolean);
/** A typed answer: "right", "close" (a slip of the keyboard) or "wrong". */
export function check(w, said) {
  const s = clean(said), all = [...formsOf(w.w), ...[...w.w.matchAll(/ \(([^)]*)\)/g)].map((m) => m[1]).filter((t) => !/^(UK|US|IQ)$/.test(t)), w.gp ? w.x.slice(...w.gp) : ""].map(clean).filter(Boolean);
  if (!s) return "wrong";
  if (all.includes(s)) return "right";
  return all.some((t) => lev(s, t) <= (t.length > 6 ? 2 : t.length > 3 ? 1 : 0)) ? "close" : "wrong";
}
export const inWords = (n) => (n <= 1 ? "1 day" : n < 30 ? `${n} days` : n < 365 ? `${Math.round(n / 30)} mo` : "1 yr");
