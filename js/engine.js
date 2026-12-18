// ============================================================
//  Herní logika. Nepracuje s DOM ani se sítí.
//  Stav hry je jeden JSON objekt; akce ho mění přes applyAction().
// ============================================================
import { BOARD, STABLES, RULES, CARDS, DECKS, PLAYER_COLORS, SETTINGS_OPTIONS, TEAMS, ROLES, ROLE_ORDER } from './config.js';

export const CHAT_MAX = 200; // znaků na zprávu
const CHAT_KEEP = 60; // zpráv ve stavu hry

// ---------- pomocné tabulky ----------
function indexesOf(type) {
  return BOARD.map((b, i) => (b.type === type ? i : -1)).filter((i) => i >= 0);
}
export const STABLE_SQ = STABLES.map((_, st) =>
  BOARD.map((b, i) => (b.type === 'horse' && b.stable === st ? i : -1)).filter((i) => i >= 0)
);
export const JOCKEYS = indexesOf('jockey');
export const SERVICES = indexesOf('service');
const OWNABLE = new Set(['horse', 'jockey', 'service']);
export const isOwnable = (i) => !!BOARD[i] && OWNABLE.has(BOARD[i].type);
const JAIL_POS = BOARD.findIndex((b) => b.type === 'jail');

// ---------- formátování ----------
export function fmtN(n) {
  const s = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (n < 0 ? '−' : '') + s;
}
export const fmt = (n) => fmtN(n) + ' Kč';
export const cardText = (c) => c.t.replace(/\{(\d+)\}/g, (_, n) => BOARD[+n].name);
// {p:id} = hráč, tým nebo člen týmu (barevný štítek), {u:id} = jen jméno člena týmu
const tag = (id) => `{p:${id}}`;
// Kdo právě v týmové hře jedná – applyAction ho nastaví po dobu jedné akce, aby průběh hry
// psal „Modrý tým (Petra) kupuje…“. Mimo akci je null.
let BY = null;
const pn = (id) => (BY && BY.team === id ? `${tag(id)} ({u:${BY.uid}})` : tag(id));

// ---------- ceny ----------
export const trainingCost = (i) => RULES.trainingCost[BOARD[i].stable];
export const sellValue = (i) => Math.round(trainingCost(i) * RULES.sellRate);
export const propSellValue = (i) => Math.round(BOARD[i].price * RULES.propertySellRate);

// ---------- hráči ----------
export const getP = (s, id) => s.players.find((p) => p.id === id);
export const curP = (s) => s.players[s.turn];
export const activeP = (s) => s.players.filter((p) => !p.bankrupt);
// hráči, které hostitel vyhodil – do místnosti se už nevrátí
export const isBanned = (s, id) => !!(s && s.banned && s.banned.includes(id));
// Vyhozený hráč se pozná podle uid. Anonymní identitu si ale může obnovit (smazáním dat
// prohlížeče), proto si hra pamatuje i jeho jméno a pod ním už nikoho nepustí. Úplně zavřít
// dveře jde zamčením hry (s.locked) – pak se nepřipojí nikdo nový.
function ban(s, id, name) {
  if (!s.banned) s.banned = [];
  if (!s.banned.includes(id)) s.banned.push(id);
  const k = nameKey(name || (whoP(s, id) || {}).name);
  if (!k) return;
  if (!s.bannedNames) s.bannedNames = [];
  if (!s.bannedNames.includes(k)) s.bannedNames.push(k);
}
// jméno pro porovnání: bez diakritiky, mezer a velikosti písmen („Bára“ = „bara“)
export const nameKey = (n) =>
  cleanName(n)
    .normalize('NFD')
    .replace(/[\u0300-\u036f\s]/g, '')
    .toLowerCase();
export const nameBanned = (s, n) => !!(s && s.bannedNames && s.bannedNames.includes(nameKey(n)));
const BANNED_NAME = 'Hráče s tímto jménem hostitel ze hry vyhodil. Zvol jiné jméno.';
const LOCKED = 'Hostitel hru zamkl – noví hráči se už připojit nemůžou.';

// Za jak dlouho smí ostatní vyřadit hráče, který je offline (0 = hned). ctx.offSince je
// {uid: od kdy je offline} podle hostitele; bez něj (testy) se čeká jen na offline stav.
export function offlineWait(ctx, id) {
  if (!ctx || !ctx.offSince) return 0;
  const since = ctx.offSince[id];
  if (!since) return RULES.kickGraceMs;
  return Math.max(0, since + RULES.kickGraceMs - (ctx.now || 0));
}
export const ownsStable = (s, pid, st) => STABLE_SQ[st].every((j) => s.owner[j] === pid);
export const debtOf = (s, pid) => s.debts.filter((d) => d.d === pid).reduce((x, d) => x + d.a, 0);

// ---------- týmová hra ----------
// V lobby jsou lidé v s.players (každý s polem team). Po spuštění týmové hry jsou v s.players
// dva týmy (mají peníze, figurku a majetek jako běžní hráči) a lidé jsou v s.members
// jako členové týmů s rolí. Herní pravidla tak pracují s týmy úplně stejně jako s hráči.
export const isTeams = (s) => !!s && s.mode === 'teams';
export const teamPlay = (s) => isTeams(s) && s.phase !== 'lobby' && Array.isArray(s.members);
// skuteční lidé ve hře (v týmové hře členové, jinak hráči)
export const people = (s) => (teamPlay(s) ? s.members : s.players);
export const person = (s, uid) => people(s).find((p) => p.id === uid) || null;
export const inGame = (s, uid) => !!person(s, uid) && !isBanned(s, uid);
export const memberOf = (s, uid) => (teamPlay(s) ? s.members.find((m) => m.id === uid) || null : null);
// za koho člověk hraje: v týmové hře id jeho týmu, jinak on sám
export function pidOf(s, uid) {
  if (!teamPlay(s)) return uid;
  const m = memberOf(s, uid);
  return m && !isBanned(s, uid) ? m.team : null;
}
// jméno a barva pro štítky v průběhu hry: hráč, tým i člen týmu (i po odvetě)
export const whoP = (s, id) =>
  getP(s, id) || (s.members || []).find((m) => m.id === id) || (s.teams || []).find((t) => t.id === id) || null;
export const teamMembers = (s, tid) => (s.members || []).filter((m) => m.team === tid && !isBanned(s, m.id));
const isOn = (online, id) => !online || online.has(id);

// Kdo smí v týmu dělat danou věc. Role: roll (hráč u kostky), cash, train, trade (viz ROLES).
// online = Set uid připojených lidí (bez něj se všichni berou jako online).
// Když z role není nikdo online, její práva přebírá hráč u kostky; když tým není na tahu
// nebo hráč u kostky chybí, kdokoli z týmu.
export function roleError(s, uid, role, online) {
  if (!teamPlay(s)) return null;
  const m = memberOf(s, uid);
  if (!m || isBanned(s, uid)) return 'Nejsi ve hře.';
  const t = getP(s, m.team);
  if (!t || t.bankrupt) return 'Tvůj tým už není ve hře.';
  const onTurn = s.phase === 'playing' && curP(s).id === t.id;
  const roller = onTurn ? memberOf(s, s.roller) : null;
  const rollerHere = !!roller && !isBanned(s, roller.id) && isOn(online, roller.id);
  if (role === 'roll') {
    if (!onTurn) return 'Tvůj tým není na tahu.';
    if (rollerHere && roller.id !== uid) return `U kostky je teď ${roller.name}.`;
    return null;
  }
  if (m.role === role) return null;
  const R = ROLES[role];
  const holders = teamMembers(s, t.id).filter((x) => x.role === role && isOn(online, x.id));
  if (holders.length) return `To má na starosti ${holders.length > 1 ? R.many : R.name.toLowerCase()}: ${holders.map((x) => x.name).join(', ')}.`;
  if (rollerHere && roller.id !== uid) return `${R.name} není online – rozhoduje hráč u kostky (${roller.name}).`;
  return null;
}

// pořadí, v jakém tým přijde ke kostce (od příštího hráče; offline hráče hra při střídání přeskočí)
export function rollQueue(s, tid) {
  const list = teamMembers(s, tid);
  const t = getP(s, tid);
  const k = list.findIndex((m) => m.id === (t && t.lastRoller));
  return list.map((_, n) => list[(k + 1 + n) % list.length]);
}

function pickRoller(s, team, online) {
  const list = teamMembers(s, team.id);
  if (!list.length) {
    s.roller = null;
    return;
  }
  const k = list.findIndex((m) => m.id === team.lastRoller);
  let pick = null;
  for (let n = 1; n <= list.length && !pick; n++) {
    const c = list[(k + n) % list.length];
    if (isOn(online, c.id)) pick = c;
  }
  if (!pick) pick = list[(k + 1) % list.length];
  team.lastRoller = pick.id;
  s.roller = pick.id;
}

// O čem tým právě hlasuje palcem (rada pro toho, kdo rozhoduje). null = o ničem.
export function voteTopic(s, tid) {
  if (!teamPlay(s) || s.phase !== 'playing') return null;
  if (s.trade && s.trade.to === tid) return { key: `trade:${s.trade.id}`, kind: 'trade' };
  if (curP(s).id !== tid || s.debts.length || s.trade) return null;
  if (s.approval) return { key: `buy:${s.turnNo}:${s.approval.i}`, kind: 'buy', i: s.approval.i };
  if (s.stage === 'buy') return { key: `buy:${s.turnNo}:${s.buySq}`, kind: 'buy', i: s.buySq };
  const i = s.landSq;
  if (s.stage === 'done' && i !== null && i !== undefined && s.owner[i] === tid && BOARD[i].type === 'horse' && ownsStable(s, tid, BOARD[i].stable) && s.level[i] < 5)
    return { key: `train:${s.turnNo}:${i}:${s.level[i]}`, kind: 'train', i };
  return null;
}

// hlasy k aktuálnímu tématu: { up: [uid], down: [uid] }
export function voteTally(s, tid) {
  const topic = voteTopic(s, tid);
  const v = topic && s.votes && s.votes[tid] && s.votes[tid].key === topic.key ? s.votes[tid].v : {};
  const ids = Object.keys(v).filter((id) => !isBanned(s, id));
  return { up: ids.filter((id) => v[id] > 0), down: ids.filter((id) => v[id] < 0) };
}

// musí nákup schválit pokladník? (jen když je dražší než limit a nějaký jiný pokladník je online)
export function needsApproval(s, uid, price, online) {
  const limit = s.settings.approval || 0;
  if (!teamPlay(s) || !limit || price <= limit) return false;
  const m = memberOf(s, uid);
  if (!m || m.role === 'cash') return false;
  return teamMembers(s, m.team).some((x) => x.role === 'cash' && x.id !== uid && isOn(online, x.id));
}

function newTeam(t) {
  return { ...newPlayer(t.id, t.name, t.color), isTeam: true, lastRoller: null };
}

// tým s menším počtem lidí (při shodě první)
function smallerTeam(s, list) {
  const n = (id) => list.filter((p) => p.team === id).length;
  return s.teams.reduce((a, t) => (n(t.id) < n(a.id) ? t : a), s.teams[0]).id;
}

export function netWorth(s, pid) {
  const p = getP(s, pid);
  let w = p.money;
  for (let i = 0; i < 40; i++) {
    if (s.owner[i] !== pid) continue;
    w += BOARD[i].price;
    if (s.level[i]) w += s.level[i] * trainingCost(i);
  }
  return w;
}

// kolik peněz může hráč nejvýš sehnat (prodej tréninků a majetku bance)
export function liquidation(s, pid) {
  const p = getP(s, pid);
  let w = p.money;
  for (let i = 0; i < 40; i++) {
    if (s.owner[i] !== pid) continue;
    if (s.level[i]) w += s.level[i] * sellValue(i);
    w += propSellValue(i);
  }
  return w;
}

export function rentFor(s, i, diceTotal, opts = {}) {
  const b = BOARD[i];
  const owner = s.owner[i];
  if (!owner || s.mortgaged[i]) return 0;
  if (b.type === 'horse') {
    // majitel, který vynechává tah, bere jen základní poplatek (bez tréninků)
    const lv = getP(s, owner).skip > 0 ? 0 : s.level[i];
    if (lv > 0) return b.rent[lv];
    return ownsStable(s, owner, b.stable) ? b.rent[0] * 2 : b.rent[0];
  }
  if (b.type === 'jockey') {
    const n = JOCKEYS.filter((j) => s.owner[j] === owner).length;
    return RULES.jockeyRent[n] * (opts.double ? 2 : 1);
  }
  if (b.type === 'service') {
    const n = SERVICES.filter((j) => s.owner[j] === owner).length;
    return diceTotal * (opts.serviceMult || RULES.serviceMult[n]);
  }
  return 0;
}

// ---------- nový stav ----------
function newPlayer(id, name, color) {
  return { id, name, color, money: 0, pos: 0, jail: false, skip: 0, bankrupt: false, passes: [] };
}

function cleanName(n) {
  return String(n || '')
    .replace(/[\u0000-\u001f{}<>]/g, '')
    .trim()
    .slice(0, 16);
}

export function newRoom(hostId, hostName, color) {
  const s = {
    v: 1,
    phase: 'lobby', // lobby | playing | over
    hostId,
    settings: { startMoney: RULES.startMoney, startBonus: RULES.startBonus, limitType: 'none', limitValue: 0, turnTime: 0, goal: 0, approval: 4000, roles: 'random', jailMax: 0 },
    mode: 'solo', // solo (každý sám) | teams (dva týmy)
    teams: TEAMS.map((t) => ({ ...t })),
    players: [],
    // jen týmová hra:
    roller: null, // kdo z týmu na tahu je u kostky
    turnNo: 0, // pořadové číslo tahu (pro hlasování)
    votes: {}, // {idTýmu: {key, v: {uid: 1 | -1}}}
    chat: [], // [{n, at, u: uid, ch: 'all' | idTýmu, x: text}] – posledních CHAT_KEEP zpráv
    chatSeq: 0,
    approval: null, // nákup čekající na pokladníka {i, price, by, team, at}
    denied: null, // pole, jehož nákup pokladník v tomto tahu zamítl
    turn: 0,
    round: 1,
    stage: 'roll', // roll | buy | done
    owner: Array(40).fill(null),
    level: Array(40).fill(0), // 0–4 tréninky, 5 = Velká cena
    mortgaged: Array(40).fill(false),
    decks: {},
    dice: [],
    buySq: null,
    landSq: null, // vlastní kůň, na kterém hráč v tomto tahu zastavil (jen tam smí koupit tréninky)
    debts: [], // {d: dlužník, c: věřitel|null (banka), a: částka}
    trade: null,
    tradeSeq: 0,
    tradeLast: null, // výsledek posledního obchodu {id, from, to, r: ok|no|cancel|timeout, give, want}
    turnAt: null, // kdy začal tah (pro čas na tah)
    pauseAt: null, // od kdy čas na tah stojí (obchod nebo dluh)
    endAt: null, // kdy hru ukončí hostitel (naplánovaný konec)
    endWhy: null,
    events: [],
    evSeq: 0,
    log: [],
    logSeq: 0,
    lastCard: null,
    startedAt: null,
    ranking: null,
    out: [],
    banned: [],
    bannedNames: [], // jména vyhozených (bez diakritiky a velikosti písmen)
    locked: false, // zamčená hra nepřijímá nové hráče
  };
  s.players.push(newPlayer(hostId, cleanName(hostName) || 'Hostitel', pickColor(s, color)));
  return s;
}

function pickColor(s, wanted) {
  const used = new Set(s.players.map((p) => p.color));
  if (PLAYER_COLORS.some((c) => c.hex === wanted) && !used.has(wanted)) return wanted;
  return (PLAYER_COLORS.find((c) => !used.has(c.hex)) || PLAYER_COLORS[0]).hex;
}

// ---------- interní pomocníci ----------
function log(s, m) {
  s.log.push({ i: ++s.logSeq, m });
  if (s.log.length > 150) s.log.splice(0, s.log.length - 150);
}

// odebraný hráč už není v s.players, tak jeho jméno v průběhu hry zapíšeme natvrdo
function removePlayer(s, id) {
  const p = getP(s, id);
  if (!p) return;
  nameInLog(s, id, p.name);
  s.players = s.players.filter((q) => q.id !== id);
}

function nameInLog(s, id, name) {
  for (const t of [tag(id), `{u:${id}}`]) for (const e of s.log) if (e.m.includes(t)) e.m = e.m.split(t).join(name);
}

// události pro animaci (kostky, pohyb, karta) – každá akce má vlastní sadu
function ev(s, e) {
  if (!s._ev) {
    s._ev = true;
    s.events = [];
    s.evSeq++;
  }
  s.events.push(e);
}

function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const rollDie = (ctx) => 1 + Math.floor(ctx.rng() * 6);

// padne-li 6, hází se znovu a hody se sčítají; dvě šestky po sobě = distanc
function rollSeq(ctx) {
  const dice = [];
  while (dice.length < 2) {
    const d = rollDie(ctx);
    dice.push(d);
    if (d !== 6) break;
  }
  return dice;
}

function charge(s, payer, amount, creditor) {
  if (amount <= 0) return;
  if (creditor && getP(s, creditor).bankrupt) creditor = null;
  const p = getP(s, payer);
  if (p.money >= amount && !s.debts.some((d) => d.d === payer)) {
    p.money -= amount;
    if (creditor) getP(s, creditor).money += amount;
  } else {
    s.debts.push({ d: payer, c: creditor, a: amount });
    log(s, `${pn(payer)} nemá na zaplacení ${fmt(amount)} → ${creditor ? pn(creditor) : 'bance'}. Musí sehnat peníze.`);
  }
}

function settleDebts(s) {
  let changed = true;
  while (changed && s.debts.length) {
    changed = false;
    const blocked = new Set();
    s.debts = s.debts.filter((d) => {
      if (blocked.has(d.d)) return true;
      const p = getP(s, d.d);
      if (!p || p.bankrupt) {
        changed = true;
        return false;
      }
      if (p.money >= d.a) {
        p.money -= d.a;
        const c = d.c && getP(s, d.c);
        if (c && !c.bankrupt) c.money += d.a;
        log(s, `${pn(d.d)} splácí dluh ${fmt(d.a)}.`);
        changed = true;
        return false;
      }
      blocked.add(d.d);
      return true;
    });
  }
}

function sendToJail(s, p) {
  p.pos = JAIL_POS;
  p.jail = true;
  p.jailTries = 0;
  ev(s, { k: 'jump', pid: p.id, to: JAIL_POS });
}

function move(s, p, steps, ctx, opts) {
  const from = p.pos;
  if (steps > 0 && from + steps >= 40) {
    p.money += s.settings.startBonus;
    log(s, `${pn(p.id)} projíždí Startem a dostává ${fmt(s.settings.startBonus)}.`);
  }
  p.pos = (((from + steps) % 40) + 40) % 40;
  if (steps) ev(s, { k: 'walk', pid: p.id, from, steps });
  land(s, p, ctx, opts || {});
}

function moveTo(s, p, target, ctx, opts) {
  move(s, p, (target - p.pos + 40) % 40, ctx, opts);
}

function land(s, p, ctx, opts) {
  const i = p.pos;
  const b = BOARD[i];
  if (OWNABLE.has(b.type)) {
    const o = s.owner[i];
    if (!o) {
      s.buySq = i;
      s.stage = 'buy';
      return;
    }
    if (o === p.id) {
      if (b.type === 'horse') s.landSq = i;
      return;
    }
    const total = s.dice.reduce((x, y) => x + y, 0);
    const amt = rentFor(s, i, total, opts);
    if (amt > 0) {
      log(s, `${pn(p.id)} platí ${fmt(amt)} za ${b.name} → ${pn(o)}.`);
      charge(s, p.id, amt, o);
    }
    return;
  }
  if (b.type === 'card') return drawCard(s, p, b.deck, ctx);
  if (b.type === 'jail') {
    log(s, `${pn(p.id)} zastavuje na poli ${b.name} a dostává distanc!`);
    sendToJail(s, p);
    return;
  }
  if (b.type === 'tax') {
    log(s, `${pn(p.id)} platí ${b.acc} ${fmt(b.amount)}.`);
    charge(s, p.id, b.amount, null);
    return;
  }
  if (b.type === 'skip') {
    p.skip = 1;
    log(s, `${pn(p.id)}: ${b.name} – příští tah se vynechává. Do té doby jen základní poplatky za koně.`);
  }
}

// Balíček si pamatuje jen to, které karty v něm zbývají (ne pořadí).
// Karta se losuje až při tažení, takže pořadí nejde ze stavu hry vyčíst.
function refillDeck(s, deck) {
  const held = new Set(s.players.flatMap((pl) => pl.passes.filter((x) => x.deck === deck).map((x) => x.id)));
  s.decks[deck] = CARDS[deck].map((_, i) => i).filter((i) => !held.has(i));
}

function drawCard(s, p, deck, ctx) {
  if (!s.decks[deck] || !s.decks[deck].length) refillDeck(s, deck);
  const pile = s.decks[deck];
  if (!pile.length) return;
  const id = pile.splice(Math.floor(ctx.rng() * pile.length), 1)[0];
  const c = CARDS[deck][id];
  s.lastCard = { deck, id, pid: p.id };
  ev(s, { k: 'card', deck, id, pid: p.id });
  log(s, `${pn(p.id)} – ${DECKS[deck].name}: „${cardText(c)}“`);
  applyCard(s, p, c, deck, id, ctx);
}

function applyCard(s, p, c, deck, id, ctx) {
  const others = activeP(s).filter((q) => q.id !== p.id);
  switch (c.e) {
    case 'money':
      if (c.a >= 0) p.money += c.a;
      else charge(s, p.id, -c.a, null);
      break;
    case 'collectEach':
      for (const q of others) charge(s, q.id, c.a, p.id);
      break;
    case 'payEach':
      for (const q of others) charge(s, p.id, c.a, q.id);
      break;
    case 'repairs': {
      let t = 0;
      let g = 0;
      s.owner.forEach((o, i) => {
        if (o === p.id && s.level[i]) {
          if (s.level[i] === 5) g++;
          else t += s.level[i];
        }
      });
      const amt = t * c.tr + g * c.vc;
      if (amt) {
        log(s, `${pn(p.id)} platí ${fmt(amt)} (tréninky: ${t}, Velké ceny: ${g}).`);
        charge(s, p.id, amt, null);
      } else log(s, `${pn(p.id)} nemá žádné tréninky – nic neplatí.`);
      break;
    }
    case 'perHorse': {
      const n = s.owner.filter((o, i) => o === p.id && BOARD[i].type === 'horse').length;
      if (n) {
        log(s, `${pn(p.id)} platí ${fmt(n * c.a)} (koně: ${n}).`);
        charge(s, p.id, n * c.a, null);
      } else log(s, `${pn(p.id)} nemá žádné koně – nic neplatí.`);
      break;
    }
    case 'moveTo':
      moveTo(s, p, c.to, ctx, {});
      break;
    case 'moveBy':
      move(s, p, c.n, ctx, {});
      break;
    case 'jail':
      sendToJail(s, p);
      break;
    case 'nearest': {
      const list = c.kind === 'jockey' ? JOCKEYS : SERVICES;
      const target = list.find((i) => i > p.pos) ?? list[0];
      moveTo(s, p, target, ctx, c.kind === 'jockey' ? { double: true } : { serviceMult: RULES.cardServiceMult });
      break;
    }
    case 'pass':
      p.passes.push({ deck, id });
      break;
  }
}

function moveByDice(s, p, dice, ctx) {
  s.dice = dice;
  s.landSq = null;
  ev(s, { k: 'dice', pid: p.id, v: dice });
  s.stage = 'done';
  if (dice.length === 2 && dice.every((d) => d === 6)) {
    log(s, `${pn(p.id)} hází dvě šestky po sobě a dostává distanc!`);
    sendToJail(s, p);
    return;
  }
  const total = dice.reduce((x, y) => x + y, 0);
  log(s, `${pn(p.id)} hází ${dice.join(' + ')}${dice.length > 1 ? ` = ${total}` : ''}.`);
  move(s, p, total, ctx, {});
}

// při hodu šestky distanc končí a hráč táhne podle nového hodu
function jailRoll(s, p, ctx) {
  const d = rollDie(ctx);
  s.dice = [d];
  ev(s, { k: 'dice', pid: p.id, v: [d] });
  if (d === 6) {
    p.jail = false;
    p.jailTries = 0;
    log(s, `${pn(p.id)} hází šestku. Distanc končí a hráč hází znovu.`);
    moveByDice(s, p, rollSeq(ctx), ctx);
    return;
  }
  s.stage = 'done';
  // nejvýš daný počet kol v distancu (nastavení hry): pak distanc skončí sám
  const max = s.settings.jailMax || 0;
  p.jailTries = (p.jailTries || 0) + 1;
  if (max && p.jailTries >= max) {
    p.jail = false;
    p.jailTries = 0;
    log(s, `${pn(p.id)} hází ${d}. Po ${max} ${max === 1 ? 'kole' : 'kolech'} v distancu distanc končí – v dalším tahu hází normálně.`);
    return;
  }
  log(s, `${pn(p.id)} hází ${d}. Distanc pokračuje${max ? ` (kolo ${p.jailTries} z ${max})` : ''}.`);
}

function nextTurn(s, ctx) {
  const n = s.players.length;
  const st = s.settings;
  let i = s.turn;
  for (let guard = 0; guard < n * 3; guard++) {
    i = (i + 1) % n;
    if (i === 0) {
      s.round++;
      const over =
        (st.limitType === 'rounds' && s.round > st.limitValue) ||
        (st.limitType === 'minutes' && ctx.now - s.startedAt >= st.limitValue * 60000);
      if (over) return endGame(s, 'limit');
    }
    const p = s.players[i];
    if (p.bankrupt) continue;
    if (p.skip > 0) {
      p.skip--;
      log(s, `${pn(p.id)} vynechává tah.`);
      continue;
    }
    break;
  }
  s.turn = i;
  s.stage = 'roll';
  s.dice = [];
  s.buySq = null;
  s.landSq = null;
  s.turnAt = ctx.now;
  s.pauseAt = null;
  s.tradeLast = null;
  s.turnNo = (s.turnNo || 0) + 1;
  s.approval = null;
  s.denied = null;
  s.votes = {};
  if (teamPlay(s)) {
    pickRoller(s, s.players[i], ctx.online);
    log(s, `Na tahu je ${tag(s.players[i].id)}${s.roller ? `, u kostky ${tag(s.roller)}` : ''}.`);
  } else log(s, `Na tahu je ${tag(s.players[i].id)}.`);
}

function endGame(s, why) {
  s.phase = 'over';
  s.endWhy = why;
  s.endAt = null;
  s.pauseAt = null;
  s.trade = null;
  s.debts = [];
  s.approval = null;
  const alive = activeP(s)
    .map((p) => ({ id: p.id, worth: netWorth(s, p.id) }))
    .sort((a, b) => b.worth - a.worth);
  const dead = [...s.out].reverse().map((id) => ({ id, worth: 0 }));
  s.ranking = [...alive, ...dead];
  if (!alive.length) return;
  if (why !== 'last') log(s, `Konec hry! Vítězí ${tag(alive[0].id)} s jměním ${fmt(alive[0].worth)}.`);
  else log(s, `Vítězem je ${tag(alive[0].id)}!`);
}

function goBankrupt(s, pid, creditor, ctx) {
  const p = getP(s, pid);
  if (creditor && getP(s, creditor).bankrupt) creditor = null;
  const c = creditor ? getP(s, creditor) : null;
  let cash = p.money;
  for (let i = 0; i < 40; i++) {
    if (s.owner[i] !== pid) continue;
    if (s.level[i]) cash += s.level[i] * sellValue(i);
    s.level[i] = 0;
    if (c) s.owner[i] = c.id;
    else {
      s.owner[i] = null;
      s.mortgaged[i] = false;
    }
  }
  p.money = 0;
  if (c) {
    c.money += cash;
    c.passes.push(...p.passes);
  }
  p.passes = [];
  p.bankrupt = true;
  p.jail = false;
  p.skip = 0;
  s.out.push(pid);
  s.debts = s.debts.filter((d) => d.d !== pid);
  for (const d of s.debts) if (d.c === pid) d.c = null;
  if (s.trade && (s.trade.from === pid || s.trade.to === pid)) s.trade = null;
  if (s.approval && s.approval.team === pid) s.approval = null;
  log(s, c ? `Bankrot: ${tag(pid)} končí, majetek přebírá ${tag(c.id)}.` : `Bankrot: ${tag(pid)} končí, majetek se vrací bance.`);
  if (activeP(s).length <= 1) return endGame(s, 'last');
  if (curP(s).id === pid) nextTurn(s, ctx);
}

// ---------- validace (používá ji i UI) ----------
function turnErr(s, id) {
  if (s.phase !== 'playing') return 'Hra neběží.';
  const p = getP(s, id);
  if (!p || p.bankrupt) return 'Nejsi ve hře.';
  if (curP(s).id !== id) return 'Nejsi na tahu.';
  if (s.debts.length) return 'Nejdřív se musí splatit dluhy.';
  if (s.trade) return 'Nejdřív vyřeš rozjednaný obchod.';
  if (s.approval) return 'Čeká se, až pokladník schválí nákup.';
  return null;
}

// kind: 'raise' (prodej tréninku nebo majetku bance) | 'spend' (nákup tréninku)
export function manageError(s, pid, kind) {
  if (s.phase !== 'playing') return 'Hra neběží.';
  const p = getP(s, pid);
  if (!p || p.bankrupt) return 'Nejsi ve hře.';
  if (s.debts.length) {
    if (!s.debts.some((d) => d.d === pid)) return 'Čeká se na splacení dluhu.';
    return kind === 'spend' ? 'Nejdřív splať dluh.' : null;
  }
  if (curP(s).id !== pid) return teamPlay(s) ? 'Majetek tým spravuje jen na svém tahu.' : 'Majetek můžeš spravovat jen na svém tahu.';
  if (s.trade) return 'Probíhá obchod.';
  if (s.approval) return 'Čeká se, až pokladník schválí nákup.';
  return null;
}

export function buildError(s, pid, i) {
  const e = manageError(s, pid, 'spend');
  if (e) return e;
  const b = BOARD[i];
  if (!b || b.type !== 'horse') return 'Trénovat lze jen koně.';
  if (s.owner[i] !== pid) return 'Kůň ti nepatří.';
  if (!ownsStable(s, pid, b.stable)) return 'Musíš vlastnit celou stáj.';
  if (s.landSq !== i || s.stage !== 'done') return 'Tréninky koupíš, jen když na tohoto koně v tahu stoupneš.';
  if (s.level[i] >= 5) return 'Kůň už má Velkou cenu.';
  if (getP(s, pid).money < trainingCost(i)) return 'Nemáš dost peněz.';
  return null;
}

export function sellError(s, pid, i) {
  const e = manageError(s, pid, 'raise');
  if (e) return e;
  const b = BOARD[i];
  if (!b || b.type !== 'horse' || s.owner[i] !== pid) return 'Kůň ti nepatří.';
  if (s.level[i] <= 0) return 'Kůň nemá žádný trénink.';
  return null;
}

// prodej koně / žokeje / služby zpět bance za plnou cenu (stáj s tréninky nejde rozdělit)
export function sellPropError(s, pid, i) {
  const e = manageError(s, pid, 'raise');
  if (e) return e;
  if (!isOwnable(i) || s.owner[i] !== pid) return 'Nepatří ti.';
  if (tradeBlocked(s, i)) return 'Nejdřív prodej tréninky v celé stáji.';
  return null;
}

export const tradeBlocked = (s, i) =>
  BOARD[i].type === 'horse' && STABLE_SQ[BOARD[i].stable].some((j) => s.level[j] > 0);

export function itemsError(s, owner, it) {
  const p = getP(s, owner);
  for (const i of it.sq) {
    if (!isOwnable(i) || s.owner[i] !== owner) return 'Nabízený majetek už nepatří původnímu majiteli.';
    if (tradeBlocked(s, i)) return `${BOARD[i].name}: ve stáji jsou tréninky, nejdřív je prodej.`;
  }
  if (!Number.isInteger(it.money) || it.money < 0) return 'Neplatná částka.';
  if (p.money < it.money) return `${p.name} nemá tolik peněz.`;
  if (it.passes > p.passes.length) return 'Neplatný počet propustek.';
  return null;
}

function cleanItems(x) {
  x = x || {};
  return {
    sq: [...new Set((Array.isArray(x.sq) ? x.sq : []).filter((i) => Number.isInteger(i) && isOwnable(i)))],
    money: Math.max(0, Math.floor(Number(x.money) || 0)),
    passes: Math.max(0, Math.floor(Number(x.passes) || 0)),
  };
}

// čas na tah stojí, dokud se čeká na obchod nebo na splacení dluhu
export const isPaused = (s) => !!s.trade || s.debts.length > 0 || !!s.approval;

// kolik ms zbývá na tah (null = bez limitu)
export function turnLeft(s, now) {
  const t = s.settings && s.settings.turnTime;
  if (!t || s.phase !== 'playing' || !s.turnAt) return null;
  return s.turnAt + t * 1000 - (s.pauseAt || now);
}

// Obchod nabízí hráč na tahu – kdykoli během tahu, i před koupí koně.
// Když někdo dluží, smí obchod nabídnout jen dlužník (sehnat peníze může i výměnou).
export function tradeError(s, id) {
  if (s.phase !== 'playing') return 'Hra neběží.';
  const p = getP(s, id);
  if (!p || p.bankrupt) return 'Nejsi ve hře.';
  if (s.trade) return s.trade.from === id ? 'Už čekáš na odpověď na jinou nabídku.' : 'Právě probíhá jiný obchod.';
  if (s.debts.length) return s.debts.some((d) => d.d === id) ? null : 'Čeká se na splacení dluhu.';
  if (curP(s).id !== id) return teamPlay(s) ? 'Obchod tým nabízí na svém tahu (nebo když dluží).' : 'Obchod můžeš nabídnout na svém tahu (nebo když dlužíš).';
  if (s.approval) return 'Čeká se, až pokladník schválí nákup.';
  return null;
}

// popis položek obchodu do průběhu hry
function itemsText(it) {
  const parts = it.sq.map((i) => BOARD[i].name);
  if (it.money) parts.push(fmt(it.money));
  if (it.passes) parts.push(`propustka ×${it.passes}`);
  return parts.length ? parts.join(', ') : 'nic';
}

const sqIndex = (a) => (Number.isInteger(a.i) && a.i >= 0 && a.i < 40 ? a.i : -1);

// uid = kdo o nákup žádal (v týmové hře, kvůli zápisu do průběhu hry)
function finishBuy(s, id, i, uid) {
  const prev = BY;
  if (uid) BY = { team: id, uid };
  try {
    buyNow(s, id, i);
  } finally {
    BY = prev;
  }
}

function buyNow(s, id, i) {
  const p = getP(s, id);
  const price = BOARD[i].price;
  if (s.buySq !== i || s.stage !== 'buy' || s.owner[i] || p.money < price) {
    log(s, `${pn(id)} nakonec ${BOARD[i].name} nekupuje.`);
    return;
  }
  p.money -= price;
  s.owner[i] = id;
  s.buySq = null;
  s.stage = 'done';
  log(s, `${pn(id)} kupuje ${BOARD[i].name} za ${fmt(price)}.`);
}

// spuštění týmové hry: z hráčů lobby se stanou členové týmů s rolemi, v s.players budou týmy
function startTeams(s, ctx) {
  if (!s.teams) s.teams = TEAMS.map((t) => ({ ...t }));
  const ppl = s.players.filter((p) => !isBanned(s, p.id));
  const placed = [];
  for (const p of ppl) {
    if (!s.teams.some((t) => t.id === p.team)) p.team = smallerTeam(s, placed);
    placed.push(p);
  }
  const empty = s.teams.find((t) => !ppl.some((p) => p.team === t.id));
  if (empty) return `${empty.name} nemá žádného hráče.`;
  if (ppl.length > RULES.maxTeamPlayers) return `V týmech může hrát nejvýš ${RULES.maxTeamPlayers} hráčů.`;
  shuffle(ppl, ctx.rng); // náhodné pořadí u kostky i rozdělení rolí
  const pick = rolesPicked(s);
  const members = [];
  for (const t of s.teams) {
    const list = ppl.filter((p) => p.team === t.id);
    if (!pick) {
      list.forEach((p, k) => members.push({ id: p.id, name: p.name, team: t.id, color: t.color, pc: p.color, role: ROLE_ORDER[k % ROLE_ORDER.length] }));
      continue;
    }
    // hráči si role vybrali sami; kdo si nevybral, dostane roli, kterou má v týmu nejmíň lidí
    const mine = [];
    for (const p of list) if (own(ROLES, p.role)) mine.push({ id: p.id, name: p.name, team: t.id, color: t.color, pc: p.color, role: p.role });
    for (const p of list) if (!own(ROLES, p.role)) mine.push({ id: p.id, name: p.name, team: t.id, color: t.color, pc: p.color, role: leastRole(mine) });
    members.push(...mine);
  }
  s.members = shuffle(members, ctx.rng); // pořadí u kostky nezávislé na rolích
  s.players = s.teams.map(newTeam);
  return null;
}

// rozdělují se role podle volby hráčů (jinak je rozdělí hra sama)
export const rolesPicked = (s) => !!s && !!s.settings && s.settings.roles === 'pick';
// role, kterou mezi danými členy má nejmíň lidí (při shodě podle ROLE_ORDER)
function leastRole(list) {
  const count = (r) => list.filter((m) => m.role === r).length;
  return ROLE_ORDER.reduce((x, y) => (count(y) < count(x) ? y : x));
}

// do rozehrané týmové hry se dá přidat – nový člověk jde do menšího týmu (nebo do zvoleného)
function lateJoin(s, id, a) {
  if (s.phase !== 'playing') return 'Hra už skončila.';
  if (memberOf(s, id)) return null;
  if (s.locked) return LOCKED;
  const all = s.members.filter((m) => !isBanned(s, m.id));
  if (all.length >= RULES.maxTeamPlayers) return `Hra je plná (max. ${RULES.maxTeamPlayers} hráčů).`;
  const name = cleanName(a.name);
  if (!name) return 'Zadej jméno.';
  if (nameBanned(s, name)) return BANNED_NAME;
  if (s.members.some((m) => m.name.toLowerCase() === name.toLowerCase())) return 'Toto jméno už někdo má.';
  const alive = s.players.filter((t) => !t.bankrupt);
  if (!alive.length) return 'Hra už skončila.';
  const n = (tid) => all.filter((m) => m.team === tid).length;
  const t = alive.find((x) => x.id === a.team) || alive.reduce((x, y) => (n(y.id) < n(x.id) ? y : x));
  const role = rolesPicked(s) && own(ROLES, a.role) ? a.role : leastRole(all.filter((m) => m.team === t.id));
  s.members.push({ id, name, team: t.id, color: t.color, pc: t.color, role });
  log(s, `${tag(id)} se přidává do týmu ${tag(t.id)} (${ROLES[role].name.toLowerCase()}).`);
  return null;
}

// týmová hra: vyhodit člena může jen hostitel; tým bez lidí prohrává
function kickMember(s, id, a, ctx) {
  if (id !== s.hostId) return 'Hráče může vyhodit jen hostitel.';
  const t = memberOf(s, a.target);
  if (!t) return 'Hráč už není ve hře.';
  if (a.target === id) return 'Sám sebe vyhodit nemůžeš – stačí odejít, hra tě při střídání přeskočí.';
  if (isBanned(s, t.id)) return null;
  ban(s, t.id);
  log(s, `Hostitel vyhodil ze hry: ${tag(t.id)}.`);
  if (s.phase !== 'playing') return null;
  if (s.approval && s.approval.by === t.id) s.approval = null;
  const team = getP(s, t.team);
  if (!team.bankrupt && !teamMembers(s, team.id).length) {
    log(s, `${tag(team.id)} už nemá žádného hráče.`);
    goBankrupt(s, team.id, null, ctx);
  } else if (s.roller === t.id) {
    pickRoller(s, team, ctx.online);
    log(s, `U kostky je teď ${tag(s.roller)}.`);
  }
  return null;
}

// ---------- akce ----------
const ACTIONS = {
  // prázdná akce – nový hostitel ji pošle po převzetí, aby se zapsal do stavu
  // (cizí člověk s kódem hry by jí jinak mohl hru donekonečna udržovat naživu)
  ping(s, id) {
    return person(s, id) ? null : 'Nejsi ve hře.';
  },

  // hlídání času – posílá ho hostitel, když vyprší čas na tah nebo hostitelem určený konec hry
  tick(s, id, a, ctx) {
    if (s.phase !== 'playing') return 'Hra neběží.';
    if (!inGame(s, id)) return 'Nejsi ve hře.';
    if (s.endAt && ctx.now >= s.endAt) {
      log(s, 'Vypršel čas, který hostitel určil do konce hry.');
      endGame(s, 'host');
      return null;
    }
    // pokladník nereagoval → nákup se schválí sám
    if (s.approval && ctx.now - s.approval.at >= RULES.approveMs) {
      const ap = s.approval;
      s.approval = null;
      log(s, `Pokladník neodpověděl – nákup ${BOARD[ap.i].name} se schvaluje automaticky.`);
      finishBuy(s, ap.team, ap.i, ap.by);
      return null;
    }
    const left = turnLeft(s, ctx.now);
    if (left !== null && left <= 0 && !isPaused(s)) {
      const p = curP(s);
      const who = teamPlay(s) && s.roller ? `${tag(p.id)} ({u:${s.roller}})` : tag(p.id);
      log(s, `${who} nestihl(a) tah – čas vypršel.`);
      if (s.stage === 'buy') log(s, `${tag(p.id)} nekupuje ${BOARD[s.buySq].name}.`);
      nextTurn(s, ctx);
      return null;
    }
    return 'Ještě není čas.';
  },

  // hostitel ukončí hru hned (min = 0), za několik minut, nebo plánovaný konec zruší (min = -1)
  hostEnd(s, id, a, ctx) {
    if (s.phase !== 'playing') return 'Hra neběží.';
    if (id !== s.hostId) return 'Hru může ukončit jen hostitel.';
    const m = Number(a.min);
    if (m === 0) {
      log(s, 'Hostitel ukončil hru.');
      endGame(s, 'host');
      return null;
    }
    if (m === -1) {
      if (!s.endAt) return 'Konec hry není naplánovaný.';
      s.endAt = null;
      log(s, 'Hostitel zrušil plánovaný konec hry.');
      return null;
    }
    if (!SETTINGS_OPTIONS.endIn.includes(m)) return 'Neplatný čas.';
    s.endAt = ctx.now + m * 60000;
    log(s, `Hostitel ukončí hru za ${m} min.`);
  },

  // hostitel zamkne / odemkne hru: zamčená nepustí nikoho nového (ani vyhozeného pod jinou identitou)
  lock(s, id, a) {
    if (id !== s.hostId) return 'Hru může zamknout jen hostitel.';
    if (s.phase === 'over') return 'Hra už skončila.';
    const on = a.on === true;
    if (!!s.locked === on) return null;
    s.locked = on;
    log(s, on ? 'Hostitel zamkl hru – noví hráči se už nepřipojí.' : 'Hostitel hru odemkl – připojit se zase může kdokoli s kódem.');
  },

  // --- lobby ---
  join(s, id, a) {
    if (isBanned(s, id)) return 'Hostitel tě z této hry vyhodil.';
    if (teamPlay(s)) return lateJoin(s, id, a);
    if (s.phase !== 'lobby') return 'Hra už začala.';
    if (getP(s, id)) return null;
    if (s.locked) return LOCKED;
    const max = isTeams(s) ? RULES.maxTeamPlayers : RULES.maxPlayers;
    if (s.players.length >= max) return `Hra je plná (max. ${max} hráčů).`;
    const name = cleanName(a.name);
    if (!name) return 'Zadej jméno.';
    if (nameBanned(s, name)) return BANNED_NAME;
    if (s.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) return 'Toto jméno už někdo má.';
    const p = newPlayer(id, name, pickColor(s, a.color));
    if (isTeams(s)) p.team = s.teams.some((t) => t.id === a.team) ? a.team : smallerTeam(s, s.players);
    if (isTeams(s) && own(ROLES, a.role)) p.role = a.role;
    s.players.push(p);
    log(s, `${tag(id)} se připojuje ke hře.`);
  },

  update(s, id, a) {
    if (s.phase !== 'lobby') return 'Hra už začala.';
    const p = getP(s, id);
    if (!p) return 'Nejsi ve hře.';
    if (a.name !== undefined) {
      const name = cleanName(a.name);
      if (!name) return 'Zadej jméno.';
      if (nameBanned(s, name)) return BANNED_NAME;
      if (s.players.some((q) => q !== p && q.name.toLowerCase() === name.toLowerCase())) return 'Toto jméno už někdo má.';
      p.name = name;
    }
    if (a.color !== undefined) {
      if (!PLAYER_COLORS.some((c) => c.hex === a.color)) return 'Neplatná barva.';
      if (s.players.some((q) => q !== p && q.color === a.color)) return 'Tuto barvu už má někdo jiný.';
      p.color = a.color;
    }
    if (a.team !== undefined) {
      if (!isTeams(s)) return 'Hraje se bez týmů.';
      if (!s.teams.some((t) => t.id === a.team)) return 'Neplatný tým.';
      p.team = a.team;
    }
    if (a.role !== undefined) {
      if (!isTeams(s) || !rolesPicked(s)) return 'Role rozděluje hra.';
      if (a.role === null) delete p.role;
      else if (!own(ROLES, a.role)) return 'Neplatná role.';
      else p.role = a.role;
    }
  },

  // hostitel v lobby: rozlosovat týmy, přesunout hráče do jiného týmu, přejmenovat tým
  teams(s, id, a, ctx) {
    if (s.phase !== 'lobby') return 'Hra už běží.';
    if (id !== s.hostId) return 'Týmy upravuje hostitel.';
    if (!isTeams(s)) return 'Hraje se bez týmů.';
    if (a.shuffle) {
      const list = shuffle([...s.players], ctx.rng);
      const first = ctx.rng() < 0.5 ? 0 : 1;
      list.forEach((p, k) => (p.team = s.teams[(k + first) % 2].id));
      log(s, 'Hostitel rozlosoval týmy.');
      return null;
    }
    if (a.target !== undefined) {
      const p = getP(s, a.target);
      if (!p) return 'Hráč už v lobby není.';
      if (!s.teams.some((t) => t.id === a.team)) return 'Neplatný tým.';
      p.team = a.team;
      return null;
    }
    if (a.name !== undefined) {
      const t = s.teams.find((x) => x.id === a.team);
      if (!t) return 'Neplatný tým.';
      const name = cleanName(a.name);
      if (!name) return 'Zadej název týmu.';
      if (s.teams.some((x) => x !== t && x.name.toLowerCase() === name.toLowerCase())) return 'Takový název už má druhý tým.';
      t.name = name;
      return null;
    }
    return 'Neznámá úprava týmů.';
  },

  leave(s, id) {
    if (s.phase !== 'lobby') return 'Hra už běží.';
    const idx = s.players.findIndex((p) => p.id === id);
    if (idx < 0) return null;
    log(s, `${s.players[idx].name} odchází z lobby.`);
    removePlayer(s, id);
    if (s.hostId === id) s.hostId = s.players[0] ? s.players[0].id : null;
  },

  settings(s, id, a) {
    if (s.phase !== 'lobby') return 'Hra už běží.';
    if (id !== s.hostId) return 'Nastavení mění hostitel.';
    const st = s.settings;
    // vlastní délka hry a čas na tah: jen celé číslo v povoleném rozsahu, jinak se nic nezmění
    const cm = SETTINGS_OPTIONS.customMinutes;
    const ct = SETTINGS_OPTIONS.customTurnTime;
    if (a.limitType === 'minutes' && !isInt(a.limitValue, cm.min, cm.max)) return `Délka hry musí být celý počet minut od ${cm.min} do ${cm.max}.`;
    if (a.turnTime !== undefined && a.turnTime !== 0 && !isInt(a.turnTime, ct.min, ct.max)) return `Čas na tah musí být celý počet sekund od ${ct.min} do ${ct.max}.`;
    if ([20000, 30000, 40000, 50000].includes(a.startMoney)) st.startMoney = a.startMoney;
    if ([2000, 3000, 4000, 5000].includes(a.startBonus)) st.startBonus = a.startBonus;
    if (['none', 'rounds', 'minutes'].includes(a.limitType)) {
      st.limitType = a.limitType;
      st.limitValue = a.limitType === 'none' ? 0 : a.limitType === 'minutes' ? a.limitValue : Math.max(5, Math.min(300, a.limitValue | 0));
    }
    if (a.turnTime === 0 || isInt(a.turnTime, ct.min, ct.max)) st.turnTime = a.turnTime;
    if (SETTINGS_OPTIONS.goal.includes(a.goal)) st.goal = a.goal;
    if (SETTINGS_OPTIONS.jailMax.includes(a.jailMax)) st.jailMax = a.jailMax;
    if (SETTINGS_OPTIONS.approval.includes(a.approval)) st.approval = a.approval;
    if (SETTINGS_OPTIONS.roles.some((o) => o.v === a.roles) && st.roles !== a.roles) {
      st.roles = a.roles;
      log(s, a.roles === 'pick' ? 'Hostitel nechal hráče vybrat si role.' : 'Role rozdělí hra náhodně.');
    }
    if (a.mode === 'teams' && !isTeams(s)) {
      if (!s.teams) s.teams = TEAMS.map((t) => ({ ...t }));
      s.mode = 'teams';
      const placed = [];
      for (const p of s.players) {
        if (!s.teams.some((t) => t.id === p.team)) p.team = smallerTeam(s, placed);
        placed.push(p);
      }
      log(s, 'Hostitel přepnul hru na dva týmy.');
    } else if (a.mode === 'solo' && isTeams(s)) {
      if (s.players.length > RULES.maxPlayers) return `Každý sám může hrát nejvýš ${RULES.maxPlayers} hráčů.`;
      s.mode = 'solo';
      // v týmech mohli mít lidé stejnou barvu – každý sám ji musí mít jinou
      const used = new Set();
      for (const p of s.players) {
        if (used.has(p.color)) p.color = (PLAYER_COLORS.find((c) => !used.has(c.hex)) || PLAYER_COLORS[0]).hex;
        used.add(p.color);
      }
      log(s, 'Hostitel přepnul hru na každý sám za sebe.');
    }
  },

  start(s, id, a, ctx) {
    if (s.phase !== 'lobby') return 'Hra už běží.';
    if (id !== s.hostId) return 'Hru spouští hostitel.';
    if (s.players.length < RULES.minPlayers) return `Jsou potřeba aspoň ${RULES.minPlayers} hráči.`;
    if (isTeams(s)) {
      const err = startTeams(s, ctx);
      if (err) return err;
    } else if (s.players.length > RULES.maxPlayers) return `Každý sám může hrát nejvýš ${RULES.maxPlayers} hráčů.`;
    else delete s.members;
    shuffle(s.players, ctx.rng);
    for (const p of s.players) {
      Object.assign(p, { money: s.settings.startMoney, pos: 0, jail: false, jailTries: 0, skip: 0, bankrupt: false, passes: [] });
    }
    s.owner = Array(40).fill(null);
    s.level = Array(40).fill(0);
    s.mortgaged = Array(40).fill(false);
    s.decks = {};
    for (const d of Object.keys(CARDS)) refillDeck(s, d);
    Object.assign(s, {
      phase: 'playing',
      turn: 0,
      round: 1,
      stage: 'roll',
      dice: [],
      buySq: null,
      landSq: null,
      debts: [],
      trade: null,
      tradeLast: null,
      lastCard: null,
      out: [],
      ranking: null,
      startedAt: ctx.now,
      turnAt: ctx.now,
      pauseAt: null,
      endAt: null,
      endWhy: null,
      turnNo: 1,
      votes: {},
      approval: null,
      denied: null,
      roller: null,
    });
    // týmový chat z minulé hry nový tým číst nemá (lidé mohli týmy vyměnit)
    s.tchatSeq = {};
    s._write = { tchat: null };
    log(s, `Hra začíná! Pořadí: ${s.players.map((p) => tag(p.id)).join(', ')}.`);
    if (teamPlay(s)) {
      pickRoller(s, s.players[0], ctx.online);
      log(s, `Na tahu je ${tag(s.players[0].id)}, u kostky ${tag(s.roller)}.`);
    } else log(s, `Na tahu je ${tag(s.players[0].id)}.`);
  },

  rematch(s, id) {
    if (s.phase !== 'over') return 'Hra ještě neskončila.';
    if (!person(s, id)) return 'Nejsi ve hře.';
    if (teamPlay(s)) {
      // z členů týmů jsou zase hráči v lobby; týmy i barvy jim zůstanou
      for (const m of s.members) if (isBanned(s, m.id)) nameInLog(s, m.id, m.name);
      s.players = s.members.filter((m) => !isBanned(s, m.id)).map((m) => ({ ...newPlayer(m.id, m.name, m.pc || m.color), team: m.team, role: m.role }));
      delete s.members;
      Object.assign(s, { roller: null, votes: {}, approval: null, denied: null });
    }
    if (!getP(s, s.hostId)) s.hostId = id;
    for (const id of s.banned || []) removePlayer(s, id);
    for (const p of s.players) Object.assign(p, { money: 0, pos: 0, jail: false, jailTries: 0, skip: 0, bankrupt: false, passes: [] });
    Object.assign(s, { phase: 'lobby', ranking: null, out: [], trade: null, tradeLast: null, debts: [], lastCard: null, dice: [], endAt: null, endWhy: null, turnAt: null, pauseAt: null });
    log(s, 'Nová hra – čeká se na spuštění.');
  },

  // --- tah ---
  roll(s, id, a, ctx) {
    const e = turnErr(s, id);
    if (e) return e;
    if (s.stage !== 'roll') return 'V tomto tahu už bylo hozeno.';
    const p = getP(s, id);
    if (p.jail) jailRoll(s, p, ctx);
    else moveByDice(s, p, rollSeq(ctx, []), ctx);
  },

  jailPass(s, id) {
    const e = turnErr(s, id);
    if (e) return e;
    const p = getP(s, id);
    if (!p.jail || s.stage !== 'roll') return 'Teď to nejde.';
    if (!p.passes.length) return 'Nemáš propustku.';
    p.passes.shift();
    p.jail = false;
    p.jailTries = 0;
    log(s, `${pn(id)} ruší distanc propustkou.`);
  },

  buy(s, id, a, ctx, uid) {
    const e = turnErr(s, id);
    if (e) return e;
    if (s.stage !== 'buy') return 'Není co kupovat.';
    const i = s.buySq;
    const p = getP(s, id);
    const price = BOARD[i].price;
    if (p.money < price) return teamPlay(s) ? 'Tým nemá dost peněz.' : 'Nemáš dost peněz. Můžeš něco zastavit.';
    if (s.denied === i) return 'Pokladník tento nákup zamítl.';
    if (needsApproval(s, uid, price, ctx.online)) {
      s.approval = { i, price, by: uid, team: id, at: ctx.now };
      log(s, `${pn(id)} chce koupit ${BOARD[i].name} za ${fmt(price)} – čeká se na pokladníka.`);
      return null;
    }
    finishBuy(s, id, i);
  },

  // pokladník schválí (ok) nebo zamítne nákup; kdo o nákup žádal, může žádost stáhnout
  approve(s, uid, a, ctx) {
    const ap = s.approval;
    if (!ap || s.phase !== 'playing') return 'Není co schvalovat.';
    const m = memberOf(s, uid);
    if (!m || isBanned(s, uid) || m.team !== ap.team) return 'Nákup schvaluje pokladník týmu.';
    if (uid === ap.by) {
      if (a.ok) return 'Vlastní nákup si schválit nemůžeš.';
      s.approval = null;
      log(s, `${pn(ap.team)} stahuje žádost o nákup ${BOARD[ap.i].name}.`);
      return null;
    }
    const e = roleError(s, uid, 'cash', ctx.online);
    if (e) return e;
    s.approval = null;
    if (a.ok) {
      log(s, `${pn(ap.team)} schvaluje nákup ${BOARD[ap.i].name}.`);
      finishBuy(s, ap.team, ap.i, ap.by);
    } else {
      s.denied = ap.i;
      log(s, `${pn(ap.team)} zamítá nákup ${BOARD[ap.i].name}.`);
    }
  },

  // palec nahoru / dolů k aktuálnímu rozhodnutí týmu (jen rada, nic neblokuje); v: 1 | -1 | 0
  vote(s, uid, a) {
    if (!teamPlay(s) || s.phase !== 'playing') return 'Teď se nehlasuje.';
    const m = memberOf(s, uid);
    if (!m || isBanned(s, uid)) return 'Nejsi ve hře.';
    const topic = voteTopic(s, m.team);
    if (!topic) return 'Teď není o čem hlasovat.';
    if (!s.votes) s.votes = {};
    let cur = s.votes[m.team];
    if (!cur || cur.key !== topic.key) cur = s.votes[m.team] = { key: topic.key, v: {} };
    if (a.v === 1 || a.v === -1) cur.v[uid] = a.v;
    else delete cur.v[uid];
  },

  // chat: zprávy pro všechny zapíše hostitel do stavu hry. Týmové zprávy do stavu nesmí – ten
  // si přečte kdokoli s kódem hry, i druhý tým. Jdou do s._write (hostitel je zapíše do
  // rooms/KÓD/tchat/ID_TÝMU, kam pravidla databáze pustí jen členy týmu).
  chat(s, uid, a, ctx) {
    const who = person(s, uid);
    if (!who || isBanned(s, uid)) return 'Nejsi ve hře.';
    const x = typeof a.x === 'string' ? a.x.replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX) : '';
    if (!x) return 'Prázdná zpráva.';
    let ch = 'all';
    if (a.ch === 'team') {
      const m = teamPlay(s) && memberOf(s, uid);
      if (!m) return 'Týmový chat je jen v týmové hře.';
      ch = m.team;
    }
    if (!s.chat) s.chat = [];
    const now = ctx.now || 0;
    // omezení rychlosti pro oba kanály (jen časy, bez textu)
    s.chatRecent = (s.chatRecent || []).filter((c) => now - c.at < 10000);
    if (s.chatRecent.filter((c) => c.u === uid).length >= 5) return 'Moc zpráv najednou – chvilku počkej.';
    s.chatRecent.push({ u: uid, at: now });
    if (ch === 'all') {
      s.chatSeq = (s.chatSeq || 0) + 1;
      s.chat.push({ n: s.chatSeq, at: now, u: uid, nm: who.name, ch, x });
      if (s.chat.length > CHAT_KEEP) s.chat.splice(0, s.chat.length - CHAT_KEEP);
      return null;
    }
    if (!isObj(s.tchatSeq)) s.tchatSeq = {};
    const n = (s.tchatSeq[ch] || 0) + 1;
    s.tchatSeq[ch] = n;
    s._write = { [`tchat/${ch}/${n}`]: { n, at: now, u: uid, nm: who.name, ch, x } };
    if (n > CHAT_KEEP) s._write[`tchat/${ch}/${n - CHAT_KEEP}`] = null;
  },

  skip(s, id) {
    const e = turnErr(s, id);
    if (e) return e;
    if (s.stage !== 'buy') return 'Není co odmítat.';
    log(s, `${pn(id)} nekupuje ${BOARD[s.buySq].name}.`);
    s.buySq = null;
    s.stage = 'done';
  },

  endTurn(s, id, a, ctx) {
    const e = turnErr(s, id);
    if (e) return e;
    if (s.stage === 'buy') return 'Nejdřív se rozhodni, jestli koupíš.';
    if (s.stage !== 'done') return 'Nejdřív hoď kostkou.';
    nextTurn(s, ctx);
  },

  // --- správa majetku ---
  build(s, id, a) {
    const i = sqIndex(a);
    const e = buildError(s, id, i);
    if (e) return e;
    getP(s, id).money -= trainingCost(i);
    s.level[i]++;
    log(s, s.level[i] === 5 ? `${pn(id)} pořádá Velkou cenu – ${BOARD[i].name}!` : `${pn(id)} kupuje trénink – ${BOARD[i].name} (${s.level[i]}).`);
  },

  sell(s, id, a) {
    const i = sqIndex(a);
    const e = sellError(s, id, i);
    if (e) return e;
    s.level[i]--;
    getP(s, id).money += sellValue(i);
    log(s, `${pn(id)} prodává trénink – ${BOARD[i].name} (+${fmt(sellValue(i))}).`);
  },

  sellProp(s, id, a) {
    const i = sqIndex(a);
    const e = sellPropError(s, id, i);
    if (e) return e;
    s.owner[i] = null;
    s.mortgaged[i] = false;
    getP(s, id).money += propSellValue(i);
    log(s, `${pn(id)} prodává bance ${BOARD[i].name} (+${fmt(propSellValue(i))}).`);
  },

  bankrupt(s, id, a, ctx) {
    if (s.phase !== 'playing') return 'Hra neběží.';
    const d = s.debts.find((x) => x.d === id);
    if (!d) return 'Bankrot lze vyhlásit jen při dluhu.';
    goBankrupt(s, id, d.c, ctx);
  },

  // Vyhození hráče hostitelem, vyřazení offline hráče kýmkoli, nebo vzdání se (target === id).
  // Koho vyhodí hostitel, ten se dostane na seznam s.banned a do hry se už nevrátí
  // (ani do odvety). ctx.online = Set online hráčů.
  kick(s, id, a, ctx) {
    if (teamPlay(s)) return kickMember(s, id, a, ctx);
    const host = id === s.hostId;
    const t = getP(s, a.target);
    if (s.phase === 'lobby') {
      if (!host) return 'Hráče z lobby může vyhodit jen hostitel.';
      if (a.target === id) return 'Sám sebe vyhodit nemůžeš – použij „Opustit hru“.';
      if (!t) return 'Hráč už v lobby není.';
      log(s, `Hostitel vyhodil ze hry: ${t.name}.`);
      removePlayer(s, t.id);
      ban(s, t.id, t.name);
      return null;
    }
    if (!getP(s, id)) return 'Nejsi ve hře.';
    if (!t) return 'Hráč už není ve hře.';
    // kdo už zkrachoval, nesmí vyřazovat ostatní (hostitel ano, kvůli úklidu hry)
    if (!host && getP(s, id).bankrupt && s.phase === 'playing') return 'Už nejsi ve hře.';
    if (s.phase === 'over' || t.bankrupt) {
      // po konci hry nebo u hráče v bankrotu jde jen o to, aby se nevrátil do odvety
      if (!host || a.target === id) return 'Hráč už není ve hře.';
      if (isBanned(s, t.id)) return null;
      log(s, `Hostitel vyhodil ze hry: ${pn(t.id)}.`);
      ban(s, t.id);
      return null;
    }
    if (s.phase !== 'playing') return 'Hra neběží.';
    if (a.target !== id && !host) {
      if (ctx.online && ctx.online.has(a.target)) return 'Vyřadit můžeš jen hráče, který je offline. Online hráče může vyhodit hostitel.';
      // kdo vypadl jen na chvíli (uspaný mobil, výpadek sítě), toho soupeř hned vyřadit nesmí
      const wait = offlineWait(ctx, a.target);
      if (wait > 0) return `${t.name} je offline teprve chvíli – vyřadit půjde za ${Math.ceil(wait / 1000)} s.`;
    }
    if (a.target === id) log(s, `${pn(id)} to vzdává.`);
    else if (host) log(s, `Hostitel vyhodil ze hry: ${pn(t.id)}.`);
    else log(s, `${pn(id)} vyřazuje ze hry ${pn(t.id)}.`);
    goBankrupt(s, t.id, null, ctx);
    if (host && a.target !== id) ban(s, t.id);
  },

  // --- obchod ---
  trade(s, id, a, ctx) {
    const e = tradeError(s, id);
    if (e) return e;
    const to = getP(s, a.to);
    if (!to || to.bankrupt || to.id === id) return 'Neplatný obchodní partner.';
    const give = cleanItems(a.give);
    const want = cleanItems(a.want);
    const empty = (x) => !x.sq.length && !x.money && !x.passes;
    if (empty(give) && empty(want)) return 'Obchod je prázdný.';
    if (debtOf(s, id) && give.money) return 'Dokud dlužíš, nemůžeš nabízet peníze – jdou na splacení dluhu.';
    if (debtOf(s, to.id) && want.money) return `${to.name} dluží – jeho peníze jdou na splacení dluhu.`;
    const err = itemsError(s, id, give) || itemsError(s, to.id, want);
    if (err) return err;
    s.trade = { id: ++s.tradeSeq, from: id, to: to.id, give, want, at: ctx.now };
    log(s, `${pn(id)} nabízí obchod → ${pn(to.id)}: dává ${itemsText(give)}, chce ${itemsText(want)}.`);
  },

  // protinávrh: příjemce nabídku upraví a pošle zpět (give/want jsou z jeho pohledu)
  counterTrade(s, id, a, ctx) {
    const t = s.trade;
    if (!t || t.to !== id) return 'Nemáš žádnou nabídku.';
    const give = cleanItems(a.give);
    const want = cleanItems(a.want);
    const empty = (x) => !x.sq.length && !x.money && !x.passes;
    if (empty(give) && empty(want)) return 'Obchod je prázdný.';
    if ((debtOf(s, id) && give.money) || (debtOf(s, t.from) && want.money)) return 'Kdo dluží, nemůže v obchodu dávat peníze – jdou na splacení dluhu.';
    const err = itemsError(s, id, give) || itemsError(s, t.from, want);
    if (err) return err;
    s.tradeLast = { id: t.id, from: t.from, to: t.to, r: 'counter', give: t.give, want: t.want };
    s.trade = { id: ++s.tradeSeq, from: id, to: t.from, give, want, at: t.at || ctx.now, counter: true };
    log(s, `${pn(id)} posílá protinávrh → ${pn(t.from)}: dává ${itemsText(give)}, chce ${itemsText(want)}.`);
  },

  cancelTrade(s, id) {
    const t = s.trade;
    if (!t || t.from !== id) return 'Nemáš žádnou nabídku.';
    s.tradeLast = { id: t.id, from: t.from, to: t.to, r: 'cancel', give: t.give, want: t.want };
    s.trade = null;
    log(s, `${pn(id)} ruší nabídku obchodu.`);
  },

  rejectTrade(s, id) {
    const t = s.trade;
    if (!t || t.to !== id) return 'Nemáš žádnou nabídku.';
    s.tradeLast = { id: t.id, from: t.from, to: t.to, r: 'no', give: t.give, want: t.want };
    log(s, `${pn(id)} odmítá obchod od ${pn(t.from)}.`);
    s.trade = null;
  },

  acceptTrade(s, id) {
    const t = s.trade;
    if (!t || t.to !== id) return 'Nemáš žádnou nabídku.';
    if (s.debts.length && !s.debts.some((d) => d.d === t.from || d.d === t.to))
      return 'Teď nelze obchodovat – čeká se na splacení dluhu.';
    // dluh mohl vzniknout až po odeslání nabídky: peníze dlužníka patří věřiteli
    if ((debtOf(s, t.from) && t.give.money) || (debtOf(s, t.to) && t.want.money)) return 'Kdo dluží, nemůže v obchodu dávat peníze – jdou na splacení dluhu.';
    const err = itemsError(s, t.from, t.give) || itemsError(s, t.to, t.want);
    if (err) return err;
    const A = getP(s, t.from);
    const B = getP(s, t.to);
    for (const i of t.give.sq) s.owner[i] = B.id;
    for (const i of t.want.sq) s.owner[i] = A.id;
    A.money += t.want.money - t.give.money;
    B.money += t.give.money - t.want.money;
    const fromA = A.passes.splice(0, t.give.passes);
    const fromB = B.passes.splice(0, t.want.passes);
    B.passes.push(...fromA);
    A.passes.push(...fromB);
    s.tradeLast = { id: t.id, from: t.from, to: t.to, r: 'ok', give: t.give, want: t.want };
    s.trade = null;
    log(s, `${pn(B.id)} přijímá obchod od ${pn(A.id)}: ${pn(A.id)} dává ${itemsText(t.give)}, ${pn(B.id)} dává ${itemsText(t.want)}.`);
  },
};

// ---------- kontrola stavu ze serveru ----------
// Stav hry zapisuje hostitel – a tím může být kdokoli, kdo hru založil nebo převzal. Upravený
// stav by mohl ostatním podstrčit do stránky vlastní HTML/kód (čísla, barvy a id jdou do HTML
// bez escapování), proto aplikace vykreslí jen stav, který projde touto kontrolou.
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isId = (v) => typeof v === 'string' && ID_RE.test(v);
const isStr = (v) => typeof v === 'string';
const opt = (v, f) => v === null || v === undefined || f(v);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const arrOf = (v, f) => Array.isArray(v) && v.every(f);
const isCard = (deck, id) => own(CARDS, deck) && isInt(id, 0, CARDS[deck].length - 1);
const isItems = (x) => isObj(x) && arrOf(x.sq, (i) => isInt(i, 0, 39)) && isNum(x.money) && isInt(x.passes, 0, 1000);
const isDeal = (t) => isObj(t) && isId(t.from) && isId(t.to) && isItems(t.give) && isItems(t.want);
const isEvent = (e) =>
  isObj(e) &&
  opt(e.pid, isId) &&
  (e.k === 'dice'
    ? arrOf(e.v, (d) => isInt(d, 1, 6))
    : e.k === 'walk'
    ? isInt(e.from, 0, 39) && isInt(e.steps, -40, 40)
    : e.k === 'jump'
    ? isInt(e.to, 0, 39)
    : e.k === 'card'
    ? isCard(e.deck, e.id)
    : false);

export function validState(s) {
  try {
    if (!isObj(s) || !['lobby', 'playing', 'over'].includes(s.phase)) return false;
    const st = s.settings;
    if (!isObj(st) || !isStr(st.limitType)) return false;
    if (!['startMoney', 'startBonus', 'limitValue'].every((k) => isNum(st[k]))) return false;
    if (!['turnTime', 'goal', 'approval'].every((k) => opt(st[k], isNum))) return false;
    if (!opt(st.jailMax, (n) => isInt(n, 0, 100))) return false;
    if (!isInt(st.limitValue, 0, Math.max(300, SETTINGS_OPTIONS.customMinutes.max))) return false;
    if (!opt(st.turnTime, (t) => isInt(t, 0, SETTINGS_OPTIONS.customTurnTime.max))) return false;
    if (!opt(st.roles, (r) => SETTINGS_OPTIONS.roles.some((o) => o.v === r))) return false;
    const player = (p) =>
      isObj(p) &&
      isId(p.id) &&
      isStr(p.name) &&
      HEX_RE.test(p.color) &&
      isNum(p.money) &&
      isInt(p.pos, 0, 39) &&
      isNum(p.skip) &&
      opt(p.jailTries, (n) => isInt(n, 0, 1000)) &&
      arrOf(p.passes, (x) => isObj(x) && isCard(x.deck, x.id)) &&
      opt(p.team, isId) &&
      opt(p.role, (r) => own(ROLES, r)) &&
      opt(p.lastRoller, isId);
    if (!arrOf(s.players, player)) return false;
    if (s.phase !== 'lobby' && !s.players.length) return false;
    if (!opt(s.members, (m) => arrOf(m, (x) => isObj(x) && isId(x.id) && isStr(x.name) && isId(x.team) && HEX_RE.test(x.color) && opt(x.pc, (c) => HEX_RE.test(c)) && own(ROLES, x.role))))
      return false;
    if (!opt(s.teams, (t) => arrOf(t, (x) => isObj(x) && isId(x.id) && isStr(x.name) && HEX_RE.test(x.color)))) return false;
    if (!arrOf(s.owner, (o) => opt(o, isId)) || s.owner.length !== 40) return false;
    if (!arrOf(s.level, (l) => isInt(l, 0, 5)) || s.level.length !== 40) return false;
    if (!Array.isArray(s.mortgaged)) return false;
    if (!isInt(s.round, 0, 1e6) || !isInt(s.turn, 0, s.phase === 'lobby' ? 1e6 : s.players.length - 1)) return false;
    if (!['evSeq', 'logSeq'].every((k) => isNum(s[k])) || !['turnNo', 'chatSeq', 'tradeSeq'].every((k) => opt(s[k], isNum))) return false;
    if (!['startedAt', 'turnAt', 'pauseAt', 'endAt'].every((k) => opt(s[k], isNum))) return false;
    if (!['buySq', 'landSq', 'denied'].every((k) => opt(s[k], (i) => isInt(i, 0, 39)))) return false;
    if (!opt(s.hostId, isId) || !opt(s.roller, isId) || !opt(s.stage, isStr) || !opt(s.endWhy, isStr)) return false;
    if (!opt(s.dice, (d) => arrOf(d, (x) => isInt(x, 1, 6)))) return false;
    if (!opt(s.events, (ev) => arrOf(ev, isEvent))) return false;
    if (!opt(s.lastCard, (c) => isObj(c) && isCard(c.deck, c.id) && isId(c.pid))) return false;
    if (!arrOf(s.log, (l) => isObj(l) && isNum(l.i) && isStr(l.m))) return false;
    if (!opt(s.chat, (c) => arrOf(c, (m) => isObj(m) && isNum(m.n) && isNum(m.at) && isId(m.u) && isId(m.ch) && isStr(m.x) && opt(m.nm, isStr)))) return false;
    if (!arrOf(s.debts, (d) => isObj(d) && isId(d.d) && opt(d.c, isId) && isNum(d.a))) return false;
    // výsledek obchodu (r) jde do třídy dialogu – jen známé hodnoty
    if (!opt(s.trade, isDeal) || !opt(s.tradeLast, (t) => isDeal(t) && ['ok', 'no', 'cancel', 'counter'].includes(t.r))) return false;
    if (!opt(s.approval, (a) => isObj(a) && isInt(a.i, 0, 39) && isNum(a.price) && isNum(a.at) && isId(a.by) && isId(a.team))) return false;
    if (!opt(s.ranking, (r) => arrOf(r, (x) => isObj(x) && isId(x.id) && isNum(x.worth)))) return false;
    if (!opt(s.banned, (b) => arrOf(b, isStr)) || !opt(s.out, (b) => arrOf(b, isStr))) return false;
    if (!opt(s.bannedNames, (b) => arrOf(b, isStr)) || !opt(s.locked, (v) => typeof v === 'boolean')) return false;
    // balíčky, hlasy a čítače čte engine dalšího hostitele: nesmyslná hodnota by mu pak
    // shazovala tahy (např. karta mimo balíček při tažení)
    if (!opt(s.decks, (d) => isObj(d) && Object.entries(d).every(([k, v]) => own(CARDS, k) && arrOf(v, (id) => isCard(k, id))))) return false;
    if (!opt(s.votes, (v) => isObj(v) && Object.values(v).every((x) => isObj(x) && isStr(x.key) && isObj(x.v) && Object.values(x.v).every((n) => n === 1 || n === -1))))
      return false;
    if (!opt(s.tchatSeq, (t) => isObj(t) && Object.entries(t).every(([k, n]) => isId(k) && isInt(n, 0, 1e9)))) return false;
    if (!opt(s.acts, (a) => arrOf(a, isStr)) || !opt(s.chatRecent, (c) => arrOf(c, (x) => isObj(x) && isStr(x.u) && isNum(x.at)))) return false;
    if (!opt(s.mode, (m) => m === 'solo' || m === 'teams')) return false;
    if (s.phase !== 'lobby' && !getP(s, s.players[s.turn].id)) return false;
    return true;
  } catch {
    return false;
  }
}

// která role v týmové hře smí akci provést (roll = hráč u kostky); ostatní akce nejsou týmové
const ROLE_OF = {
  roll: 'roll',
  jailPass: 'roll',
  buy: 'roll',
  skip: 'roll',
  endTurn: 'roll',
  build: 'train',
  sell: 'cash',
  sellProp: 'cash',
  bankrupt: 'cash',
  trade: 'trade',
  counterTrade: 'trade',
  cancelTrade: 'trade',
  acceptTrade: 'trade',
  rejectTrade: 'trade',
};
// jen vlastní klíče – jinak by akce typu „constructor“ nebo „__proto__“ sáhla na Object.prototype
const own = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
export const actionRole = (t) => (own(ROLE_OF, t) ? ROLE_OF[t] : null);

export function applyAction(s, actor, a, ctx) {
  const fn = a && typeof a === 'object' && own(ACTIONS, a.t) ? ACTIONS[a.t] : null;
  if (!fn) return 'Neznámá akce.';
  // týmová hra: člověk jedná za svůj tým, pokud na to má roli
  let who = actor;
  let by = null;
  if (teamPlay(s)) {
    const role = actionRole(a.t);
    const m = memberOf(s, actor);
    if (role) {
      const e = roleError(s, actor, role, ctx.online);
      if (e) return e;
      who = m.team;
    }
    if (m && (role || a.t === 'approve')) by = { team: m.team, uid: actor };
  }
  const pausedBefore = s.phase === 'playing' && isPaused(s);
  let err;
  BY = by;
  try {
    err = fn(s, who, a, ctx, actor);
  } finally {
    BY = null;
  }
  if (err) return err;
  if (s.phase === 'playing') {
    settleDebts(s);
    // čas na tah stojí po dobu obchodu a dluhů
    const pausedNow = isPaused(s);
    // (i když se čekání přeneslo do nového tahu – nextTurn pauseAt maže, dluh ostatních ale trvá)
    if (pausedNow && !s.pauseAt) s.pauseAt = ctx.now;
    else if (pausedBefore && !pausedNow && s.pauseAt) {
      if (s.turnAt) s.turnAt += ctx.now - s.pauseAt;
      s.pauseAt = null;
    }
    // cílové jmění: kdo ho dosáhne (a nikdo nedluží), hra končí
    const goal = s.settings.goal;
    if (goal && !s.debts.length) {
      const w = activeP(s).find((p) => netWorth(s, p.id) >= goal);
      if (w) {
        log(s, `${pn(w.id)} dosahuje cílového jmění ${fmt(goal)}!`);
        endGame(s, 'goal');
      }
    }
  }
  delete s._ev;
  return null;
}
