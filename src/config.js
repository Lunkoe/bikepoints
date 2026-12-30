const KEYS = { data: 'france1000_data_v1', done: 'france1000_visited_v1', ui: 'frbe_poi_ui_v6', legacyUi: 'frbe_poi_ui_v5' };
const IDB_NAME = 'france_poi_db_v1';
const IDB_STORE = 'cache';
const PAGE_SIZE = 100;
const WIKIDATA_CONCURRENCY = 3;
const CEMETERIES_TTL_MS = 30 * 24 * 3600 * 1000;

const SPARQL_URL = 'https://query.wikidata.org/sparql';
const CEMETERIES_URL = 'https://raw.githubusercontent.com/Lunkoe/bikepoints/main/cemeteries-data.json';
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
  lidl:       ['Lidl', '#0050AA', 1, null],
  leclerc:    ['E.Leclerc', '#E65100', 1, null]
};

const CATEGORIES = Object.fromEntries(Object.entries(CAT_DEFS).map(([k, [label, color, priority, where, hasEle, tail]]) => [
  k, { label, color, priority, query: where === 'MONUMENT' ? MONUMENT_QUERY : where ? buildQuery(where, hasEle, tail) : null }
]));
const STORE_CATS = new Set(['lidl', 'leclerc']);
const SCENIC_CAT_KEYS = Object.keys(CATEGORIES).filter((k) => !STORE_CATS.has(k));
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