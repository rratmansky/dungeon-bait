/* Tiny synchronous event bus. Nothing clever, nothing async. */

const listeners = new Map();

export const bus = {
  on(name, fn) {
    let arr = listeners.get(name);
    if (!arr) listeners.set(name, (arr = []));
    arr.push(fn);
    return () => bus.off(name, fn);
  },
  once(name, fn) {
    const off = bus.on(name, (payload) => { off(); fn(payload); });
    return off;
  },
  off(name, fn) {
    const arr = listeners.get(name);
    if (!arr) return;
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  },
  emit(name, payload) {
    const arr = listeners.get(name);
    if (!arr) return;
    // iterate over a copy: handlers may subscribe/unsubscribe during emit
    for (const fn of arr.slice()) {
      try { fn(payload); } catch (err) { console.error(`[bus] ${name}`, err); }
    }
  },
  clear(name) {
    if (name) listeners.delete(name); else listeners.clear();
  },
};
