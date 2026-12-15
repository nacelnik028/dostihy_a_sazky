// ============================================================
//  Vánoční vzhled: sám se zapne od 1. 12. do 6. 1.
//  Ručně pro zkoušení: ?xmas=1 zapne, ?xmas=0 vypne (platí do zavření záložky).
//  Vzhled je v css/xmas.css pod třídou .xmas na <html>.
// ============================================================

import { reducedMotion } from './fx.js';
import { setFestive } from './sound.js';

const now = new Date();
const inSeason = now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 6);

function override() {
  try {
    const p = new URLSearchParams(location.search).get('xmas');
    if (p === '1' || p === '0') sessionStorage.setItem('ds_xmas', p);
    return sessionStorage.getItem('ds_xmas');
  } catch {
    return null;
  }
}
const ov = override();
const on = ov ? ov === '1' : inSeason;

export const xmas = {
  get on() {
    return on;
  },
  // barvy konfet při výhře
  get confetti() {
    return on ? ['#e53935', '#f7d36b', '#ffffff', '#2e9d4f', '#c62828', '#fff3c4', '#1b7a3a', '#ffffff'] : undefined;
  },
};

// Červená čepice na koni ve znaku (souřadnice znaku 120×120).
// Kreslí se vždy, bez třídy .xmas ji ale skryje css/style.css.
export const hatSvg = () =>
  `<g class="xhat" transform="rotate(-14 70 30)"><path d="M57 34C60 18 70 9 84 10c7 1 11 7 12 14l-6 3c-1-5-4-8-8-8-8 0-14 6-17 17z" fill="#d42a2a" stroke="#7a1010" stroke-width="1"/><path d="M57 34C60 18 70 9 84 10c-9 4-15 12-18 24z" fill="#a51c1c" opacity=".55"/><rect x="51" y="31" width="30" height="8" rx="4" fill="#fbfbf7" stroke="#c9cfd6" stroke-width=".8"/><circle cx="95" cy="28" r="5" fill="#fbfbf7" stroke="#c9cfd6" stroke-width=".8"/></g>`;

// ---------- padající sníh (za obsahem stránky) ----------
function startSnow() {
  if (reducedMotion()) return;
  const c = document.createElement('canvas');
  c.className = 'xsnow';
  c.setAttribute('aria-hidden', 'true');
  document.body.prepend(c);
  const g = c.getContext('2d');
  let W = 0,
    H = 0,
    dpr = 1,
    flakes = [];
  const make = (top) => ({
    x: Math.random() * W,
    y: top ? -10 * dpr : Math.random() * H,
    r: (0.8 + Math.random() * 2.6) * dpr,
    vy: (0.35 + Math.random() * 0.9) * dpr,
    sway: Math.random() * 6.28,
    a: 0.45 + Math.random() * 0.5,
  });
  const resize = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = c.width = innerWidth * dpr;
    H = c.height = innerHeight * dpr;
    const n = Math.round(Math.min(160, (innerWidth * innerHeight) / 9000));
    flakes = Array.from({ length: n }, () => make(false));
  };
  resize();
  addEventListener('resize', resize);
  let last = performance.now();
  const frame = (t) => {
    const dt = Math.min(3, (t - last) / 16.7);
    last = t;
    if (!document.hidden) {
      g.clearRect(0, 0, W, H);
      g.fillStyle = '#fff';
      for (const f of flakes) {
        f.y += f.vy * dt;
        f.x += Math.sin(t / 1400 + f.sway) * 0.35 * dpr * dt;
        if (f.y > H + 10) Object.assign(f, make(true));
        g.globalAlpha = f.a;
        g.beginPath();
        g.arc(f.x, f.y, f.r, 0, 6.283);
        g.fill();
      }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// ---------- sáně se soby přelétající noční oblohu (jen úvod a příprava hry) ----------
function scheduleSleigh(first) {
  if (reducedMotion()) return;
  setTimeout(flySleigh, first ? 3500 : 22000 + Math.random() * 16000);
}
function flySleigh() {
  if (!document.hidden && document.querySelector('.home-screen, .lobby-screen') && !document.querySelector('.xsleigh')) {
    const el = document.createElement('div');
    el.className = 'xsleigh';
    el.setAttribute('aria-hidden', 'true');
    el.style.setProperty('--y', 4 + Math.random() * 14 + 'vh');
    el.innerHTML = '<i></i>';
    document.body.appendChild(el);
    el.addEventListener('animationend', (e) => e.target === el && el.remove());
  }
  scheduleSleigh(false);
}

if (on) {
  document.documentElement.classList.add('xmas');
  setFestive(true);
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'css/xmas.css';
  document.head.appendChild(css);
  if (document.body) startSnow();
  else addEventListener('DOMContentLoaded', startSnow, { once: true });
  scheduleSleigh(true);
}
