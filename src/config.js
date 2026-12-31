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