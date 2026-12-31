// ==UserScript==
// @name         Bikepoints
// @namespace    https://github.com/Lunkoe/bikepoints
// @version      0.4.1
// @description  Visualiseur automnal des points remarquables, lieux inédits, cimetières et magasins Lidl / E.Leclerc (JSON paresseux) sur Komoot.
// @author       Lunkoe
// @match        https://www.komoot.com/*
// @match        https://www.komoot.fr/*
// @match        https://www.komoot.de/*
// @match        https://www.komoot.nl/*
// @noframes
// @grant        unsafeWindow
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @connect      query.wikidata.org
// @connect      raw.githubusercontent.com
// @connect      github.com
// @connect      media.githubusercontent.com
// @connect      www.geoboundaries.org
// @connect      www.odwb.be
// @updateURL    https://raw.githubusercontent.com/Lunkoe/bikepoints/main/bikepoints.user.js
// @downloadURL  https://raw.githubusercontent.com/Lunkoe/bikepoints/main/bikepoints.user.js
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  // ---- src/config.js ----
  // --- Stockage & paramètres généraux ---
  const KEYS = { data: 'france1000_data_v1', done: 'france1000_visited_v1', ui: 'frbe_poi_ui_v6', legacyUi: 'frbe_poi_ui_v5' };
  const IDB_NAME = 'france_poi_db_v1';
  const IDB_STORE = 'cache';
  const PAGE_SIZE = 100;
  const WIKIDATA_CONCURRENCY = 3;
  const DATA_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const AREA_BOX = { minLat: 41.2, maxLat: 51.55, minLng: -5.3, maxLng: 9.7 };
  
  // --- Endpoints & données externes ---
  const REPO_RAW = 'https://raw.githubusercontent.com/Lunkoe/bikepoints/main';
  const FR_GEO_RAW = 'https://raw.githubusercontent.com/gregoiredavid/france-geojson/master';
  
  const SPARQL_URL = 'https://query.wikidata.org/sparql';
  const CEMETERIES_URL = `${REPO_RAW}/cemeteries-data.json`;
  const STORES_URL = `${REPO_RAW}/stores-data.json`;
  const REGIONS_URL = `${FR_GEO_RAW}/regions-version-simplifiee.geojson`;
  const DEPS_URL = `${FR_GEO_RAW}/departements-version-simplifiee.geojson`;
  const BE_META_URL = 'https://www.geoboundaries.org/api/current/gbOpen/BEL/ADM0/';
  const BE_PROVS_URL = 'https://www.odwb.be/api/explore/v2.1/catalog/datasets/provincesprovincies-belgium/exports/geojson?lang=fr';
  
  // --- Générateurs SPARQL compacts (France wd:Q142 + Belgique wd:Q31) ---
  const sparql = (where, { min = 0, ele = false, limit = 0, hasSitelinks = false } = {}) => {
    const sl = hasSitelinks ? '' : (min > 0 ? `?item wikibase:sitelinks ?sitelinks . FILTER(?sitelinks >= ${min})` : 'OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }');
    const eleOpt = ele ? 'OPTIONAL { ?item wdt:P2044 ?ele . }' : '';
    const tail = limit > 0 ? `ORDER BY DESC(?sitelinks) LIMIT ${limit}` : '';
    return `SELECT DISTINCT ?item ?itemLabel ?itemDescription ?coord ?sitelinks${ele ? ' ?ele' : ''} ?image ?frwiki ?country WHERE { ${where} ${sl} ${eleOpt} OPTIONAL { ?item wdt:P18 ?image . } OPTIONAL { ?frwiki schema:about ?item ; schema:isPartOf <https://fr.wikipedia.org/> . } SERVICE wikibase:label { bd:serviceParam wikibase:language "fr,en". } } ${tail}`.trim();
  };
  
  const byType = (ids, opts = {}) => {
    const list = Array.isArray(ids) ? ids : [ids];
    const typeClause = list.length === 1
      ? `?item wdt:P31 wd:${list[0]}`
      : `VALUES ?t { ${list.map((id) => `wd:${id}`).join(' ')} } ?item wdt:P31 ?t`;
    return sparql(`VALUES ?country { wd:Q142 wd:Q31 } ${typeClause} ; wdt:P17 ?country ; wdt:P625 ?coord .`, opts);
  };
  
  const cat = (label, color, priority, query = null) => ({ label, color, priority, query });
  
  // --- 27 catégories Wikidata + 2 catégories magasins (JSON paresseux) ---
  const CATEGORIES = {
    unesco:     cat('UNESCO',           '#7E22CE', 10, sparql('VALUES ?country { wd:Q142 wd:Q31 } ?item wdt:P757 ?whc ; wdt:P17 ?country ; wdt:P625 ?coord .')),
    village:    cat('Plus Beau Village','#15803D',  9, sparql('VALUES ?assoc { wd:Q1010307 wd:Q2670215 } ?item wdt:P463 ?assoc ; wdt:P625 ?coord . BIND(IF(?assoc = wd:Q2670215, wd:Q31, wd:Q142) AS ?country)')),
    viewpoint:  cat('Panoramas',        '#0E7490',  8, byType(['Q6017969', 'Q1440300', 'Q1245089'], { ele: true })),
    col:        cat('Cols routiers',    '#B91C1C',  8, byType('Q133056', { min: 1, ele: true, limit: 1300 })),
    gorge:      cat('Gorges & Form.',   '#C2410C',  8, byType('Q150784')),
    detour:     cat('Plus Beau Détour', '#0369A1',  7, sparql('?item wdt:P463 wd:Q3234783 ; wdt:P625 ?coord . BIND(wd:Q142 AS ?country)')),
    waterfall:  cat('Cascades',         '#1D4ED8',  7, byType('Q34038')),
    coast:      cat('Caps & Falaises',  '#0F766E',  7, byType(['Q185113', 'Q107679'], { min: 1, limit: 650 })),
    lighthouse: cat('Phares',           '#CA8A04',  7, byType('Q39715')),
    cave:       cat('Grottes',          '#6D28D9',  7, byType('Q35509')),
    spring:     cat('Sources',          '#0284C7',  6, byType('Q124714', { ele: true, limit: 700 })),
    tree:       cat('Arbres rem.',      '#3F6212',  6, byType('Q811534')),
    megalith:   cat('Mégalithes',       '#57534E',  6, byType(['Q101659', 'Q193475'], { limit: 900 })),
    ruin:       cat('Ruines & Oubliés', '#7C2D12',  6, byType(['Q109607', 'Q350895'], { limit: 700 })),
    cathedral:  cat('Cathédrales',      '#92400E',  6, byType('Q2977')),
    castle:     cat('Châteaux',         '#991B1B',  6, byType(['Q23413', 'Q751876'], { min: 4, limit: 1400 })),
    abbey:      cat('Abbayes',          '#78350F',  6, byType(['Q160742', 'Q44613'], { min: 2, limit: 750 })),
    mill:       cat('Moulins',          '#A16207',  5, byType(['Q38720', 'Q185187'], { limit: 900 })),
    lavoir:     cat('Lavoirs',          '#0D9488',  5, byType('Q1690211', { limit: 700 })),
    bridge:     cat('Ponts & Viaducs',  '#52525B',  5, byType(['Q181348', 'Q12570', 'Q12280'], { min: 4, limit: 550 })),
    lake:       cat('Lacs & Étangs',    '#0369A1',  5, byType('Q23397', { min: 1, ele: true, limit: 1100 })),
    dam:        cat('Barrages',         '#44403C',  5, byType('Q12323', { min: 1, limit: 450 })),
    arch:       cat('Archéologie',      '#854D0E',  5, byType('Q839954', { min: 3, limit: 450 })),
    garden:     cat('Jardins',          '#BE185D',  4, sparql('?item wdt:P1435 wd:Q498842 ; wdt:P17 wd:Q142 ; wdt:P625 ?coord . BIND(wd:Q142 AS ?country)')),
    nature:     cat('Parcs & Réserves', '#4D7C0F',  4, byType(['Q179049', 'Q46169'], { min: 1, limit: 650 })),
    beach:      cat('Plages',           '#D97706',  4, byType('Q40080', { min: 1, limit: 550 })),
    monument:   cat('Monuments',        '#B45309',  3, sparql('{ ?item wdt:P1435 wd:Q10387684 ; wdt:P17 wd:Q142 ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks . BIND(wd:Q142 AS ?country) FILTER(?sitelinks >= 10) } UNION { ?item wdt:P1435 wd:Q2218240 ; wdt:P17 wd:Q31 ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks . BIND(wd:Q31 AS ?country) FILTER(?sitelinks >= 3) }', { hasSitelinks: true, limit: 1250 })),
    lidl:       cat('Lidl',             '#0050AA',  1),
    leclerc:    cat('E.Leclerc',        '#E65100',  1)
  };
  
  const STORE_CATS = new Set(['lidl', 'leclerc']);
  const SCENIC_CAT_KEYS = Object.keys(CATEGORIES).filter((k) => !STORE_CATS.has(k));
  const WIKIDATA_KEYS = SCENIC_CAT_KEYS.filter((k) => CATEGORIES[k].query);
  
  // --- Niveaux, presets, altitude & tris ---
  const TIERS = [
    [4, 'Mythique', '★★★', '#B45309'],
    [3, 'Majeur',   '★★',  '#C2410C'],
    [2, 'Notable',  '★',   '#0E7490'],
    [1, 'Méconnu',  '',    '#78716C'],
    [0, 'Local',    '',    '#64748B']
  ];
  const TIER_BY_ID = Object.fromEntries(TIERS.map((t) => [t[0], t]));
  const ALL_TIERS = TIERS.map((t) => t[0]);
  
  const ELE_OPTIONS = [['0', 'Toutes altitudes'], ['500', '≥ 500 m'], ['1000', '≥ 1 000 m'], ['1500', '≥ 1 500 m'], ['2000', '≥ 2 000 m']];
  const GEM_CATS = ['viewpoint', 'waterfall', 'gorge', 'cave', 'spring', 'tree', 'megalith', 'lavoir', 'mill', 'ruin', 'coast', 'lake'];
  
  const PRESETS = {
    all:      ['Tout',       SCENIC_CAT_KEYS, ALL_TIERS],
    inedits:  ['Inédits',    GEM_CATS, [0, 1]],
    nature:   ['Nature',     ['viewpoint', 'col', 'gorge', 'waterfall', 'coast', 'cave', 'spring', 'tree', 'lake', 'nature', 'beach', 'dam'], ALL_TIERS],
    heritage: ['Patrimoine', ['unesco', 'village', 'detour', 'castle', 'abbey', 'cathedral', 'bridge', 'lighthouse', 'arch', 'megalith', 'ruin', 'mill', 'lavoir', 'garden', 'monument'], ALL_TIERS],
    none:     ['Aucun',      [], ALL_TIERS]
  };
  const QUICK_PRESETS = ['all', 'inedits', 'nature', 'heritage'];
  
  const SORTS = {
    score: ['Importance', -1, (a, b) => a.tier - b.tier || a.score - b.score],
    ele:   ['Altitude',   -1, (a, b) => (a.ele ?? -1) - (b.ele ?? -1)],
    name:  ['Nom',         1, (a, b) => a.name.localeCompare(b.name, 'fr')],
    near:  ['Proximité',   1, (a, b) => a.distanceKm - b.distanceKm]
  };

  // ---- src/geo.js ----
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
  const safeUrl = (u) => (/^https:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '');
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pickStr = (v) => String(Array.isArray(v) ? v[0] : v || '').trim();
  const isPureStore = (p) => p.tags.length === 1 && STORE_CATS.has(p.tags[0]);
  const isNonFoodBranch = (s) => /\b(drive|brico|jardi|auto|voyages?|culturel|optique|parapharmacie|location|station|man[eè]ge|sport|maison)\b/i.test(s);
  
  // Accent obligatoire sur « fermé » pour ne jamais exclure « Ferme »
  const CLOSED_TEXT = /(\bfermé(e|s|es)?\s+définitivement\b|\bdéfinitivement\s+fermé(e|s|es)?\b|\(\s*fermé(e)?\s*\)|\bpermanently\s+closed\b|\bclosed\s+permanently\b|\bancien\s+(lidl|e\.?\s*leclerc)\b|\bdéménagé\b)/i;
  
  function isClosedStore(tags = {}) {
    const yes = (v) => /^(yes|true|1)$/i.test(String(v || ''));
    if (yes(tags.disused) || yes(tags.abandoned) || yes(tags.demolished) || yes(tags.razed) || yes(tags.ruins) || tags.end_date) return true;
    if (/^(off|closed|fermé|fermée)$/i.test(String(tags.opening_hours || '').trim())) return true;
    return CLOSED_TEXT.test(`${tags.name || ''} ${tags.note || ''} ${tags.description || ''} ${tags.fixme || ''}`);
  }
  
  function storeOsmUrl(id) {
    const r = String(id).match(/^repo_([nwr])(\d+)$/);
    if (r) return `https://www.openstreetmap.org/${{ n: 'node', w: 'way', r: 'relation' }[r[1]]}/${r[2]}`;
    const o = String(id).match(/^osm_(?:lidl|leclerc)_(node|way|relation)_(\d+)$/);
    return o ? `https://www.openstreetmap.org/${o[1]}/${o[2]}` : '';
  }
  
  function cleanBeName(pr) {
    const raw = pickStr(pr.prov_name_fr) || pickStr(pr.prov_name_lower_fr) || pickStr(pr.prov_name_nl) || pickStr(pr.prov_name_lower_nl);
    const s = raw.replace(/^(province\s+(d'|de\s+la\s+|de\s+|du\s+)|région\s+de\s+)/i, '').trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  }
  
  function haversineKm([aLng, aLat], [bLng, bLat]) {
    const rad = Math.PI / 180;
    const h = Math.sin(((bLat - aLat) * rad) / 2) ** 2
      + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  
  const inArea = ([lng, lat]) => lat >= AREA_BOX.minLat && lat <= AREA_BOX.maxLat && lng >= AREA_BOX.minLng && lng <= AREA_BOX.maxLng;
  const slugify = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'poi';
  const thumbUrl = (raw) => {
    const url = String(raw || '').replace(/^http:/i, 'https:');
    return url.includes('Special:FilePath/') && !url.includes('?') ? `${url}?width=420` : url;
  };
  
  function ringsOf(geom, outerOnly = false) {
    if (!geom) return [];
    if (geom.type === 'Polygon') return outerOnly ? [geom.coordinates[0]] : geom.coordinates;
    if (geom.type === 'MultiPolygon') return outerOnly ? geom.coordinates.map((p) => p[0]) : geom.coordinates.flat();
    return [];
  }
  
  function ringBox(rings) {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    rings.forEach((ring) => ring.forEach(([x, y]) => {
      if (x < box[0]) box[0] = x;
      if (y < box[1]) box[1] = y;
      if (x > box[2]) box[2] = x;
      if (y > box[3]) box[3] = y;
    }));
    return box;
  }
  
  function pointInRing(x, y, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  
  const pointInPoly = (x, y, poly) => pointInRing(x, y, poly[0]) && !poly.slice(1).some((h) => pointInRing(x, y, h));
  const pointInGeom = (x, y, g) => g && (g.type === 'Polygon' ? pointInPoly(x, y, g.coordinates) : g.coordinates.some((p) => pointInPoly(x, y, p)));
  
  function findZone(lng, lat, zones, pad = 0) {
    for (const z of zones) {
      const [w, s, e, n] = z.box;
      if (lng >= w && lng <= e && lat >= s && lat <= n && pointInGeom(lng, lat, z.geom)) return z;
    }
    if (!pad) return null;
    let best = null;
    let bestDist = Infinity;
    for (const z of zones) {
      const [w, s, e, n] = z.box;
      if (lng < w - pad || lng > e + pad || lat < s - pad || lat > n + pad) continue;
      for (const ring of ringsOf(z.geom, true)) {
        for (const [rx, ry] of ring) {
          const d = (rx - lng) ** 2 + (ry - lat) ** 2;
          if (d < bestDist) { bestDist = d; best = z; }
        }
      }
    }
    return best;
  }
  
  function locateZone(lng, lat, country) {
    if (country === 'BE') {
      const prov = findZone(lng, lat, BE_PROVS, 0.2);
      return { country: 'BE', region: 'Belgique', subzone: prov ? prov.name : '' };
    }
    if (country === 'FR') {
      const dep = findZone(lng, lat, DEPS, 0.2);
      if (dep) return { country: 'FR', region: dep.parent || findZone(lng, lat, REGIONS, 0.2)?.name || 'France', subzone: dep.name };
      const reg = findZone(lng, lat, REGIONS, 0.2);
      return { country: 'FR', region: reg ? reg.name : 'France', subzone: '' };
    }
    const dep = findZone(lng, lat, DEPS, 0);
    if (dep) return { country: 'FR', region: dep.parent || findZone(lng, lat, REGIONS, 0)?.name || 'France', subzone: dep.name };
    const reg = findZone(lng, lat, REGIONS, 0);
    if (reg) return { country: 'FR', region: reg.name, subzone: '' };
    const prov = findZone(lng, lat, BE_PROVS, 0);
    if (prov) return { country: 'BE', region: 'Belgique', subzone: prov.name };
    return { country: '', region: '', subzone: '' };
  }
  
  function signedArea(ring) {
    let area = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      area += (ring[j][0] * ring[i][1]) - (ring[i][0] * ring[j][1]);
    }
    return area / 2;
  }
  
  function cleanRing(ring) {
    const out = [];
    for (const pt of ring) {
      const last = out[out.length - 1];
      if (!last || last[0] !== pt[0] || last[1] !== pt[1]) out.push(pt);
    }
    if (out.length >= 2 && (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1])) out.push(out[0]);
    return out;
  }
  
  function buildMaskFeature(geom) {
    const holes = [];
    for (const raw of ringsOf(geom, true)) {
      const ring = cleanRing(raw);
      if (ring.length < 4) continue;
      const [w, s, e, n] = ringBox([ring]);
      if (e - w < 0.015 && n - s < 0.015) continue;
      holes.push(signedArea(ring) > 0 ? ring.slice().reverse() : ring);
    }
    return holes.length ? { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [MASK_RING, ...holes] } } : null;
  }

  // ---- src/storage.js ----
  const readJson = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch (e) { return fb; } };
  const writeJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  
  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  
  function openIdb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('no idb'));
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  
  async function idbGet(key) {
    try {
      const db = await openIdb();
      return await new Promise((resolve, reject) => {
        const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
      });
    } catch (e) { return key === 'dataset' ? readJson(KEYS.data, null) : null; }
  }
  
  async function idbSet(key, value) {
    try {
      const db = await openIdb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(value, key);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) { if (key === 'dataset') writeJson(KEYS.data, value); }
  }
  
  function loadVisited() {
    const set = new Set();
    const add = (a) => Array.isArray(a) && a.forEach((id) => set.add(String(id)));
    add(readJson(KEYS.done, []));
    try { if (typeof GM_getValue === 'function') add(JSON.parse(GM_getValue(KEYS.done, '[]'))); } catch (e) {}
    return set;
  }
  
  function saveVisited(set) {
    const list = [...set].sort();
    writeJson(KEYS.done, list);
    try { if (typeof GM_setValue === 'function') GM_setValue(KEYS.done, JSON.stringify(list)); } catch (e) {}
    return list;
  }

  // ---- src/data.js ----
  // --- État partagé ---
  let POINTS = [];
  let BY_ID = new Map();
  let SCENIC_TOTAL = 0;
  let REGIONS = [];
  let DEPS = [];
  let BE_PROVS = [];
  let BE_BORDER = null;
  let beBorderSource = '';
  let savedUpdatedAt = null;
  let dataReady = false;
  
  // Couches externes lazy (hors POINTS -> démarrage instantané, filtrage ultra léger)
  let CEM_PTS = null; // Float32Array [lng, lat, ...]
  let cemCacheKey = null;
  let cemFiltered = [];
  let cemLoadFailed = false;
  
  let STORES = null;
  let STORES_BY_ID = new Map();
  let storeCacheKey = null;
  let storeFiltered = [];
  let storeLoadFailed = false;
  
  const getItemById = (id) => BY_ID.get(id) || STORES_BY_ID.get(id) || null;
  
  const visited = loadVisited();
  const savedUi = readJson(KEYS.ui, null) || readJson(KEYS.legacyUi, {});
  const knownCats = new Set(Array.isArray(savedUi.knownCats) ? savedUi.knownCats : []);
  const initCats = Array.isArray(savedUi.activeCats)
    ? [...new Set([...savedUi.activeCats.filter((k) => SCENIC_CAT_KEYS.includes(k)), ...SCENIC_CAT_KEYS.filter((k) => !knownCats.has(k))])]
    : SCENIC_CAT_KEYS;
  
  const rawInitRegions = Array.isArray(savedUi.regions)
    ? savedUi.regions
    : (savedUi.region && savedUi.region !== 'all' && savedUi.region !== 'FR' ? [savedUi.region === 'BE' ? 'Belgique' : savedUi.region] : []);
  const initBe = typeof savedUi.beSelected === 'boolean' ? savedUi.beSelected : rawInitRegions.includes('Belgique');
  const initRegions = rawInitRegions.filter((r) => r !== 'Belgique');
  const initSubzones = Array.isArray(savedUi.subzones)
    ? savedUi.subzones
    : (savedUi.subzone && savedUi.subzone !== 'all' && rawInitRegions.length === 1 ? [`${rawInitRegions[0]}|${savedUi.subzone}`] : []);
  
  const ui = { positions: savedUi.positions || {} };
  const activeCats = new Set(initCats);
  const selectedTiers = new Set(Array.isArray(savedUi.tiers) ? savedUi.tiers.map(Number).filter((t) => TIER_BY_ID[t]) : ALL_TIERS);
  const selectedRegions = new Set(initRegions);
  const selectedSubzones = new Set(initSubzones);
  let beSelected = initBe;
  let zoneMode = savedUi.zoneMode === 'custom' || initRegions.length || initBe ? 'custom' : 'all';
  const hiddenStores = new Set(Array.isArray(savedUi.hiddenStores) ? savedUi.hiddenStores : []);
  let showCemeteries = Boolean(savedUi.showCemeteries);
  let showStores = Boolean(savedUi.showStores);
  const filters = { status: savedUi.status === 'todo' || savedUi.status === 'done' ? savedUi.status : 'all', search: '', minEle: Number(savedUi.minEle) || 0, inViewOnly: false };
  const view = { sort: 'score', dir: -1, shown: PAGE_SIZE, tab: 'list' };
  const state = { loading: false, cemLoading: false, storeLoading: false, cancelled: false, loadStatus: '' };
  const saveUi = () => writeJson(KEYS.ui, {
    positions: ui.positions, activeCats: [...activeCats], knownCats: SCENIC_CAT_KEYS,
    tiers: [...selectedTiers], status: filters.status, minEle: filters.minEle,
    zoneMode, beSelected, regions: [...selectedRegions], subzones: [...selectedSubzones],
    hiddenStores: [...hiddenStores], showCemeteries, showStores
  });
  
  let display = 'full';
  let selectedId = null;
  let selectedCem = null;
  let hoveredId = null;
  let panelOpen = false;
  let zoneMenuOpen = false;
  let currentMap = null;
  let pKeyDown = false;
  let mousePoint = null;
  let blockClickUntil = 0;
  let cachedFacets = null;
  
  // --- Réseau ---
  function httpGet(url, headers = {}, timeout = 25000) {
    return new Promise((resolve, reject) => {
      if (typeof GM_xmlhttpRequest === 'function') {
        GM_xmlhttpRequest({
          method: 'GET', url, headers, timeout,
          onload: (r) => r.status >= 200 && r.status < 300 ? resolve(r.responseText) : reject(Object.assign(new Error(`HTTP ${r.status}`), { status: r.status })),
          onerror: () => reject(new Error('réseau')),
          ontimeout: () => reject(new Error('timeout'))
        });
        return;
      }
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeout);
      fetch(url, { headers, signal: ctrl.signal })
        .then((r) => { clearTimeout(t); if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status }); return r.text(); })
        .then(resolve, (e) => { clearTimeout(t); reject(e.name === 'AbortError' ? new Error('timeout') : e); });
    });
  }
  
  async function fetchSparql(query, attempt = 0) {
    try {
      return JSON.parse(await httpGet(`${SPARQL_URL}?format=json&query=${encodeURIComponent(query)}`, { Accept: 'application/sparql-results+json' }, 25000));
    } catch (e) {
      if (attempt < 1 && (!e.status || e.status === 429 || e.status >= 500)) { await sleep(1500); return fetchSparql(query, attempt + 1); }
      throw e;
    }
  }
  
  // --- Frontières ---
  function prepareZones(features, getName, isMetro = true) {
    return (features || []).map((f) => {
      const name = getName(f?.properties || {});
      const geom = f?.geometry;
      if (!name || !geom) return null;
      const box = ringBox(ringsOf(geom));
      if (isMetro && (box[1] < 41 || box[3] > 51.6)) return null;
      return { name, geom, box, parent: f?.properties?.parent || '' };
    }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }
  
  function assignDepParents() {
    if (!REGIONS.length || !DEPS.length) return;
    DEPS.forEach((dep) => {
      if (dep.parent) return;
      const votes = new Map();
      ringsOf(dep.geom, true).forEach((ring) => {
        const step = Math.max(1, Math.floor(ring.length / 12));
        for (let i = 0; i < ring.length; i += step) {
          const r = findZone(ring[i][0], ring[i][1], REGIONS, 0);
          if (r) votes.set(r.name, (votes.get(r.name) || 0) + 1);
        }
      });
      const winner = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (winner) dep.parent = winner;
    });
  }
  
  function buildBeFallbackBorder() {
    if (BE_BORDER || !BE_PROVS.length) return;
    const polys = BE_PROVS.flatMap((z) => z.geom.type === 'Polygon' ? [z.geom.coordinates] : z.geom.coordinates);
    if (!polys.length) return;
    const geom = { type: 'MultiPolygon', coordinates: polys };
    BE_BORDER = { name: 'Belgique', geom, box: ringBox(ringsOf(geom)) };
  }
  
  const packZones = (list) => list.map((z) => ({ type: 'Feature', properties: { nom: z.name, parent: z.parent || '' }, geometry: z.geom }));
  
  let boundariesPromise = null;
  function ensureBoundariesInBackground() {
    if (boundariesPromise) return boundariesPromise;
    const needBe = beBorderSource !== 'geoboundaries';
    if (REGIONS.length && DEPS.length && BE_PROVS.length && !needBe) return Promise.resolve();
    boundariesPromise = (async () => {
      let changed = false;
      const tasks = [];
      if (!REGIONS.length) tasks.push(httpGet(REGIONS_URL, {}, 12000).then((t) => { REGIONS = prepareZones(JSON.parse(t).features, (pr) => pickStr(pr.nom)); changed = true; }).catch(() => {}));
      if (!DEPS.length) tasks.push(httpGet(DEPS_URL, {}, 12000).then((t) => { DEPS = prepareZones(JSON.parse(t).features, (pr) => pr.nom && pr.code ? `${pr.nom} (${pr.code})` : pickStr(pr.nom)); changed = true; }).catch(() => {}));
      if (!BE_PROVS.length) tasks.push(httpGet(BE_PROVS_URL, {}, 12000).then((t) => { BE_PROVS = prepareZones(JSON.parse(t).features, cleanBeName, false); changed = true; }).catch(() => {}));
      if (needBe) {
        tasks.push((async () => {
          const meta = JSON.parse(await httpGet(BE_META_URL, {}, 12000));
          const url = meta?.simplifiedGeometryGeoJSON || meta?.gjDownloadURL;
          if (!url) return;
          const geom = (JSON.parse(await httpGet(url, {}, 15000)))?.features?.[0]?.geometry;
          if (geom) { BE_BORDER = { name: 'Belgique', geom, box: ringBox(ringsOf(geom)) }; beBorderSource = 'geoboundaries'; changed = true; }
        })().catch(() => {}));
      }
      await Promise.all(tasks);
      assignDepParents();
      buildBeFallbackBorder();
      if (changed) {
        await idbSet('boundaries', { regions: packZones(REGIONS), deps: packZones(DEPS), beProvs: packZones(BE_PROVS), beBorder: BE_BORDER ? { type: 'Feature', properties: {}, geometry: BE_BORDER.geom } : null, beBorderSource });
        if (POINTS.length) { setPoints(POINTS, true); await saveDataset(); }
        cemCacheKey = null; storeCacheKey = null;
        if (currentMap) refresh();
      }
    })().finally(() => { boundariesPromise = null; });
    return boundariesPromise;
  }
  
  // --- Points Wikidata ---
  function computeTier(tags, sitelinks, ele) {
    if (tags.includes('unesco') || sitelinks >= 50 || (tags.includes('col') && ele >= 2000)) return 4;
    if (sitelinks >= 22 || (tags.includes('col') && ele >= 1500)) return 3;
    if (tags.includes('village') || tags.includes('detour') || sitelinks >= 7 || (tags.includes('col') && ele >= 1000)) return 2;
    return sitelinks >= 1 ? 1 : 0;
  }
  
  function normalizePoint(p, forceLocate = false) {
    const tags = [...new Set((Array.isArray(p.tags) ? p.tags : [p.cat]).filter((t) => CATEGORIES[t] && !STORE_CATS.has(t)))];
    if (!tags.length) return null;
    const cat = tags.slice().sort((a, b) => CATEGORIES[b].priority - CATEGORIES[a].priority)[0];
    const sitelinks = Number(p.sitelinks) || 0;
    const ele = Number(p.ele) > 0 ? Math.round(Number(p.ele)) : null;
    const lng = Number(p.lng), lat = Number(p.lat);
    const rawCountry = p.country === 'BE' || p.country === 'FR' ? p.country : '';
  
    let country = rawCountry, region = p.region, subzone = p.subzone;
    if (forceLocate || region === undefined || subzone === undefined) {
      const loc = locateZone(lng, lat, rawCountry);
      country = loc.country || rawCountry; region = loc.region; subzone = loc.subzone;
    }
    const tier = computeTier(tags, sitelinks, ele);
    return {
      id: String(p.id), name: String(p.name || p.id).trim(), desc: String(p.desc || '').trim(),
      cat, tags, lng, lat, ele, sitelinks, country, region, subzone, tier,
      score: tier * 1000 + CATEGORIES[cat].priority * 50 + Math.min(300, sitelinks * 2),
      image: safeUrl(p.image), wiki: safeUrl(p.wiki),
      search: `${p.name || ''} ${p.desc || ''} ${region} ${subzone} ${tags.map((t) => CATEGORIES[t].label).join(' ')}`.toLowerCase()
    };
  }
  
  const strip = (p) => ({ id: p.id, name: p.name, desc: p.desc, cat: p.cat, tags: p.tags, country: p.country, region: p.region, subzone: p.subzone, lng: p.lng, lat: p.lat, ele: p.ele, sitelinks: p.sitelinks, image: p.image, wiki: p.wiki });
  
  function parseBindings(bindings, cat) {
    const out = [], seen = new Set();
    for (const b of bindings) {
      const id = (b.item?.value || '').split('/').pop();
      const name = b.itemLabel?.value || '';
      const m = String(b.coord?.value || '').match(/Point\(([-\d.]+)\s+([-\d.]+)\)/);
      if (!id || seen.has(id) || !name || /^Q\d+$/.test(name) || !m) continue;
      const pt = [Number(m[1]), Number(m[2])];
      if (!pt.every(Number.isFinite) || !inArea(pt)) continue;
      const cUri = b.country?.value || '';
      seen.add(id);
      out.push({
        id, name, desc: b.itemDescription?.value || '', cat, tags: [cat],
        country: cUri.endsWith('/Q31') ? 'BE' : cUri.endsWith('/Q142') ? 'FR' : '',
        lng: pt[0], lat: pt[1], ele: b.ele?.value ? Math.round(Number(b.ele.value)) : null,
        sitelinks: Number(b.sitelinks?.value) || 0,
        image: thumbUrl(b.image?.value), wiki: b.frwiki?.value ? String(b.frwiki.value).replace(/^http:/i, 'https:') : ''
      });
    }
    return out;
  }
  
  function mergeInto(byId, rows) {
    for (const row of rows) {
      const prev = byId.get(row.id);
      if (!prev) { byId.set(row.id, row); continue; }
      const tags = [...new Set([...prev.tags, ...row.tags])];
      const cat = tags.slice().sort((a, b) => CATEGORIES[b].priority - CATEGORIES[a].priority)[0];
      byId.set(row.id, { ...prev, cat, tags, country: prev.country || row.country, sitelinks: Math.max(prev.sitelinks || 0, row.sitelinks || 0), desc: prev.desc || row.desc, ele: prev.ele || row.ele, image: prev.image || row.image, wiki: prev.wiki || row.wiki });
    }
  }
  
  function setPoints(list, forceLocate = false) {
    POINTS = list.map((p) => normalizePoint(p, forceLocate)).filter(Boolean);
    BY_ID = new Map(POINTS.map((p) => [p.id, p]));
    SCENIC_TOTAL = POINTS.length;
  }
  
  async function saveDataset() {
    savedUpdatedAt = Date.now();
    await idbSet('dataset', { updatedAt: savedUpdatedAt, items: POINTS.map(strip) });
  }
  
  async function loadSavedPoints() {
    const [saved, bounds] = await Promise.all([idbGet('dataset'), idbGet('boundaries')]);
    const bSrc = bounds || saved;
    if (Array.isArray(bSrc?.regions)) REGIONS = prepareZones(bSrc.regions, (pr) => pickStr(pr.nom));
    if (Array.isArray(bSrc?.deps)) DEPS = prepareZones(bSrc.deps, (pr) => pickStr(pr.nom));
    if (Array.isArray(bSrc?.beProvs)) BE_PROVS = prepareZones(bSrc.beProvs, (pr) => pickStr(pr.nom), false);
    if (bSrc?.beBorder?.geometry) { BE_BORDER = { name: 'Belgique', geom: bSrc.beBorder.geometry, box: ringBox(ringsOf(bSrc.beBorder.geometry)) }; beBorderSource = bSrc.beBorderSource || ''; }
    buildBeFallbackBorder();
    assignDepParents();
  
    const src = Array.isArray(saved?.items) && saved.items.length ? saved : readJson(KEYS.data, null);
    if (Array.isArray(src?.items) && src.items.length) {
      savedUpdatedAt = src.updatedAt || null;
      const clean = src.items.filter((p) => {
        if (p.cat === 'cemetery' && (!p.tags || p.tags.length === 1)) return false;
        if (STORE_CATS.has(p.cat) && (!p.tags || p.tags.length === 1)) return false;
        return true;
      });
      if (clean.length) setPoints(clean, false);
    }
    dataReady = true;
    ensureBoundariesInBackground();
  }
  
  async function loadFromWikidata() {
    if (state.loading) return;
    state.loading = true; state.cancelled = false; state.loadStatus = `Wikidata (0/${WIKIDATA_KEYS.length})…`;
    renderPanel(); ensureBoundariesInBackground();
  
    const byId = new Map(POINTS.map((p) => [p.id, strip(p)]));
    let cursor = 0, done = 0, ok = 0, fail = 0;
    const worker = async () => {
      while (cursor < WIKIDATA_KEYS.length && !state.cancelled) {
        const key = WIKIDATA_KEYS[cursor++];
        try { mergeInto(byId, parseBindings((await fetchSparql(CATEGORIES[key].query))?.results?.bindings || [], key)); ok++; }
        catch (e) { fail++; console.warn(`[Bikepoints] ${key}`, e); }
        finally {
          done++; state.loadStatus = `Wikidata (${done}/${WIKIDATA_KEYS.length}) · ${CATEGORIES[key].label}`;
          if (done % 4 === 0 || done === WIKIDATA_KEYS.length) { setPoints([...byId.values()]); drawMap(); }
          renderPanel();
        }
      }
    };
  
    try {
      await Promise.all(Array.from({ length: WIKIDATA_CONCURRENCY }, worker));
      if (ok) { setPoints([...byId.values()]); await saveDataset(); toast(`${POINTS.length} points prêts${fail ? ` (${fail} cat. en erreur)` : ''}`); }
      else if (!state.cancelled) toast('Wikidata injoignable');
    } finally { state.loading = false; state.cancelled = false; state.loadStatus = ''; refresh(); }
  }
  
  // --- Chargement paresseux des cimetières (cemeteries-data.json -> IDB) ---
  async function loadCemeteriesLazy(manual = false) {
    if (CEM_PTS || state.cemLoading) return;
    if (cemLoadFailed && !manual) return;
    cemLoadFailed = false;
    state.cemLoading = true;
    if (nodes.toolbar) renderToolbar();
    try {
      const cached = await idbGet('cemeteries');
      if (cached?.pts?.length && Date.now() - (cached.cachedAt || 0) < DATA_TTL_MS) {
        CEM_PTS = cached.pts instanceof Float32Array ? cached.pts : new Float32Array(cached.pts);
        cemCacheKey = null;
        return;
      }
      toast('Chargement des cimetières…');
      const json = JSON.parse(await httpGet(CEMETERIES_URL, {}, 30000));
      if (!Array.isArray(json?.pts) || !json.pts.length) throw new Error('JSON vide ou invalide');
      CEM_PTS = new Float32Array(json.pts);
      cemCacheKey = null;
      await idbSet('cemeteries', { cachedAt: Date.now(), pts: CEM_PTS });
      const countTxt = (CEM_PTS.length / 2).toLocaleString('fr-FR');
      if (currentMap?.getZoom?.() < 8) toast(`${countTxt} cimetières prêts — zoomez (≥ 8) pour les afficher`);
      else toast(`${countTxt} cimetières prêts`);
    } catch (e) {
      cemLoadFailed = true;
      console.warn('[Bikepoints] cemeteries-data.json', e);
      toast(`Erreur cimetières : ${String(e?.message || 'inconnue').slice(0, 50)}`);
    } finally {
      state.cemLoading = false;
      if (nodes.toolbar) refresh();
    }
  }
  
  // --- Chargement paresseux des magasins (stores-data.json -> IDB) ---
  function unpackStores(rows) {
    const list = rows.map(([id, code, name, city, hours, lng, lat]) => {
      const cat = code === 'l' ? 'lidl' : 'leclerc';
      const label = CATEGORIES[cat].label;
      return {
        id: `repo_${id}`, name: name || label,
        desc: [label + (city ? ` · ${city}` : ''), hours ? `Horaires : ${hours}` : ''].filter(Boolean).join(' — '),
        cat, tags: [cat], region: '', subzone: '', lng: Number(lng), lat: Number(lat),
        ele: null, tier: 0, score: 0, image: '', wiki: '',
        search: `${name || ''} ${city || ''} ${label}`.toLowerCase()
      };
    });
    STORES = list;
    STORES_BY_ID = new Map(list.map((s) => [s.id, s]));
    storeCacheKey = null;
  }
  
  async function loadStoresLazy(manual = false) {
    if (STORES || state.storeLoading) return;
    if (storeLoadFailed && !manual) return;
    storeLoadFailed = false;
    state.storeLoading = true;
    if (nodes.toolbar) renderToolbar();
    try {
      const cached = await idbGet('stores');
      if (Array.isArray(cached?.rows) && cached.rows.length && Date.now() - (cached.cachedAt || 0) < DATA_TTL_MS) {
        unpackStores(cached.rows);
        return;
      }
      toast('Chargement Lidl / E.Leclerc…');
      const json = JSON.parse(await httpGet(STORES_URL, {}, 30000));
      const rows = Array.isArray(json) ? json : json?.rows;
      if (!Array.isArray(rows) || !rows.length) throw new Error('JSON vide ou invalide');
      unpackStores(rows);
      await idbSet('stores', { cachedAt: Date.now(), rows });
      const countTxt = rows.length.toLocaleString('fr-FR');
      if (currentMap?.getZoom?.() < 7) toast(`${countTxt} magasins prêts — zoomez (≥ 7) pour les afficher`);
      else toast(`${countTxt} magasins Lidl / E.Leclerc prêts`);
    } catch (e) {
      storeLoadFailed = true;
      console.warn('[Bikepoints] stores-data.json', e);
      toast(`Erreur magasins : ${String(e?.message || 'inconnue').slice(0, 50)}`);
    } finally {
      state.storeLoading = false;
      if (nodes.toolbar) refresh();
    }
  }
  
  // --- Filtrage commun par zones ---
  function filterByFocus(items, isStore = false) {
    if (zoneMode === 'all') return isStore ? items.filter((s) => !hiddenStores.has(s.id)) : items;
    const focus = activeFocusZones();
    if (!focus.length) return [];
    const out = [];
    if (isStore) {
      for (const s of items) {
        if (hiddenStores.has(s.id)) continue;
        for (const z of focus) {
          const [w, so, e, n] = z.box;
          if (s.lng >= w && s.lng <= e && s.lat >= so && s.lat <= n && pointInGeom(s.lng, s.lat, z.geom)) { out.push(s); break; }
        }
      }
    } else {
      for (let i = 0; i < items.length; i += 2) {
        const lng = items[i], lat = items[i + 1];
        for (const z of focus) {
          const [w, so, e, n] = z.box;
          if (lng >= w && lng <= e && lat >= so && lat <= n && pointInGeom(lng, lat, z.geom)) { out.push([lng, lat]); break; }
        }
      }
    }
    return out;
  }
  
  const zoneCacheSig = () => `${zoneMode}|${beSelected ? 1 : 0}|${[...selectedRegions].sort().join(',')}|${[...selectedSubzones].sort().join(',')}`;
  
  function getFilteredCemeteries() {
    if (!showCemeteries || !CEM_PTS) return [];
    const zKey = zoneCacheSig();
    if (cemCacheKey === zKey) return cemFiltered;
    if (zoneMode === 'all') {
      const all = [];
      for (let i = 0; i < CEM_PTS.length; i += 2) all.push([CEM_PTS[i], CEM_PTS[i + 1]]);
      cemFiltered = all;
    } else {
      cemFiltered = filterByFocus(CEM_PTS, false);
    }
    cemCacheKey = zKey;
    return cemFiltered;
  }
  
  function getFilteredStores() {
    if (!showStores || !STORES) return [];
    const zKey = `${zoneCacheSig()}|${hiddenStores.size}`;
    if (storeCacheKey === zKey) return storeFiltered;
    storeFiltered = filterByFocus(STORES, true);
    storeCacheKey = zKey;
    return storeFiltered;
  }
  
  // --- Filtrage à facettes ---
  function regionsWithSubSet() {
    const set = new Set();
    for (const k of selectedSubzones) { const i = k.indexOf('|'); if (i > 0) set.add(k.slice(0, i)); }
    return set;
  }
  
  function matchesZone(p, withSub = regionsWithSubSet()) {
    if (zoneMode === 'all') return true;
    const sk = p.subzone ? `${p.region}|${p.subzone}` : '';
    if (sk && selectedSubzones.has(sk)) return true;
    if (p.region === 'Belgique') return beSelected && !withSub.has('Belgique');
    return selectedRegions.has(p.region) && !withSub.has(p.region);
  }
  
  const matchesStatus = (p) => filters.status === 'all' || (filters.status === 'done') === visited.has(p.id);
  const matchesEle = (p) => !filters.minEle || (p.ele !== null && p.ele >= filters.minEle);
  const matchesCat = (p) => p.tags.some((t) => activeCats.has(t));
  const matchesTier = (p) => selectedTiers.has(p.tier);
  const isInView = (p) => !currentMap?.getBounds || ((b) => p.lng >= b.getWest() && p.lng <= b.getEast() && p.lat >= b.getSouth() && p.lat <= b.getNorth())(currentMap.getBounds());
  
  function computeFacets(useView = filters.inViewOnly) {
    const q = filters.search.trim().toLowerCase();
    const searchStore = /\b(lidl|leclerc)\b/.test(q);
    const withSub = regionsWithSubSet();
    const catCounts = {};
    const tierCounts = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    const regionCounts = {};
    const retained = [];
    const mapRetained = [];
    let progTotal = 0, progDone = 0;
  
    for (const p of POINTS) {
      const zOk = matchesZone(p, withSub);
      if (zOk) { progTotal++; if (visited.has(p.id)) progDone++; }
      if (!matchesStatus(p) || !matchesEle(p) || (q && !p.search.includes(q))) continue;
      const cOk = matchesCat(p), tOk = matchesTier(p);
      if (zOk && cOk && tOk) mapRetained.push(p);
      if (useView && !isInView(p)) continue;
      if (cOk && tOk) {
        if (p.region && p.region !== 'France') regionCounts[`r:${p.region}`] = (regionCounts[`r:${p.region}`] || 0) + 1;
        if (p.subzone) regionCounts[`s:${p.region}|${p.subzone}`] = (regionCounts[`s:${p.region}|${p.subzone}`] || 0) + 1;
      }
      if (zOk && tOk) p.tags.forEach((t) => { if (!STORE_CATS.has(t)) catCounts[t] = (catCounts[t] || 0) + 1; });
      if (zOk && cOk) tierCounts[p.tier]++;
      if (zOk && cOk && tOk) retained.push(p);
    }
  
    const cemPts = getFilteredCemeteries();
    const storePts = getFilteredStores();
    if (searchStore && storePts.length) {
      for (const s of storePts) {
        if (s.search.includes(q) && (!useView || isInView(s))) retained.push(s);
      }
    }
    return { catCounts, tierCounts, regionCounts, retained, mapRetained, cemPts, cemCount: cemPts.length, storePts, storeCount: storePts.length, progTotal, progDone };
  }
  
  function subzonesForRegion(rName) {
    return rName === 'Belgique' ? BE_PROVS : DEPS.filter((d) => d.parent === rName);
  }
  
  function activeFocusZones() {
    if (zoneMode === 'all') return [];
    const withSub = regionsWithSubSet();
    const out = [];
    if (beSelected) {
      if (withSub.has('Belgique')) BE_PROVS.forEach((sz) => { if (selectedSubzones.has(`Belgique|${sz.name}`)) out.push(sz); });
      else if (BE_BORDER) out.push(BE_BORDER);
    }
    for (const rName of selectedRegions) {
      if (withSub.has(rName)) subzonesForRegion(rName).forEach((sz) => { if (selectedSubzones.has(`${rName}|${sz.name}`)) out.push(sz); });
      else { const reg = REGIONS.find((x) => x.name === rName); if (reg) out.push(reg); }
    }
    return out;
  }
  
  function activeZoneLabel() {
    if (zoneMode === 'all') return 'Zones';
    const withSub = regionsWithSubSet();
    if (!beSelected && !selectedRegions.size) return '0 zone';
    if (beSelected && !selectedRegions.size && !withSub.has('Belgique')) return 'Belgique';
    if (!beSelected && REGIONS.length && selectedRegions.size === REGIONS.length && !withSub.size) return 'France';
    const names = [];
    if (beSelected) {
      if (withSub.has('Belgique')) { for (const sk of selectedSubzones) if (sk.startsWith('Belgique|')) names.push(sk.slice(9)); }
      else names.push('Belgique');
    }
    for (const rName of selectedRegions) {
      if (withSub.has(rName)) { for (const sk of selectedSubzones) if (sk.startsWith(`${rName}|`)) names.push(sk.slice(rName.length + 1).replace(/\s*\(\d+[AB]?\)$/, '')); }
      else names.push(rName);
    }
    return names.length === 1 ? (names[0].length > 18 ? `${names[0].slice(0, 16)}…` : names[0]) : `${names.length} zones`;
  }
  
  const countActiveFilters = () => [
    zoneMode !== 'all', filters.minEle > 0, selectedTiers.size < ALL_TIERS.length,
    activeCats.size < SCENIC_CAT_KEYS.length, filters.status !== 'all', filters.search.trim() !== '', filters.inViewOnly
  ].filter(Boolean).length;
  
  function activePresetKey() {
    for (const k of QUICK_PRESETS) {
      const [, cats, tiers] = PRESETS[k];
      if (activeCats.size === cats.length && selectedTiers.size === tiers.length && cats.every((c) => activeCats.has(c)) && tiers.every((t) => selectedTiers.has(t))) return k;
    }
    return '';
  }

  // ---- src/map.js ----
  function makeStoreIcon(bg, letter, accent) {
    const size = 48, c = document.createElement('canvas');
    c.width = size; c.height = size;
    const ctx = c.getContext('2d'), pad = 4, r = 10, w = size - pad * 2;
    ctx.beginPath();
    ctx.moveTo(pad + r, pad);
    ctx.lineTo(pad + w - r, pad); ctx.quadraticCurveTo(pad + w, pad, pad + w, pad + r);
    ctx.lineTo(pad + w, pad + w - r); ctx.quadraticCurveTo(pad + w, pad + w, pad + w - r, pad + w);
    ctx.lineTo(pad + r, pad + w); ctx.quadraticCurveTo(pad, pad + w, pad, pad + w - r);
    ctx.lineTo(pad, pad + r); ctx.quadraticCurveTo(pad, pad, pad + r, pad);
    ctx.closePath();
    ctx.fillStyle = bg; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = '#FFFBF2'; ctx.stroke();
    ctx.fillStyle = accent; ctx.fillRect(pad + 6, pad + w - 9, w - 12, 4);
    ctx.fillStyle = '#FFFFFF'; ctx.font = '900 24px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(letter, size / 2, size / 2 - 2);
    return ctx.getImageData(0, 0, size, size);
  }
  
  function ensureStoreIcons(map) {
    if (typeof map.hasImage !== 'function' || typeof map.addImage !== 'function') return;
    try {
      if (!map.hasImage('frpts-icon-lidl')) map.addImage('frpts-icon-lidl', makeStoreIcon('#0050AA', 'L', '#FFF000'), { pixelRatio: 2 });
      if (!map.hasImage('frpts-icon-leclerc')) map.addImage('frpts-icon-leclerc', makeStoreIcon('#E65100', 'E', '#FFFFFF'), { pixelRatio: 2 });
    } catch (e) {}
  }
  
  // --- Masque grisâtre uniforme en canvas 2D (aucun bug de trous adjacents ni de couture de tuiles) ---
  let maskCanvas = null;
  let maskRaf = 0;
  
  const lngToMercX = (lng) => (lng + 180) / 360;
  const latToMercY = (lat) => {
    const s = Math.sin(clamp(lat, -85.0511, 85.0511) * Math.PI / 180);
    return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
  };
  
  function ensureMaskCanvas(map) {
    if (maskCanvas && maskCanvas.isConnected) return maskCanvas;
    const container = map.getContainer?.();
    if (!container) return null;
    maskCanvas = document.createElement('canvas');
    maskCanvas.id = 'frpts-mask-canvas';
    maskCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0;';
    const glContainer = container.querySelector('.maplibregl-canvas-container, .mapboxgl-canvas-container');
    if (glContainer) glContainer.after(maskCanvas);
    else container.appendChild(maskCanvas);
    return maskCanvas;
  }
  
  function drawMaskOverlay() {
    maskRaf = 0;
    const map = currentMap;
    if (!map) return;
    const canvas = ensureMaskCanvas(map);
    if (!canvas) return;
    const rect = map.getContainer().getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
  
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
  
    const focus = display === 'hidden' ? [] : activeFocusZones();
    if (!focus.length) return;
  
    const bounds = map.getBounds?.();
    const useFast = Math.abs(map.getBearing?.() || 0) < 0.01 && Math.abs(map.getPitch?.() || 0) < 0.01;
    let scale = 0, ox = 0, oy = 0;
    if (useFast) {
      const center = map.getCenter();
      const p0 = map.project(center);
      const p1 = map.project([center.lng + 0.1, center.lat]);
      scale = (p1.x - p0.x) * 3600;
      ox = p0.x - lngToMercX(center.lng) * scale;
      oy = p0.y - latToMercY(center.lat) * scale;
    }
    const proj = useFast
      ? (lng, lat) => [lngToMercX(lng) * scale + ox, latToMercY(lat) * scale + oy]
      : (lng, lat) => { const p = map.project([lng, lat]); return [p.x, p.y]; };
  
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(44, 30, 20, 0.24)';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
  
    for (const z of focus) {
      if (bounds) {
        const [zw, zs, ze, zn] = z.box;
        if (ze < bounds.getWest() || zw > bounds.getEast() || zn < bounds.getSouth() || zs > bounds.getNorth()) continue;
      }
      const polys = z.geom.type === 'Polygon' ? [z.geom.coordinates] : z.geom.coordinates;
      for (const poly of polys) {
        ctx.beginPath();
        for (const ring of poly) {
          for (let i = 0; i < ring.length; i++) {
            const [x, y] = proj(ring[i][0], ring[i][1]);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
        }
        ctx.fill('evenodd');
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  
  function scheduleMaskOverlay() {
    if (!maskRaf) maskRaf = requestAnimationFrame(drawMaskOverlay);
  }
  
  // --- Couches MapLibre ---
  const SOURCES = { borders: 'frpts-borders', subborders: 'frpts-subborders', cem: 'frpts-cem', stores: 'frpts-stores', points: 'frpts-points' };
  const HIT_LAYERS = ['frpts-stores', 'frpts-dot-main', 'frpts-dot-local'];
  const LABEL_LAYERS = ['frpts-lbl-top', 'frpts-lbl-mid', 'frpts-lbl-low'];
  const boundMaps = new WeakSet();
  const byZoom = (z1, v1, z2, v2) => ['interpolate', ['linear'], ['zoom'], z1, v1, z2, v2];
  const radiusByTier = (sel, t4, t3, t2, t1, t0) => ['case', ['==', ['get', 'selected'], 1], sel, ['match', ['get', 'tier'], 4, t4, 3, t3, 2, t2, 1, t1, t0]];
  const labelStyle = (font, minz, maxz, s1, s2) => ({ 'symbol-sort-key': ['-', 0, ['get', 'score']], 'text-field': ['get', 'name'], 'text-font': font, 'text-size': byZoom(minz, s1, maxz, s2), 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.78 });
  
  let lastCemRef = null;
  let lastStoresRef = null;
  let lastStoreSel = '';
  
  function getLabelFont(map) {
    const style = map.getStyle();
    if (!style?.glyphs) return null;
    const layer = (style.layers || []).find((x) => typeof x.layout?.['text-font']?.[0] === 'string');
    return layer ? layer.layout['text-font'] : null;
  }
  
  function layerDefs(map) {
    const round = { 'line-join': 'round', 'line-cap': 'round' };
    const dotPaint = {
      'circle-radius': byZoom(4.5, radiusByTier(9, 6.2, 4.6, 3.3, 2.3, 2.1), 12, radiusByTier(12, 10.5, 8.2, 6.4, 4.8, 4.6)),
      'circle-color': ['get', 'color'],
      'circle-stroke-width': ['case', ['==', ['get', 'selected'], 1], 3.2, ['>=', ['get', 'tier'], 4], 2.2, 1.3],
      'circle-stroke-color': ['case', ['==', ['get', 'selected'], 1], '#D97706', ['>=', ['get', 'tier'], 4], '#F59E0B', '#FFFBF2']
    };
    const defs = [
      { id: 'frpts-borders-line', type: 'line', source: SOURCES.borders, layout: round, paint: { 'line-color': '#78350F', 'line-width': byZoom(5, 1.1, 11, 2), 'line-opacity': 0.42 } },
      { id: 'frpts-subborders-line', type: 'line', source: SOURCES.subborders, layout: round, paint: { 'line-color': '#92400E', 'line-width': 1, 'line-opacity': 0.4, 'line-dasharray': [3, 3] } },
      { id: 'frpts-cem-dots', type: 'circle', source: SOURCES.cem, minzoom: 8, paint: { 'circle-radius': byZoom(8, 2.2, 13, 4.6), 'circle-color': '#64748B', 'circle-stroke-width': 1, 'circle-stroke-color': '#FFFBF2', 'circle-opacity': 0.86 } },
      { id: 'frpts-dot-local', type: 'circle', source: SOURCES.points, minzoom: 9, filter: ['all', ['==', ['get', 'tier'], 0], ['==', ['get', 'selected'], 0]], paint: dotPaint },
      { id: 'frpts-dot-main', type: 'circle', source: SOURCES.points, filter: ['any', ['>=', ['get', 'tier'], 1], ['==', ['get', 'selected'], 1]], layout: { 'circle-sort-key': ['get', 'tier'] }, paint: dotPaint },
      { id: 'frpts-store-sel', type: 'circle', source: SOURCES.stores, filter: ['==', ['get', 'selected'], 1], paint: { 'circle-radius': byZoom(7, 13, 13, 20), 'circle-color': '#F59E0B', 'circle-opacity': 0.35, 'circle-stroke-width': 2.5, 'circle-stroke-color': '#D97706' } },
      {
        id: 'frpts-stores', type: 'symbol', source: SOURCES.stores, minzoom: 7,
        layout: {
          'icon-image': ['case', ['==', ['get', 'cat'], 'lidl'], 'frpts-icon-lidl', 'frpts-icon-leclerc'],
          'icon-size': byZoom(7, ['case', ['==', ['get', 'selected'], 1], 0.85, 0.58], 13, ['case', ['==', ['get', 'selected'], 1], 1.25, 1.0]),
          'icon-allow-overlap': true, 'icon-ignore-placement': true
        }
      }
    ];
    const font = getLabelFont(map);
    if (font) {
      const lblPaint = { 'text-color': ['case', ['==', ['get', 'done'], 1], '#3F6212', '#2C1E14'], 'text-halo-color': '#FFFBF2', 'text-halo-width': 2.3 };
      defs.push(
        { id: 'frpts-lbl-top', type: 'symbol', source: SOURCES.points, minzoom: 6, filter: ['>=', ['get', 'tier'], 3], layout: labelStyle(font, 6, 12, 10.5, 13), paint: lblPaint },
        { id: 'frpts-lbl-mid', type: 'symbol', source: SOURCES.points, minzoom: 8, filter: ['==', ['get', 'tier'], 2], layout: labelStyle(font, 8, 12, 10, 12), paint: lblPaint },
        { id: 'frpts-lbl-low', type: 'symbol', source: SOURCES.points, minzoom: 10, filter: ['<=', ['get', 'tier'], 1], layout: labelStyle(font, 10, 13, 9.5, 11), paint: lblPaint }
      );
    }
    return defs;
  }
  
  const hasAllLayers = (map) => Boolean(map.getSource(SOURCES.points) && map.getSource(SOURCES.stores) && map.getLayer('frpts-dot-main') && map.getLayer('frpts-stores') && map.getLayer('frpts-cem-dots'));
  
  function buildGeoJson(facets, needCem, needStores) {
    const fc = (features) => ({ type: 'FeatureCollection', features });
    if (display === 'hidden') return { borders: fc([]), subborders: fc([]), cem: fc([]), stores: fc([]), points: fc([]) };
  
    const seenSel = new Set(), list = [];
    for (const p of facets.mapRetained) { list.push(p); if (p.id === selectedId) seenSel.add(p.id); }
    if (selectedId && !seenSel.has(selectedId) && BY_ID.has(selectedId)) list.push(BY_ID.get(selectedId));
  
    const points = list.map((p) => ({
      type: 'Feature',
      properties: {
        id: p.id, name: p.ele ? `${p.name} (${p.ele} m)` : p.name,
        score: p.score, tier: p.tier, done: visited.has(p.id) ? 1 : 0, selected: p.id === selectedId ? 1 : 0,
        color: p.id === selectedId ? '#2C1E14' : visited.has(p.id) ? '#4D7C0F' : CATEGORIES[p.cat].color
      },
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] }
    }));
  
    const cem = needCem ? facets.cemPts.map((coord) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: coord } })) : null;
    const stores = needStores ? facets.storePts.map((s) => ({
      type: 'Feature',
      properties: { id: s.id, cat: s.cat, tier: 0, selected: s.id === selectedId ? 1 : 0 },
      geometry: { type: 'Point', coordinates: [s.lng, s.lat] }
    })) : null;
  
    const borders = [...REGIONS, ...(BE_BORDER ? [BE_BORDER] : [])].map((z) => ({ type: 'Feature', properties: {}, geometry: z.geom }));
    const subList = [...selectedRegions, ...(beSelected ? ['Belgique'] : [])];
    const subborders = subList.flatMap((r) => subzonesForRegion(r)).map((z) => ({ type: 'Feature', properties: {}, geometry: z.geom }));
    return { borders: fc(borders), subborders: fc(subborders), cem: cem ? fc(cem) : null, stores: stores ? fc(stores) : null, points: fc(points) };
  }
  
  function mapPadding() {
    return { top: 72, bottom: 36, left: panelOpen && !ui.positions.panel ? 385 : 48, right: (selectedId || selectedCem) && !ui.positions.card ? 345 : 48 };
  }
  
  function zoomToActiveZone() {
    const zones = activeFocusZones();
    if (!currentMap?.fitBounds || !zones.length) return;
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    zones.forEach((z) => { box[0] = Math.min(box[0], z.box[0]); box[1] = Math.min(box[1], z.box[1]); box[2] = Math.max(box[2], z.box[2]); box[3] = Math.max(box[3], z.box[3]); });
    currentMap.fitBounds([[box[0], box[1]], [box[2], box[3]]], { padding: mapPadding(), duration: 700 });
  }
  
  function drawMap(facets = cachedFacets || computeFacets()) {
    const map = currentMap;
    if (!map || (typeof map.isStyleLoaded === 'function' && !map.isStyleLoaded())) return;
    ensureStoreIcons(map);
  
    const curStoreSel = selectedId && STORES_BY_ID.has(selectedId) ? selectedId : '';
    const needCem = display === 'hidden' || !map.getSource(SOURCES.cem) || facets.cemPts !== lastCemRef;
    const needStores = display === 'hidden' || !map.getSource(SOURCES.stores) || facets.storePts !== lastStoresRef || curStoreSel !== lastStoreSel;
    const data = buildGeoJson(facets, needCem, needStores);
  
    try {
      Object.entries(SOURCES).forEach(([k, id]) => {
        if (data[k] === null) return;
        const src = map.getSource(id);
        if (src) src.setData(data[k]);
        else map.addSource(id, { type: 'geojson', data: data[k] });
      });
      lastCemRef = display === 'hidden' ? null : facets.cemPts;
      lastStoresRef = display === 'hidden' ? null : facets.storePts;
      lastStoreSel = display === 'hidden' ? '' : curStoreSel;
    } catch (e) { return; }
  
    const before = map.getLayer('komoot-selected-marker') ? 'komoot-selected-marker' : undefined;
    layerDefs(map).forEach((l) => { if (!map.getLayer(l.id)) try { map.addLayer(l, before); } catch (e) { console.debug(`[Bikepoints] ${l.id}`, e); } });
    if (map.getLayer('frpts-dot-local') && typeof map.setLayerZoomRange === 'function') {
      try { map.setLayerZoomRange('frpts-dot-local', selectedTiers.has(0) && selectedTiers.size === 1 ? 0 : 9, 24); } catch (e) {}
    }
    const lblVis = display === 'full' ? 'visible' : 'none';
    LABEL_LAYERS.forEach((id) => { if (map.getLayer(id)) try { map.setLayoutProperty(id, 'visibility', lblVis); } catch (e) {} });
    scheduleMaskOverlay();
  }
  
  function pointAt(pt, radius) {
    const layers = HIT_LAYERS.filter((id) => currentMap.getLayer(id));
    if (!layers.length) return null;
    const hits = currentMap.queryRenderedFeatures([[pt.x - radius, pt.y - radius], [pt.x + radius, pt.y + radius]], { layers }) || [];
    hits.sort((a, b) => (b.properties.tier || 0) - (a.properties.tier || 0));
    return hits[0] ? String(hits[0].properties.id) : null;
  }
  
  function cemAt(pt, radius) {
    if (!currentMap.getLayer('frpts-cem-dots')) return null;
    const hit = currentMap.queryRenderedFeatures([[pt.x - radius, pt.y - radius], [pt.x + radius, pt.y + radius]], { layers: ['frpts-cem-dots'] })?.[0];
    return hit?.geometry?.coordinates || null;
  }
  
  function select(id) {
    selectedId = id; selectedCem = null; hoveredId = id;
    drawMap(); renderCard();
    if (panelOpen) renderPanel();
  }
  
  function zoomTo(p) {
    if (display === 'hidden') display = 'full';
    select(p.id);
    currentMap.flyTo?.({ center: [p.lng, p.lat], zoom: Math.max(currentMap.getZoom?.() || 10, 12.5), padding: mapPadding(), duration: 650 });
  }
  
  function bindMap(map) {
    if (boundMaps.has(map)) return;
    boundMaps.add(map);
    const ensure = () => { if (map === currentMap && !hasAllLayers(map)) drawMap(); };
    map.on('click', (e) => {
      if (map !== currentMap) return;
      const id = pointAt(e.point, 12);
      if (id) {
        if (e.originalEvent?.button === 0) { e.originalEvent.stopImmediatePropagation(); blockClickUntil = Date.now() + 350; }
        return select(selectedId === id ? null : id);
      }
      const cem = cemAt(e.point, 9);
      if (cem) {
        if (e.originalEvent?.button === 0) { e.originalEvent.stopImmediatePropagation(); blockClickUntil = Date.now() + 350; }
        selectedId = null; hoveredId = null; selectedCem = cem;
        drawMap(); renderCard();
      }
    });
    map.on('mousemove', (e) => {
      if (map !== currentMap) return;
      mousePoint = e.point;
      const id = pointAt(e.point, 10);
      if (id || cemAt(e.point, 8)) map.getCanvas().style.cursor = 'pointer';
      else if (hoveredId) map.getCanvas().style.cursor = '';
      if (id === hoveredId) return;
      hoveredId = id;
      if (id && pKeyDown) select(id);
      else if (selectedId === null && !selectedCem) renderCard();
    });
    map.on('move', () => { if (map === currentMap) scheduleMaskOverlay(); });
    map.on('resize', () => { if (map === currentMap) scheduleMaskOverlay(); });
    map.on('moveend', () => {
      if (map === currentMap && filters.inViewOnly) {
        cachedFacets = computeFacets(); renderToolbar(cachedFacets);
        if (panelOpen) renderPanel(cachedFacets);
      }
    });
    map.on('style.load', ensure);
    map.on('styledata', ensure);
    map.on('idle', ensure);
  }
  
  function findInObjects(root, maxNodes, prefix) {
    const queue = [root], seen = new Set(), skip = new Set(['window', 'document', 'parent', 'top', 'self', 'frames']);
    for (let i = 0; i < queue.length && i < maxNodes; i++) {
      const node = queue[i];
      if (!node || (typeof node !== 'object' && typeof node !== 'function') || seen.has(node)) continue;
      seen.add(node);
      try {
        if (!prefix && typeof node._mapId === 'number' && typeof node.addLayer === 'function') return node;
        for (const k of Object.keys(node)) {
          if (prefix && k.startsWith(prefix)) return node[k];
          if (!skip.has(k) && !k.startsWith('__react')) queue.push(node[k]);
        }
      } catch (e) {}
    }
    return null;
  }
  
  const isAlive = (m) => Boolean(m && typeof m.addSource === 'function' && m.getContainer?.()?.isConnected !== false && m.getCanvas?.()?.isConnected !== false);
  function locateMap() {
    if (isAlive(win.__francePoiKomootMap)) return win.__francePoiKomootMap;
    let map = findInObjects(win, 2500);
    if (!isAlive(map)) {
      for (const el of document.querySelectorAll('.maplibregl-map, .mapboxgl-map, [class*="map"]')) {
        const fiber = findInObjects(el, 400, '__reactFiber') || findInObjects(el, 400, '__reactInternal');
        map = fiber && findInObjects(fiber, 12000);
        if (isAlive(map)) break;
      }
    }
    if (isAlive(map)) win.__francePoiKomootMap = map;
    return isAlive(map) ? map : null;
  }

  // ---- src/ui.js ----
  const CSS = `
    .frp { position:fixed; z-index:99997; box-sizing:border-box; background:rgba(250,244,233,.97); backdrop-filter:blur(8px); color:#2C1E14; border:1px solid #CFB894; border-radius:12px; box-shadow:0 10px 28px rgba(44,30,20,.2); font:13px/1.4 system-ui,-apple-system,sans-serif; }
    .frp[hidden], .frp [hidden] { display:none !important; }
    .frp button, .frp select, .frp input[type=text] { font:inherit; font-weight:600; background:#F1E6D2; color:#2C1E14; border:1px solid #CFB894; border-radius:8px; padding:5px 9px; cursor:pointer; transition:background .15s,border-color .15s; }
    .frp button:hover { background:#E7D4B5; border-color:#B08D60; }
    .frp input[type=text] { cursor:text; font-weight:400; background:#FFFBF2; flex:1; min-width:120px; }
    .frp a { color:#A8440E; text-decoration:none; font-weight:700; }
    .frp a:hover { text-decoration:underline; }
    .frp-btn-accent { background:#A8440E !important; color:#FFF9EE !important; border-color:#9A3412 !important; }
    .frp-btn-accent:hover { background:#9A3412 !important; }
    .frp-btn-cem { background:#57534E !important; color:#FFF9EE !important; border-color:#44403C !important; }
    .frp-btn-cem:hover { background:#44403C !important; }
    .frp-btn-store { background:#0050AA !important; color:#FFF9EE !important; border-color:#003C82 !important; }
    .frp-btn-store:hover { background:#003C82 !important; }
    .frp-toolbar { top:14px; left:14px; display:flex; gap:6px; align-items:center; padding:6px 9px; white-space:nowrap; max-width:calc(100vw - 28px); }
    .frp-zone-menu { top:62px; left:14px; width:430px; max-width:calc(100vw - 28px); max-height:calc(100vh - 82px); overflow-y:auto; padding:12px; z-index:100001; }
    .frp-panel { top:62px; left:14px; width:355px; max-width:calc(100vw - 28px); max-height:calc(100vh - 78px); display:flex; flex-direction:column; padding:12px; z-index:99996; overflow-y:auto; }
    .frp-card { top:14px; right:14px; width:320px; max-width:calc(100vw - 28px); padding:13px; }
    .frp-head { display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; cursor:grab; user-select:none; }
    .frp-tabs { display:flex; gap:4px; background:#EDE0C8; padding:3px; border-radius:9px; margin-bottom:10px; }
    .frp-tab { flex:1; border:none !important; background:transparent !important; color:#6E523E !important; border-radius:7px !important; padding:5px 8px !important; }
    .frp-tab.is-active { background:#FFFBF2 !important; color:#2C1E14 !important; box-shadow:0 1px 4px rgba(44,30,20,.14); }
    .frp-quick { display:flex; gap:4px; margin-bottom:8px; }
    .frp-quick button { flex:1; font-size:12px; padding:4px 6px !important; background:#FFFBF2 !important; border-color:#DECBB0 !important; color:#6E523E !important; }
    .frp-quick button.is-on { background:#F3E2C4 !important; border-color:#A8440E !important; color:#A8440E !important; }
    .frp-sec { margin-bottom:13px; }
    .frp-sec-lbl { font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:.05em; color:#7A5C46; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:4px; }
    .frp-row { display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-bottom:8px; }
    .frp-list { overflow-y:auto; flex:1; min-height:140px; max-height:calc(100vh - 280px); border:1px solid #DECBB0; border-radius:10px; background:#FFFBF2; }
    .frp-item { padding:8px 10px; border-bottom:1px solid #EFE4D2; cursor:pointer; }
    .frp-item:last-child { border-bottom:none; }
    .frp-item:hover { background:#F5EAD6; }
    .frp-item.is-selected { background:#F2D9AE; }
    .frp-muted { color:#6E523E; font-size:12px; }
    .frp-badge { display:inline-block; font-size:11px; font-weight:700; padding:2px 7px; border-radius:999px; color:#FFFBF2; margin-right:4px; }
    .frp-badge-sq { border-radius:5px; }
    .frp-stars { color:#B45309; font-weight:800; }
    .frp-chips { display:flex; flex-wrap:wrap; gap:5px; }
    .frp-chip { display:inline-flex; align-items:center; gap:5px; font-size:12px; padding:3px 8px !important; border-radius:999px !important; background:#FFFBF2 !important; border-color:#DECBB0 !important; color:#6E523E !important; opacity:.62; }
    .frp-chip.is-on { opacity:1; background:#F3E2C4 !important; border-color:#A8440E !important; color:#2C1E14 !important; }
    .frp-img { width:100%; height:158px; object-fit:cover; border-radius:9px; margin-bottom:9px; background:#EDE0C8; }
    .frp-prog { height:5px; background:#E5D5BC; border-radius:999px; overflow:hidden; margin-bottom:8px; }
    .frp-prog > div { height:100%; background:#4D7C0F; border-radius:999px; }
    .frp-link-btn { background:transparent !important; border:none !important; padding:2px 4px !important; color:#A8440E !important; font-size:12px !important; }
    .frp-toast { bottom:22px; left:50%; transform:translateX(-50%); padding:9px 15px; background:#2C1E14; color:#FFF9EE; border-color:#78350F; z-index:100006; pointer-events:none; }
  `;
  
  const nodes = {};
  const btn = (action, label, cls = '', title = '') => `<button type="button" data-action="${action}" class="${cls}" title="${esc(title)}">${label}</button>`;
  const opts = (entries, cur) => entries.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const chipBtn = (action, id, on, label, count, mark = '', color = '') => `<button type="button" class="frp-chip ${on ? 'is-on' : ''}" data-action="${action}" data-id="${esc(id)}">${mark ? `<span style="color:${color}">${mark}</span>` : ''}${esc(label)} <span>(${count})</span></button>`;
  
  function createNode(name) {
    const el = document.createElement('div');
    el.id = `frpts-${name}`;
    el.className = `frp ${name === 'zoneMenu' ? 'frp-zone-menu' : `frp-${name}`}`;
    el.hidden = true;
    document.body.appendChild(el);
    nodes[name] = el;
    applyPos(name);
    return el;
  }
  
  function applyPos(name) {
    const pos = ui.positions[name];
    Object.assign(nodes[name].style, pos
      ? { left: `${clamp(pos.left, 6, Math.max(6, window.innerWidth - 200))}px`, top: `${clamp(pos.top, 6, Math.max(6, window.innerHeight - 80))}px`, right: 'auto', bottom: 'auto', transform: 'none' }
      : { left: '', top: '', right: '', bottom: '', transform: '' });
  }
  
  function makeDraggable(name) {
    const el = nodes[name];
    const isHandle = (e) => e.target.closest('[data-drag]') && !e.target.closest('button, input, select, a, label');
    el.addEventListener('mousedown', (down) => {
      if (!isHandle(down)) return;
      down.preventDefault();
      const rect = el.getBoundingClientRect();
      const move = (e) => { ui.positions[name] = { left: e.clientX - down.clientX + rect.left, top: e.clientY - down.clientY + rect.top }; applyPos(name); };
      const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); saveUi(); };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });
    el.addEventListener('dblclick', (e) => { if (!isHandle(e)) return; delete ui.positions[name]; applyPos(name); saveUi(); });
  }
  
  let toastTimer;
  function toast(msg) {
    if (!nodes.toast) return;
    nodes.toast.textContent = msg;
    nodes.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { nodes.toast.hidden = true; }, 3200);
  }
  
  function setOverlays(panel, zone) {
    panelOpen = panel;
    zoneMenuOpen = zone;
    renderZoneMenu();
    renderToolbar();
    renderPanel();
  }
  
  function toggleLazyLayer(active, data, loader, minZoom, label) {
    saveUi();
    if (active && !data) {
      renderToolbar();
      loader(true);
      return;
    }
    refresh();
    if (active && currentMap?.getZoom?.() < minZoom) toast(`Zoomez un peu (zoom ≥ ${minZoom}) pour voir ${label}`);
  }
  
  function refresh() {
    cachedFacets = computeFacets();
    drawMap(cachedFacets);
    renderToolbar(cachedFacets);
    renderZoneMenu(cachedFacets);
    renderCard();
    renderPanel(cachedFacets);
  }
  
  function renderToolbar(facets = cachedFacets || computeFacets()) {
    if (!nodes.toolbar) return;
    const labels = { full: 'Complet', dots: 'Points', hidden: 'Masqué' };
    const changed = countActiveFilters();
    const cemLbl = state.cemLoading ? 'Cimetières…' : (showCemeteries && facets.cemCount ? `Cimetières (${facets.cemCount})` : 'Cimetières');
    const storeLbl = state.storeLoading ? 'Lidl/Leclerc…' : (showStores && facets.storeCount ? `Lidl/Leclerc (${facets.storeCount})` : 'Lidl/Leclerc');
    nodes.toolbar.innerHTML = `<span data-drag style="cursor:grab;color:#8C6E54" title="Déplacer">⠿</span>`
      + btn('toggle-panel', state.loading ? 'Chargement…' : `POI (${facets.retained.length})${changed ? ' •' : ''}`, panelOpen ? 'frp-btn-accent' : '', 'Ouvrir liste et filtres')
      + btn('toggle-zone-menu', `${esc(activeZoneLabel())} ▾`, zoneMenuOpen || zoneMode !== 'all' ? 'frp-btn-accent' : '', 'Choisir régions / départements')
      + btn('toggle-cem', cemLbl, showCemeteries ? 'frp-btn-cem' : '', "Cimetières (points d'eau)")
      + btn('toggle-stores', storeLbl, showStores ? 'frp-btn-store' : '', 'Magasins Lidl & E.Leclerc')
      + btn('cycle-display', labels[display], '', 'Changer le mode d’affichage');
    nodes.toolbar.hidden = false;
  }
  
  function renderZoneMenu(facets = cachedFacets || computeFacets()) {
    const el = nodes.zoneMenu;
    if (!el) return;
    el.hidden = !zoneMenuOpen;
    if (!zoneMenuOpen) return;
  
    const menuScroll = el.scrollTop;
    const rc = facets.regionCounts;
    const regOnly = zoneMode === 'custom' && !beSelected && REGIONS.length > 0 && selectedRegions.size === REGIONS.length && !selectedSubzones.size;
    const beOnly = zoneMode === 'custom' && beSelected && !selectedRegions.size;
  
    const regChips = REGIONS.map((r) => chipBtn('toggle-region', r.name, selectedRegions.has(r.name), r.name, rc[`r:${r.name}`] || 0)).join('');
    const subSectionHtml = (rName, title) => {
      const subs = subzonesForRegion(rName);
      if (!subs.length) return '';
      const chips = subs.map((sz) => {
        const key = `${rName}|${sz.name}`;
        return chipBtn('toggle-subzone', key, selectedSubzones.has(key), sz.name, rc[`s:${key}`] || 0);
      }).join('');
      return `<div class="frp-sec"><div class="frp-sec-lbl"><span>${esc(title)}</span><span><button type="button" class="frp-link-btn" data-action="sub-all" data-id="${esc(rName)}">Tout cocher</button>·<button type="button" class="frp-link-btn" data-action="sub-none" data-id="${esc(rName)}">Tout décocher</button></span></div><div class="frp-chips">${chips}</div></div>`;
    };
  
    const subSections = [
      ...(beSelected ? [subSectionHtml('Belgique', 'Provinces belges')] : []),
      ...[...selectedRegions].map((rName) => subSectionHtml(rName, `Départements · ${rName}`))
    ].join('');
  
    el.innerHTML = `
      <div class="frp-head"><strong>Zones</strong>${btn('close-zone-menu', '✕')}</div>
      <div class="frp-row">
        ${btn('zone-all', 'Tout (FR+BE)', zoneMode === 'all' ? 'frp-btn-accent' : '')}
        ${btn('zone-fr', 'France', regOnly ? 'frp-btn-accent' : '')}
        ${btn('zone-be', 'Belgique', beOnly ? 'frp-btn-accent' : '')}
      </div>
      <div class="frp-sec">
        <div class="frp-sec-lbl"><span>Régions (France)</span><span>${btn('reg-all', 'Tout cocher', 'frp-link-btn')}·${btn('reg-none', 'Tout décocher', 'frp-link-btn')}</span></div>
        ${REGIONS.length ? `<div class="frp-chips">${regChips}</div>` : '<span class="frp-muted">Chargement des frontières…</span>'}
      </div>
      ${subSections}
      <div class="frp-muted">Sans sous-zone cochée dans une région, toute la région est incluse.</div>`;
    el.scrollTop = menuScroll;
  }
  
  function zoneProgressBar(facets) {
    if (!facets.progTotal || (!facets.progDone && zoneMode === 'all')) return '';
    const pct = Math.round((facets.progDone / facets.progTotal) * 100);
    return `<div class="frp-muted" style="margin-bottom:3px">${esc(zoneMode === 'all' ? 'FR + BE' : activeZoneLabel())} · <strong>${facets.progDone} / ${facets.progTotal}</strong> visités (${pct} %)</div><div class="frp-prog"><div style="width:${pct}%"></div></div>`;
  }
  
  function pointRow(p, extra = '') {
    const store = isPureStore(p);
    const stars = !store ? TIER_BY_ID[p.tier][2] : '';
    const loc = [p.subzone, p.region].filter(Boolean).join(' · ');
    return `<div class="frp-item ${p.id === selectedId ? 'is-selected' : ''}" data-action="zoom" data-id="${esc(p.id)}">
      <div><strong>${visited.has(p.id) ? '<span style="color:#4D7C0F">✓</span> ' : ''}${stars ? `<span class="frp-stars">${stars}</span> ` : ''}${esc(p.name)}</strong></div>
      <div class="frp-muted"><span style="color:${CATEGORIES[p.cat].color}">${store ? '■' : '●'}</span> ${esc(p.tags.map((t) => CATEGORIES[t].label).join(' · '))}${loc ? ` · ${esc(loc)}` : ''}${p.ele ? ` · <strong>${p.ele} m</strong>` : ''}${extra}</div>
    </div>`;
  }
  
  function renderListTab(facets, changed) {
    const center = view.sort === 'near' && currentMap ? currentMap.getCenter() : null;
    const sorted = facets.retained.slice();
    if (center) sorted.forEach((p) => { p.distanceKm = haversineKm([center.lng, center.lat], [p.lng, p.lat]); });
    sorted.sort((a, b) => {
      if (view.sort === 'ele' && (a.ele === null) !== (b.ele === null)) return a.ele === null ? 1 : -1;
      return view.dir * SORTS[view.sort][2](a, b) || a.name.localeCompare(b.name, 'fr');
    });
  
    const rows = sorted.slice(0, view.shown).map((p) => pointRow(p, center ? ` · à ${p.distanceKm.toFixed(1)} km` : '')).join('');
    const rest = sorted.length - view.shown;
    const curPreset = activePresetKey();
    const quickBtns = QUICK_PRESETS.map((k) => `<button type="button" data-action="preset" data-id="${k}" class="${curPreset === k ? 'is-on' : ''}">${esc(PRESETS[k][0])}</button>`).join('');
    const emptyMsg = POINTS.length
      ? `<div class="frp-item frp-muted" style="text-align:center">Aucun point retenu.${changed ? ` ${btn('reset-filters', 'Réinitialiser', 'frp-link-btn')}` : ''}</div>`
      : `<div class="frp-item" style="text-align:center">${btn('reload', state.loading ? 'En cours…' : 'Charger Wikidata', 'frp-btn-accent')}</div>`;
  
    return `${zoneProgressBar(facets)}
      <div class="frp-row"><input type="text" data-field="search" placeholder="Rechercher un lieu, lidl, leclerc…" value="${esc(filters.search)}"></div>
      <div class="frp-quick">${quickBtns}</div>
      <div class="frp-row">
        <select data-field="sort" style="flex:1">${opts(Object.entries(SORTS).map(([k, [l]]) => [k, `Tri : ${l}`]), view.sort)}</select>
        ${btn('reverse', view.dir < 0 ? '↓' : '↑', '', 'Inverser le tri')}
        <label class="frp-muted" style="display:inline-flex;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" data-field="in-view" ${filters.inViewOnly ? 'checked' : ''}> Vue</label>
      </div>
      <div class="frp-list">${rows + (rest > 0 ? `<div class="frp-item" style="text-align:center">${btn('more', `Afficher ${Math.min(PAGE_SIZE, rest)} de plus (${rest})`)}</div>` : '') || emptyMsg}</div>`;
  }
  
  function renderFiltersTab(facets, changed) {
    const { catCounts, tierCounts } = facets;
    const tierChips = TIERS.map(([id, lbl, stars, color]) => chipBtn('toggle-tier', id, selectedTiers.has(id), lbl, tierCounts[id] || 0, stars || '●', color)).join('');
    const visibleCats = SCENIC_CAT_KEYS.filter((k) => (catCounts[k] || 0) > 0);
    const catChips = visibleCats.map((k) => chipBtn('toggle-cat', k, activeCats.has(k), CATEGORIES[k].label, catCounts[k], '●', CATEGORIES[k].color)).join('');
    const presets = Object.entries(PRESETS).map(([k, [l]]) => `<button type="button" class="frp-link-btn" data-action="preset" data-id="${k}">${esc(l)}</button>`).join('·');
    const updated = savedUpdatedAt ? ` · MAJ ${new Date(savedUpdatedAt).toLocaleDateString('fr-FR')}` : '';
  
    return `
      <div class="frp-sec"><div class="frp-sec-lbl"><span>Niveaux</span></div><div class="frp-chips">${tierChips}</div></div>
      <div class="frp-sec"><div class="frp-sec-lbl"><span>Catégories (${visibleCats.length})</span><span>${presets}</span></div><div class="frp-chips">${catChips || '<span class="frp-muted">Aucune catégorie dans cette sélection.</span>'}</div></div>
      <div class="frp-sec"><div class="frp-sec-lbl"><span>Affiner</span>${changed ? btn('reset-filters', 'Réinitialiser', 'frp-link-btn') : ''}</div>
        <div class="frp-row" style="margin-bottom:0">
          <select data-field="status" style="flex:1">${opts([['all', 'Tous les statuts'], ['todo', 'À voir'], ['done', 'Visités']], filters.status)}</select>
          <select data-field="min-ele" style="flex:1">${opts(ELE_OPTIONS, String(filters.minEle))}</select>
        </div>
      </div>
      <div class="frp-sec" style="margin-bottom:0;border-top:1px solid #DECBB0;padding-top:10px">
        <div class="frp-sec-lbl"><span>Données</span></div>
        <div class="frp-row" style="margin-bottom:0">
          ${btn('reload', state.loading ? 'En cours…' : 'Charger Wikidata', 'frp-btn-accent')}
          ${btn('export-gpx', 'GPX')}
          ${btn('export-visited', 'Export')}
          ${btn('pick-import', 'Import')}
          ${hiddenStores.size ? btn('restore-stores', `Restaurer (${hiddenStores.size})`, '', 'Réafficher les magasins masqués') : ''}
          <input type="file" data-field="import" accept=".json,application/json" hidden>
        </div>
        <div class="frp-muted" style="margin-top:6px">Wikidata CC0 · OSM ODbL (JSON paresseux) · geoBoundaries${updated}</div>
      </div>`;
  }
  
  function renderPanel(facets = cachedFacets || computeFacets()) {
    const el = nodes.panel;
    if (!el) return;
    el.hidden = !panelOpen;
    if (!panelOpen) return;
  
    const active = el.contains(document.activeElement) ? document.activeElement : null;
    const sel = active?.dataset.field === 'search' ? [active.selectionStart, active.selectionEnd] : null;
    const panelScroll = el.scrollTop;
    const listScroll = el.querySelector('.frp-list')?.scrollTop || 0;
    const changed = countActiveFilters();
    const body = view.tab === 'list' ? renderListTab(facets, changed) : renderFiltersTab(facets, changed);
  
    el.innerHTML = `<div class="frp-head" data-drag><strong>${facets.retained.length} retenu${facets.retained.length > 1 ? 's' : ''} <span class="frp-muted" style="font-weight:400">/ ${SCENIC_TOTAL}</span></strong>${btn('toggle-panel', '✕')}</div>
      ${state.loading || state.cemLoading || state.storeLoading ? `<div class="frp-row"><span class="frp-muted">${esc(state.loadStatus || 'Chargement…')}</span>${state.loading ? btn('cancel-load', 'Arrêter') : ''}</div>` : ''}
      <div class="frp-tabs">
        <button type="button" class="frp-tab ${view.tab === 'list' ? 'is-active' : ''}" data-action="tab" data-id="list">Liste</button>
        <button type="button" class="frp-tab ${view.tab === 'filters' ? 'is-active' : ''}" data-action="tab" data-id="filters">Filtres${changed ? ` (${changed})` : ''}</button>
      </div>${body}`;
  
    el.scrollTop = panelScroll;
    const listEl = el.querySelector('.frp-list');
    if (listEl) listEl.scrollTop = listScroll;
    if (sel) {
      const input = el.querySelector('[data-field="search"]');
      if (input) { input.focus(); input.setSelectionRange(sel[0], sel[1]); }
    }
  }
  
  function renderCard() {
    const el = nodes.card;
    if (!el) return;
    if (selectedCem) {
      const [lng, lat] = selectedCem;
      el.hidden = false;
      el.style.pointerEvents = 'auto';
      el.innerHTML = `<div class="frp-head" data-drag><span class="frp-badge" style="background:#64748B">Cimetière (eau)</span>${btn('unselect', '✕')}</div>
        <div style="font-size:16px;font-weight:800;margin-bottom:4px">Cimetière</div>
        <div class="frp-muted" style="margin-bottom:8px">${lat.toFixed(5)}, ${lng.toFixed(5)}</div>
        <a href="https://www.openstreetmap.org/#map=17/${lat.toFixed(5)}/${lng.toFixed(5)}" target="_blank" rel="noopener">Voir sur OSM ↗</a>`;
      return;
    }
  
    const p = getItemById(selectedId ?? hoveredId);
    el.hidden = !p;
    if (!p) return;
  
    const pinned = p.id === selectedId;
    const store = isPureStore(p);
    const badges = p.tags.slice(0, 3).map((t) => `<span class="frp-badge${store ? ' frp-badge-sq' : ''}" style="background:${CATEGORIES[t].color}">${esc(CATEGORIES[t].label)}</span>`).join('');
    const [, tierLbl, tierStars] = TIER_BY_ID[p.tier];
    const meta = [p.subzone, p.region, p.ele ? `${p.ele} m` : '', !store ? (tierStars ? `${tierStars} ${tierLbl}` : tierLbl) : ''].filter(Boolean).join(' · ');
    const osmUrl = store ? safeUrl(storeOsmUrl(p.id)) : '';
    const topRight = pinned
      ? (store ? btn('hide-store', 'Masquer', '', 'Masquer ce magasin fermé') : btn('done', visited.has(p.id) ? '✓ Visité' : '+ Visité', visited.has(p.id) ? 'frp-btn-accent' : '')) + btn('unselect', '✕')
      : '<span class="frp-muted">P pour fixer</span>';
    const links = [
      p.wiki ? `<a href="${esc(p.wiki)}" target="_blank" rel="noopener">Wikipédia ↗</a>` : '',
      osmUrl ? `<a href="${esc(osmUrl)}" target="_blank" rel="noopener">Voir / corriger sur OSM ↗</a>` : ''
    ].filter(Boolean).join(' · ');
  
    el.style.pointerEvents = pinned ? 'auto' : 'none';
    el.innerHTML = `<div class="frp-head" data-drag><div>${badges}</div><span style="white-space:nowrap">${topRight}</span></div>
      ${p.image ? `<img class="frp-img" src="${esc(p.image)}" alt="" loading="lazy">` : ''}
      <div style="font-size:16px;font-weight:800;margin-bottom:2px">${esc(p.name)}</div>
      ${meta ? `<div class="frp-muted" style="margin-bottom:4px"><strong>${esc(meta)}</strong></div>` : ''}
      ${p.desc ? `<div class="frp-muted" style="margin-bottom:8px">${esc(p.desc)}</div>` : ''}
      ${links ? `<div style="margin-top:6px">${links}</div>` : ''}`;
    el.querySelectorAll('[data-action]').forEach((b) => { b.dataset.id = p.id; });
  }
  
  function exportGpx(facets) {
    const list = [...facets.mapRetained, ...facets.storePts];
    const cemSkipped = facets.cemPts.length > 2000;
    const cem = cemSkipped ? [] : facets.cemPts;
    if (!list.length && !cem.length) return toast('Aucun point à exporter');
    const body = list.map((p) => `<wpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">${p.ele ? `<ele>${p.ele}</ele>` : ''}<name>${esc(p.name)}</name><desc>${esc([p.subzone || p.region, p.tags.map((t) => CATEGORIES[t].label).join(', '), p.desc].filter(Boolean).join(' — '))}</desc></wpt>`).join('')
      + cem.map(([lng, lat]) => `<wpt lat="${lat.toFixed(5)}" lon="${lng.toFixed(5)}"><name>Cimetière</name><desc>Point d'eau</desc></wpt>`).join('');
    download(`bikepoints-${slugify(activeZoneLabel())}.gpx`, `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Bikepoints" xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`, 'application/gpx+xml');
    if (cemSkipped) toast('GPX exporté (cimetières > 2 000 omis — filtrez par zone)');
  }
  
  function importVisited(text) {
    if (!BY_ID.size) return toast("Chargez d'abord Wikidata avant d'importer");
    let list; try { list = JSON.parse(text); } catch (e) { list = null; }
    if (!Array.isArray(list)) return toast('Fichier non reconnu');
    const before = visited.size;
    list.map(String).filter((id) => BY_ID.has(id)).forEach((id) => visited.add(id));
    saveVisited(visited);
    refresh();
    toast(`${visited.size - before} visités ajoutés`);
  }
  
  function afterZoneChange() {
    cemCacheKey = null;
    storeCacheKey = null;
    saveUi();
    view.shown = PAGE_SIZE;
    refresh();
  }
  
  const ACTIONS = {
    'toggle-panel': () => { view.shown = PAGE_SIZE; setOverlays(!panelOpen, false); },
    'toggle-zone-menu': () => setOverlays(false, !zoneMenuOpen),
    'close-zone-menu': () => setOverlays(panelOpen, false),
    'zone-all': () => { zoneMode = 'all'; beSelected = false; selectedRegions.clear(); selectedSubzones.clear(); afterZoneChange(); },
    'zone-fr': () => { zoneMode = 'custom'; beSelected = false; selectedSubzones.clear(); selectedRegions.clear(); REGIONS.forEach((r) => selectedRegions.add(r.name)); afterZoneChange(); zoomToActiveZone(); },
    'zone-be': () => { zoneMode = 'custom'; beSelected = true; selectedRegions.clear(); selectedSubzones.clear(); afterZoneChange(); zoomToActiveZone(); },
    'reg-all': () => { zoneMode = 'custom'; REGIONS.forEach((r) => selectedRegions.add(r.name)); afterZoneChange(); },
    'reg-none': () => {
      zoneMode = 'custom';
      selectedRegions.clear();
      for (const k of [...selectedSubzones]) if (!k.startsWith('Belgique|')) selectedSubzones.delete(k);
      afterZoneChange();
    },
    'sub-all': (r) => {
      zoneMode = 'custom';
      if (r === 'Belgique') beSelected = true;
      else selectedRegions.add(r);
      subzonesForRegion(r).forEach((sz) => selectedSubzones.add(`${r}|${sz.name}`));
      afterZoneChange();
    },
    'sub-none': (r) => {
      for (const k of [...selectedSubzones]) if (k.startsWith(`${r}|`)) selectedSubzones.delete(k);
      afterZoneChange();
    },
    'toggle-region': (r) => {
      zoneMode = 'custom';
      if (selectedRegions.has(r)) {
        selectedRegions.delete(r);
        for (const k of [...selectedSubzones]) if (k.startsWith(`${r}|`)) selectedSubzones.delete(k);
      } else selectedRegions.add(r);
      afterZoneChange();
    },
    'toggle-subzone': (key) => {
      zoneMode = 'custom';
      const r = key.slice(0, key.indexOf('|'));
      if (selectedSubzones.has(key)) selectedSubzones.delete(key);
      else { if (r === 'Belgique') beSelected = true; else selectedRegions.add(r); selectedSubzones.add(key); }
      afterZoneChange();
    },
    'toggle-cem': () => { showCemeteries = !showCemeteries; toggleLazyLayer(showCemeteries, CEM_PTS, loadCemeteriesLazy, 8, 'les cimetières'); },
    'toggle-stores': () => {
      showStores = !showStores;
      if (!showStores && selectedId && STORES_BY_ID.has(selectedId)) selectedId = null;
      storeCacheKey = null;
      toggleLazyLayer(showStores, STORES, loadStoresLazy, 7, 'Lidl / E.Leclerc');
    },
    'hide-store': (id) => { hiddenStores.add(id); storeCacheKey = null; selectedId = null; hoveredId = null; saveUi(); refresh(); toast('Magasin masqué'); },
    'restore-stores': () => { hiddenStores.clear(); storeCacheKey = null; saveUi(); refresh(); toast('Magasins masqués restaurés'); },
    tab: (id) => { view.tab = id; renderPanel(); },
    'cycle-display': () => { display = { full: 'dots', dots: 'hidden', hidden: 'full' }[display]; drawMap(); renderToolbar(); },
    reload: loadFromWikidata,
    'cancel-load': () => { state.cancelled = true; },
    'toggle-tier': (id) => { const t = Number(id); selectedTiers.has(t) ? selectedTiers.delete(t) : selectedTiers.add(t); saveUi(); view.shown = PAGE_SIZE; refresh(); },
    'toggle-cat': (id) => { activeCats.has(id) ? activeCats.delete(id) : activeCats.add(id); saveUi(); view.shown = PAGE_SIZE; refresh(); },
    preset: (id) => {
      const pr = PRESETS[id];
      if (!pr) return;
      activeCats.clear(); pr[1].forEach((k) => activeCats.add(k));
      selectedTiers.clear(); pr[2].forEach((t) => selectedTiers.add(t));
      saveUi(); view.shown = PAGE_SIZE; refresh();
    },
    'reset-filters': () => {
      Object.assign(filters, { status: 'all', minEle: 0, search: '', inViewOnly: false });
      if (selectedId && STORES_BY_ID.has(selectedId)) selectedId = null;
      zoneMode = 'all'; beSelected = false;
      selectedRegions.clear(); selectedSubzones.clear();
      cemCacheKey = null; storeCacheKey = null;
      showCemeteries = false; showStores = false; selectedCem = null;
      view.shown = PAGE_SIZE;
      activeCats.clear(); SCENIC_CAT_KEYS.forEach((k) => activeCats.add(k));
      selectedTiers.clear(); ALL_TIERS.forEach((t) => selectedTiers.add(t));
      saveUi(); refresh(); toast('Filtres réinitialisés');
    },
    zoom: (id) => { const p = getItemById(id); if (p) zoomTo(p); },
    done: (id) => { if (!BY_ID.has(id)) return; visited.has(id) ? visited.delete(id) : visited.add(id); saveVisited(visited); refresh(); },
    unselect: () => { hoveredId = null; selectedCem = null; select(null); },
    more: () => { view.shown += PAGE_SIZE; renderPanel(); },
    reverse: () => { view.dir *= -1; renderPanel(); },
    'export-gpx': () => exportGpx(cachedFacets || computeFacets()),
    'export-visited': () => download('bikepoints-visites.json', JSON.stringify(saveVisited(visited)), 'application/json'),
    'pick-import': () => nodes.panel.querySelector('[data-field="import"]').click()
  };
  
  function onInput(e) {
    if (e.target.dataset.field !== 'search') return;
    filters.search = e.target.value;
    view.shown = PAGE_SIZE;
    refresh();
  }
  
  function onChange(e) {
    const { field } = e.target.dataset;
    const { value } = e.target;
    if (field === 'status') { filters.status = value; saveUi(); view.shown = PAGE_SIZE; refresh(); }
    else if (field === 'min-ele') { filters.minEle = Number(value) || 0; saveUi(); view.shown = PAGE_SIZE; refresh(); }
    else if (field === 'in-view') { filters.inViewOnly = e.target.checked; view.shown = PAGE_SIZE; cachedFacets = computeFacets(); renderToolbar(cachedFacets); renderPanel(cachedFacets); }
    else if (field === 'sort') { view.sort = value; view.dir = SORTS[value][1]; view.shown = PAGE_SIZE; renderPanel(); }
    else if (field === 'import') { const f = e.target.files[0]; e.target.value = ''; if (f) f.text().then(importVisited); }
  }
  
  function mount() {
    if (typeof GM_addStyle === 'function') GM_addStyle(CSS);
    else document.head.appendChild(Object.assign(document.createElement('style'), { textContent: CSS }));
    ['toolbar', 'zoneMenu', 'panel', 'card', 'toast'].forEach((n) => {
      const el = createNode(n);
      if (n !== 'toast') {
        if (n !== 'zoneMenu') makeDraggable(n);
        el.addEventListener('click', (e) => { const t = e.target.closest('[data-action]'); if (t) ACTIONS[t.dataset.action]?.(t.dataset.id); });
        el.addEventListener('change', onChange);
      }
    });
    nodes.panel.addEventListener('input', onInput);
  
    document.addEventListener('click', (e) => {
      if (zoneMenuOpen && e.target.isConnected && !nodes.zoneMenu.contains(e.target) && !e.target.closest('[data-action="toggle-zone-menu"]')) {
        setOverlays(panelOpen, false);
      }
    });
  
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (zoneMenuOpen) setOverlays(panelOpen, false);
        else if (selectedId || selectedCem) { hoveredId = null; selectedCem = null; select(null); }
        else if (panelOpen) setOverlays(false, false);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'p' || e.target.closest?.('input,textarea,select,[contenteditable="true"]')) return;
      pKeyDown = true;
      const id = hoveredId ?? (mousePoint && currentMap ? pointAt(mousePoint, 12) : null);
      if (id && id !== selectedId) select(id);
    }, true);
    window.addEventListener('keyup', (e) => { if (e.key.toLowerCase() === 'p') pKeyDown = false; }, true);
    window.addEventListener('blur', () => { pKeyDown = false; });
    ['click', 'pointerup'].forEach((t) => window.addEventListener(t, (e) => { if (Date.now() < blockClickUntil && e.button === 0) e.stopImmediatePropagation(); }, true));
  }
  
  // --- Démarrage ---
  let attempts = 0;
  let lastUrl = '';
  function watchMap() {
    if (!dataReady) return;
    if (window.location.href !== lastUrl) { lastUrl = window.location.href; attempts = 0; }
    if (isAlive(currentMap)) { if (!hasAllLayers(currentMap)) drawMap(); return; }
    if (attempts++ >= 30) return;
    const map = locateMap();
    if (!map) return;
    currentMap = map;
    if (!nodes.toolbar) mount();
    bindMap(map);
    refresh();
    if (!POINTS.length) loadFromWikidata();
    if (showCemeteries && !CEM_PTS) loadCemeteriesLazy(false);
    if (showStores && !STORES) loadStoresLazy(false);
  }
  
  loadSavedPoints().then(() => { watchMap(); setInterval(watchMap, 1000); });
})();
