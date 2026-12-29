import { baueRechnung, alsSvg, euro, datum, menge, zeile, summe, plusTage, ibanSchoen } from './dokument.js';
import { alsPdf, fontBytes } from './pdf.js';

const VERSION = 6;

/* ---------- Daten (bleiben ausschließlich auf diesem Gerät) ---------- */
const KEY = 'jt-rechnungen';
const LEER = { v: 1, profil: null, kunden: [], artikel: [], rechnungen: [], nummern: {}, backup: 0, entwurf: null };
let db = { ...LEER }, defekt = false;
try { db = { ...LEER, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { defekt = true; }
const speichern = () => {
  try { localStorage.setItem(KEY, JSON.stringify(db)); return true; }
  catch { toast('Speichern fehlgeschlagen. Bitte eine Sicherung erstellen.'); return false; }
};

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const heute = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
let toastZeit;
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('an'); clearTimeout(toastZeit); toastZeit = setTimeout(() => e.classList.remove('an'), 3500); };

/** „1.275,50“, „1275.5“, „1.275“ → Zahl; ungültig → NaN */
const zahl = s => {
  s = String(s ?? '').replace(/[\s€']/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return /^\d+(\.\d*)?$|^\.\d+$/.test(s) ? Number(s) : NaN;
};
const cent = s => Math.round(zahl(s) * 100);
const ibanOk = s => {
  s = s.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s) || (s.startsWith('DE') && s.length !== 22)) return false;
  return [...(s.slice(4) + s.slice(0, 4))].reduce((r, c) => Number(String(r) + parseInt(c, 36)) % 97, 0) === 1;
};

/** Laufende Nummer beginnt jeden Monat neu: 2026-11-001 */
const naechsteNr = iso => {
  const m = iso.slice(0, 7);
  const max = db.rechnungen.reduce((a, r) => { const t = r.nr.match(/^(\d{4}-\d{2})-(\d+)$/); return t && t[1] === m ? Math.max(a, +t[2]) : a; }, db.nummern[m] || 0);
  return `${m}-${String(max + 1).padStart(3, '0')}`;
};
const finde = i => db.rechnungen.find(r => r.id === i);
const status = r => r.art === 'storno' ? ['storniert', 'Storno'] : r.status === 'storniert' ? ['storniert', 'Storniert']
  : r.status === 'bezahlt' ? ['bezahlt', 'Bezahlt'] : plusTage(r.datum, r.ziel) < heute() ? ['faellig', 'Überfällig'] : ['', 'Offen'];
const marke = r => { const [c, t] = status(r); return `<span class="marke ${c}">${t}</span>`; };

/* ---------- Ansichten ---------- */
let sicht = { name: 'start' };
let updateDa = false;
const gehe = (name, mehr = {}) => { if (updateDa && name === 'start') return location.reload(); sicht = { name, ...mehr }; zeichne(); scrollTo(0, 0); };
const kopf = (titel, zurueck, rechts = '') => `<header class="${zurueck ? 'unter' : ''}"><div class="reihe">${zurueck ? `<button class="zurueck" data-a="${zurueck}">‹ Zurück</button>` : ''}<h1>${esc(titel)}</h1>${rechts}</div></header>`;
const feld = (name, label, wert, attr = '') => `<label>${label}<input name="${name}" value="${esc(wert)}" ${attr}></label>`;

const MAILFELD = 'type="email" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"';

const ansichten = {
  installieren: () => `${kopf('Rechnungen')}<main><div class="karte">
    <p><b>Zuerst zum Home-Bildschirm hinzufügen</b></p>
    <ol class="schritte"><li>Unten in der Adressleiste auf das <b>Menü-Symbol</b> tippen (Striche links neben der Adresse), dann auf <b>„Teilen“</b>. Bei älterem iOS ist es direkt das Quadrat mit Pfeil nach oben.</li>
    <li>Nach unten zu <b>„Zum Home-Bildschirm“</b> gehen (falls nötig erst <b>„Mehr anzeigen“</b> tippen) und <b>„Hinzufügen“</b> tippen.</li>
    <li>Safari schließen und die App über das <b>neue Symbol</b> öffnen.</li></ol>
    <p class="klein">Wichtig: Richte die App erst dort ein. Safari und die App auf dem Home-Bildschirm speichern getrennt voneinander.</p></div>
    <button class="btn leise" data-a="trotzdem">Nur kurz im Browser ansehen</button></main>`,

  einrichten: () => `${kopf('Rechnungen')}<main>${defekt ? '<div class="hinweis">Die gespeicherten Daten sind nicht lesbar. Bitte lade deine letzte Sicherung.</div>' : ''}<div class="karte">
    <label>Einrichtungscode<textarea name="code" rows="4" placeholder="Code aus der Nachricht hier einfügen" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea></label>
    <p class="klein">Den Code hast du als Nachricht bekommen. Gedrückt halten, kopieren und hier einfügen.</p></div>
    <button class="btn voll" data-a="code">App einrichten</button>
    <button class="btn" data-a="laden">Sicherung laden</button>
    <button class="btn leise" data-a="daten">Daten selbst eintippen</button></main>`,

  start: () => {
    const echte = db.rechnungen.filter(r => r.art !== 'storno' && r.status !== 'storniert'), jahr = heute().slice(0, 4);
    const sum = l => euro(l.reduce((a, r) => a + summe(r), 0));
    const sortiert = [...db.rechnungen].sort((a, b) => b.datum.localeCompare(a.datum) || b.nr.localeCompare(a.nr, 'de', { numeric: true }));
    const monate = Map.groupBy ? Map.groupBy(sortiert, r => r.datum.slice(0, 7)) : sortiert.reduce((m, r) => { const k = r.datum.slice(0, 7); m.has(k) ? m.get(k).push(r) : m.set(k, [r]); return m; }, new Map());
    const ungesichert = db.rechnungen.length - db.backup;
    return `${kopf(db.profil.firma, '', '<button data-a="einstellungen">Mehr</button>')}<main>
    ${ungesichert >= 5 ? `<div class="hinweis">${ungesichert} Rechnungen sind noch nicht gesichert. Geht das Handy verloren, sind sie weg.<button class="btn" data-a="sichern">Jetzt sichern</button></div>` : ''}
    <div class="zahlen"><div><span>Offen</span><b>${sum(echte.filter(r => r.status === 'offen'))}</b></div><div><span>Berechnet ${jahr}</span><b>${sum(echte.filter(r => r.datum.startsWith(jahr)))}</b></div></div>
    <button class="btn voll" data-a="neu">${db.entwurf ? 'Entwurf weiterschreiben' : 'Neue Rechnung'}</button>
    ${sortiert.length ? [...monate].map(([m, l]) => `<h2>${new Date(m + '-15').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</h2><ul class="liste">${l.map(r => `<li><button data-a="zeigen" data-id="${r.id}"><span class="l"><b>${esc(r.kunde.name)}</b><small>${esc(r.nr)}</small></span><span class="r"><b>${euro(summe(r))}</b>${marke(r)}</span></button></li>`).join('')}</ul>`).join('')
      : '<p class="leer">Hier erscheinen deine fertigen Rechnungen.</p>'}</main>`;
  },

  editor: () => {
    const e = db.entwurf, k = e.kunde;
    const zuletzt = new Map();
    [...db.rechnungen].reverse().filter(r => r.art !== 'storno').flatMap(r => r.pos).concat(db.artikel).forEach(p => { if (!zuletzt.has(p.text)) zuletzt.set(p.text, p); });
    sicht.artikel = [...zuletzt.values()].slice(0, 12);
    return `${kopf(e.id ? 'Rechnung bearbeiten' : 'Neue Rechnung', 'start', '<button data-a="verwerfen">Verwerfen</button>')}<main>
    <h2 style="margin-top:0">Kunde</h2>
    ${db.kunden.length ? `<div class="chips">${[...db.kunden].reverse().map(x => `<button data-a="kunde" data-id="${x.id}">${esc(x.name)}</button>`).join('')}</div>` : ''}
    <div class="karte" data-g="kunde">${feld('name', 'Name oder Firma', k.name, 'autocomplete="off"')}${feld('zusatz', 'Zusatz, z. B. Ansprechpartner (freiwillig)', k.zusatz, 'autocomplete="off"')}${feld('strasse', 'Straße und Hausnummer', k.strasse, 'autocomplete="off"')}${feld('ort', 'PLZ und Ort', k.ort, 'autocomplete="off"')}${feld('email', 'E-Mail (freiwillig)', k.email, MAILFELD)}</div>
    <div class="karte" data-g="kopf">${feld('projekt', 'Projekt oder Baustelle (freiwillig)', e.projekt, 'autocomplete="off" placeholder="z. B. Musterstraße 5 in Bünde"')}</div>
    <h2>Leistungen</h2>
    ${sicht.artikel.length ? `<div class="chips">${sicht.artikel.map((p, i) => `<button data-a="artikel" data-i="${i}">${esc(p.text.split('\n')[0])} · ${euro(p.preis)}</button>`).join('')}</div>` : ''}
    ${e.pos.map((p, i) => `<div class="karte" data-g="pos" data-i="${i}"><div class="poskopf"><b>Position ${i + 1}</b>${e.pos.length > 1 ? `<button class="text rot" data-a="posweg" data-i="${i}">Entfernen</button>` : ''}</div>
      <label>Bezeichnung<textarea name="text" rows="2">${esc(p.text)}</textarea></label>
      <div class="zwei drei">${feld('menge', 'Menge', p.menge, 'inputmode="decimal" autocomplete="off"')}<label>Einheit<select name="einheit">${[...new Set(['Stück', 'Std.', 'm', 'm²', 'pauschal', '', p.einheit])].map(u => `<option value="${esc(u)}" ${u === p.einheit ? 'selected' : ''}>${esc(u) || 'keine'}</option>`).join('')}</select></label>${feld('preis', 'Einzelpreis €', p.preis, 'inputmode="decimal" autocomplete="off" placeholder="0,00"')}</div>
      <div class="possumme"></div></div>`).join('')}
    <button class="btn" data-a="posneu">Weitere Position</button>
    <h2>Rechnungsdaten</h2>
    <div class="karte" data-g="kopf">${feld('nr', 'Rechnungsnummer', e.nr, 'autocomplete="off"')}
      ${feld('datum', 'Rechnungsdatum', e.datum, 'type="date"')}
      <div class="zwei">${feld('leistungVon', 'Geleistet am', e.leistungVon, 'type="date"')}${feld('leistungBis', 'bis (freiwillig)', e.leistungBis, 'type="date"')}</div>
      ${feld('ziel', 'Zahlungsziel in Tagen', e.ziel, 'inputmode="numeric"')}
      <label>Anmerkung (freiwillig)<textarea name="notiz" rows="2">${esc(e.notiz)}</textarea></label></div>
    </main><div class="leiste"><div><span>Gesamt<b id="gesamt"></b></span><button class="btn voll" data-a="fertig">PDF erstellen</button></div></div>`;
  },

  zeigen: () => {
    const r = finde(sicht.id), offen = r.status === 'offen', st = r.art === 'storno';
    return `${kopf(r.nr, 'start')}<main><div class="status"><span>${esc(r.kunde.name)}</span>${marke(r)}</div>
    ${r.art === 'rechnung' && r.status === 'storniert' ? '' : '<button class="btn voll" data-a="mail">E-Mail schreiben</button>'}
    <button class="btn" data-a="teilen">PDF senden oder speichern</button>
    ${offen && !st ? '<button class="btn" data-a="bezahlt">Als bezahlt markieren</button>' : ''}
    <div class="blatt" style="margin-top:16px">${alsSvg(baueRechnung(r))}</div>
    ${st ? '' : '<button class="btn" data-a="kopieren">Als Vorlage für neue Rechnung</button>'}
    ${r.status === 'bezahlt' ? '<button class="btn" data-a="offen">Doch noch offen</button>' : ''}
    ${!r.geteilt && !st && r.status !== 'storniert' ? '<button class="btn" data-a="bearbeiten">Bearbeiten</button><button class="btn rot" data-a="loeschen">Rechnung löschen</button>' : ''}
    ${r.geteilt && !st && r.status !== 'storniert' ? '<button class="btn rot" data-a="stornieren">Rechnung stornieren</button><p class="klein">Verschickte Rechnungen lassen sich nicht mehr ändern. Bei einem Fehler: stornieren und als Vorlage neu schreiben.</p>' : ''}</main>`;
  },

  mail: () => {
    const r = finde(sicht.id), m = mailEntwurf(r);
    return `${kopf('E-Mail schreiben', 'zurueckzurrechnung')}<main><div class="karte">
    ${feld('an', 'E-Mail-Adresse vom Kunden', mailAdresse(r), MAILFELD)}${feld('betreff', 'Betreff', m.betreff, 'autocomplete="off"')}
    <label>Text<textarea name="mailtext" rows="17">${esc(m.text)}</textarea></label></div>
    <button class="btn voll" data-a="mailpdf">Mail mit PDF öffnen</button>
    <p class="klein">Im Menü auf <b>Mail</b> tippen. PDF und Text sind schon drin. Die Adresse ist kopiert: bei „An“ gedrückt halten und einsetzen. Den Betreff trägst du dort selbst ein.</p>
    <button class="btn" data-a="mailohne" style="margin-top:18px">Mail ohne PDF öffnen</button>
    <p class="klein">Adresse, Betreff und Text sind schon drin. Das PDF musst du dort selbst anhängen.</p></main>`;
  },

  einstellungen: () => `${kopf('Mehr', 'start')}<main>
    <button class="btn voll" data-a="sichern">Sicherung erstellen</button>
    <button class="btn" data-a="laden">Sicherung laden</button>
    <p class="klein">Die Sicherung enthält alle Kunden und Rechnungen. Am besten in „Dateien“ auf iCloud Drive ablegen. ${db.rechnungen.length} ${db.rechnungen.length === 1 ? 'Rechnung' : 'Rechnungen'}, davon ${Math.min(db.backup, db.rechnungen.length)} gesichert.</p>
    <h2>Rechnung einfügen</h2><button class="btn" data-a="einfuegen">Code aus Nachricht einfügen</button>
    <h2>Kunden</h2>${db.kunden.length ? `<ul class="liste">${db.kunden.map(k => `<li><button data-a="kundeweg" data-id="${k.id}"><span class="l"><b>${esc(k.name)}</b><small>${esc(k.strasse)}, ${esc(k.ort)}</small></span><span style="color:var(--red)">Entfernen</span></button></li>`).join('')}</ul>` : '<p class="leer">Noch keine Kunden gespeichert.</p>'}
    <h2>Eigene Angaben</h2><button class="btn" data-a="daten">Name, Adresse und Bank ändern</button><p class="klein">App-Version ${VERSION}. Updates kommen beim Öffnen automatisch, wenn Internet da ist.</p></main>`,

  einfuegen: () => `${kopf('Rechnung einfügen', 'einstellungen')}<main><div class="karte">
    <label>Code<textarea name="code" rows="4" placeholder="Code aus der Nachricht hier einfügen" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea></label>
    <p class="klein">Die Rechnung kommt zu deinen anderen dazu. Es wird nichts überschrieben.</p></div>
    <button class="btn voll" data-a="code">Rechnung hinzufügen</button></main>`,

  daten: () => {
    const p = db.profil || { ziel: 14 };
    return `${kopf('Eigene Angaben', db.profil ? 'einstellungen' : 'start')}<main><div class="karte" data-g="profil">
    ${feld('firma', 'Firmenname', p.firma)}${feld('name', 'Vor- und Nachname (Kontoinhaber)', p.name)}${feld('strasse', 'Straße und Hausnummer', p.strasse)}
    <div class="zwei plz">${feld('plz', 'PLZ', p.plz, 'inputmode="numeric"')}${feld('ort', 'Ort', p.ort)}</div>
    ${feld('telefon', 'Telefon', p.telefon, 'type="tel"')}${feld('email', 'E-Mail', p.email, 'type="email"')}${feld('steuernummer', 'Steuernummer', p.steuernummer)}</div>
    <div class="karte" data-g="profil">${feld('iban', 'IBAN', p.iban ? ibanSchoen(p.iban) : '', 'autocapitalize="characters" autocomplete="off"')}${feld('bic', 'BIC', p.bic, 'autocapitalize="characters" autocomplete="off"')}${feld('bank', 'Bank', p.bank)}${feld('ziel', 'Übliches Zahlungsziel in Tagen', p.ziel, 'inputmode="numeric"')}</div>
    <button class="btn voll" data-a="datenspeichern">Speichern</button><p class="klein">Änderungen gelten für neue Rechnungen. Fertige bleiben, wie sie sind.</p></main>`;
  },
};

const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
let imBrowser = false, pdf = null;

function zeichne() {
  if (!db.profil && sicht.name !== 'daten') sicht = { name: iphone && !standalone && !imBrowser ? 'installieren' : 'einrichten' };
  if (sicht.name === 'editor' && !db.entwurf) sicht = { name: 'start' };
  app.className = sicht.name === 'editor' ? 'mitleiste' : '';
  app.innerHTML = ansichten[sicht.name]();
  pdf = null;
  if (sicht.name === 'editor') summen();
  if (['zeigen', 'mail'].includes(sicht.name)) pdfVorbereiten(finde(sicht.id)); // vorab, damit das Teilen-Menü direkt aufgeht
}
function summen() {
  let g = 0;
  db.entwurf.pos.forEach((p, i) => {
    const t = { menge: zahl(p.menge), preis: cent(p.preis) }, s = zeile(t);
    if (s) g += s;
    $(`[data-g=pos][data-i="${i}"] .possumme`).textContent = Number.isFinite(s) ? euro(s) : '';
  });
  $('#gesamt').textContent = euro(g);
}

/* ---------- PDF und Teilen ---------- */
const dateiname = r => `${r.art === 'storno' ? 'Storno' : 'Rechnung'}_${r.nr}_${r.kunde.name}`.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/-+$/, '').slice(0, 80) + '.pdf';
async function pdfErzeugen(r) {
  const blob = await alsPdf(baueRechnung(r), { titel: `${r.art === 'storno' ? 'Stornorechnung' : 'Rechnung'} ${r.nr}`, autor: r.profil.firma });
  return new File([blob], dateiname(r), { type: 'application/pdf' });
}
const pdfVorbereiten = r => { pdf = { id: r.id, datei: null, p: pdfErzeugen(r) }; const h = pdf; h.p.then(f => (h.datei = f), () => {}); };
/** true = geteilt oder gespeichert, false = abgebrochen */
async function teilen(datei, mehr = {}) {
  const inhalt = { files: [datei], ...mehr };
  if (navigator.canShare?.(inhalt)) {
    try { await navigator.share(inhalt); return true; }
    catch (e) { if (e.name === 'AbortError') return false; if (e.name !== 'NotAllowedError') console.error(e); }
  }
  const a = document.createElement('a'), url = URL.createObjectURL(datei);
  a.href = url; a.download = datei.name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

/* ---------- E-Mail ---------- */
const mailOk = s => /^[^\s@,;<>?&]+@[^\s@,;<>?&]+\.[^\s@,;<>?&]+$/.test(s);
const mailAdresse = r => r.kunde.email || db.kunden.find(k => k.name.toLowerCase() === r.kunde.name.toLowerCase())?.email || '';
/** Betreff und Text mit den Absenderdaten als Briefkopf; alles aus der Rechnung selbst. */
function mailEntwurf(r) {
  const p = r.profil, st = r.art === 'storno';
  const briefkopf = [p.firma, p.name !== p.firma && p.name, `${p.strasse}, ${p.plz} ${p.ort}`, p.telefon && `Telefon: ${p.telefon}`, p.email && `E-Mail: ${p.email}`].filter(Boolean).join('\n');
  const projekt = r.projekt ? ` (Projekt: ${r.projekt})` : '';
  const inhalt = st ? `im Anhang finden Sie die Stornorechnung ${r.nr} zur Rechnung ${r.bezug.nr} vom ${datum(r.bezug.datum)}${projekt}.`
    : `vielen Dank für Ihren Auftrag. Im Anhang finden Sie die Rechnung ${r.nr} vom ${datum(r.datum)} über ${euro(summe(r))}${projekt}.\n\n`
      + (r.status === 'bezahlt' ? 'Der Betrag ist bereits bezahlt.' : r.ziel > 0 ? `Bitte überweisen Sie den Betrag bis zum ${datum(plusTage(r.datum, r.ziel))}. Die Bankverbindung steht auf der Rechnung.` : 'Der Betrag ist sofort fällig. Die Bankverbindung steht auf der Rechnung.');
  return {
    betreff: `${st ? 'Stornorechnung' : 'Rechnung'} ${r.nr} – ${p.firma}`,
    text: `${briefkopf}\n${'–'.repeat(24)}\n\nGuten Tag ${r.kunde.name},\n\n${inhalt}\n\nBei Fragen melden Sie sich gern.\n\nMit freundlichen Grüßen\n${p.name}`,
  };
}
/** Liest die Mail-Ansicht aus und merkt sich die Adresse beim Kunden. null = Adresse falsch. */
function mailLesen(r) {
  const w = n => $(`[name=${n}]`).value.trim(), an = w('an');
  if (an && !mailOk(an)) { const el = $('[name=an]'); el.classList.add('fehler'); el.focus(); toast('Die E-Mail-Adresse stimmt nicht. Bitte prüfen.'); return null; }
  const k = db.kunden.find(x => x.name.toLowerCase() === r.kunde.name.toLowerCase());
  r.kunde.email = an; if (k) k.email = an;
  speichern();
  return { an, betreff: w('betreff'), text: w('mailtext') };
}

/* ---------- Einrichten und Sicherung ---------- */
function einlesen(text) {
  let neu;
  try {
    text = text.trim();
    if (!text.startsWith('{')) {
      const b64 = text.replace(/\s/g, '').match(/jt1:([A-Za-z0-9+/=]+)/i)[1];
      text = new TextDecoder().decode(Uint8Array.from(atob(b64), c => c.charCodeAt(0)));
    }
    neu = JSON.parse(text);
    const gut = r => r.id && r.nr && r.datum && r.kunde && r.profil && Array.isArray(r.pos);
    if (!(neu.rechnungen || []).every(gut)) throw 0;
    if (neu.typ === 'rechnung' ? !neu.rechnungen?.length : !neu.profil?.name || !neu.profil.iban) throw 0;
  } catch { return toast('Das passt nicht. Bitte den ganzen Code oder die richtige Datei verwenden.'); }
  if (neu.typ === 'rechnung') return hinzufuegen(neu);
  if (sicht.name === 'einfuegen') return toast('Das ist kein Rechnungscode. Sicherungen bitte unter „Mehr“ laden.');
  if (db.rechnungen.length && !confirm(`Deine jetzigen ${db.rechnungen.length} Rechnungen werden durch die Sicherung mit ${(neu.rechnungen || []).length} Rechnungen ersetzt. Fortfahren?`)) return;
  db = { ...LEER, ...neu };
  db.kunden = db.kunden.map(k => ({ id: id(), ...k }));
  db.backup = db.rechnungen.length;
  defekt = false;
  speichern(); gehe('start'); toast('Alles eingerichtet.');
}
/** Einzelne Rechnungen ergänzen, ohne vorhandene Daten zu ersetzen. */
function hinzufuegen(neu) {
  if (!db.profil) return toast('Bitte zuerst den Einrichtungscode einfügen, danach diesen Code.');
  const doppelt = neu.rechnungen.find(r => db.rechnungen.some(x => x.id === r.id || x.nr === r.nr));
  if (doppelt) return toast(`Rechnung ${doppelt.nr} ist schon in der App.`);
  db.rechnungen.push(...neu.rechnungen);
  for (const r of neu.rechnungen) if (!db.kunden.some(k => k.name.toLowerCase() === r.kunde.name.toLowerCase())) db.kunden.push({ zusatz: '', ...r.kunde, id: id() });
  // Ein offener Entwurf darf nicht dieselbe Nummer behalten.
  const e = db.entwurf;
  if (e && !e.id && !e.nrFest) e.nr = naechsteNr(e.datum);
  if (speichern()) { gehe('zeigen', { id: neu.rechnungen[0].id }); toast('Rechnung hinzugefügt.'); }
}
$('#datei').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (f) einlesen(await f.text()); });

/* ---------- Eingaben ---------- */
app.addEventListener('input', ev => {
  const g = ev.target.closest('[data-g]'), n = ev.target.name, w = ev.target.value, e = db.entwurf;
  ev.target.classList.remove('fehler');
  if (!g || sicht.name !== 'editor') return;
  if (g.dataset.g === 'kunde') e.kunde[n] = w;
  if (g.dataset.g === 'pos') { e.pos[g.dataset.i][n] = w; summen(); }
  if (g.dataset.g === 'kopf') {
    e[n] = w;
    if (n === 'nr') e.nrFest = true;
    if (n === 'datum' && w && !e.nrFest) $('[name=nr]').value = e.nr = naechsteNr(w);
  }
  speichern();
});

function pruefen() {
  const e = db.entwurf, f = [];
  const fehlt = (sel, t) => { const el = $(sel); el.classList.add('fehler'); f.push([el, t]); };
  const K = n => `[data-g=kunde] [name=${n}]`, H = n => `[data-g=kopf] [name=${n}]`;
  if (!e.kunde.name.trim()) fehlt(K('name'), 'Der Name des Kunden fehlt.');
  if (!e.kunde.strasse.trim()) fehlt(K('strasse'), 'Die Straße des Kunden fehlt.');
  if (!/^\S+\s+\S/.test(e.kunde.ort.trim())) fehlt(K('ort'), 'PLZ und Ort des Kunden fehlen.');
  e.pos.forEach((p, i) => {
    const P = n => `[data-g=pos][data-i="${i}"] [name=${n}]`;
    if (!p.text.trim()) fehlt(P('text'), `Position ${i + 1}: Bezeichnung fehlt.`);
    if (!(zahl(p.menge) > 0)) fehlt(P('menge'), `Position ${i + 1}: Menge prüfen.`);
    if (!(cent(p.preis) > 0)) fehlt(P('preis'), `Position ${i + 1}: Preis prüfen.`);
  });
  if (e.kunde.email?.trim() && !mailOk(e.kunde.email.trim())) fehlt(K('email'), 'Die E-Mail-Adresse stimmt nicht. Bitte prüfen.');
  if (!e.nr.trim()) fehlt(H('nr'), 'Die Rechnungsnummer fehlt.');
  else if (db.rechnungen.some(r => r.nr === e.nr.trim() && r.id !== e.id)) fehlt(H('nr'), `Die Nummer ${e.nr.trim()} gibt es schon.`);
  if (!e.datum) fehlt(H('datum'), 'Das Rechnungsdatum fehlt.');
  if (!e.leistungVon) fehlt(H('leistungVon'), 'Bitte eintragen, wann die Arbeit gemacht wurde.');
  if (e.leistungBis && e.leistungBis < e.leistungVon) fehlt(H('leistungBis'), 'Das Enddatum liegt vor dem Anfang.');
  if (!/^\d{1,3}$/.test(String(e.ziel).trim())) fehlt(H('ziel'), 'Zahlungsziel bitte in Tagen eintragen.');
  if (f.length) { f[0][0].scrollIntoView({ block: 'center' }); f[0][0].focus({ preventScroll: true }); toast(f[0][1]); }
  return !f.length;
}
const leerePos = () => ({ text: '', menge: '1', einheit: 'Stück', preis: '' });
const alsEingabe = p => ({ text: p.text, menge: menge(p.menge).replace(/\./g, ''), einheit: p.einheit ?? 'Stück', preis: (p.preis / 100).toFixed(2).replace('.', ',') });
const entwurf = mehr => {
  const d = heute();
  return { kunde: { name: '', zusatz: '', strasse: '', ort: '', email: '' }, pos: [leerePos()], nr: naechsteNr(d), datum: d, leistungVon: d, leistungBis: '', ziel: db.profil.ziel ?? 14, projekt: '', notiz: '', ...mehr };
};
const entwurfFrei = () => !db.entwurf || confirm('Es gibt noch einen angefangenen Entwurf. Soll er ersetzt werden?');

const aktionen = {
  trotzdem: () => { imBrowser = true; gehe('einrichten'); },
  code: () => einlesen($('[name=code]').value),
  laden: () => $('#datei').click(),
  start: () => gehe('start'),
  einstellungen: () => gehe('einstellungen'),
  einfuegen: () => gehe('einfuegen'),
  daten: () => gehe('daten'),
  zeigen: d => gehe('zeigen', { id: d.id }),
  neu: () => { db.entwurf ||= entwurf(); speichern(); gehe('editor'); },
  verwerfen: () => { if (confirm('Eingaben wirklich verwerfen?')) { db.entwurf = null; speichern(); gehe('start'); } },
  kunde: d => { const { id: _, ...k } = db.kunden.find(x => x.id === d.id); db.entwurf.kunde = { name: '', zusatz: '', strasse: '', ort: '', email: '', ...k }; speichern(); neuzeichnen(); },
  artikel: d => {
    const p = alsEingabe({ ...sicht.artikel[d.i], menge: 1 }), pos = db.entwurf.pos, l = pos.at(-1);
    if (!l.text.trim() && !l.preis) pos[pos.length - 1] = p; else pos.push(p);
    speichern(); neuzeichnen();
  },
  posneu: () => { db.entwurf.pos.push(leerePos()); speichern(); neuzeichnen(); $(`[data-g=pos][data-i="${db.entwurf.pos.length - 1}"] textarea`).focus(); },
  posweg: d => { db.entwurf.pos.splice(d.i, 1); speichern(); neuzeichnen(); },
  fertig: () => {
    if (!pruefen()) return;
    const e = db.entwurf, t = s => String(s ?? '').trim();
    const kunde = Object.fromEntries(Object.entries(e.kunde).map(([k, v]) => [k, t(v)]));
    const r = {
      id: e.id || id(), art: 'rechnung', status: 'offen', geteilt: false, nr: t(e.nr), datum: e.datum, leistungVon: e.leistungVon, leistungBis: e.leistungBis,
      ziel: Number(e.ziel), projekt: t(e.projekt), notiz: t(e.notiz), kunde, profil: { ...db.profil },
      pos: e.pos.map(p => ({ text: t(p.text), menge: zahl(p.menge), einheit: p.einheit, preis: cent(p.preis) })),
    };
    const alt = db.kunden.find(k => k.name.toLowerCase() === kunde.name.toLowerCase());
    db.kunden = [...db.kunden.filter(k => k !== alt), { ...kunde, email: kunde.email || alt?.email || '', id: alt?.id || id() }];
    const i = db.rechnungen.findIndex(x => x.id === r.id);
    i < 0 ? db.rechnungen.push(r) : (db.rechnungen[i] = r);
    db.entwurf = null;
    if (speichern()) gehe('zeigen', { id: r.id });
  },
  teilen: async (_, b) => {
    const r = finde(sicht.id);
    b.disabled = true;
    try {
      const datei = pdf.datei || await pdf.p;
      if (await teilen(datei) && !r.geteilt) { r.geteilt = true; speichern(); if (sicht.id === r.id) neuzeichnen(); }
    } catch (e) { console.error(e); toast('Das PDF konnte nicht erstellt werden.'); }
    b.disabled = false;
  },
  mail: () => gehe('mail', { id: sicht.id }),
  zurueckzurrechnung: () => gehe('zeigen', { id: sicht.id }),
  mailpdf: async (_, b) => {
    const r = finde(sicht.id), m = mailLesen(r);
    if (!m) return;
    b.disabled = true;
    try {
      if (m.an) navigator.clipboard?.writeText(m.an).catch(() => {});
      const datei = pdf.datei || await pdf.p;
      // iOS übernimmt nur Datei und Text; Betreff und Empfänger kann eine Web-App dort nicht setzen.
      if (await teilen(datei, { text: m.text }) && !r.geteilt) { r.geteilt = true; speichern(); }
    } catch (e) { console.error(e); toast('Das PDF konnte nicht erstellt werden.'); }
    b.disabled = false;
  },
  mailohne: () => {
    const m = mailLesen(finde(sicht.id));
    if (m) location.href = `mailto:${encodeURIComponent(m.an).replace('%40', '@')}?subject=${encodeURIComponent(m.betreff)}&body=${encodeURIComponent(m.text.replace(/\n/g, '\r\n'))}`;
  },
  bezahlt: () => { finde(sicht.id).status = 'bezahlt'; speichern(); neuzeichnen(); },
  offen: () => { finde(sicht.id).status = 'offen'; speichern(); neuzeichnen(); },
  kopieren: () => {
    if (!entwurfFrei()) return;
    const r = finde(sicht.id);
    db.entwurf = entwurf({ kunde: { ...r.kunde }, pos: r.pos.map(alsEingabe), projekt: r.projekt, notiz: r.notiz, ziel: r.ziel });
    speichern(); gehe('editor');
  },
  bearbeiten: () => {
    if (!entwurfFrei()) return;
    const r = finde(sicht.id);
    db.entwurf = entwurf({ id: r.id, nr: r.nr, nrFest: true, datum: r.datum, leistungVon: r.leistungVon, leistungBis: r.leistungBis, kunde: { ...r.kunde }, pos: r.pos.map(alsEingabe), projekt: r.projekt, notiz: r.notiz, ziel: r.ziel });
    speichern(); gehe('editor');
  },
  loeschen: () => {
    if (!confirm('Diese Rechnung endgültig löschen? Das geht nur, solange sie nicht verschickt ist.')) return;
    db.rechnungen = db.rechnungen.filter(r => r.id !== sicht.id);
    if (db.entwurf?.id === sicht.id) db.entwurf = null;
    speichern(); gehe('start');
  },
  stornieren: () => {
    const r = finde(sicht.id);
    if (!confirm(`Rechnung ${r.nr} stornieren? Es wird eine Stornorechnung erstellt, die du dem Kunden schicken kannst.`)) return;
    const d = heute(), s = { ...structuredClone(r), id: id(), art: 'storno', status: 'storniert', geteilt: false, nr: naechsteNr(d), datum: d, notiz: '', bezug: { id: r.id, nr: r.nr, datum: r.datum }, pos: r.pos.map(p => ({ ...p, menge: -p.menge })) };
    r.status = 'storniert'; db.rechnungen.push(s);
    speichern(); gehe('zeigen', { id: s.id });
  },
  sichern: async () => {
    const { entwurf: _, ...rest } = db, n = db.rechnungen.length;
    const f = new File([JSON.stringify({ ...rest, backup: n })], `Rechnungen-Sicherung_${heute()}.json`, { type: 'application/json' });
    if (await teilen(f)) { db.backup = n; speichern(); neuzeichnen(); toast('Sicherung erstellt.'); }
  },
  kundeweg: d => { const k = db.kunden.find(x => x.id === d.id); if (confirm(`${k.name} aus der Kundenliste entfernen? Rechnungen bleiben erhalten.`)) { db.kunden = db.kunden.filter(x => x !== k); speichern(); neuzeichnen(); } },
  datenspeichern: () => {
    const p = Object.fromEntries([...app.querySelectorAll('[data-g=profil] input')].map(i => [i.name, i.value.trim()]));
    const frei = ['telefon', 'email', 'bank', 'bic'];
    const schlecht = [...app.querySelectorAll('[data-g=profil] input')].find(i => (!frei.includes(i.name) && !i.value.trim()) || (i.name === 'iban' && !ibanOk(i.value)) || (i.name === 'ziel' && !/^\d{1,3}$/.test(i.value.trim())));
    if (schlecht) { schlecht.classList.add('fehler'); schlecht.scrollIntoView({ block: 'center' }); schlecht.focus({ preventScroll: true }); return toast(schlecht.name === 'iban' ? 'Die IBAN stimmt nicht. Bitte prüfen.' : 'Bitte dieses Feld ausfüllen.'); }
    const neu = !db.profil;
    db.profil = { ...p, ziel: Number(p.ziel), iban: p.iban.replace(/\s/g, '').toUpperCase(), bic: p.bic.replace(/\s/g, '').toUpperCase() };
    speichern(); gehe(neu ? 'start' : 'einstellungen'); toast('Gespeichert.');
  },
};
const neuzeichnen = () => { const y = scrollY; zeichne(); scrollTo(0, y); };
app.addEventListener('click', ev => { const b = ev.target.closest('[data-a]'); if (b) aktionen[b.dataset.a](b.dataset, b); });

/* ---------- Start ---------- */
for (const f of ['R', 'M', 'C']) document.fonts.add(new FontFace(`JT-${f}`, fontBytes(f).buffer));
document.fonts.add(new FontFace('JT', fontBytes('R').buffer));
document.fonts.add(new FontFace('JT', fontBytes('M').buffer, { weight: '500 700' }));
document.fonts.forEach(f => f.load());
zeichne();
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator) {
  // Neue Version sofort übernehmen, aber nie mitten beim Schreiben einer Rechnung.
  let hatteVersion = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hatteVersion) { hatteVersion = true; return; }
    if (sicht.name === 'start') location.reload(); else updateDa = true;
  });
  navigator.serviceWorker.register('sw.js').then(reg => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(console.error);
}
