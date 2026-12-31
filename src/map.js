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