/* Nine floors, nine sets. Palettes, fog, mob tables, one tagline each.

   Everything the game already read is unchanged: id, name, tagline, surface, fog,
   ambient, light, accent, mobs, hazards. Added for worldgen: `propMix` (weights over
   the six prop types floorMesh can render), `pillarChance`, `layout` (archetype
   hint, plus `layoutAlt` for a rng remix), `mobWeights` (base mix that shifts with
   depth) and `light2` (a second accent for lamps and hazard tinting). */

export const THEMES = [
  {
    id: 'basement',
    name: 'THE BASEMENT',
    tagline: 'Somebody left the lights on for you.',
    surface: { wall: 'wall', floor: 'floor', wallTint: 0xffffff, floorTint: 0xffffff },
    fog: { color: 0x0a0a0f, near: 10, far: 46 },
    ambient: { color: 0x3a3550, intensity: 0.42 },
    light: { color: 0xffb066, intensity: 9, distance: 16 },
    accent: 0xff8a3d,
    light2: 0xff4d6d,
    mobs: [{ kind: 'squatter', weight: 5 }, { kind: 'rat', weight: 3 }],
    hazards: ['spikes'],
    // jars of paint, someone's mattress, plumbing that predates the building
    propMix: { brazier: 3, crate: 4, bones: 3, barrel: 3, pipe: 3, sign: 2 },
    pillarChance: 0.5,
    mobWeights: { base: { squatter: 5, rat: 3 }, perDepth: { squatter: -0.3, rat: 0.35 } },
    layout: 'rooms',
    layoutAlt: ['warren'],
  },
  {
    id: 'mall',
    name: 'THE MALL',
    tagline: 'Everything must go. So must you.',
    surface: { wall: 'metal', floor: 'slab', wallTint: 0xdfe6ee, floorTint: 0xf0f4f8 },
    fog: { color: 0x0d1014, near: 12, far: 54 },
    ambient: { color: 0x5a6f8a, intensity: 0.35 },
    light: { color: 0xd8ecff, intensity: 9, distance: 18 },
    accent: 0x63d8ff,
    light2: 0xff5ad0,
    mobs: [{ kind: 'mannequin', weight: 5 }, { kind: 'squatter', weight: 2 }, { kind: 'caster', weight: 2 }],
    hazards: ['spikes', 'glass'],
    // direction signs never point at the exit, and the shopfittings are still here
    propMix: { brazier: 2, crate: 6, bones: 1, barrel: 2, pipe: 3, sign: 6 },
    pillarChance: 0.5,
    mobWeights: { base: { mannequin: 5, squatter: 2, caster: 2 }, perDepth: { mannequin: -0.3, squatter: -0.05, caster: 0.3 } },
    layout: 'grid',
    layoutAlt: ['arena'],
  },
  {
    id: 'sewer',
    name: 'THE SEWER OF COMMERCE',
    tagline: 'Liquid assets, mostly.',
    surface: { wall: 'rock', floor: 'slab', wallTint: 0x9fb08c, floorTint: 0xb8c8a8 },
    fog: { color: 0x06120c, near: 8, far: 40 },
    ambient: { color: 0x2a4a38, intensity: 0.4 },
    light: { color: 0x5fe08f, intensity: 7.4, distance: 15 },
    accent: 0x38c97c,
    light2: 0xb8ff3a,
    mobs: [{ kind: 'rat', weight: 6 }, { kind: 'caster', weight: 3 }, { kind: 'brute', weight: 2 }],
    hazards: ['acid'],
    propMix: { brazier: 2, crate: 2, bones: 2, barrel: 3, pipe: 6, sign: 1 },
    pillarChance: 0.25,
    mobWeights: { base: { rat: 6, caster: 3, brute: 2 }, perDepth: { rat: -0.4, caster: 0.1, brute: 0.35 } },
    layout: 'warren',
    layoutAlt: ['catacomb'],
  },
  {
    id: 'cubicles',
    name: 'THE CUBICLE FARM',
    tagline: 'Per my last email: perish.',
    surface: { wall: 'metal', floor: 'slab', wallTint: 0xc9d6d0, floorTint: 0xdbe6e0 },
    fog: { color: 0x0e1412, near: 14, far: 62 },
    ambient: { color: 0x7c8f86, intensity: 0.62 },
    light: { color: 0xf2fff6, intensity: 7, distance: 20 },
    accent: 0x8ef2c0,
    light2: 0xffe066,
    mobs: [{ kind: 'drone', weight: 6 }, { kind: 'mannequin', weight: 3 }, { kind: 'caster', weight: 2 }],
    hazards: ['spikes'],
    // every cubicle identical, every cubicle with somebody's mug still in it
    propMix: { brazier: 2, crate: 5, bones: 1, barrel: 1, pipe: 2, sign: 4 },
    pillarChance: 0.15,
    mobWeights: { base: { drone: 6, mannequin: 3, caster: 2 }, perDepth: { drone: -0.4, mannequin: 0.25, caster: 0.2 } },
    layout: 'catacomb',
    layoutAlt: ['grid'],
  },
  {
    id: 'abattoir',
    name: 'THE RENDERING PLANT',
    tagline: 'Grade A, all the way down.',
    surface: { wall: 'rust', floor: 'metal', wallTint: 0xd8a08c, floorTint: 0xc8b0a8 },
    fog: { color: 0x140707, near: 10, far: 42 },
    ambient: { color: 0x5e2a2a, intensity: 0.4 },
    light: { color: 0xff5a4a, intensity: 9.2, distance: 17 },
    accent: 0xd8402f,
    light2: 0xffb03a,
    mobs: [{ kind: 'brute', weight: 5 }, { kind: 'rat', weight: 4 }, { kind: 'caster', weight: 2 }],
    hazards: ['acid', 'spikes'],
    propMix: { brazier: 4, crate: 3, bones: 6, barrel: 3, pipe: 3, sign: 1 },
    pillarChance: 0.55,
    mobWeights: { base: { brute: 5, rat: 4, caster: 2 }, perDepth: { rat: -0.3, brute: 0.2, caster: 0.15 } },
    layout: 'rooms',
    layoutAlt: ['catacomb'],
  },
  {
    id: 'casino',
    name: 'THE FLOOR OF ODDS',
    tagline: 'House always wins. You are not the house.',
    surface: { wall: 'metal', floor: 'carpet', wallTint: 0xf0c8ff, floorTint: 0xffe0f4 },
    fog: { color: 0x180a1c, near: 12, far: 48 },
    ambient: { color: 0x5a3468, intensity: 0.38 },
    light: { color: 0xf05ac6, intensity: 9.2, distance: 16 },
    accent: 0xe04cb8,
    light2: 0x7cf0ff,
    mobs: [{ kind: 'mannequin', weight: 4 }, { kind: 'caster', weight: 4 }, { kind: 'brute', weight: 3 }],
    hazards: ['spikes', 'glass'],
    // one big gaming hall: pit bosses, slot crates, and a lot of signage
    propMix: { brazier: 4, crate: 3, bones: 2, barrel: 2, pipe: 1, sign: 5 },
    pillarChance: 0.55,
    mobWeights: { base: { mannequin: 4, caster: 4, brute: 3 }, perDepth: { mannequin: -0.3, caster: 0.05, brute: 0.3 } },
    layout: 'arena',
    layoutAlt: ['grid'],
  },
  {
    id: 'garden',
    name: 'THE BOTANICAL',
    tagline: 'Please do not water the exhibits.',
    surface: { wall: 'moss', floor: 'grass', wallTint: 0xb8e0a8, floorTint: 0xa8d898 },
    fog: { color: 0x08140a, near: 9, far: 44 },
    ambient: { color: 0x35583a, intensity: 0.38 },
    light: { color: 0x9fe07a, intensity: 7.4, distance: 16 },
    accent: 0x76c94a,
    light2: 0xff9a4d,
    mobs: [{ kind: 'spore', weight: 5 }, { kind: 'brute', weight: 3 }, { kind: 'rat', weight: 2 }],
    hazards: ['acid'],
    propMix: { brazier: 3, crate: 3, bones: 3, barrel: 2, pipe: 3, sign: 2 },
    pillarChance: 0.3,
    mobWeights: { base: { spore: 5, brute: 3, rat: 2 }, perDepth: { spore: -0.3, brute: 0.3, rat: 0.05 } },
    layout: 'warren',
    layoutAlt: ['catacomb'],
  },
  {
    id: 'servers',
    name: 'THE SERVER FARM',
    tagline: 'Your highlight reel is stored here. Written by you.',
    surface: { wall: 'metal', floor: 'metal', wallTint: 0xa8c8ff, floorTint: 0xb8d0ff },
    fog: { color: 0x040a16, near: 14, far: 60 },
    ambient: { color: 0x2a4a8a, intensity: 0.45 },
    light: { color: 0x5ac8ff, intensity: 11, distance: 18 },
    accent: 0x3ad0ff,
    light2: 0xff3b6a,
    mobs: [{ kind: 'drone', weight: 5 }, { kind: 'caster', weight: 4 }, { kind: 'brute', weight: 3 }],
    hazards: ['spikes'],
    // cold aisles: cabling, crates of drives, and evacuation signs nobody followed
    propMix: { brazier: 2, crate: 4, bones: 1, barrel: 1, pipe: 6, sign: 3 },
    pillarChance: 0.5,
    mobWeights: { base: { drone: 5, caster: 4, brute: 3 }, perDepth: { drone: -0.4, caster: 0.15, brute: 0.3 } },
    layout: 'grid',
    layoutAlt: ['arena'],
  },
  {
    id: 'throne',
    name: 'THE APPOINTED FLOOR',
    tagline: 'One of you leaves. Statistically.',
    surface: { wall: 'gold', floor: 'marble', wallTint: 0xffe8b0, floorTint: 0xfff4e0 },
    fog: { color: 0x0e0a04, near: 13, far: 58 },
    ambient: { color: 0x6a5428, intensity: 0.4 },
    light: { color: 0xffd070, intensity: 12, distance: 20 },
    accent: 0xffc040,
    light2: 0xff5a2a,
    mobs: [{ kind: 'brute', weight: 4 }, { kind: 'caster', weight: 3 }, { kind: 'drone', weight: 3 }],
    hazards: ['spikes', 'acid'],
    propMix: { brazier: 6, crate: 2, bones: 3, barrel: 1, pipe: 2, sign: 3 },
    pillarChance: 0.6,
    mobWeights: { base: { brute: 4, caster: 3, drone: 3 }, perDepth: { brute: 0.15, caster: 0.1, drone: 0.1 } },
    layout: 'arena',
    layoutAlt: ['catacomb'],
  },
];

export function themeFor(index) {
  return THEMES[Math.min(index - 1, THEMES.length - 1)];
}

/* Mob weights that drift with depth: the same floor's roster gets heavier as the
   run goes on, so a late remix of THE BASEMENT is not the floor it was. Pure data
   (base + perDepth * (index - 1)), so it stays readable and inspectable. */
export function mobWeightsFor(index) {
  const t = themeFor(index);
  const w = t.mobWeights || { base: {}, perDepth: {} };
  const kinds = new Set([...Object.keys(w.base || {}), ...Object.keys(w.perDepth || {})]);
  const out = [];
  for (const kind of kinds) {
    const weight = Math.max(0.2, (w.base[kind] || 0) + (w.perDepth[kind] || 0) * (index - 1));
    out.push({ kind, weight });
  }
  return out.sort((a, b) => b.weight - a.weight);
}

export function floorLabel(index) {
  const t = themeFor(index);
  return `FLOOR ${index}`;
}
