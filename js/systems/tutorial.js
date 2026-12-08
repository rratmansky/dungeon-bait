/* Onboarding. Not a tutorial mode: a few contextual lines, delivered once,
   exactly when the thing they describe becomes relevant. */

import { bus } from '../core/events.js';
import { ai, waffleSays, toast } from '../ui/narrator.js';
import { State } from '../state.js';

const seen = new Set();

function once(key) {
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}

export function initTutorial() {
  seen.clear();

  bus.once('mob:aggro', () => {
    ai('That one has noticed you. Left click swings whatever you are holding, right click casts.');
  });

  bus.on('mob:die', () => {
    if (once('firstkill')) {
      ai('Hype pays out in gifts and viewers. Hype also tells the Director to send more. Everything is a trade.');
      toast('HYPE = CURRENCY AND THREAT', { kind: 'info', icon: '↗', ttl: 4, sub: 'G works the crowd. It will cost you.' });
    }
  });

  bus.on('hype:tier', ({ tier }) => {
    if (tier === 1 && once('tier1')) {
      ai('TUNE IN. The audience has decided you are a person. Congratulations and apologies.');
    }
  });

  bus.on('box:opened', () => {
    if (once('firstbox')) {
      ai('Every box has a sponsor inside it. You can always take the branded one. The branded one always takes something back.');
    }
  });

  bus.on('contract:signed', () => {
    if (once('contract')) {
      ai('Binding. In perpetuity. The fine print is the floor plan.');
    }
  });

  bus.on('donut:down', () => {
    if (once('waffledown')) {
      ai('The cat is down. Nine lives, escalating Treat prices. She is not cheap to keep.');
    }
  });

  bus.on('player:damage', ({ hp }) => {
    if (hp > 0 && hp < 35 && once('lowhp')) {
      ai('You are at deaths door. Space rolls you out of the way with a moment of invulnerability.');
      toast('SPACE = DODGE ROLL', { kind: 'warn', icon: '↺', ttl: 3.4, sub: 'Brief invulnerability. Costs stamina.' });
    }
  });

  bus.on('player:levelup', () => {
    if (once('level')) {
      waffleSays('You got stronger. I am still the protagonist.');
    }
  });

  bus.on('floor:enter', () => { /* reserved */ });
}

/* Contextual prompts driven by proximity: called from the main loop. */
export function tutorialTick(state) {
  void state;
}

export function resetTutorial() {
  seen.clear();
}

export function hintOnce(key, text, opts) {
  if (!once(key)) return;
  ai(text, opts);
}

export { State };
