// --- État partagé ---
let POINTS = [];
let BY_ID = new Map();
let SCENIC_TOTAL = 0;
let REGIONS = [];
let DEPS = [];
let BE_PROVS = [];
let BE_BORDER = null;
let beBorderSource = '';
let storeZones = new Set();
let savedUpdatedAt = null;
let dataReady = false;

// Cimetières externalisés (hors POINTS pour garder le filtrage ultra léger)
let CEM_PTS = null; // Float32Array [lng, lat, lng, lat, ...]
let cemCacheKey = null;
let cemFiltered = [];
let cemLoadFailed = false;

const visited = loadVisited();
const savedUi = readJson(KEYS.ui, null) || readJson(KEYS.legacyUi, {});
const knownCats = new Set(Array.isArray(savedUi.knownCats) ? savedUi.knownCats : []);
const initCats = Array.isArray(savedUi.activeCats)
  ? [...new Set([...savedUi.activeCats.filter((k) => SCENIC_CAT_KEYS.includes(k)), ...SCENIC_CAT_KEYS.filter((k) => !knownCats.has(k))])]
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
const filters = { status: savedUi.status === 'todo' || savedUi.status === 'done' ? savedUi.status : 'all', search: '', minEle: Number(savedUi.minEle) || 0, inViewOnly: false };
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
let selectedCem = null; // [lng, lat]
let hoveredId = null;
let panelOpen = false;
let zoneMenuOpen = false;
let currentMap = null;
let pKeyDown = false;
let mousePoint = null;
let blockClickUntil = 0;
let cachedFacets = null;

// --- Réseau ---
function httpRequest({ method = 'GET', url, data = null, headers = {}, timeout = 25000 }) {
  return new Promise((resolve, reject) => {
    if (typeof GM_xmlhttpRequest === 'function') {
      GM_xmlhttpRequest({
        method, url, data, headers, timeout,
        onload: (r) => r.status >= 200 && r.status < 300 ? resolve(r.responseText) : reject(Object.assign(new Error(`HTTP ${r.status}`), { status: r.status })),
        onerror: () => reject(new Error('réseau')),
        ontimeout: () => reject(new Error('timeout'))
      });
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    fetch(url, { method, body: data, headers, signal: ctrl.signal })
      .then((r) => { clearTimeout(t); if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status }); return r.text(); })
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
      const json = JSON.parse(await httpRequest({ method: 'POST', url, data: body, headers, timeout: 22000 }));
      if (!Array.isArray(json?.elements)) throw new Error(json?.remark || 'réponse invalide');
      return json;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Overpass indisponible');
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
      if (currentMap) refresh();
    }
  })().finally(() => { boundariesPromise = null; });
  return boundariesPromise;
}

// --- Points & Magasins ---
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

function readBundledStores() {
  const raw = win.FRBE_STORES_DATA || window.FRBE_STORES_DATA;
  if (!Array.isArray(raw) || !raw.length) return [];
  return raw.map(([id, code, name, city, hours, lng, lat]) => {
    const cat = code === 'l' ? 'lidl' : 'leclerc';
    return {
      id: `repo_${id}`, name: name || CATEGORIES[cat].label,
      desc: [CATEGORIES[cat].label + (city ? ` · ${city}` : ''), hours ? `Horaires : ${hours}` : ''].filter(Boolean).join(' — '),
      cat, tags: [cat], country: '', lng: Number(lng), lat: Number(lat), ele: null, sitelinks: 0, image: '', wiki: ''
    };
  });
}

const HAS_BUNDLED_STORES = Boolean((win.FRBE_STORES_DATA || window.FRBE_STORES_DATA)?.length);

function setPoints(list, forceLocate = false) {
  POINTS = list.map((p) => normalizePoint(p, forceLocate)).filter(Boolean);
  BY_ID = new Map(POINTS.map((p) => [p.id, p]));
  SCENIC_TOTAL = POINTS.reduce((n, p) => n + (isPureStore(p) ? 0 : 1), 0);
}

async function saveDataset() {
  savedUpdatedAt = Date.now();
  await idbSet('dataset', { updatedAt: savedUpdatedAt, items: POINTS.map(strip), storeZones: [...storeZones] });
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
  const byId = new Map();
  if (Array.isArray(src?.items) && src.items.length) {
    savedUpdatedAt = src.updatedAt || null;
    storeZones = new Set(Array.isArray(src.storeZones) ? src.storeZones : []);
    src.items.forEach((p) => {
      if (p.cat === 'cemetery' && (!p.tags || p.tags.length === 1)) return;
      if (HAS_BUNDLED_STORES && String(p.id).startsWith('osm_l')) return;
      byId.set(p.id, p);
    });
  }
  if (HAS_BUNDLED_STORES) mergeInto(byId, readBundledStores());
  if (byId.size) setPoints([...byId.values()], false);
  dataReady = true;
  ensureBoundariesInBackground();
  if (showCemeteries) loadCemeteriesLazy();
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
    if (cached?.pts?.length && Date.now() - (cached.cachedAt || 0) < CEMETERIES_TTL_MS) {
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

function getFilteredCemeteries() {
  if (!showCemeteries || !CEM_PTS) return [];
  const zKey = `${[...selectedRegions].sort().join(',')}|${[...selectedSubzones].sort().join(',')}`;
  if (cemCacheKey === zKey) return cemFiltered;
  const focus = activeFocusZones();
  const out = [];
  if (!focus.length) {
    for (let i = 0; i < CEM_PTS.length; i += 2) out.push([CEM_PTS[i], CEM_PTS[i + 1]]);
  } else {
    for (let i = 0; i < CEM_PTS.length; i += 2) {
      const lng = CEM_PTS[i], lat = CEM_PTS[i + 1];
      for (const z of focus) {
        const [w, s, e, n] = z.box;
        if (lng >= w && lng <= e && lat >= s && lat <= n && pointInGeom(lng, lat, z.geom)) {
          out.push([lng, lat]);
          break;
        }
      }
    }
  }
  cemCacheKey = zKey;
  cemFiltered = out;
  return out;
}

const focusZoneKey = (z) => (z.parent ? `s:${z.parent}|${z.name}` : z.name === 'Belgique' ? 'BE' : (BE_PROVS.includes(z) ? `s:Belgique|${z.name}` : `r:${z.name}`));

async function loadStores() {
  if (!showStores || HAS_BUNDLED_STORES || state.storeLoading) return;
  const targets = activeFocusZones().filter((z) => !storeZones.has(focusZoneKey(z))).map((z) => ({ key: focusZoneKey(z), name: z.name, box: z.box }));
  if (!targets.length && !activeFocusZones().length && currentMap?.getBounds) {
    const b = currentMap.getBounds();
    const [s, w, n, e] = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
    if (n - s > 2.5 || e - w > 3.5) return toast('Sélectionnez une zone (ou zoomez) pour Lidl / Leclerc');
    targets.push({ key: null, name: 'la vue', box: [w, s, e, n] });
  }
  if (!targets.length) return;

  state.storeLoading = true;
  const byId = new Map(POINTS.map((p) => [p.id, strip(p)]));
  const before = byId.size;
  let loaded = 0;
  try {
    for (const t of targets) {
      state.loadStatus = `Lidl / Leclerc (${t.name})…`; renderToolbar();
      const [w, s, e, n] = t.box;
      const bb = `${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)}`;
      const nc = '[!"disused"][!"abandoned"][!"end_date"][!"demolished"][!"razed"][!"ruins"]';
      const ql = `[out:json][timeout:25];(nwr["brand:wikidata"="Q151954"]["shop"="supermarket"]${nc}(${bb});nwr["brand:wikidata"="Q1273376"]["shop"="supermarket"]${nc}(${bb});nwr["brand:wikidata"="Q1273376"]["shop"="convenience"]${nc}(${bb}););out center 600;`;
      try {
        const data = await fetchOverpass(ql);
        const rows = (data.elements || []).map((el) => {
          const lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon;
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          const tags = el.tags || {};
          const rawName = String(tags.name || tags.brand || '').trim();
          if (isNonFoodBranch(`${rawName} ${tags.brand || ''}`) || isClosedStore(tags)) return null;
          const cat = tags['brand:wikidata'] === 'Q151954' ? 'lidl' : 'leclerc';
          const city = tags['addr:city'] ? ` · ${tags['addr:city']}` : '';
          const hours = tags.opening_hours ? `Horaires : ${tags.opening_hours}` : '';
          return { id: `osm_${cat}_${el.type}_${el.id}`, name: rawName || CATEGORIES[cat].label, desc: [CATEGORIES[cat].label + city, hours].filter(Boolean).join(' — '), cat, tags: [cat], country: '', lng, lat, ele: null, sitelinks: 0, image: '', wiki: '' };
        }).filter(Boolean);
        mergeInto(byId, rows);
        if (t.key) storeZones.add(t.key);
        loaded++;
      } catch (e) { toast(`Lidl / Leclerc indisponibles (${t.name})`); }
    }
    if (loaded) { setPoints([...byId.values()]); await saveDataset(); toast(`+${byId.size - before} Lidl / E.Leclerc`); }
  } finally { state.storeLoading = false; if (!state.loading) state.loadStatus = ''; refresh(); }
}

// --- Filtrage à facettes ---
function regionsWithSubSet() {
  const set = new Set();
  for (const k of selectedSubzones) { const i = k.indexOf('|'); if (i > 0) set.add(k.slice(0, i)); }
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
  let storeCount = 0, progTotal = 0, progDone = 0;

  for (const p of POINTS) {
    const zOk = matchesZone(p, withSub);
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
  return { catCounts, tierCounts, regionCounts, retained, mapRetained, cemPts, cemCount: cemPts.length, storeCount, progTotal, progDone };
}

function subzonesForRegion(rName) {
  return rName === 'Belgique' ? BE_PROVS : DEPS.filter((d) => d.parent === rName);
}

function activeFocusZones() {
  const withSub = regionsWithSubSet();
  const out = [];
  for (const rName of selectedRegions) {
    if (withSub.has(rName)) subzonesForRegion(rName).forEach((sz) => { if (selectedSubzones.has(`${rName}|${sz.name}`)) out.push(sz); });
    else if (rName === 'Belgique') { if (BE_BORDER) out.push(BE_BORDER); }
    else { const reg = REGIONS.find((x) => x.name === rName); if (reg) out.push(reg); }
  }
  return out;
}

function activeZoneLabel() {
  if (!selectedRegions.size) return 'Zones';
  const names = [], withSub = regionsWithSubSet();
  for (const rName of selectedRegions) {
    if (withSub.has(rName)) { for (const sk of selectedSubzones) if (sk.startsWith(`${rName}|`)) names.push(sk.slice(rName.length + 1).replace(/\s*\(\d+[AB]?\)$/, '')); }
    else names.push(rName);
  }
  return names.length === 1 ? (names[0].length > 18 ? `${names[0].slice(0, 16)}…` : names[0]) : `${names.length} zones`;
}

const countActiveFilters = () => [
  selectedRegions.size > 0, filters.minEle > 0, selectedTiers.size < ALL_TIERS.length,
  activeCats.size < SCENIC_CAT_KEYS.length, filters.status !== 'all', filters.search.trim() !== '', filters.inViewOnly
].filter(Boolean).length;

function activePresetKey() {
  for (const k of QUICK_PRESETS) {
    const [, cats, tiers] = PRESETS[k];
    if (activeCats.size === cats.length && selectedTiers.size === tiers.length && cats.every((c) => activeCats.has(c)) && tiers.every((t) => selectedTiers.has(t))) return k;
  }
  return '';
}