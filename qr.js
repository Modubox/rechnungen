// QR-Code (Byte-Modus, Fehlerkorrektur M, Version 1–13) – reicht für GiroCodes (max. 331 Byte).
const ECC = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9];

const rawModules = v => {
  let r = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const n = Math.floor(v / 7) + 2;
    r -= (25 * n - 10) * n - 55;
    if (v >= 7) r -= 36;
  }
  return r;
};
const mul = (a, b) => {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((b >>> i) & 1) * a;
  }
  return z;
};
const divisor = deg => {
  const d = Array(deg).fill(0);
  d[deg - 1] = 1;
  let root = 1;
  for (let i = 0; i < deg; i++) {
    for (let j = 0; j < deg; j++) {
      d[j] = mul(d[j], root);
      if (j + 1 < deg) d[j] ^= d[j + 1];
    }
    root = mul(root, 2);
  }
  return d;
};
const remainder = (data, div) => {
  const r = div.map(() => 0);
  for (const b of data) {
    const f = b ^ r.shift();
    r.push(0);
    div.forEach((c, i) => (r[i] ^= mul(c, f)));
  }
  return r;
};

/** Liefert eine Matrix aus true/false (dunkel/hell). */
export function qrMatrix(text) {
  const data = [...new TextEncoder().encode(text)];
  let v = 1, cap = 0;
  for (; v <= 13; v++) {
    cap = Math.floor(rawModules(v) / 8) - ECC[v - 1] * BLOCKS[v - 1];
    if (4 + (v < 10 ? 8 : 16) + data.length * 8 <= cap * 8) break;
  }
  if (v > 13) throw new Error('Zu viele Daten für den QR-Code');

  const bits = [];
  const push = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  push(4, 4);
  push(data.length, v < 10 ? 8 : 16);
  data.forEach(b => push(b, 8));
  push(0, Math.min(4, cap * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const words = [];
  for (let i = 0; i < bits.length; i += 8) words.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let p = 0xec; words.length < cap; p ^= 0xec ^ 0x11) words.push(p);

  const nb = BLOCKS[v - 1], ne = ECC[v - 1];
  const raw = Math.floor(rawModules(v) / 8);
  const short = nb - (raw % nb), len = Math.floor(raw / nb);
  const div = divisor(ne), blocks = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const d = words.slice(k, k + len - ne + (i < short ? 0 : 1));
    k += d.length;
    blocks.push({ d, e: remainder(d, div) });
  }
  const all = [];
  for (let i = 0; i <= len - ne; i++) for (const b of blocks) if (i < b.d.length) all.push(b.d[i]);
  for (let i = 0; i < ne; i++) for (const b of blocks) all.push(b.e[i]);

  const size = v * 4 + 17;
  const m = Array.from({ length: size }, () => Array(size).fill(false));
  const fix = Array.from({ length: size }, () => Array(size).fill(false));
  const set = (x, y, on) => { m[y][x] = !!on; fix[y][x] = true; };

  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]])
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, r = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, r !== 2 && r !== 4);
    }
  if (v > 1) {
    const n = Math.floor(v / 7) + 2, step = Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2;
    const pos = [6];
    for (let i = 0, p = size - 7; i < n - 1; i++, p -= step) pos.splice(1, 0, p);
    pos.forEach((cx, i) => pos.forEach((cy, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
        set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
  }
  const format = mask => {
    let rem = mask;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const b = ((mask << 10) | rem) ^ 0x5412, bit = i => (b >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, 1);
  };
  format(0);
  if (v >= 7) {
    let rem = v;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const b = (v << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3), c = Math.floor(i / 3);
      set(a, c, (b >>> i) & 1); set(c, a, (b >>> i) & 1);
    }
  }
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
      if (!fix[y][x] && i < all.length * 8) { m[y][x] = !!((all[i >>> 3] >>> (7 - (i & 7))) & 1); i++; }
    }
  }
  const MASKS = [
    (x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3),
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
  ];
  const apply = k => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fix[y][x] && MASKS[k](x, y) === 0) m[y][x] = !m[y][x]; };
  const penalty = () => {
    let p = 0, dark = 0;
    for (let a = 0; a < size; a++) for (const get of [k => m[a][k], k => m[k][a]]) {
      let run = 1;
      for (let k = 1; k <= size; k++) {
        if (k < size && get(k) === get(k - 1)) run++;
        else { if (run >= 5) p += run - 2; run = 1; }
      }
      let s = '';
      for (let k = 0; k < size; k++) s += get(k) ? 1 : 0;
      p += 40 * (s.match(/(?=10111010000|00001011101)/g) || []).length;
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      dark += m[y][x];
      if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) p += 3;
    }
    return p + 10 * Math.floor(Math.abs(dark / (size * size) - 0.5) * 20);
  };
  let best = 0, min = Infinity;
  for (let k = 0; k < 8; k++) {
    apply(k); format(k);
    const p = penalty();
    if (p < min) { min = p; best = k; }
    apply(k);
  }
  apply(best); format(best);
  return m;
}
