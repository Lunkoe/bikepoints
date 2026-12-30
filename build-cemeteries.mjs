// build-cemeteries.mjs — Génère cemeteries-data.json (FR + BE, format plat [lng, lat, ...])
// Exécution : node build-cemeteries.mjs (Node 18+ requis)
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

// 12 tuiles terrestres couvrant FR métro (Corse incluse) + Belgique
const BOXES = [
  [41.2, -1.8, 43.8, 3.3], [41.2, 3.3, 43.8, 9.7],
  [43.8, -2.0, 46.4, 2.0], [43.8, 2.0, 46.4, 6.0], [43.8, 6.0, 46.4, 9.0],
  [46.4, -5.3, 49.0, -1.0], [46.4, -1.0, 49.0, 2.5], [46.4, 2.5, 49.0, 6.0], [46.4, 6.0, 49.0, 9.0],
  [49.0, -2.2, 51.6, 2.5], [49.0, 2.5, 51.6, 5.0], [49.0, 5.0, 51.6, 7.2]
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function queryOverpass(ql) {
  const body = `data=${encodeURIComponent(ql)}`;
  for (let pass = 0; pass < 2; pass++) {
    for (const url of MIRRORS) {
      const host = new URL(url).host;
      try {
        const res = await fetch(url, { method: 'POST', headers: HEADERS, body, signal: AbortSignal.timeout(70000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = JSON.parse(await res.text());
        if (!Array.isArray(json?.elements)) throw new Error(json?.remark || 'réponse invalide');
        return json.elements;
      } catch (e) {
        console.warn(`  échec ${host}: ${e.message}`);
        await sleep(2000);
      }
    }
    if (pass === 0) { console.log('  pause 6 s avant nouvel essai…'); await sleep(6000); }
  }
  throw new Error('Tous les miroirs Overpass ont échoué');
}

const seen = new Set();
const pts = [];

for (let i = 0; i < BOXES.length; i++) {
  const [s, w, n, e] = BOXES[i];
  const bb = `${s},${w},${n},${e}`;
  const ql = `[out:json][timeout:60];(nwr["amenity"="grave_yard"](${bb});nwr["landuse"="cemetery"](${bb}););out center qt;`;
  console.log(`Tuile ${i + 1}/${BOXES.length} (${bb})…`);
  const els = await queryOverpass(ql);
  let added = 0;
  for (const el of els) {
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    // Déduplication spatiale (~80–110 m) pour fusionner node + way d'un même cimetière
    const key = `${Math.round(lng * 1000)}:${Math.round(lat * 1000)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pts.push(Number(lng.toFixed(4)), Number(lat.toFixed(4)));
    added++;
  }
  console.log(`  +${added} cimetières (total : ${pts.length / 2})`);
  await sleep(2500);
}

const out = { updatedAt: new Date().toISOString().slice(0, 10), count: pts.length / 2, pts };
writeFileSync('cemeteries-data.json', JSON.stringify(out), 'utf8');
console.log(`Terminé : ${out.count} cimetières écrits dans cemeteries-data.json`);