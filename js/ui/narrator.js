/* The text layer: the AI's running commentary, achievement toasts, and the
   little floating numbers of a life being broadcast. */

import { bus } from '../core/events.js';

const feedEl = () => document.getElementById('feed');
const toastEl = () => document.getElementById('toasts');

const MAX_FEED = 5;
const MAX_TOASTS = 3;

const feed = [];
let feedDirty = false;

export function narrate(text, { kind = 'ai', persona = 'SYSTEM', ttl = 7 } = {}) {
  feed.push({ text, kind, persona, at: performance.now(), ttl });
  if (feed.length > MAX_FEED) feed.shift();
  feedDirty = true;
}

/* The AI voice. Lines are picked by the director, this just formats them. */
export function ai(text, opts = {}) {
  narrate(text, { kind: 'ai', persona: 'SYSTEM', ...opts });
}

export function playerSays(text) {
  narrate(text, { kind: 'player', persona: 'YOU' });
}

export function waffleSays(text) {
  narrate(text, { kind: 'waffle', persona: 'WAFFLE' });
  const el = document.getElementById('wafl-says');
  if (el) {
    el.textContent = text;
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.textContent = ''; }, 4200);
  }
}

export function toast(text, { kind = 'info', icon = '◆', ttl = 3.4, sub = '' } = {}) {
  const host = toastEl();
  if (!host) return;
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.innerHTML = `<span class="toast-icon">${icon}</span><span class="toast-body"><b>${escapeHtml(text)}</b>${sub ? `<i>${escapeHtml(sub)}</i>` : ''}</span>`;
  host.appendChild(el);
  // keep the stack short
  while (host.children.length > MAX_TOASTS) host.removeChild(host.firstChild);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => {
    el.classList.remove('in');
    setTimeout(() => el.remove(), 420);
  }, ttl * 1000);
}

export function achievement(name, desc, tier = 0) {
  toast(`ACHIEVEMENT: ${name}`, { kind: tier >= 3 ? 'gold' : 'ach', icon: '★', ttl: 4.4, sub: desc });
  bus.emit('sfx', { name: 'achievement' });
}

export function clearFeed() {
  feed.length = 0;
  feedDirty = true;
}

/* Render the feed. Called from the HUD tick, cheaply. */
export function tickFeed() {
  if (!feedDirty) {
    // still need to expire old entries
    const now = performance.now();
    const before = feed.length;
    for (let i = feed.length - 1; i >= 0; i--) {
      if (now - feed[i].at > feed[i].ttl * 1000) feed.splice(i, 1);
    }
    if (feed.length !== before) feedDirty = true;
    else return;
  }
  feedDirty = false;
  const host = feedEl();
  if (!host) return;
  host.innerHTML = feed
    .map((f) => `<div class="feedline feed-${f.kind}"><span class="feed-persona">${escapeHtml(f.persona)}</span><span class="feed-text">${escapeHtml(f.text)}</span></div>`)
    .join('');
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
