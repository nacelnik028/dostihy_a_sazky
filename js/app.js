// ============================================================
//  Uživatelské rozhraní + napojení na síť a hostitelskou logiku.
// ============================================================
import { BOARD, STABLES, RULES, CARDS, DECKS, JOCKEY_COLOR, PLAYER_COLORS, GAME_NAME, SETTINGS_OPTIONS, ROLES, ROLE_ORDER } from './config.js';
import * as E from './engine.js';
import { makeBackend, DUP, ROOM_TTL, lastActivity, BEAT_EVERY, BEAT_STALE } from './net.js';
import { sound, unlock, play as sfx } from './sound.js';
import { floatAt, confetti, reducedMotion } from './fx.js';
import { xmas, hatSvg } from './xmas.js';
import { qrSvg } from './qr.js';

// ---------- pomocníci ----------
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
const params = new URLSearchParams(location.search);
const LOCAL = params.has('local');
const IS_TOUCH = window.matchMedia && matchMedia('(hover: none)').matches;
const JAIL = BOARD.findIndex((b) => b.type === 'jail');
// názvy polí do textů pravidel (mění se v config.js)
const SERVICE_NAMES = E.SERVICES.map((i) => BOARD[i].name).join(' a ');
const SKIP_NAME = (BOARD.find((b) => b.type === 'skip') || { name: 'Vynechání tahu' }).name;
const app = $('#app');
const lsGet = (k) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const lsSet = (k, v) => {
  try {
    localStorage.setItem(k, v);
  } catch {}
};
const plural = (n, one, few, many) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);
const horse = (cls = '') => `<svg class="hh ${cls}" aria-hidden="true"><use href="#i-horse"/></svg>`;
const icon = (id, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const KBD = IS_TOUCH ? '' : '<kbd>mezerník</kbd>';
const cssId = (id) => (window.CSS && CSS.escape ? CSS.escape(id) : id);
// zkratka typu pole pro malé štítky (žokej / služba)
const typeMark = (b) => ({ jockey: 'Ž', service: 'S' })[b.type] || '';

// ---------- týmová hra ----------
// V týmové hře hraje každý člověk za svůj tým: majetek, peníze i tah patří týmu.
// myPid() = za koho hraju (id týmu, nebo moje uid, když se hraje každý sám).
const TP = () => E.teamPlay(A.s);
const myPid = () => (A.s ? E.pidOf(A.s, A.me) : null);
const meP = () => {
  const id = myPid();
  return id ? E.getP(A.s, id) : null;
};
const meM = () => (A.s ? E.memberOf(A.s, A.me) : null);
const onlineSet = () => new Set(Object.keys(A.pres));
// smím teď jednat v dané roli? (roll = hráč u kostky; když se hraje každý sám, vždy ano)
const may = (role) => !!A.s && !E.roleError(A.s, A.me, role, onlineSet());
const roleErr = (role) => (A.s ? E.roleError(A.s, A.me, role, onlineSet()) : null);
// hraju teď já? (každý sám: jsem na tahu; týmy: jsem u kostky)
const myRoll = (s) => s.phase === 'playing' && (E.teamPlay(s) ? s.roller === A.me : E.curP(s).id === A.me);
// obrázek role (SVG ze sprite v index.html); hráč u kostky má obrázek kostky
const roleIc = (r) => icon(r === 'roll' ? 'dice' : 'role-' + r, 'ric');
const roleChip = (m, cls = '') => (m ? `<span class="role-chip r-${m.role} ${cls}" title="${esc(ROLES[m.role].desc)}">${roleIc(m.role)} ${ROLES[m.role].name}</span>` : '');
// jména lidí v roli v týmu (pro texty „rozhoduje pokladník Jana“)
const holders = (s, tid, role) =>
  E.teamMembers(s, tid)
    .filter((m) => m.role === role)
    .map((m) => `${esc(m.name)}${A.pres[m.id] ? '' : ' <small class="off">(offline)</small>'}`)
    .join(', ') || '<i>nikdo</i>';

// barvy žokejů a karetních polí se berou z config.js
document.documentElement.style.setProperty('--c-jockey', JOCKEY_COLOR);
for (const [k, d] of Object.entries(DECKS)) document.documentElement.style.setProperty(`--c-${k}`, d.color);

const emblem = (cls = '') =>
  `<svg class="emblem ${cls}" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="57" fill="url(#g-gold)"/><circle cx="60" cy="60" r="48" fill="url(#g-turf)" stroke="#7a560c" stroke-width="1.5"/><circle cx="60" cy="60" r="43" fill="none" stroke="#f7d36b" stroke-opacity=".45" stroke-dasharray="1.5 3.5"/><use href="#i-horse" x="22" y="18" width="76" height="76" fill="url(#g-gold)"/>${hatSvg()}</svg>`;

const sndBtn = () =>
  `<button class="icon-btn snd" data-a="sound" title="${sound.on ? 'Vypnout zvuk' : 'Zapnout zvuk'} (M)" aria-label="Zvuk" aria-pressed="${sound.on}">${icon(
    sound.on ? 'snd-on' : 'snd-off'
  )}</button>`;

// ---------- celá obrazovka ----------
const FS_OK = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
const fsOn = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
const fsBtn = () =>
  FS_OK
    ? `<button class="icon-btn fs-btn" data-a="fullscreen" title="${fsOn() ? 'Zrušit celou obrazovku' : 'Celá obrazovka'} (F)" aria-label="Celá obrazovka" aria-pressed="${fsOn()}">${icon(
        fsOn() ? 'fs-off' : 'fs'
      )}</button>`
    : '';
function toggleFullscreen() {
  if (!FS_OK) return;
  const d = document;
  if (fsOn()) return (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  const el = d.documentElement;
  const r = (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
  if (r && r.catch) r.catch(() => toast('Celou obrazovku se nepodařilo zapnout.', 'err'));
}
for (const ev of ['fullscreenchange', 'webkitfullscreenchange'])
  document.addEventListener(ev, () => document.querySelectorAll('.fs-btn').forEach((b) => (b.outerHTML = fsBtn())));

const mmss = (ms) => {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
const nowMs = () => (A.backend ? A.backend.now() : Date.now());

const A = {
  backend: null,
  backendErr: null,
  me: null,
  room: null,
  s: null,
  prev: null,
  meta: undefined,
  active: undefined, // čas poslední akce ve hře (undefined = ještě nenačteno)
  alive: false, // hra je načtená a nevypršela, smí se vykreslit
  raw: null, // poslední stav hry ze serveru (drží se, dokud není jasné, že hra nevypršela)
  pres: {},
  unwatch: null,
  seq: null,
  anim: false,
  disp: {},
  screen: null,
  busy: false,
  modal: null,
  autoShown: null,
  modalKey: null,
  hideTrade: 0,
  hideOver: false,
  joinColor: null,
  showCode: false, // kód hry je schovaný, dokud ho hráč neodkryje
  hostOff: null,
  queue: [],
  draining: false,
  hostGoneSince: null,
  claiming: false,
  cells: [],
  lbKey: null,
  logSeen: 0,
  offSince: {}, // {uid: od kdy je offline}
  beat: undefined, // poslední tep hostitele (čas serveru)
  custom: { limit: false, turn: false }, // hostitel zvolil „Vlastní…“ (pole zůstane, i když hodnota odpovídá nabídce)
};

// ---------- start aplikace ----------
boot();

async function boot() {
  for (const ev of ['pointerdown', 'keydown', 'touchend']) document.addEventListener(ev, unlock, { passive: true });
  app.innerHTML = screen('<div class="loader">' + emblem('spin') + '<p>Načítám…</p></div>');
  try {
    A.backend = await makeBackend({ local: LOCAL, config: LOCAL ? null : await loadFirebaseConfig() });
    A.me = A.backend.uid;
  } catch (e) {
    if (!(e && e.message === 'NOCONFIG')) console.error(e);
    A.backendErr = e && e.message === 'NOCONFIG' ? 'noconfig' : String((e && e.message) || e);
  }
  const code = cleanCode(params.get('room'));
  if (code && A.backend) enterRoom(code);
  else showHome(code);
  if (A.backend) {
    sweepRooms();
    if (A.backend.onConnection) A.backend.onConnection(connectionChanged);
  }
  setInterval(() => {
    if (!checkAlive()) return;
    hostBeat();
    checkTakeover();
  }, 3000);
  setInterval(tickClock, 1000);
}

// Výpadek internetu: bez upozornění to vypadá, že hra zamrzla. Krátká přerušení (přepnutí
// Wi-Fi a dat) se neukazují, spojení se obnoví samo.
let netTimer;
// prvek nemusí existovat: po nasazení se může nový skript potkat se starým index.html z mezipaměti
const connectionPill = (show) => $('#net')?.classList.toggle('show', show);
function connectionChanged(ok) {
  clearTimeout(netTimer);
  if (ok) return connectionPill(false);
  netTimer = setTimeout(() => A.room && connectionPill(true), 3000);
}

// Displej ve hře nezhasne. Uspaný mobil je pro ostatní offline, a když je to mobil hostitele,
// zastavila by se hra všem. Zámek drží jen viditelná stránka, po návratu se vyžádá znovu.
let wake = null;
async function keepAwake() {
  if (!navigator.wakeLock) return;
  const wanted = () => !!A.room && !!A.s && A.s.phase !== 'over' && !document.hidden;
  if (!wanted()) {
    if (wake && wake.release) wake.release().catch(() => {});
    return;
  }
  if (wake) return;
  wake = 'pending';
  try {
    const lock = await navigator.wakeLock.request('screen');
    wake = lock;
    lock.addEventListener('release', () => wake === lock && (wake = null));
    if (!wanted()) lock.release().catch(() => {});
  } catch {
    wake = null; // třeba úsporný režim baterie
  }
}

// js/firebase-config.js není v gitu: lokálně ho máš vytvořený ty, na GitHub Pages ho
// vygeneruje GitHub Actions z tajemství FIREBASE_CONFIG. Když chybí, hra nespadne,
// jen ukáže návod.
async function loadFirebaseConfig() {
  try {
    return (await import('./firebase-config.js')).firebaseConfig || null;
  } catch {
    return null;
  }
}

const cleanCode = (c) =>
  String(c || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 5);

function urlFor(code) {
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  if (LOCAL) u.searchParams.set('local', '1');
  if (code) u.searchParams.set('room', code);
  return u.toString();
}

function screen(inner, cls = '') {
  return `<div class="screen"><div class="card ${cls}">${inner}</div></div>`;
}

function roomCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => abc[b % 32]).join('');
}

// ---------- úvodní obrazovka ----------
function showHome(prefill = '', msg = '') {
  leaveRoom();
  A.screen = 'home';
  history.replaceState(null, '', urlFor(null));
  updateTitle();
  const name = lsGet('ds_name') || '';
  let body;
  if (A.backendErr === 'noconfig') {
    const u = new URL(location.href);
    u.search = '?local=1';
    body = `<div class="note warn"><b>Hra zatím není propojená s Firebase.</b><br>Zkopíruj <code>js/firebase-config.example.js</code> jako <code>js/firebase-config.js</code> a vyplň ho podle návodu v README.md.<br><br>Mezitím si můžeš hru vyzkoušet v <a href="${esc(
      u.toString()
    )}">lokálním testovacím režimu</a>.</div>`;
  } else if (A.backendErr) {
    body = `<div class="note warn"><b>Nepodařilo se připojit k serveru.</b><br>${esc(A.backendErr)}</div><button class="btn big" data-a="reload">Zkusit znovu</button>`;
  } else {
    body = `
      <label class="lbl" for="h-name">Tvoje jméno</label>
      <input id="h-name" maxlength="16" autocomplete="nickname" value="${esc(name)}" placeholder="např. Anna">
      <button class="btn big" data-a="create">Založit novou hru</button>
      <div class="or"><span>nebo se připoj kódem</span></div>
      <div class="row"><input id="h-code" class="code-in" maxlength="5" placeholder="KÓD" value="${esc(prefill)}" autocapitalize="characters" autocomplete="off" spellcheck="false"><button class="btn secondary" data-a="joinCode">Připojit se</button></div>`;
  }
  app.innerHTML = `<div class="screen home-screen">
      <div class="screen-tools">${fsBtn()}${sndBtn()}</div>
      <header class="hero">
        ${emblem('hero-emblem')}
        <div class="xgreet">Veselé Vánoce</div>
        <h1 class="title">${GAME_NAME}</h1>
        <p class="sub">Dostihová obchodní hra pro 2–6 hráčů nebo dva týmy až po 16 lidech. Kupuj koně, skládej stáje, pořádej Velké ceny.</p>
      </header>
      <div class="card home">
        ${LOCAL ? '<div class="note"><b>Lokální testovací režim</b> – hráči jsou jen záložky tohoto prohlížeče. Dalšího hráče přidáš otevřením odkazu hry v nové záložce.</div>' : ''}
        ${msg ? `<div class="note warn">${esc(msg)}</div>` : ''}
        ${body}
      </div>
      <ul class="features">
        <li><b>2–6</b><span>hráčů</span></li>
        <li><b>až 16</b><span>ve dvou týmech</span></li>
      </ul>
      <button class="btn ghost" data-a="rules">${icon('book')} Jak se hraje</button>
    </div>`;
}

async function createGame() {
  const name = ($('#h-name').value || '').trim();
  if (!name) {
    $('#h-name').focus();
    return toast('Zadej své jméno.', 'err');
  }
  lsSet('ds_name', name);
  if (A.busy) return;
  A.busy = true;
  try {
    for (let k = 0; k < 6; k++) {
      const code = roomCode();
      if (await A.backend.createRoom(code, E.newRoom(A.me, name, PLAYER_COLORS[0].hex))) {
        A.busy = false;
        return enterRoom(code);
      }
    }
    toast('Hru se nepodařilo založit, zkus to znovu.', 'err');
  } catch (e) {
    toast('Hru se nepodařilo založit: ' + e.message, 'err');
  }
  A.busy = false;
}

// ---------- vstup do hry ----------
function enterRoom(code) {
  leaveRoom();
  Object.assign(A, {
    room: code,
    s: null,
    prev: null,
    meta: undefined,
    active: undefined,
    alive: false,
    raw: null,
    pres: {},
    seq: null,
    screen: null,
    modal: null,
    hideOver: false,
    hideTrade: 0,
    hostGoneSince: null,
    lbKey: null,
    logSeen: 0,
    offSince: {},
    beat: undefined,
    custom: { limit: false, turn: false },
  });
  resetMoney();
  history.replaceState(null, '', urlFor(code));
  app.innerHTML = screen(`<div class="loader">${emblem('spin')}<p>Připojuji se ke hře…</p></div>`);
  A.unwatch = A.backend.watchRoom(code, {
    onState: (s) => {
      // stav zapisuje hostitel; podezřelý (upravený) stav se nevykreslí
      if (s && !E.validState(s)) {
        console.warn('Neplatný stav hry – ignoruji ho.');
        if (!A.badState) toast('Hostitel poslal poškozený stav hry – čekám na opravený.', 'err');
        A.badState = true;
        return;
      }
      A.badState = false;
      A.raw = s;
      if (A.alive) onState(s);
    },
    onMeta: (m) => {
      // meta zmizí jen tehdy, když hru někdo smazal jako vypršelou
      if (m === null) return showHome('', A.meta ? expiredMsg(code) : `Hra s kódem ${code} neexistuje.`);
      A.meta = m;
      if (!checkAlive()) return;
      updateHostRole();
      if (A.s && !A.anim) render();
    },
    onActive: (t) => {
      A.active = t;
      checkAlive();
    },
    onBeat: (t) => {
      A.beat = t;
    },
    onPresence: (p) => {
      A.pres = p || {};
      trackOffline();
      if (A.s && !A.anim) render();
    },
    onError: (e) => toast('Chyba spojení: ' + e.message, 'err'),
  });
}

function leaveRoom() {
  if (A.unwatch) A.unwatch();
  if (A.hostOff) A.hostOff();
  watchTeamChat(null);
  connectionPill(false);
  Object.assign(A, { unwatch: null, hostOff: null, queue: [], room: null, s: null, prev: null, meta: undefined, active: undefined, alive: false, raw: null });
  closeModal();
  keepAwake();
}

const expiredMsg = (code) => `Hra s kódem ${code} vypršela, protože se v ní ${ROOM_TTL / 3600000} hodin nehrálo. Založ novou.`;

// Hra vyprší po ROOM_TTL bez jediné akce: kdo ji pak otevře (nebo v ní má otevřenou záložku),
// ten ji smaže a tím uvolní její kód. Dokud nevíme, jestli hra žije, nic se nevykresluje
// ani nezpracovává. Vrací true, když je hra načtená a platná.
function checkAlive() {
  if (!A.room || !A.meta || A.active === undefined) return false;
  if (A.backend.now() - lastActivity(A.meta, A.active) > ROOM_TTL) {
    const code = A.room;
    A.backend.dropRoom(code);
    showHome('', expiredMsg(code));
    return false;
  }
  if (!A.alive) {
    A.alive = true;
    rememberRoom(A.room);
    updateHostRole();
    if (A.raw) onState(A.raw);
  }
  return true;
}

// Hry, ve kterých tento prohlížeč byl. Při každém spuštění hry z nich smaže vypršelé,
// takže se databáze neplní, i když starý odkaz už nikdo neotevře.
const ROOMS_KEY = LOCAL ? 'ds_rooms_local' : 'ds_rooms';
function knownRooms() {
  try {
    const v = JSON.parse(lsGet(ROOMS_KEY));
    return Array.isArray(v) ? v.filter((c) => typeof c === 'string') : [];
  } catch {
    return [];
  }
}
function rememberRoom(code) {
  lsSet(ROOMS_KEY, JSON.stringify([code, ...knownRooms().filter((c) => c !== code)].slice(0, 30)));
}
async function sweepRooms() {
  const codes = knownRooms().filter((c) => c !== A.room);
  if (!codes.length) return;
  const gone = new Set(await A.backend.sweep(codes));
  if (gone.size) lsSet(ROOMS_KEY, JSON.stringify(knownRooms().filter((c) => !gone.has(c))));
}

async function onState(s) {
  if (!s || !A.room) return;
  if (E.isBanned(s, A.me)) {
    sfx('error');
    return showHome('', 'Hostitel tě z této hry vyhodil.');
  }
  A.s = s;
  trackOffline();
  watchTeamChat(chatTeam(s));
  if (A.seq === null) {
    A.seq = s.evSeq;
    syncDisp();
  }
  checkTakeover();
  if (A.anim) return;
  A.anim = true;
  document.body.classList.add('animating');
  try {
    while (A.s && A.s.evSeq > A.seq) {
      const st = A.s;
      A.seq = st.evSeq;
      if (st.phase !== 'lobby') {
        if (A.screen !== 'game') renderGame();
        await playEvents(st);
      }
    }
  } catch (e) {
    console.error(e);
  }
  A.anim = false;
  document.body.classList.remove('animating');
  if (!A.s) return;
  syncDisp();
  const prev = A.prev;
  A.prev = A.s;
  render();
  reactTo(prev, A.s);
}

// Od kdy je který hráč offline (podle tohoto prohlížeče). Hostitel to předává enginu:
// offline hráče smí ostatní vyřadit až po RULES.kickGraceMs. Kdo byl offline už při načtení
// stránky, tomu se lhůta počítá od načtení (raději déle než kratší).
function trackOffline() {
  if (!A.s) return;
  const t = nowMs();
  for (const p of E.people(A.s)) {
    if (A.pres[p.id]) delete A.offSince[p.id];
    else if (!A.offSince[p.id]) A.offSince[p.id] = t;
  }
}
// kolik ms ještě zbývá, než půjde hráče vyřadit (0 = už teď)
const kickWait = (id) => E.offlineWait({ offSince: A.offSince, now: nowMs() }, id);

function syncDisp() {
  A.disp = {};
  for (const p of A.s.players) A.disp[p.id] = p.pos;
}

// ---------- hostitel: zpracování žádostí ostatních hráčů ----------
function updateHostRole() {
  const amHost = !!(A.room && A.meta && A.meta.hostUid === A.me);
  if (amHost && !A.hostOff) {
    A.queue = [];
    A.hostOff = A.backend.hostListen(A.room, (id, uid, a) => {
      A.queue.push({ id, uid, a });
      drainQueue();
    });
    hostBeat(true);
  } else if (!amHost && A.hostOff) {
    A.hostOff();
    A.hostOff = null;
    A.queue = [];
  }
}

async function drainQueue() {
  if (A.draining) return;
  A.draining = true;
  try {
    while (A.queue.length && A.hostOff) {
      const job = A.queue.shift();
      let a = null;
      try {
        a = JSON.parse(job.a);
      } catch {}
      const online = new Set(Object.keys(A.pres));
      await A.backend.hostProcess(A.room, job.id, job.uid, (s) => {
        if ((s.acts || []).includes(job.id)) return DUP;
        if (!a || typeof a !== 'object' || typeof a.t !== 'string') return 'Neplatná akce.';
        if (s.hostId !== A.me && E.person(s, A.me)) s.hostId = A.me;
        // výjimka v enginu nesmí zablokovat frontu – akce by zůstala viset a padala pořád znovu
        let err;
        try {
          err = E.applyAction(s, job.uid, a, { rng: rand, now: nowMs(), online, offSince: { ...A.offSince } });
        } catch (e) {
          console.error(e);
          return 'Akci se nepodařilo provést.';
        }
        if (err) return err;
        s.acts = [...(s.acts || []).slice(-30), job.id];
        return null;
      });
    }
  } catch (e) {
    console.error(e);
    toast('Chyba při zpracování tahu: ' + e.message, 'err');
  }
  A.draining = false;
  if (A.queue.length && A.hostOff) drainQueue();
}

// Tep hostitele: hostitel ho zapisuje, dokud stránka opravdu běží (viz BEAT_EVERY v net.js).
let lastBeat = 0;
function hostBeat(force = false) {
  if (!A.room || !A.meta || A.meta.hostUid !== A.me || !A.hostOff || !A.backend.beat) return;
  if (!force && Date.now() - lastBeat < BEAT_EVERY) return;
  lastBeat = Date.now();
  A.backend.beat(A.room);
}

// Hostitel je pryč: buď ho databáze nevidí online, nebo mu dlouho nepřišel tep
// (uspaný mobil drží spojení, ale stránka nic nezpracovává).
const beatStale = () => typeof A.beat === 'number' && A.backend && A.backend.now() - A.beat > BEAT_STALE;
const hostAway = () => !!A.meta && A.meta.hostUid !== A.me && (!A.pres[A.meta.hostUid] || beatStale());

// když je hostitel déle pryč, roli převezme první online hráč (kromě hostitele samotného)
function checkTakeover() {
  const s = A.s;
  const m = A.meta;
  if (!A.room || !s || !m || !A.backend) return;
  if (!hostAway()) {
    A.hostGoneSince = null;
    return;
  }
  if (!E.person(s, A.me) || E.isBanned(s, A.me)) return;
  if (!A.hostGoneSince) {
    A.hostGoneSince = Date.now();
    return;
  }
  if (Date.now() - A.hostGoneSince < 10000 || A.claiming) return;
  const first = E.people(s).find((p) => A.pres[p.id] && !E.isBanned(s, p.id) && p.id !== m.hostUid);
  if (!first || first.id !== A.me) return;
  A.claiming = true;
  A.backend.claimHost(A.room, m.created).then((ok) => {
    A.claiming = false;
    if (ok) {
      toast('Hostitel je offline – roli hostitele teď máš ty.');
      A.backend.send(A.room, { t: 'ping' });
    }
  });
}

async function act(a) {
  if (A.busy || !A.room) return 'busy';
  A.busy = true;
  document.body.classList.add('busy');
  let err;
  try {
    err = await A.backend.send(A.room, a);
  } catch (e) {
    err = e.message;
  }
  A.busy = false;
  document.body.classList.remove('busy');
  if (err) toast(err, 'err');
  return err;
}

// ---------- vykreslování ----------
function render() {
  if (!A.s || !A.room) return;
  if (A.s.phase === 'lobby') renderLobby();
  else renderGame();
  renderModal();
  updateTitle();
  keepAwake();
}

function nameHtml(p) {
  if (!p) return '?';
  return `<span class="pn"><i style="background:${p.color}"></i>${esc(p.name)}</span>`;
}

function logHtml(m) {
  return esc(m)
    .replace(/\{p:([A-Za-z0-9_-]+)\}/g, (_, id) => nameHtml(E.whoP(A.s, id)))
    .replace(/\{u:([A-Za-z0-9_-]+)\}/g, (_, id) => `<b class="pu">${esc((E.whoP(A.s, id) || { name: '?' }).name)}</b>`);
}

function sqColor(i) {
  const b = BOARD[i];
  if (b.type === 'horse') return STABLES[b.stable].color;
  if (b.type === 'jockey') return JOCKEY_COLOR;
  if (b.type === 'service') return '#5b6b7a';
  return '#7a6a4a';
}

function updateTitle() {
  const s = A.s;
  let t = GAME_NAME;
  const P = s && A.room ? myPid() : null;
  if (s && A.room && s.phase === 'playing' && P && E.getP(s, P)) {
    const team = E.teamPlay(s);
    if (s.trade && s.trade.to === P && may('trade')) t = 'Nabídka obchodu · ' + GAME_NAME;
    else if (team && s.approval && s.approval.team === P && s.approval.by !== A.me && may('cash')) t = 'Schval nákup · ' + GAME_NAME;
    else if (s.debts.some((d) => d.d === P) && may('cash')) t = (team ? 'Tým musí splatit dluh · ' : 'Musíš splatit dluh · ') + GAME_NAME;
    else if (myRoll(s)) t = (team ? 'Házíš ty! · ' : 'Jsi na tahu! · ') + GAME_NAME;
    else if (E.curP(s).id === P) t = 'Tvůj tým je na tahu · ' + GAME_NAME;
  } else if (s && A.room && s.phase === 'lobby') t = `Příprava hry · ${GAME_NAME}`;
  if (document.title !== t) document.title = t;
}

// ---------- peníze: plynulé přičítání a plovoucí částky ----------
const MONEY = {};
let moneyRaf = 0;

function resetMoney() {
  for (const k of Object.keys(MONEY)) delete MONEY[k];
}

function moneyText(p) {
  const m = MONEY[p.id];
  return E.fmt(m ? m.shown : p.money);
}

function syncMoney() {
  const s = A.s;
  if (!s) return;
  for (const p of s.players) {
    const m = MONEY[p.id];
    if (!m) {
      MONEY[p.id] = { shown: p.money, target: p.money, from: p.money, t0: 0 };
      continue;
    }
    if (m.target === p.money) continue;
    const delta = p.money - m.target;
    Object.assign(m, { from: m.shown, target: p.money, t0: performance.now() });
    const sel = `.money[data-pid="${cssId(p.id)}"]`;
    const txt = (delta > 0 ? '+' : '−') + E.fmtN(Math.abs(delta));
    document.querySelectorAll(sel).forEach((el) => {
      floatAt(el, txt, delta > 0 ? 'gain' : 'loss');
      el.classList.remove('up', 'down');
      void el.offsetWidth;
      el.classList.add(delta > 0 ? 'up' : 'down');
    });
  }
  if (!moneyRaf) moneyRaf = requestAnimationFrame(stepMoney);
}

function stepMoney(now) {
  moneyRaf = 0;
  let busy = false;
  for (const [pid, m] of Object.entries(MONEY)) {
    if (m.shown === m.target) continue;
    const k = reducedMotion() ? 1 : Math.min(1, (now - m.t0) / 750);
    const e = 1 - Math.pow(1 - k, 3);
    m.shown = k >= 1 ? m.target : Math.round(m.from + (m.target - m.from) * e);
    document.querySelectorAll(`.money[data-pid="${cssId(pid)}"]`).forEach((el) => (el.textContent = E.fmt(m.shown)));
    if (k < 1) busy = true;
  }
  if (busy) moneyRaf = requestAnimationFrame(stepMoney);
}

// ---------- reakce na změny stavu (zvuky, bannery, konfety) ----------
function reactTo(prev, s) {
  if (!prev || !s || prev === s) return;
  if (s.phase === 'lobby') {
    if (prev.phase === 'lobby') {
      if (s.players.length > prev.players.length) sfx('join');
      else if (s.players.length < prev.players.length) sfx('leave');
    }
    return;
  }
  if (prev.phase === 'lobby') {
    if (s.phase === 'playing') {
      sfx('gameStart');
      setTimeout(() => turnBanner(A.s), 700);
      if (myRoll(s)) buzz();
    }
    return;
  }
  if (s.phase === 'over') {
    if (prev.phase !== 'over') {
      const w = s.ranking && s.ranking[0];
      const iPlay = E.inGame(s, A.me);
      sfx(!iPlay || (w && w.id === myPid()) ? 'win' : 'lose');
      confetti(4200, xmas.confetti);
    }
    return;
  }
  if (s.phase !== 'playing' || prev.phase !== 'playing') return;
  const P0 = (id) => E.getP(prev, id) || {};
  let bought = false;
  let sold = false;
  let moved = false;
  let trained = 0;
  for (let i = 0; i < 40; i++) {
    const a = prev.owner[i];
    const b = s.owner[i];
    if (!a && b) bought = true;
    else if (a && !b) sold = true;
    else if (a && b && a !== b) moved = true;
    if (s.level[i] > prev.level[i]) trained = Math.max(trained, s.level[i]);
    else if (s.level[i] < prev.level[i] && a === b) sold = true;
  }
  const P = myPid();
  const meNow = P && E.getP(s, P);
  const myDelta = meNow ? meNow.money - (P0(P).money ?? meNow.money) : 0;
  const anyMoney = s.players.some((p) => p.money !== P0(p.id).money);
  if (s.players.some((p) => p.bankrupt && !P0(p.id).bankrupt)) sfx('bankrupt');
  else if (trained === 5) sfx('grandPrix');
  else if (trained) sfx('train');
  else if (bought) sfx('buy');
  else if (moved) sfx('deal');
  else if (sold) sfx('sell');
  else if (myDelta > 0) sfx('coinIn');
  else if (myDelta < 0) sfx('coinOut');
  else if (anyMoney) sfx('coin');
  if (s.players.some((p) => p.skip > 0 && !(P0(p.id).skip > 0))) sfx('limp', 150);
  if (s.players.some((p) => !p.jail && P0(p.id).jail && p.passes.length < (P0(p.id).passes || []).length)) sfx('pass');
  if (s.trade && s.trade.to === P && may('trade') && (!prev.trade || prev.trade.id !== s.trade.id)) {
    sfx('trade', 200);
    if (E.teamPlay(s)) buzz();
  }
  // týmová hra: pokladník dostane žádost o schválení, žadatel výsledek
  const ap = s.approval;
  const ap0 = prev.approval;
  if (ap && (!ap0 || ap0.at !== ap.at) && ap.team === P && ap.by !== A.me && may('cash')) {
    sfx('trade', 150);
    buzz();
  }
  if (ap0 && !ap && ap0.by === A.me) {
    if (s.denied === ap0.i) toast('Pokladník nákup zamítl.', 'err');
    else if (s.owner[ap0.i] === P) toast(`Nákup schválen – ${BOARD[ap0.i].name} je váš.`);
  }
  if (prev.trade && (!s.trade || s.trade.id !== prev.trade.id) && s.tradeLast && s.tradeLast.id === prev.trade.id) showTradeResult(s.tradeLast);
  if (s.endAt && s.endAt !== prev.endAt) {
    toast(`Hostitel ukončí hru za ${Math.round((s.endAt - nowMs()) / 60000)} min.`);
    sfx('alarm');
  } else if (!s.endAt && prev.endAt) toast('Plánovaný konec hry je zrušený.');
  if (s.debts.some((d) => d.d === P) && !prev.debts.some((d) => d.d === P)) sfx('alarm', 250);
  const c0 = E.curP(prev);
  const c1 = E.curP(s);
  if (!c0 || c0.id !== c1.id || prev.round !== s.round || (prev.turnNo || 0) !== (s.turnNo || 0) || prev.roller !== s.roller) {
    setTimeout(() => turnBanner(A.s), 300);
    if (myRoll(s)) {
      sfx('yourTurn', 300);
      buzz();
    } else sfx('turn', 300);
  }
  // políčko, na kterém hráč zastavil, krátce zabliká
  const mover = c0 && E.getP(s, c0.id);
  if (mover && P0(mover.id).pos !== mover.pos && A.cells[mover.pos]) pulseCell(mover.pos);
}

function buzz() {
  const active = !navigator.userActivation || navigator.userActivation.hasBeenActive;
  if (sound.on && navigator.vibrate && active) {
    try {
      navigator.vibrate([70, 50, 70]);
    } catch {}
  }
}

function pulseCell(i) {
  const el = A.cells[i];
  if (!el) return;
  el.classList.remove('land');
  void el.offsetWidth;
  el.classList.add('land');
  setTimeout(() => el.classList.remove('land'), 1300);
}

function turnBanner(s) {
  const board = $('#board');
  if (!board || !s || s.phase !== 'playing') return;
  const cp = E.curP(s);
  const mine = myRoll(s);
  const team = E.teamPlay(s);
  const roller = team ? E.memberOf(s, s.roller) : null;
  board.querySelectorAll('.banner').forEach((x) => x.remove());
  const b = document.createElement('div');
  b.className = 'banner' + (mine ? ' mine' : '');
  let small = mine ? `Kolo ${s.round}` : 'Na tahu';
  let big = mine ? 'Jsi na tahu!' : esc(cp.name);
  if (team) {
    small = mine ? `${esc(cp.name)} · kolo ${s.round}` : cp.id === myPid() ? 'Na tahu je váš tým' : 'Na tahu';
    big = mine ? 'Házíš ty!' : `${esc(cp.name)}${roller ? `<em>hází ${esc(roller.name)}</em>` : ''}`;
  }
  b.innerHTML = `<div class="banner-in" style="--pc:${cp.color}"><span class="tok xl" style="--pc:${cp.color}">${horse()}</span><div><small>${small}</small><b>${big}</b></div></div>`;
  board.appendChild(b);
  setTimeout(() => b.remove(), 1900);
}

// ---------- kód hry: normálně schovaný, kliknutím se zkopíruje ----------
// Vypadá jako překlápěcí cedulky na sázkové tabuli: schovaná strana ukazuje podkovu,
// při odkrytí horní půlka cedulky spadne dolů a pod ní je znak kódu.
// Každá cedulka má dvě pevné půlky (nahoře znak, dole podkova) a padací klapku,
// která má zepředu horní půlku podkovy a zezadu dolní půlku znaku.
const SHOE = '<svg class="shoe" aria-hidden="true"><use href="#i-shoe"/></svg>';
const flapHalf = (pos, html) => `<i class="h ${pos}"><s>${html}</s></i>`;
function codeTilesHtml(cls = '', title = 'Kopírovat kód hry') {
  return `<button class="code-tiles ${cls} ${A.showCode ? 'shown' : ''}" data-a="copyCode" title="${title}" aria-label="Kopírovat kód hry">${[
    ...A.room,
  ]
    .map((c) => {
      const ch = esc(c);
      return `<b aria-hidden="true">${flapHalf('t', ch)}${flapHalf('l', SHOE)}<i class="fl">${flapHalf('t', SHOE)}${flapHalf('l', ch)}</i></b>`;
    })
    .join('')}</button>`;
}

const eyeLabel = () => (A.showCode ? 'Schovat kód' : 'Ukázat kód');
const eyeBtn = (cls = '') =>
  `<button class="icon-btn eye-btn ${cls}" data-a="toggleCode" title="${eyeLabel()}" aria-label="${eyeLabel()}" aria-pressed="${A.showCode}">${icon(
    A.showCode ? 'eye-off' : 'eye'
  )}</button>`;

function refreshCode() {
  document.querySelectorAll('.code-tiles').forEach((el) => el.classList.toggle('shown', A.showCode));
  document.querySelectorAll('.eye-btn').forEach((b) => {
    b.title = eyeLabel();
    b.setAttribute('aria-label', eyeLabel());
    b.setAttribute('aria-pressed', String(A.showCode));
    b.innerHTML = icon(A.showCode ? 'eye-off' : 'eye');
  });
}

const inviteBtn = () => `<button class="icon-btn rc-qr" data-a="invite" title="Pozvat QR kódem" aria-label="Pozvat QR kódem">${icon('qr')}</button>`;

// hostitelem je ten, koho uvádí meta (stav hry se dorovná při jeho první akci)
const iAmHost = () => (A.meta ? A.meta.hostUid === A.me : !!(A.s && A.s.hostId === A.me));

// ---------- lobby ----------
function renderLobby() {
  const s = A.s;
  const me = E.getP(s, A.me);
  const host = s.hostId === A.me;
  const teams = E.isTeams(s);
  const pickRoles = teams && E.rolesPicked(s);
  const max = teams ? RULES.maxTeamPlayers : RULES.maxPlayers;
  if (A.screen !== 'lobby') {
    A.screen = 'lobby';
    A.lbKey = null;
    A.modal = null;
    resetMoney();
    app.innerHTML = `<div class="screen lobby-screen"><div class="card lobby">
      <div class="card-top">${emblem('sm')}<div class="ct-text"><div class="eyebrow">Příprava hry</div><h1 class="title small">${GAME_NAME}</h1></div>${fsBtn()}${sndBtn()}</div>
      <div class="lb-cols"><div class="lb-col" id="lb-left"><div id="lb-invite">
      <div class="room-code"><span>Kód hry</span><div class="code-box">${codeTilesHtml()}${eyeBtn('code-eye')}</div><small class="code-hint">${
        IS_TOUCH ? 'Klepnutím' : 'Kliknutím'
      } na kód ho zkopíruješ, i když je schovaný.</small></div>
      <div class="btn-row center share-row"><button class="btn" data-a="invite">${icon('qr')} QR kód</button><button class="btn secondary" data-a="copyLink">${icon('link')} Kopírovat odkaz</button>${
        navigator.share ? `<button class="btn secondary" data-a="shareLink">${icon('share')} Sdílet</button>` : ''
      }</div></div>
      <section id="lb-mode" class="lb-sec"></section>
      <section id="lb-me" class="lb-sec"></section></div>
      <div class="lb-col">
      <section class="lb-sec"><h3>Hráči <span class="count" id="lb-count"></span></h3><div id="lb-players" class="lb-players"></div><div id="lb-lock"></div></section>
      <section id="lb-settings" class="lb-sec"></section></div></div>
      <div id="lb-start"></div>
      <div class="card-foot"><button class="btn link" data-a="rules">${icon('book')} Pravidla</button><button class="btn link" data-a="leaveRoom">${icon(
        'exit'
      )} Opustit hru</button></div>
    </div></div>`;
  }

  // způsob hry: každý sám / dva týmy
  const modeBtn = (v, title, sub, dis) =>
    `<button class="mode-opt ${(v === 'teams') === teams ? 'sel' : ''}" ${host ? `data-a="mode" data-v="${v}"` : 'disabled'} ${dis ? `disabled title="${esc(dis)}"` : ''} aria-pressed="${
      (v === 'teams') === teams
    }"><b>${title}</b><small>${sub}</small></button>`;
  const soloDis = teams && s.players.length > RULES.maxPlayers ? `Každý sám může hrát nejvýš ${RULES.maxPlayers} hráčů.` : '';
  $('#lb-mode').innerHTML = `<h3>Způsob hry</h3><div class="mode-pick">${modeBtn('solo', 'Každý sám', `${RULES.minPlayers}–${RULES.maxPlayers} hráčů`, soloDis)}${modeBtn(
    'teams',
    'Dva týmy',
    `až ${RULES.maxTeamPlayers} hráčů`
  )}</div>${
    teams
      ? `<p class="muted small set-hint">Každý tým hraje jako jedna stáj – jedna figurka, jedna kasa. U kostky se členové týmu střídají a každý má svou roli: ${ROLE_ORDER
          .map((r, k) => `<span class="nobr"><span class="role-inl r-${r}">${roleIc(r)} ${ROLES[r].name.toLowerCase()}</span>${k < ROLE_ORDER.length - 1 ? ',' : '.'}</span>`)
          .join(' ')} ${pickRoles ? 'Role si hráči vyberou sami.' : 'Role rozdělí hra náhodně při spuštění.'}</p>`
      : ''
  }${!host ? '<p class="muted small set-hint">Způsob hry vybírá hostitel.</p>' : ''}`;

  const key = (me ? 'in' : 'out') + (teams ? ':t' : ':s') + (teams && pickRoles ? ':r' : '');
  if (A.lbKey !== key) {
    A.lbKey = key;
    // kdo přišel přes odkaz nebo QR kód a ještě není ve hře, má připojení hned nahoře
    const left = $('#lb-left');
    if (me) left.append($('#lb-invite'), $('#lb-mode'), $('#lb-me'));
    else left.append($('#lb-me'), $('#lb-invite'), $('#lb-mode'));
    const inviter = s.players.find((p) => p.id === s.hostId);
    const nm = me ? me.name : lsGet('ds_name') || '';
    const pick = teams
      ? `<div class="lbl">Tvůj tým</div><div id="lb-teampick" class="team-pick"></div>${pickRoles ? '<div class="lbl">Tvoje role</div><div id="lb-rolepick" class="role-pick"></div>' : ''}`
      : '<div class="lbl">Barva figurky</div><div id="lb-colors" class="swatches"></div>';
    $('#lb-me').innerHTML = me
      ? `<h3>Ty</h3><div class="row"><input id="lb-name" maxlength="16" value="${esc(nm)}" aria-label="Tvoje jméno"><button class="btn secondary" data-a="rename">Uložit</button></div>${pick}`
      : `<h3>Připoj se do hry</h3>${
          inviter ? `<p class="lb-hello"><span class="tok md" style="--pc:${inviter.color}">${horse()}</span><span><b>${esc(inviter.name)}</b> tě zve do hry. Napiš své jméno a můžeš hrát.</span></p>` : ''
        }<input id="lb-name" maxlength="16" placeholder="Tvoje jméno" value="${esc(nm)}" aria-label="Tvoje jméno">${pick}<button class="btn big" data-a="join">Připojit se</button>`;
  }
  if (teams) {
    if (!me && !s.teams.some((x) => x.id === A.joinTeam)) A.joinTeam = null;
    const sel = me ? me.team : A.joinTeam;
    $('#lb-teampick').innerHTML = s.teams
      .map((tm) => {
        const n = s.players.filter((p) => p.team === tm.id).length;
        return `<button class="tpick ${tm.id === sel ? 'sel' : ''}" style="--pc:${tm.color}" data-a="pickTeam" data-id="${tm.id}" aria-pressed="${tm.id === sel}"><span class="tok md" style="--pc:${
          tm.color
        }">${horse()}</span><span class="tp-txt"><b>${esc(tm.name)}</b><small>${n} ${plural(n, 'hráč', 'hráči', 'hráčů')}</small></span>${tm.id === sel ? '<span class="tp-ok">✓</span>' : ''}</button>`;
      })
      .join('');
    if (!me && !sel) $('#lb-teampick').insertAdjacentHTML('beforeend', '<small class="muted tp-hint">Nevybereš-li, dostaneš se do menšího týmu.</small>');
    if (pickRoles) {
      const tid = sel || null;
      $('#lb-rolepick').innerHTML = rolePickHtml(me ? me.role : A.joinRole, 'pickRole', (r) => (tid ? s.players.filter((p) => p.team === tid && p.role === r && p.id !== A.me).length : null));
    }
  } else {
    const used = new Map(s.players.map((p) => [p.color, p]));
    if (!me && (!A.joinColor || used.has(A.joinColor))) A.joinColor = (PLAYER_COLORS.find((c) => !used.has(c.hex)) || {}).hex;
    const selected = me ? me.color : A.joinColor;
    $('#lb-colors').innerHTML = PLAYER_COLORS.map((c) => {
      const owner = used.get(c.hex);
      const taken = owner && owner.id !== A.me;
      return `<button class="sw ${c.hex === selected ? 'sel' : ''}" style="--pc:${c.hex}" data-a="color" data-c="${c.hex}" ${taken ? 'disabled' : ''} title="${esc(c.name)}${
        taken ? ` – má ${esc(owner.name)}` : ''
      }" aria-label="${esc(c.name)}">${c.hex === selected ? horse() : ''}</button>`;
    }).join('');
  }
  const jb = $('[data-a="join"]');
  if (jb) {
    jb.disabled = s.players.length >= max || !!s.locked;
    jb.textContent = s.locked ? 'Hra je zamčená' : 'Připojit se';
  }
  $('#lb-lock').innerHTML = lockHtml(s, host, !!me);

  $('#lb-count').textContent = `${s.players.length}/${max}`;
  const free = max - s.players.length;
  const plRow = (p, extra = '') => {
    const on = !!A.pres[p.id];
    const color = teams ? (s.teams.find((x) => x.id === p.team) || p).color : p.color;
    return `<div class="lb-pl ${p.id === A.me ? 'me' : ''}"><span class="tok md" style="--pc:${color}">${horse()}<i class="online ${on ? 'on' : ''}" title="${
      on ? 'online' : 'offline'
    }"></i></span><span class="pname">${esc(p.name)}${p.id === A.me ? ' <small>(ty)</small>' : ''}</span>${p.id === s.hostId ? '<span class="tag gold">hostitel</span>' : ''}${extra}${
      host && p.id !== A.me
        ? `<button class="x-mini" data-a="kick" data-id="${p.id}" title="Vyhodit ze hry" aria-label="Vyhodit ze hry: ${esc(p.name)}">✕</button>`
        : ''
    }</div>`;
  };
  const listEl = $('#lb-players');
  // nepřepisovat název týmu, který hostitel právě píše
  if (!(listEl.contains(document.activeElement) && document.activeElement.tagName === 'INPUT')) {
    if (teams) {
      listEl.innerHTML =
        `<div class="lb-teams">${s.teams
          .map((tm, k) => {
            const list = s.players.filter((p) => p.team === tm.id);
            const chip = (p) =>
              !pickRoles
                ? ''
                : ROLES[p.role]
                ? `<span class="role-chip ic r-${p.role}" title="${esc(ROLES[p.role].name)}" aria-label="${esc(ROLES[p.role].name)}">${roleIc(p.role)}</span>`
                : '<span class="role-chip ic none" title="Zatím bez role – dostane ji při spuštění hry" aria-label="Bez role">?</span>';
            const missing = pickRoles && list.length ? ROLE_ORDER.filter((r) => !list.some((p) => p.role === r)) : [];
            const other = s.teams[1 - k];
            const move = (p) =>
              host
                ? `<button class="x-mini mv" data-a="moveTeam" data-id="${p.id}" data-team="${other.id}" title="Přesunout do týmu ${esc(other.name)}" aria-label="Přesunout ${esc(
                    p.name
                  )} do týmu ${esc(other.name)}">⇄</button>`
                : '';
            return `<div class="lb-team" style="--pc:${tm.color}"><div class="lbt-head"><span class="tok sm" style="--pc:${tm.color}">${horse()}</span>${
              host ? `<input class="tname" data-tname="${tm.id}" maxlength="16" value="${esc(tm.name)}" aria-label="Název týmu">` : `<b>${esc(tm.name)}</b>`
            }<span class="lbt-n">${list.length}</span></div>${list.map((p) => plRow(p, chip(p) + move(p))).join('') || '<div class="lb-pl empty"><span>Zatím nikdo</span></div>'}${
              missing.length ? `<div class="lbt-miss">Zatím nikdo: ${missing.map((r) => `<span class="role-inl r-${r}">${roleIc(r)} ${ROLES[r].name.toLowerCase()}</span>`).join(', ')}</div>` : ''
            }</div>`;
          })
          .join('')}</div>` +
        (host
          ? `<div class="btn-row center"><button class="btn secondary" data-a="shuffleTeams" ${s.players.length < 2 ? 'disabled' : ''}>${icon('dice')} Rozlosovat týmy</button></div>`
          : '') +
        (free > 0 && !s.locked ? `<button class="lb-pl empty add" data-a="invite">${icon('qr')}<span>Ještě ${free} ${plural(free, 'volné místo', 'volná místa', 'volných míst')} – pozvi další hráče</span></button>` : '');
    } else {
      listEl.innerHTML =
        s.players.map((p) => plRow(p)).join('') +
        (free > 0
          ? s.locked
            ? '<div class="lb-pl empty"><span class="tok md ghost"></span><span>Hra je zamčená – další hráči se nepřipojí</span></div>'
            : `<button class="lb-pl empty add" data-a="invite"><span class="tok md ghost">${icon('qr')}</span><span>${free} ${plural(free, 'volné místo', 'volná místa', 'volných míst')} – pozvi další hráče</span></button>`
          : '');
    }
  }

  const settingsEl = $('#lb-settings');
  // rozepsaný výběr nebo vlastní hodnotu nepřepisovat novým stavem ze serveru
  if (!(settingsEl.contains(document.activeElement) && ['SELECT', 'INPUT'].includes(document.activeElement.tagName))) {
    const st = s.settings;
    const limVal = st.limitType === 'none' ? 'none' : `${st.limitType}:${st.limitValue}`;
    const limLabel = limitLabel(st);
    const opts = (list, cur, lab = E.fmt) => list.map((v) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(lab(v))}</option>`).join('');
    const appr = st.approval || 0;
    const turn = st.turnTime || 0;
    // „Vlastní…“: hostitel ho zvolil, nebo hodnota ve stavu neodpovídá žádné nabídce
    const limCustom = A.custom.limit || (st.limitType === 'minutes' && !SETTINGS_OPTIONS.limits.some((l) => l.v === limVal));
    const turnCustom = A.custom.turn || !SETTINGS_OPTIONS.turnTime.includes(turn);
    const cm = SETTINGS_OPTIONS.customMinutes;
    const ct = SETTINGS_OPTIONS.customTurnTime;
    const customIn = (key, val, r, unit, label) =>
      `<span class="set-custom"><input type="number" data-set="${key}" inputmode="numeric" min="${r.min}" max="${r.max}" step="1" value="${val}" placeholder="${r.min}–${r.max}" aria-label="${label}" title="${label}: ${r.min}–${r.max} ${unit}"><span>${unit}</span></span>`;
    settingsEl.innerHTML =
      '<h3>Nastavení</h3>' +
      (host
        ? `<div class="setgrid">
            <label><span>Startovní kapitál</span><select data-set="startMoney">${opts(SETTINGS_OPTIONS.startMoney, st.startMoney)}</select></label>
            <label><span>Odměna za Start</span><select data-set="startBonus">${opts(SETTINGS_OPTIONS.startBonus, st.startBonus)}</select></label>
            <label class="wide"><span>Délka hry</span><span class="set-row"><select data-set="limit">${SETTINGS_OPTIONS.limits
              .map((l) => `<option value="${l.v}" ${!limCustom && l.v === limVal ? 'selected' : ''}>${esc(l.label)}</option>`)
              .join('')}<option value="custom" ${limCustom ? 'selected' : ''}>Vlastní počet minut…</option></select>${
              limCustom ? customIn('limitMin', st.limitType === 'minutes' ? st.limitValue : CUSTOM_DEFAULT.minutes, cm, 'min', 'Délka hry v minutách') : ''
            }</span></label>
            <label><span>Čas na tah</span><span class="set-row"><select data-set="turnTime">${opts(
              SETTINGS_OPTIONS.turnTime,
              turnCustom ? null : turn,
              turnTimeLabel
            )}<option value="custom" ${turnCustom ? 'selected' : ''}>Vlastní čas…</option></select>${
              turnCustom ? customIn('turnSec', turn || CUSTOM_DEFAULT.turnTime, ct, 's', 'Čas na tah v sekundách') : ''
            }</span></label>
            <label><span>Konec při jmění</span><select data-set="goal">${opts(SETTINGS_OPTIONS.goal, st.goal || 0, goalLabel)}</select></label>
            <label class="wide"><span>Nejvýš kol v distancu</span><select data-set="jailMax">${opts(SETTINGS_OPTIONS.jailMax, st.jailMax || 0, jailLabel)}</select></label>
            ${
              teams
                ? `<label class="wide"><span>Role v týmech</span><select data-set="roles">${SETTINGS_OPTIONS.roles
                    .map((o) => `<option value="${o.v}" ${o.v === (st.roles || 'random') ? 'selected' : ''}>${esc(o.label)}</option>`)
                    .join('')}</select></label>`
                : ''
            }
            ${teams ? `<label class="wide"><span>Pokladník schvaluje nákupy dražší než</span><select data-set="approval">${opts(SETTINGS_OPTIONS.approval, appr, approvalLabel)}</select></label>` : ''}
          </div>
          <p class="muted small set-hint">Když vyprší čas na tah, tah propadá. Jakmile ${teams ? 'tým' : 'někdo'} dosáhne zvoleného jmění, hra končí a vyhrává ${
            teams ? 'bohatší tým' : 'nejbohatší'
          }.${teams ? ` Když pokladník do ${RULES.approveMs / 1000} s neodpoví, nákup se schválí sám.` : ''}</p>`
        : `<div class="setstats"><div><span>Kapitál</span><b>${E.fmt(st.startMoney)}</b></div><div><span>Za Start</span><b>${E.fmt(
            st.startBonus
          )}</b></div><div><span>Délka</span><b>${esc(limLabel)}</b></div><div><span>Čas na tah</span><b>${esc(
            turnTimeLabel(st.turnTime || 0)
          )}</b></div><div><span>Konec při jmění</span><b>${esc(goalLabel(st.goal || 0))}</b></div><div><span>Distanc nejvýš</span><b>${esc(jailLabel(st.jailMax || 0))}</b></div>${
            teams ? `<div><span>Role</span><b>${esc(rolesLabel(st.roles))}</b></div><div><span>Schvalování nad</span><b>${esc(approvalLabel(appr))}</b></div>` : ''
          }</div>`);
  }
  const n = s.players.length;
  const emptyTeam = teams && s.teams.find((tm) => !s.players.some((p) => p.team === tm.id));
  const tooMany = !teams && n > RULES.maxPlayers;
  const blocked = n < RULES.minPlayers || emptyTeam || tooMany;
  $('#lb-start').innerHTML = host
    ? `<button class="btn big start-btn" data-a="start" ${blocked ? 'disabled' : ''}>Spustit hru <small>(${n} ${plural(n, 'hráč', 'hráči', 'hráčů')}${
        teams ? ' ve dvou týmech' : ''
      })</small></button>${
        n < RULES.minPlayers
          ? '<p class="waiting">Čeká se na další hráče<span class="dots"></span></p>'
          : emptyTeam
          ? `<p class="waiting">${esc(emptyTeam.name)} zatím nemá žádného hráče.</p>`
          : ''
      }`
    : me
    ? '<p class="waiting">Čeká se, až hostitel spustí hru<span class="dots"></span></p>'
    : '';
}

// Nástroje hostitele v hlavičce panelu hráčů / týmů během hry: zámek a ukončení hry.
// Zamčená hra nepustí nikoho nového – do týmové hry ani do odvety (ani vyhozeného pod jiným jménem).
// Ostatní vidí jen ikonu zámku.
function hostTools(s, amHost) {
  if (s.phase !== 'playing') return '';
  if (!amHost) return s.locked ? `<span class="lock-tag" title="Hostitel hru zamkl – nikdo nový se nepřipojí">${icon('lock')}</span>` : '';
  const tip = s.locked
    ? 'Hra je zamčená – nikdo nový se nepřipojí. Kliknutím odemkneš.'
    : E.teamPlay(s)
    ? 'Zamknout hru – nikdo nový se už nepřipojí (ani vyhozený hráč pod jiným jménem).'
    : 'Zamknout hru – nikdo nový se nepřipojí ani do odvety (ani vyhozený hráč pod jiným jménem).';
  return `<button class="btn link small host-lock ${s.locked ? 'on' : ''}" data-a="lock" data-v="${s.locked ? 0 : 1}" title="${tip}" aria-pressed="${!!s.locked}">${icon(
    s.locked ? 'lock' : 'unlock'
  )} ${s.locked ? 'Zamčeno' : 'Zamknout'}</button><button class="btn link small host-end" data-a="hostEndMenu">${icon('flag')} Ukončit hru</button>`;
}

// zámek hry v lobby: hostitel ho přepíná, ostatní vidí stav
function lockHtml(s, host, joined) {
  if (host)
    return `<div class="lock-row ${s.locked ? 'on' : ''}"><button class="btn secondary small" data-a="lock" data-v="${s.locked ? 0 : 1}" aria-pressed="${!!s.locked}">${icon(
      s.locked ? 'lock' : 'unlock'
    )} ${s.locked ? 'Odemknout hru' : 'Zamknout hru'}</button><small class="muted">${
      s.locked ? 'Hra je zamčená – nikdo nový se nepřipojí.' : 'Až budou všichni uvnitř, hru zamkni – nepřipojí se nikdo cizí ani vyhozený hráč.'
    }</small></div>`;
  if (!s.locked) return '';
  return `<div class="lock-row on">${icon('lock')}<small>${joined ? 'Hostitel hru zamkl – nikdo nový se nepřipojí.' : 'Hostitel hru zamkl – připojit se už nejde.'}</small></div>`;
}

const approvalLabel = (v) => (v ? E.fmt(v) : 'Bez schvalování');
const rolesLabel = (v) => (SETTINGS_OPTIONS.roles.find((o) => o.v === (v || 'random')) || SETTINGS_OPTIONS.roles[0]).label;

// výběr role (lobby i přidání do rozehrané hry); taken(r) = kolik lidí z týmu ji už má (null = neznámý tým)
function rolePickHtml(cur, action, taken) {
  return (
    ROLE_ORDER.map((r) => {
      const R = ROLES[r];
      const n = taken(r);
      const sub = n === null ? R.desc : n ? `${R.desc} V týmu už: ${n}.` : R.desc;
      return `<button class="rpick r-${r} ${r === cur ? 'sel' : ''}" data-a="${action}" data-id="${r}" aria-pressed="${r === cur}" title="${esc(sub)}"><span class="rp-ic">${roleIc(r)}</span><span class="rp-txt"><b>${R.name}</b><small>${r === cur ? (n ? `ty + ${n} další` : 'tvoje role') : n ? `${n} v týmu` : n === 0 ? 'volná' : '&nbsp;'}</small></span></button>`;
    }).join('') + `<small class="muted tp-hint">${cur ? 'Kliknutím na vybranou roli volbu zrušíš.' : 'Kdo si roli nevybere, dostane při spuštění tu, která v týmu chybí.'}</small>`
  );
}

function turnTimeLabel(v) {
  if (!v) return 'Bez limitu';
  if (v < 60) return `${v} s`;
  const m = Math.floor(v / 60);
  const sec = v % 60;
  if (!sec) return `${m} ${plural(m, 'minuta', 'minuty', 'minut')}`;
  return sec === 30 ? `${m},5 minuty` : `${m} min ${sec} s`;
}
// délka hry pro hráče, kteří nastavení jen vidí (i vlastní hodnota, která není v nabídce)
function limitLabel(st) {
  const v = st.limitType === 'none' ? 'none' : `${st.limitType}:${st.limitValue}`;
  const preset = SETTINGS_OPTIONS.limits.find((l) => l.v === v);
  if (preset) return preset.label;
  const n = st.limitValue;
  return st.limitType === 'minutes' ? `${n} ${plural(n, 'minuta', 'minuty', 'minut')}` : `${n} ${plural(n, 'kolo', 'kola', 'kol')}`;
}
// výchozí hodnota, když hostitel přepne na „Vlastní…“
const CUSTOM_DEFAULT = { minutes: 30, turnTime: 120 };
// přečte celé číslo z pole s vlastní hodnotou; null = neplatné nebo mimo rozsah
function readCustom(input, r) {
  const raw = String(input.value).trim();
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= r.min && n <= r.max ? n : null;
}
const goalLabel = (v) => (v ? E.fmt(v) : 'Bez cíle');
// nejvýš kol v distancu (0 = dokud nepadne šestka)
const jailLabel = (v) => (v ? `${v} ${plural(v, 'kolo', 'kola', 'kol')}` : 'Bez limitu (do šestky)');
// kolik kol v distancu ještě zbývá – text do panelu hráče
function jailLeftText(p) {
  const max = (A.s && A.s.settings.jailMax) || 0;
  if (!max) return '';
  const left = max - (p.jailTries || 0);
  return left <= 1 ? ' Když teď šestka nepadne, distanc skončí a příště házíš normálně.' : ` Nejvýš ještě ${left} ${plural(left, 'pokus', 'pokusy', 'pokusů')}, pak distanc skončí sám.`;
}

// ---------- herní plán ----------
function cellPos(i) {
  if (i <= 10) return [11, 11 - i];
  if (i <= 20) return [11 - (i - 10), 1];
  if (i <= 30) return [1, 1 + (i - 20)];
  return [1 + (i - 30), 11];
}

function sideOf(i) {
  if (i % 10 === 0) return 'corner';
  return ['side-b', 'side-l', 'side-t', 'side-r'][Math.floor(i / 10)];
}

function cellHtml(b, i) {
  const [r, c] = cellPos(i);
  let inner;
  let sc = '';
  if (b.type === 'horse') {
    const col = STABLES[b.stable].color;
    sc = `--sc:${col};`;
    inner = `<div class="band"><span class="lvl"></span></div>
      <div class="cbody"><span class="cart">${horse()}</span><div class="cname">${esc(b.name)}</div><div class="cprice">${E.fmtN(b.price)}</div></div>`;
  } else if (b.type === 'jockey' || b.type === 'service') {
    inner = `<div class="cbody"><div class="cname">${esc(b.name)}</div><div class="cprice">${E.fmtN(b.price)}</div></div>`;
  } else if (b.type === 'tax') {
    inner = `<div class="cbody"><div class="cname">${esc(b.name)}</div><div class="cprice minus">−${E.fmtN(b.amount)}</div></div>`;
  } else if (b.type === 'card') {
    inner = `<div class="cbody"><div class="minicard deck-${b.deck}"></div><div class="cname">${esc(b.name)}</div></div>`;
  } else {
    const sub = b.type === 'start' ? '<div class="csub" id="start-bonus"></div>' : b.type === 'jail' ? '<div class="csub">do šestky</div>' : '';
    inner = `<div class="cbody"><div class="cname">${esc(b.name)}</div>${sub}</div>`;
  }
  const badge = E.isOwnable(i) ? '<span class="obadge" aria-hidden="true"></span>' : '';
  return `<div class="cell ${sideOf(i)} t-${b.type}${b.type === 'card' ? ` deck-${b.deck}` : ''}" style="${sc}grid-row:${r};grid-column:${c}" data-a="sq" data-i="${i}" role="button" tabindex="0" aria-label="${esc(b.name)}">${inner}${badge}</div>`;
}

// místo pro figurky u pole i: leží nad plánem mimo políčko, aby figurky chodily po vnitřním okraji
function tokensHtml(i) {
  const [r, c] = cellPos(i);
  const at = i % 10 === 0 ? `corner c${i}` : 'bltr'[Math.floor(i / 10)] + (i % 10 === 1 ? ' first' : i % 10 === 9 ? ' last' : '');
  return `<div class="tokens at-${at}" style="grid-area:${r}/${c}/${r + 1}/${c + 1}"></div>`;
}

function buildGame() {
  A.screen = 'game';
  app.innerHTML = `
    <div class="game">
      <aside class="logcol"><section class="panel log-panel"><div class="ph"><h3>Průběh hry</h3><button class="btn link small ph-link" data-a="rules">${icon('book')} Pravidla</button></div><div id="log" class="log"></div></section>${chatPanelHtml()}</aside>
      <div class="board-wrap"><div class="board" id="board">${BOARD.map(cellHtml).join('')}<div class="bcenter" id="center"></div>${BOARD.map((_, i) => tokensHtml(i)).join('')}</div></div>
      <aside class="side">
        <div class="topbar" id="topbar"></div>
        <section class="panel me-panel" id="me"></section>
        <section class="panel players-panel" id="players"></section>
      </aside>
    </div>`;
  A.cells = [...document.querySelectorAll('#board .cell')];
  A.spots = [...document.querySelectorAll('#board .tokens')];
  A.logSeen = A.s ? A.s.logSeq : 0;
  A.chatHtml = null;
}

function renderGame() {
  if (A.screen !== 'game') buildGame();
  drawCells();
  drawTokens();
  drawCenter();
  drawTopbar();
  drawMe();
  drawPlayers();
  drawLog();
  drawChat();
  syncMoney();
}

function drawCells() {
  const s = A.s;
  const sb = $('#start-bonus');
  if (sb) sb.textContent = '+' + E.fmtN(s.settings.startBonus);
  A.cells.forEach((el, i) => {
    el.classList.toggle('hl', s.phase === 'playing' && s.stage === 'buy' && s.buySq === i);
    if (!E.isOwnable(i)) return;
    const op = s.owner[i] && E.getP(s, s.owner[i]);
    el.classList.toggle('owned', !!op);
    el.classList.toggle('mine', !!op && op.id === myPid());
    el.style.setProperty('--own', op ? op.color : 'transparent');
    el.dataset.owner = op ? op.id : '';
    el.title = op ? `${BOARD[i].name} – majitel: ${op.name}` : `${BOARD[i].name} – volné`;
    el.setAttribute('aria-label', el.title);
    const badge = el.querySelector('.obadge');
    if (badge) badge.textContent = op ? initial(op.name) : '';
    const lvl = el.querySelector('.lvl');
    if (lvl) {
      const lv = s.level[i];
      setHtml(lvl, lv === 5 ? '<span class="vc">★</span>' : '<i></i>'.repeat(lv));
    }
  });
}

const initial = (name) => (String(name || '?').trim()[0] || '?').toUpperCase();

// zvýraznění majetku jednoho hráče na plánu (najetí myší na hráče)
function focusOwner(pid) {
  const board = $('#board');
  if (!board) return;
  board.classList.toggle('focus-own', !!pid);
  A.cells.forEach((c) => c.classList.toggle('pf', !!pid && c.dataset.owner === pid));
}

function drawTokens() {
  const s = A.s;
  if (!s || !A.cells.length) return;
  const by = {};
  for (const p of s.players) {
    if (p.bankrupt) continue;
    const pos = A.disp[p.id] ?? p.pos;
    (by[pos] = by[pos] || []).push(p);
  }
  const cur = s.phase === 'playing' ? E.curP(s).id : null;
  A.cells.forEach((el, i) => {
    const list = by[i] || [];
    el.classList.toggle('here', !!cur && list.some((p) => p.id === cur));
    setHtml(
      A.spots[i],
      list
        .map(
          (p) =>
            `<span class="tok ${p.id === cur ? 'cur' : ''} ${p.id === A.gliding ? 'away' : ''} ${p.jail ? 'jailed' : ''}" data-pid="${p.id}" style="--pc:${p.color}" title="${esc(p.name)}">${horse()}</span>`
        )
        .join('')
    );
  });
}

// Plynulý pohyb figurky: po dobu cesty jede nad plánem její kopie a skutečná figurka
// je na svém místě neviditelná, takže kopie přesně ví, kam má dojet.
function startGlide(pid) {
  const board = $('#board');
  const spot = () => board.querySelector(`.tokens .tok[data-pid="${cssId(pid)}"]`);
  const src = board && !reducedMotion() && spot();
  if (!src || !src.animate) return null;
  const w = src.offsetWidth;
  const place = () => {
    let n = spot();
    if (!n) return null;
    let x = n.offsetWidth / 2 - w / 2;
    let y = n.offsetHeight / 2 - w / 2;
    for (; n && n !== board; n = n.offsetParent) {
      x += n.offsetLeft;
      y += n.offsetTop;
    }
    return { x, y };
  };
  let at = place();
  const el = src.cloneNode(true);
  el.className = 'tok glide';
  el.removeAttribute('data-pid');
  const css = (p, up = 0, scale = 1) => `translate(${p.x}px, ${p.y - up}px) scale(${scale})`;
  el.style.transform = css(at);
  board.appendChild(el);
  A.gliding = pid;
  drawTokens();
  return {
    // posune figurku tam, kde teď podle A.disp stojí; up = výška skoku (v násobku figurky)
    go(ms, up) {
      const to = place();
      if (!to) return;
      const mid = { x: (at.x + to.x) / 2, y: (at.y + to.y) / 2 };
      el.style.transform = css(to);
      el.animate(
        [
          { transform: css(at), easing: 'ease-out' },
          { transform: css(mid, w * up, 1 + up * 0.35), easing: 'ease-in' },
          { transform: css(to) },
        ],
        { duration: ms }
      );
      at = to;
    },
    end() {
      A.gliding = null;
      el.remove();
      drawTokens();
    },
  };
}

// ---------- kostky (3D) ----------
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const FACE_ROT = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
const pips = (v) => {
  const on = new Set(PIPS[v] || []);
  return Array.from({ length: 9 }, (_, k) => `<i class="${on.has(k) ? 'on' : ''}"></i>`).join('');
};
function dieHtml(v) {
  const [x, y] = FACE_ROT[v] || [-18, 25];
  return `<div class="die3d ${v ? '' : 'idle'}"><div class="cube" style="transform:rotateX(${x}deg) rotateY(${y}deg) rotateZ(0deg)">${[1, 2, 3, 4, 5, 6]
    .map((f) => `<div class="face f${f}">${pips(f)}</div>`)
    .join('')}</div></div>`;
}

function cardHtml(lc) {
  if (!lc) return '';
  const c = CARDS[lc.deck][lc.id];
  return `<div class="cardbox deck-${lc.deck}"><div class="ch">${DECKS[lc.deck].name}</div><div class="ct">${esc(
    E.cardText(c)
  )}</div><div class="cw">${nameHtml(E.getP(A.s, lc.pid))}</div></div>`;
}

function canRoll(s) {
  const P = myPid();
  const me = P && E.getP(s, P);
  return s.phase === 'playing' && me && !me.bankrupt && E.curP(s).id === P && s.stage === 'roll' && !s.debts.length && !s.trade && !s.approval && may('roll');
}

function drawCenter() {
  const s = A.s;
  const c = $('#center');
  let turn;
  if (s.phase === 'over') {
    const w = s.ranking && s.ranking[0] && E.getP(s, s.ranking[0].id);
    turn = `<div class="turnbar win">Vítěz: ${nameHtml(w)}</div>`;
  } else {
    const cp = E.curP(s);
    const mine = myRoll(s);
    const roller = E.teamPlay(s) ? E.memberOf(s, s.roller) : null;
    const label = E.teamPlay(s)
      ? mine
        ? `<b>Házíš ty</b> <span class="tb-team">za ${esc(cp.name)}</span>`
        : `<span>Na tahu: <b>${esc(cp.name)}</b>${roller ? ` · hází ${esc(roller.name)}` : ''}</span>`
      : mine
      ? '<b>Jsi na tahu</b>'
      : `<span>Na tahu: <b>${esc(cp.name)}</b></span>`;
    turn = `<div class="turnbar ${mine ? 'mine' : ''}"><span class="tok xs" style="--pc:${cp.color}">${horse()}</span>${label}${
      s.settings.turnTime ? `<span class="ttime" data-clock="turn" title="Zbývající čas na tah"></span>` : ''
    }</div>`;
  }
  const roll = canRoll(s);
  const dice = (s.dice && s.dice.length ? s.dice : [0]).map((v) => dieHtml(v)).join('');
  const deck = (d) => {
    const n = s.decks && s.decks[d] ? s.decks[d].length : CARDS[d].length;
    return `<div class="deck deck-${d}" title="Balíček ${DECKS[d].name} – ${n} ${plural(n, 'karta', 'karty', 'karet')}"><div class="deck-face"><b>${DECKS[d].name}</b></div><small>${n} ${plural(n, 'karta', 'karty', 'karet')}</small></div>`;
  };
  let notes = '';
  if (s.trade) notes += `<div class="cnote trade">Obchod: ${nameHtml(E.getP(s, s.trade.from))} → ${nameHtml(E.getP(s, s.trade.to))} <i>čeká na odpověď</i></div>`;
  if (s.endAt && s.phase === 'playing') notes += `<div class="cnote end">${icon('flag')} Hostitel ukončí hru za <b data-clock="end"></b></div>`;
  if (s.debts.length) notes += '<div class="cnote">Čeká se na splacení dluhu</div>';
  if (s.approval)
    notes += `<div class="cnote approve">${nameHtml(E.getP(s, s.approval.team))} čeká na pokladníka: ${esc(BOARD[s.approval.i].name)} <b data-clock="approve"></b></div>`;
  setHtml(c, `<div class="track"></div><div class="cc">
    <div class="logo">${GAME_NAME}</div>
    ${turn}
    <div class="table">${deck('tiket')}<div class="dice ${roll ? 'can-roll' : ''}" id="c-dice" ${
    roll ? 'data-a="roll" role="button" tabindex="0" title="Hodit kostkou" aria-label="Hodit kostkou"' : ''
  }>${dice}${roll ? '<span class="roll-hint">Hodit</span>' : ''}</div>${deck('stesti')}</div>
    <div id="c-card">${cardHtml(s.lastCard)}</div>
    ${notes}
    <div class="cmsg">${s.log
      .slice(-3)
      .reverse()
      .map((l) => `<div>${logHtml(l.m)}</div>`)
      .join('')}</div>
  </div>`);
}

// ---------- horní lišta a časomíry ----------
function clockText() {
  const s = A.s;
  if (!s || s.settings.limitType !== 'minutes' || !s.startedAt) return '';
  const left = s.phase === 'over' ? 0 : s.startedAt + s.settings.limitValue * 60000 - nowMs();
  return mmss(left);
}

function tickClock() {
  const s = A.s;
  if (!s || !A.room) return;
  const now = nowMs();
  const el = $('#tb-clock');
  if (el) {
    el.textContent = clockText();
    el.parentElement.classList.toggle('low', s.startedAt + s.settings.limitValue * 60000 - now < 5 * 60000);
  }
  const endLeft = s.endAt ? s.endAt - now : null;
  document.querySelectorAll('[data-clock="end"]').forEach((x) => {
    x.textContent = endLeft === null ? '' : mmss(endLeft);
    x.classList.toggle('low', endLeft !== null && endLeft < 60000);
  });
  const left = E.turnLeft(s, now);
  const paused = E.isPaused(s);
  document.querySelectorAll('[data-clock="turn"]').forEach((x) => {
    x.hidden = left === null;
    if (left === null) return;
    x.textContent = paused ? `${mmss(left)} ⏸` : mmss(left);
    x.title = paused ? 'Čas na tah stojí (obchod, dluh nebo schvalování)' : 'Zbývající čas na tah';
    x.classList.toggle('low', !paused && left < 15000);
  });
  const apLeft = s.approval ? s.approval.at + RULES.approveMs - now : null;
  document.querySelectorAll('[data-clock="approve"]').forEach((x) => {
    x.textContent = apLeft === null ? '' : mmss(apLeft);
  });
  let kickDone = false;
  document.querySelectorAll('[data-clock="kick"]').forEach((x) => {
    const w = kickWait(x.dataset.id);
    x.textContent = mmss(w);
    if (w <= 0) kickDone = true;
  });
  if (kickDone) renderModal(true);
  hostTick(now, left, paused);
}

// Hostitel hlídá čas: po vypršení času na tah nebo plánovaného konce pošle akci „tick“,
// engine pak čas ověří sám.
let lastTick = 0;
function hostTick(now, left, paused) {
  const s = A.s;
  if (!s || s.phase !== 'playing' || !A.hostOff || !A.meta || A.meta.hostUid !== A.me) return;
  const due =
    (s.endAt && now >= s.endAt) || (left !== null && left <= 0 && !paused) || (s.approval && now - s.approval.at >= RULES.approveMs);
  if (!due || Date.now() - lastTick < 3000) return;
  lastTick = Date.now();
  A.backend.send(A.room, { t: 'tick' }).catch(() => {});
}

function drawTopbar() {
  const s = A.s;
  const st = s.settings;
  const round =
    st.limitType === 'rounds'
      ? `<span class="tb-lbl">Kolo</span> <b>${Math.min(s.round, st.limitValue)}</b><small>/${st.limitValue}</small>`
      : `<span class="tb-lbl">Kolo</span> <b>${s.round}</b>`;
  const clock = st.limitType === 'minutes' ? `<span class="tb-item tb-time" title="Zbývající čas hry">${icon('clock')}<b id="tb-clock">${clockText()}</b></span>` : '';
  setHtml($('#topbar'), `
    <span class="room-chip">${codeTilesHtml('mini', `Kopírovat kód hry${LOCAL ? ' (lokální testovací režim)' : ''}`)}${eyeBtn('rc-eye')}${inviteBtn()}</span>
    <span class="tb-item tb-round" title="Kolo">${round}</span>${clock}
    <span class="tb-right">${fsBtn()}${sndBtn()}<button class="icon-btn leave-btn" data-a="leaveRoom" title="Odejít na úvod" aria-label="Odejít na úvod">${icon(
      'exit'
    )}</button></span>`);
  tickClock();
}

// ---------- animace ----------
async function playEvents(st) {
  if (document.hidden) return;
  for (const e of st.events || []) {
    if (e.k === 'dice') await animDice(e.v);
    else if (e.k === 'walk') await animWalk(e.pid, e.from, e.steps);
    else if (e.k === 'jump') {
      const glide = startGlide(e.pid);
      A.disp[e.pid] = e.to;
      drawTokens();
      if (glide) glide.go(600, 0.9);
      if (e.to === JAIL) {
        sfx('jail');
        pulseCell(JAIL);
      }
      await sleep(700);
      if (glide) glide.end();
    } else if (e.k === 'card') {
      sfx('card');
      await revealCard(e);
      const box = $('#c-card');
      if (box) $('#center')._html = null;
      if (box) box.innerHTML = cardHtml({ deck: e.deck, id: e.id, pid: e.pid });
    }
  }
}

async function animDice(vals) {
  const box = $('#c-dice');
  if (!box) return;
  $('#center')._html = null; // kostky a kartu teď mění animace, příští vykreslení je musí přepsat
  box.classList.remove('can-roll');
  box.removeAttribute('data-a');
  box.innerHTML = vals.map(() => dieHtml(1)).join('');
  const cubes = [...box.querySelectorAll('.cube')];
  sfx('roll', 0, 650);
  box.classList.add('throwing');
  const r = () => Math.round((Math.random() * 2 - 1) * 360);
  for (let k = 0; k < 6; k++) {
    cubes.forEach((c) => {
      c.style.transition = 'transform .11s linear';
      c.style.transform = `rotateX(${r()}deg) rotateY(${r()}deg) rotateZ(${r()}deg)`;
    });
    await sleep(110);
  }
  cubes.forEach((c, j) => {
    const [x, y] = FACE_ROT[vals[j]];
    c.style.transition = 'transform .5s cubic-bezier(.2,.9,.3,1.25)';
    c.style.transform = `rotateX(${x}deg) rotateY(${y}deg) rotateZ(0deg)`;
  });
  box.classList.remove('throwing');
  await sleep(260);
  sfx('land', 0, vals.length);
  if (vals.length === 2 && vals[0] === 6 && vals[1] === 6) box.classList.add('bad');
  else if (vals.includes(6)) box.classList.add('six');
  await sleep(380);
}

async function animWalk(pid, from, steps) {
  A.disp[pid] = from;
  const dir = Math.sign(steps);
  const n = Math.abs(steps);
  const dt = n > 20 ? 75 : n > 12 ? 110 : 170;
  drawTokens();
  const glide = startGlide(pid);
  for (let k = 1; k <= n; k++) {
    const pos = (from + dir * k + 40) % 40;
    A.disp[pid] = pos;
    drawTokens();
    if (glide) glide.go(dt, 0.4);
    sfx('step', 0, k);
    if (pos === 0 && dir > 0 && A.s) {
      sfx('startPass');
      floatAt(A.cells[0], '+' + E.fmtN(A.s.settings.startBonus), 'gain big');
    }
    await sleep(dt);
  }
  if (glide) glide.end();
  pulseCell(A.disp[pid]);
  await sleep(240);
}

async function revealCard(e) {
  const board = $('#board');
  if (!board) return;
  const c = CARDS[e.deck][e.id];
  const d = DECKS[e.deck];
  const el = document.createElement('div');
  el.className = 'reveal';
  el.innerHTML = `<div class="rcard deck-${e.deck}"><div class="rface rback"><b>${d.name}</b></div><div class="rface rfront"><div class="ch">${d.name}</div><div class="ct">${esc(E.cardText(c))}</div><div class="cw">${nameHtml(E.getP(A.s, e.pid))}</div></div></div>`;
  board.appendChild(el);
  await sleep(reducedMotion() ? 1400 : 2500);
  el.classList.add('out');
  await sleep(280);
  el.remove();
}

// ---------- panel hráče (akce) ----------
function drawMe() {
  const s = A.s;
  const el = $('#me');
  const me = E.getP(s, A.me);
  const hostOffline = hostAway() && s.phase === 'playing';
  const hostNote = hostOffline ? '<div class="note warn small">Hostitel je offline nebo neodpovídá – tahy se zpracují, až se vrátí, nebo roli za chvíli převezme jiný hráč.</div>' : '';
  if (E.teamPlay(s)) return drawMeTeam(el, hostNote);
  el.dataset.k = '';
  if (!me) {
    el.className = 'panel me-panel';
    setHtml(el, `<div class="ph"><h3>Sleduješ hru</h3></div><p class="muted">Do rozehrané hry se už nedá přidat.</p>${hostNote}`);
    return;
  }
  const cp = E.curP(s);
  const myTurn = s.phase === 'playing' && cp.id === A.me && !me.bankrupt;
  const timer = myTurn && s.settings.turnTime ? '<span class="me-timer" data-clock="turn"></span>' : '';
  const tags = [];
  if (me.jail && s.phase === 'playing') tags.push('<span class="tag red">Distanc</span>');
  if (me.skip > 0 && s.phase === 'playing') tags.push(`<span class="tag">${esc(SKIP_NAME)}</span>`);
  if (me.passes.length) tags.push(`<span class="tag gold">Propustka ×${me.passes.length}</span>`);
  const head = `<div class="me-head"><span class="tok xl" style="--pc:${me.color}">${horse()}</span><div class="me-info"><div class="me-name">${esc(me.name)}${
    myTurn ? `<span class="turn-pill">na tahu</span>${timer}` : ''
  }</div><div class="me-money money" data-pid="${me.id}">${moneyText(me)}</div><div class="me-worth">Celkové jmění ${E.fmt(E.netWorth(s, me.id))}</div></div></div>${
    tags.length ? `<div class="me-tags">${tags.join('')}</div>` : ''
  }`;
  let acts = '';
  let state = '';
  const tradeOk = !E.tradeError(s, A.me);
  const tools = (tradeOk) =>
    `<div class="btn-row tools"><button class="btn secondary" data-a="manage">Můj majetek</button>${
      tradeOk !== undefined ? `<button class="btn secondary" data-a="trade" ${tradeOk ? '' : 'disabled'}>Obchod</button>` : ''
    }</div>`;

  if (s.phase === 'over') {
    acts = '<button class="btn big" data-a="showOver">Výsledky</button>';
  } else if (me.bankrupt) {
    acts = '<p class="status">Jsi mimo hru (bankrot). Můžeš dál sledovat.</p>';
  } else if (s.debts.length) {
    const mine = s.debts.filter((d) => d.d === A.me);
    if (mine.length) {
      state = 'alert';
      const total = mine.reduce((x, d) => x + d.a, 0);
      const liq = E.liquidation(s, A.me);
      acts = `<div class="alert red">Dlužíš <b>${E.fmt(total)}</b> → ${mine
        .map((d) => (d.c ? nameHtml(E.getP(s, d.c)) : 'bance'))
        .join(', ')}<small>Sežeň peníze prodejem tréninků (za polovinu) nebo prodejem majetku bance (za plnou cenu) – dluh se zaplatí automaticky.</small></div>
        ${liq < total ? `<p class="warn-text">Ani prodejem všeho nezískáš dost (max. ${E.fmt(liq)}).</p>` : ''}
        <button class="btn big" data-a="manage">Sehnat peníze</button>
        ${
          s.trade && s.trade.from === A.me
            ? `<p class="status">Čekáš na odpověď na nabídku → ${nameHtml(E.getP(s, s.trade.to))}.</p><button class="btn secondary" data-a="cancelTrade">Zrušit nabídku</button>`
            : `<button class="btn secondary" data-a="trade" ${tradeOk ? '' : 'disabled'}>Nabídnout obchod</button>`
        }
        <button class="btn danger" data-a="bankrupt">Vyhlásit bankrot</button>`;
    } else {
      const who = [...new Set(s.debts.map((d) => d.d))].map((id) => nameHtml(E.getP(s, id))).join(', ');
      acts = `<p class="status">Čeká se, až ${who} sežene peníze na dluh…</p>`;
    }
  } else if (s.trade && s.trade.to === A.me) {
    state = 'alert';
    acts = `<div class="alert">${nameHtml(E.getP(s, s.trade.from))} ti nabízí obchod.</div><button class="btn big" data-a="showTrade">Zobrazit nabídku</button>`;
  } else if (s.trade && s.trade.from === A.me && !myTurn) {
    acts = `<div class="waiting-offer"><div class="wo-head"><span class="spinner" aria-hidden="true"></span><span>Čekáš, až ${nameHtml(
      E.getP(s, s.trade.to)
    )} odpoví na protinávrh</span></div>${offerMini(s.trade)}</div><button class="btn secondary" data-a="cancelTrade">Stáhnout protinávrh</button>`;
  } else if (myTurn) {
    state = 'turn';
    if (s.trade) {
      acts = `<div class="waiting-offer"><div class="wo-head"><span class="spinner" aria-hidden="true"></span><span>Čekáš, až ${nameHtml(
        E.getP(s, s.trade.to)
      )} odpoví na nabídku</span></div>${offerMini(s.trade)}</div><button class="btn secondary" data-a="cancelTrade">Zrušit nabídku</button>`;
    } else if (s.stage === 'roll' && me.jail) {
      acts = `<div class="alert">Máš distanc. Zruší ho <b>šestka</b> nebo propustka. Po šestce házíš znovu.${jailLeftText(me)}</div>
        <button class="btn big" data-a="roll" data-primary>Zkusit hodit šestku ${KBD}</button>
        ${me.passes.length ? '<div class="btn-row"><button class="btn secondary" data-a="jailPass">Použít propustku</button></div>' : ''}${tools(true)}`;
    } else if (s.stage === 'roll') {
      acts = `<button class="btn big pulse" data-a="roll" data-primary>Hodit kostkou ${KBD}</button>${tools(true)}`;
    } else if (s.stage === 'buy') {
      const b = BOARD[s.buySq];
      const lack = me.money < b.price;
      acts = `<div class="ask">Koupíš?</div>${deedMini(s, s.buySq)}
        <div class="btn-row"><button class="btn buy" data-a="buy" ${lack ? 'disabled' : ''}>Koupit za ${E.fmt(b.price)}</button><button class="btn secondary" data-a="skip">Nekupovat</button></div>
        ${
          lack
            ? `<p class="hint warn-text">Chybí ti ${E.fmt(b.price - me.money)}. Sežeň je obchodem s ostatními nebo prodejem bance v „Můj majetek“.</p>`
            : `<p class="hint">Po koupi ti zůstane <b>${E.fmt(me.money - b.price)}</b>. Před koupí můžeš i obchodovat.</p>`
        }${tools(tradeOk)}`;
    } else {
      acts = `${trainingOffer(s)}<button class="btn big" data-a="endTurn" data-primary>Ukončit tah → ${KBD}</button>${tools(true)}`;
    }
  } else {
    acts = `<p class="status"><span class="tok xs" style="--pc:${cp.color}">${horse()}</span><span>Na tahu je ${nameHtml(cp)}.</span></p>${tools()}`;
  }
  const skipNote =
    me.skip > 0 && s.phase === 'playing' ? `<div class="note small">${esc(SKIP_NAME)} – příští tah vynecháš. Do té doby dostáváš za koně jen základní poplatek.</div>` : '';
  el.className = `panel me-panel ${state}`;
  el.style.setProperty('--pc', me.color);
  setHtml(el, head + hostNote + skipNote + tradeResultLine(s) + `<div class="actions">${acts}</div>`);
}

// přepsat obsah jen při změně – jinak by se restartovaly animace a ztrácel fokus
function setHtml(el, html) {
  if (el._html === html && el.innerHTML) return;
  el._html = html;
  el.innerHTML = html;
}

// ---------- panel hráče v týmové hře ----------
// Majetek a peníze patří týmu. Co kdo smí, určuje jeho role (viz E.roleError):
// hráč u kostky hází a kupuje, pokladník schvaluje a shání peníze, trenér trénuje,
// vyjednavač obchoduje. Ostatní radí palcem nahoru / dolů.
function drawMeTeam(el, hostNote) {
  const s = A.s;
  const m = meM();
  if (!m || E.isBanned(s, A.me)) return drawJoinTeam(el, hostNote);
  el.dataset.k = '';
  const team = E.getP(s, m.team);
  const P = team.id;
  const cp = E.curP(s);
  const playing = s.phase === 'playing';
  const onTurn = playing && cp.id === P && !team.bankrupt;
  const roller = E.memberOf(s, s.roller);
  const amRoller = onTurn && s.roller === A.me;
  const mayRoll = onTurn && may('roll');
  const mayTrade = may('trade');
  const tradeOk = mayTrade && !E.tradeError(s, P);
  const timer = onTurn && s.settings.turnTime ? '<span class="me-timer" data-clock="turn"></span>' : '';
  const tags = [];
  if (team.jail && playing) tags.push('<span class="tag red">Distanc</span>');
  if (team.skip > 0 && playing) tags.push(`<span class="tag">${esc(SKIP_NAME)}</span>`);
  if (team.passes.length) tags.push(`<span class="tag gold">Propustka ×${team.passes.length}</span>`);
  // kdy přijdu ke kostce
  let dice = '';
  if (amRoller) dice = `<span class="tag gold">${roleIc('roll')} házíš ty</span>`;
  else if (playing && !team.bankrupt) {
    const q = E.rollQueue(s, P);
    const k = q.findIndex((x) => x.id === A.me);
    if (k === 0) dice = `<span class="tag">${roleIc('roll')} ${onTurn ? 'házíš příště' : 'házíš v příštím tahu týmu'}</span>`;
    else if (k > 0) dice = `<span class="tag">${roleIc('roll')} ke kostce za ${k + 1} ${plural(k + 1, 'tah', 'tahy', 'tahů')} týmu</span>`;
  }
  const head = `<div class="me-head"><span class="tok xl" style="--pc:${team.color}">${horse()}</span><div class="me-info"><div class="me-name">${esc(team.name)}${
    onTurn ? `<span class="turn-pill">na tahu</span>${timer}` : ''
  }</div><div class="me-money money" data-pid="${P}">${moneyText(team)}</div><div class="me-worth">Jmění týmu ${E.fmt(E.netWorth(s, P))}</div></div></div>
    <div class="me-role">${roleChip(m)}<span class="me-who">${esc(m.name)}</span>${dice}</div>${tags.length ? `<div class="me-tags">${tags.join('')}</div>` : ''}`;
  const tools = (trade = true) =>
    `<div class="btn-row tools"><button class="btn secondary" data-a="manage">Majetek týmu</button>${
      trade && mayTrade ? `<button class="btn secondary" data-a="trade" ${tradeOk ? '' : 'disabled'}>Obchod</button>` : ''
    }</div>`;
  const rollerTxt = roller ? nameHtml(roller) : '<i>nikdo</i>';
  let acts = '';
  let state = '';

  if (s.phase === 'over') {
    acts = '<button class="btn big" data-a="showOver">Výsledky</button>';
  } else if (team.bankrupt) {
    acts = '<p class="status">Váš tým je mimo hru (bankrot). Můžete dál sledovat.</p>';
  } else if (s.debts.length) {
    const mine = s.debts.filter((d) => d.d === P);
    if (mine.length) {
      state = 'alert';
      const total = mine.reduce((x, d) => x + d.a, 0);
      const liq = E.liquidation(s, P);
      const to = mine.map((d) => (d.c ? nameHtml(E.getP(s, d.c)) : 'bance')).join(', ');
      const trade =
        s.trade && s.trade.from === P
          ? `<p class="status">Čeká se na odpověď na nabídku → ${nameHtml(E.getP(s, s.trade.to))}.</p>${mayTrade ? '<button class="btn secondary" data-a="cancelTrade">Zrušit nabídku</button>' : ''}`
          : mayTrade
          ? `<button class="btn secondary" data-a="trade" ${tradeOk ? '' : 'disabled'}>Nabídnout obchod</button>`
          : '';
      if (may('cash'))
        acts = `<div class="alert red">Tým dluží <b>${E.fmt(total)}</b> → ${to}<small>Sežeň peníze prodejem tréninků (za polovinu) nebo prodejem majetku bance (za plnou cenu) – dluh se zaplatí automaticky.</small></div>
          ${liq < total ? `<p class="warn-text">Ani prodejem všeho tým nezíská dost (max. ${E.fmt(liq)}).</p>` : ''}
          <button class="btn big" data-a="manage">Sehnat peníze</button>${trade}
          <button class="btn danger" data-a="bankrupt">Vyhlásit bankrot týmu</button>`;
      else
        acts = `<div class="alert red">Tým dluží <b>${E.fmt(total)}</b> → ${to}<small>Peníze shání pokladník: ${holders(s, P, 'cash')}.</small></div>${trade}`;
    } else {
      const who = [...new Set(s.debts.map((d) => d.d))].map((id) => nameHtml(E.getP(s, id))).join(', ');
      acts = `<p class="status">Čeká se, až ${who} sežene peníze na dluh…</p>${tools(false)}`;
    }
  } else if (s.approval && s.approval.team === P) {
    const ap = s.approval;
    if (ap.by === A.me) {
      acts = `<div class="waiting-offer"><div class="wo-head"><span class="spinner" aria-hidden="true"></span><span>Čekáš, až pokladník schválí nákup – sám se schválí za <b data-clock="approve"></b></span></div></div>${deedMini(
        s,
        ap.i
      )}<button class="btn secondary" data-a="cancelApprove">Stáhnout žádost</button>${votePanel(true)}`;
    } else if (may('cash')) {
      state = 'alert';
      acts = approvalBox(s);
    } else {
      acts = `<p class="status">${nameHtml(E.whoP(s, ap.by))} chce koupit ${esc(BOARD[ap.i].name)} – čeká se na pokladníka (${holders(s, P, 'cash')}).</p>${votePanel()}`;
    }
  } else if (s.trade && s.trade.to === P) {
    const from = E.getP(s, s.trade.from);
    if (mayTrade) {
      state = 'alert';
      acts = `<div class="alert">${nameHtml(from)} nabízí vašemu týmu obchod.</div><button class="btn big" data-a="showTrade">Zobrazit nabídku</button>${votePanel(true)}`;
    } else {
      acts = `<p class="status">${nameHtml(from)} nabízí obchod – rozhoduje vyjednavač (${holders(s, P, 'trade')}).</p>${offerMini(
        s.trade,
        'Dostanete',
        'Dáte'
      )}${votePanel()}`;
    }
  } else if (s.trade && s.trade.from === P) {
    const to = E.getP(s, s.trade.to);
    acts = `<div class="waiting-offer"><div class="wo-head"><span class="spinner" aria-hidden="true"></span><span>Čeká se, až ${nameHtml(to)} odpoví na ${
      s.trade.counter ? 'protinávrh' : 'nabídku'
    }</span></div>${offerMini(s.trade, 'Dáváte', 'Chcete')}</div>${mayTrade ? `<button class="btn secondary" data-a="cancelTrade">${s.trade.counter ? 'Stáhnout protinávrh' : 'Zrušit nabídku'}</button>` : ''}`;
  } else if (onTurn && mayRoll) {
    state = 'turn';
    const fill = amRoller ? '' : `<div class="note small">${roller ? `${esc(roller.name)} je offline – ` : ''}hodit může kdokoli z týmu.</div>`;
    if (s.stage === 'roll' && team.jail) {
      acts = `${fill}<div class="alert">Tým má distanc. Zruší ho <b>šestka</b> nebo propustka. Po šestce házíš znovu.${jailLeftText(team)}</div>
        <button class="btn big" data-a="roll" data-primary>Zkusit hodit šestku ${KBD}</button>
        ${team.passes.length ? '<div class="btn-row"><button class="btn secondary" data-a="jailPass">Použít propustku</button></div>' : ''}${tools()}`;
    } else if (s.stage === 'roll') {
      acts = `${fill}<button class="btn big pulse" data-a="roll" data-primary>Hodit kostkou ${KBD}</button>${tools()}`;
    } else if (s.stage === 'buy') {
      const b = BOARD[s.buySq];
      const lack = team.money < b.price;
      const denied = s.denied === s.buySq;
      const needs = E.needsApproval(s, A.me, b.price, onlineSet());
      acts = `${fill}<div class="ask">Koupí tým?</div>${deedMini(s, s.buySq)}${votePanel(true)}
        <div class="btn-row"><button class="btn buy" data-a="buy" ${lack || denied ? 'disabled' : ''}>${needs ? 'Požádat o koupi' : 'Koupit'} za ${E.fmt(
        b.price
      )}</button><button class="btn secondary" data-a="skip" ${denied ? 'data-primary' : ''}>Nekupovat</button></div>
        ${
          denied
            ? '<p class="hint warn-text">Pokladník tento nákup zamítl.</p>'
            : lack
            ? `<p class="hint warn-text">Týmu chybí ${E.fmt(b.price - team.money)}.</p>`
            : needs
            ? `<p class="hint">Nákup nad ${E.fmt(s.settings.approval)} musí schválit pokladník (${holders(s, P, 'cash')}).</p>`
            : `<p class="hint">Po koupi týmu zůstane <b>${E.fmt(team.money - b.price)}</b>.</p>`
        }${tools()}`;
    } else {
      acts = `${fill}${trainingOffer(s)}<button class="btn big" data-a="endTurn" data-primary>Ukončit tah → ${KBD}</button>${tools()}`;
    }
  } else if (onTurn) {
    const stageTxt = s.stage === 'roll' ? 'hází' : s.stage === 'buy' ? `rozhoduje o koupi: ${esc(BOARD[s.buySq].name)}` : 'dokončuje tah';
    // trenér rozhoduje o tréninku sám, ostatní mu radí
    const train = s.stage === 'done' ? trainingOffer(s, true) : '';
    if (train) state = 'turn';
    acts = `<p class="status"><span class="tok xs" style="--pc:${team.color}">${horse()}</span><span>Váš tým je na tahu – ${rollerTxt} ${stageTxt}.</span></p>${
      s.stage === 'buy' ? deedMini(s, s.buySq) : ''
    }${train || votePanel()}${tools()}`;
  } else {
    acts = `<p class="status"><span class="tok xs" style="--pc:${cp.color}">${horse()}</span><span>Na tahu je ${nameHtml(cp)}${
      roller ? ` – u kostky ${esc(roller.name)}` : ''
    }.</span></p>${tools(false)}`;
  }
  const skipNote =
    team.skip > 0 && playing ? `<div class="note small">${esc(SKIP_NAME)} – tým příští tah vynechá. Do té doby bere za koně jen základní poplatek.</div>` : '';
  el.className = `panel me-panel ${state}`;
  el.style.setProperty('--pc', team.color);
  setHtml(el, head + hostNote + skipNote + tradeResultLine(s) + `<div class="actions">${acts}</div>`);
}

// palec nahoru / dolů k aktuálnímu rozhodnutí týmu; readOnly = jen přehled pro toho, kdo rozhoduje
function votePanel(readOnly = false) {
  const s = A.s;
  const P = myPid();
  const topic = P && E.voteTopic(s, P);
  if (!topic) return '';
  const t = E.voteTally(s, P);
  const names = (ids) => ids.map((id) => (E.whoP(s, id) || { name: '?' }).name).join(', ');
  if (readOnly) {
    if (!t.up.length && !t.down.length) return '<div class="vote ro"><span class="vote-q">Tým zatím neradí</span></div>';
    return `<div class="vote ro"><span class="vote-q">Tým radí</span><span class="vote-n up">👍 <b>${t.up.length}</b><small>${esc(
      names(t.up)
    )}</small></span><span class="vote-n down">👎 <b>${t.down.length}</b><small>${esc(names(t.down))}</small></span></div>`;
  }
  const q = topic.kind === 'trade' ? 'Přijmout nabídku?' : topic.kind === 'buy' ? `Koupit ${BOARD[topic.i].name}?` : `Trénovat ${BOARD[topic.i].name}?`;
  const mine = t.up.includes(A.me) ? 1 : t.down.includes(A.me) ? -1 : 0;
  return `<div class="vote"><span class="vote-q">${esc(q)} <small>poraď</small></span><button class="vbtn up ${mine === 1 ? 'on' : ''}" data-a="vote" data-v="${
    mine === 1 ? 0 : 1
  }" title="${esc(names(t.up) || 'Zatím nikdo')}" aria-pressed="${mine === 1}">👍 <b>${t.up.length}</b></button><button class="vbtn down ${mine === -1 ? 'on' : ''}" data-a="vote" data-v="${
    mine === -1 ? 0 : -1
  }" title="${esc(names(t.down) || 'Zatím nikdo')}" aria-pressed="${mine === -1}">👎 <b>${t.down.length}</b></button></div>`;
}

// žádost o schválení nákupu (pro pokladníka – v panelu i ve vyskakovacím okně)
function approvalBox(s) {
  const ap = s.approval;
  if (!ap) return '';
  const team = E.getP(s, ap.team);
  return `<div class="alert approve"><b>${nameHtml(E.whoP(s, ap.by))}</b> chce koupit <b>${esc(BOARD[ap.i].name)}</b> za <b>${E.fmt(ap.price)}</b>.<small>V kase je ${E.fmt(
    team.money
  )}, po koupi zbude ${E.fmt(team.money - ap.price)}. Bez odpovědi se nákup za <b data-clock="approve"></b> schválí sám.</small></div>${deedMini(s, ap.i)}${votePanel(
    true
  )}<div class="btn-row decide"><button class="btn ok big" data-a="approve" data-v="1">✔ Schválit</button><button class="btn danger big" data-a="approve" data-v="0">✖ Zamítnout</button></div>`;
}

// kdo není v týmu, může se do rozehrané týmové hry přidat
function drawJoinTeam(el, hostNote) {
  const s = A.s;
  el.className = 'panel me-panel';
  const banned = E.isBanned(s, A.me);
  if (banned || s.phase !== 'playing') {
    el.dataset.k = '';
    setHtml(el, `<div class="ph"><h3>Sleduješ hru</h3></div><p class="muted">${banned ? 'Hostitel tě z této hry vyhodil.' : 'Hra skončila.'}</p>${hostNote}`);
    return;
  }
  const input = $('#jn-name');
  if (el.dataset.k === 'join' && input && el.contains(document.activeElement) && document.activeElement === input) return; // nepřepisovat psaní
  const name = input ? input.value : lsGet('ds_name') || '';
  const alive = s.players.filter((t) => !t.bankrupt);
  if (!alive.some((t) => t.id === A.joinTeam)) A.joinTeam = null;
  if (s.locked) {
    el.dataset.k = '';
    setHtml(el, `<div class="ph"><h3>Sleduješ hru</h3></div><p class="muted">${icon('lock')} Hostitel hru zamkl – noví hráči se už připojit nemůžou.</p>${hostNote}`);
    return;
  }
  const full = E.people(s).filter((m) => !E.isBanned(s, m.id)).length >= RULES.maxTeamPlayers;
  el.dataset.k = 'join';
  el._html = null;
  const pickRoles = E.rolesPicked(s);
  const jt = A.joinTeam;
  el.innerHTML = `<div class="ph"><h3>Přidej se do hry</h3></div><p class="muted small">Hraje se ve dvou týmech. ${
    pickRoles ? 'Vyber si tým a roli.' : 'Vyber si tým – role ti hra přidělí sama.'
  }</p>
    <input id="jn-name" maxlength="16" placeholder="Tvoje jméno" value="${esc(name)}" aria-label="Tvoje jméno">
    <div class="team-pick">${alive
      .map((tm) => {
        const n = E.teamMembers(s, tm.id).length;
        return `<button class="tpick ${tm.id === A.joinTeam ? 'sel' : ''}" style="--pc:${tm.color}" data-a="jnTeam" data-id="${tm.id}"><span class="tok md" style="--pc:${
          tm.color
        }">${horse()}</span><span class="tp-txt"><b>${esc(tm.name)}</b><small>${n} ${plural(n, 'hráč', 'hráči', 'hráčů')}</small></span>${tm.id === A.joinTeam ? '<span class="tp-ok">✓</span>' : ''}</button>`;
      })
      .join('')}</div>${
    pickRoles
      ? `<div class="lbl">Tvoje role</div><div class="role-pick">${rolePickHtml(A.joinRole, 'jnRole', (r) => (jt ? E.teamMembers(s, jt).filter((m) => m.role === r).length : null))}</div>`
      : ''
  }
    <button class="btn big" data-a="joinGame" ${full ? 'disabled' : ''}>${full ? 'Hra je plná' : 'Přidat se'}</button>${hostNote}`;
}

// malá „karta koně“ – nabídka koupě, tréninky
const DEED_SEEN = new Set();
function deedMini(s, i, extra = '') {
  const b = BOARD[i];
  // karta „vyskočí“ jen poprvé, při dalším překreslení (hlas, presence) už ne
  const dk = `${A.room}:${s.turnNo || s.round}:${i}`;
  const still = DEED_SEEN.has(dk) ? ' still' : '';
  if (DEED_SEEN.size > 200) DEED_SEEN.clear();
  DEED_SEEN.add(dk);
  let sub;
  let facts;
  if (b.type === 'horse') {
    sub = STABLES[b.stable].name;
    const others = E.STABLE_SQ[b.stable]
      .filter((j) => j !== i)
      .map((j) => {
        const o = s.owner[j] && E.getP(s, s.owner[j]);
        return `<span>${esc(BOARD[j].name)}: ${o ? nameHtml(o) : '<i>volný</i>'}</span>`;
      })
      .join('');
    facts = `<div class="deed-facts"><span>Poplatek <b>${E.fmtN(b.rent[0])}</b></span><span>Celá stáj <b>${E.fmtN(b.rent[0] * 2)}</b></span><span>Velká cena <b>${E.fmtN(
      b.rent[5]
    )}</b></span></div><div class="deed-stable"><small>Další koně stáje</small>${others}</div>`;
  } else if (b.type === 'jockey') {
    sub = 'Žokej';
    const n = E.JOCKEYS.filter((j) => s.owner[j] === myPid()).length;
    facts = `<div class="deed-facts"><span>Poplatek ${RULES.jockeyRent
      .slice(1)
      .map((x) => E.fmtN(x))
      .join(' / ')}</span></div><div class="deed-stable"><small>Žokejů už ${E.teamPlay(s) ? 'tým vlastní' : 'vlastníš'}: ${n}</small></div>`;
  } else {
    sub = 'Služba';
    facts = `<div class="deed-facts"><span>Hod × <b>${RULES.serviceMult[1]}</b></span><span>Obě služby hod × <b>${RULES.serviceMult[2]}</b></span></div>`;
  }
  return `<div class="deed-mini${still}" style="--sc:${sqColor(i)}" data-a="sq" data-i="${i}"><div class="deed-band"><div><small>${esc(sub)}</small><b>${esc(
    b.name
  )}</b></div><span class="deed-price">${E.fmt(b.price)}</span></div><div class="deed-body">${facts}${extra}<div class="deed-more">Podrobnosti ›</div></div></div>`;
}

const lvDots = (lv) => (lv === 5 ? '<span class="vc">★</span>' : `${'<i class="on"></i>'.repeat(lv)}${'<i></i>'.repeat(4 - lv)}`);

// po zastavení na vlastním koni z kompletní stáje lze koupit tréninky (1–4, pak Velkou cenu)
// onlyRole = ukázat jen tomu, kdo smí trénovat (v týmu trenér, který zrovna nehází)
function trainingOffer(s, onlyRole = false) {
  const i = s.landSq;
  const P = myPid();
  if (i === null || i === undefined || s.owner[i] !== P || BOARD[i].type !== 'horse') return '';
  const b = BOARD[i];
  if (!E.ownsStable(s, P, b.stable)) return '';
  const team = E.teamPlay(s);
  const rErr = roleErr('train');
  if (onlyRole && rErr) return '';
  const lv = s.level[i];
  const lvl = `<div class="lvl-row"><span>Tréninky</span><span class="lv-dots">${lvDots(lv)}</span></div>`;
  if (lv >= 5) return `<div class="ask">${team ? 'Kůň týmu' : 'Tvůj kůň'} má Velkou cenu.</div>${deedMini(s, i, lvl)}`;
  const err = E.buildError(s, P, i);
  const label = lv === 4 ? `Uspořádat Velkou cenu (${E.fmt(E.trainingCost(i))})` : `Koupit trénink (${E.fmt(E.trainingCost(i))})`;
  const ask = team ? 'Tým stojí na svém koni z celé stáje – dá se trénovat.' : 'Stojíš na svém koni z celé stáje – můžeš trénovat.';
  if (rErr) return `<div class="ask">${ask}</div>${deedMini(s, i, lvl)}<p class="hint">Trénovat může trenér: ${holders(s, P, 'train')}.</p>${votePanel(true)}`;
  return `<div class="ask">${ask}</div>${deedMini(s, i, lvl)}${team ? votePanel(true) : ''}
    <button class="btn big train" data-a="build" data-i="${i}" ${err ? `disabled title="${esc(err)}"` : ''}>${label}</button>`;
}

function chipHtml(s, i) {
  const b = BOARD[i];
  const label = s.level[i] === 5 ? '★' : s.level[i] ? s.level[i] : typeMark(b);
  return `<span class="chip ${s.mortgaged[i] ? 'm' : ''}" style="background:${sqColor(i)}" title="${esc(b.name)}${s.mortgaged[i] ? ' (v zástavě)' : ''}">${label}</span>`;
}

// přehled majetku hráče: stáje jako řádky čtverečků (plný = vlastní), žokejové a služby jako ikony
function assetsHtml(s, pid) {
  const groups = [];
  STABLES.forEach((st, k) => {
    const sq = E.STABLE_SQ[k];
    if (!sq.some((i) => s.owner[i] === pid)) return;
    const full = E.ownsStable(s, pid, k);
    groups.push(
      `<span class="sg ${full ? 'full' : ''}" style="--sc:${st.color}" title="${esc(st.name)}${full ? ' – celá stáj' : ''}: ${sq
        .filter((i) => s.owner[i] === pid)
        .map((i) => esc(BOARD[i].name))
        .join(', ')}">${sq.map((i) => (s.owner[i] === pid ? `<i class="own">${s.level[i] === 5 ? '★' : s.level[i] || ''}</i>` : '<i></i>')).join('')}</span>`
    );
  });
  const misc = BOARD.map((_, i) => i).filter((i) => s.owner[i] === pid && BOARD[i].type !== 'horse');
  if (misc.length) groups.push(`<span class="sg misc">${misc.map((i) => `<i class="own" title="${esc(BOARD[i].name)}">${typeMark(BOARD[i])}</i>`).join('')}</span>`);
  return groups.length ? `<div class="assets">${groups.join('')}</div>` : '';
}

function drawPlayers() {
  const s = A.s;
  if (E.teamPlay(s)) return drawTeams();
  const cur = s.phase === 'playing' ? E.curP(s).id : null;
  const hostId = A.meta ? A.meta.hostUid : s.hostId;
  const amHost = hostId === A.me && !!E.getP(s, A.me);
  setHtml(
    $('#players'),
    `<div class="ph"><h3>Hráči</h3><span class="ph-meta">${E.activeP(s).length} ve hře</span>${hostTools(s, amHost)}</div>` +
    s.players
      .map((p) => {
        const on = !!A.pres[p.id];
        const banned = E.isBanned(s, p.id);
        const kick =
          amHost && p.id !== A.me && !banned
            ? `<button class="x-mini kick-mini" data-a="kick" data-id="${p.id}" title="Vyhodit ze hry" aria-label="Vyhodit ze hry: ${esc(p.name)}">✕</button>`
            : '';
        const st = [];
        if (p.jail) st.push('<span class="tag red">distanc</span>');
        if (p.skip > 0) st.push('<span class="tag">vynechá</span>');
        if (p.passes.length) st.push(`<span class="tag gold">propustka ×${p.passes.length}</span>`);
        if (s.trade && (s.trade.from === p.id || s.trade.to === p.id)) st.push('<span class="tag blue">obchod</span>');
        return `<div class="pl ${p.id === cur ? 'cur' : ''} ${p.bankrupt ? 'out' : ''} ${p.id === A.me ? 'me' : ''}" data-a="player" data-id="${p.id}" style="--pc:${p.color}">
          <span class="tok md ${p.jail ? 'jailed' : ''}" style="--pc:${p.color}">${horse()}<i class="online ${on ? 'on' : ''}" title="${on ? 'online' : 'offline'}"></i></span>
          <div class="pl-main">
            <div class="pl-name"><span class="pname">${esc(p.name)}</span>${p.id === A.me ? '<small>ty</small>' : ''}${
          p.id === hostId ? '<small>hostitel</small>' : ''
        }${kick}</div>
            <div class="pl-sub">${p.bankrupt ? (banned ? 'vyhozen hostitelem' : 'mimo hru') : `<span class="pos">${esc(BOARD[p.pos].name)}</span>`}${st.join('')}</div>
          </div>
          <div class="pl-money">${
            p.bankrupt ? '<span class="bk">bankrot</span>' : `<b class="money" data-pid="${p.id}">${moneyText(p)}</b><small>jmění ${E.fmtN(E.netWorth(s, p.id))}</small>`
          }</div>
          ${p.bankrupt ? '' : assetsHtml(s, p.id)}
        </div>`;
      })
      .join('')
  );
}

// týmová hra: dva týmy, pod každým jeho lidé s rolí, kdo je online a kdo hází
function drawTeams() {
  const s = A.s;
  const cur = s.phase === 'playing' ? E.curP(s).id : null;
  const hostId = A.meta ? A.meta.hostUid : s.hostId;
  const amHost = hostId === A.me && E.inGame(s, A.me);
  setHtml(
    $('#players'),
    `<div class="ph"><h3>Týmy</h3><span class="ph-meta">${E.people(s).filter((m) => !E.isBanned(s, m.id)).length} hráčů</span>${
      hostTools(s, amHost)
    }</div>` +
    s.players
      .map((p) => {
        const st = [];
        if (p.jail) st.push('<span class="tag red">distanc</span>');
        if (p.skip > 0) st.push('<span class="tag">vynechá</span>');
        if (p.passes.length) st.push(`<span class="tag gold">propustka ×${p.passes.length}</span>`);
        if (s.trade && (s.trade.from === p.id || s.trade.to === p.id)) st.push('<span class="tag blue">obchod</span>');
        if (s.approval && s.approval.team === p.id) st.push('<span class="tag gold">schvaluje se</span>');
        const members = E.teamMembers(s, p.id)
          .map((m) => {
            const on = !!A.pres[m.id];
            const rolling = p.id === cur && m.id === s.roller;
            const kick = amHost && m.id !== A.me ? `<button class="x-mini kick-mini" data-a="kick" data-id="${m.id}" title="Vyhodit ze hry" aria-label="Vyhodit ze hry: ${esc(m.name)}">✕</button>` : '';
            return `<div class="tm ${rolling ? 'rolling' : ''} ${m.id === A.me ? 'me' : ''} ${on ? '' : 'off'}"><i class="online ${on ? 'on' : ''}" title="${on ? 'online' : 'offline'}"></i><span class="tm-role" title="${esc(
              ROLES[m.role].name
            )}">${roleIc(m.role)}</span><span class="tm-name">${esc(m.name)}</span>${m.id === A.me ? '<small>ty</small>' : ''}${m.id === hostId ? '<small>hostitel</small>' : ''}${
              rolling ? `<span class="tm-dice" title="u kostky">${roleIc('roll')}</span>` : ''
            }${kick}</div>`;
          })
          .join('');
        return `<div class="pl team ${p.id === cur ? 'cur' : ''} ${p.bankrupt ? 'out' : ''} ${p.id === myPid() ? 'me' : ''}" data-a="player" data-id="${p.id}" style="--pc:${p.color}">
          <span class="tok md ${p.jail ? 'jailed' : ''}" style="--pc:${p.color}">${horse()}</span>
          <div class="pl-main">
            <div class="pl-name"><span class="pname">${esc(p.name)}</span>${p.id === myPid() ? '<small>tvůj tým</small>' : ''}</div>
            <div class="pl-sub">${p.bankrupt ? 'mimo hru' : `<span class="pos">${esc(BOARD[p.pos].name)}</span>`}${st.join('')}</div>
          </div>
          <div class="pl-money">${
            p.bankrupt ? '<span class="bk">bankrot</span>' : `<b class="money" data-pid="${p.id}">${moneyText(p)}</b><small>jmění ${E.fmtN(E.netWorth(s, p.id))}</small>`
          }</div>
          ${p.bankrupt ? '' : assetsHtml(s, p.id)}
          <div class="tm-list">${members}</div>
        </div>`;
      })
      .join('')
  );
}

const DECK_LOG = new RegExp(` – (${Object.values(DECKS).map((d) => d.name).join('|')}): „`);

function logType(m) {
  if (/^Na tahu je /.test(m)) return 'turn';
  if (DECK_LOG.test(m)) return 'card';
  if (/^Bankrot|to vzdává|vyřazuje ze hry/.test(m)) return 'bad';
  if (/Vítěz|Konec hry|pořádá Velkou cenu|cílového jmění/.test(m)) return 'win';
  if (/^Hra začíná|^Nová hra/.test(m)) return 'win';
  if (/přijímá obchod/.test(m)) return 'deal';
  if (/odmítá obchod|ruší nabídku/.test(m)) return 'nodeal';
  if (/nabízí obchod|posílá protinávrh/.test(m)) return 'offer';
  if (/nestihl\(a\) tah|Hostitel ukončí|Hostitel ukončil|Hostitel zrušil|Vypršel čas/.test(m)) return 'time';
  if (/kupuje/.test(m)) return 'buy';
  if (/nemá na zaplacení|platí|splácí/.test(m)) return 'pay';
  if (/dostává|prodává/.test(m)) return 'gain';
  if (/distanc/i.test(m)) return 'jail';
  if (/hází/.test(m)) return 'dice';
  return '';
}

// Průběh hry po tazích: nejnovější tah nahoře, uvnitř tahu řádky v pořadí, jak šly za sebou.
// Jméno hráče, který je na tahu, se v řádcích jeho tahu neopakuje (je v hlavičce).
function logLine(m, pid) {
  let html = esc(m).replace(/\+?−?\d{1,3}(?: \d{3})* Kč/g, (a) => `<b class="amt">${a}</b>`);
  if (pid) {
    const lead = `{p:${pid}}`;
    if (html.startsWith(lead)) {
      let rest = html.slice(lead.length);
      const team = rest.match(/^ \(\{u:([A-Za-z0-9_-]+)\}\)/);
      if (team) rest = `{u:${team[1]}}` + rest.slice(team[0].length);
      else if (/^(: | – )/.test(rest)) rest = rest.replace(/^(: | – )/, '');
      else if (/^ \p{Ll}/u.test(rest)) rest = rest.slice(1);
      else rest = null;
      if (rest != null) html = rest.startsWith('{') ? rest : rest.charAt(0).toUpperCase() + rest.slice(1);
    }
  }
  return html
    .replace(/\{p:([A-Za-z0-9_-]+)\}/g, (_, id) => nameHtml(E.whoP(A.s, id)))
    .replace(/\{u:([A-Za-z0-9_-]+)\}/g, (_, id) => `<b class="pu">${esc((E.whoP(A.s, id) || { name: '?' }).name)}</b>`);
}

function drawLog() {
  const s = A.s;
  const seen = A.logSeen;
  const groups = [];
  let g = null;
  for (const l of s.log) {
    // „Na tahu je {p:id}“ začíná nový tah. Odebraný hráč má v průběhu jméno natvrdo (bez {p:}),
    // pak je řádek jen obyčejný záznam – jinak by vznikl prázdný tah bez hlavičky.
    const m = logType(l.m) === 'turn' && l.m.match(/^Na tahu je \{p:([A-Za-z0-9_-]+)\}(?:, u kostky \{p:([A-Za-z0-9_-]+)\})?/);
    if (m) {
      g = { pid: m[1], roller: m[2], i: l.i, items: [] };
      groups.push(g);
    } else {
      // odveta začíná vlastním blokem, ať se lobby nové hry nepřilepí k poslednímu tahu
      if (!g || /^Nová hra/.test(l.m)) groups.push((g = { pid: null, items: [] }));
      g.items.push(l);
    }
  }
  // engine drží jen posledních 150 záznamů – useknutý začátek nejstaršího tahu nezobrazujeme
  if (groups.length > 1 && !groups[0].pid && s.log[0].i > 1 && !/^(Nová hra|Hra začíná)/.test(s.log[0].m)) groups.shift();
  const live = s.phase === 'playing';
  $('#log').innerHTML = groups
    .slice(-40)
    .reverse()
    .map((g, n) => {
      const now = n === 0 && live && g.pid;
      const head = g.pid
        ? `<div class="lg-head">${nameHtml(E.whoP(s, g.pid))}${
            g.roller ? `<span class="lg-sub">u kostky ${nameHtml(E.whoP(s, g.roller))}</span>` : ''
          }${now ? '<span class="lg-tag">na tahu</span>' : ''}</div>`
        : '';
      // nový tah se animuje celý, jeho řádky už ne podruhé
      const gFresh = g.i > seen;
      const rows = g.items
        .map((l) => {
          const t = logType(l.m);
          return `<div class="le${t ? ' lk-' + t : ''}${!gFresh && l.i > seen ? ' fresh' : ''}">${logLine(l.m, g.pid)}</div>`;
        })
        .join('');
      return `<div class="lg${now ? ' now' : ''}${g.pid ? '' : ' plain'}${gFresh ? ' fresh' : ''}">${head}${rows}</div>`;
    })
    .join('');
  A.logSeen = s.logSeq;
}

// ---------- chat ----------
// Zprávy jdou frontou akcí přes hostitele do stavu hry (posledních 60). Týmové zprávy
// aplikace ukazuje jen členům daného týmu.
function chatPanelHtml() {
  return `<section class="panel chat-panel" id="chatp">
    <div class="ph"><h3>Chat</h3><div class="chat-tabs" id="chat-tabs"></div></div>
    <div id="chat" class="chat" aria-live="polite"></div>
    <form class="chat-form" id="chat-form" autocomplete="off">
      <input id="chat-in" maxlength="${E.CHAT_MAX}" placeholder="Napiš zprávu…" enterkeyhint="send" aria-label="Zpráva do chatu">
      <button class="btn small" type="submit" aria-label="Odeslat zprávu">Odeslat</button>
    </form>
  </section>`;
}

const chatTeam = (s) => (E.teamPlay(s) && meM() && !E.isBanned(s, A.me) ? meM().team : null);
function chatChannel(s) {
  const team = chatTeam(s);
  if (!team) return 'all';
  return A.chatCh === 'all' ? 'all' : 'team';
}

// Týmové zprávy nejsou ve stavu hry (ten čte i druhý tým), chodí zvlášť z rooms/KÓD/tchat/ID_TÝMU.
// A.tchat = { team, list, loaded, off }
A.tchat = { team: null, list: [], loaded: false, off: null };
function watchTeamChat(team) {
  const t = A.tchat;
  if (t.team === team && (t.off || !team)) return;
  if (t.off) t.off();
  A.tchat = { team, list: [], loaded: false, off: null };
  if (!team || !A.room || !A.backend || !A.backend.watchTeamChat) return;
  const box = A.tchat;
  box.off = A.backend.watchTeamChat(A.room, team, (msgs) => {
    if (A.tchat !== box) return;
    box.list = msgs.filter((m) => m && typeof m.x === 'string' && Number.isFinite(m.n)).sort((a, b) => a.n - b.n);
    // co přišlo při prvním načtení, není nové (bez zvuku a bez počítadla nepřečtených)
    if (!box.loaded && A.chatRead && A.chatRead.room === A.room) A.chatRead.team = A.chatRead.toastTeam = chatMax(box.list);
    box.loaded = true;
    if (A.screen === 'game' && A.s && !A.anim) drawChat();
  });
}

const chatMax = (list) => list.reduce((x, m) => Math.max(x, m.n || 0), 0);
function chatList(s, ch, team) {
  if (ch !== 'team') return (s.chat || []).filter((c) => c.ch === 'all');
  return team && A.tchat.team === team ? A.tchat.list : [];
}

function chatTime(at) {
  if (!at) return '';
  const d = new Date(at);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function chatMsgHtml(s, c) {
  const p = E.person(s, c.u);
  const color = p ? p.pc || p.color : '#9b8f74';
  const mine = c.u === A.me;
  return `<div class="cm ${mine ? 'me' : ''}" style="--pc:${color}"><div class="cm-head"><b>${esc(p ? p.name : c.nm || '?')}</b><time>${chatTime(c.at)}</time></div><div class="cm-x">${esc(c.x)}</div></div>`;
}

function drawChat() {
  const s = A.s;
  const box = $('#chat');
  if (!s || !box) return;
  const team = chatTeam(s);
  const ch = chatChannel(s);
  const lists = { all: chatList(s, 'all', team), team: chatList(s, 'team', team) };
  if (!A.chatRead || A.chatRead.room !== A.room || A.chatRead.teamId !== team) {
    // při načtení nebo změně hry (či týmu) nepočítat staré zprávy jako nepřečtené
    const t = chatMax(lists.team);
    A.chatRead = { room: A.room, teamId: team, all: chatMax(lists.all), team: t, toastAll: chatMax(lists.all), toastTeam: t };
  }
  const panel = $('#chatp');
  const seen = panel && onScreen(panel);
  if (seen) A.chatRead[ch] = Math.max(A.chatRead[ch], chatMax(lists[ch]));
  const unread = (c) => lists[c].filter((m) => m.n > A.chatRead[c] && m.u !== A.me).length;

  // přepínač Tým / Všichni (jen v týmové hře)
  const tabs = $('#chat-tabs');
  const tabsHtml = team
    ? ['team', 'all']
        .map((c) => {
          const n = c === ch ? 0 : unread(c);
          const label = c === 'team' ? `🔒 ${esc(E.getP(s, team).name)}` : '📣 Všichni';
          return `<button class="ctab ${c === ch ? 'sel' : ''}" data-a="chatCh" data-v="${c}" title="${
            c === 'team' ? 'Jen pro váš tým – druhý tým tyhle zprávy nevidí' : 'Uvidí všichni ve hře'
          }">${label}${n ? `<i class="cbadge">${n}</i>` : ''}</button>`;
        })
        .join('')
    : '';
  if (tabs.innerHTML !== tabsHtml) tabs.innerHTML = tabsHtml;

  const shown = lists[ch];
  const canWrite = E.inGame(s, A.me);
  const html = shown.length
    ? shown.map((c) => chatMsgHtml(s, c)).join('')
    : `<p class="chat-empty">${
        ch === 'team' ? 'Tady se domlouvá jen váš tým – druhý tým zprávy nevidí.' : canWrite ? 'Zatím žádné zprávy. Napiš první!' : 'Zatím žádné zprávy.'
      }</p>`;
  const key = ch + '|' + html;
  if (A.chatHtml !== key) {
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40 || A.chatHtml === null || !A.chatHtml.startsWith(ch + '|');
    box.innerHTML = html;
    A.chatHtml = key;
    if (atBottom) box.scrollTop = box.scrollHeight;
  }
  const inp = $('#chat-in');
  if (inp) {
    inp.disabled = !canWrite;
    inp.placeholder = !canWrite ? 'Chat je jen pro hráče' : ch === 'team' ? 'Zpráva pro tvůj tým…' : team ? 'Zpráva pro všechny…' : 'Napiš zprávu…';
  }

  // nové zprávy od ostatních: když chat není vidět, upozornit
  const fresh = [...lists.all.filter((m) => m.n > A.chatRead.toastAll), ...lists.team.filter((m) => m.n > A.chatRead.toastTeam)].filter((m) => m.u !== A.me);
  A.chatRead.toastAll = Math.max(A.chatRead.toastAll, chatMax(lists.all));
  A.chatRead.toastTeam = Math.max(A.chatRead.toastTeam, chatMax(lists.team));
  if (fresh.length) {
    sfx('chat');
    if (!seen) {
      const m = fresh[fresh.length - 1];
      const who = E.person(s, m.u);
      toast(`💬 ${who ? who.name : m.nm || '?'}${m.ch !== 'all' ? ' (tým)' : ''}: ${m.x.length > 70 ? m.x.slice(0, 70) + '…' : m.x}`);
    }
  }
}

function onScreen(el) {
  const r = el.getBoundingClientRect();
  return r.bottom > 40 && r.top < innerHeight - 40 && r.width > 0;
}

async function sendChat() {
  const inp = $('#chat-in');
  if (!inp || !A.room || !A.s) return;
  const x = inp.value.replace(/\s+/g, ' ').trim();
  if (!x) return;
  const ch = chatChannel(A.s);
  inp.value = '';
  let err;
  try {
    err = await A.backend.send(A.room, { t: 'chat', ch, x });
  } catch (e) {
    err = e.message;
  }
  if (err) {
    if (!inp.value) inp.value = x;
    toast(err, 'err');
  }
}

// ---------- dialogy ----------
function openModal(m) {
  A.modal = m;
  renderModal(true);
}

function closeModal() {
  A.modal = null;
  A.autoShown = null;
  A.modalKey = null;
  clearModal();
}

// zavře okno a vrátí kurzor klávesnice na tlačítko, které ho otevřelo
let modalBack = null;
function clearModal() {
  const root = $('#modal-root');
  if (!root.innerHTML) return;
  root.innerHTML = '';
  if (modalBack && modalBack.isConnected) modalBack.focus({ preventScroll: true });
  modalBack = null;
}

function dismissModal() {
  if (A.autoShown === 'incoming' && A.s && A.s.trade) A.hideTrade = A.s.trade.id;
  if (A.autoShown === 'over') A.hideOver = true;
  if (A.autoShown === 'approve' && A.s && A.s.approval) A.hideApprove = A.s.approval.at;
  closeModal();
  renderModal();
}

function renderModal(force = false) {
  const s = A.s;
  const root = $('#modal-root');
  let m = A.modal;
  if (!m && s && A.room && s.phase !== 'lobby') {
    const P = myPid();
    const ap = s.approval;
    if (s.trade && s.trade.to === P && may('trade') && A.hideTrade !== s.trade.id) m = { type: 'incoming', auto: true };
    else if (ap && ap.team === P && ap.by !== A.me && may('cash') && A.hideApprove !== ap.at) m = { type: 'approve', auto: true };
    else if (s.phase === 'over' && !A.hideOver) m = { type: 'over', auto: true };
  }
  if (!m || (!s && m.type !== 'rules')) {
    clearModal();
    A.autoShown = null;
    A.modalKey = null;
    return;
  }
  // soupeře v týmové hře doplnit dřív, než se spočítá klíč okna – jinak by první klik
  // v obchodu změnil klíč a okno by se vykreslilo jako nové (znovu by naskočila animace)
  if (m.type === 'trade') tradeDefaultTo(m);
  const key = m.type + ':' + (m.to || m.i || m.id || '');
  // nepřekreslovat formulář, do kterého uživatel právě píše
  if (!force && key === A.modalKey && root.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  let html = '';
  if (m.type === 'sq') html = sqModal(m.i);
  else if (m.type === 'manage') html = manageModal();
  else if (m.type === 'trade') html = tradeModal(m);
  else if (m.type === 'incoming') html = incomingModal();
  else if (m.type === 'player') html = playerModal(m.id);
  else if (m.type === 'over') html = overModal();
  else if (m.type === 'rules') html = rulesModal();
  else if (m.type === 'invite') html = inviteModal();
  else if (m.type === 'hostEnd') html = hostEndModal();
  else if (m.type === 'approve') html = A.s.approval ? `<h2>Schválit nákup?</h2>${approvalBox(A.s)}` : '';
  if (!html) {
    if (A.modal) A.modal = null;
    clearModal();
    A.autoShown = null;
    A.modalKey = null;
    return;
  }
  const fresh = key !== A.modalKey;
  A.autoShown = m.auto ? m.type : null;
  A.modalKey = key;
  // obsah se nezměnil → DOM nepřepisovat, jinak by se přerušilo rozjeté posouvání v okně
  if (!fresh && html === A.modalHtml && root.querySelector('.modal')) return;
  A.modalHtml = html;
  const scroll = root.querySelector('.modal') ? root.querySelector('.modal').scrollTop : 0;
  // při překreslení okna zůstane kurzor klávesnice na stejném tlačítku
  const focused = document.activeElement;
  const inside = root.contains(focused);
  const same = inside && focused.dataset.a ? ['a', 'i', 't', 'v', 'id'].filter((k) => focused.dataset[k] !== undefined).map((k) => `[data-${k}="${cssId(focused.dataset[k])}"]`).join('') : '';
  if (!root.innerHTML) modalBack = focused;
  root.innerHTML = `<div class="overlay ${fresh ? 'enter' : ''}" data-a="closeOverlay"><div class="modal m-${m.type}" role="dialog" aria-modal="true" tabindex="-1">${html}<button class="x" data-a="close" aria-label="Zavřít">✕</button></div></div>`;
  const box = root.querySelector('.modal');
  box.scrollTop = fresh ? 0 : scroll;
  // okno, které se otevře samo, nesmí sebrat kurzor rozepsané zprávě
  if (fresh ? !(m.auto && typing(focused)) : inside) ((same && !fresh && box.querySelector(same)) || box).focus({ preventScroll: true });
}

// ---------- pozvánka s QR kódem ----------
let qrCache = { url: '', svg: '' };
function inviteQr(url) {
  if (qrCache.url !== url)
    qrCache = {
      url,
      svg: qrSvg(url, {
        label: 'QR kód s odkazem na hru',
        inner: (c, r) =>
          `<circle cx="${c}" cy="${c}" r="${r}" fill="#0f361c"/><use href="#i-horse" x="${c - r * 0.72}" y="${c - r * 0.76}" width="${r * 1.44}" height="${r * 1.44}" fill="#f0c04a"/>`,
      }),
    };
  return qrCache.svg;
}

function inviteModal() {
  const s = A.s;
  if (!A.room) return '';
  const url = urlFor(A.room);
  const lobby = s.phase === 'lobby';
  const people = lobby ? s.players : [];
  const max = E.isTeams(s) ? RULES.maxTeamPlayers : RULES.maxPlayers;
  const team = E.teamPlay(s);
  let info = 'Namiř na kód fotoaparát telefonu a hra se otevře.';
  let warn = '';
  if (s.locked) warn = `Hra je zamčená, nikdo nový se nepřipojí.${iAmHost() ? ' Nejdřív ji odemkni.' : ' Odemknout ji může hostitel.'}`;
  else if (lobby && people.length >= max) warn = 'Hra je plná.';
  else if (!lobby && !team) warn = s.phase === 'over' ? 'Hra skončila. Noví hráči se můžou přidat do odvety.' : 'Hra už běží. Kdo přijde teď, může se jen dívat.';
  if (/^(localhost|127\.|\[::1\])/.test(location.hostname)) info = 'Tahle adresa funguje jen na tomhle počítači. Telefon hru otevře až z webu.';
  return `<div class="inv"><h2>Pozvi hráče do hry</h2>
    <div class="inv-qr">${inviteQr(url)}</div>
    <p class="inv-info">${info}</p>
    ${warn ? `<div class="note warn small">${warn}</div>` : ''}
    <button class="inv-code" data-a="copyCode" title="Kopírovat kód hry"><small>Kód hry</small><b>${esc(A.room)}</b></button>
    <div class="btn-row"><button class="btn secondary" data-a="copyLink">${icon('link')} Kopírovat odkaz</button>${
      navigator.share ? `<button class="btn secondary" data-a="shareLink">${icon('share')} Sdílet</button>` : ''
    }</div>
    ${lobby ? `<div class="inv-in"><small>Ve hře ${people.length}/${max}</small>${people.map((p) => nameHtml(E.isTeams(s) ? { ...p, color: (s.teams.find((x) => x.id === p.team) || p).color } : p)).join('')}</div>` : ''}
  </div>`;
}

function btnM(a, i, label, err, cls = 'secondary') {
  return `<button class="btn ${cls} small" data-a="${a}" data-i="${i}" ${err ? `disabled title="${esc(err)}"` : ''}>${label}</button>`;
}

function manageButtons(i) {
  const s = A.s;
  const b = BOARD[i];
  const P = myPid();
  const out = [];
  // v týmu: trénuje trenér, prodává pokladník
  const train = roleErr('train');
  const cash = roleErr('cash');
  if (b.type === 'horse') {
    const lv = s.level[i];
    if (lv < 5) out.push(btnM('build', i, lv === 4 ? `Velká cena (−${E.fmtN(E.trainingCost(i))})` : `+ Trénink (−${E.fmtN(E.trainingCost(i))})`, train || E.buildError(s, P, i), ''));
    if (lv > 0) out.push(btnM('sell', i, `− Trénink (+${E.fmtN(E.sellValue(i))})`, cash || E.sellError(s, P, i)));
  }
  out.push(btnM('sellProp', i, `Prodat bance (+${E.fmtN(E.propSellValue(i))})`, cash || E.sellPropError(s, P, i)));
  return out.join('');
}

function sqModal(i) {
  const s = A.s;
  const b = BOARD[i];
  if (!b) return '';
  const color = sqColor(i);
  const sub = { horse: b.type === 'horse' && STABLES[b.stable].name, jockey: 'Žokej', service: 'Služba', card: 'Karta', tax: 'Poplatek' }[b.type] || 'Políčko';
  let h = `<div class="deed-head" style="--sc:${color}">${b.type === 'horse' ? `<div class="deed-ic">${horse()}</div>` : ''}<div><small>${esc(sub)}</small><h2>${esc(
    b.name
  )}</h2></div>${E.isOwnable(i) ? `<span class="deed-price">${E.fmt(b.price)}</span>` : ''}</div>`;
  if (b.type === 'horse') {
    const lv = s.level[i];
    const full = s.owner[i] && E.ownsStable(s, s.owner[i], b.stable);
    const rows = [
      ['Bez tréninku', b.rent[0]],
      ['Celá stáj, bez tréninku', b.rent[0] * 2],
      ['1 trénink', b.rent[1]],
      ['2 tréninky', b.rent[2]],
      ['3 tréninky', b.rent[3]],
      ['4 tréninky', b.rent[4]],
      ['Velká cena', b.rent[5]],
    ];
    const ownerSkips = s.owner[i] && E.getP(s, s.owner[i]) && E.getP(s, s.owner[i]).skip > 0;
    const curRow = !s.owner[i] ? -1 : lv > 0 && !ownerSkips ? lv + 1 : full ? 1 : 0;
    h += `<table class="rent"><tr><th>Poplatek</th><th></th></tr>${rows
      .map((r, k) => `<tr class="${k === curRow ? 'cur' : ''}"><td>${r[0]}</td><td>${E.fmt(r[1])}</td></tr>`)
      .join('')}</table>
      <div class="facts"><span>Trénink <b>${E.fmt(E.trainingCost(i))}</b></span><span>Prodej tréninku <b>${E.fmt(E.sellValue(i))}</b></span></div>
      <div class="stable-list"><small>${esc(STABLES[b.stable].name)}</small>${E.STABLE_SQ[b.stable]
        .map((j) => {
          const o = s.owner[j] && E.getP(s, s.owner[j]);
          return `<button class="sl-row ${j === i ? 'this' : ''}" data-a="sq" data-i="${j}"><span>${esc(BOARD[j].name)}</span>${o ? nameHtml(o) : '<i>volný</i>'}</button>`;
        })
        .join('')}</div>
      <p class="muted small">Tréninky (1–4, pak Velkou cenu) koupíš, jen když na koně z vlastní celé stáje stoupneš.</p>`;
  } else if (b.type === 'jockey') {
    h += `<table class="rent"><tr><th>Majitel vlastní</th><th>Poplatek</th></tr>${[1, 2, 3, 4]
      .map((n) => `<tr><td>${n} ${plural(n, 'žokeje', 'žokeje', 'žokejů')}</td><td>${E.fmt(RULES.jockeyRent[n])}</td></tr>`)
      .join('')}</table>`;
  } else if (b.type === 'service') {
    h += `<p>Poplatek je hod kostkou × <b>${RULES.serviceMult[1]}</b>. Vlastní-li majitel obě služby (${esc(SERVICE_NAMES)}), platí se hod ×<b>${RULES.serviceMult[2]}</b>.</p>`;
  } else if (b.type === 'card') {
    h += `<p>Kdo sem stoupne, táhne kartu z balíčku „${esc(b.name)}“.</p>`;
  } else if (b.type === 'start') {
    h += `<p>${esc(b.desc)}</p><div class="facts"><span>Odměna <b>${E.fmt(s.settings.startBonus)}</b></span></div>`;
  } else if (b.type === 'jail') {
    h += `<p>${esc(b.desc)}</p><p class="muted small">Distanc dostaneš i po dvou šestkách v jednom tahu nebo kartou.${
      s.settings.jailMax ? ` V této hře v něm strávíš nejvýš ${jailLabel(s.settings.jailMax)}, pak distanc skončí sám.` : ''
    }</p>`;
  } else {
    h += `<p>${esc(b.desc || '')}</p>${b.amount ? `<div class="facts"><span>Částka <b>${E.fmt(b.amount)}</b></span></div>` : ''}`;
  }
  if (E.isOwnable(i)) {
    const o = s.owner[i] && E.getP(s, s.owner[i]);
    h += `<div class="owner">${
      o
        ? `Majitel: ${nameHtml(o)}${o.skip > 0 ? ' <span class="tag">vynechává tah – jen základní poplatek</span>' : ''}`
        : '<span class="muted">Volné – koupit ho můžeš, když na pole stoupneš.</span>'
    }</div>`;
    const P = myPid();
    if (o && o.id === P && s.phase === 'playing') {
      const ctxErr = E.manageError(s, P, 'raise');
      h += `<div class="btn-row">${manageButtons(i)}</div>${ctxErr ? `<p class="muted small">${esc(ctxErr)}</p>` : hintFor(i)}`;
    } else if (o && !o.bankrupt && s.phase === 'playing' && P && E.getP(s, P) && may('trade')) {
      const tErr = E.tradeError(s, P) || (E.tradeBlocked(s, i) ? 'Ve stáji jsou tréninky – nejde ji rozdělit.' : null);
      h += `<div class="btn-row"><button class="btn secondary" data-a="tradeFor" data-i="${i}" ${tErr ? `disabled title="${esc(tErr)}"` : ''}>Nabídnout obchod o ${esc(
        b.name
      )}</button></div>${tErr ? `<p class="muted small">${esc(tErr)}</p>` : ''}`;
    }
  }
  return h;
}

function hintFor(i) {
  if (BOARD[i].type !== 'horse') return '';
  const e = roleErr('train') || E.buildError(A.s, myPid(), i);
  return e && A.s.level[i] < 5 ? `<p class="muted small">Trénink: ${esc(e)}</p>` : '';
}

function manageModal() {
  const s = A.s;
  const P = myPid();
  const me = P && E.getP(s, P);
  if (!me) return '';
  const team = E.teamPlay(s);
  const mine = BOARD.map((_, i) => i).filter((i) => s.owner[i] === P);
  const debt = E.debtOf(s, P);
  let h = `<h2>${team ? `Majetek týmu ${esc(me.name)}` : 'Můj majetek'}</h2><div class="stats"><div><span>Hotovost</span><b class="money" data-pid="${me.id}">${moneyText(me)}</b></div>${
    debt ? `<div class="red"><span>Dluh</span><b>${E.fmt(debt)}</b></div>` : ''
  }<div><span>Jmění</span><b>${E.fmt(E.netWorth(s, P))}</b></div><div><span>Max. hotovost</span><b>${E.fmt(E.liquidation(s, P))}</b></div></div>`;
  const ctxErr = E.manageError(s, P, 'raise');
  if (ctxErr) h += `<p class="muted small">${esc(ctxErr)} Můžeš si ale vše prohlédnout.</p>`;
  else if (team && roleErr('cash')) h += `<p class="muted small">Prodávat bance může pokladník (${holders(s, P, 'cash')}), trénovat trenér (${holders(s, P, 'train')}).</p>`;
  if (!mine.length) return h + `<p class="empty-state">${team ? 'Tým zatím nic nevlastní.' : 'Zatím nic nevlastníš.'}</p>`;
  const groups = [];
  STABLES.forEach((st, k) => {
    const items = E.STABLE_SQ[k].filter((i) => s.owner[i] === P);
    if (items.length)
      groups.push({ title: st.name, badge: E.ownsStable(s, P, k) ? 'celá stáj' : `${items.length}/${E.STABLE_SQ[k].length}`, full: E.ownsStable(s, P, k), color: st.color, items });
  });
  const others = mine.filter((i) => BOARD[i].type !== 'horse');
  if (others.length) groups.push({ title: 'Žokejové a služby', badge: '', color: JOCKEY_COLOR, items: others });
  h += groups
    .map(
      (g) =>
        `<div class="mgroup" style="--sc:${g.color}"><div class="mtitle"><span>${esc(g.title)}</span>${g.badge ? `<span class="tag ${g.full ? 'green' : ''}">${g.badge}</span>` : ''}</div>${g.items
          .map((i) => {
            const lv = s.level[i];
            const lvl = BOARD[i].type === 'horse' ? `<span class="lv-dots">${lvDots(lv)}</span>` : `<span class="tag">${BOARD[i].type === 'jockey' ? 'žokej' : 'služba'}</span>`;
            return `<div class="mrow ${s.mortgaged[i] ? 'm' : ''}"><button class="mname" data-a="sq" data-i="${i}"><span>${esc(BOARD[i].name)}</span>${lvl}${
              s.mortgaged[i] ? ' <span class="tag">zástava</span>' : ''
            }</button><div class="mbtns">${manageButtons(i)}</div></div>`;
          })
          .join('')}</div>`
    )
    .join('');
  return h;
}

const emptyItems = () => ({ sq: [], money: 0, passes: 0 });
const itemsEmpty = (it) => !it.sq.length && !it.money && !it.passes;
const itemsValue = (it) => it.sq.reduce((x, i) => x + BOARD[i].price, 0) + (it.money || 0);
const tileSub = (i) => (BOARD[i].type === 'horse' ? STABLES[BOARD[i].stable].name.replace(/^Stáj /, '') : BOARD[i].type === 'jockey' ? 'žokej' : 'služba');

// dlaždice majetku v obchodu (pick = dá se vybírat kliknutím)
function tileHtml(s, i, opts = {}) {
  const lv = s.level[i];
  const attrs = opts.pick
    ? `data-a="tpick" data-t="${opts.side}" data-i="${i}" aria-pressed="${!!opts.on}" ${opts.dis ? `disabled title="${esc(opts.dis)}"` : ''}`
    : `data-a="sq" data-i="${i}"`;
  return `<button type="button" class="tile ${opts.on ? 'on' : ''}" style="--sc:${sqColor(i)}" ${attrs}><span class="tile-band">${
    lv === 5 ? '★' : lv ? `${lv}×` : typeMark(BOARD[i])
  }</span><span class="tile-txt"><b>${esc(BOARD[i].name)}</b><small>${esc(tileSub(i))}</small></span><span class="tile-price">${E.fmtN(BOARD[i].price)}</span>${
    opts.pick ? '<span class="tile-check" aria-hidden="true">✓</span>' : ''
  }</button>`;
}

// co obchod znamená: hodnota podle cen a kdo získá celou stáj
function tradeFacts(s, from, to, give, want, viewer) {
  const owner = s.owner.slice();
  for (const i of give.sq) owner[i] = to;
  for (const i of want.sq) owner[i] = from;
  const touched = new Set([...give.sq, ...want.sq].filter((i) => BOARD[i].type === 'horse').map((i) => BOARD[i].stable));
  const lines = [];
  for (const st of touched) {
    const sq = E.STABLE_SQ[st];
    for (const pid of [from, to]) {
      if (sq.every((j) => owner[j] === pid) && !sq.every((j) => s.owner[j] === pid)) {
        const who = pid === viewer ? (E.teamPlay(s) ? '<b>Získáte</b>' : '<b>Získáš</b>') : `${nameHtml(E.getP(s, pid))} <b>získá</b>`;
        lines.push(`<li class="tf-stable" style="--sc:${STABLES[st].color}">${who} celou stáj ${esc(STABLES[st].name)}</li>`);
      }
    }
  }
  const out = viewer === from ? itemsValue(give) : itemsValue(want);
  const inn = viewer === from ? itemsValue(want) : itemsValue(give);
  const diff = inn - out;
  const bal =
    out || inn
      ? `<div class="tf-val"><span>${E.teamPlay(s) ? 'Dáváte' : 'Dáváš'} <b>${E.fmt(out)}</b></span><span>${E.teamPlay(s) ? 'Dostanete' : 'Dostaneš'} <b>${E.fmt(inn)}</b></span><span class="tf-diff ${
          diff > 0 ? 'plus' : diff < 0 ? 'minus' : ''
        }">${diff > 0 ? `+${E.fmtN(diff)}` : diff < 0 ? E.fmtN(diff) : '±0'} <small>podle cen</small></span></div>`
      : '';
  return bal + (lines.length ? `<ul class="tf-list">${lines.join('')}</ul>` : '');
}

// v týmové hře je soupeř jen jeden – obchod rovnou s ním
function tradeDefaultTo(m) {
  if (m.to || !A.s || !E.teamPlay(A.s)) return;
  const P = myPid();
  const other = E.activeP(A.s).find((p) => p.id !== P);
  if (other) m.to = other.id;
}

function tradeModal(m) {
  const s = A.s;
  const P = myPid();
  const me = P && E.getP(s, P);
  if (!me) return '';
  const team = E.teamPlay(s);
  tradeDefaultTo(m);
  if (!m.to) {
    const others = E.activeP(s).filter((p) => p.id !== P);
    return `<h2>Obchod</h2><p>S kým chceš obchodovat?</p><div class="pick-list">${others
      .map((p) => {
        const n = s.owner.filter((o) => o === p.id).length;
        return `<button class="pick" data-a="tradeTo" data-id="${p.id}" style="--pc:${p.color}"><span class="tok md" style="--pc:${p.color}">${horse()}</span><span class="pname">${esc(
          p.name
        )}<small>${n} ${plural(n, 'položka', 'položky', 'položek')} majetku</small></span><span class="muted">${E.fmt(p.money)}</span><span class="pick-go">›</span></button>`;
      })
      .join('')}</div>`;
  }
  const other = E.getP(s, m.to);
  if (!other) return '';
  const myDebt = E.debtOf(s, P);
  const col = (p, side) => {
    const items = BOARD.map((_, i) => i).filter((i) => s.owner[i] === p.id);
    const sel = m[side];
    const tiles = items.length
      ? `<div class="tiles">${items
          .map((i) => tileHtml(s, i, { pick: true, side, on: sel.sq.includes(i), dis: E.tradeBlocked(s, i) ? 'Ve stáji jsou tréninky – nejdřív je prodej.' : '' }))
          .join('')}</div>`
      : '<p class="muted small">Žádný majetek</p>';
    const lockMoney = side === 'give' && myDebt > 0;
    const quick = [500, 1000, 5000].map((v) => `<button type="button" class="qbtn" data-a="tmoney" data-t="${side}" data-v="${v}">+${E.fmtN(v)}</button>`).join('');
    const money = lockMoney
      ? `<p class="muted small">Dokud ${team ? 'tým dluží' : 'dlužíš'}, peníze nabízet nemůžeš.</p>`
      : `<div class="tmoney"><label class="lbl">Peníze <small>(má ${E.fmt(p.money)})</small></label><div class="tm-row"><input type="number" inputmode="numeric" min="0" step="100" max="${
          p.money
        }" data-t="${side}" data-f="money" value="${sel.money || ''}" placeholder="0"><span>Kč</span></div><div class="tm-quick">${quick}${
          sel.money ? `<button type="button" class="qbtn clr" data-a="tmoney" data-t="${side}" data-v="0">✕</button>` : ''
        }</div></div>`;
    const passes = p.passes.length
      ? `<label class="lbl">Propustky (má ${p.passes.length})</label><input type="number" min="0" max="${p.passes.length}" data-t="${side}" data-f="passes" value="${
          sel.passes || ''
        }" placeholder="0">`
      : '';
    const head =
      side === 'give'
        ? `<div class="th"><span class="tok sm" style="--pc:${me.color}">${horse()}</span><div><small>${team ? 'Dáváte' : 'Ty dáváš'}</small><b>${esc(me.name)}</b></div></div>`
        : `<div class="th"><span class="tok sm" style="--pc:${p.color}">${horse()}</span><div><small>${team ? 'Dostanete od' : 'Dostaneš od'}</small><b>${esc(p.name)}</b></div></div>`;
    return `<div class="tcol ${side}">${head}${tiles}${money}${passes}</div>`;
  };
  return `<h2>${m.counter ? 'Protinávrh pro' : team ? 'Obchod s týmem' : 'Obchod s'} ${nameHtml(other)}</h2>
    <p class="muted small t-help">${
      m.counter
        ? 'Uprav nabídku – přidej nebo odeber koně a peníze – a pošli ji zpět.'
        : 'Klepni na koně, žokeje nebo služby, které chceš vyměnit, a případně přidej peníze. ' + (team ? 'Vyjednavač druhého týmu' : 'Druhý hráč') + ' nabídku přijme, odmítne, nebo pošle protinávrh.'
    }</p>
    <div class="tgrid tbuild">${col(me, 'give')}<div class="tswap" aria-hidden="true">⇄</div>${col(other, 'want')}</div>
    <div id="tsum" class="tsum">${tradeSumHtml(m)}</div>
    <div class="btn-row"><button class="btn big" id="tsend" data-a="tradeSend" ${itemsEmpty(m.give) && itemsEmpty(m.want) ? 'disabled' : ''}>${
      m.counter ? 'Poslat protinávrh' : 'Odeslat nabídku'
    } → ${esc(other.name)}</button>${
      m.counter
        ? '<button class="btn secondary" data-a="showTrade">Zpět na nabídku</button>'
        : team
        ? ''
        : '<button class="btn secondary" data-a="tradeBack">Jiný hráč</button>'
    }</div>`;
}

function tradeSumHtml(m) {
  const s = A.s;
  if (itemsEmpty(m.give) && itemsEmpty(m.want)) return '<p class="muted small">Zatím nic nevybráno.</p>';
  const P = myPid();
  const me = E.getP(s, P);
  const other = E.getP(s, m.to);
  const warn = [];
  if (m.give.money > me.money) warn.push(E.teamPlay(s) ? `Tým nemá ${E.fmt(m.give.money)}.` : `Nemáš ${E.fmt(m.give.money)}.`);
  if (other && m.want.money > other.money) warn.push(`${esc(other.name)} nemá ${E.fmt(m.want.money)}.`);
  return `<div class="tsum-row"><span class="ts-k minus">Dáš</span><span>${itemsInline(m.give)}</span></div><div class="tsum-row"><span class="ts-k plus">Dostaneš</span><span>${itemsInline(
    m.want
  )}</span></div>${tradeFacts(s, P, m.to, m.give, m.want, P)}${warn.length ? `<p class="warn-text small">${warn.join(' ')}</p>` : ''}`;
}

function refreshTradeSum() {
  const m = A.modal;
  if (!m || m.type !== 'trade' || !m.to) return;
  const el = $('#tsum');
  if (el) el.innerHTML = tradeSumHtml(m);
  const b = $('#tsend');
  if (b) b.disabled = itemsEmpty(m.give) && itemsEmpty(m.want);
}

function itemsInline(it) {
  const parts = it.sq.map((i) => `<span class="ti-chip" style="--sc:${sqColor(i)}">${esc(BOARD[i].name)}</span>`);
  if (it.money) parts.push(`<b>${E.fmt(it.money)}</b>`);
  if (it.passes) parts.push(`propustka ×${it.passes}`);
  return parts.length ? parts.join(' ') : '<span class="muted">nic</span>';
}

function itemsList(it) {
  const s = A.s;
  const tiles = it.sq.map((i) => tileHtml(s, i));
  if (it.money) tiles.push(`<div class="tile money"><span class="tile-band">Kč</span><span class="tile-txt"><b>${E.fmt(it.money)}</b><small>peníze</small></span></div>`);
  if (it.passes) tiles.push(`<div class="tile pass"><span class="tile-band">P</span><span class="tile-txt"><b>Propustka ×${it.passes}</b><small>ruší distanc</small></span></div>`);
  return tiles.length ? `<div class="tiles">${tiles.join('')}</div>` : '<p class="muted">nic</p>';
}

// malý přehled nabídky (pro toho, kdo čeká na odpověď)
function offerMini(t, a = 'Dáváš', b = 'Chceš') {
  return `<div class="offer-mini"><div><small>${a}</small>${itemsInline(t.give)}</div><div><small>${b}</small>${itemsInline(t.want)}</div></div>`;
}

function incomingModal() {
  const s = A.s;
  const t = s.trade;
  const P = myPid();
  if (!t || t.to !== P) return '';
  const team = E.teamPlay(s);
  const from = E.getP(s, t.from);
  const debt = s.debts.some((d) => d.d === t.from) ? `<p class="note small">${esc(from.name)} dluží a shání peníze.</p>` : '';
  const canAnswer = may('trade');
  return `<div class="offer-head" style="--pc:${from.color}"><span class="tok xl" style="--pc:${from.color}">${horse()}</span><div><small>${t.counter ? 'Protinávrh' : 'Nabídka obchodu'}</small><h2>${esc(from.name)} ${
    t.counter ? (team ? 'vám posílá protinávrh' : 'ti posílá protinávrh') : team ? 'vám nabízí výměnu' : 'ti nabízí výměnu'
  }</h2></div></div>${debt}
    <div class="tgrid swap"><div class="tcol get"><h4><span class="sign plus">+</span> ${team ? 'Dostanete' : 'Dostaneš'}</h4>${itemsList(
      t.give
    )}</div><div class="tswap" aria-hidden="true">⇄</div><div class="tcol pay"><h4><span class="sign minus">−</span> ${team ? 'Dáte' : 'Dáš'}</h4>${itemsList(t.want)}</div></div>
    <div class="tsum">${tradeFacts(s, t.from, t.to, t.give, t.want, P)}</div>
    ${team ? votePanel(canAnswer) : ''}
    ${
      canAnswer
        ? `<div class="btn-row decide"><button class="btn ok big" data-a="acceptTrade">✔ Přijmout</button><button class="btn counter big" data-a="counterTrade">⇄ Protinávrh</button><button class="btn danger big" data-a="rejectTrade">✖ Odmítnout</button></div>
    <p class="muted small center">Protinávrh = upravíš nabídku a pošleš ji zpět – ${esc(from.name)} ji pak přijme, nebo odmítne.</p>`
        : `<p class="muted small center">Odpovídá vyjednavač: ${holders(s, P, 'trade')}.</p>`
    }`;
}

// ---------- výsledek obchodu ----------
const verb = (r) => ({ ok: 'přijal(a)', no: 'odmítl(a)', cancel: 'stáhl(a)' })[r];

// řádek v panelu hráče: jak dopadla moje poslední nabídka
function tradeResultLine(s) {
  const t = s.tradeLast;
  if (!t || s.trade || t.from !== myPid() || (t.r !== 'ok' && t.r !== 'no')) return '';
  const to = E.getP(s, t.to);
  const team = E.teamPlay(s);
  return `<div class="tres-line ${t.r}"><span class="tres-ic">${t.r === 'ok' ? '✔' : '✖'}</span><span>${nameHtml(to)} ${t.r === 'ok' ? (team ? 'přijal' : 'přijal(a)') : team ? 'odmítl' : 'odmítl(a)'} ${
    team ? 'vaši' : 'tvou'
  } nabídku obchodu</span></div>`;
}

function showTradeResult(t) {
  const s = A.s;
  const from = E.getP(s, t.from);
  const to = E.getP(s, t.to);
  if (!from || !to) return;
  const P = myPid();
  if (t.r === 'cancel') {
    if (t.to === P) toast(`${from.name} nabídku obchodu stáhl(a).`);
    return;
  }
  if (t.r === 'counter') {
    // původní navrhovatel dostane protinávrh jako novou nabídku (otevře se sama)
    if (t.from === P) return toast(`${to.name} poslal(a) protinávrh.`);
    if (t.to === P) return;
    const board = $('#board');
    if (!board) return;
    const b = document.createElement('div');
    b.className = 'banner deal counter';
    b.innerHTML = `<div class="banner-in"><span class="deal-ic">⇄</span><div><small>Protinávrh</small><b>${esc(to.name)} odpovídá protinávrhem ${esc(from.name)}</b></div></div>`;
    board.appendChild(b);
    setTimeout(() => b.remove(), 2600);
    return;
  }
  sfx(t.r === 'ok' ? 'deal' : 'error');
  if (t.from === P) {
    // velké oznámení pro toho, kdo nabídku poslal
    const root = $('#confirm-root');
    if (root.innerHTML) return;
    root.innerHTML = `<div class="overlay top enter" data-a="tresClose"><div class="modal small tres ${t.r}" role="alertdialog" aria-modal="true"><div class="tres-big">${
      t.r === 'ok' ? '✔' : '✖'
    }</div><h2>${t.r === 'ok' ? 'Obchod přijat!' : 'Obchod odmítnut'}</h2><p>${nameHtml(to)} ${verb(t.r)} ${E.teamPlay(s) ? 'vaši' : 'tvou'} nabídku.</p>${offerMini(
      t,
      t.r === 'ok' ? 'Dal(a) jsi' : 'Nabízel(a) jsi',
      t.r === 'ok' ? 'Dostal(a) jsi' : 'Chtěl(a) jsi'
    )}<div class="btn-row"><button class="btn ${t.r === 'ok' ? 'ok' : ''}" data-a="tresClose">OK</button></div></div></div>`;
    clearTimeout(A.tresTimer);
    A.tresTimer = setTimeout(() => root.querySelector('.tres') && (root.innerHTML = ''), 7000);
    return;
  }
  if (t.to === P) return toast(t.r === 'ok' ? 'Obchod uzavřen.' : E.teamPlay(s) ? 'Nabídka odmítnuta.' : 'Nabídku jsi odmítl(a).');
  // ostatním banner přes plán
  const board = $('#board');
  if (!board) return;
  const b = document.createElement('div');
  b.className = `banner deal ${t.r}`;
  b.innerHTML = `<div class="banner-in"><span class="deal-ic">${t.r === 'ok' ? '✔' : '✖'}</span><div><small>Obchod ${t.r === 'ok' ? 'uzavřen' : 'odmítnut'}</small><b>${esc(
    to.name
  )} ${verb(t.r)} nabídku od ${esc(from.name)}</b></div></div>`;
  board.appendChild(b);
  setTimeout(() => b.remove(), 2600);
}

function playerModal(id) {
  const s = A.s;
  const p = E.getP(s, id);
  if (!p) return '';
  if (p.isTeam) return teamModal(p);
  const online = !!A.pres[id];
  const owned = BOARD.map((_, i) => i).filter((i) => s.owner[i] === id);
  const amPlayer = !!E.getP(s, A.me);
  const host = iAmHost() && amPlayer;
  const meOut = amPlayer && E.getP(s, A.me).bankrupt;
  const canKick =
    amPlayer &&
    !E.isBanned(s, id) &&
    ((s.phase === 'playing' && !p.bankrupt && (host || (!meOut && (id === A.me || !online)))) || (host && id !== A.me && (s.phase === 'over' || p.bankrupt)));
  return `<div class="p-head" style="--pc:${p.color}"><span class="tok xl" style="--pc:${p.color}">${horse()}</span><div><h2>${esc(p.name)}${
    id === s.hostId ? ' <span class="tag gold">hostitel</span>' : ''
  }</h2><div class="muted">${online ? 'online' : 'offline'}${p.bankrupt ? ' · bankrot' : ` · ${esc(BOARD[p.pos].name)}`}</div></div></div>
    <div class="stats"><div><span>Hotovost</span><b>${E.fmt(p.money)}</b></div><div><span>Jmění</span><b>${E.fmt(E.netWorth(s, id))}</b></div></div>
    ${p.jail ? '<p>Má distanc</p>' : ''}${p.passes.length ? `<p>Propustek: ${p.passes.length}</p>` : ''}
    <div class="olist">${
      owned
        .map(
          (i) =>
            `<button class="mname" data-a="sq" data-i="${i}">${chipHtml(s, i)} <span>${esc(BOARD[i].name)}</span>${
              s.level[i] ? ` <span class="lv-dots">${lvDots(s.level[i])}</span>` : ''
            }${s.mortgaged[i] ? ' <span class="tag">zástava</span>' : ''}</button>`
        )
        .join('') || '<p class="empty-state">Nic nevlastní.</p>'
    }</div>
    ${
      id !== A.me && amPlayer && !p.bankrupt && s.phase === 'playing'
        ? `<div class="btn-row"><button class="btn" data-a="tradeWith" data-id="${id}" ${E.tradeError(s, A.me) ? `disabled title="${esc(E.tradeError(s, A.me))}"` : ''}>Nabídnout obchod</button></div>`
        : ''
    }
    ${
      !canKick
        ? ''
        : !host && id !== A.me && s.phase === 'playing' && kickWait(id) > 0
        ? `<button class="btn danger" disabled>Vyřadit ze hry</button><p class="muted small">${esc(p.name)} je offline teprve chvíli. Vyřadit půjde za <b data-clock="kick" data-id="${id}"></b>, pokud se mezitím nevrátí.</p>`
        : `<button class="btn danger" data-a="kick" data-id="${id}">${id === A.me ? 'Vzdát hru' : host ? 'Vyhodit ze hry' : 'Vyřadit ze hry'}</button>`
    }`;
}

// okno týmu: peníze, majetek a lidé s rolemi (hostitel tu může člověka vyhodit)
function teamModal(p) {
  const s = A.s;
  const id = p.id;
  const owned = BOARD.map((_, i) => i).filter((i) => s.owner[i] === id);
  const hostId = A.meta ? A.meta.hostUid : s.hostId;
  const amHost = hostId === A.me && E.inGame(s, A.me);
  const P = myPid();
  const members = E.teamMembers(s, id)
    .map((m) => {
      const on = !!A.pres[m.id];
      const kick = amHost && m.id !== A.me ? `<button class="btn link small" data-a="kick" data-id="${m.id}">Vyhodit</button>` : '';
      return `<div class="tm big ${m.id === s.roller && E.curP(s).id === id ? 'rolling' : ''} ${on ? '' : 'off'}"><i class="online ${on ? 'on' : ''}"></i>${roleChip(m)}<span class="tm-name">${esc(m.name)}</span>${
        m.id === A.me ? '<small>ty</small>' : ''
      }${m.id === hostId ? '<small>hostitel</small>' : ''}${kick}</div>`;
    })
    .join('');
  const tErr = E.tradeError(s, P) || roleErr('trade');
  return `<div class="p-head" style="--pc:${p.color}"><span class="tok xl" style="--pc:${p.color}">${horse()}</span><div><h2>${esc(p.name)}${
    id === P ? ' <span class="tag">tvůj tým</span>' : ''
  }</h2><div class="muted">${p.bankrupt ? 'bankrot' : esc(BOARD[p.pos].name)}</div></div></div>
    <div class="stats"><div><span>Hotovost</span><b>${E.fmt(p.money)}</b></div><div><span>Jmění</span><b>${E.fmt(E.netWorth(s, id))}</b></div></div>
    ${p.jail ? '<p>Má distanc</p>' : ''}${p.passes.length ? `<p>Propustek: ${p.passes.length}</p>` : ''}
    <h3>Hráči</h3><div class="tm-list">${members || '<p class="empty-state">Nikdo.</p>'}</div>
    <h3>Majetek</h3><div class="olist">${
      owned
        .map(
          (i) =>
            `<button class="mname" data-a="sq" data-i="${i}">${chipHtml(s, i)} <span>${esc(BOARD[i].name)}</span>${
              s.level[i] ? ` <span class="lv-dots">${lvDots(s.level[i])}</span>` : ''
            }</button>`
        )
        .join('') || '<p class="empty-state">Nic nevlastní.</p>'
    }</div>
    ${
      id !== P && P && !p.bankrupt && s.phase === 'playing' && may('trade')
        ? `<div class="btn-row"><button class="btn" data-a="tradeWith" data-id="${id}" ${tErr ? `disabled title="${esc(tErr)}"` : ''}>Nabídnout obchod</button></div>`
        : ''
    }`;
}

// výsledková tabulka na konci hry: pořadí, hotovost, majetek, jmění a přehled stájí
function leaderboardHtml(s, r) {
  if (!r.length) return '';
  const rows = r
    .map((x, k) => {
      const p = E.getP(s, x.id);
      if (!p) return '';
      const own = BOARD.map((_, i) => i).filter((i) => s.owner[i] === p.id);
      const horses = own.filter((i) => BOARD[i].type === 'horse').length;
      const stables = STABLES.filter((_, st) => E.ownsStable(s, p.id, st)).length;
      const gp = own.filter((i) => s.level[i] === 5).length;
      const assets = p.bankrupt ? 0 : x.worth - p.money;
      const medal = ['🥇', '🥈', '🥉'][k] || `${k + 1}.`;
      const mine = p.id === myPid();
      const crew = p.isTeam
        ? `<small class="lb-crew">${E.teamMembers(s, p.id)
            .map((m) => esc(m.name))
            .join(', ')}</small>`
        : '';
      return `<tr class="${mine ? 'me' : ''} ${p.bankrupt ? 'out' : ''} ${k === 0 ? 'first' : ''}" style="--pc:${p.color}">
        <td class="lb-rank">${medal}</td>
        <td class="lb-name"><span class="tok xs" style="--pc:${p.color}">${horse()}</span><span>${esc(p.name)}${mine ? ` <small>(${p.isTeam ? 'váš tým' : 'ty'})</small>` : ''}${crew}</span></td>
        <td class="num">${p.bankrupt ? '–' : E.fmtN(p.money)}</td>
        <td class="num">${p.bankrupt ? '–' : E.fmtN(assets)}</td>
        <td class="num lb-worth">${p.bankrupt ? '<span class="bk">bankrot</span>' : E.fmtN(x.worth)}</td>
        <td class="lb-own">${p.bankrupt ? '' : `${horses} ${plural(horses, 'kůň', 'koně', 'koní')}${stables ? ` · ${stables} ${plural(stables, 'stáj', 'stáje', 'stájí')}` : ''}${gp ? ` · ${gp}★` : ''}`}${
          p.bankrupt ? '' : assetsHtml(s, p.id)
        }</td>
      </tr>`;
    })
    .join('');
  return `<div class="leaderboard"><h3>Výsledková tabulka</h3><div class="lb-scroll"><table><thead><tr><th>#</th><th>${E.teamPlay(s) ? 'Tým' : 'Hráč'}</th><th class="num">Hotovost</th><th class="num">Majetek</th><th class="num">Jmění</th><th>Stáje</th></tr></thead><tbody>${rows}</tbody></table></div><p class="muted small">Jmění = hotovost + cena koní, žokejů, služeb a tréninků. Odehraná kola: ${s.round}.</p></div>`;
}

function overModal() {
  const s = A.s;
  const r = s.ranking || [];
  const P = (x) => E.getP(s, x.id);
  const w = r[0] && P(r[0]);
  const pod = [1, 0, 2]
    .filter((k) => r[k] && P(r[k]))
    .map((k) => {
      const p = P(r[k]);
      return `<div class="pod p${k + 1}" style="--pc:${p.color}"><span class="tok xl" style="--pc:${p.color}">${horse()}</span><b>${esc(p.name)}</b><small>${
        p.bankrupt ? 'bankrot' : E.fmt(r[k].worth)
      }</small><div class="step">${k + 1}.</div></div>`;
    })
    .join('');
  const board = leaderboardHtml(s, r);
  const why =
    {
      host: 'Hru ukončil hostitel – rozhodlo jmění.',
      goal: `${E.teamPlay(s) ? 'Tým' : 'Někdo'} dosáhl cílového jmění ${E.fmt(s.settings.goal || 0)}.`,
      limit: 'Vypršel limit hry – rozhodlo jmění.',
    }[s.endWhy] || '';
  const crew = w && w.isTeam ? `<p class="muted small">${E.teamMembers(s, w.id).map((m) => `<span class="role-inl r-${m.role}">${roleIc(m.role)} ${esc(m.name)}</span>`).join(' · ')}</p>` : '';
  return `<div class="over-head">${emblem('sm')}<h2>Konec hry</h2>${why ? `<p class="muted small">${esc(why)}</p>` : ''}${
    w ? `<p>${w.isTeam ? 'Vítězí' : 'Vítězem je'} <b>${esc(w.name)}</b>${w.id === myPid() ? ' – gratulujeme!' : ''}</p>${crew}` : ''
  }</div>
    <div class="podium">${pod}</div>${board}
    <div class="btn-row">${
      E.inGame(s, A.me) ? `<button class="btn" data-a="rematch">Nová hra se stejnými hráči${E.teamPlay(s) ? ' a týmy' : ''}</button>` : ''
    }<button class="btn secondary" data-a="leaveRoom">Zpět na úvod</button></div>`;
}

function hostEndModal() {
  const s = A.s;
  if (!s || s.phase !== 'playing' || !iAmHost()) return '';
  return `<h2>Ukončit hru</h2><p>Vyhraje ${E.teamPlay(s) ? 'tým' : 'hráč'} s nejvyšším celkovým jměním (hotovost + majetek).</p>
    ${
      s.endAt
        ? `<div class="note">Hra skončí za <b data-clock="end"></b>.</div><div class="btn-row"><button class="btn secondary" data-a="hostEnd" data-v="-1">Zrušit plánovaný konec</button></div>`
        : ''
    }
    <div class="end-now"><button class="btn danger big" data-a="hostEnd" data-v="0">${icon('flag')} Ukončit hned</button></div>
    <div class="lbl">nebo ukončit za</div>
    <div class="end-grid">${SETTINGS_OPTIONS.endIn.map((m) => `<button class="btn secondary" data-a="hostEnd" data-v="${m}">${m} min</button>`).join('')}</div>
    <p class="muted small">Všichni uvidí odpočet. Do té doby se normálně hraje.</p>`;
}

function rulesModal() {
  const st = (A.s && A.s.settings) || { startMoney: RULES.startMoney, startBonus: RULES.startBonus };
  const R = [
    ['Cíl hry', 'Kupuj koně, skládej celé stáje a trénuj je. Vyhrává poslední hráč, který nezkrachuje – nebo ten s nejvyšším jměním, když vyprší limit hry, někdo dosáhne cílového jmění nebo hru ukončí hostitel.'],
    ['Tah', 'Hoď kostkou a posuň se. Padne-li <b>šestka</b>, házíš znovu a hody se sčítají. <b>Dvě šestky</b> po sobě znamenají distanc.'],
    ['Koně a stáje', 'Volného koně, žokeje nebo službu můžeš koupit, když na ně stoupneš. Kdo stoupne na cizí, platí majiteli poplatek. Celá stáj bez tréninků = <b>dvojnásobný</b> poplatek.'],
    ['Tréninky', 'Když zastavíš na koni z <b>vlastní celé stáje</b>, můžeš koupit trénink (1–4) a nakonec <b>Velkou cenu</b>. Poplatky pak prudce rostou.'],
    ['Žokejové', `Poplatek podle počtu žokejů majitele: ${RULES.jockeyRent
      .slice(1)
      .map((x) => E.fmtN(x))
      .join(' / ')} Kč.`],
    ['Služby', `${esc(SERVICE_NAMES)}: hod × ${RULES.serviceMult[1]}, majitel obou bere hod × ${RULES.serviceMult[2]}.`],
    ['Karty', `${Object.values(DECKS)
      .map((d) => esc(d.name))
      .join(' a ')}. Propustku rušící distanc si můžeš nechat na později.`],
    ['Distanc', `Dostaneš ho, když na pole Distanc stoupneš, po dvou šestkách nebo kartou. Končí <b>šestkou</b> (pak házíš znovu a táhneš) nebo použitím propustky. Hostitel může v nastavení určit, kolik kol v distancu nejvýš strávíš${
      st.jailMax ? ` – v této hře <b>${jailLabel(st.jailMax)}</b>` : ''
    }; po posledním neúspěšném pokusu distanc skončí a v dalším tahu házíš normálně.`],
    [esc(SKIP_NAME), 'Příští tah vynecháš. Do té doby bereš za koně jen základní poplatek.'],
    ['Peníze', `Na začátku ${E.fmt(st.startMoney)}, za průchod Startem ${E.fmt(
      st.startBonus
    )}. Bance prodáš majetek za plnou cenu, tréninky za polovinu. Když nemáš na placení, musíš prodávat – jinak bankrot.`],
    ['Obchod', 'Na svém tahu (i před koupí koně) můžeš ostatním nabídnout výměnu koní, peněz i propustek. Když nemáš na zaplacení, můžeš peníze sehnat i obchodem.'],
    ['Čas na tah', 'Pokud hostitel nastavil čas na tah a ten vyprší, tah propadá. Během obchodu a splácení dluhu čas stojí.'],
    [
      'Dva týmy',
      `Hostitel může v lobby zvolit hru ve dvou týmech (až ${RULES.maxTeamPlayers} lidí). Každý tým hraje jako jedna stáj – má jednu figurku, jednu kasu a společný majetek. U kostky se členové týmu střídají, kdo je offline, toho hra přeskočí. Do rozehrané týmové hry se dá přidat.`,
    ],
    [
      'Role v týmu',
      `${ROLE_ORDER
        .map((r) => `<span class="role-inl r-${r}">${roleIc(r)}</span> <b>${ROLES[r].name}</b> – ${esc(ROLES[r].desc.charAt(0).toLowerCase() + ROLES[r].desc.slice(1))}`)
        .join('<br>')}<br>Hostitel v lobby určí, jestli role rozdělí hra náhodně, nebo si je hráči vyberou sami (kdo si nevybere, dostane roli, která v týmu chybí).<br><span class="role-inl r-roll">${roleIc('roll')}</span> <b>Hráč u kostky</b> hází, kupuje a ukončuje tah. Když z nějaké role nikdo není online, rozhoduje za ni hráč u kostky. Ostatní radí palcem 👍 / 👎 – je to jen rada.`,
    ],
    [
      'Schvalování nákupu',
      `Dražší nákup, než nastavil hostitel, musí schválit pokladník. Když do ${RULES.approveMs / 1000} s neodpoví, nákup se schválí sám. Pokladník u kostky si schvaluje sám.`,
    ],
    ['Chat', 'Vedle průběhu hry si můžete psát. V týmové hře má chat kanál 🔒 jen pro tvůj tým (druhý tým ho nevidí) a 📣 pro všechny.'],
  ];
  const keys = IS_TOUCH
    ? ''
    : '<div class="keys"><span><kbd>mezerník</kbd> hodit / ukončit tah</span><span><kbd>M</kbd> zvuk</span><span><kbd>F</kbd> celá obrazovka</span><span><kbd>Esc</kbd> zavřít okno</span></div>';
  return `<h2>Jak se hraje</h2><div class="rules">${R.map(([t, d]) => `<div class="rule"><div><b>${t}</b><p>${d}</p></div></div>`).join(
    ''
  )}</div>${keys}`;
}

// ---------- potvrzovací dialog a hlášky ----------
function confirmBox(html, okLabel = 'Ano', danger = false) {
  return new Promise((res) => {
    const root = $('#confirm-root');
    root.innerHTML = `<div class="overlay top enter"><div class="modal small confirm" role="alertdialog" aria-modal="true"><p>${html}</p><div class="btn-row"><button class="btn ${
      danger ? 'danger' : ''
    }" id="cf-ok">${okLabel}</button><button class="btn secondary" id="cf-no">Zpět</button></div></div></div>`;
    const done = (v) => {
      root.innerHTML = '';
      res(v);
    };
    $('#cf-ok').onclick = () => done(true);
    $('#cf-no').onclick = () => done(false);
    $('#cf-no').focus();
  });
}

let toastTimer;
function toast(msg, kind = '') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show ' + kind;
  if (kind === 'err') sfx('error');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = kind), 3500);
}

async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    window.prompt('Zkopíruj si:', text);
  }
}

function refreshSoundButtons() {
  document.querySelectorAll('.snd').forEach((b) => (b.outerHTML = sndBtn()));
}

// ---------- ovládání ----------
const SIMPLE = new Set(['roll', 'jailPass', 'buy', 'skip', 'endTurn', 'cancelTrade', 'start']);
const MANAGE = new Set(['build', 'sell', 'sellProp']);

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-a]');
  if (!el || el.disabled) return;
  const a = el.dataset.a;
  const i = el.dataset.i !== undefined ? Number(el.dataset.i) : undefined;
  const id = el.dataset.id;
  if (a !== 'closeOverlay' && a !== 'sound') sfx('click');
  if (SIMPLE.has(a)) return act({ t: a });
  if (MANAGE.has(a)) return act({ t: a, i });
  switch (a) {
    case 'reload':
      return location.reload();
    case 'sound':
      sound.toggle();
      return refreshSoundButtons();
    case 'rules':
      return openModal({ type: 'rules' });
    case 'create':
      return createGame();
    case 'joinCode': {
      const code = cleanCode($('#h-code').value);
      if (code.length !== 5) return toast('Kód hry má 5 znaků.', 'err');
      const name = ($('#h-name').value || '').trim();
      if (name) lsSet('ds_name', name);
      return enterRoom(code);
    }
    case 'closeOverlay':
      if (e.target !== el) return;
      return dismissModal();
    case 'close':
      return dismissModal();
    case 'sq':
      return openModal({ type: 'sq', i });
    case 'manage':
      return openModal({ type: 'manage' });
    case 'trade':
      return openModal({ type: 'trade', to: null, give: emptyItems(), want: emptyItems() });
    case 'tradeTo':
      A.modal.to = id;
      return renderModal(true);
    case 'tradeBack':
      Object.assign(A.modal, { to: null, give: emptyItems(), want: emptyItems() });
      return renderModal(true);
    case 'tradeWith':
      return openModal({ type: 'trade', to: id, give: emptyItems(), want: emptyItems() });
    case 'tradeFor':
      return openModal({ type: 'trade', to: A.s.owner[i], give: emptyItems(), want: { ...emptyItems(), sq: [i] } });
    case 'tpick': {
      const side = A.modal && A.modal[el.dataset.t];
      if (!side) return;
      side.sq = side.sq.includes(i) ? side.sq.filter((x) => x !== i) : [...side.sq, i];
      return renderModal(true);
    }
    case 'tmoney': {
      const m = A.modal;
      const side = m && m[el.dataset.t];
      if (!side) return;
      const p = E.getP(A.s, el.dataset.t === 'give' ? myPid() : m.to);
      const v = Number(el.dataset.v);
      side.money = v ? Math.min(p ? p.money : 0, (side.money || 0) + v) : 0;
      return renderModal(true);
    }
    case 'fullscreen':
      return toggleFullscreen();
    case 'lock':
      return act({ t: 'lock', on: el.dataset.v === '1' });
    case 'hostEndMenu':
      return openModal({ type: 'hostEnd' });
    case 'hostEnd': {
      const v = Number(el.dataset.v);
      if (v === 0 && !(await confirmBox(`Opravdu ukončit hru hned? Vyhraje ${E.teamPlay(A.s) ? 'tým' : 'hráč'} s nejvyšším jměním.`, 'Ukončit hru', true))) return;
      const err = await act({ t: 'hostEnd', min: v });
      if (!err) {
        closeModal();
        renderModal();
      }
      return;
    }
    case 'tresClose':
      if (e.target !== el && el.classList.contains('overlay')) return;
      clearTimeout(A.tresTimer);
      $('#confirm-root').innerHTML = '';
      return;
    case 'tradeSend': {
      const m = A.modal;
      const err = await act(m.counter ? { t: 'counterTrade', give: m.give, want: m.want } : { t: 'trade', to: m.to, give: m.give, want: m.want });
      if (!err) {
        closeModal();
        toast(m.counter ? 'Protinávrh odeslán.' : 'Nabídka odeslána.');
      }
      return;
    }
    case 'counterTrade': {
      const t = A.s.trade;
      if (!t || t.to !== myPid()) return;
      const copy = (x) => ({ sq: [...x.sq], money: x.money, passes: x.passes });
      return openModal({ type: 'trade', counter: true, to: t.from, give: copy(t.want), want: copy(t.give) });
    }
    case 'showTrade':
      A.hideTrade = 0;
      closeModal();
      return renderModal(true);
    case 'showOver':
      A.hideOver = false;
      closeModal();
      return renderModal(true);
    case 'acceptTrade':
    case 'rejectTrade': {
      const err = await act({ t: a });
      if (!err) closeModal();
      return;
    }
    case 'player':
      return openModal({ type: 'player', id });
    case 'kick': {
      const p = E.person(A.s, id);
      if (!p) return;
      const hostKick = iAmHost() && id !== A.me;
      const loses = A.s.phase === 'playing' && !p.bankrupt && !E.teamPlay(A.s);
      const q = E.teamPlay(A.s)
        ? `Vyhodit ze hry: <b>${esc(p.name)}</b>? Do této hry se už nebude moct vrátit. Tým hraje dál bez něj.`
        : id === A.me
          ? 'Opravdu to chceš vzdát? Tvůj majetek se vrátí bance.'
          : hostKick
          ? `Vyhodit ze hry: <b>${esc(p.name)}</b>?${loses ? ' Majetek se vrátí bance.' : ''} Do této hry se už nebude moct vrátit.`
          : `Opravdu vyřadit ze hry: <b>${esc(p.name)}</b>? Majetek se vrátí bance.`;
      if (await confirmBox(q, hostKick ? 'Vyhodit' : 'Ano', true)) {
        closeModal();
        const err = await act({ t: 'kick', target: id });
        const canJoin = A.s && !A.s.locked && A.s.phase !== 'over';
        if (!err && hostKick) toast(`${p.name} je vyhozen(a) ze hry.${canJoin ? ' Tip: zamkni hru, ať se nevrátí pod jinou identitou.' : ''}`);
      }
      return;
    }
    case 'bankrupt':
      if (
        await confirmBox(
          E.teamPlay(A.s) ? 'Opravdu vyhlásit bankrot týmu? Tím celý tým ve hře končí a hra skončí.' : 'Opravdu vyhlásit bankrot? Tím ve hře končíš.',
          'Vyhlásit bankrot',
          true
        )
      )
        act({ t: 'bankrupt' });
      return;
    case 'chatCh':
      A.chatCh = el.dataset.v;
      drawChat();
      return void ($('#chat-in') && matchMedia('(pointer: fine)').matches && $('#chat-in').focus());
    case 'vote':
      return act({ t: 'vote', v: Number(el.dataset.v) });
    case 'approve': {
      const err = await act({ t: 'approve', ok: el.dataset.v === '1' });
      if (!err && A.modal && A.modal.type === 'approve') closeModal();
      return;
    }
    case 'cancelApprove':
      return act({ t: 'approve', ok: false });
    case 'mode':
      return act({ t: 'settings', mode: el.dataset.v });
    case 'shuffleTeams':
      return act({ t: 'teams', shuffle: true });
    case 'moveTeam':
      return act({ t: 'teams', target: id, team: el.dataset.team });
    case 'pickTeam':
      if (E.getP(A.s, A.me)) return act({ t: 'update', team: id });
      A.joinTeam = id;
      return renderLobby();
    case 'jnTeam':
      A.joinTeam = id;
      return drawMe();
    case 'pickRole': {
      const p = E.getP(A.s, A.me);
      if (p && A.s.phase === 'lobby') return act({ t: 'update', role: p.role === id ? null : id });
      A.joinRole = A.joinRole === id ? null : id;
      return renderLobby();
    }
    case 'jnRole':
      A.joinRole = A.joinRole === id ? null : id;
      return drawMe();
    case 'joinGame': {
      const name = ($('#jn-name').value || '').trim();
      if (!name) return toast('Zadej své jméno.', 'err');
      lsSet('ds_name', name);
      const err = await act({ t: 'join', name, team: A.joinTeam || undefined, role: (E.rolesPicked(A.s) && A.joinRole) || undefined });
      if (!err) toast('Jsi ve hře!');
      return;
    }
    case 'rematch':
      A.hideOver = false;
      closeModal();
      return act({ t: 'rematch' });
    case 'leaveRoom': {
      const s = A.s;
      if (s && s.phase === 'lobby' && E.getP(s, A.me)) await act({ t: 'leave' });
      else if (s && s.phase === 'playing' && E.teamPlay(s) && E.inGame(s, A.me)) {
        if (!(await confirmBox('Odejít na úvodní obrazovku? V týmu zůstáváš (dokud jsi pryč, hra tě u kostky přeskočí) a vrátit se můžeš přes stejný odkaz.', 'Odejít'))) return;
      } else if (s && s.phase === 'playing' && E.getP(s, A.me) && !E.getP(s, A.me).bankrupt) {
        if (!(await confirmBox('Odejít na úvodní obrazovku? Ve hře zůstáváš a vrátit se můžeš přes stejný odkaz.', 'Odejít'))) return;
      }
      return showHome();
    }
    case 'invite':
      return openModal({ type: 'invite' });
    case 'copyLink':
      return copyText(urlFor(A.room), 'Odkaz zkopírován.');
    case 'copyCode':
      return copyText(A.room, 'Kód hry zkopírován.');
    case 'toggleCode':
      A.showCode = !A.showCode;
      return refreshCode();
    case 'shareLink':
      return navigator.share({ title: GAME_NAME, text: 'Pojď si zahrát dostihy!', url: urlFor(A.room) }).catch(() => {});
    case 'join': {
      const name = ($('#lb-name').value || '').trim();
      if (!name) return toast('Zadej své jméno.', 'err');
      lsSet('ds_name', name);
      return act({ t: 'join', name, color: A.joinColor, team: A.joinTeam || undefined, role: (A.s && E.isTeams(A.s) && E.rolesPicked(A.s) && A.joinRole) || undefined });
    }
    case 'rename': {
      const name = ($('#lb-name').value || '').trim();
      lsSet('ds_name', name);
      const err = await act({ t: 'update', name });
      if (!err) toast('Jméno uloženo.');
      return;
    }
    case 'color':
      if (E.getP(A.s, A.me)) return act({ t: 'update', color: el.dataset.c });
      A.joinColor = el.dataset.c;
      return renderLobby();
  }
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.set) {
    settingsChange(el);
    return;
  }
  if (el.dataset.tname) {
    const t = A.s && A.s.teams && A.s.teams.find((x) => x.id === el.dataset.tname);
    const name = (el.value || '').trim();
    if (t && name && name !== t.name) act({ t: 'teams', team: t.id, name }).then((err) => err && (el.value = t.name));
    el.blur();
    return;
  }
  tradeInput(el);
});
document.addEventListener('input', (e) => {
  if (e.target.type === 'number') tradeInput(e.target);
});

// změna nastavení v lobby (hostitel); vlastní délka hry a čas na tah se před odesláním zkontrolují
function settingsChange(el) {
  const s = A.s;
  if (!s || s.phase !== 'lobby') return;
  const st = s.settings;
  const key = el.dataset.set;
  const val = (k) => $(`[data-set="${k}"]`).value;

  // Hodnota z pole „Vlastní…“. Při přepnutí výběru na „Vlastní…“ se začne tím, co platí
  // (nebo výchozí hodnotou). Neplatné číslo v právě upraveném poli se neodešle a vrátí se
  // zpět; když se mění jiné nastavení, použije se platná hodnota ze stavu.
  const custom = (inKey, selKey, range, cur, def, msg) => {
    const inp = $(`[data-set="${inKey}"]`);
    const keep = cur || def;
    if (key === selKey || !inp) return keep;
    const n = readCustom(inp, range);
    if (n !== null) return n;
    inp.value = keep;
    if (key !== inKey) return keep;
    toast(msg, 'err');
    return null;
  };
  const cm = SETTINGS_OPTIONS.customMinutes;
  const ct = SETTINGS_OPTIONS.customTurnTime;

  const limSel = val('limit');
  let limitType = 'none';
  let limitValue = 0;
  if (limSel === 'custom') {
    limitType = 'minutes';
    limitValue = custom('limitMin', 'limit', cm, st.limitType === 'minutes' ? st.limitValue : 0, CUSTOM_DEFAULT.minutes, `Délka hry musí být celý počet minut od ${cm.min} do ${cm.max}.`);
  } else if (limSel !== 'none') {
    const [t, n] = limSel.split(':');
    [limitType, limitValue] = [t, Number(n)];
  }

  const turnSel = val('turnTime');
  const turnTime =
    turnSel === 'custom'
      ? custom('turnSec', 'turnTime', ct, st.turnTime || 0, CUSTOM_DEFAULT.turnTime, `Čas na tah musí být celý počet sekund od ${ct.min} do ${ct.max}.`)
      : Number(turnSel);

  el.blur();
  if (limitValue === null || turnTime === null) return;

  // přepnutí na „Vlastní…“ (nebo zpět na nabídku) si pamatuje jen tenhle prohlížeč hostitele
  let opened = null;
  if (key === 'limit') {
    A.custom.limit = limSel === 'custom';
    if (A.custom.limit) opened = 'limitMin';
  }
  if (key === 'turnTime') {
    A.custom.turn = turnSel === 'custom';
    if (A.custom.turn) opened = 'turnSec';
  }

  const appr = $('[data-set="approval"]');
  const roles = $('[data-set="roles"]');
  act({
    t: 'settings',
    startMoney: Number(val('startMoney')),
    startBonus: Number(val('startBonus')),
    limitType,
    limitValue,
    turnTime,
    goal: Number(val('goal')),
    ...($('[data-set="jailMax"]') ? { jailMax: Number(val('jailMax')) } : {}),
    ...(appr ? { approval: Number(appr.value) } : {}),
    ...(roles ? { roles: roles.value } : {}),
  }).then((err) => {
    // přepnutí neprošlo: výběr ukáže znovu to, co ve hře opravdu platí
    if (err && opened) A.custom[opened === 'limitMin' ? 'limit' : 'turn'] = false;
    if (A.screen === 'lobby' && A.s && A.s.phase === 'lobby') renderLobby();
  });

  // po přepnutí na „Vlastní…“ ukázat pole hned a dát do něj kurzor
  if (opened && A.screen === 'lobby') {
    renderLobby();
    const inp = $(`[data-set="${opened}"]`);
    if (inp) {
      inp.focus();
      inp.select();
    }
  }
}

function tradeInput(el) {
  const m = A.modal;
  if (!m || m.type !== 'trade' || !el.dataset.t) return;
  const side = m[el.dataset.t];
  if (el.type === 'checkbox') {
    const i = Number(el.dataset.i);
    side.sq = el.checked ? [...new Set([...side.sq, i])] : side.sq.filter((x) => x !== i);
  } else if (el.dataset.f) {
    side[el.dataset.f] = Math.max(0, Math.floor(Number(el.value) || 0));
  }
  refreshTradeSum();
}

const typing = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable);

document.addEventListener('submit', (e) => {
  if (e.target.id !== 'chat-form') return;
  e.preventDefault();
  sendChat();
});
// chat se při posunutí stránky k němu označí jako přečtený
let scrollRaf = 0;
addEventListener(
  'scroll',
  () => {
    scrollRaf =
      scrollRaf ||
      requestAnimationFrame(() => {
        scrollRaf = 0;
        if (A.screen === 'game' && A.s && A.chatRead) drawChat();
      });
  },
  { passive: true }
);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if ($('#confirm-root').innerHTML) return $('#cf-no') && $('#cf-no').click();
    if (A.modal || A.autoShown) return dismissModal();
  }
  // Tab zůstává uvnitř otevřeného okna
  const top = e.key === 'Tab' && [...document.querySelectorAll('.overlay .modal')].pop();
  if (top) {
    const f = [...top.querySelectorAll('button, input, select, a[href], [tabindex="0"]')].filter((x) => !x.disabled && x.offsetWidth);
    const at = document.activeElement;
    const edge = e.shiftKey ? f[0] : f[f.length - 1];
    if (f.length && (!top.contains(at) || at === edge || (e.shiftKey && at === top))) {
      e.preventDefault();
      f[e.shiftKey ? f.length - 1 : 0].focus();
    }
    return;
  }
  if (e.key === 'Enter' && e.target.id === 'h-name') return createGame();
  if (e.key === 'Enter' && e.target.id === 'h-code') return $('[data-a="joinCode"]').click();
  if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
  // políčka a kostka nejsou <button>, Enter na nich musíme obsloužit sami
  if (e.key === 'Enter' && e.target.matches && e.target.matches('[role="button"][data-a]')) {
    e.preventDefault();
    return e.target.click();
  }
  if ((e.key === 'f' || e.key === 'F') && FS_OK) return toggleFullscreen();
  if (e.key === 'm' || e.key === 'M') {
    sound.toggle();
    refreshSoundButtons();
    toast(sound.on ? 'Zvuk zapnutý' : 'Zvuk vypnutý');
    return;
  }
  if ((e.key === ' ' || e.key === 'Enter') && A.screen === 'game' && !A.modal && !A.autoShown && !$('#confirm-root').innerHTML) {
    if (e.target.closest && e.target.closest('button, [role="button"]') && e.key === 'Enter') return;
    const b = $('#me [data-primary]');
    if (b && !b.disabled && !A.anim) {
      e.preventDefault();
      b.click();
    }
  }
});

// najetí myší na hráče zvýrazní na plánu jeho majetek
document.addEventListener('mouseover', (e) => {
  const pl = e.target.closest && e.target.closest('#players .pl');
  const pid = pl && !pl.classList.contains('out') ? pl.dataset.id : null;
  if (pid === A.focusPid) return;
  A.focusPid = pid;
  focusOwner(pid);
});

// najetí myší na koně zvýrazní celou jeho stáj
document.addEventListener('mouseover', (e) => {
  const cell = e.target.closest && e.target.closest('#board .cell');
  const i = cell ? Number(cell.dataset.i) : -1;
  if (i === A.hoverSq) return;
  A.hoverSq = i;
  A.cells.forEach((c) => c.classList.remove('grp'));
  const b = BOARD[i];
  if (b && b.type === 'horse') E.STABLE_SQ[b.stable].forEach((j) => A.cells[j] && A.cells[j].classList.add('grp'));
});

document.addEventListener('visibilitychange', () => {
  // po návratu do záložky hned ohlásit, že hostitel žije
  if (!document.hidden) hostBeat(true);
  keepAwake();
  if (!document.hidden) updateTitle();
});
