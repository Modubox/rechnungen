// Aufbau der Rechnung. Erzeugt Zeichenbefehle in Millimetern (A4, Ursprung oben links);
// daraus entstehen Vorschau (SVG) und Datei (PDF) – beide sind dadurch immer identisch.
import { FONTS } from './fonts.js';
import { qrMatrix } from './qr.js';

const INK = '#1d211f', SOFT = '#5b645f', GREEN = '#17483a', TINT = '#e8f0ec', LINE = '#c9d3ce';
const PT = 25.4 / 72;
const MAPS = Object.fromEntries(Object.entries(FONTS).map(([k, f]) => [k, new Map(f.map)]));

/** Entfernt Zeichen, die die Schrift nicht kennt (z. B. Emojis). */
export const clean = s => [...String(s ?? '').normalize('NFC').replace(/ẞ/g, 'SS').replace(/[\t\u202f\u2009]/g, ' ')]
  .map(c => MAPS.R.has(c.codePointAt(0)) ? c : MAPS.R.has(c.normalize('NFD').codePointAt(0)) ? c.normalize('NFD')[0] : '').join('');
export const glyphs = (s, f) => [...s].map(c => MAPS[f].get(c.codePointAt(0)));
const width = (s, f, size) => glyphs(s, f).reduce((a, g) => a + FONTS[f].w[g], 0) / 1000 * size * PT;

const wrap = (text, f, size, max) => String(text ?? '').split('\n').flatMap(par => {
  const lines = [];
  let cur = '';
  for (let word of clean(par).split(/ +/)) {
    const t = cur ? cur + ' ' + word : word;
    if (width(t, f, size) <= max) { cur = t; continue; }
    if (cur) lines.push(cur);
    while (width(word, f, size) > max) {
      let n = word.length - 1;
      while (n > 1 && width(word.slice(0, n), f, size) > max) n--;
      lines.push(word.slice(0, n)); word = word.slice(n);
    }
    cur = word;
  }
  return [...lines, cur];
});

export const euro = c => (c < 0 ? '\u2212' : '') + (Math.abs(c) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
export const datum = iso => iso ? iso.split('-').reverse().join('.') : '';
export const menge = n => n.toLocaleString('de-DE', { maximumFractionDigits: 3 }).replace('-', '\u2212');
export const zeile = p => Math.round(Math.round(p.menge * 1000) * p.preis / 1000);
export const summe = r => r.pos.reduce((a, p) => a + zeile(p), 0);
export const plusTage = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + Number(n))).toISOString().slice(0, 10);
};
export const ibanSchoen = s => s.replace(/\s/g, '').toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');

// „RE“ direkt vor der Nummer: sonst hält die iPhone-Kamera 2026-12-003 für eine Telefonnummer.
const zweck = r => `RE${r.nr}`;

export function giroCode(r) {
  const p = r.profil;
  return ['BCD', '002', '1', 'SCT', p.bic.replace(/\s/g, ''), p.name.slice(0, 70), p.iban.replace(/\s/g, ''),
    'EUR' + (summe(r) / 100).toFixed(2), '', '', zweck(r).slice(0, 140)].join('\n');
}

export function baueRechnung(r) {
  const p = r.profil, storno = r.art === 'storno';
  const L = 25, R = 190, seiten = [];
  let ops, y;
  const text = (x, ty, s, o = {}) => {
    const f = o.f || 'R', size = o.s || 10;
    s = clean(s);
    const w = width(s, f, size);
    ops.push({ t: 'text', x: o.a === 'r' ? x - w : o.a === 'c' ? x - w / 2 : x, y: ty, s, f, size, c: o.c || INK });
  };
  const poly = (pts, c) => ops.push({ t: 'poly', pts, c });
  const rect = (x, ry, w, h, c) => poly([[x, ry], [x + w, ry], [x + w, ry + h], [x, ry + h]], c);

  const seite = () => {
    ops = []; seiten.push(ops);
    // Schwalbenschwanz-Zinken als Kopfleiste
    rect(0, 0, 210, 6, GREEN);
    for (let i = 0; i < 12; i++) { const x = i * 17.5 + 3.4; poly([[x + 1.7, 5.9], [x + 9, 5.9], [x + 10.7, 11.5], [x, 11.5]], GREEN); }
    if (seiten.length > 1) {
      text(L, 24, p.firma, { f: 'C', s: 17, c: GREEN });
      text(R, 24, `${storno ? 'Stornorechnung' : 'Rechnung'} ${r.nr}`, { s: 9.5, c: SOFT, a: 'r' });
      y = 36;
    }
  };
  const kopf = () => {
    text(L, y, 'Pos.', { f: 'M', s: 8.5, c: GREEN });
    text(38, y, 'Bezeichnung', { f: 'M', s: 8.5, c: GREEN });
    text(128, y, 'Menge', { f: 'M', s: 8.5, c: GREEN, a: 'r' });
    text(159, y, 'Einzelpreis', { f: 'M', s: 8.5, c: GREEN, a: 'r' });
    text(R, y, 'Gesamt', { f: 'M', s: 8.5, c: GREEN, a: 'r' });
    rect(L, y + 2.4, R - L, 0.5, GREEN);
    y += 9;
  };

  seite();
  text(L, 29, p.firma, { f: 'C', s: 34, c: GREEN });
  [p.name, p.strasse, `${p.plz} ${p.ort}`].forEach((s, i) => text(R, 20.5 + i * 4.5, s, { s: 9, c: SOFT, a: 'r' }));
  [p.telefon, p.email].filter(Boolean).forEach((s, i) => text(R, 35 + i * 4.5, s, { s: 9, c: SOFT, a: 'r' }));

  // Anschriftfeld passend für Fensterumschläge (DIN 5008, Form B)
  text(L, 49, [p.firma, p.strasse, `${p.plz} ${p.ort}`].join(' · '), { s: 6.8, c: SOFT });
  const k = r.kunde;
  let ay = 58;
  wrap([k.name, k.zusatz, k.strasse, k.ort].filter(Boolean).join('\n'), 'R', 11, 80).slice(0, 7).forEach((s, i) => { text(L, ay, s, { s: 11, f: i ? 'R' : 'M' }); ay += 5; });

  const infos = [
    [storno ? 'Stornonummer' : 'Rechnungsnummer', r.nr], [storno ? 'Datum' : 'Rechnungsdatum', datum(r.datum)],
    r.leistungBis && r.leistungBis !== r.leistungVon
      ? ['Leistungszeitraum', `${datum(r.leistungVon)} – ${datum(r.leistungBis)}`] : ['Leistungsdatum', datum(r.leistungVon)],
    ['Steuernummer', p.steuernummer],
  ];
  infos.forEach(([a, b], i) => { text(118, 58 + i * 5.6, a, { s: 9, c: SOFT }); text(R, 58 + i * 5.6, b, { s: 9.5, f: 'M', a: 'r' }); });
  rect(0, 105, 5, 0.2, LINE); rect(0, 210, 5, 0.2, LINE); // Falzmarken

  text(L, 104, storno ? 'Stornorechnung' : 'Rechnung', { f: 'C', s: 27 });
  y = 112;
  const intro = storno ? `Hiermit storniere ich die Rechnung ${r.bezug.nr} vom ${datum(r.bezug.datum)} vollständig.`
    : r.einleitung || 'Vielen Dank für Ihren Auftrag. Folgende Leistungen stelle ich Ihnen in Rechnung:';
  wrap((r.projekt ? `Projekt: ${r.projekt}\n` : '') + intro, 'R', 10, R - L).forEach(s => { text(L, y, s); y += 5; });
  y += 7;
  kopf();

  r.pos.forEach((q, i) => {
    const [erste, ...rest] = q.text.split('\n'), fett = wrap(erste, 'M', 10, 72);
    const z = [...fett, ...(rest.length ? wrap(rest.join('\n'), 'R', 10, 72) : [])], h = z.length * 4.8 + 4.4;
    if (y + h > 274) { seite(); kopf(); }
    text(L, y, String(i + 1), { c: SOFT });
    z.forEach((s, j) => text(38, y + j * 4.8, s, { f: j < fett.length ? 'M' : 'R' }));
    text(128, y, `${menge(q.menge)} ${q.einheit || ''}`.trim(), { a: 'r' });
    text(159, y, euro(q.preis), { a: 'r' });
    text(R, y, euro(zeile(q)), { a: 'r' });
    rect(L, y + h - 6, R - L, 0.2, LINE);
    y += h;
  });

  const notiz = r.notiz ? wrap(r.notiz, 'R', 10, R - L) : [];
  const gesamt = summe(r), qr = !storno && gesamt > 0 && p.iban;
  if (y + 27 + (notiz.length ? notiz.length * 4.8 + 4 : 0) + (storno ? 24 : 58) > 286) { seite(); }
  rect(108, y - 2, R - 108, 13, TINT);
  text(113, y + 6.3, storno ? 'Stornobetrag' : 'Gesamtbetrag', { f: 'M', s: 10.5, c: GREEN });
  text(185, y + 7.1, euro(gesamt), { f: 'C', s: 21, c: GREEN, a: 'r' });
  y += 18;
  text(L, y, 'Gemäß § 19 Abs. 1 UStG wird keine Umsatzsteuer berechnet (Steuerbefreiung für Kleinunternehmer).', { s: 9, c: SOFT });
  y += 9;
  if (notiz.length) { notiz.forEach(s => { text(L, y, s); y += 4.8; }); y += 4; }

  if (!storno) {
    const top = y;
    text(L, y + 2, r.ziel > 0 ? `Bitte überweisen Sie den Betrag bis zum ${datum(plusTage(r.datum, r.ziel))} ohne Abzug.` : 'Der Betrag ist sofort ohne Abzug fällig.', { f: 'M' });
    y += 10;
    [['Empfänger', p.name], ['IBAN', ibanSchoen(p.iban)], ['BIC', p.bic], ['Bank', p.bank], ['Verwendungszweck', zweck(r)]]
      .filter(z => z[1]).forEach(([a, b]) => { text(L, y, a, { s: 9, c: SOFT }); text(56, y, b, { s: 9.5 }); y += 5.4; });
    if (qr) {
      const m = qrMatrix(giroCode(r)), s = 30 / m.length;
      m.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i]) { let e = i; while (row[e + 1]) e++; ops.push({ t: 'poly', c: '#000000', pts: [[160 + i * s, top + j * s], [160 + (e + 1) * s, top + j * s], [160 + (e + 1) * s, top + (j + 1) * s], [160 + i * s, top + (j + 1) * s]] }); i = e; } });
      text(175, top + 34.8, 'In der Banking-App scannen,', { s: 6.6, f: 'M', a: 'c' });
      text(175, top + 37.8, 'nicht mit der Handykamera', { s: 6.6, c: SOFT, a: 'c' });
    }
    y = Math.max(y, top + 40) + 4;
  }
  text(L, y, storno ? 'Mit freundlichen Grüßen' : 'Vielen Dank für Ihr Vertrauen!');
  if (!storno) { y += 5.2; text(L, y, 'Mit freundlichen Grüßen'); }
  text(L, y + 8, p.name, { f: 'M' });

  if (seiten.length > 1) seiten.forEach((s, i) => { ops = s; text(R, 290, `Seite ${i + 1} von ${seiten.length}`, { s: 8, c: SOFT, a: 'r' }); });
  return seiten;
}

const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const alsSvg = seiten => seiten.map((ops, i) => `<svg viewBox="0 0 210 297" role="img" aria-label="Rechnung Seite ${i + 1}">` + ops.map(o => o.t === 'text'
  ? `<text x="${o.x.toFixed(2)}" y="${o.y.toFixed(2)}" font-family="JT-${o.f}" font-size="${(o.size * PT).toFixed(3)}" fill="${o.c}" xml:space="preserve">${esc(o.s)}</text>`
  : `<path shape-rendering="${o.c === '#000000' ? 'crispEdges' : 'auto'}" d="M${o.pts.map(q => q.map(n => n.toFixed(3)).join(' ')).join('L')}Z" fill="${o.c}"/>`).join('') + '</svg>').join('');
