// build-stores.mjs — Génère stores-data.js (Lidl & E.Leclerc alimentaires FR + BE)
import { writeFileSync } from 'node:fs';

const MIRRORS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter'
];
const NON_FOOD = /\b(drive|brico|jardi|auto|voyages?|culturel|optique|parapharmacie|location|station|man[eè]ge|sport|maison)\b/i;

// Découpage FR métro + BE en bandes pour éviter tout timeout Overpass
const BOXES = [
  [41.2, -5.3, 44.5, 2.0], [41.2, 2.0, 44.5, 9.7],
  [44.5, -5.3, 47.0, 2.0], [44.5, 2.0, 47.0, 9.7],
  [47.0, -5.3, 49.5, 2.0], [47.0, 2.0, 49.5, 9.7],
  [49.5, -2.5, 51.6, 3.0], [49.5, 3.0, 51.6, 7.2]
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function queryOverpass(ql) {
  const body = `data=${encodeURIComponent(ql)}`;
  for (const url of MIRRORS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body,
        signal: AbortSignal.timeout(30000)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!Array.isArray(json?.elements)) throw new Error('réponse invalide');
      return json.elements;
    } catch (e) {
      console.warn(`  échec ${new URL(url).host}: ${e.message}`);
    }
  }
  throw new Error('Tous les miroirs Overpass ont échoué');
}

const byId = new Map();
for (let i = 0; i < BOXES.length; i++) {
  const [s, w, n, e] = BOXES[i];
  const bb = `${s},${w},${n},${e}`;
  const ql = `[out:json][timeout:25];(nwr["shop"~"^(supermarket|hypermarket|convenience)$"]["brand"~"Lidl|Leclerc",i](${bb});nwr["shop"~"^(supermarket|hypermarket|convenience)$"]["name"~"Lidl|Leclerc",i](${bb}););out center;`;
  console.log(`Zone ${i + 1}/${BOXES.length} (${bb})…`);
  const els = await queryOverpass(ql);
  for (const el of els) {
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const rawName = String(el.tags?.name || el.tags?.brand || '').trim();
    const brand = String(el.tags?.brand || rawName).toLowerCase();
    if (NON_FOOD.test(`${rawName} ${brand}`)) continue;
    const isLidl = /\blidl\b/i.test(brand) || /^lidl\b/i.test(rawName);
    const isLeclerc = /\bleclerc\b/i.test(brand) || /\bleclerc\b/i.test(rawName);
    if (!isLidl && !isLeclerc) continue;
    const id = `${el.type[0]}${el.id}`;
    // Format compact : [osmId, 'l'|'e', name, city, hours, lng, lat]
    byId.set(id, [
      id,
      isLidl ? 'l' : 'e',
      rawName || (isLidl ? 'Lidl' : 'E.Leclerc'),
      el.tags?.['addr:city'] || '',
      el.tags?.opening_hours || '',
      Number(lng.toFixed(5)),
      Number(lat.toFixed(5))
    ]);
  }
  await sleep(1000);
}

const rows = [...byId.values()];
const js = `// Généré le ${new Date().toISOString().slice(0, 10)} — ${rows.length} magasins (© contributeurs OpenStreetMap, ODbL)\nwindow.FRBE_STORES_DATA = ${JSON.stringify(rows)};\n`;
writeFileSync('stores-data.js', js, 'utf8');
console.log(`Terminé : ${rows.length} magasins écrits dans stores-data.js`);
