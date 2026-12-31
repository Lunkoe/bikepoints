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