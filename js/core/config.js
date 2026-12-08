/* Every tunable number in one place. Balance lives here, not scattered in systems. */

export const CFG = {
  // ---- world geometry ------------------------------------------------
  tile: 4,
  wallHeight: 4.2,
  world: {
    baseSize: 27,          // grid cells on floor 1
    sizePerFloor: 1.5,
    maxSize: 45,
    roomAttempts: 90,
    roomMin: 4,
    roomMax: 9,
    corridorBend: 0.35,
    collapseMargin: 1.25,  // cells eaten per second at full collapse
  },

  // ---- player --------------------------------------------------------
  player: {
    radius: 0.42,
    eyeHeight: 1.62,
    walk: 5.0,
    sprint: 7.8,
    accel: 26,
    friction: 14,
    airControl: 0.4,
    pitchLimit: 1.45,
    mouseSens: 0.0022,

    maxHp: 100,
    hpPerLevel: 14,
    maxMana: 50,
    manaRegen: 2.4,
    maxStamina: 100,
    stamRegen: 20,
    sprintCost: 17,
    dodgeCost: 26,
    dodgeSpeed: 15,
    dodgeTime: 0.26,
    dodgeIFrames: 0.24,
    dodgeCooldown: 0.45,

    interactRange: 3.0,
    pickupRange: 2.2,
    invulnAfterHit: 0.35,
  },

  // ---- combat --------------------------------------------------------
  combat: {
    meleeRange: 2.6,
    meleeArc: 1.25,        // radians, half-arc
    critChance: 0.13,
    critMult: 2.2,
    knockback: 3.0,
    hitStop: 0.045,
    friendlyFire: false,
  },

  // ---- hype / audience ----------------------------------------------
  hype: {
    max: 100,
    decayPerSec: 1.05,      // when not being watched-worthy
    decayGrace: 5,          // seconds of hype-neutral play before decay starts
    taunt: 12,              // hype from WORK THE CROWD
    killBase: 5,
    killMelee: 3,
    killRanged: 1.5,
    killPerfectDodge: 14,
    killOverkill: 8,
    gainMult: 1,
    tiers: [0, 18, 42, 68, 88],
    tierNames: ['DEAD AIR', 'TUNE IN', 'TRENDING', 'VIRAL', 'ALL EYES'],
    viewerBase: 40_000,
    viewersPerHype: 460_000,
    viewerMax: 400_000_000_000,   // 400 billion viewers at ALL EYES
  },

  // ---- the AI Director ----------------------------------------------
  director: {
    tickRate: 0.5,
    escalateAbove: 60,      // hype at which elites start showing up
    adBreakHype: 84,        // hype that can trigger a commercial break
    adBreakCooldown: 55,
    adBreakDuration: 22,
    cleanupCrewAt: 8,       // hype below this, after the grace window
    cleanupCooldown: 70,
    maxLiveMobsBase: 7,
    maxLiveMobsPerFloor: 1.4,
  },

  // ---- floor clock ---------------------------------------------------
  floor: {
    timeBase: 300,          // 5:00 on floor 1
    timePerFloor: 42,
    timeMin: 190,
  },

  // ---- companion -----------------------------------------------------
  donut: {
    name: 'DUCHESS WAFFLE',
    maxHp: 60,
    hpPerLevel: 8,
    lives: 9,
    followDist: 3.2,
    sprintDist: 7,
    speed: 5.4,
    attackRange: 2.2,
    attackCooldown: 1.1,
    damage: 9,
    attitudeDecay: 0.9,     // per 10s of boring play
    treatAttitude: 18,
    auraDmgBonus: 0.18,
    swipeRange: 14,
    reviveTreatCost: 3,     // grows each death
    reviveTime: 4.5,
  },

  // ---- loot ----------------------------------------------------------
  loot: {
    boxBaseChance: 0.55,
    tiers: ['COMMON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM'],
    tierColor: ['#9aa0a6', '#b4703a', '#c9d1d9', '#d4af37', '#7ce7ff'],
  },

  // ---- save / meta ---------------------------------------------------
  meta: {
    famePerFloor: 120,
    famePerKill: 4,
    famePerHypeTier: 60,
  },
};

export const COLORS = {
  hp: '#c8342b',
  shield: '#5fd0e8',
  mana: '#4b6df5',
  stam: '#c9d13b',
  carnage: '#f05a1e',
  hype: '#8b5cf6',
  gold: '#e8b64c',
  danger: '#ff3b30',
  ink: '#07070a',
};
