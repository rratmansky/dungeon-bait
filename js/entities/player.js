/* The crawler. First-person movement, camera, dodge, stamina, melee and cast
   requests. It never resolves damage itself — it emits intent on the bus and
   systems/combat.js decides what got hit. */

import * as THREE from 'three';
import { CFG } from '../core/config.js';
import { bus } from '../core/events.js';
import { State } from '../state.js';
import { Input } from '../systems/input.js';

const P = CFG.player;

export class Player {
  constructor({ camera, world }) {
    this.camera = camera;
    this.world = world;
    this.pos = new THREE.Vector3(0, 0, 0);
    this.vel = new THREE.Vector3(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.bobT = 0;
    this.bobY = 0;
    this.rollT = 0;
    this.rollDir = new THREE.Vector3();
    this.cooldown = 0;
    this.spellCd = 0;
    this.dodgeCd = 0;
    this.invuln = 0;
    this.sprintHeld = false;
    this.viewKick = 0;
    this.tilt = 0;
    this.dead = false;
    this._sens = 1;
  }

  spawn(pos, yaw = 0) {
    this.pos.set(pos.x, 0, pos.z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.dead = false;
    this.rollT = 0;
    this.invuln = 0;
    this.syncCamera();
  }

  setSensitivity(s) { this._sens = s; }

  get alive() { return !State.player.dead; }

  forward(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  lookDir(out = new THREE.Vector3()) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  collides(x, z) {
    if (!this.world) return false;
    return this.world.collision.circleHitsSolid(x, z, P.radius);
  }

  update(dt) {
    const st = State.player;
    if (Input.mouse.dx || Input.mouse.dy) {
      const sens = CFG.player.mouseSens * this._sens;
      this.yaw -= Input.mouse.dx * sens;
      this.pitch -= Input.mouse.dy * sens * (State._invertY ? -1 : 1);
      this.pitch = Math.max(-P.pitchLimit, Math.min(P.pitchLimit, this.pitch));
    }

    if (st.dead || State.phase !== 'playing' || !this.world) { this.syncCamera(); return; }

    this.cooldown = Math.max(0, this.cooldown - dt);
    this.spellCd = Math.max(0, this.spellCd - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.viewKick *= Math.pow(0.0015, dt);
    this.tilt *= Math.pow(0.002, dt);

    // ---- wish direction (camera relative) --------------------------
    let wx = 0, wz = 0;
    if (Input.down('KeyW') || Input.down('ArrowUp')) wz -= 1;
    if (Input.down('KeyS') || Input.down('ArrowDown')) wz += 1;
    if (Input.down('KeyA') || Input.down('ArrowLeft')) wx -= 1;
    if (Input.down('KeyD') || Input.down('ArrowRight')) wx += 1;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) { wx /= wl; wz /= wl; }

    // camera forward is (-sin, -cos), camera right is (cos, -sin): move = w*right + f*forward
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const dirX = wx * cos + wz * sin;
    const dirZ = -wx * sin + wz * cos;

    // ---- sprint / stamina -----------------------------------------
    const wantSprint = (Input.down('ShiftLeft') || Input.down('ShiftRight')) && wl > 0;
    this.sprintHeld = wantSprint && st.stamina > 1;
    if (this.sprintHeld) {
      st.stamina = Math.max(0, st.stamina - P.sprintCost * dt);
    } else {
      st.stamina = Math.min(st.maxStamina, st.stamina + P.stamRegen * dt);
    }

    let speed = this.sprintHeld ? P.sprint : P.walk;
    if (State.contract?.id === 'megaflab' && this.sprintHeld) speed *= 0.8;

    // ---- dodge roll ------------------------------------------------
    if (Input.wasPressed('Space') && this.dodgeCd <= 0 && st.stamina >= P.dodgeCost) {
      st.stamina -= P.dodgeCost;
      this.dodgeCd = P.dodgeCooldown;
      this.rollT = P.dodgeTime;
      this.invuln = Math.max(this.invuln, P.dodgeIFrames);
      const d = new THREE.Vector3(dirX, 0, dirZ);
      if (d.lengthSq() < 0.01) this.forward(d);
      this.rollDir.copy(d).normalize();
      bus.emit('player:dodge', { dir: this.rollDir.clone(), iframes: P.dodgeIFrames });
    }

    // ---- integrate -------------------------------------------------
    let vx, vz;
    if (this.rollT > 0) {
      this.rollT = Math.max(0, this.rollT - dt);
      const t = this.rollT / P.dodgeTime;
      const boost = P.dodgeSpeed * (0.4 + 0.6 * t);
      vx = this.rollDir.x * boost;
      vz = this.rollDir.z * boost;
    } else {
      const accel = P.accel * dt;
      this.vel.x += (dirX * speed - this.vel.x) * Math.min(1, accel / Math.max(0.001, speed));
      this.vel.z += (dirZ * speed - this.vel.z) * Math.min(1, accel / Math.max(0.001, speed));
      if (wl === 0) {
        const f = Math.max(0, 1 - P.friction * dt);
        this.vel.x *= f; this.vel.z *= f;
      }
      vx = this.vel.x; vz = this.vel.z;
    }

    const moved = this.world.collision.moveCircle(this.pos.x, this.pos.z, vx * dt, vz * dt, P.radius);
    this.pos.x = moved.x;
    this.pos.z = moved.z;
    if (moved.hitX) this.vel.x = 0;
    if (moved.hitZ) this.vel.z = 0;

    // ---- head bob ---------------------------------------------------
    const spd = Math.hypot(vx, vz);
    this.bobT += dt * (this.sprintHeld ? 13 : 9) * Math.min(1, spd / P.walk);
    const bobAmp = Math.min(0.055, spd * 0.008);
    this.bobY = Math.sin(this.bobT) * bobAmp;

    // ---- mana -------------------------------------------------------
    st.mana = Math.min(st.maxMana, st.mana + P.manaRegen * dt * (State.flags.manaRegenMult || 1));

    // ---- actions ----------------------------------------------------
    if (Input.mouse.clicked && this.cooldown <= 0) this.attack();
    if (Input.mouse.rightClicked && this.spellCd <= 0) this.cast();

    this.syncCamera();
  }

  syncCamera() {
    const target = new THREE.Vector3(this.pos.x, P.eyeHeight + this.bobY, this.pos.z);
    this.camera.position.copy(target);
    const roll = (this.rollT > 0 ? Math.sin((this.rollT / P.dodgeTime) * Math.PI) * 0.16 : 0);
    this.camera.rotation.set(this.pitch + this.viewKick, this.yaw, roll + this.tilt, 'YXZ');
  }

  attack() {
    const st = State.player;
    const w = st.weapon || { name: 'Fists', damage: 8, rate: 0.42, reach: 3.0 };
    this.cooldown = w.rate ?? CFG.combat.meleeRange;
    const origin = this.camera.position.clone();
    const dir = this.lookDir();
    this.viewKick = -0.045;
    this.tilt = (Math.random() - 0.5) * 0.03;
    bus.emit('player:melee', {
      origin, dir,
      range: w.reach ?? CFG.combat.meleeRange,
      arc: CFG.combat.meleeArc,
      damage: w.damage,
      weapon: w,
    });
  }

  cast() {
    const st = State.player;
    const sp = st.spell;
    if (!sp) return;
    if (st.mana < sp.cost) {
      bus.emit('player:nomana', { need: sp.cost });
      return;
    }
    st.mana -= sp.cost;
    this.spellCd = sp.cooldown;
    this.viewKick = -0.02;
    bus.emit('player:cast', {
      origin: this.camera.position.clone(),
      dir: this.lookDir(),
      spell: sp,
    });
  }

  addDamageKick(amount, fromPos) {
    this.viewKick = Math.min(0.12, this.viewKick + amount * 0.0015);
    if (fromPos) {
      const dx = fromPos.x - this.pos.x, dz = fromPos.z - this.pos.z;
      const a = Math.atan2(-dx, -dz) - this.yaw;
      this.tilt += Math.sign(Math.sin(a)) * 0.035;
    }
  }
}

export { P as PLAYER_CFG };
