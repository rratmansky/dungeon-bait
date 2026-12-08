/* Meta persistence: fame, unlocks, records. Per-run state is never saved. */

const KEY = 'dungeonbait.meta.v1';

const DEFAULTS = {
  fame: 0,
  runs: 0,
  bestFloor: 0,
  bestKills: 0,
  bestHype: 0,
  totalKills: 0,
  deaths: [],            // {floor, cause, at}
  unlocks: {
    waffleLives: 0,      // extra starting lives
    startingTier: 0,     // starting weapon tier
    manaCap: 0,
    hpBonus: 0,
    startTreats: 0,
    reroll: 0,           // free box rerolls per run
  },
  seen: { intro: false, tutorial: false },
  settings: { sens: 1, volume: 0.8, invertY: false, crt: true, blood: true },
};

let cache = null;

function load() {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    cache = raw ? { ...structuredClone(DEFAULTS), ...JSON.parse(raw) } : structuredClone(DEFAULTS);
    // nested defaults
    cache.unlocks = { ...DEFAULTS.unlocks, ...(cache.unlocks || {}) };
    cache.settings = { ...DEFAULTS.settings, ...(cache.settings || {}) };
    cache.seen = { ...DEFAULTS.seen, ...(cache.seen || {}) };
  } catch {
    cache = structuredClone(DEFAULTS);
  }
  return cache;
}

export function getMeta() { return load(); }

export function saveMeta(patch = {}) {
  const m = load();
  Object.assign(m, patch);
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* private mode */ }
  return m;
}

export function patchMeta(fn) {
  const m = load();
  fn(m);
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* ignore */ }
  return m;
}

export function recordRun({ floor, kills, hype, fame, cause }) {
  return patchMeta((m) => {
    m.runs += 1;
    m.fame += Math.max(0, Math.round(fame));
    m.totalKills += kills;
    m.bestFloor = Math.max(m.bestFloor, floor);
    m.bestKills = Math.max(m.bestKills, kills);
    m.bestHype = Math.max(m.bestHype, Math.round(hype));
    m.deaths = [{ floor, kills, hype: Math.round(hype), fame: Math.round(fame), cause, at: Date.now() }, ...m.deaths].slice(0, 12);
  });
}

export function resetMeta() {
  cache = structuredClone(DEFAULTS);
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  return cache;
}
