// ============================================================
//  Vánoční vzhled: sám se zapne od 1. 12. do 6. 1.
//  Hráč ho může vypnout tlačítkem s vločkou (pamatuje si to do příštích Vánoc).
//  Ručně pro zkoušení: ?xmas=1 zapne, ?xmas=0 vypne (platí do zavření záložky).
//  Vzhled je v css/xmas.css pod třídou .xmas na <html>.
// ============================================================

import { reducedMotion } from './fx.js';
import { setFestive } from './sound.js';

const now = new Date();
const inSeason = now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 6);
// Vánoce 2026 = prosinec 2026 + začátek ledna 2027
const seasonId = String(now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear());

function ss(k, v) {
  try {
    if (v === undefined) return sessionStorage.getItem(k);
    sessionStorage.setItem(k, v);
  } catch {}
  return null;
}
function ls(k, v) {
  try {
    if (v === undefined) return localStorage.getItem(k);
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {}
  return null;
}

const param = new URLSearchParams(location.search).get('xmas');
if (param === '1' || param === '0') ss('ds_xmas', param);
const override = ss('ds_xmas');

let on = override ? override === '1' : inSeason && ls('ds_xmas_off') !== seasonId;

export const xmas = {
  // tlačítko s vločkou se ukazuje jen v sezóně (nebo při ručním zapnutí přes ?xmas=)
  available: inSeason || !!override,
  get on() {
    return on;
  },
  toggle() {
    on = !on;
    if (ss('ds_xmas')) ss('ds_xmas', on ? '1' : '0');
    ls('ds_xmas_off', on ? null : seasonId);
    apply();
    return on;
  },
  // barvy konfet při výhře
  get confetti() {
    return on ? ['#e53935', '#f7d36b', '#ffffff', '#2e9d4f', '#c62828', '#fff3c4', '#1b7a3a', '#ffffff'] : undefined;
  },
};

// Červená čepice na koni ve znaku (souřadnice znaku 120×120).
// Kreslí se vždy, ale bez třídy .xmas je skrytá – přepnutí tak nepotřebuje překreslení.
export const hatSvg = () =>
  `<g class="xhat" transform="rotate(-14 70 30)"><path d="M57 34C60 18 70 9 84 10c7 1 11 7 12 14l-6 3c-1-5-4-8-8-8-8 0-14 6-17 17z" fill="#d42a2a" stroke="#7a1010" stroke-width="1"/><path d="M57 34C60 18 70 9 84 10c-9 4-15 12-18 24z" fill="#a51c1c" opacity=".55"/><rect x="51" y="31" width="30" height="8" rx="4" fill="#fbfbf7" stroke="#c9cfd6" stroke-width=".8"/><circle cx="95" cy="28" r="5" fill="#fbfbf7" stroke="#c9cfd6" stroke-width=".8"/></g>`;

// ---------- padající sníh (za obsahem stránky) ----------
let snowStop = null;
function startSnow() {
  if (snowStop || reducedMotion()) return;
  const c = document.createElement('canvas');
  c.className = 'xsnow';
  c.setAttribute('aria-hidden', 'true');
  document.body.prepend(c);
  const g = c.getContext('2d');
  let W = 0,
    H = 0,
    dpr = 1,
    flakes = [],
    raf = 0;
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
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  snowStop = () => {
    cancelAnimationFrame(raf);
    removeEventListener('resize', resize);
    c.remove();
    snowStop = null;
  };
}

// ---------- sáně se soby přelétající noční oblohu (jen úvod a příprava hry) ----------
let sleighTimer = 0;
function scheduleSleigh(first) {
  clearTimeout(sleighTimer);
  if (!on || reducedMotion()) return;
  sleighTimer = setTimeout(flySleigh, first ? 3500 : 22000 + Math.random() * 16000);
}
function flySleigh() {
  if (!on) return;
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

let cssLoaded = false;
function apply() {
  document.documentElement.classList.toggle('xmas', on);
  setFestive(on);
  if (on) {
    if (!cssLoaded) {
      cssLoaded = true;
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = 'css/xmas.css';
      document.head.appendChild(css);
    }
    if (document.body) startSnow();
    else addEventListener('DOMContentLoaded', startSnow, { once: true });
    scheduleSleigh(true);
  } else {
    if (snowStop) snowStop();
    clearTimeout(sleighTimer);
    document.querySelectorAll('.xsleigh').forEach((e) => e.remove());
  }
}
if (on) apply();
