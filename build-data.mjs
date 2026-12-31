// build-data.mjs — Générateur Overpass unifié (stores-data.json & cemeteries-data.json)
// Usage : node build-data.mjs [stores|cemeteries] (sans argument = les deux)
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
// Accent obligatoire sur « fermé » pour ne jamais exclure « Ferme »
const CLOSED_TEXT = /(\bfermé(e|s|es)?\s+définitivement\b|\bdéfinitivement\s+fermé(e|s|es)?\b|\(\s*fermé(e)?\s*\)|\bpermanently\s+closed\b|\bclosed\s+permanently\b|\bancien\s+(lidl|e\.?\s*leclerc)\b|\bdéménagé\b)/i;

function isClosedStore(tags = {}) {
  const yes = (v) => /^(yes|true|1)$/i.test(String(v || ''));
  if (yes(tags.disused) || yes(tags.abandoned) || yes(tags.demolished) || yes(tags.razed) || yes(tags.ruins)) return true;
  if (tags.end_date) return true;
  if (/^(off|closed|fermé|fermée)$/i.test(String(tags.opening_hours || '').trim())) return true;
  return CLOSED_TEXT.test(`${tags.name || ''} ${tags.note || ''} ${tags.description || ''} ${tags.fixme || ''}`);
}

const coordsOf = (el) => {
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  return Number.isFinite(lat) && Number.isFinite(lng) ? [lng, lat] : null;
};

const NOT_CLOSED = '[!"disused"][!"abandoned"][!"end_date"][!"demolished"][!"razed"][!"ruins"]';

const TARGETS = {
  stores: {
    output: 'stores-data.json',
    timeoutSec: 45,
    pauseMs: 2000,
    boxes: [
      [41.2, -5.3, 44.5, 2.0], [41.2, 2.0, 44.5, 9.7],
      [44.5, -5.3, 47.0, 2.0], [44.5, 2.0, 47.0, 9.7],
      [47.0, -5.3, 49.5, 2.0], [47.0, 2.0, 49.5, 9.7],
      [49.5, -2.5, 51.6, 3.0], [49.5, 3.0, 51.6, 7.2]
    ],
    query: (bb) => `[out:json][timeout:45];(nwr["brand:wikidata"="Q151954"]["shop"="supermarket"]${NOT_CLOSED}(${bb});nwr["brand:wikidata"="Q1273376"]["shop"="supermarket"]${NOT_CLOSED}(${bb});nwr["brand:wikidata"="Q1273376"]["shop"="convenience"]${NOT_CLOSED}(${bb}););out center;`,
    createState: () => ({ byId: new Map(), skippedClosed: 0, skippedNonFood: 0 }),
    ingest(st, els) {
      let added = 0;
      for (const el of els) {
        const pt = coordsOf(el);
        if (!pt) continue;
        const tags = el.tags || {};
        const rawName = String(tags.name || tags.brand || '').trim();
        if (NON_FOOD.test(rawName)) { st.skippedNonFood++; continue; }
        if (isClosedStore(tags)) { st.skippedClosed++; continue; }
        const isLidl = tags['brand:wikidata'] === 'Q151954';
        const id = `${el.type[0]}${el.id}`;
        if (!st.byId.has(id)) added++;
        st.byId.set(id, [
          id, isLidl ? 'l' : 'e', rawName || (isLidl ? 'Lidl' : 'E.Leclerc'),
          tags['addr:city'] || '', tags.opening_hours || '',
          Number(pt[0].toFixed(5)), Number(pt[1].toFixed(5))
        ]);
      }
      return { added, total: st.byId.size };
    },
    serialize(st, updatedAt) {
      const rows = [...st.byId.values()];
      return {
        payload: { updatedAt, count: rows.length, rows },
        summary: `${rows.length} magasins (${st.skippedClosed} fermés, ${st.skippedNonFood} non-alimentaires écartés)`
      };
    }
  },

  cemeteries: {
    output: 'cemeteries-data.json',
    timeoutSec: 60,
    pauseMs: 2500,
    boxes: [
      [41.2, -1.8, 43.8, 3.3], [41.2, 3.3, 43.8, 9.7],
      [43.8, -2.0, 46.4, 2.0], [43.8, 2.0, 46.4, 6.0], [43.8, 6.0, 46.4, 9.0],
      [46.4, -5.3, 49.0, -1.0], [46.4, -1.0, 49.0, 2.5], [46.4, 2.5, 49.0, 6.0], [46.4, 6.0, 49.0, 9.0],
      [49.0, -2.2, 51.6, 2.5], [49.0, 2.5, 51.6, 5.0], [49.0, 5.0, 51.6, 7.2]
    ],
    query: (bb) => `[out:json][timeout:60];(nwr["amenity"="grave_yard"](${bb});nwr["landuse"="cemetery"](${bb}););out center qt;`,
    createState: () => ({ seen: new Set(), pts: [] }),
    ingest(st, els) {
      let added = 0;
      for (const el of els) {
        const pt = coordsOf(el);
        if (!pt) continue;
        // Déduplication spatiale (~80–110 m) pour fusionner node + way d'un même cimetière
        const key = `${Math.round(pt[0] * 1000)}:${Math.round(pt[1] * 1000)}`;
        if (st.seen.has(key)) continue;
        st.seen.add(key);
        st.pts.push(Number(pt[0].toFixed(4)), Number(pt[1].toFixed(4)));
        added++;
      }
      return { added, total: st.pts.length / 2 };
    },
    serialize(st, updatedAt) {
      const count = st.pts.length / 2;
      return { payload: { updatedAt, count, pts: st.pts }, summary: `${count} cimetières` };
    }
  }
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function queryOverpass(ql, timeoutSec) {
  const body = `data=${encodeURIComponent(ql)}`;
  for (let pass = 0; pass < 2; pass++) {
    for (const url of MIRRORS) {
      const host = new URL(url).host;
      try {
        const res = await fetch(url, {
          method: 'POST', headers: HEADERS, body,
          signal: AbortSignal.timeout((timeoutSec + 15) * 1000)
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
    if (pass === 0) { console.log('  pause 6 s avant nouvel essai…'); await sleep(6000); }
  }
  throw new Error('Tous les miroirs Overpass ont échoué');
}

async function runTarget(name, cfg) {
  console.log(`\n=== ${name} -> ${cfg.output} ===`);
  const st = cfg.createState();
  for (let i = 0; i < cfg.boxes.length; i++) {
    const bb = cfg.boxes[i].join(',');
    console.log(`Tuile ${i + 1}/${cfg.boxes.length} (${bb})…`);
    const els = await queryOverpass(cfg.query(bb), cfg.timeoutSec);
    const { added, total } = cfg.ingest(st, els);
    console.log(`  +${added} (total : ${total})`);
    if (i < cfg.boxes.length - 1) await sleep(cfg.pauseMs);
  }
  const { payload, summary } = cfg.serialize(st, new Date().toISOString().slice(0, 10));
  writeFileSync(cfg.output, JSON.stringify(payload), 'utf8');
  console.log(`Terminé : ${summary} écrits dans ${cfg.output}`);
}

const requested = process.argv.slice(2);
const selected = requested.length ? requested : Object.keys(TARGETS);
for (const name of selected) {
  if (!TARGETS[name]) {
    console.error(`Cible inconnue : "${name}". Choix : ${Object.keys(TARGETS).join(', ')}`);
    process.exit(1);
  }
}
for (const name of selected) await runTarget(name, TARGETS[name]);