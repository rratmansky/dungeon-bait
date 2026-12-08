/* Duchess Waffle. A cat with a crown, opinions, and nine lives she intends to
   spend conspicuously.

   She is built facing local +Z, like the mobs, so one facing formula works for
   everybody. Her posture (sit / sulk / glow) is part of the model, not the HUD:
   you should be able to read her mood from across the room. */

import * as THREE from 'three';
import { CFG } from '../core/config.js';
import { bus } from '../core/events.js';
import { State, addHype, addCredits } from '../state.js';
import { creatureMat, glowMat, hotMat } from '../render/creature.js';
import { Rig, blob, capsule, cyl, cone, torus, lathe, plate, tube, sphere, limb, foot, eyes as eyePair, contactShadow } from './kit.js';
import { waffleSays } from '../ui/narrator.js';

const D = CFG.donut;

const LINES = {
  order: {
    hunt: [
      'Finally. Violence.',
      'I was already going.',
      'Point me at something small.',
      'I will do it badly, on purpose, so it counts as a favour.',
    ],
    guard: [
      'I will stand here and be magnificent.',
      'You owe me for this.',
      'Guard duty. How undignified.',
      'Stand behind me. Not that close.',
    ],
    swipe: [
      'I am a thief now. Excellent.',
      'Foraging. Like a common animal.',
      'I have always wanted to steal.',
      'I will take the good things. You take the smell.',
    ],
  },
  taunt: [
    'Eyes on me, ugly.',
    'I am the interesting one.',
    'You are addressing the wrong cat.',
    'Come here. I have opinions about your face.',
  ],
  kill: [
    'That one was mine. Kindly note it.',
    'I did the work. You take the credit. As usual.',
    'Nine lives. Zero patience.',
    'A blue ribbon for that one. Not a red. Blue.',
    'It bled on my paws. Add it to your bill.',
    'Put that on the record. And in the highlight reel.',
  ],
  hurt: [
    'I have been ASSAULTED.',
    'This is not acceptable. File a complaint.',
    'You let it touch me.',
    'My coat. MY COAT.',
    'That is going in my memoir.',
    'Somebody is going to be sued in a language they do not speak.',
  ],
  down: [
    'I am dead. This is your fault.',
    'Tell the audience I was brave. And thin.',
    'I have been murdered. On camera. Again.',
    'Note the time. I want it in the contract dispute.',
  ],
  revive: [
    'I have returned. It cost you {n} treats. It should have cost more.',
    'Nine lives is not infinite. It is merely nine. That was {n} treats.',
    'I am alive, you are poorer, and I am raising my price to {n}.',
    'Resurrection at {n} treats. Inflation is real and I am the market.',
  ],
  treat: [
    'Acceptable.',
    'I suppose I forgive you.',
    'More.',
    'You may live. For now.',
    'Correct. Do it again.',
    'This is the only competent thing you have done today.',
  ],
  sulk: [
    'I am not coming.',
    'Do not speak to me.',
    'When you decide to be interesting, summon me.',
    'I am sitting down in protest. It is permanent until it is not.',
    'I have gone deaf. Conveniently.',
  ],
  box: [
    'It was not even locked. Amateur hour.',
    'Mine now. You can have the box.',
    'I opened it with my FACE. You are welcome.',
    'Contents: disappointing. Box: mine.',
  ],
  coin: [
    'Loose change off a corpse. This is my life now.',
    'He will not be needing this.',
    'I took it out of his pocket. He was using it for blood.',
    'Small money. Small monster. Small day.',
  ],
  stuck: [
    'I am not stuck. I am THINKING.',
    'This floor is badly built and I am filing a complaint.',
    'I was not lost. I was taking a moment.',
  ],
  idle: [
    'Nothing to steal. Nothing to kill. Nothing to sit on.',
    'I have inspected this room. It is beneath comment.',
    'Wake me when something dies.',
  ],
};

function pick(m) { return m[Math.floor(Math.random() * m.length)]; }
function fill(line, vars) { return line.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m)); }

export class Donut {
  constructor({ scene, world, mobs, player }) {
    this.scene = scene;
    this.world = world;
    this.mobs = mobs;
    this.player = player;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.target = null;
    this.attackCd = 0;
    this.thoughtT = 0;
    this.sulkT = 0;
    this.reviveT = 0;
    this.reviveCost = D.reviveTreatCost;
    this.costMult = 1;
    this.hop = 0;
    this.hitFlash = 0;
    this.now = 0;
    this.guardT = 0;
    this.swipeTarget = null;
    this.swipeIdleT = 0;
    this.swipeReturn = 0;
    this.stuckT = 0;
    this.stuckAnchor = new THREE.Vector3();
    this.lookAt = null;
    this.sulking = false;
    this.mesh = this.build();
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.downed = false;
    this.wire();
  }

  build() {
    const rig = new Rig();

    /* A tortoiseshell Persian: cream base, orange patches, near-black patches,
       and a flat face. The patches are separate flattened shells sitting a hair
       proud of the body, which is how you get three coat colours out of one
       mesh without painting a texture per cat. */
    const cream = creatureMat('tortie', { color: 0xffffff });
    const ginger = creatureMat('fur', { color: 0xc07a38 });
    const soot = creatureMat('fur', { color: 0x4a3a30 });
    const pink = creatureMat('hide', { color: 0xe8a0a8, roughness: 0.5 });
    const eyeM = {
      socket: creatureMat('fur', { color: 0x2a2018, roughness: 0.95 }),
      iris: hotMat(0x9bff5a, { emissive: 0x9bff5a, intensity: 0.9, metalness: 0.2, roughness: 0.2 }),
      pupil: hotMat(0x08080a, { emissive: 0x000000, intensity: 0, roughness: 0.1 }),
      glint: glowMat(0xffffff, 1.4),
    };
    // the hit flash writes emissive into this one, so it must not be shared
    const furMat = cream.clone();
    furMat.userData.baseColor = new THREE.Color(0xffffff);

    const pivot = rig.node('pivot', 'root', {});

    /* ---- body: a fluffy loaf with a chest ruff ------------------------ */
    rig.part('pivot', blob(0.115, { sx: 1.0, sy: 0.95, sz: 1.55 }), furMat, { pos: [0, 0.2, -0.02] });
    rig.part('pivot', blob(0.1, { sx: 0.98, sy: 1.0, sz: 0.9 }), furMat, { pos: [0, 0.198, -0.13] });   // haunches
    rig.part('pivot', blob(0.098, { sx: 0.95, sy: 0.95, sz: 0.8 }), furMat, { pos: [0, 0.215, 0.14] });   // chest
    // ruff: fluff under the chin, not a tutu round the neck
    rig.part('pivot', blob(0.085, { sx: 1.05, sy: 0.7, sz: 0.6 }), cream, { pos: [0, 0.2, 0.155] });

    /* ---- legs: short, fluffy, mostly hidden by the coat ---------------- */
    const legs = [];
    for (const sgn of [1, -1]) {
      const name = sgn > 0 ? 'legR' : 'legL';
      rig.node(name, 'pivot', { pos: [sgn * 0.062, 0.17, 0.1] });
      rig.part(name, limb({ len: 0.11, rTop: 0.034, rMid: 0.031, rBot: 0.021, belly: 0.35 }), cream, {});
      // a soft paw: four toes, no claws (they are retracted, as is correct)
      foot(rig, name, cream, {
        pos: [0, -0.17, 0.004], len: 0.078, w: 0.036, toes: 4, toeR: 0.0085, bare: true,
      });
      legs.push(rig.nodes.get(name));
    }
    for (const sgn of [1, -1]) {
      const name = sgn > 0 ? 'hockR' : 'hockL';
      rig.node(name, 'pivot', { pos: [sgn * 0.065, 0.17, -0.14] });
      // hind leg: haunch, hock, paw — a cat's back leg is not a straight stick
      rig.part(name, limb({ len: 0.09, rTop: 0.045, rMid: 0.042, rBot: 0.026, belly: 0.45 }), cream, {});
      rig.part(name, sphere(0.026, 9, 7), cream, { pos: [0, -0.092, 0.006] });
      rig.part(name, limb({ len: 0.075, rTop: 0.024, rMid: 0.021, rBot: 0.015, belly: 0.3 }), cream,
        { pos: [0, -0.095, 0.008], rot: [0.16, 0, 0] });
      foot(rig, name, cream, {
        pos: [0, -0.17, 0.01], len: 0.072, w: 0.034, toes: 4, toeR: 0.0085, bare: true,
      });
      legs.push(rig.nodes.get(name));
    }

    /* ---- head: flat-faced, big-eyed, small ears ------------------------ */
    rig.node('head', 'pivot', { pos: [0, 0.3, 0.2] });
    rig.part('head', blob(0.095, { sx: 1.05, sy: 0.95, sz: 0.95 }), cream, {});
    rig.part('head', blob(0.058, { sx: 1.1, sy: 0.8, sz: 0.72 }), cream, { pos: [0, -0.038, 0.052] });     // muzzle
    rig.part('head', blob(0.019, { sx: 1.25, sy: 0.8, sz: 0.5 }), pink, { pos: [0, -0.022, 0.095] });       // nose leather
    rig.part('head', blob(0.052, { sx: 1.2, sy: 0.5, sz: 0.6 }), cream, { pos: [0, -0.062, 0.062] });     // chin
    eyePair(rig, 'head', eyeM, { r: 0.017, x: 0.038, y: 0.016, z: 0.079, tilt: 0.16, socketScale: 1.15, slit: true });
    // ears: small triangles with a pink inside
    for (const sgn of [1, -1]) {
      rig.part('head', lathe([[0.034, 0], [0.031, 0.026], [0.02, 0.048], [0.0008, 0.055]], 8), cream,
        { pos: [sgn * 0.052, 0.055, -0.008], rot: [-0.12, sgn * 0.35, sgn * 0.26], scale: [1, 1, 0.5] });
      rig.part('head', lathe([[0.017, 0], [0.015, 0.018], [0.0008, 0.032]], 8), pink,
        { pos: [sgn * 0.054, 0.058, 0.006], rot: [-0.12, sgn * 0.35, sgn * 0.26], scale: [1, 1, 0.4] });
    }
    // whiskers
    for (const sgn of [1, -1]) {
      for (let i = 0; i < 3; i++) {
        rig.part('head', cyl(0.0022, 0.0008, 0.1, 4), cream, {
          pos: [sgn * 0.038, -0.03 + i * 0.01, 0.08],
          rot: [0.35 - i * 0.1, sgn * 0.5, sgn * (0.8 + i * 0.12)],
        });
      }
    }

    /* ---- tail: a plume, built along -Z so rotation.x lifts it --------- */
    rig.node('tail', 'pivot', { pos: [0, 0.21, -0.19] });
    const pts = [[0, 0, 0], [0, 0.02, -0.07], [0.01, 0.075, -0.115], [0.02, 0.145, -0.115], [0.02, 0.195, -0.075]];
    rig.part('tail', tube(pts, 0.03, 10, 7), cream, {});
    // the plume: fluff along the whole length, darkest at the tip
    for (let i = 0; i < 4; i++) {
      const t = i / 3;
      rig.part('tail', blob(0.026 + t * 0.004, { sx: 1.05, sy: 1.7, sz: 0.95 }), i > 2 ? soot : cream, {
        pos: [0.008 + t * 0.014, 0.07 + t * 0.13, -0.095 - t * 0.015],
      });
    }
    rig.part('tail', blob(0.021, { sx: 1.0, sy: 1.7, sz: 1.0 }), soot, { pos: [0.022, 0.202, -0.078] });

    /* ---- the regalia --------------------------------------------------- */
    // collar + brass tag
    rig.part('pivot', torus(0.072, 0.011, 5, 16), creatureMat('leather', { color: 0x6a2a34 }),
      { pos: [0, 0.246, 0.13], rot: [0.65, 0, 0] });
    rig.part('pivot', plate(0.032, 0.026, 0.008, 0.008), creatureMat('brass', { color: 0xd8b45a }),
      { pos: [0, 0.2, 0.2], rot: [0.5, 0, 0] });
    // crown on the head
    rig.node('crown', 'head', { pos: [0, 0.079, 0.004], rot: [0.12, 0, 0] });
    const gold = creatureMat('brass', { color: 0xe8c060 });
    rig.part('crown', torus(0.043, 0.011, 6, 16), gold, { rot: [Math.PI / 2, 0, 0] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      rig.part('crown', cone(0.012, 0.03, 4), gold, { pos: [Math.cos(a) * 0.043, 0.019, Math.sin(a) * 0.043] });
      rig.part('crown', sphere(0.006, 6, 5), gold, { pos: [Math.cos(a) * 0.043, 0.036, Math.sin(a) * 0.043] });
    }

    const built = rig.build();
    const g = built.root;

    // the spark hangs above her head; posture() writes its y every frame
    const spark = new THREE.Mesh(sphere(0.022, 8, 6), glowMat(0xffc040, 3));
    spark.position.set(0, 0.5, 0.24);
    g.add(spark);

    // attitude aura
    const glowMat2 = new THREE.MeshBasicMaterial({
      color: 0xffc040, transparent: true, opacity: 0.16,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const glow = new THREE.Mesh(sphere(0.4, 10, 8), glowMat2);
    glow.position.set(0, 0.28, 0);
    glow.visible = false;
    g.add(glow);

    g.add(contactShadow(0.3, 0.5));

    g.userData.pivot = pivot;
    g.userData.body = rig.nodes.get('pivot');
    g.userData.furMat = furMat;
    g.userData.tail = rig.nodes.get('tail');
    g.userData.crown = rig.nodes.get('crown');
    g.userData.head = rig.nodes.get('head');
    g.userData.legs = legs;
    g.userData.spark = spark;
    g.userData.glow = glow;
    g.userData.glowMat = glowMat2;
    g.scale.setScalar(1.15);
    return g;
  }

  wire() {
    bus.on('mob:die', ({ source }) => {
      if (!this.active) return;
      State.donut.attitude = Math.min(100, State.donut.attitude + (source === 'melee' ? 2.5 : 1));
      State.donut.xp += 6;
      if (State.donut.xp >= 40) {
        State.donut.xp -= 40;
        State.donut.level += 1;
        State.donut.maxHp += D.hpPerLevel;
        State.donut.hp = State.donut.maxHp;
        waffleSays(`Level ${State.donut.level}. I am now slightly more dangerous.`);
      }
      if (Math.random() < 0.12) waffleSays(pick(LINES.kill));
    });
    bus.on('player:damage', () => {
      if (this.downed || !this.active) return;
      if (State.donut.mode === 'guard' && Math.random() < 0.35) {
        State.donut.attitude = Math.max(0, State.donut.attitude - 1.5);
      }
    });
  }

  get active() { return State.donut.alive && !this.downed; }

  spawn(pos) {
    const sp = this.world.collision.nearestWalkable(pos.x + 1.6, pos.z + 1.2) || pos;
    this.pos.set(sp.x, 0, sp.z);
    this.mesh.position.copy(this.pos);
    this.mesh.visible = true;
    this.downed = false;
    this.sulkT = 0;
    this.swipeTarget = null;
    this.swipeReturn = 0;
    this.stuckAnchor.copy(this.pos);
    this.stuckT = 0;
    State.donut.alive = true;
    State.donut.hp = State.donut.maxHp;
  }

  setWorld(world) {
    this.world = world;
    this.swipeTarget = null;
  }

  order(mode) {
    State.donut.mode = mode;
    if (State.donut.attitude < 25) {
      waffleSays(pick(LINES.sulk));
      this.sulkT = 3;
      bus.emit('sfx', { name: 'deny' });
      return false;
    }
    this.swipeTarget = null;
    this.swipeReturn = 0;
    waffleSays(pick(LINES.order[mode]));
    bus.emit('sfx', { name: 'waffle' });
    return true;
  }

  feed() {
    if (State.donut.treats <= 0) {
      waffleSays('You have nothing. I can smell that.');
      return false;
    }
    State.donut.treats -= 1;
    State.donut.attitude = Math.min(100, State.donut.attitude + D.treatAttitude);
    State.donut.hp = Math.min(State.donut.maxHp, State.donut.hp + 15);
    this.sulkT = 0;                    // a treat is an apology she accepts
    waffleSays(pick(LINES.treat));
    bus.emit('sfx', { name: 'waffle' });
    addHype(3, 'cat content');
    return true;
  }

  takeDamage(n, fromPos) {
    if (!this.active) return;
    State.donut.hp -= n;
    this.hitFlash = 0.25;
    if (Math.random() < 0.35) waffleSays(pick(LINES.hurt));
    if (State.donut.hp <= 0) this.down();
    void fromPos;
  }

  down() {
    if (this.downed) return;
    this.downed = true;
    State.donut.alive = false;
    State.donut.lives -= 1;
    State.donut.downs += 1;
    State.donut.hp = 0;
    this.reviveT = D.reviveTime;
    // nine lives, nine invoices: each one costs more than the last
    this.costMult = 1 + State.donut.downs * 0.6;
    this.reviveCost = Math.ceil(D.reviveTreatCost * this.costMult);
    State.donut.attitude = Math.max(0, State.donut.attitude - 25);
    waffleSays(pick(LINES.down));
    bus.emit('donut:down', { lives: State.donut.lives });
    bus.emit('sfx', { name: 'death' });
    // a downed cat lies down, dramatically
    this.mesh.rotation.z = Math.PI / 2.2;
  }

  revive() {
    this.downed = false;
    State.donut.alive = true;
    State.donut.hp = State.donut.maxHp;
    this.mesh.rotation.z = 0;
    this.pos.copy(this.player.pos);
    this.mesh.position.copy(this.pos);
    this.stuckAnchor.copy(this.pos);
    waffleSays(fill(pick(LINES.revive), { n: this.reviveCost }));
    bus.emit('donut:revive', {});
  }

  /* ------------------------------------------------------------ update */

  update(dt) {
    const st = State.donut;
    const p = this.player;
    this.now += dt;

    if (this.downed) {
      if (st.lives <= 0) { this.mesh.visible = false; return; }
      if (st.treats >= this.reviveCost) {
        st.treats -= this.reviveCost;
        this.revive();
      } else {
        this.reviveT = Math.max(0, this.reviveT - dt);
        if (this.reviveT <= 0) {
          // she always comes back; the treats come out of your pocket later
          st.treats = 0;
          this.revive();
        }
      }
      return;
    }
    if (!st.alive) { this.mesh.visible = false; return; }
    this.mesh.visible = true;

    st.attitude = Math.max(0, Math.min(100, st.attitude));
    this.sulkT = Math.max(0, this.sulkT - dt);
    this.attackCd = Math.max(0, this.attackCd - dt);
    this.guardT = Math.max(0, this.guardT - dt);
    this.swipeIdleT = Math.max(0, this.swipeIdleT - dt);
    this.thoughtT -= dt;
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      const m = this.mesh.userData.furMat;
      m.emissive = new THREE.Color(0xff0000);
      m.emissiveIntensity = this.hitFlash * 3;
    } else if (this.mesh.userData.furMat.emissiveIntensity !== 0) {
      this.mesh.userData.furMat.emissiveIntensity = 0;
    }

    const sulking = st.attitude < 25 || this.sulkT > 0;
    this.sulking = sulking;

    const toPX = p.pos.x - this.pos.x;
    const toPZ = p.pos.z - this.pos.z;
    const distP = Math.hypot(toPX, toPZ) || 0.0001;

    let moveX = 0, moveZ = 0;
    let speed = D.speed;
    this.lookAt = null;

    if (sulking) {
      // she refuses to work, turns her back on you, and sits. She still will
      // not let the camera forget her, so she trails you at a distance.
      this.lookAt = { x: this.pos.x - toPX, z: this.pos.z - toPZ };
      if (distP > 9) {
        moveX = (toPX / distP) * speed * 0.8;
        moveZ = (toPZ / distP) * speed * 0.8;
      }
    } else if (st.mode === 'swipe') {
      const r = this.thinkSwipe(dt, distP, toPX, toPZ, speed);
      moveX = r.x; moveZ = r.z;
    } else if (st.mode === 'guard') {
      const r = this.thinkGuard(dt, distP, toPX, toPZ, speed);
      moveX = r.x; moveZ = r.z;
    } else {
      const r = this.thinkHunt(dt, distP, toPX, toPZ, speed);
      moveX = r.x; moveZ = r.z;
    }

    const wantsToMove = Math.hypot(moveX, moveZ) > 0.5;

    if (moveX || moveZ) {
      const mv = this.world.collision.moveCircle(this.pos.x, this.pos.z, moveX * dt, moveZ * dt, 0.3);
      this.pos.x = mv.x; this.pos.z = mv.z;
    }

    // never permanently wedged: three seconds of pushing a wall and she
    // teleports to the crawler's shoulder, complaining
    if (wantsToMove) {
      if (this.pos.distanceToSquared(this.stuckAnchor) > 0.25) {
        this.stuckAnchor.copy(this.pos);
        this.stuckT = 0;
      } else {
        this.stuckT += dt;
        if (this.stuckT > 3) this.unstick();
      }
    } else {
      this.stuckAnchor.copy(this.pos);
      this.stuckT = 0;
    }

    // ---- translate to mesh ----------------------------------------
    this.mesh.position.x = this.pos.x;
    this.mesh.position.z = this.pos.z;
    if (this.hop > 0) {
      this.hop -= dt;
      this.mesh.position.y = Math.sin((1 - this.hop / 0.35) * Math.PI) * 0.45;
    } else this.mesh.position.y = 0;

    let facing = this.mesh.rotation.y;
    if (this.lookAt) facing = Math.atan2(this.lookAt.x - this.pos.x, this.lookAt.z - this.pos.z);
    if (moveX || moveZ) facing = Math.atan2(moveX, moveZ);
    let d = ((facing - this.mesh.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    this.mesh.rotation.y += d * Math.min(1, dt * 8);

    this.posture(dt, sulking);

    if (this.thoughtT <= 0) {
      this.thoughtT = 16 + Math.random() * 20;
      if (Math.random() < 0.4 && !this.lookAt) waffleSays(pick(LINES.idle));
      if (st.mode !== 'guard') st.attitude = Math.max(0, st.attitude - 1);
    }
  }

  /* Posture is the mood readout: sit and sulk, or stand tall and glow. */
  posture(dt, sulking) {
    const ud = this.mesh.userData;
    const pivot = ud.pivot;
    const wantTilt = sulking ? -0.42 : 0;
    pivot.rotation.x += (wantTilt - pivot.rotation.x) * Math.min(1, dt * 5);
    const wantY = sulking ? -0.09 : 0;
    pivot.position.y += (wantY - pivot.position.y) * Math.min(1, dt * 5);

    const t = this.now;
    ud.tail.rotation.z = sulking
      ? Math.sin(t * 9) * 0.5                              // furious flicking
      : Math.sin(t * 3) * 0.35;
    ud.tail.rotation.x = sulking ? 1.5 : 0.9;              // tail wrapped when sulking
    ud.crown.rotation.z = Math.sin(t * 2) * 0.12;
    ud.spark.position.y = 0.5 + Math.sin(t * 4) * 0.01;

    const glowing = State.donut.attitude >= 80 && !sulking;
    ud.glow.visible = glowing;
    if (glowing) {
      ud.glowMat.opacity = 0.12 + Math.abs(Math.sin(t * 3)) * 0.08;
      ud.glow.scale.setScalar(1 + Math.sin(t * 3) * 0.06);
    }
  }

  /* ------------------------------------------------------------- modes */

  thinkHunt(dt, distP, toPX, toPZ, speed) {
    const out = { x: 0, z: 0 };
    this.target = this.nearestMob(14);
    if (this.target) {
      this.lookAt = this.target.pos;
      const dx = this.target.pos.x - this.pos.x;
      const dz = this.target.pos.z - this.pos.z;
      const dist = Math.hypot(dx, dz) || 0.0001;
      if (dist > 1.3) { out.x = (dx / dist) * speed; out.z = (dz / dist) * speed; }
      else if (this.attackCd <= 0) this.pounce(this.target);
      return out;
    }
    if (distP > D.followDist) {
      const s = distP > D.sprintDist ? 1.5 : 1;
      out.x = (toPX / distP) * speed * s;
      out.z = (toPZ / distP) * speed * s;
    }
    return out;
  }

  thinkGuard(dt, distP, toPX, toPZ, speed) {
    const out = { x: 0, z: 0 };
    const p = this.player;
    this.target = this.nearestMob(16);
    if (!this.target) {
      if (distP > 2.2) { out.x = (toPX / distP) * speed; out.z = (toPZ / distP) * speed; }
      return out;
    }
    this.lookAt = this.target.pos;
    // stand on the line between the crawler and the problem
    const vx = this.target.pos.x - p.pos.x;
    const vz = this.target.pos.z - p.pos.z;
    const vl = Math.hypot(vx, vz) || 1;
    const px = p.pos.x + (vx / vl) * 2.2;
    const pz = p.pos.z + (vz / vl) * 2.2;
    const dx = px - this.pos.x;
    const dz = pz - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.7) { out.x = (dx / d) * speed; out.z = (dz / d) * speed; }

    // and pull it onto herself, which mobs.js resolves against the cat
    const tdist = Math.hypot(this.target.pos.x - this.pos.x, this.target.pos.z - this.pos.z);
    if (this.guardT <= 0 && tdist < 13) {
      this.guardT = 5.5;
      const sorted = typeof this.target.taunt === 'function' ? this.target.taunt(this, 5) : false;
      if (sorted) bus.emit('sfx', { name: 'taunt' });
      if (Math.random() < 0.5) waffleSays(pick(LINES.taunt));
    }
    // still a cat: she will take the free hit
    if (tdist <= 1.6 && this.attackCd <= 0) this.pounce(this.target);
    return out;
  }

  thinkSwipe(dt, distP, toPX, toPZ, speed) {
    const out = { x: 0, z: 0 };

    // she took something out of a box: bring it back before going for more
    if (this.swipeReturn > 0) {
      this.swipeReturn -= dt;
      if (this.swipeReturn > 0 && distP > 2.0) {
        out.x = (toPX / distP) * speed;
        out.z = (toPZ / distP) * speed;
        return out;
      }
      this.swipeReturn = 0;
      waffleSays(this.smallBonus(this.pos));
      return out;
    }

    // a box she was heading for may have been opened by the crawler
    if (this.swipeTarget && (this.swipeTarget.data.opened || this.swipeTarget.obj?.visible === false)) {
      this.swipeTarget = null;
    }
    if (!this.swipeTarget) this.swipeTarget = this.nearestBox();

    if (this.swipeTarget) {
      const t = this.swipeTarget;
      this.lookAt = t.pos;
      const dx = t.pos.x - this.pos.x;
      const dz = t.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz) || 0.0001;
      if (d > 1.7) { out.x = (dx / d) * speed; out.z = (dz / d) * speed; }
      else this.openBox(t);
      return out;
    }

    const corpse = this.nearestCorpse(16);
    if (corpse) {
      this.lookAt = corpse.pos;
      const dx = corpse.pos.x - this.pos.x;
      const dz = corpse.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz) || 0.0001;
      if (d > 1.2) { out.x = (dx / d) * speed; out.z = (dz / d) * speed; }
      else this.pickpocket(corpse);
      return out;
    }

    // nothing worth stealing: heel and complain about it
    if (distP > D.followDist) {
      out.x = (toPX / distP) * speed;
      out.z = (toPZ / distP) * speed;
    } else if (this.swipeIdleT <= 0) {
      this.swipeIdleT = 7 + Math.random() * 6;
      waffleSays(pick(LINES.idle));
    }
    return out;
  }

  /* ----------------------------------------------------------- actions */

  pounce(target) {
    this.attackCd = D.attackCooldown;
    const dx = target.pos.x - this.pos.x, dz = target.pos.z - this.pos.z;
    const dmg = D.damage + State.donut.level * 3 + (State.donut.attitude >= 80 ? 8 : State.donut.attitude >= 70 ? 6 : 0);
    target.takeDamage(dmg, { source: 'waffle', dir: new THREE.Vector3(dx, 0, dz).normalize() });
    bus.emit('fx:impact', { pos: target.pos.clone().setY(0.8), dir: new THREE.Vector3(0, 1, 0), gore: 0.3 });
    addHype(2, 'cat kill');
    this.hop = 0.35;
  }

  openBox(box) {
    if (box.data.opened) return;      // never count or hide the same box twice
    box.data.opened = true;
    if (box.obj) box.obj.visible = false;
    State.run.boxes += 1;
    bus.emit('box:autoopened', { pos: { x: box.pos.x, z: box.pos.z }, tier: box.data.tier, by: 'waffle' });
    bus.emit('sfx', { name: 'boxopen' });
    bus.emit('fx:spark', { pos: new THREE.Vector3(box.pos.x, 0.6, box.pos.z), color: 0xffc040 });
    this.swipeTarget = null;
    this.hop = 0.35;
    this.swipeReturn = 4;    // walk it back to the crawler first
    waffleSays(pick(LINES.box));
  }

  pickpocket(corpse) {
    const got = this.mobs.takeCorpse?.(corpse) ?? corpse.credits;
    if (got) addCredits(got);
    bus.emit('sfx', { name: 'ui' });
    bus.emit('fx:spark', { pos: new THREE.Vector3(corpse.pos.x, 0.4, corpse.pos.z), color: 0xffc040 });
    waffleSays(`${pick(LINES.coin)} ${got}₲.`);
    this.hop = 0.3;
  }

  /* Whatever she found on the way back. Small, random, and always hers too.
     Returns a line, because a bonus she does not mention is not a bonus. */
  smallBonus(pos) {
    const roll = Math.random();
    let line;
    if (roll < 0.45) {
      const c = 4 + Math.floor(Math.random() * 11);
      addCredits(c);
      bus.emit('fx:spark', { pos: new THREE.Vector3(pos.x, 0.8, pos.z), color: 0xffc040 });
      line = `${c}₲. My fee.`;
    } else if (roll < 0.75) {
      State.donut.treats += 1;
      line = 'A treat. Mine.';
    } else {
      State.donut.hp = Math.min(State.donut.maxHp, State.donut.hp + 12);
      line = 'I feel better. You look worse.';
    }
    State.donut.xp += 4;
    return line;
  }

  unstick() {
    const p = this.player.pos;
    const spot = this.world.collision.nearestWalkable(p.x + 1.4, p.z + 1.4, 10) || p;
    this.pos.set(spot.x, 0, spot.z);
    this.mesh.position.x = spot.x;
    this.mesh.position.z = spot.z;
    this.stuckAnchor.copy(this.pos);
    this.stuckT = 0;
    this.swipeTarget = null;
    waffleSays(pick(LINES.stuck));
    bus.emit('fx:spark', { pos: this.pos.clone().setY(0.5), color: 0xffc040 });
  }

  /* ----------------------------------------------------------- queries */

  nearestMob(maxDist) {
    let best = null, bestD = maxDist;
    for (const m of this.mobs.mobs) {
      if (m.dead) continue;
      const d = Math.hypot(m.pos.x - this.pos.x, m.pos.z - this.pos.z);
      if (d < bestD && this.world.collision.lineOfSight(this.pos.x, this.pos.z, m.pos.x, m.pos.z)) {
        bestD = d; best = m;
      }
    }
    return best;
  }

  nearestBox() {
    let best = null, bestD = D.swipeRange;
    for (const it of this.world.interactables || []) {
      if (it.type !== 'box' || it.data.opened) continue;
      const d = Math.hypot(it.pos.x - this.pos.x, it.pos.z - this.pos.z);
      if (d < bestD && this.world.collision.lineOfSight(this.pos.x, this.pos.z, it.pos.x, it.pos.z)) {
        bestD = d; best = it;
      }
    }
    return best;
  }

  nearestCorpse(maxDist) {
    const list = this.mobs.corpses || [];
    let best = null, bestD = maxDist;
    for (const c of list) {
      const d = Math.hypot(c.pos.x - this.pos.x, c.pos.z - this.pos.z);
      if (d < bestD && this.world.collision.lineOfSight(this.pos.x, this.pos.z, c.pos.x, c.pos.z)) {
        bestD = d; best = c;
      }
    }
    return best;
  }
}
