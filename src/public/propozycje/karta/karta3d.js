/* global document, window, performance, requestAnimationFrame */
// 3D preview of the student card. Drag to turn it, buttons to show a side,
// "Przyłóż do czytnika" plays the tap. No dependencies.

const scene = document.getElementById('scene');
const card = document.getElementById('card');
const shadow = document.getElementById('shadow');
const toast = document.getElementById('toast');
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let rx = -8; // tilt, degrees
let ry = -22; // turn, degrees
let z = 0; // lift toward the viewer, px
let vx = 0;
let vy = 0;
let target = null; // { rx, ry, z } when a button drives the card
let dragging = false;
let lastX = 0;
let lastY = 0;
let idleSince = performance.now();

const render = () => {
  card.style.transform = `translateZ(${z}px) rotateX(${rx}deg) rotateY(${ry}deg)`;
  // Glare follows the turn, so the plastic catches the light as it moves.
  const gx = 50 + Math.sin((ry * Math.PI) / 180) * 45;
  const gy = 40 - Math.sin((rx * Math.PI) / 180) * 45;
  card.style.setProperty('--gx', `${gx}%`);
  card.style.setProperty('--gy', `${gy}%`);
  shadow.style.setProperty('--sx', String(0.55 + 0.45 * Math.abs(Math.cos((ry * Math.PI) / 180))));
};

const nearestSide = (deg, side) => {
  // The rotation that shows `side` (0 front, 180 back) closest to `deg`.
  const turns = Math.round((deg - side) / 360);
  return side + turns * 360;
};

const tick = (now) => {
  if (!dragging) {
    if (target) {
      rx += (target.rx - rx) * 0.12;
      ry += (target.ry - ry) * 0.12;
      z += (target.z - z) * 0.12;
      if (Math.abs(target.rx - rx) < 0.05 && Math.abs(target.ry - ry) < 0.05 && Math.abs(target.z - z) < 0.05) {
        rx = target.rx;
        ry = target.ry;
        z = target.z;
        const done = target.done;
        target = null;
        idleSince = now;
        if (done) done();
      }
    } else {
      // Coast after a flick, then settle into a slow sway.
      ry += vy;
      rx += vx;
      vy *= 0.95;
      vx *= 0.92;
      rx += (-8 - rx) * 0.02;
      if (!reduced && now - idleSince > 1800 && Math.abs(vy) < 0.05) {
        ry += 0.18;
      }
    }
  }
  render();
  requestAnimationFrame(tick);
};

scene.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  dragging = true;
  target = null;
  vx = vy = 0;
  lastX = e.clientX;
  lastY = e.clientY;
  scene.classList.add('dragging');
  scene.setPointerCapture(e.pointerId);
});

scene.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  vy = dx * 0.45;
  vx = -dy * 0.3;
  ry += vy;
  rx = Math.max(-60, Math.min(60, rx + vx));
});

const endDrag = () => {
  if (!dragging) return;
  dragging = false;
  idleSince = performance.now();
  scene.classList.remove('dragging');
};
scene.addEventListener('pointerup', endDrag);
scene.addEventListener('pointercancel', endDrag);

const say = (text) => {
  toast.textContent = text;
  toast.classList.add('show');
  clearTimeout(say.timer);
  say.timer = setTimeout(() => toast.classList.remove('show'), 2200);
};

const actions = {
  front: () => {
    target = { rx: -6, ry: nearestSide(ry, 0), z: 0 };
  },
  back: () => {
    target = { rx: -6, ry: nearestSide(ry, 180), z: 0 };
  },
  spin: () => {
    target = { rx: -8, ry: ry + 360, z: 0 };
  },
  tap: () => {
    // Lean the card toward the reader, beep, then come back.
    target = {
      rx: 42,
      ry: nearestSide(ry, 0),
      z: 60,
      done: () => {
        scene.classList.remove('ping');
        void scene.offsetWidth;
        scene.classList.add('ping');
        say('Drzwi otwarte');
        setTimeout(() => {
          target = { rx: -8, ry, z: 0 };
        }, 650);
      },
    };
  },
};

document.querySelectorAll('[data-action]').forEach((button) => {
  button.addEventListener('click', () => actions[button.dataset.action]());
});

render();
requestAnimationFrame(tick);
