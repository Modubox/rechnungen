// Schreibt die Zeichenbefehle aus dokument.js als PDF mit eingebetteter Schrift.
import { FONTS } from './fonts.js';
import { glyphs } from './dokument.js';

const enc = new TextEncoder();
const K = 72 / 25.4;
const n = x => String(+x.toFixed(3));
const hex4 = x => x.toString(16).padStart(4, '0');
const utf16 = s => '<feff' + [...Array(s.length)].map((_, i) => hex4(s.charCodeAt(i))).join('') + '>';
const farbe = c => [1, 3, 5].map(i => n(parseInt(c.slice(i, i + 2), 16) / 255)).join(' ') + ' rg';
export const fontBytes = f => Uint8Array.from(atob(FONTS[f].b64), c => c.charCodeAt(0));

async function packen(bytes) {
  try {
    const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
    return [new Uint8Array(await new Response(s).arrayBuffer()), ' /Filter /FlateDecode'];
  } catch { return [bytes, '']; } // älteres iOS: unkomprimiert, ebenso gültig
}

export async function alsPdf(seiten, { titel, autor }) {
  const obj = [];
  const add = (dict, stream) => obj.push({ dict, stream });
  const strom = async (bytes, extra = '') => {
    const [b, filter] = await packen(bytes);
    return add(`<< /Length ${b.length}${filter}${extra} >>`, b);
  };
  const seitenNr = seiten.map((_, i) => 18 + i * 2);
  add('<< /Type /Catalog /Pages 2 0 R /Lang (de-DE) /ViewerPreferences << /DisplayDocTitle true >> >>');
  add(`<< /Type /Pages /Count ${seiten.length} /Kids [${seitenNr.map(i => i + ' 0 R').join(' ')}] >>`);
  for (const key of ['R', 'M', 'C']) {
    const f = FONTS[key], b = obj.length + 1, ttf = fontBytes(key);
    add(`<< /Type /Font /Subtype /Type0 /BaseFont /${f.name} /Encoding /Identity-H /DescendantFonts [${b + 1} 0 R] /ToUnicode ${b + 4} 0 R >>`);
    add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${f.name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${b + 2} 0 R /CIDToGIDMap /Identity /W [0 [${f.w.join(' ')}]] >>`);
    add(`<< /Type /FontDescriptor /FontName /${f.name} /Flags 4 /FontBBox [${f.bbox.join(' ')}] /ItalicAngle 0 /Ascent ${f.asc} /Descent ${f.desc} /CapHeight 711 /StemV 90 /FontFile2 ${b + 3} 0 R >>`);
    await strom(ttf, ` /Length1 ${ttf.length}`);
    const seen = new Map(f.map.map(([c, g]) => [g, c]).reverse()), z = [...seen], teile = [];
    for (let i = 0; i < z.length; i += 100) {
      const t = z.slice(i, i + 100);
      teile.push(`${t.length} beginbfchar\n${t.map(([g, c]) => `<${hex4(g)}> <${hex4(c)}>`).join('\n')}\nendbfchar`);
    }
    await strom(enc.encode(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${teile.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`));
  }
  for (const [i, ops] of seiten.entries()) {
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.276 841.89] /Resources << /Font << /R 3 0 R /M 8 0 R /C 13 0 R >> >> /Contents ${seitenNr[i] + 1} 0 R >>`);
    const Y = y => n(841.89 - y * K);
    await strom(enc.encode(ops.map(o => o.t === 'text'
      ? `${farbe(o.c)} BT /${o.f} ${o.size} Tf ${n(o.x * K)} ${Y(o.y)} Td <${glyphs(o.s, o.f).map(hex4).join('')}> Tj ET`
      : `${farbe(o.c)} ${o.pts.map((q, j) => `${n(q[0] * K)} ${Y(q[1])} ${j ? 'l' : 'm'}`).join(' ')} h f`).join('\n')));
  }
  const d = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  add(`<< /Title ${utf16(titel)} /Author ${utf16(autor)} /CreationDate (D:${d}Z) >>`);

  const teile = [], offs = [];
  let pos = 0;
  const w = x => { const b = typeof x === 'string' ? enc.encode(x) : x; teile.push(b); pos += b.length; };
  w('%PDF-1.5\n'); w(new Uint8Array([37, 226, 227, 207, 211, 10]));
  obj.forEach((o, i) => {
    offs.push(pos);
    w(`${i + 1} 0 obj\n${o.dict}\n`);
    if (o.stream) { w('stream\n'); w(o.stream); w('\nendstream\n'); }
    w('endobj\n');
  });
  const start = pos;
  w(`xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${obj.length + 1} /Root 1 0 R /Info ${obj.length} 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(teile, { type: 'application/pdf' });
}
