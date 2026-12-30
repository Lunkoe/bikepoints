// ==UserScript==
// @name         Bikepoints
// @namespace    https://github.com/Lunkoe/bikepoints
// @version      0.1.1
// @description  Visualiseur automnal des points remarquables, lieux inédits, cimetières (Wikidata) et magasins Lidl / E.Leclerc sur Komoot.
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
// @connect      overpass.private.coffee
// @connect      maps.mail.ru
// @connect      overpass-api.de
// @connect      raw.githubusercontent.com
// @connect      github.com
// @connect      media.githubusercontent.com
// @connect      www.geoboundaries.org
// @connect      www.odwb.be
// @require      https://raw.githubusercontent.com/Lunkoe/bikepoints/main/stores-data.js
// @updateURL    https://raw.githubusercontent.com/Lunkoe/bikepoints/main/bikepoints.user.js
// @downloadURL  https://raw.githubusercontent.com/Lunkoe/bikepoints/main/bikepoints.user.js
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  // ==========================================================================
  // 1. CONSTANTES & CATÉGORIES
  // ==========================================================================
  const KEYS = { data: 'france1000_data_v1', done: 'france1000_visited_v1', ui: 'frbe_poi_ui_v6', legacyUi: 'frbe_poi_ui_v5' };
  const IDB_NAME = 'france_poi_db_v1';
  const IDB_STORE = 'cache';
  const PAGE_SIZE = 100;
  const WIKIDATA_CONCURRENCY = 3;
  const SPARQL_URL = 'https://query.wikidata.org/sparql';
  const OVERPASS_MIRRORS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
  ];
  const REGIONS_URL = 'https://raw.githubusercontent.com/gregoiredavid/france-geojson/master/regions-version-simplifiee.geojson';
  const DEPS_URL = 'https://raw.githubusercontent.com/gregoiredavid/france-geojson/master/departements-version-simplifiee.geojson';
  const BE_META_URL = 'https://www.geoboundaries.org/api/current/gbOpen/BEL/ADM0/';
  const BE_PROVS_URL = 'https://www.odwb.be/api/explore/v2.1/catalog/datasets/provincesprovincies-belgium/exports/geojson?lang=fr';
  const AREA_BOX = { minLat: 41.2, maxLat: 51.55, minLng: -5.3, maxLng: 9.7 };
  const MASK_RING = [[-30, 25], [35, 25], [35, 70], [-30, 70], [-30, 25]];

  const FR_BE = 'VALUES ?country { wd:Q142 wd:Q31 }';
  const buildQuery = (where, hasEle = false, tail = '') => `
    SELECT DISTINCT ?item ?itemLabel ?itemDescription ?coord ?sitelinks${hasEle ? ' ?ele' : ''} ?image ?frwiki ?country WHERE {
      ${where}
      ${hasEle ? 'OPTIONAL { ?item wdt:P2044 ?ele . }' : ''}
      OPTIONAL { ?item wdt:P18 ?image . }
      OPTIONAL { ?frwiki schema:about ?item ; schema:isPartOf <https://fr.wikipedia.org/> . }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "fr,en". }
    } ${tail}`;

  const MONUMENT_QUERY = `
    SELECT DISTINCT ?item ?itemLabel ?itemDescription ?coord ?sitelinks ?image ?frwiki ?country WHERE {
      { ?item wdt:P1435 wd:Q10387684 ; wdt:P17 wd:Q142 ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks . BIND(wd:Q142 AS ?country) FILTER(?sitelinks >= 10) }
      UNION
      { ?item wdt:P1435 wd:Q2218240 ; wdt:P17 wd:Q31 ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks . BIND(wd:Q31 AS ?country) FILTER(?sitelinks >= 3) }
      OPTIONAL { ?item wdt:P18 ?image . }
      OPTIONAL { ?frwiki schema:about ?item ; schema:isPartOf <https://fr.wikipedia.org/> . }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "fr,en". }
    } ORDER BY DESC(?sitelinks) LIMIT 1250`;

  function buildCemeteryQuery(box) {
    const [w, s, e, n] = box;
    return `
      SELECT DISTINCT ?item ?itemLabel ?itemDescription ?coord ?sitelinks ?image ?frwiki ?country WHERE {
        SERVICE wikibase:box {
          ?item wdt:P625 ?coord .
          bd:serviceParam wikibase:cornerWest "Point(${w.toFixed(4)} ${s.toFixed(4)})"^^geo:wktLiteral .
          bd:serviceParam wikibase:cornerEast "Point(${e.toFixed(4)} ${n.toFixed(4)})"^^geo:wktLiteral .
        }
        ?item wdt:P31 wd:Q39614 .
        OPTIONAL { ?item wdt:P17 ?country . }
        OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }
        OPTIONAL { ?item wdt:P18 ?image . }
        OPTIONAL { ?frwiki schema:about ?item ; schema:isPartOf <https://fr.wikipedia.org/> . }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "fr,en". }
      } LIMIT 1800`;
  }

  const CAT_DEFS = {
    unesco:     ['UNESCO', '#7E22CE', 10, `${FR_BE} ?item wdt:P757 ?whc ; wdt:P17 ?country ; wdt:P625 ?coord . OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }`],
    village:    ['Plus Beau Village', '#15803D', 9, 'VALUES ?assoc { wd:Q1010307 wd:Q2670215 } ?item wdt:P463 ?assoc ; wdt:P625 ?coord . BIND(IF(?assoc = wd:Q2670215, wd:Q31, wd:Q142) AS ?country) OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }'],
    viewpoint:  ['Panoramas', '#0E7490', 8, `${FR_BE} VALUES ?t { wd:Q6017969 wd:Q1440300 wd:Q1245089 } ?item wdt:P31 ?t ; wdt:P17 ?country ; wdt:P625 ?coord . OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }`, true],
    col:        ['Cols routiers', '#B91C1C', 8, `${FR_BE} ?item wdt:P31 wd:Q133056 ; wdt:P17 ?country ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks . FILTER(?sitelinks >= 1)`, true, 'ORDER BY DESC(?sitelinks) LIMIT 1300'],
    gorge:      ['Gorges & Form.', '#C2410C', 8, `${FR_BE} ?item wdt:P31 wd:Q150784 ; wdt:P17 ?country ; wdt:P625 ?coord . OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }`],
    detour:     ['Plus Beau Détour', '#0369A1', 7, '?item wdt:P463 wd:Q3234783 ; wdt:P625 ?coord . BIND(wd:Q142 AS ?country) OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }'],
    waterfall:  ['Cascades', '#1D4ED8', 7, `${FR_BE} ?item wdt:P31 wd:Q34038 ; wdt:P17 ?country ; wdt:P625 ?coord . OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }`],
    coast:      ['Caps & Falaises', '#0F766E', 7, `${FR_BE} VALUES ?t { wd:Q185113 wd:Q107679 } ?item wdt:P31 ?t ; wdt:P17 ?country ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks . FILTER(?sitelinks >= 1)`, false, 'ORDER BY DESC(?sitelinks) LIMIT 650'],
    lighthouse: ['Phares', '#CA8A04', 7, `${FR_BE} ?item wdt:P31 wd:Q39715 ; wdt:P17 ?country ; wdt:P625 ?coord . OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }`],
    cave:       ['Grottes', '#6D28D9', 7, `${FR_BE} ?item wdt:P31 wd:Q35509 ; wdt:P17 ?country ; wdt:P625 ?coord . OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }`],
    spring:     ['Sources', '#0284C7', 6, `${FR_BE} ?item wdt:P31 wd:Q124714 ; wdt:P17 ?country ; wdt:P625 ?coord . OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }`, true, 'ORDER BY DESC(?sitelinks) LIMIT 700'],
    tree:       ['Arbres rem.', '#3F6212', 6, `${FR_BE} ?item wdt:P31 wd:Q811534 ; wdt:P17 ?country ; wdt:P625 ?coord . OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }`],
    megalith:   ['Mégalithes', '#57534E', 6, `${FR_BE} VALUES ?t { wd:Q101659 wd:Q193475 } ?item wdt:P31 ?t ; wdt:P17 ?country ; wdt:P625 ?coord . OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }`, false, 'ORDER BY DESC(?sitelinks) LIMIT 900'],
    ruin:       ['Ruines & Oubliés', '#7C2D12', 6, `${FR_BE} VALUES ?t { wd:Q109607 wd:Q350895 } ?item wdt:P31 ?t ; wdt:P17 ?country ; wdt:P625 ?coord . OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }`, false, 'ORDER BY DESC(?sitelinks) LIMIT 700'],
    cathedral:  ['Cathédrales', '#92400E', 6, `${FR_BE} ?item wdt:P31 wd:Q2977 ; wdt:P17 ?country ; wdt:P625 ?coord . OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }`],
    castle:     ['Châteaux', '#991B1B', 6, `${FR_BE} VALUES ?t { wd:Q23413 wd:Q751876 } ?item wdt:P31 ?t ; wdt:P17 ?country ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks . FILTER(?sitelinks >= 4)`, false, 'ORDER BY DESC(?sitelinks) LIMIT 1400'],
    abbey:      ['Abbayes', '#78350F', 6, `${FR_BE} VALUES ?t { wd:Q160742 wd:Q44613 } ?item wdt:P31 ?t ; wdt:P17 ?country ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks . FILTER(?sitelinks >= 2)`, false, 'ORDER BY DESC(?sitelinks) LIMIT 750'],
    mill:       ['Moulins', '#A16207', 5, `${FR_BE} VALUES ?t { wd:Q38720 wd:Q185187 } ?item wdt:P31 ?t ; wdt:P17 ?country ; wdt:P625 ?coord . OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }`, false, 'ORDER BY DESC(?sitelinks) LIMIT 900'],
    lavoir:     ['Lavoirs', '#0D9488', 5, `${FR_BE} ?item wdt:P31 wd:Q1690211 ; wdt:P17 ?country ; wdt:P625 ?coord . OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }`, false, 'ORDER BY DESC(?sitelinks) LIMIT 700'],
    bridge:     ['Ponts & Viaducs', '#52525B', 5, `${FR_BE} VALUES ?t { wd:Q181348 wd:Q12570 wd:Q12280 } ?item wdt:P31 ?t ; wdt:P17 ?country ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks . FILTER(?sitelinks >= 4)`, false, 'ORDER BY DESC(?sitelinks) LIMIT 550'],
    lake:       ['Lacs & Étangs', '#0369A1', 5, `${FR_BE} ?item wdt:P31 wd:Q23397 ; wdt:P17 ?country ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks . FILTER(?sitelinks >= 1)`, true, 'ORDER BY DESC(?sitelinks) LIMIT 1100'],
    dam:        ['Barrages', '#44403C', 5, `${FR_BE} ?item wdt:P31 wd:Q12323 ; wdt:P17 ?country ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks . FILTER(?sitelinks >= 1)`, false, 'ORDER BY DESC(?sitelinks) LIMIT 450'],
    arch:       ['Archéologie', '#854D0E', 5, `${FR_BE} ?item wdt:P31 wd:Q839954 ; wdt:P17 ?country ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks . FILTER(?sitelinks >= 3)`, false, 'ORDER BY DESC(?sitelinks) LIMIT 450'],
    garden:     ['Jardins', '#BE185D', 4, '?item wdt:P1435 wd:Q498842 ; wdt:P17 wd:Q142 ; wdt:P625 ?coord . BIND(wd:Q142 AS ?country) OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }'],
    nature:     ['Parcs & Réserves', '#4D7C0F', 4, `${FR_BE} VALUES ?t { wd:Q179049 wd:Q46169 } ?item wdt:P31 ?t ; wdt:P17 ?country ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks . FILTER(?sitelinks >= 1)`, false, 'ORDER BY DESC(?sitelinks) LIMIT 650'],
    beach:      ['Plages', '#D97706', 4, `${FR_BE} ?item wdt:P31 wd:Q40080 ; wdt:P17 ?country ; wdt:P625 ?coord ; wikibase:sitelinks ?sitelinks . FILTER(?sitelinks >= 1)`, false, 'ORDER BY DESC(?sitelinks) LIMIT 550'],
    monument:   ['Monuments', '#B45309', 3, 'MONUMENT'],
    cemetery:   ['Cimetières (eau)', '#64748B', 1, null],
    lidl:       ['Lidl', '#0050AA', 1, null],
    leclerc:    ['E.Leclerc', '#E65100', 1, null]
  };

  const CATEGORIES = Object.fromEntries(Object.entries(CAT_DEFS).map(([k, [label, color, priority, where, hasEle, tail]]) => [
    k, { label, color, priority, query: where === 'MONUMENT' ? MONUMENT_QUERY : where ? buildQuery(where, hasEle, tail) : null }
  ]));
  const UTILITY_CATS = new Set(['cemetery', 'lidl', 'leclerc']);
  const SCENIC_CAT_KEYS = Object.keys(CATEGORIES).filter((k) => !UTILITY_CATS.has(k));
  const WIKIDATA_KEYS = SCENIC_CAT_KEYS.filter((k) => CATEGORIES[k].query);

  const TIERS = [
    [4, 'Mythique', '★★★', '#B45309'],
    [3, 'Majeur', '★★', '#C2410C'],
    [2, 'Notable', '★', '#0E7490'],
    [1, 'Méconnu', '', '#78716C'],
    [0, 'Local', '', '#64748B']
  ];
  const TIER_BY_ID = Object.fromEntries(TIERS.map((t) => [t[0], t]));
  const ALL_TIERS = [0, 1, 2, 3, 4];

  const ELE_OPTIONS = [['0', 'Toutes altitudes'], ['500', '≥ 500 m'], ['1000', '≥ 1 000 m'], ['1500', '≥ 1 500 m'], ['2000', '≥ 2 000 m']];
  const GEM_CATS = ['viewpoint', 'waterfall', 'gorge', 'cave', 'spring', 'tree', 'megalith', 'lavoir', 'mill', 'ruin', 'coast', 'lake'];

  const PRESETS = {
    all: ['Tout', SCENIC_CAT_KEYS, ALL_TIERS],
    inedits: ['Inédits', GEM_CATS, [0, 1]],
    nature: ['Nature', ['viewpoint', 'col', 'gorge', 'waterfall', 'coast', 'cave', 'spring', 'tree', 'lake', 'nature', 'beach', 'dam'], ALL_TIERS],
    heritage: ['Patrimoine', ['unesco', 'village', 'detour', 'castle', 'abbey', 'cathedral', 'bridge', 'arch', 'megalith', 'ruin', 'mill', 'lavoir', 'garden', 'monument'], ALL_TIERS],
    none: ['Aucun', [], ALL_TIERS]
  };
  const QUICK_PRESETS = ['all', 'inedits', 'nature', 'heritage'];

  const SORTS = {
    score: ['Importance', -1, (a, b) => a.tier - b.tier || a.score - b.score],
    ele:   ['Altitude',   -1, (a, b) => (a.ele ?? -1) - (b.ele ?? -1)],
    name:  ['Nom',         1, (a, b) => a.name.localeCompare(b.name, 'fr')],
    near:  ['Proximité',   1, (a, b) => a.distanceKm - b.distanceKm]
  };

  // ==========================================================================
  // 2. UTILITAIRES & GÉOMÉTRIE
  // ==========================================================================
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
  const safeUrl = (u) => (/^https:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '');
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const readJson = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch (e) { return fb; } };
  const writeJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const pickStr = (v) => String(Array.isArray(v) ? v[0] : v || '').trim();
  const isPureCem = (p) => p.tags.length === 1 && p.tags[0] === 'cemetery';
  const isPureStore = (p) => p.tags.length === 1 && (p.tags[0] === 'lidl' || p.tags[0] === 'leclerc');
  const isNonFoodBranch = (s) => /\b(drive|brico|jardi|auto|voyages?|culturel|optique|parapharmacie|location|station|man[eè]ge|sport|maison)\b/i.test(s);

  // Accent obligatoire sur « fermé » pour ne jamais exclure « Ferme » (ex. Rue de la Ferme)
  const CLOSED_TEXT = /(\bfermé(e|s|es)?\s+définitivement\b|\bdéfinitivement\s+fermé(e|s|es)?\b|\(\s*fermé(e)?\s*\)|\bpermanently\s+closed\b|\bclosed\s+permanently\b|\bancien\s+(lidl|e\.?\s*leclerc)\b|\bdéménagé\b)/i;

  function isClosedStore(tags = {}) {
    const yes = (v) => /^(yes|true|1)$/i.test(String(v || ''));
    if (yes(tags.disused) || yes(tags.abandoned) || yes(tags.demolished) || yes(tags.razed) || yes(tags.ruins)) return true;
    if (tags.end_date) return true;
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

  function thumbUrl(raw) {
    const url = String(raw || '').replace(/^http:/i, 'https:');
    return url.includes('Special:FilePath/') && !url.includes('?') ? `${url}?width=420` : url;
  }

  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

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

  // ==========================================================================
  // 3. STOCKAGE (IndexedDB + localStorage/GM)
  // ==========================================================================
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

  // ==========================================================================
  // 4. RÉSEAU (Wikidata + stores-data.js GitHub ou repli Overpass)
  // ==========================================================================
  function httpRequest({ method = 'GET', url, data = null, headers = {}, timeout = 25000 }) {
    return new Promise((resolve, reject) => {
      if (typeof GM_xmlhttpRequest === 'function') {
        GM_xmlhttpRequest({
          method, url, data, headers, timeout,
          onload: (r) => r.status >= 200 && r.status < 300
            ? resolve(r.responseText)
            : reject(Object.assign(new Error(`HTTP ${r.status}`), { status: r.status })),
          onerror: () => reject(new Error('réseau')),
          ontimeout: () => reject(new Error('timeout'))
        });
        return;
      }
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeout);
      fetch(url, { method, body: data, headers, signal: ctrl.signal })
        .then((r) => {
          clearTimeout(t);
          if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
          return r.text();
        })
        .then(resolve, (e) => { clearTimeout(t); reject(e.name === 'AbortError' ? new Error('timeout') : e); });
    });
  }

  const httpGet = (url, headers = {}, timeout = 25000) => httpRequest({ method: 'GET', url, headers, timeout });

  async function fetchOverpass(ql) {
    let lastErr = null;
    const body = `data=${encodeURIComponent(ql)}`;
    const headers = { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', Accept: 'application/json' };
    for (const url of OVERPASS_MIRRORS) {
      try {
        const text = await httpRequest({ method: 'POST', url, data: body, headers, timeout: 22000 });
        const json = JSON.parse(text);
        if (!Array.isArray(json?.elements)) throw new Error(json?.remark || 'réponse invalide');
        return json;
      } catch (e) {
        lastErr = e;
        console.warn(`[Bikepoints] Overpass ${url.split('/')[2]}`, e);
      }
    }
    throw lastErr || new Error('Overpass indisponible');
  }

  async function fetchSparql(query, attempt = 0) {
    try {
      return JSON.parse(await httpGet(`${SPARQL_URL}?format=json&query=${encodeURIComponent(query)}`, { Accept: 'application/sparql-results+json' }, 25000));
    } catch (e) {
      if (attempt < 1 && (!e.status || e.status === 429 || e.status >= 500)) {
        await sleep(1500);
        return fetchSparql(query, attempt + 1);
      }
      throw e;
    }
  }

  function prepareZones(features, getName, isMetro = true) {
    return (features || [])
      .map((f) => {
        const name = getName(f?.properties || {});
        const geom = f?.geometry;
        if (!name || !geom) return null;
        const box = ringBox(ringsOf(geom));
        if (isMetro && (box[1] < 41 || box[3] > 51.6)) return null;
        return { name, geom, box, parent: f?.properties?.parent || '' };
      })
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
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
    const needBeAccurate = beBorderSource !== 'geoboundaries';
    if (REGIONS.length && DEPS.length && BE_PROVS.length && !needBeAccurate) return Promise.resolve();

    boundariesPromise = (async () => {
      let changed = false;
      const tasks = [];
      if (!REGIONS.length) tasks.push(httpGet(REGIONS_URL, {}, 12000).then((t) => { REGIONS = prepareZones(JSON.parse(t).features, (pr) => pickStr(pr.nom)); changed = true; }).catch(() => {}));
      if (!DEPS.length) tasks.push(httpGet(DEPS_URL, {}, 12000).then((t) => { DEPS = prepareZones(JSON.parse(t).features, (pr) => pr.nom && pr.code ? `${pr.nom} (${pr.code})` : pickStr(pr.nom)); changed = true; }).catch(() => {}));
      if (!BE_PROVS.length) tasks.push(httpGet(BE_PROVS_URL, {}, 12000).then((t) => { BE_PROVS = prepareZones(JSON.parse(t).features, cleanBeName, false); changed = true; }).catch(() => {}));
      if (needBeAccurate) {
        tasks.push((async () => {
          const meta = JSON.parse(await httpGet(BE_META_URL, {}, 12000));
          const url = meta?.simplifiedGeometryGeoJSON || meta?.gjDownloadURL;
          if (!url) return;
          const geo = JSON.parse(await httpGet(url, {}, 15000));
          const geom = geo?.features?.[0]?.geometry || geo?.geometry;
          if (geom) { BE_BORDER = { name: 'Belgique', geom, box: ringBox(ringsOf(geom)) }; beBorderSource = 'geoboundaries'; changed = true; }
        })().catch(() => {}));
      }
      await Promise.all(tasks);
      assignDepParents();
      buildBeFallbackBorder();
      if (changed) {
        await idbSet('boundaries', {
          regions: packZones(REGIONS), deps: packZones(DEPS), beProvs: packZones(BE_PROVS),
          beBorder: BE_BORDER ? { type: 'Feature', properties: {}, geometry: BE_BORDER.geom } : null,
          beBorderSource
        });
        if (POINTS.length) { setPoints(POINTS, true); await saveDataset(); }
        if (currentMap) refresh();
      }
    })().finally(() => { boundariesPromise = null; });
    return boundariesPromise;
  }

  function computeTier(tags, sitelinks, ele) {
    if (tags.includes('unesco') || sitelinks >= 50 || (tags.includes('col') && ele >= 2000)) return 4;
    if (sitelinks >= 22 || (tags.includes('col') && ele >= 1500)) return 3;
    if (tags.includes('village') || tags.includes('detour') || sitelinks >= 7 || (tags.includes('col') && ele >= 1000)) return 2;
    return sitelinks >= 1 ? 1 : 0;
  }

  function normalizePoint(p, forceLocate = false) {
    const tags = [...new Set((Array.isArray(p.tags) ? p.tags : [p.cat]).filter((t) => CATEGORIES[t]))];
    if (!tags.length) return null;
    const cat = tags.slice().sort((a, b) => CATEGORIES[b].priority - CATEGORIES[a].priority)[0];
    const sitelinks = Number(p.sitelinks) || 0;
    const ele = Number(p.ele) > 0 ? Math.round(Number(p.ele)) : null;
    const lng = Number(p.lng);
    const lat = Number(p.lat);
    const rawCountry = p.country === 'BE' || p.country === 'FR' ? p.country : '';

    let country = rawCountry;
    let region = p.region;
    let subzone = p.subzone;
    if (forceLocate || region === undefined || subzone === undefined) {
      const loc = locateZone(lng, lat, rawCountry);
      country = loc.country || rawCountry;
      region = loc.region;
      subzone = loc.subzone;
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

  const strip = (p) => ({
    id: p.id, name: p.name, desc: p.desc, cat: p.cat, tags: p.tags,
    country: p.country, region: p.region, subzone: p.subzone,
    lng: p.lng, lat: p.lat, ele: p.ele, sitelinks: p.sitelinks, image: p.image, wiki: p.wiki
  });

  function parseBindings(bindings, cat, defaultDesc = '') {
    const out = [];
    const seen = new Set();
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
        id, name, desc: b.itemDescription?.value || defaultDesc,
        cat, tags: [cat],
        country: cUri.endsWith('/Q31') ? 'BE' : cUri.endsWith('/Q142') ? 'FR' : '',
        lng: pt[0], lat: pt[1],
        ele: b.ele?.value ? Math.round(Number(b.ele.value)) : null,
        sitelinks: Number(b.sitelinks?.value) || 0,
        image: thumbUrl(b.image?.value),
        wiki: b.frwiki?.value ? String(b.frwiki.value).replace(/^http:/i, 'https:') : ''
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
      byId.set(row.id, {
        ...prev, cat, tags,
        country: prev.country || row.country,
        sitelinks: Math.max(prev.sitelinks || 0, row.sitelinks || 0),
        desc: prev.desc || row.desc, ele: prev.ele || row.ele,
        image: prev.image || row.image, wiki: prev.wiki || row.wiki
      });
    }
  }

  function readBundledStores() {
    const raw = win.FRBE_STORES_DATA || window.FRBE_STORES_DATA;
    if (!Array.isArray(raw) || !raw.length) return [];
    return raw.map(([id, code, name, city, hours, lng, lat]) => {
      const cat = code === 'l' ? 'lidl' : 'leclerc';
      return {
        id: `repo_${id}`,
        name: name || CATEGORIES[cat].label,
        desc: [CATEGORIES[cat].label + (city ? ` · ${city}` : ''), hours ? `Horaires : ${hours}` : ''].filter(Boolean).join(' — '),
        cat, tags: [cat], country: '', lng: Number(lng), lat: Number(lat),
        ele: null, sitelinks: 0, image: '', wiki: ''
      };
    });
  }

  const HAS_BUNDLED_STORES = Boolean((win.FRBE_STORES_DATA || window.FRBE_STORES_DATA)?.length);

  async function saveDataset() {
    savedUpdatedAt = Date.now();
    await idbSet('dataset', { updatedAt: savedUpdatedAt, items: POINTS.map(strip), extraZones: [...extraZones], storeZones: [...storeZones] });
  }

  async function loadFromWikidata() {
    if (state.loading) return;
    state.loading = true;
    state.cancelled = false;
    state.loadStatus = `Wikidata (0/${WIKIDATA_KEYS.length})…`;
    renderPanel();
    ensureBoundariesInBackground();

    const byId = new Map(POINTS.map((p) => [p.id, strip(p)]));
    let cursor = 0;
    let done = 0;
    let ok = 0;
    let fail = 0;

    const worker = async () => {
      while (cursor < WIKIDATA_KEYS.length && !state.cancelled) {
        const key = WIKIDATA_KEYS[cursor++];
        try {
          const json = await fetchSparql(CATEGORIES[key].query);
          mergeInto(byId, parseBindings(json?.results?.bindings || [], key));
          ok++;
        } catch (e) {
          fail++;
          console.warn(`[Bikepoints] ${key}`, e);
        } finally {
          done++;
          state.loadStatus = `Wikidata (${done}/${WIKIDATA_KEYS.length}) · ${CATEGORIES[key].label}`;
          if (done % 4 === 0 || done === WIKIDATA_KEYS.length) { setPoints([...byId.values()]); drawMap(); }
          renderPanel();
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: WIKIDATA_CONCURRENCY }, worker));
      if (ok) {
        setPoints([...byId.values()]);
        await saveDataset();
        toast(`${POINTS.length} points prêts${fail ? ` (${fail} cat. en erreur)` : ''}`);
      } else if (!state.cancelled) {
        toast('Wikidata injoignable');
      }
    } finally {
      state.loading = false;
      state.cancelled = false;
      state.loadStatus = '';
      refresh();
    }
  }

  const focusZoneKey = (z) => (z.parent ? `s:${z.parent}|${z.name}` : z.name === 'Belgique' ? 'BE' : (BE_PROVS.includes(z) ? `s:Belgique|${z.name}` : `r:${z.name}`));

  async function loadZonesCemeteries() {
    if (!showCemeteries || state.cemLoading) return;
    const targets = activeFocusZones().filter((z) => !extraZones.has(focusZoneKey(z)));
    if (!targets.length) return;

    state.cemLoading = true;
    const byId = new Map(POINTS.map((p) => [p.id, strip(p)]));
    const before = byId.size;
    let loaded = 0;
    try {
      for (const zone of targets) {
        state.loadStatus = `Cimetières (${zone.name})…`;
        renderToolbar();
        try {
          const res = await fetchSparql(buildCemeteryQuery(zone.box));
          mergeInto(byId, parseBindings(res?.results?.bindings || [], 'cemetery', "Cimetière (point d'eau)"));
          extraZones.add(focusZoneKey(zone));
          loaded++;
        } catch (e) { console.warn('[Bikepoints] Cimetières', zone.name, e); }
      }
      if (loaded) {
        setPoints([...byId.values()]);
        await saveDataset();
        toast(`+${byId.size - before} cimetières (${loaded} zone${loaded > 1 ? 's' : ''})`);
      }
    } finally {
      state.cemLoading = false;
      if (!state.loading && !state.storeLoading) state.loadStatus = '';
      refresh();
    }
  }

  async function loadStores() {
    if (!showStores || HAS_BUNDLED_STORES || state.storeLoading) return;
    const targets = activeFocusZones()
      .filter((z) => !storeZones.has(focusZoneKey(z)))
      .map((z) => ({ key: focusZoneKey(z), name: z.name, box: z.box }));

    if (!targets.length && !activeFocusZones().length && currentMap?.getBounds) {
      const b = currentMap.getBounds();
      const [s, w, n, e] = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
      if (n - s > 2.5 || e - w > 3.5) {
        return toast('Sélectionnez une ou plusieurs zones (ou zoomez davantage) pour Lidl / Leclerc');
      }
      targets.push({ key: null, name: 'la vue actuelle', box: [w, s, e, n] });
    }
    if (!targets.length) return;

    state.storeLoading = true;
    const byId = new Map(POINTS.map((p) => [p.id, strip(p)]));
    const before = byId.size;
    let loaded = 0;
    try {
      for (const t of targets) {
        state.loadStatus = `Lidl / Leclerc (${t.name})…`;
        toast(state.loadStatus);
        renderToolbar();
        const [w, s, e, n] = t.box;
        const bb = `${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)}`;
        const notClosed = '[!"disused"][!"abandoned"][!"end_date"][!"demolished"][!"razed"][!"ruins"]';
        const ql = `[out:json][timeout:25];(nwr["brand:wikidata"="Q151954"]["shop"="supermarket"]${notClosed}(${bb});nwr["brand:wikidata"="Q1273376"]["shop"="supermarket"]${notClosed}(${bb});nwr["brand:wikidata"="Q1273376"]["shop"="convenience"]${notClosed}(${bb}););out center 600;`;
        try {
          const data = await fetchOverpass(ql);
          const rows = (data.elements || []).map((el) => {
            const lat = el.lat ?? el.center?.lat;
            const lng = el.lon ?? el.center?.lon;
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
            const tags = el.tags || {};
            const rawName = String(tags.name || tags.brand || '').trim();
            if (isNonFoodBranch(`${rawName} ${tags.brand || ''}`) || isClosedStore(tags)) return null;
            const isLidl = tags['brand:wikidata'] === 'Q151954';
            const cat = isLidl ? 'lidl' : 'leclerc';
            const city = tags['addr:city'] ? ` · ${tags['addr:city']}` : '';
            const hours = tags.opening_hours ? `Horaires : ${tags.opening_hours}` : '';
            return {
              id: `osm_${cat}_${el.type}_${el.id}`,
              name: rawName || CATEGORIES[cat].label,
              desc: [CATEGORIES[cat].label + city, hours].filter(Boolean).join(' — '),
              cat, tags: [cat], country: '', lng, lat, ele: null, sitelinks: 0, image: '', wiki: ''
            };
          }).filter(Boolean);
          mergeInto(byId, rows);
          if (t.key) storeZones.add(t.key);
          loaded++;
        } catch (e) {
          console.warn('[Bikepoints] Lidl/Leclerc', t.name, e);
          toast(`Lidl / Leclerc indisponibles (${t.name})`);
        }
      }
      if (loaded) {
        setPoints([...byId.values()]);
        await saveDataset();
        toast(`+${byId.size - before} Lidl / E.Leclerc`);
      }
    } finally {
      state.storeLoading = false;
      if (!state.loading && !state.cemLoading) state.loadStatus = '';
      refresh();
    }
  }

  // ==========================================================================
  // 5. ÉTAT & MULTI-SÉLECTION ZONES / FILTRAGE À FACETTES
  // ==========================================================================
  let POINTS = [];
  let BY_ID = new Map();
  let SCENIC_TOTAL = 0;
  let REGIONS = [];
  let DEPS = [];
  let BE_PROVS = [];
  let BE_BORDER = null;
  let beBorderSource = '';
  let extraZones = new Set();
  let storeZones = new Set();
  let savedUpdatedAt = null;
  let dataReady = false;

  function setPoints(list, forceLocate = false) {
    POINTS = list.map((p) => normalizePoint(p, forceLocate)).filter(Boolean);
    BY_ID = new Map(POINTS.map((p) => [p.id, p]));
    SCENIC_TOTAL = POINTS.reduce((n, p) => n + (isPureCem(p) || isPureStore(p) ? 0 : 1), 0);
  }

  async function loadSavedPoints() {
    const [saved, bounds] = await Promise.all([idbGet('dataset'), idbGet('boundaries')]);
    const bSrc = bounds || saved;
    if (Array.isArray(bSrc?.regions)) REGIONS = prepareZones(bSrc.regions, (pr) => pickStr(pr.nom));
    if (Array.isArray(bSrc?.deps)) DEPS = prepareZones(bSrc.deps, (pr) => pickStr(pr.nom));
    if (Array.isArray(bSrc?.beProvs)) BE_PROVS = prepareZones(bSrc.beProvs, (pr) => pickStr(pr.nom), false);
    if (bSrc?.beBorder?.geometry) {
      BE_BORDER = { name: 'Belgique', geom: bSrc.beBorder.geometry, box: ringBox(ringsOf(bSrc.beBorder.geometry)) };
      beBorderSource = bSrc.beBorderSource || '';
    }
    buildBeFallbackBorder();
    assignDepParents();

    const src = Array.isArray(saved?.items) && saved.items.length ? saved : readJson(KEYS.data, null);
    const byId = new Map();
    if (Array.isArray(src?.items) && src.items.length) {
      savedUpdatedAt = src.updatedAt || null;
      extraZones = new Set(Array.isArray(src.extraZones) ? src.extraZones : []);
      storeZones = new Set(Array.isArray(src.storeZones) ? src.storeZones : []);
      src.items.forEach((p) => { if (!HAS_BUNDLED_STORES || !String(p.id).startsWith('osm_l')) byId.set(p.id, p); });
    }
    if (HAS_BUNDLED_STORES) mergeInto(byId, readBundledStores());
    if (byId.size) setPoints([...byId.values()], false);
    dataReady = true;
    ensureBoundariesInBackground();
  }

  const visited = loadVisited();
  const savedUi = readJson(KEYS.ui, null) || readJson(KEYS.legacyUi, {});
  const knownCats = new Set(Array.isArray(savedUi.knownCats) ? savedUi.knownCats : []);
  const initCats = Array.isArray(savedUi.activeCats)
    ? [...new Set([
      ...savedUi.activeCats.filter((k) => SCENIC_CAT_KEYS.includes(k)),
      ...SCENIC_CAT_KEYS.filter((k) => !knownCats.has(k))
    ])]
    : SCENIC_CAT_KEYS;

  const initRegions = Array.isArray(savedUi.regions)
    ? savedUi.regions
    : (savedUi.region && savedUi.region !== 'all' && savedUi.region !== 'FR' ? [savedUi.region === 'BE' ? 'Belgique' : savedUi.region] : []);
  const initSubzones = Array.isArray(savedUi.subzones)
    ? savedUi.subzones
    : (savedUi.subzone && savedUi.subzone !== 'all' && initRegions.length === 1 ? [`${initRegions[0]}|${savedUi.subzone}`] : []);

  const ui = { positions: savedUi.positions || {} };
  const activeCats = new Set(initCats);
  const selectedTiers = new Set(Array.isArray(savedUi.tiers) ? savedUi.tiers.map(Number).filter((t) => TIER_BY_ID[t]) : ALL_TIERS);
  const selectedRegions = new Set(initRegions);
  const selectedSubzones = new Set(initSubzones);
  const hiddenStores = new Set(Array.isArray(savedUi.hiddenStores) ? savedUi.hiddenStores : []);
  let showCemeteries = Boolean(savedUi.showCemeteries);
  let showStores = Boolean(savedUi.showStores);
  const filters = {
    status: savedUi.status === 'todo' || savedUi.status === 'done' ? savedUi.status : 'all',
    search: '',
    minEle: Number(savedUi.minEle) || 0,
    inViewOnly: false
  };
  const view = { sort: 'score', dir: -1, shown: PAGE_SIZE, tab: 'list' };
  const state = { loading: false, cemLoading: false, storeLoading: false, cancelled: false, loadStatus: '' };
  const saveUi = () => writeJson(KEYS.ui, {
    positions: ui.positions, activeCats: [...activeCats], knownCats: SCENIC_CAT_KEYS,
    tiers: [...selectedTiers], status: filters.status, minEle: filters.minEle,
    regions: [...selectedRegions], subzones: [...selectedSubzones],
    hiddenStores: [...hiddenStores], showCemeteries, showStores
  });

  let display = 'full';
  let selectedId = null;
  let hoveredId = null;
  let panelOpen = false;
  let zoneMenuOpen = false;
  let currentMap = null;
  let pKeyDown = false;
  let mousePoint = null;
  let blockClickUntil = 0;

  function regionsWithSubSet() {
    const set = new Set();
    for (const k of selectedSubzones) {
      const idx = k.indexOf('|');
      if (idx > 0) set.add(k.slice(0, idx));
    }
    return set;
  }

  function matchesZone(p, withSub = regionsWithSubSet()) {
    if (!selectedRegions.size && !selectedSubzones.size) return true;
    const sk = p.subzone ? `${p.region}|${p.subzone}` : '';
    if (sk && selectedSubzones.has(sk)) return true;
    return selectedRegions.has(p.region) && !withSub.has(p.region);
  }

  const matchesStatus = (p) => filters.status === 'all' || (filters.status === 'done') === visited.has(p.id);
  const matchesEle = (p) => !filters.minEle || (p.ele !== null && p.ele >= filters.minEle);
  const matchesCat = (p) => p.tags.some((t) => activeCats.has(t));
  const matchesTier = (p) => selectedTiers.has(p.tier);

  function isInView(p) {
    if (!currentMap?.getBounds) return true;
    const b = currentMap.getBounds();
    return p.lng >= b.getWest() && p.lng <= b.getEast() && p.lat >= b.getSouth() && p.lat <= b.getNorth();
  }

  function computeFacets(useView = filters.inViewOnly) {
    const q = filters.search.trim().toLowerCase();
    const searchCem = q.includes('cimet');
    const searchStore = /\b(lidl|leclerc)\b/.test(q);
    const withSub = regionsWithSubSet();
    const catCounts = {};
    const tierCounts = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    const regionCounts = {};
    const retained = [];
    const mapRetained = [];
    let cemCount = 0;
    let storeCount = 0;
    let progTotal = 0;
    let progDone = 0;

    for (const p of POINTS) {
      const zOk = matchesZone(p, withSub);
      if (isPureCem(p)) {
        if (zOk) cemCount++;
        if (showCemeteries && zOk && matchesStatus(p) && matchesEle(p) && (!q || p.search.includes(q))) {
          mapRetained.push(p);
          if (searchCem && (!useView || isInView(p))) retained.push(p);
        }
        continue;
      }
      if (isPureStore(p)) {
        if (hiddenStores.has(p.id)) continue;
        if (zOk) storeCount++;
        if (showStores && zOk && (!q || p.search.includes(q))) {
          mapRetained.push(p);
          if (searchStore && (!useView || isInView(p))) retained.push(p);
        }
        continue;
      }

      if (zOk) { progTotal++; if (visited.has(p.id)) progDone++; }
      if (!matchesStatus(p) || !matchesEle(p) || (q && !p.search.includes(q))) continue;
      const cOk = matchesCat(p);
      const tOk = matchesTier(p);
      if (zOk && cOk && tOk) mapRetained.push(p);

      if (useView && !isInView(p)) continue;
      if (cOk && tOk) {
        if (p.region && p.region !== 'France') regionCounts[`r:${p.region}`] = (regionCounts[`r:${p.region}`] || 0) + 1;
        if (p.subzone) regionCounts[`s:${p.region}|${p.subzone}`] = (regionCounts[`s:${p.region}|${p.subzone}`] || 0) + 1;
      }
      if (zOk && tOk) p.tags.forEach((t) => { if (!UTILITY_CATS.has(t)) catCounts[t] = (catCounts[t] || 0) + 1; });
      if (zOk && cOk) tierCounts[p.tier]++;
      if (zOk && cOk && tOk) retained.push(p);
    }
    return { catCounts, tierCounts, regionCounts, retained, mapRetained, cemCount, storeCount, progTotal, progDone };
  }

  function subzonesForRegion(rName) {
    if (rName === 'Belgique') return BE_PROVS;
    return DEPS.filter((d) => d.parent === rName);
  }

  function activeFocusZones() {
    const withSub = regionsWithSubSet();
    const out = [];
    for (const rName of selectedRegions) {
      if (withSub.has(rName)) {
        subzonesForRegion(rName).forEach((sz) => { if (selectedSubzones.has(`${rName}|${sz.name}`)) out.push(sz); });
      } else if (rName === 'Belgique') {
        if (BE_BORDER) out.push(BE_BORDER);
      } else {
        const reg = REGIONS.find((x) => x.name === rName);
        if (reg) out.push(reg);
      }
    }
    return out;
  }

  function activeZoneLabel() {
    if (!selectedRegions.size) return 'Zones';
    const names = [];
    const withSub = regionsWithSubSet();
    for (const rName of selectedRegions) {
      if (withSub.has(rName)) {
        for (const sk of selectedSubzones) if (sk.startsWith(`${rName}|`)) names.push(sk.slice(rName.length + 1).replace(/\s*\(\d+[AB]?\)$/, ''));
      } else {
        names.push(rName);
      }
    }
    if (names.length === 1) return names[0].length > 18 ? `${names[0].slice(0, 16)}…` : names[0];
    return `${names.length} zones`;
  }

  function mapPadding() {
    return {
      top: 72, bottom: 36,
      left: panelOpen && !ui.positions.panel ? 385 : 48,
      right: selectedId && !ui.positions.card ? 345 : 48
    };
  }

  function zoomToActiveZone() {
    const zones = activeFocusZones();
    if (!currentMap?.fitBounds || !zones.length) return;
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    zones.forEach((z) => {
      box[0] = Math.min(box[0], z.box[0]); box[1] = Math.min(box[1], z.box[1]);
      box[2] = Math.max(box[2], z.box[2]); box[3] = Math.max(box[3], z.box[3]);
    });
    currentMap.fitBounds([[box[0], box[1]], [box[2], box[3]]], { padding: mapPadding(), duration: 700 });
  }

  const countActiveFilters = () => [
    selectedRegions.size > 0, filters.minEle > 0,
    selectedTiers.size < ALL_TIERS.length, activeCats.size < SCENIC_CAT_KEYS.length,
    filters.status !== 'all', filters.search.trim() !== '', filters.inViewOnly
  ].filter(Boolean).length;

  function activePresetKey() {
    for (const k of QUICK_PRESETS) {
      const [, cats, tiers] = PRESETS[k];
      if (activeCats.size === cats.length && selectedTiers.size === tiers.length
        && cats.every((c) => activeCats.has(c)) && tiers.every((t) => selectedTiers.has(t))) return k;
    }
    return '';
  }

  // ==========================================================================
  // 6. EXPORT / IMPORT
  // ==========================================================================
  function exportGpx(list) {
    if (!list.length) return toast('Aucun point à exporter');
    const body = list.map((p) => `<wpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">${p.ele ? `<ele>${p.ele}</ele>` : ''}<name>${esc(p.name)}</name><desc>${esc([p.subzone || p.region, p.tags.map((t) => CATEGORIES[t].label).join(', '), p.desc].filter(Boolean).join(' — '))}</desc></wpt>`).join('');
    download(`bikepoints-${slugify(activeZoneLabel())}.gpx`, `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Bikepoints" xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`, 'application/gpx+xml');
  }

  function importVisited(text) {
    let list;
    try { list = JSON.parse(text); } catch (e) { list = null; }
    if (!Array.isArray(list)) return toast('Fichier non reconnu');
    const before = visited.size;
    list.map(String).filter((id) => BY_ID.has(id)).forEach((id) => visited.add(id));
    saveVisited(visited);
    refresh();
    toast(`${visited.size - before} visités ajoutés`);
  }

  // ==========================================================================
  // 7. CARTE KOMOOT (icônes carrées Lidl/Leclerc via <canvas>, compatible raster)
  // ==========================================================================
  function makeStoreIcon(bg, letter, accent) {
    const size = 48;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const pad = 4;
    const r = 10;
    const w = size - pad * 2;

    ctx.beginPath();
    ctx.moveTo(pad + r, pad);
    ctx.lineTo(pad + w - r, pad);
    ctx.quadraticCurveTo(pad + w, pad, pad + w, pad + r);
    ctx.lineTo(pad + w, pad + w - r);
    ctx.quadraticCurveTo(pad + w, pad + w, pad + w - r, pad + w);
    ctx.lineTo(pad + r, pad + w);
    ctx.quadraticCurveTo(pad, pad + w, pad, pad + w - r);
    ctx.lineTo(pad, pad + r);
    ctx.quadraticCurveTo(pad, pad, pad + r, pad);
    ctx.closePath();

    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#FFFBF2';
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.fillRect(pad + 6, pad + w - 9, w - 12, 4);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 24px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, size / 2, size / 2 - 2);
    return ctx.getImageData(0, 0, size, size);
  }

  function ensureStoreIcons(map) {
    if (typeof map.hasImage !== 'function' || typeof map.addImage !== 'function') return;
    try {
      if (!map.hasImage('frpts-icon-lidl')) map.addImage('frpts-icon-lidl', makeStoreIcon('#0050AA', 'L', '#FFF000'), { pixelRatio: 2 });
      if (!map.hasImage('frpts-icon-leclerc')) map.addImage('frpts-icon-leclerc', makeStoreIcon('#E65100', 'E', '#FFFFFF'), { pixelRatio: 2 });
    } catch (e) { console.debug('[Bikepoints] Icônes magasins', e); }
  }

  const SOURCES = { borders: 'frpts-borders', subborders: 'frpts-subborders', selected: 'frpts-selected', mask: 'frpts-mask', points: 'frpts-points' };
  const HIT_LAYERS = ['frpts-stores', 'frpts-dot-main', 'frpts-dot-local'];
  const LABEL_LAYERS = ['frpts-lbl-top', 'frpts-lbl-mid', 'frpts-lbl-low'];
  const boundMaps = new WeakSet();
  const byZoom = (z1, v1, z2, v2) => ['interpolate', ['linear'], ['zoom'], z1, v1, z2, v2];
  const radiusByTier = (sel, t4, t3, t2, t1, t0) => ['case', ['==', ['get', 'selected'], 1], sel, ['match', ['get', 'tier'], 4, t4, 3, t3, 2, t2, 1, t1, t0]];
  const labelStyle = (font, minz, maxz, s1, s2) => ({
    'symbol-sort-key': ['-', 0, ['get', 'score']],
    'text-field': ['get', 'name'],
    'text-font': font,
    'text-size': byZoom(minz, s1, maxz, s2),
    'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
    'text-radial-offset': 0.78
  });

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
      { id: 'frpts-mask-fill', type: 'fill', source: SOURCES.mask, paint: { 'fill-color': '#2C1E14', 'fill-opacity': 0.24, 'fill-antialias': false } },
      { id: 'frpts-selected-fill', type: 'fill', source: SOURCES.selected, paint: { 'fill-color': '#A8440E', 'fill-opacity': 0.08, 'fill-antialias': false } },
      { id: 'frpts-borders-line', type: 'line', source: SOURCES.borders, layout: round, paint: { 'line-color': '#78350F', 'line-width': byZoom(5, 1.1, 11, 2), 'line-opacity': 0.42 } },
      { id: 'frpts-subborders-line', type: 'line', source: SOURCES.subborders, layout: round, paint: { 'line-color': '#92400E', 'line-width': 1, 'line-opacity': 0.4, 'line-dasharray': [3, 3] } },
      { id: 'frpts-selected-line', type: 'line', source: SOURCES.selected, layout: round, paint: { 'line-color': '#9A3412', 'line-width': 2.2, 'line-opacity': 0.85 } },
      { id: 'frpts-dot-local', type: 'circle', source: SOURCES.points, minzoom: 9, filter: ['all', ['==', ['get', 'store'], 0], ['==', ['get', 'tier'], 0], ['==', ['get', 'selected'], 0]], paint: dotPaint },
      { id: 'frpts-dot-main', type: 'circle', source: SOURCES.points, filter: ['all', ['==', ['get', 'store'], 0], ['any', ['>=', ['get', 'tier'], 1], ['==', ['get', 'selected'], 1]]], layout: { 'circle-sort-key': ['get', 'tier'] }, paint: dotPaint },
      { id: 'frpts-store-sel', type: 'circle', source: SOURCES.points, filter: ['all', ['==', ['get', 'store'], 1], ['==', ['get', 'selected'], 1]], paint: { 'circle-radius': byZoom(7, 13, 13, 20), 'circle-color': '#F59E0B', 'circle-opacity': 0.35, 'circle-stroke-width': 2.5, 'circle-stroke-color': '#D97706' } },
      {
        id: 'frpts-stores', type: 'symbol', source: SOURCES.points, minzoom: 7, filter: ['==', ['get', 'store'], 1],
        layout: {
          'icon-image': ['case', ['==', ['get', 'cat'], 'lidl'], 'frpts-icon-lidl', 'frpts-icon-leclerc'],
          'icon-size': byZoom(7, ['case', ['==', ['get', 'selected'], 1], 0.85, 0.58], 13, ['case', ['==', ['get', 'selected'], 1], 1.25, 1.0]),
          'icon-allow-overlap': true,
          'icon-ignore-placement': true
        }
      }
    ];
    const font = getLabelFont(map);
    if (font) {
      const lblPaint = { 'text-color': ['case', ['==', ['get', 'done'], 1], '#3F6212', '#2C1E14'], 'text-halo-color': '#FFFBF2', 'text-halo-width': 2.3 };
      defs.push(
        { id: 'frpts-lbl-top', type: 'symbol', source: SOURCES.points, minzoom: 6, filter: ['all', ['==', ['get', 'store'], 0], ['>=', ['get', 'tier'], 3]], layout: labelStyle(font, 6, 12, 10.5, 13), paint: lblPaint },
        { id: 'frpts-lbl-mid', type: 'symbol', source: SOURCES.points, minzoom: 8, filter: ['all', ['==', ['get', 'store'], 0], ['==', ['get', 'tier'], 2]], layout: labelStyle(font, 8, 12, 10, 12), paint: lblPaint },
        { id: 'frpts-lbl-low', type: 'symbol', source: SOURCES.points, minzoom: 10, filter: ['all', ['==', ['get', 'store'], 0], ['<=', ['get', 'tier'], 1]], layout: labelStyle(font, 10, 13, 9.5, 11), paint: lblPaint }
      );
    }
    return defs;
  }

  const hasAllLayers = (map) => Boolean(map.getSource(SOURCES.points) && map.getLayer('frpts-dot-main') && map.getLayer('frpts-stores'));

  function buildGeoJson(mapRetained) {
    const fc = (features) => ({ type: 'FeatureCollection', features });
    if (display === 'hidden') return { borders: fc([]), subborders: fc([]), selected: fc([]), mask: fc([]), points: fc([]) };

    const seenSel = new Set();
    const list = [];
    for (const p of mapRetained) { list.push(p); if (p.id === selectedId) seenSel.add(p.id); }
    if (selectedId && !seenSel.has(selectedId) && BY_ID.has(selectedId)) list.push(BY_ID.get(selectedId));

    const points = list.map((p) => {
      const done = visited.has(p.id);
      const selected = p.id === selectedId;
      return {
        type: 'Feature',
        properties: {
          id: p.id, cat: p.cat, store: isPureStore(p) ? 1 : 0,
          name: p.ele ? `${p.name} (${p.ele} m)` : p.name,
          score: p.score, tier: p.tier, done: done ? 1 : 0, selected: selected ? 1 : 0,
          color: selected ? '#2C1E14' : done ? '#4D7C0F' : CATEGORIES[p.cat].color
        },
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] }
      };
    });

    const borders = [...REGIONS, ...(BE_BORDER ? [BE_BORDER] : [])].map((z) => ({ type: 'Feature', properties: {}, geometry: z.geom }));
    const subborders = [...selectedRegions].flatMap((r) => subzonesForRegion(r)).map((z) => ({ type: 'Feature', properties: {}, geometry: z.geom }));
    const focus = activeFocusZones();
    const maskFeat = focus.length === 1 ? buildMaskFeature(focus[0].geom) : null;
    const selectedFeats = focus.length >= 2 ? focus.map((z) => ({ type: 'Feature', properties: {}, geometry: z.geom })) : [];
    return { borders: fc(borders), subborders: fc(subborders), selected: fc(selectedFeats), mask: fc(maskFeat ? [maskFeat] : []), points: fc(points) };
  }

  let cachedFacets = null;

  function refresh() {
    cachedFacets = computeFacets();
    drawMap(cachedFacets);
    renderToolbar(cachedFacets);
    renderZoneMenu(cachedFacets);
    renderCard();
    renderPanel(cachedFacets);
  }

  function drawMap(facets = cachedFacets || computeFacets()) {
    const map = currentMap;
    if (!map || (typeof map.isStyleLoaded === 'function' && !map.isStyleLoaded())) return;
    ensureStoreIcons(map);
    const data = buildGeoJson(facets.mapRetained);
    try {
      Object.entries(SOURCES).forEach(([k, id]) => {
        const src = map.getSource(id);
        if (src) src.setData(data[k]);
        else map.addSource(id, k === 'mask' ? { type: 'geojson', data: data[k], tolerance: 0, buffer: 64 } : { type: 'geojson', data: data[k] });
      });
    } catch (e) { return; }

    const before = map.getLayer('komoot-selected-marker') ? 'komoot-selected-marker' : undefined;
    layerDefs(map).forEach((l) => {
      if (!map.getLayer(l.id)) {
        try { map.addLayer(l, before); } catch (e) { console.debug(`[Bikepoints] ${l.id}`, e); }
      }
    });

    if (map.getLayer('frpts-dot-local') && typeof map.setLayerZoomRange === 'function') {
      const localMin = (selectedTiers.has(0) && selectedTiers.size === 1) ? 0 : showCemeteries ? 7.5 : 9;
      try { map.setLayerZoomRange('frpts-dot-local', localMin, 24); } catch (e) {}
    }
    const lblVis = display === 'full' ? 'visible' : 'none';
    LABEL_LAYERS.forEach((id) => { if (map.getLayer(id)) try { map.setLayoutProperty(id, 'visibility', lblVis); } catch (e) {} });
  }

  function pointAt(pt, radius) {
    const layers = HIT_LAYERS.filter((id) => currentMap.getLayer(id));
    if (!layers.length) return null;
    const hits = currentMap.queryRenderedFeatures([[pt.x - radius, pt.y - radius], [pt.x + radius, pt.y + radius]], { layers }) || [];
    hits.sort((a, b) => (b.properties.tier || 0) - (a.properties.tier || 0));
    return hits[0] ? String(hits[0].properties.id) : null;
  }

  function select(id) {
    selectedId = id; hoveredId = id;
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
      if (!id) return;
      if (e.originalEvent?.button === 0) { e.originalEvent.stopImmediatePropagation(); blockClickUntil = Date.now() + 350; }
      select(selectedId === id ? null : id);
    });
    map.on('mousemove', (e) => {
      if (map !== currentMap) return;
      mousePoint = e.point;
      const id = pointAt(e.point, 10);
      if (id) map.getCanvas().style.cursor = 'pointer';
      else if (hoveredId) map.getCanvas().style.cursor = '';
      if (id === hoveredId) return;
      hoveredId = id;
      if (id && pKeyDown) select(id);
      else if (selectedId === null) renderCard();
    });
    map.on('moveend', () => {
      if (map === currentMap && filters.inViewOnly) {
        cachedFacets = computeFacets();
        renderToolbar(cachedFacets);
        if (panelOpen) renderPanel(cachedFacets);
      }
    });
    map.on('style.load', ensure);
    map.on('styledata', ensure);
    map.on('idle', ensure);
  }

  function findInObjects(root, maxNodes, prefix) {
    const queue = [root];
    const seen = new Set();
    const skip = new Set(['window', 'document', 'parent', 'top', 'self', 'frames']);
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

  // ==========================================================================
  // 8. INTERFACE AUTOMNALE
  // ==========================================================================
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
  function createNode(name, cls) {
    const el = document.createElement('div');
    el.id = `frpts-${name}`;
    el.className = `frp ${cls}`;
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

  const btn = (action, label, cls = '', title = '') => `<button type="button" data-action="${action}" class="${cls}" title="${esc(title)}">${label}</button>`;
  const opts = (entries, cur) => entries.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');

  function renderToolbar(facets = cachedFacets || computeFacets()) {
    const labels = { full: 'Complet', dots: 'Points', hidden: 'Masqué' };
    const changed = countActiveFilters();
    const cemLbl = state.cemLoading ? 'Cimetières…' : (showCemeteries && facets.cemCount ? `Cimetières (${facets.cemCount})` : 'Cimetières');
    const storeLbl = state.storeLoading ? 'Lidl/Leclerc…' : (showStores && facets.storeCount ? `Lidl/Leclerc (${facets.storeCount})` : 'Lidl/Leclerc');
    nodes.toolbar.innerHTML = `<span data-drag style="cursor:grab;color:#8C6E54" title="Déplacer">⠿</span>`
      + btn('toggle-panel', state.loading ? 'Chargement…' : `POI (${facets.retained.length})${changed ? ' •' : ''}`, panelOpen ? 'frp-btn-accent' : '')
      + btn('toggle-zone-menu', `${esc(activeZoneLabel())} ▾`, zoneMenuOpen || selectedRegions.size ? 'frp-btn-accent' : '', 'Choisir une ou plusieurs régions / départements')
      + btn('toggle-cem', cemLbl, showCemeteries ? 'frp-btn-cem' : '', "Cimetières (points d'eau)")
      + btn('toggle-stores', storeLbl, showStores ? 'frp-btn-store' : '', HAS_BUNDLED_STORES ? 'Magasins Lidl et E.Leclerc (préchargés)' : 'Magasins Lidl et E.Leclerc (Overpass)')
      + btn('cycle-display', labels[display]);
    nodes.toolbar.hidden = false;
  }

  function renderZoneMenu(facets = cachedFacets || computeFacets()) {
    const el = nodes.zoneMenu;
    el.hidden = !zoneMenuOpen;
    if (!zoneMenuOpen) return;
    const rc = facets.regionCounts;
    const regNames = [...REGIONS.map((r) => r.name), 'Belgique'];
    const regChips = regNames.map((name) => {
      const on = selectedRegions.has(name);
      return `<button type="button" class="frp-chip ${on ? 'is-on' : ''}" data-action="toggle-region" data-id="${esc(name)}">${esc(name)} <span>(${rc[`r:${name}`] || 0})</span></button>`;
    }).join('');

    const subSections = [...selectedRegions].map((rName) => {
      const subs = subzonesForRegion(rName);
      if (!subs.length) return '';
      const chips = subs.map((sz) => {
        const key = `${rName}|${sz.name}`;
        const on = selectedSubzones.has(key);
        return `<button type="button" class="frp-chip ${on ? 'is-on' : ''}" data-action="toggle-subzone" data-id="${esc(key)}">${esc(sz.name)} <span>(${rc[`s:${key}`] || 0})</span></button>`;
      }).join('');
      return `<div class="frp-sec"><div class="frp-sec-lbl"><span>${esc(rName === 'Belgique' ? 'Provinces belges' : `Départements · ${rName}`)}</span></div><div class="frp-chips">${chips}</div></div>`;
    }).join('');

    el.innerHTML = `
      <div class="frp-head"><strong>Régions & départements</strong>${btn('close-zone-menu', '✕')}</div>
      <div class="frp-row">
        ${btn('zone-all', 'Tout (FR+BE)', !selectedRegions.size ? 'frp-btn-accent' : '')}
        ${btn('zone-fr', 'France')}
        ${btn('zone-be', 'Belgique')}
        ${selectedRegions.size ? btn('zoom-zones', 'Zoomer') : ''}
      </div>
      <div class="frp-sec"><div class="frp-chips">${regChips}</div></div>
      ${subSections}
      <div class="frp-muted">Cochez plusieurs zones librement. Sans sous-zone cochée, toute la région est incluse.</div>`;
  }

  function zoneProgressBar(facets) {
    if (!facets.progTotal || (!facets.progDone && !selectedRegions.size)) return '';
    const pct = Math.round((facets.progDone / facets.progTotal) * 100);
    const label = selectedRegions.size ? activeZoneLabel() : 'FR + BE';
    return `<div class="frp-muted" style="margin-bottom:3px">${esc(label)} · <strong>${facets.progDone} / ${facets.progTotal}</strong> visités (${pct} %)</div><div class="frp-prog"><div style="width:${pct}%"></div></div>`;
  }

  function pointRow(p, extra = '') {
    const stars = TIER_BY_ID[p.tier][2];
    const loc = [p.subzone, p.region].filter(Boolean).join(' · ');
    const mark = isPureStore(p) ? '■' : '●';
    return `
      <div class="frp-item ${p.id === selectedId ? 'is-selected' : ''}" data-action="zoom" data-id="${esc(p.id)}">
        <div><strong>${visited.has(p.id) ? '<span style="color:#4D7C0F">✓</span> ' : ''}${stars && !isPureStore(p) ? `<span class="frp-stars">${stars}</span> ` : ''}${esc(p.name)}</strong></div>
        <div class="frp-muted"><span style="color:${CATEGORIES[p.cat].color}">${mark}</span> ${esc(p.tags.map((t) => CATEGORIES[t].label).join(' · '))}${loc ? ` · ${esc(loc)}` : ''}${p.ele ? ` · <strong>${p.ele} m</strong>` : ''}${extra}</div>
      </div>`;
  }

  function renderPanel(facets = cachedFacets || computeFacets()) {
    const el = nodes.panel;
    el.hidden = !panelOpen;
    if (!panelOpen) return;

    const active = el.contains(document.activeElement) ? document.activeElement : null;
    const caret = active?.dataset.field === 'search' ? active.selectionStart : null;
    const panelScroll = el.scrollTop;
    const listScroll = el.querySelector('.frp-list')?.scrollTop || 0;

    const { catCounts, tierCounts, retained } = facets;
    const changed = countActiveFilters();
    let body = '';

    if (view.tab === 'list') {
      const center = view.sort === 'near' && currentMap ? currentMap.getCenter() : null;
      const sorted = retained.slice();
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

      body = `
        ${zoneProgressBar(facets)}
        <div class="frp-row"><input type="text" data-field="search" placeholder="Rechercher un lieu, lidl, leclerc…" value="${esc(filters.search)}"></div>
        <div class="frp-quick">${quickBtns}</div>
        <div class="frp-row">
          <select data-field="sort" style="flex:1">${opts(Object.entries(SORTS).map(([k, [l]]) => [k, `Tri : ${l}`]), view.sort)}</select>
          ${btn('reverse', view.dir < 0 ? '↓' : '↑', '', 'Inverser le tri')}
          <label class="frp-muted" style="display:inline-flex;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" data-field="in-view" ${filters.inViewOnly ? 'checked' : ''}> Vue</label>
        </div>
        <div class="frp-list">${rows + (rest > 0 ? `<div class="frp-item" style="text-align:center">${btn('more', `Afficher ${Math.min(PAGE_SIZE, rest)} de plus (${rest})`)}</div>` : '') || emptyMsg}</div>`;
    } else {
      const tierChips = TIERS.map(([id, lbl, stars, color]) => `<button type="button" class="frp-chip ${selectedTiers.has(id) ? 'is-on' : ''}" data-action="toggle-tier" data-id="${id}"><span style="color:${color}">${stars || '●'}</span>${esc(lbl)} <span>(${tierCounts[id] || 0})</span></button>`).join('');
      const visibleCats = SCENIC_CAT_KEYS.filter((k) => (catCounts[k] || 0) > 0);
      const catChips = visibleCats.map((k) => `<button type="button" class="frp-chip ${activeCats.has(k) ? 'is-on' : ''}" data-action="toggle-cat" data-id="${k}"><span style="color:${CATEGORIES[k].color}">●</span>${esc(CATEGORIES[k].label)} <span>(${catCounts[k]})</span></button>`).join('');
      const presets = Object.entries(PRESETS).map(([k, [l]]) => `<button type="button" class="frp-link-btn" data-action="preset" data-id="${k}">${esc(l)}</button>`).join('·');
      const updated = savedUpdatedAt ? ` · MAJ ${new Date(savedUpdatedAt).toLocaleDateString('fr-FR')}` : '';

      body = `
        <div class="frp-sec">
          <div class="frp-sec-lbl"><span>Niveaux</span></div>
          <div class="frp-chips">${tierChips}</div>
        </div>
        <div class="frp-sec">
          <div class="frp-sec-lbl"><span>Catégories (${visibleCats.length})</span><span>${presets}</span></div>
          <div class="frp-chips">${catChips || '<span class="frp-muted">Aucune catégorie dans cette sélection.</span>'}</div>
        </div>
        <div class="frp-sec">
          <div class="frp-sec-lbl"><span>Affiner</span>${changed ? btn('reset-filters', 'Réinitialiser', 'frp-link-btn') : ''}</div>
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
          <div class="frp-muted" style="margin-top:6px">Wikidata CC0 · OSM ODbL (${HAS_BUNDLED_STORES ? 'stores-data.js' : 'Overpass'}) · geoBoundaries${updated}</div>
        </div>`;
    }

    el.innerHTML = `
      <div class="frp-head" data-drag>
        <strong>${retained.length} retenu${retained.length > 1 ? 's' : ''} <span class="frp-muted" style="font-weight:400">/ ${SCENIC_TOTAL}</span></strong>
        ${btn('toggle-panel', '✕')}
      </div>
      ${state.loading || state.cemLoading || state.storeLoading ? `<div class="frp-row"><span class="frp-muted">${esc(state.loadStatus)}</span>${state.loading ? btn('cancel-load', 'Arrêter') : ''}</div>` : ''}
      <div class="frp-tabs">
        <button type="button" class="frp-tab ${view.tab === 'list' ? 'is-active' : ''}" data-action="tab" data-id="list">Liste</button>
        <button type="button" class="frp-tab ${view.tab === 'filters' ? 'is-active' : ''}" data-action="tab" data-id="filters">Filtres${changed ? ` (${changed})` : ''}</button>
      </div>
      ${body}`;

    el.scrollTop = panelScroll;
    const listEl = el.querySelector('.frp-list');
    if (listEl) listEl.scrollTop = listScroll;
    const input = caret === null ? null : el.querySelector('[data-field="search"]');
    if (input) { input.focus(); input.setSelectionRange(caret, caret); }
  }

  function renderCard() {
    const el = nodes.card;
    const p = BY_ID.get(selectedId ?? hoveredId);
    el.hidden = !p;
    if (!p) return;
    const pinned = p.id === selectedId;
    const store = isPureStore(p);
    const sq = store ? ' frp-badge-sq' : '';
    const badges = p.tags.slice(0, 3).map((t) => `<span class="frp-badge${sq}" style="background:${CATEGORIES[t].color}">${esc(CATEGORIES[t].label)}</span>`).join('');
    const [, tierLbl, tierStars] = TIER_BY_ID[p.tier];
    const meta = [p.subzone, p.region, p.ele ? `${p.ele} m` : '', !store && !isPureCem(p) ? (tierStars ? `${tierStars} ${tierLbl}` : tierLbl) : ''].filter(Boolean).join(' · ');
    const osmUrl = store ? safeUrl(storeOsmUrl(p.id)) : '';
    const topRight = pinned
      ? (store
          ? btn('hide-store', 'Masquer', '', 'Masquer ce magasin (fermé définitivement)')
          : btn('done', visited.has(p.id) ? '✓ Visité' : '+ Visité', visited.has(p.id) ? 'frp-btn-accent' : ''))
        + btn('unselect', '✕')
      : '<span class="frp-muted">P pour fixer</span>';

    el.style.pointerEvents = pinned ? 'auto' : 'none';
    el.innerHTML = `
      <div class="frp-head" data-drag>
        <div>${badges}</div>
        <span style="white-space:nowrap">${topRight}</span>
      </div>
      ${p.image ? `<img class="frp-img" src="${esc(p.image)}" alt="" loading="lazy">` : ''}
      <div style="font-size:16px;font-weight:800;margin-bottom:2px">${esc(p.name)}</div>
      ${meta ? `<div class="frp-muted" style="margin-bottom:4px"><strong>${esc(meta)}</strong></div>` : ''}
      ${p.desc ? `<div class="frp-muted" style="margin-bottom:8px">${esc(p.desc)}</div>` : ''}
      ${p.wiki ? `<a href="${esc(p.wiki)}" target="_blank" rel="noopener">Wikipédia ↗</a>` : ''}
      ${osmUrl ? `<a href="${esc(osmUrl)}" target="_blank" rel="noopener">Voir / corriger sur OSM ↗</a>` : ''}`;
    el.querySelectorAll('[data-action]').forEach((b) => { b.dataset.id = p.id; });
  }

  // ==========================================================================
  // 9. ÉVÉNEMENTS & DÉMARRAGE
  // ==========================================================================
  function afterZoneChange() {
    saveUi(); view.shown = PAGE_SIZE; refresh();
    if (showCemeteries) loadZonesCemeteries();
    if (showStores) loadStores();
  }

  const ACTIONS = {
    'toggle-panel': () => { panelOpen = !panelOpen; zoneMenuOpen = false; view.shown = PAGE_SIZE; renderZoneMenu(); renderToolbar(); renderPanel(); },
    'toggle-zone-menu': () => { zoneMenuOpen = !zoneMenuOpen; if (zoneMenuOpen) panelOpen = false; renderPanel(); renderZoneMenu(); renderToolbar(); },
    'close-zone-menu': () => { zoneMenuOpen = false; renderZoneMenu(); renderToolbar(); },
    'zone-all': () => { selectedRegions.clear(); selectedSubzones.clear(); afterZoneChange(); },
    'zone-fr': () => { selectedRegions.clear(); selectedSubzones.clear(); REGIONS.forEach((r) => selectedRegions.add(r.name)); afterZoneChange(); zoomToActiveZone(); },
    'zone-be': () => { selectedRegions.clear(); selectedSubzones.clear(); selectedRegions.add('Belgique'); afterZoneChange(); zoomToActiveZone(); },
    'zoom-zones': () => { zoneMenuOpen = false; renderZoneMenu(); renderToolbar(); zoomToActiveZone(); },
    'toggle-region': (rName) => {
      if (selectedRegions.has(rName)) {
        selectedRegions.delete(rName);
        for (const k of [...selectedSubzones]) if (k.startsWith(`${rName}|`)) selectedSubzones.delete(k);
      } else {
        selectedRegions.add(rName);
      }
      afterZoneChange();
    },
    'toggle-subzone': (key) => {
      const rName = key.slice(0, key.indexOf('|'));
      if (selectedSubzones.has(key)) selectedSubzones.delete(key);
      else { selectedRegions.add(rName); selectedSubzones.add(key); }
      afterZoneChange();
    },
    'toggle-cem': () => {
      showCemeteries = !showCemeteries; saveUi(); refresh();
      if (showCemeteries) {
        if (activeFocusZones().length) loadZonesCemeteries();
        else if (!cachedFacets.cemCount) toast('Choisissez une ou plusieurs zones pour charger les cimetières');
      }
    },
    'toggle-stores': () => {
      showStores = !showStores; saveUi(); refresh();
      if (showStores) loadStores();
    },
    'hide-store': (id) => {
      hiddenStores.add(id); selectedId = null; hoveredId = null;
      saveUi(); refresh(); toast('Magasin masqué');
    },
    'restore-stores': () => {
      hiddenStores.clear();
      saveUi(); refresh(); toast('Magasins masqués restaurés');
    },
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
      selectedRegions.clear(); selectedSubzones.clear();
      showCemeteries = false; showStores = false;
      view.shown = PAGE_SIZE;
      activeCats.clear(); SCENIC_CAT_KEYS.forEach((k) => activeCats.add(k));
      selectedTiers.clear(); ALL_TIERS.forEach((t) => selectedTiers.add(t));
      saveUi(); refresh(); toast('Filtres réinitialisés');
    },
    zoom: (id) => { const p = BY_ID.get(id); if (p) zoomTo(p); },
    done: (id) => { visited.has(id) ? visited.delete(id) : visited.add(id); saveVisited(visited); refresh(); },
    unselect: () => { hoveredId = null; select(null); },
    more: () => { view.shown += PAGE_SIZE; renderPanel(); },
    reverse: () => { view.dir *= -1; renderPanel(); },
    'export-gpx': () => exportGpx((cachedFacets || computeFacets()).mapRetained),
    'export-visited': () => download('frbe-poi-visites.json', JSON.stringify(saveVisited(visited)), 'application/json'),
    'pick-import': () => nodes.panel.querySelector('[data-field="import"]').click()
  };

  function onInput(e) {
    if (e.target.dataset.field !== 'search') return;
    filters.search = e.target.value; view.shown = PAGE_SIZE; refresh();
  }

  function onChange(e) {
    const { field } = e.target.dataset;
    const { value } = e.target;
    if (field === 'status') { filters.status = value; saveUi(); view.shown = PAGE_SIZE; refresh(); }
    else if (field === 'min-ele') { filters.minEle = Number(value) || 0; saveUi(); view.shown = PAGE_SIZE; refresh(); }
    else if (field === 'in-view') {
      filters.inViewOnly = e.target.checked; view.shown = PAGE_SIZE;
      cachedFacets = computeFacets(); renderToolbar(cachedFacets); renderPanel(cachedFacets);
    } else if (field === 'sort') { view.sort = value; view.dir = SORTS[value][1]; view.shown = PAGE_SIZE; renderPanel(); }
    else if (field === 'import') { const file = e.target.files[0]; e.target.value = ''; if (file) file.text().then(importVisited); }
  }

  function mount() {
    if (typeof GM_addStyle === 'function') GM_addStyle(CSS);
    else document.head.appendChild(Object.assign(document.createElement('style'), { textContent: CSS }));
    ['toolbar', 'zoneMenu', 'panel', 'card', 'toast'].forEach((n) => {
      const cls = n === 'zoneMenu' ? 'frp-zone-menu' : `frp-${n}`;
      const el = createNode(n, cls);
      if (n !== 'toast') {
        if (n !== 'zoneMenu') makeDraggable(n);
        el.addEventListener('click', (e) => { const t = e.target.closest('[data-action]'); if (t) ACTIONS[t.dataset.action](t.dataset.id); });
        el.addEventListener('change', onChange);
      }
    });
    nodes.panel.addEventListener('input', onInput);

    document.addEventListener('click', (e) => {
      if (zoneMenuOpen && !nodes.zoneMenu.contains(e.target) && !e.target.closest('[data-action="toggle-zone-menu"]')) {
        zoneMenuOpen = false; renderZoneMenu(); renderToolbar();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (zoneMenuOpen) { zoneMenuOpen = false; renderZoneMenu(); renderToolbar(); }
        else if (selectedId) { hoveredId = null; select(null); }
        else if (panelOpen) { panelOpen = false; renderToolbar(); renderPanel(); }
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
    else {
      if (showCemeteries) loadZonesCemeteries();
      if (showStores) loadStores();
    }
  }

  loadSavedPoints().then(() => {
    watchMap();
    setInterval(watchMap, 1000);
  });
})();
