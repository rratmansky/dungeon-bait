/* The AI Director: the system that is watching you and adjusting the show.
   Hype decay, escalation, ad breaks, cleanup crews, commentary, achievements.

   This is the game's opinion about you, made mechanical. */

import { bus } from '../core/events.js';
import { CFG } from '../core/config.js';
import { State, addHype, damagePlayer, hypeTierFor, addCredits, healPlayer } from '../state.js';
import { rollBox, applyItem } from './loot.js';
import { ai, waffleSays, achievement, toast } from '../ui/narrator.js';
import { themeFor } from '../world/themes.js';
import { Audio } from '../audio/sfx.js';

/* ------------------------------------------------------------- line banks */

const LINES = {
  floorStart: [
    'Floor {n}. {name}. {tagline}',
    'Welcome to {name}, floor {n}. The previous occupants have been returned to the soil.',
    'Floor {n}: {name}. Rating last season: acceptable.',
    'You have {t} seconds. {name} is not a place you linger.',
    'New floor. Same you. {tagline}',
  ],
  firstKill: [
    'First blood. Somewhere, a producer just sat up.',
    'And that is a kill. Inefficient, but the audience enjoyed it.',
    'You are on the board. Try to stay on the board.',
  ],
  kill: [
    'That is {k} now. The clip got {v} views.',
    'Messier than necessary. Thank you.',
    'Do it again, but slower, and toward the camera.',
    'A clean kill is a boring kill. Noted for your file.',
    'Somebody is going to make that into a shirt.',
    'The audience loved it. The audience is also the reason you are here.',
    'You are currently trending in three sectors.',
  ],
  crit: [
    'Appalling. Beautiful. Clip it.',
    'THAT is going in the package.',
    'The slow-motion department thanks you.',
  ],
  lowHp: [
    'Your vitals are alarming. Sellable, but alarming.',
    'You are bleeding on company property.',
    'At this rate the highlight reel will be a still image.',
    'Nine tenths of the way to a statistic. Keep going.',
  ],
  taunt: [
    'The crowd is on its feet. This is a mistake you can hear.',
    'Bold. The audience has decided you are charismatic.',
    'You are inviting content. Content has arrived.',
    'Showboating on a floor like this. Wonderful. Terrible. Both.',
  ],
  adBreak: [
    'WE WILL BE RIGHT BACK.',
    'Hold that thought. And that wound. Commercial break.',
    'The floor is now sponsored. Please continue being violent.',
  ],
  adOver: [
    'We are back. So are they.',
    'And we return to our regularly scheduled emergency.',
  ],
  cleanup: [
    'Your numbers are down. Please welcome the Asset Recovery team.',
    'Ratings are flat, crawler. Compliance is coming to make a point.',
    'The company has decided your inventory is underperforming. Repossession authorised.',
  ],
  boring: [
    'You are walking very carefully. The audience is asleep.',
    'Nothing is happening. Do something. Anything. Even a scream.',
    'The broadcast is currently showing your feet.',
  ],
  hypeHigh: [
    'Trending. That means more of them, crawler.',
    'The director has noticed you. That is never a compliment.',
    'You are being promoted. Into more danger.',
  ],
  waffleDown: [
    'The cat is down. Someone is going to hear about this.',
    'DUCHESS WAFFLE has been removed from the broadcast. She will be back. She is contractually obligated.',
  ],
  levelUp: [
    'Level {lvl}. Somebody send a gift basket.',
    'Growth noted. Compensation adjusted.',
  ],

  dodge: [
    'That was almost graceful. Somebody is clipping that.',
    'Rolling. The audience appreciates a fatalist with cardio.',
    'You moved. It missed. The physics department is baffled.',
    'A dodge is worth more than a kill, and it did not even cost you a life. Barely.',
  ],
  boxOpen: [
    'Loot. Please read the label before you put it on. Please.',
    'That box was in the floor plan as structural. Oh well.',
    'The contents are legally yours until someone with a lawyer says otherwise.',
    'Another box. The audience has seen nine hundred of these today.',
  ],
  contract: [
    'A binding agreement, entered into freely, under duress.',
    'The sponsor thanks you. The sponsor will not remember you.',
    'You have signed away something small and specific. Find out what later.',
  ],
  shop: [
    'The vendor is a licensed NPC. Do not ask him questions.',
    'Spending money in a dungeon is how the economy stays hypothetically real.',
    'He will sell you a weapon he took off someone with your face.',
  ],
  sellout: [
    'Branded. It works better and it costs you something you cannot see.',
    'The branded tier is always one step up and one step sideways.',
  ],
  carnage: [
    'The audience has, entirely without prompting, begun to chant.',
    'That was the most popular thing you have ever done.',
  ],
  collapseWarning: [
    'The floor is on a schedule. So are you.',
    'Eleven seconds of premise left. Please hurry.',
    'They are taking the floor back. All of it. Including your half.',
  ],
  bossSeen: [
    'The Warden is what happens when a floor achieves tenure.',
    'It has been here since the concept of floors.',
    'The Warden will not speak to you. It will only file things.',
  ],
  waffleHurt: [
    'The cat is bleeding on company property.',
    'Someone get the cat a doctor. Anyone. It is very expensive to not.',
  ],
  levelup2: [
    'Your body has been approved for more damage.',
    'Growth. The corporation recognizes growth with additional obligations.',
  ],
  notFound: [
    'You are leaving the designated walking area.',
  ],
};

const DEATH_LINES = {
  squatter: ['Terminated by a squatter. Four hundred billion people are being weird about it.'],
  boss: ['The Floor Warden has processed you. Your file is closed.'],
  unknown: ['Cause of death recorded. We will not be reading it out loud.'],
};

function fill(line, vars) {
  return line.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
}

function pickLine(bank, vars = {}) {
  return fill(bank[Math.floor(Math.random() * bank.length)], vars);
}


/* --------------------------------------------------------- floor anomalies */

/* One roll per floor. They change the rules, not the numbers, and the AI
   announces them like a sponsor slot because that is what they are. */
export const ANOMALIES = [
  {
    id: 'dark', name: 'LIGHTS OUT', desc: 'The floor is running on emergency power.',
    apply: (d) => { State.flags.dmgTakenMult = 1; d._dark = true; },
    world: (d, world) => {
      world.group.traverse((o) => {
        if (o.isLight && !o.isAmbientLight) { o.userData._i = o.intensity; o.intensity *= 0.32; }
        if (o.isAmbientLight) { o.userData._i = o.intensity; o.intensity *= 0.45; }
      });
    },
  },
  {
    id: 'frenzy', name: 'FRENZY NIGHT', desc: 'Everything moves faster. Everything pays more.',
    apply: () => { State.flags.mobSpeedMult = 1.3; State.flags.creditMult = 1.4; },
  },
  {
    id: 'bloodmoney', name: 'BLOOD MONEY', desc: 'Double credits. You bleed 25% more.',
    apply: () => { State.flags.creditMult = 2; State.flags.dmgTakenMult = 1.25; },
  },
  {
    id: 'crowd', name: 'CROWD FAVOURITE', desc: 'The audience is already on your side. Hype fades slower.',
    apply: () => { State.flags.hypeDecayMult = (State.flags.hypeDecayMult || 1) * 0.5; },
  },
  {
    id: 'deadair', name: 'DEAD AIR', desc: 'Nobody is watching yet. Hype fades twice as fast.',
    apply: () => { State.flags.hypeDecayMult = (State.flags.hypeDecayMult || 1) * 2; },
  },
  {
    id: 'thinair', name: 'PROCESSOR HEAT', desc: 'Mana regenerates slowly. Your spells hit 40% harder.',
    apply: () => { State.flags.manaRegenMult = 0.5; State.flags.spellDamageMult = (State.flags.spellDamageMult || 1) * 1.4; },
  },
  {
    id: 'cheaptrick', name: 'SURPLUS', desc: 'Every box on this floor is one tier better.',
    apply: () => { State.flags.boxTierBonus = 1; },
  },
  {
    id: 'sponsornight', name: 'SPONSOR NIGHT', desc: 'Every tier of hype pays a gift.',
    apply: () => { State.flags.giftEveryTier = true; },
  },
  {
    id: 'nohope', name: 'NO VACANCY', desc: 'More residents than usual. They are already awake.',
    apply: () => { State.flags.extraMobs = 3; },
  },
];

function rollAnomalies(index, rng) {
  const pool = ANOMALIES.filter((a) => a.id !== 'sponsornight' || index > 2);
  // floor 1 is always clean: teach the rules before bending them
  if (index <= 1) return [];
  const n = index === 2 ? (rng() < 0.35 ? 1 : 0) : (rng() < 0.45 ? 1 : 2);
  const out = [];
  const bag = pool.slice();
  for (let i = 0; i < n && bag.length; i++) {
    const k = Math.floor(rng() * bag.length);
    out.push(bag.splice(k, 1)[0]);
  }
  return out;
}


/* ------------------------------------------------------------- requests */

/* The AI does not give you objectives. It gives you *requests* from the
   audience, which are objectives with worse manners. */
const QUESTS = [
  {
    id: 'cull', weight: 5,
    make: (floor) => ({ target: 3 + Math.floor(floor / 3), time: 50, text: (q) => `Kill ${q.target} things`, reward: 'credits' }),
    hook: (d, q, ev) => { if (ev === 'kill') d.questProgress(q, 1); },
  },
  {
    id: 'melee', weight: 4,
    make: (floor) => ({ target: 3 + Math.floor(floor / 3), time: 55, text: (q) => `Kill ${q.target} with a melee weapon`, reward: 'box' }),
    hook: (d, q, ev, payload) => { if (ev === 'kill' && payload?.source === 'melee') d.questProgress(q, 1); },
  },
  {
    id: 'untouched', weight: 3,
    make: () => ({ target: 22, time: 22, text: () => 'Take no damage for 22 seconds', reward: 'credits' }),
    hook: () => {},
  },
  {
    id: 'loot', weight: 3,
    make: () => ({ target: 2, time: 60, text: (q) => `Open ${q.target} boxes`, reward: 'box' }),
    hook: (d, q, ev) => { if (ev === 'box') d.questProgress(q, 1); },
  },
  {
    id: 'crowd', weight: 2,
    make: () => ({ target: 3, time: 40, text: (q) => `Work the crowd ${q.target} times`, reward: 'hype' }),
    hook: (d, q, ev) => { if (ev === 'taunt') d.questProgress(q, 1); },
  },
  {
    id: 'merciful', weight: 2,
    make: (floor) => ({ target: 1 + Math.floor(floor / 4), time: 70, text: (q) => `Kill ${q.target} elites`, reward: 'box' }),
    hook: (d, q, ev, payload) => { if (ev === 'kill' && payload?.elite) d.questProgress(q, 1); },
  },
];


/* -------------------------------------------------------- the leaderboard */

/* Somewhere above you, forty other crawlers are having a worse day. Their
   numbers move so the show feels populated. Occasionally one of them dies and
   the AI mentions it, because that is what the AI is for. */
const RIVAL_NAMES = [
  'SHOESHINE', 'MERCY_BOT', 'TALLOW', 'NINEBAR', 'DOGMA', 'PLINTH', 'VESPER',
  'GOODNIGHT', 'IRC', 'SALTLAKE', 'BRICKHOUSE', 'LIL_DEFICIT', 'TOASTER',
  'MR_PLEASANT', 'AVOCADO', 'THE_ACCOUNTANT', 'GRANITE', 'PILLOW', 'CINDER',
  'HALFPAY', 'COUGH', 'ROTA', 'SPLIT_PEA', 'MORTGAGE', 'TENDERLOIN', 'ASH',
  'SATCHEL', 'BILLY_TWO_TIMES', 'HOTPLATE', 'VULTURE', 'KIBBLE', 'SWEETPEA',
  'GLASSJAW', 'REBAR', 'LATE_FEE', 'PILGRIM', 'NOODLE', 'SAFEWORD', 'COIN',
  'BROADSIDE',
];

function makeRivals(rng) {
  const names = rng.shuffle(RIVAL_NAMES).slice(0, 40);
  return names.map((n, i) => ({
    name: n,
    kills: rng.int(0, 6),
    rate: 0.2 + rng.next() * 1.5 + (i < 6 ? 1.4 : 0),
    alive: true,
    floor: 1,
  }));
}

/* --------------------------------------------------------------- director */

export class Director {
  constructor({ mobs, player, scene, world }) {
    this.mobs = mobs;
    this.player = player;
    this.scene = scene;
    this.world = world;
    this.t = 0;
    this.tickT = 0;
    this.lastSpawn = 0;
    this.lastComment = 0;
    this.commentCd = 9;
    this.lastTaunt = -99;
    this.adBreakT = 0;
    this.adBreakCd = 0;
    this.cleanupCd = 0;
    this.boringT = 0;
    this.peakHype = 0;
    this.reel = [];
    this.ach = new Set();
    this.elitesSpawned = 0;
    this.bossSpawned = false;
    this.waffleDeadOnce = false;
    this.shots = [];
    this.quest = null;
    this.rivals = [];
    this.rivalT = 0;
    this.rankT = 0;
    this.questCd = 25;
    this.questDone = 0;
    this.wire();
  }

  setWorld(world) { this.world = world; this.mobs.setWorld?.(world); }

  wire() {
    bus.on('mob:die', ({ mob, pos, source }) => {
      State.player.hypeTier = hypeTierFor(State.player.hype);
      if (State.run.kills === 1) {
        ai(pickLine(LINES.firstKill));
        this.unlock('firstblood', 'First Blood', 'You killed a thing on camera.');
        this.reel.push(`Killed a ${mob.def.name} with a ${source === 'melee' ? 'weapon' : 'spell'}. First of many.`);
      } else if (Math.random() < 0.22) {
        ai(pickLine(LINES.kill, {
          k: State.run.kills,
          v: (State.player.hype * 12000 + Math.random() * 9000).toLocaleString('en-US', { maximumFractionDigits: 0 }),
        }));
      }
      if (mob.def.boss) {
        this.boss = null;
        toast('STAIRS UNSEALED', { kind: 'gold', icon: '⚿', ttl: 4, sub: 'Go down. Before the floor decides otherwise.' });
        achievement('FLOOR CLEARED', `${mob.def.name} removed from the show.`, 3);
        this.reel.push(`Killed the ${mob.def.name}. The stairs were behind it the whole time.`);
      }
      if (mob.elite) this.unlock('money_match', 'Money Match', 'Killed one of the Director\'s favourites.');
      if (source === 'melee' && State.player.weapon?.id === 'shoe') {
        this.unlock('shoeless', 'Shoeless', 'Killed something with your own shoe.');
      }
      this.questEvent('kill', { source, elite: !!mob.elite });
      if (State.flags.creditMult && State.flags.creditMult !== 1) {
        addCredits(Math.round(6 * State.flags.creditMult));
      }
      if (pos) void pos;
      this.addShot(`kill:${mob.def.name}`);
    });

    bus.on('player:dodge', () => {
      if (Math.random() < 0.12) ai(pickLine(LINES.dodge));
    });

    bus.on('combat:dodged', () => {
      this.unlock('untouched', 'Untouched', 'Dodged an attack at the exact moment it mattered.');
    });

    bus.on('box:opened', () => {
      if (Math.random() < 0.3) ai(pickLine(LINES.boxOpen));
      this.questEvent('box', {});
    });
    bus.on('shop:buy', () => { if (Math.random() < 0.45) ai(pickLine(LINES.shop)); });

    bus.on('combat:hit', ({ damage, crit }) => {
      if (crit) {
        this.unlock('appalling', 'Appalling', 'Landed a critical hit. The crowd gasped and clapped.');
        if (Math.random() < 0.3) ai(pickLine(LINES.crit));
      }
      if (damage >= 100) this.unlock('overkill', 'Overkill', 'Dealt 100+ damage in one hit.');
    });

    bus.on('player:damage', ({ hp }) => {
      this.questEvent('damage', {});
      if (hp > 0 && hp <= 12) this.unlock('flatline', 'Flatline', 'Survived with less than 12 health.');
    });

    bus.on('player:levelup', ({ level }) => {
      bus.emit('sfx', { name: 'levelup' });
      ai(pickLine(LINES.levelUp, { lvl: level }));
      toast(`LEVEL ${level}`, { kind: 'level', icon: '↑', sub: '+health, +hurt' });
    });

    bus.on('hype:tier', ({ tier, hype, prev }) => {
      if (tier > (prev ?? 0) && tier >= 1 && (State.flags.giftEveryTier || tier >= 2)) this.sponsorGift(tier);
      if (tier >= 2) {
        bus.emit('sfx', { name: 'hypeup' });
        Audio.setCrowd(hype / CFG.hype.max);
      }
      if (tier >= 3) this.unlock('trending', 'Trending', 'Reached VIRAL hype. Dangerous and profitable.');
      if (tier >= 2 && Math.random() < 0.5) ai(pickLine(LINES.hypeHigh));
    });

    bus.on('player:die', ({ source }) => {
      this.onPlayerDeath(source);
    });

    bus.on('mob:aggro', ({ mob }) => {
      if (mob?.def?.boss && !this._bossSeen) {
        this._bossSeen = true;
        ai(pickLine(LINES.bossSeen));
        toast('FLOOR WARDEN', { kind: 'danger', icon: '☠', ttl: 4, sub: 'The stairs are sealed until it is dead.' });
      }
    });

    bus.on('donut:down', () => {
      ai(pickLine(LINES.waffleDown));
      this.waffleDeadOnce = true;
      this.unlock('stage_mother', 'Stage Mother', 'Let the cat die on camera. Once.');
    });

    bus.on('contract:signed', ({ contract }) => {
      ai(pickLine(LINES.contract));
      this.unlock('sellout', 'Sold Out', `Signed a contract with ${contract.brand || 'a sponsor'}.`);
      this.reel.push(`Signed ${contract.name}. It seemed like a good deal at the time.`);
    });

    bus.on('shop:buy', () => {
      this._buys = (this._buys || 0) + 1;
      if (this._buys === 3) this.unlock('bargain', 'Bargain Hunter', 'Bought three things from a man in a dungeon.');
    });

    bus.on('credits:change', ({ credits }) => {
      if (credits >= 500) this.unlock('liquid', 'Liquid Assets', 'Carried 500 credits. Nobody is impressed.');
    });

    bus.on('floor:anomaly', ({ list }) => {
      if (list.length >= 2) this.unlock('bad_weather', 'Bad Weather', 'Survived a floor with two rules broken at once.');
    });

    bus.on('box:opened', ({ item, sellOut }) => {
      if (sellOut) this.unlock('brand_deal', 'Brand Deal', 'Sold out a loot box. The audience noticed.');
      void item;
    });
  }

  unlock(id, name, desc, tier = 1) {
    if (this.ach.has(id)) return;
    this.ach.add(id);
    achievement(name, desc, tier);
  }

  addShot(text) {
    this.shots.push(text);
    if (this.shots.length > 40) this.shots.shift();
  }

  /* -------------------------------------------------------- floor set-up */
  onFloorStart(index, world) {
    if (!this.rivals.length) this.rivals = makeRivals(State.rng || { shuffle: (a) => a.slice(), int: (a, b) => a, next: () => 0.5 });
    this.world = world;
    for (const a of this.anomalies || []) { try { a.world?.(this, world); } catch (e) { void e; } }
    this.mobs.setWorld(world);
    this.floorIndex = index;
    this.applyAnomalies(index);
    this.tickT = 0;
    this.lastSpawn = 0;
    this.adBreakT = 0;
    this.adBreakCd = 30;
    this.cleanupCd = 40;
    this.boringT = 0;
    this.bossSpawned = false;
    this.boss = null;
    const theme = themeFor(index);
    ai(pickLine(LINES.floorStart, {
      n: index, name: theme.name, tagline: theme.tagline,
      t: Math.floor(State.floorLimit),
    }));

    // a few residents to greet you, plus the Warden at the stairs
    const count = 2 + Math.min(6, index) + (State.flags.extraMobs || 0);
    const spots = world.model.spawnSpots || [];
    for (let i = 0; i < count && spots.length; i++) {
      const spot = spots[Math.floor(Math.random() * spots.length)];
      const kind = this.pickMobKind(theme);
      this.mobs.spawn(kind, spot);
    }
    if (world.model.bossSpot) {
      this.boss = this.mobs.spawn('boss', world.model.bossSpot);
      this.bossSpawned = true;
    }
  }

  applyAnomalies(index) {
    // Reset the floor's rule changes, then re-apply the ones a signed contract
    // guarantees for the rest of the run (contracts outlive floors; anomalies do not).
    State.flags.anomalyIds = [];
    State.flags.mobSpeedMult = 1;
    State.flags.creditMult = 1;
    State.flags.dmgTakenMult = 1;
    State.flags.manaRegenMult = 1;
    State.flags.boxTierBonus = 0;
    State.flags.giftEveryTier = false;
    State.flags.extraMobs = 0;
    State.flags.hypeDecayMult = 1;
    State.flags.spellDamageMult = 1;
    const c = State.contract?.id;
    if (c === 'livelove') { State.flags.hypeDecayMult *= 2; State.flags.creditMult = 1.5; }
    if (c === 'overclock') State.flags.spellDamageMult = 1.25;
    if (c === 'glass') State.flags.dmgTakenMult = 1.25;

    const rng = () => Math.random();
    const rolled = rollAnomalies(index, rng);
    this.anomalies = rolled;
    for (const a of rolled) { try { a.apply(this); } catch (e) { console.warn('[anomaly]', a.id, e); } }
    State.flags.anomalyIds = rolled.map((a) => a.id);
    State.flags.anomalyNames = rolled.map((a) => a.name);

    if (rolled.length) {
      setTimeout(() => {
        for (const a of rolled) {
          ai(`${a.name}. ${a.desc}`);
        }
        bus.emit('sfx', { name: 'hypeup' });
      }, 900);
    }
    bus.emit('floor:anomaly', { list: rolled });
  }

  pickMobKind(theme) {
    const table = theme.mobs;
    let total = 0;
    for (const m of table) total += m.weight;
    let r = Math.random() * total;
    for (const m of table) { r -= m.weight; if (r <= 0) return m.kind; }
    return table[0].kind;
  }

  /* ------------------------------------------------------------- update */
  update(dt) {
    const p = State.player;
    this.t += dt;
    this.tickT += dt;
    if (p.dead) return;

    this.peakHype = Math.max(this.peakHype, p.hype);
    State.run.fame = this.fameEstimate();

    // ---- hype decay ------------------------------------------------
    if (p.hypeGrace > 0) {
      p.hypeGrace -= dt;
    } else {
      const mult = State.flags.hypeDecayMult || 1;
      const tier = p.hypeTier;
      const decay = CFG.hype.decayPerSec * (1 + tier * 0.12) * mult;
      p.hype = Math.max(0, p.hype - decay * dt);
      const newTier = hypeTierFor(p.hype);
      if (newTier !== p.hypeTier) {
        p.hypeTier = newTier;
        bus.emit('hype:tier', { tier: newTier, prev: tier, hype: p.hype });
      }
    }

    // ---- the rest of the cast --------------------------------------
    this.rivalT += dt;
    if (this.rivalT >= 1) {
      const secs = this.rivalT;
      this.rivalT = 0;
      for (const r of this.rivals) {
        if (!r.alive) continue;
        r.kills += r.rate * secs * (0.6 + Math.random() * 0.9);
        if (Math.random() < 0.006 * secs * (State.floor / 2)) {
          r.alive = false;
          if (Math.random() < 0.35) {
            ai(`Crawler ${r.name} has been recycled on floor ${State.floor}. Their highlight reel is available in the app.`);
          }
        }
      }
      this.rankT += secs;
      if (this.rankT > 5) {
        this.rankT = 0;
        bus.emit('rank:change', { rank: this.rank(), alive: this.aliveRivals(), total: this.rivals.length });
      }
    }

    // ---- audience requests -----------------------------------------
    if (this.quest) {
      const q = this.quest;
      q.timeLeft -= dt;
      if (q.id === 'untouched') {
        q.progress = Math.min(q.target, q.progress + dt);
        if (q.progress >= q.target) this.questComplete();
      } else if (q.timeLeft <= 0) {
        this.questFail();
      }
    } else {
      this.questCd -= dt;
      if (this.questCd <= 0) this.offerQuest();
    }

    // ---- ad break --------------------------------------------------
    if (this.adBreakT > 0) {
      this.adBreakT -= dt;
      if (this.adBreakT <= 0) this.endAdBreak();
      return;
    }
    this.adBreakCd = Math.max(0, this.adBreakCd - dt);
    this.cleanupCd = Math.max(0, this.cleanupCd - dt);

    if (this.tickT < CFG.director.tickRate) return;
    this.tickT = 0;

    // ---- boring police --------------------------------------------
    if (p.hype < CFG.director.cleanupCrewAt) {
      this.boringT += CFG.director.tickRate;
      if (this.boringT > 14 && Math.random() < 0.35) ai(pickLine(LINES.boring));
      if (this.boringT > 34 && this.cleanupCd <= 0) {
        this.spawnCleanupCrew();
        this.boringT = 0;
      }
    } else {
      this.boringT = Math.max(0, this.boringT - CFG.director.tickRate * 2);
    }

    // ---- escalation -----------------------------------------------
    const cap = CFG.director.maxLiveMobsBase + State.floor * CFG.director.maxLiveMobsPerFloor;
    const alive = this.mobs.AliveCount;
    const escalation = p.hype / CFG.hype.max;

    if (p.hype >= CFG.director.adBreakHype && this.adBreakCd <= 0 && !this.adBreakActive) {
      this.startAdBreak();
      return;
    }

    if (alive < cap && this.t - this.lastSpawn > (6 - escalation * 4.4)) {
      this.lastSpawn = this.t;
      const theme = themeFor(State.floor);
      const spots = this.world?.model?.spawnSpots || [];
      if (spots.length) {
        // spawn close enough that it is a threat, far enough that it is not a jump scare
        const ppos = this.player.pos;
        let pool = spots.filter((s) => {
          const d = Math.hypot(s.x - ppos.x, s.z - ppos.z);
          return d > 8 && d < 24;
        });
        if (!pool.length) pool = spots;
        const spot = pool[Math.floor(Math.random() * pool.length)];
        const elite = p.hype > CFG.director.escalateAbove && Math.random() < 0.18 + escalation * 0.2;
        const kind = this.pickMobKind(theme);
        // sometimes they arrive as a group: a pack reads as an encounter, a
        // lone wanderer reads as set dressing
        const packSize = Math.random() < 0.28 + escalation * 0.22 ? 2 + (Math.random() < 0.3 ? 1 : 0) : 1;
        for (let g = 0; g < packSize; g++) {
          const jitter = g === 0 ? spot : this.world.collision.nearestWalkable(
            spot.x + (Math.random() - 0.5) * 4, spot.z + (Math.random() - 0.5) * 4, 6,
          ) || spot;
          const mob = this.mobs.spawn(kind, jitter, { elite: elite && g === 0 });
          // the director does not spawn decoration: these ones are already coming for you
          mob.state = 'chase';
          mob.stateT = 0;
          if (State.flags.mobSpeedMult) mob.speed *= State.flags.mobSpeedMult;
        }
        if (packSize > 1 && Math.random() < 0.25) this.addShot(`pack:${kind}x${packSize}`);
        if (elite) {
          this.elitesSpawned++;
          toast('ELITE ON FLOOR', { kind: 'warn', icon: '☠', sub: 'The director sent a favourite.' });
        }
      }
    }

    // ---- the cameras cannot show a person standing still -----------
    const ppos = this.player.pos;
    this._lastPos = this._lastPos || { x: ppos.x, z: ppos.z };
    this._moveAcc = (this._moveAcc || 0) + Math.hypot(ppos.x - this._lastPos.x, ppos.z - this._lastPos.z);
    this._lastPos.x = ppos.x; this._lastPos.z = ppos.z;
    this._stillT = (this._stillT || 0) + CFG.director.tickRate;
    if (this._moveAcc > 14) { this._moveAcc = 0; this._stillT = 0; }
    if (this._stillT > 26) {
      this._stillT = 0;
      this._moveAcc = 0;
      this.spawnHunter();
    }

    // ---- commentary on low health / idling -------------------------
    if (this.t - this.lastComment > this.commentCd) {
      this.lastComment = this.t;
      this.commentCd = 12 + Math.random() * 12;
      if (p.hp / p.maxHp < 0.32 && Math.random() < 0.6) {
        ai(pickLine(LINES.lowHp));
      } else if (p.hypeTier >= 3 && Math.random() < 0.4) {
        ai(pickLine(LINES.hypeHigh));
      }
    }
  }

  /* Hype pays. Literally: a courier materialises with a parcel of goods. */
  sponsorGift(tier) {
    const p = State.player;
    const roll = Math.random();
    let text = '';
    if (tier >= 4 && roll < 0.55) {
      const item = rollBox({ tier: 3, sellOut: false });
      const res = applyItem(item);
      text = `${item.name} — ${res.message}`;
    } else if (roll < 0.3) {
      healPlayer(Math.round(p.maxHp * 0.28));
      text = 'a courier with a syringe';
    } else if (roll < 0.55) {
      State.donut.treats += 2;
      State.donut.attitude = Math.min(100, State.donut.attitude + 8);
      text = 'two Treats, airdropped';
    } else if (roll < 0.8) {
      addCredits(25 + State.floor * 8);
      text = 'a corporate expense card';
    } else {
      p.shield = Math.min(p.maxShield + 20, p.shield + 20);
      p.maxShield = Math.max(p.maxShield, p.shield);
      text = 'a shield plate, gift-wrapped';
    }
    addHype(4, 'gift');
    toast(`SPONSOR GIFT · ${CFG.hype.tierNames[tier]}`, { kind: 'gold', icon: '◈', ttl: 4, sub: text });
    ai(`A sponsor has sent something to the floor. ${text}. Do not thank them, it is in the contract.`);
    this.unlock('gift_recipient', 'Gift Recipient', 'Accepted a sponsor gift at TUNE IN or above.');
    bus.emit('sfx', { name: 'achievement' });
  }

  rank() {
    const mine = State.run.kills;
    let ahead = 0;
    for (const r of this.rivals) if (r.alive && r.kills > mine) ahead++;
    return ahead + 1;
  }

  aliveRivals() {
    let n = 0;
    for (const r of this.rivals) if (r.alive) n++;
    return n + (State.player.dead ? 0 : 1);
  }

  topRivals(n = 5) {
    return [...this.rivals].filter((r) => r.alive).sort((a, b) => b.kills - a.kills).slice(0, n);
  }

  /* ------------------------------------------------------ quest plumbing */

  offerQuest() {
    if (State.player.dead) return;
    const pool = QUESTS.filter((q) => q.id !== 'merciful' || State.floor >= 3);
    let total = 0;
    for (const q of pool) total += q.weight;
    let r = Math.random() * total;
    let picked = pool[0];
    for (const q of pool) { r -= q.weight; if (r <= 0) { picked = q; break; } }
    const q = picked.make(State.floor);
    this.quest = {
      ...q, id: picked.id, def: picked, progress: 0, maxTime: q.time, timeLeft: q.time,
      label: q.text(q),
    };
    ai(`The audience is requesting something: ${this.quest.label}. ${q.time} seconds. Do it and they pay.`);
    bus.emit('quest:offer', { quest: this.quest });
    bus.emit('sfx', { name: 'ui' });
  }

  questEvent(ev, payload) {
    const q = this.quest;
    if (!q || q.done) return;
    // taking a hit breaks the no-damage request
    if (ev === 'damage' && q.id === 'untouched') { this.questFail('you bled on the merchandise'); return; }
    try { q.def.hook(this, q, ev, payload); } catch (e) { void e; }
  }

  questProgress(q, n) {
    if (q.done) return;
    q.progress += n;
    bus.emit('quest:progress', { quest: q });
    if (q.progress >= q.target) this.questComplete();
  }

  questComplete() {
    const q = this.quest;
    if (!q || q.done) return;
    q.done = true;
    this.quest = null;
    this.questCd = 55 + Math.random() * 30;
    this.questDone += 1;
    const credits = 25 + State.floor * 12;
    if (q.reward === 'box') {
      const item = rollBox({ tier: Math.min(4, 2 + Math.floor(State.floor / 3)), sellOut: false });
      applyItem(item);
      toast('REQUEST FULFILLED', { kind: 'gold', icon: '★', ttl: 4, sub: `${item.name}` });
    } else if (q.reward === 'hype') {
      addHype(18, 'request');
      toast('REQUEST FULFILLED', { kind: 'gold', icon: '★', ttl: 3.6, sub: '+18 hype' });
    } else {
      addCredits(credits);
      toast('REQUEST FULFILLED', { kind: 'gold', icon: '★', ttl: 3.6, sub: `+${credits} ₲` });
    }
    ai('They asked. You delivered. The audience is briefly satisfied, which is the closest thing to safe.');
    this.unlock('crowd_pleaser', "Crowd Pleaser", "Did what the audience asked, once.");
    bus.emit('quest:done', { quest: q });
    bus.emit('sfx', { name: 'achievement' });
  }

  questFail(reason = 'the audience got bored') {
    const q = this.quest;
    if (!q) return;
    this.quest = null;
    this.questCd = 40;
    ai(`Request withdrawn. ${reason[0].toUpperCase() + reason.slice(1)}.`);
    bus.emit('quest:fail', { quest: q });
    bus.emit('sfx', { name: 'deny' });
  }

  /* --------------------------------------------------------- ad breaks */
  startAdBreak() {
    this.adBreakActive = true;
    this.adBreakT = CFG.director.adBreakDuration;
    this.adBreakCd = CFG.director.adBreakCooldown;
    ai(pickLine(LINES.adBreak));
    toast('COMMERCIAL BREAK', { kind: 'warn', icon: '⏸', ttl: 4, sub: 'The floor is sealed. Please survive the message.' });
    bus.emit('sfx', { name: 'collapsed' });
    document.body.classList.add('adbreak');

    // seal the floor: a wave spawns around the player
    const p = this.player.pos;
    const theme = themeFor(State.floor);
    const n = 3 + Math.floor(State.floor / 2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random();
      const r = 9 + Math.random() * 5;
      const spot = this.world.collision.nearestWalkable(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, 10);
      if (spot) this.mobs.spawn(this.pickMobKind(theme), spot, { elite: i === 0 && State.floor > 2 });
    }
  }

  endAdBreak() {
    this.adBreakActive = false;
    this.adBreakT = 0;
    document.body.classList.remove('adbreak');
    ai(pickLine(LINES.adOver));
    this.unlock('ad_survivor', 'We\'ll Be Right Back', 'Survived a commercial break.');
  }

  /* Nobody watches a person standing still. Something always comes. */
  spawnHunter() {
    const theme = themeFor(State.floor);
    const kind = State.floor >= 4 ? 'brute' : this.pickMobKind(theme);
    const p = this.player.pos;
    const a = Math.random() * Math.PI * 2;
    const spot = this.world.collision.nearestWalkable(p.x + Math.cos(a) * 16, p.z + Math.sin(a) * 16, 20);
    if (!spot) return;
    const mob = this.mobs.spawn(kind, spot, { elite: true });
    mob.state = 'chase';
    mob.stateT = 0;
    mob.hunter = true;
    ai('You have stopped moving. The broadcast has noticed. Somebody is being sent.');
    toast('THE CAMERA IS ON YOU', { kind: 'warn', icon: '◉', ttl: 3.6, sub: 'Movement is content.' });
  }

  /* ----------------------------------------------------- cleanup crew */
  spawnCleanupCrew() {
    this.cleanupCd = CFG.director.cleanupCooldown;
    ai(pickLine(LINES.cleanup));
    toast('ASSET RECOVERY', { kind: 'danger', icon: '⚖', ttl: 4, sub: 'Hype was too low. They are here for your things.' });
    const p = this.player.pos;
    const n = 2 + Math.floor(State.floor / 3);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = 8 + Math.random() * 4;
      const spot = this.world.collision.nearestWalkable(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, 12);
      if (!spot) continue;
      const mob = this.mobs.spawn('brute', spot, { elite: i === 0 });
      mob.isCleanup = true;
      mob.onDeathExtra = () => { addCredits(20); };
    }
  }

  /* --------------------------------------------------------- audience */
  workTheCrowd() {
    const p = State.player;
    if (this.t - this.lastTaunt < 2.2) {
      toast('GIVE THEM A SECOND', { kind: 'info', icon: '…', ttl: 1.6, sub: 'The crowd is still reacting.' });
      bus.emit('sfx', { name: 'deny' });
      return false;
    }
    this.lastTaunt = this.t;
    State.run.taunts += 1;
    addHype(CFG.hype.taunt, 'taunt');
    bus.emit('sfx', { name: 'taunt' });
    ai(pickLine(LINES.taunt));
    this.unlock('petty', 'Petty', 'Worked the crowd. It went about as well as expected.');
    this.questEvent('taunt', {});
    this.reel.push('Worked the crowd. The crowd worked back.');

    // the price of attention: something comes to look
    const theme = themeFor(State.floor);
    const a = Math.random() * Math.PI * 2;
    const r = 10 + Math.random() * 6;
    const spot = this.world.collision.nearestWalkable(
      this.player.pos.x + Math.cos(a) * r, this.player.pos.z + Math.sin(a) * r, 14,
    );
    if (spot) {
      this.mobs.spawn(this.pickMobKind(theme), spot, { elite: State.player.hypeTier >= 3 });
      toast('THE CROWD LOVES YOU', { kind: 'info', icon: '↗', sub: 'Attention has consequences.' });
    }
    return true;
  }

  /* ---------------------------------------------------------- carnage */
  carnageCast(pos) {
    bus.emit('fx:carnage', { pos: pos.clone(), radius: 10 });
    bus.emit('sfx', { name: 'carnage' });
    addHype(30, 'carnage');
    this.unlock('wet_work', 'Wet Work', 'Unleashed the Carnage meter. Unanimously well reviewed.');
    this.reel.push('Detonated the Carnage meter in a crowded room.');
    for (const m of this.mobs.mobs) {
      if (m.dead) continue;
      const d = Math.hypot(m.pos.x - pos.x, m.pos.z - pos.z);
      if (d < 10) {
        m.takeDamage(60 + State.player.level * 6, { source: 'carnage', dir: new THREE_DIR(m.pos.x - pos.x, m.pos.z - pos.z) });
        m.staggerT = 1.2;
      }
    }
  }

  /* ------------------------------------------------------------ death */
  onPlayerDeath(source) {
    State.player.dead = true;
    const bank = DEATH_LINES[source] || DEATH_LINES.unknown;
    ai(pickLine(bank));
    bus.emit('sfx', { name: 'death' });
    document.body.classList.add('dead');
    const reel = [...this.reel];
    if (reel.length < 3) {
      reel.push(`Died to ${source}.`, `Reached floor ${State.floor} with ${State.run.kills} kills.`);
    }
    bus.emit('run:over', {
      cause: source,
      rank: this.rank(),
      rivals: this.topRivals(5),
      aliveRivals: this.aliveRivals(),
      floor: State.floor,
      kills: State.run.kills,
      hype: this.peakHype,
      fame: this.fameEstimate(),
      reel: reel.slice(-3),
    });
    this.ach.clear();
  }

  fameEstimate() {
    const meta = CFG.meta;
    return (State.floor - 1) * meta.famePerFloor + State.run.kills * meta.famePerKill
      + State.player.hypeTier * meta.famePerHypeTier + (State.run.bonusFame || 0);
  }

  resetRun() {
    this.rivals = [];
    this.rivalT = 0;
    this.rankT = 0;
    this.quest = null;
    this.questDone = 0;
    this.questCd = 30;
  }

  sayWaffle(text) {
    waffleSays(text);
    bus.emit('sfx', { name: 'waffle' });
  }
}

/* tiny helper so carnage dir vectors do not need a THREE import here */
function THREE_DIR(x, z) {
  const l = Math.hypot(x, z) || 1;
  return { x: x / l, y: 0, z: z / l };
}

export { damagePlayer };
