/* Damage resolution: melee arcs, projectiles, player hits, and the numbers
   that come out of them. Entities request; this decides. */

import * as THREE from 'three';
import { bus } from '../core/events.js';
import { CFG } from '../core/config.js';
import { State, damagePlayer, addHype } from '../state.js';
import { neonMaterial } from '../render/materials.js';

export class Combat {
  constructor({ scene, world, mobs, player }) {
    this.scene = scene;
    this.world = world;
    this.mobs = mobs;
    this.player = player;
    this.projectiles = [];
    this.timeScale = 1;

    bus.on('player:melee', (e) => this.resolveMelee(e));
    bus.on('player:cast', (e) => this.spawnProjectile({ ...e, hostile: false }));
    bus.on('mob:melee', (e) => this.resolveMobMelee(e));
    bus.on('mob:shoot', (e) => this.spawnProjectile({
      origin: new THREE.Vector3(e.mob.pos.x, e.mob.def.heavy ? 2.6 : 1.4, e.mob.pos.z),
      dir: e.target.clone().sub(new THREE.Vector3(e.mob.pos.x, 1.0, e.mob.pos.z)).normalize(),
      spell: { damage: e.mob.damage, speed: e.def.projectileSpeed || 16, cost: 0, name: e.mob.def.name, splash: e.def.splash, color: e.mob.def.cloth },
      hostile: true,
      mob: e.mob,
    }));
  }

  /* ---------------------------------------------------------- melee */

  resolveMelee({ origin, dir, range, arc, damage, weapon }) {
    const hits = [];
    const flatDir = new THREE.Vector3(dir.x, 0, dir.z).normalize();
    for (const mob of this.mobs.mobs) {
      if (mob.dead) continue;
      const dx = mob.pos.x - origin.x;
      const dz = mob.pos.z - origin.z;
      const dist = Math.hypot(dx, dz) - mob.radius;
      if (dist > range) continue;
      const toMob = new THREE.Vector3(dx, 0, dz).normalize();
      const dot = toMob.dot(flatDir);
      if (dot < Math.cos(arc)) continue;
      // vertical reach check, roughly
      const heightOk = Math.abs(mob.def.heavy ? 1.6 : 1.0) < 2.6;
      if (!heightOk) continue;
      hits.push({ mob, dist, dot });
    }
    if (!hits.length) {
      bus.emit('fx:swing', { origin, dir });
      bus.emit('sfx', { name: 'swing' });
      return;
    }
    hits.sort((a, b) => (b.dot - a.dot) || (a.dist - b.dist));
    const targets = hits.slice(0, weapon?.cleave ? 4 : 1);
    for (const { mob } of targets) {
      const crit = Math.random() < CFG.combat.critChance + (State.contract?.id === 'precision' ? 0.05 : 0);
      let dmg = damage * (crit ? CFG.combat.critMult : 1);
      if (State.donut.attitude >= 70 && State.donut.mode === 'guard') dmg *= 1 + CFG.donut.auraDmgBonus;
      if (State.contract?.id === 'precision') {
        // precision flooring: standing perfectly still hits harder
        dmg *= this.player.vel.lengthSq() < 0.4 ? 1.4 : 0.8;
      }
      mob.takeDamage(dmg, { crit, source: 'melee', dir: flatDir });
      bus.emit('fx:impact', { pos: mob.pos.clone().setY(mob.def.heavy ? 1.4 : 0.9), dir: flatDir, gore: mob.def.gore });
      if (weapon?.durability !== undefined && Number.isFinite(weapon.durability)) {
        weapon.durability -= 1;
        if (weapon.durability <= 0) bus.emit('weapon:broken', { weapon });
      }
    }
    bus.emit('sfx', { name: 'hit', heavy: !!targets[0]?.mob.def.heavy });
    bus.emit('ui:hitmarker', { crit: targets[0]?.mob ? true : false });
  }

  resolveMobMelee({ mob, damage }) {
    const p = this.player;
    if (p.invuln > 0) {
      bus.emit('combat:dodged', { mob, perfect: true });
      addHype(CFG.hype.killPerfectDodge, 'perfect dodge');
      State.run.perfectDodges += 1;
      return;
    }
    const dmg = damage * (State.flags.dmgTakenMult || 1);   // contracts and anomalies both land here
    damagePlayer(dmg, mob.def.name);
    p.addDamageKick(dmg, mob.pos);
    bus.emit('fx:playerhut', { from: mob.pos.clone() });
    bus.emit('sfx', { name: 'playerhurt' });
  }

  /* ---------------------------------------------------- projectiles */

  spawnProjectile({ origin, dir, spell, hostile, mob = null }) {
    if (!hostile && State.flags.spellDamageMult) {
      spell = { ...spell, damage: Math.round(spell.damage * State.flags.spellDamageMult) };
    }
    const radius = hostile ? 0.16 : 0.14;
    const color = spell.color ?? (hostile ? 0xff5040 : 0x8a5aff);
    const geo = new THREE.SphereGeometry(radius, 8, 6);
    const mat = neonMaterial(color, 2.4);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(origin);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(radius * 2.4, 8, 6),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false }));
    mesh.add(glow);
    const light = new THREE.PointLight(color, 3.5, 6, 2);
    mesh.add(light);
    this.scene.add(mesh);

    this.projectiles.push({
      mesh, geo, dir: dir.clone().normalize(), speed: spell.speed ?? 24,
      damage: spell.damage ?? 10, hostile, mob, life: 2.6,
      splash: !!spell.splash, spellName: spell.name, color,
    });
    bus.emit('sfx', { name: hostile ? 'enemyshoot' : 'shoot' });
  }

  /* Standing in the bad stuff. Hazards are cell rectangles from floorgen. */
  hazardDamage(dt) {
    const model = this.world?.model;
    if (!model?.hazards?.length) return;
    const p = this.player.pos;
    const tile = model.tile;
    const cx = Math.floor(p.x / tile);
    const cy = Math.floor(p.z / tile);
    for (const hz of model.hazards) {
      if (cx < hz.cx || cy < hz.cy || cx >= hz.cx + hz.w || cy >= hz.cy + hz.h) continue;
      this._hzT = (this._hzT || 0) + dt;
      if (this._hzT < 0.5) return;
      this._hzT = 0;
      const dmg = hz.kind === 'acid' ? 4 + State.floor : 6 + State.floor;
      damagePlayer(dmg, hz.kind === 'acid' ? 'acid' : 'a spike floor');
      bus.emit('fx:playerhut', { from: p.clone() });
      bus.emit('sfx', { name: 'playerhurt' });
      return;
    }
  }

  update(dt) {
    const world = this.world;
    this.hazardDamage(dt);
    const p = this.player;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      const step = pr.speed * dt;
      pr.mesh.position.addScaledVector(pr.dir, step);
      pr.mesh.rotation.y += dt * 6;

      let remove = pr.life <= 0;
      const pos = pr.mesh.position;

      if (!remove && world.collision.isBlocked(pos.x, pos.z)) {
        remove = true;
        bus.emit('fx:spark', { pos: pos.clone(), color: pr.color });
        bus.emit('sfx', { name: 'impact' });
        if (pr.splash) this.splash(pos, pr);
      }

      if (!remove && pr.hostile) {
        // hit the player?
        const d = Math.hypot(pos.x - p.pos.x, pos.z - p.pos.z);
        if (d < 0.55 && p.invuln <= 0) {
          const dmg = pr.damage * (State.flags.dmgTakenMult || 1);
          damagePlayer(dmg, pr.mob?.def.name || 'magic');
          p.addDamageKick(dmg, pos);
          bus.emit('fx:playerhut', { from: pos.clone() });
          bus.emit('sfx', { name: 'playerhurt' });
          remove = true;
        }
      } else if (!remove) {
        for (const mob of this.mobs.mobs) {
          if (mob.dead) continue;
          const d = Math.hypot(pos.x - mob.pos.x, pos.z - mob.pos.z);
          if (d < mob.radius + 0.35) {
            const crit = Math.random() < CFG.combat.critChance;
            mob.takeDamage(pr.damage * (crit ? CFG.combat.critMult : 1), {
              crit, source: 'spell', dir: pr.dir,
            });
            bus.emit('fx:impact', { pos: pos.clone(), dir: pr.dir, gore: mob.def.gore * 0.6, magic: true });
            if (pr.splash) this.splash(pos, pr);
            remove = true;
            break;
          }
        }
      }

      if (remove) {
        this.scene.remove(pr.mesh);
        pr.geo.dispose();
        this.projectiles.splice(i, 1);
      }
    }
  }

  splash(pos, pr) {
    bus.emit('fx:impact', { pos: pos.clone(), dir: new THREE.Vector3(0, 1, 0), gore: 0.4, magic: true });
    for (const mob of this.mobs.mobs) {
      if (mob.dead) continue;
      const d = Math.hypot(pos.x - mob.pos.x, pos.z - mob.pos.z);
      if (d < 2.6 && d > 0.01) mob.takeDamage(pr.damage * 0.5, { source: 'spell' });
    }
  }

  clearProjectiles() {
    for (const pr of this.projectiles) { this.scene.remove(pr.mesh); pr.geo.dispose(); }
    this.projectiles.length = 0;
  }
}
