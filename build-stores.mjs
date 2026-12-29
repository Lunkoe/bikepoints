// build-stores.mjs — Génère stores-data.js (Lidl & E.Leclerc alimentaires ouverts, FR + BE)
// Exécution : node build-stores.mjs (Node 18+ requis)
import { writeFileSync } from 'node:fs';

const HEADERS = {
  'User-Agent': 'Bikepoints-Builder/1.0 (+https://github.com/Lunkoe/bikepoints)',
  'Accept': 'application/json',
  'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
};

const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
];

const NON_FOOD = /\b(drive|brico|jardi|auto|voyages?|culturel|optique|parapharmacie|location|station|man[eè]ge|sport|maison)\b/i;

// Accent obligatoire sur « fermé » pour ne jamais exclure « Ferme » (ex. Rue de la Ferme)
const CLOSED_TEXT = /(\bfermé(e|s|es)?\s+définitivement\b|\bdéfinitivement\s+fermé(e|s|es)?\b|\(\s*fermé(e)?\s*\)|\bpermanently\s+closed\b|\bclosed\s+permanently\b|\bancien\s+(lidl|e\.?\s*leclerc)\b|\bdéménagé\b)/i;

function isClosedStore(tags = {}) {
  const yes = (v) => /^(yes|true|1)$/i.test(String(v || ''));
  if (yes(tags.disused) || yes(tags.abandoned) || yes(tags.demolished) || yes(tags.razed) || yes(tags.ruins)) return true;
  if (tags.end_date) return true;
  if (/^(off|closed|fermé|fermée)$/i.test(String(tags.opening_hours || '').trim())) return true;
  return CLOSED_TEXT.test(`${tags.name || ''} ${tags.note || ''} ${tags.description || ''} ${tags.fixme || ''}`);
}

// Découpage France métropolitaine + Belgique
const BOXES = [
  [41.2, -5.3, 44.5, 2.0], [41.2, 2.0, 44.5, 9.7],
  [44.5, -5.3, 47.0, 2.0], [44.5, 2.0, 47.0, 9.7],
  [47.0, -5.3, 49.5, 2.0], [47.0, 2.0, 49.5, 9.7],
  [49.5, -2.5, 51.6, 3.0], [49.5, 3.0, 51.6, 7.2]
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function queryOverpass(ql) {
  const body = `data=${encodeURIComponent(ql)}`;
  for (let pass = 0; pass < 2; pass++) {
    for (const url of MIRRORS) {
      const host = new URL(url).host;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: HEADERS,
          body,
          signal: AbortSignal.timeout(60000)
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = JSON.parse(await res.text());
        if (!Array.isArray(json?.elements)) throw new Error(json?.remark || 'réponse invalide');
        return json.elements;
      } catch (e) {
        console.warn(`  échec ${host}: ${e.message}`);
        await sleep(1500);
      }
    }
    if (pass === 0) {
      console.log('  pause 5 s avant nouvel essai…');
      await sleep(5000);
    }
  }
  throw new Error('Tous les miroirs Overpass ont échoué');
}

const byId = new Map();
let skippedClosed = 0;
let skippedNonFood = 0;

for (let i = 0; i < BOXES.length; i++) {
  const [s, w, n, e] = BOXES[i];
  const bb = `${s},${w},${n},${e}`;
  const notClosed = '[!"disused"][!"abandoned"][!"end_date"][!"demolished"][!"razed"][!"ruins"]';
  // Index exact sur brand:wikidata (Q151954 = Lidl, Q1273376 = E.Leclerc)
  const ql = `[out:json][timeout:45];(nwr["brand:wikidata"="Q151954"]["shop"="supermarket"]${notClosed}(${bb});nwr["brand:wikidata"="Q1273376"]["shop"="supermarket"]${notClosed}(${bb});nwr["brand:wikidata"="Q1273376"]["shop"="convenience"]${notClosed}(${bb}););out center;`;

  console.log(`Zone ${i + 1}/${BOXES.length} (${bb})…`);
  const els = await queryOverpass(ql);
  let added = 0;

  for (const el of els) {
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const tags = el.tags || {};
    const rawName = String(tags.name || tags.brand || '').trim();
    if (NON_FOOD.test(rawName)) { skippedNonFood++; continue; }
    if (isClosedStore(tags)) { skippedClosed++; continue; }

    const isLidl = tags['brand:wikidata'] === 'Q151954';
    const id = `${el.type[0]}${el.id}`;
    if (!byId.has(id)) added++;

    // Format compact : [osmId, 'l'|'e', name, city, hours, lng, lat]
    byId.set(id, [
      id,
      isLidl ? 'l' : 'e',
      rawName || (isLidl ? 'Lidl' : 'E.Leclerc'),
      tags['addr:city'] || '',
      tags.opening_hours || '',
      Number(lng.toFixed(5)),
      Number(lat.toFixed(5))
    ]);
  }

  console.log(`  +${added} magasins (total : ${byId.size})`);
  await sleep(2000);
}

const rows = [...byId.values()];
const js = `// Généré le ${new Date().toISOString().slice(0, 10)} — ${rows.length} magasins (© contributeurs OpenStreetMap, ODbL)\nwindow.FRBE_STORES_DATA = ${JSON.stringify(rows)};\n`;
writeFileSync('stores-data.js', js, 'utf8');
console.log(`Terminé : ${rows.length} magasins écrits dans stores-data.js (${skippedClosed} fermés et ${skippedNonFood} non-alimentaires écartés).`);
