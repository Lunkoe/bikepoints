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