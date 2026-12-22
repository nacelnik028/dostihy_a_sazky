// ============================================================
//  QR kód jako SVG – bez knihovny a bez cizí služby (odkaz na hru nikam neodchází).
//  Bajtový režim, verze 1–10 (až 271 znaků), oprava chyb Q → M → L podle délky textu.
//  Postup podle normy ISO/IEC 18004.
// ============================================================

// počty podle verze 1–10
const TOTAL = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346]; // všech kódových slov
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const LEVELS = [
  { bits: 3, ecc: [13, 22, 18, 26, 18, 24, 18, 22, 20, 24], blocks: [1, 1, 2, 2, 4, 4, 6, 6, 8, 8] }, // Q (25 %)
  { bits: 0, ecc: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26], blocks: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5] }, // M (15 %)
  { bits: 1, ecc: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18], blocks: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4] }, // L (7 %)
];

// ---------- Reedův–Solomonův kód nad GF(256) ----------
function mul(a, b) {
  let r = 0;
  for (let i = 7; i >= 0; i--) {
    r = (r << 1) ^ ((r >>> 7) * 0x11d);
    r ^= ((b >>> i) & 1) * a;
  }
  return r;
}
function generator(n) {
  const g = new Array(n).fill(0);
  g[n - 1] = 1;
  let root = 1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      g[j] = mul(g[j], root);
      if (j + 1 < n) g[j] ^= g[j + 1];
    }
    root = mul(root, 2);
  }
  return g;
}
function remainder(data, gen) {
  const r = gen.map(() => 0);
  for (const b of data) {
    const f = b ^ r.shift();
    r.push(0);
    gen.forEach((c, i) => (r[i] ^= mul(c, f)));
  }
  return r;
}

// text → kódová slova (data proložená s opravnými slovy)
function codewords(bytes, v, lv) {
  const total = TOTAL[v - 1];
  const ecc = lv.ecc[v - 1];
  const nb = lv.blocks[v - 1];
  const cap = total - ecc * nb;
  const bits = [];
  const put = (val, n) => {
    for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  put(4, 4); // bajtový režim
  put(bytes.length, v < 10 ? 8 : 16);
  bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, cap * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < cap; pad ^= 0xec ^ 0x11) data.push(pad);

  const gen = generator(ecc);
  const short = Math.floor(cap / nb);
  const longFrom = nb - (cap % nb); // od tohoto bloku mají bloky o jedno slovo víc
  const blocks = [];
  for (let b = 0, k = 0; b < nb; b++) {
    const d = data.slice(k, (k += short + (b >= longFrom ? 1 : 0)));
    blocks.push({ d, e: remainder(d, gen) });
  }
  const out = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ecc; i++) for (const b of blocks) out.push(b.e[i]);
  return out;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

// čím nižší trest, tím líp se kód čte (pravidla N1–N4 z normy)
function penalty(m) {
  const n = m.length;
  let p = 0;
  const line = (get) => {
    let run = 1;
    let s = get(0) ? '1' : '0';
    for (let i = 1; i < n; i++) {
      s += get(i) ? '1' : '0';
      if (s[i] === s[i - 1]) {
        if (++run === 5) p += 3;
        else if (run > 5) p++;
      } else run = 1;
    }
    for (let i = 0; i + 11 <= n; i++) {
      const w = s.slice(i, i + 11);
      if (w === '10111010000' || w === '00001011101') p += 40;
    }
  };
  for (let i = 0; i < n; i++) {
    line((k) => m[i][k]);
    line((k) => m[k][i]);
  }
  let dark = 0;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (m[y][x]) dark++;
      if (x && y && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) p += 3;
    }
  return p + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
}

// text → čtvercová mřížka true/false (true = tmavý čtvereček)
export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  let v = 0;
  let lv = null;
  // nejsilnější oprava chyb, která se vejde do rozumně velkého kódu (verze 6), jinak cokoli do verze 10
  for (const max of [6, 10]) {
    for (const l of LEVELS) {
      for (let t = 1; t <= max && !lv; t++) {
        const cap = TOTAL[t - 1] - l.ecc[t - 1] * l.blocks[t - 1];
        if (bytes.length + (t < 10 ? 2 : 3) <= cap) [v, lv] = [t, l];
      }
    }
  }
  if (!lv) throw new Error('Text je na QR kód moc dlouhý.');

  const n = 17 + 4 * v;
  const m = Array.from({ length: n }, () => new Array(n).fill(false));
  const fixed = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (x, y, on) => {
    if (x < 0 || y < 0 || x >= n || y >= n) return;
    m[y][x] = !!on;
    fixed[y][x] = true;
  };

  for (let i = 0; i < n; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]])
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, d !== 2 && d !== 4);
      }
  const al = ALIGN[v - 1];
  const last = al.length - 1;
  al.forEach((cx, i) =>
    al.forEach((cy, j) => {
      if ((!i && !j) || (!i && j === last) || (i === last && !j)) return; // tam jsou velké rohové čtverce
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    })
  );
  const format = (mask) => {
    const d = (lv.bits << 3) | mask;
    let r = d;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const f = ((d << 10) | r) ^ 0x5412;
    const bit = (i) => (f >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, true);
  };
  format(0);
  if (v >= 7) {
    let r = v;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const f = (v << 12) | r;
    for (let i = 0; i < 18; i++) {
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, (f >>> i) & 1);
      set(b, a, (f >>> i) & 1);
    }
  }

  // data hadovitě zprava doleva po dvojicích sloupců
  const cw = codewords(bytes, v, lv);
  let k = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let t = 0; t < n; t++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? n - 1 - t : t;
        if (fixed[y][x] || k >= cw.length * 8) continue;
        m[y][x] = ((cw[k >> 3] >>> (7 - (k & 7))) & 1) === 1;
        k++;
      }
  }

  const flip = (mask) => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[mask](x, y)) m[y][x] = !m[y][x];
  };
  let best = 0;
  let low = Infinity;
  for (let i = 0; i < 8; i++) {
    flip(i);
    format(i);
    const p = penalty(m);
    if (p < low) [low, best] = [p, i];
    flip(i);
  }
  flip(best);
  format(best);
  return m;
}

// Mřížka → SVG. Okolo je předepsaný světlý okraj 4 čtverečky, bez něj čtečky kód nenajdou.
// inner = obrázek doprostřed (funkce dostane střed a poloměr); zakryje asi 4 % plochy,
// což oprava chyb bez potíží doplní.
export function qrSvg(text, { dark = '#0f361c', label = 'QR kód', inner = null } = {}) {
  const m = qrMatrix(text);
  const n = m.length;
  let d = '';
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (!m[y][x]) continue;
      let w = 1;
      while (x + w < n && m[y][x + w]) w++;
      d += `M${x + 4} ${y + 4}h${w}v1h-${w}z`;
      x += w;
    }
  const c = 4 + n / 2;
  const r = n * 0.11;
  return `<svg class="qr" viewBox="0 0 ${n + 8} ${n + 8}" role="img" aria-label="${label}"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="${dark}" shape-rendering="crispEdges"/>${
    inner ? `<circle cx="${c}" cy="${c}" r="${r + 0.6}" fill="#fff"/>${inner(c, r)}` : ''
  }</svg>`;
}
