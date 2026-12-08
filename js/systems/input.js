/* Keyboard, mouse and pointer lock. Exposes a plain snapshot other systems read. */

export const Input = {
  keys: new Set(),
  pressed: new Set(),        // keys that went down since the last consume()
  mouse: { dx: 0, dy: 0, down: false, rightDown: false, clicked: false, rightClicked: false },
  locked: false,
  enabled: true,
  onLockChange: null,
  _el: null,

  attach(el) {
    this._el = el;
    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.down = false; this.mouse.rightDown = false; });
    el.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('mousemove', this._onMouseMove);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', this._onLockChange);
  },

  requestLock() {
    if (!this._el) return;
    const p = this._el.requestPointerLock?.({ unadjustedMovement: true });
    if (p && p.catch) p.catch(() => this._el.requestPointerLock?.());
  },

  releaseLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  },

  _onKeyDown: (e) => {
    if (e.repeat) { return; }
    const code = e.code;
    // never swallow browser reload
    if (code === 'F5' || (e.metaKey && code === 'KeyR')) return;
    Input.keys.add(code);
    Input.pressed.add(code);
    if (['Space', 'Tab', 'KeyE', 'KeyQ', 'KeyB', 'KeyG', 'KeyT', 'Escape'].includes(code)) e.preventDefault();
  },
  _onKeyUp: (e) => { Input.keys.delete(e.code); },

  _onMouseDown: (e) => {
    if (!Input.locked) { return; }
    if (e.button === 0) { Input.mouse.down = true; Input.mouse.clicked = true; }
    if (e.button === 2) { Input.mouse.rightDown = true; Input.mouse.rightClicked = true; }
  },
  _onMouseUp: (e) => {
    if (e.button === 0) Input.mouse.down = false;
    if (e.button === 2) Input.mouse.rightDown = false;
  },
  _onMouseMove: (e) => {
    if (!Input.locked) return;
    Input.mouse.dx += e.movementX || 0;
    Input.mouse.dy += e.movementY || 0;
  },
  _onLockChange: () => {
    Input.locked = document.pointerLockElement === Input._el;
    if (!Input.locked) { Input.keys.clear(); Input.mouse.down = false; Input.mouse.rightDown = false; }
    Input.onLockChange?.(Input.locked);
  },

  down(code) { return this.keys.has(code); },
  wasPressed(code) { return this.pressed.has(code); },

  /* Call once per frame, after everything has read the input. */
  endFrame() {
    this.pressed.clear();
    this.mouse.dx = 0; this.mouse.dy = 0;
    this.mouse.clicked = false; this.mouse.rightClicked = false;
  },
};
