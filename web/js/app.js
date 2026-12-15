/* Page logic: routing, the zoomable Columns view with its toolbar and panels, tooltips, the map, the Data table and exports. */
{
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const C = StratChart, esc = C.esc;
  const VIEWS = ['columns', 'data', 'sources'];
  const PAD = 14;   // space above and below the time axis, px
  const store = {
    get: k => { try { return JSON.parse(localStorage.getItem('ga-strat-' + k)); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem('ga-strat-' + k, JSON.stringify(v)); } catch (e) { /* not available */ } }
  };
  let D = null, G = null, lastSeen = null, panel = null, mapIso = null, mapSub = null;
  // display choices: lithology as flat colour (default) or pattern; MFS lines all hidden until switched on
  const disp = Object.assign({lith: 'flat', mfs: []}, store.get('display') || {});
  const mfsOn = new Set(disp.mfs);
  let selSub = null;
  const saveDisp = () => { disp.mfs = [...mfsOn]; store.set('display', disp); };
  const opts = () => ({lith: disp.lith, mfsOn, selSub, sel: ed.on ? ed.sel : null});
  const saved = store.get('view3') || {};   // view3: opens on the whole chart until you change it
  const state = {young: 0, old: null, isos: null, k: null, at: null};
  Object.assign(state, saved);

  const fmt = n => n == null ? '' : (+n).toFixed(n < 10 ? 2 : 1).replace(/\.?0+$/, '');
  const stageAt = ma => {
    const s = D.stages.find(t => ma <= t.base_ma && ma >= t.top_ma) || D.epochs.find(t => ma <= t.base_ma && ma >= t.top_ma);
    return s ? s.name : '';
  };
  const QUAL = {bracketed: 'Bracketed by two or more MFS', 'one-mfs': 'Tied to one MFS', estimated: 'Estimated from stages', uncertain: 'Uncertain'};
  const PRES = {1: 'Plate-wide', 2: 'Sub-regional', 3: 'Local'};
  const phone = () => matchMedia('(max-width: 760px)').matches;
  const spec = () => phone() ? C.SPEC.compact : C.SPEC.screen;

  // icons
  const ICON = {countries: 'globe', range: 'hourglass', compare: 'columns-3', all: 'maximize-2', in: 'zoom-in', out: 'zoom-out', map: 'map', legend: 'list', export: 'download',
    mfs: 'waves', lith: 'palette', edit: 'pencil'};
  $$('#toolbar .tool').forEach(b => { b.innerHTML = icon(ICON[b.dataset.tool || b.dataset.act], 20); });
  $$('[data-icon]').forEach(e => { e.innerHTML = icon(e.dataset.icon, 16); });
  $('#pclose').innerHTML = icon('x', 18);

  /* ---------- routing ---------- */
  function route() {
    const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'columns';
    VIEWS.forEach(n => { $('#v-' + n).hidden = n !== v; });
    document.body.classList.toggle('cols', v === 'columns');
    $$('.tabs a').forEach(a => { if (a.getAttribute('href') === '#' + v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    hideTip();
    if (!D) return;
    if (v === 'columns') draw(true);
    if (v === 'data') renderTable();
  }
  window.addEventListener('hashchange', route);

  /* ---------- the zoomable chart ---------- */
  const vp = $('#vp');
  const avail = () => Math.max(160, vp.clientHeight - (G ? G.headH : 60) - 2 * PAD);
  const kFit = () => avail() / Math.max(0.2, state.old - state.young);
  const kMax = () => Math.max(kFit(), Math.min(400, 60000 / Math.max(0.2, state.old - state.young)));
  const clampK = k => Math.min(kMax(), Math.max(kFit(), k));
  const maAt = py => state.young + (vp.scrollTop + py - G.headH - PAD) / state.k;  // py: px from the top of the viewport

  function svgWrap(w, h, inner, defs) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Arial, Helvetica, sans-serif">${defs || ''}${inner}</svg>`;
  }

  // columns fit the screen width when the whole age range is in view and widen as you zoom in, up to their normal width
  function fitSpec() {
    const sp = spec(), c = sp.col;
    const axisW = c.era + c.per + c.epo + c.stg + c.ma + c.apm + c.mfs;
    const nSub = Math.max(1, state.isos.reduce((n, iso) => n + C.subsOf(D, iso).length, 0));
    const fitSub = Math.max(1, (vp.clientWidth - axisW - 1) / nSub);
    const ratio = G && state.k ? Math.max(1, state.k / kFit()) : 1;
    return Object.assign({}, sp, {subMin: Math.min(sp.subMin, fitSub * ratio)});
  }
  // keep the same columns in the middle of the screen when the column width changes
  function keepX(fn) {
    const w0 = G ? G.bodyW : 0, mid = vp.scrollLeft + (vp.clientWidth - (G ? G.axisW : 0)) / 2;
    fn();
    if (w0 && G && G.bodyW !== w0) vp.scrollLeft = Math.max(0, mid * G.bodyW / w0 - (vp.clientWidth - G.axisW) / 2);
  }

  function render() {
    const sp = fitSpec();
    const view = {young: state.young, old: state.old, isos: state.isos, k: state.k, width: vp.clientWidth - 1};
    G = C.geom(D, view, sp);
    const H = G.plotH + 2 * PAD;
    $('#grid').style.gridTemplateColumns = `${G.axisW}px ${Math.ceil(G.bodyW)}px`;
    $('#grid').style.gridTemplateRows = `${G.headH}px ${Math.ceil(H)}px`;
    $('#corner').innerHTML = svgWrap(G.axisW, G.headH, C.axisHead(sp, G));
    $('#heads').innerHTML = svgWrap(Math.ceil(G.bodyW), G.headH, C.colHead(D, sp, G, true, opts()));
    renderAxis();
    const b = C.body(D, sp, G, 'c', opts());
    lastSeen = b.seen;
    $('#body').innerHTML = svgWrap(Math.ceil(G.bodyW), Math.ceil(H), `<g transform="translate(0 ${PAD})">${b.svg}</g><g id="edl" transform="translate(0 ${PAD})"></g>`,
      disp.lith === 'pattern' ? StratPatterns.defs('c', D.lithologies, sp.pat) : '');
    drawHandles();
  }
  // redraw in place after a display change, keeping the scroll position
  function redraw() {
    if (!G) return;
    const top = vp.scrollTop, left = vp.scrollLeft;
    render(); vp.scrollTop = top; vp.scrollLeft = left; renderAxis(); syncTools();
    if (panel === 'legend' || panel === 'edit') refreshPanel();
  }

  // the time scale is redrawn while scrolling so long eras, periods and megasequences keep their names on screen
  function renderAxis() {
    if (!G) return;
    const H = Math.ceil(G.plotH + 2 * PAD);
    const win = {y0: vp.scrollTop - PAD, y1: vp.scrollTop + vp.clientHeight - G.headH - PAD};
    $('#axis').innerHTML = svgWrap(G.axisW, H, `<rect width="${G.axisW}" height="${H}" fill="#FFFFFF"/><g transform="translate(0 ${PAD})">${C.axisBody(D, spec(), G, win, opts())}</g>`);
  }
  let araf = 0;
  const axisSoon = () => { if (!araf) araf = requestAnimationFrame(() => { araf = 0; renderAxis(); }); };

  function zoomTo(k, py) {
    if (!G || !state.isos.length) return;
    py = py == null ? vp.clientHeight / 2 : py;
    const ma = maAt(py);
    state.k = clampK(k);
    keepX(render);
    vp.scrollTop = (ma - state.young) * state.k + G.headH + PAD - py;
    renderAxis(); syncZoom(); readout(); save();
  }
  let raf = 0, pendK = null, pendY = null;
  function zoomSoon(k, py) {
    pendK = k; pendY = py;
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; zoomTo(pendK, pendY); });
  }
  // fit an interval into the view and scroll to it
  function fitInterval(top, base, smooth) {
    state.k = clampK(avail() / Math.max(0.05, base - top));
    keepX(render);
    const y = (top - state.young) * state.k;
    vp.scrollTo({top: Math.max(0, y), behavior: smooth ? 'smooth' : 'auto'});
    syncZoom(); readout(); save();
  }

  function draw(keepScroll) {
    if (!D || $('#v-columns').hidden) return;
    hideTip();
    $('#empty').hidden = state.isos.length > 0;
    $('#grid').hidden = !state.isos.length;
    syncTools();
    if (!state.isos.length) { G = null; readout(); refreshPanel(); return; }
    const at = keepScroll && G ? maAt(G.headH + PAD) : state.at;
    if (!G) { G = C.geom(D, {young: state.young, old: state.old, isos: state.isos, k: 1, width: vp.clientWidth - 1}, fitSpec()); }
    if (state.fitTo) { const f = state.fitTo; state.fitTo = null; fitInterval(f[0], f[1], false); refreshPanel(); return; }
    state.k = clampK(state.k || kFit());
    render();
    if (at != null) vp.scrollTop = (at - state.young) * state.k;
    renderAxis(); syncZoom(); readout(); save(); refreshPanel();
  }
  function save() {
    if (G && state.isos.length) state.at = maAt(G.headH + PAD);
    store.set('view3', {young: state.young, old: state.old, isos: state.isos, k: state.k, at: state.at});
  }
  function visible() {
    if (!G) return null;
    const top = Math.max(state.young, maAt(G.headH + PAD)), base = Math.min(state.old, maAt(vp.clientHeight));
    return {young: +top.toFixed(1), old: +Math.max(top + 0.1, base).toFixed(1)};
  }
  function readout() {
    const v = visible();
    $('#readout').textContent = v ? `${fmt(v.young)}–${fmt(v.old)} Ma in view · ${state.isos.length} ${state.isos.length === 1 ? 'country' : 'countries'}` : '';
  }
  // zoom slider on a log scale between the fitted view and the closest zoom
  function syncZoom() {
    const a = Math.log(kFit()), b = Math.log(kMax());
    $('#zoom').value = b - a < 1e-6 ? 0 : Math.round((Math.log(state.k) - a) / (b - a) * 1000);
  }
  $('#zoom').addEventListener('input', e => {
    const a = Math.log(kFit()), b = Math.log(kMax());
    zoomSoon(Math.exp(a + (b - a) * e.target.value / 1000));
  });

  let st = 0;
  vp.addEventListener('scroll', () => {
    if (!pinned) hideTip();
    axisSoon();
    clearTimeout(st); st = setTimeout(() => { readout(); save(); if (panel === 'export' || panel === 'legend') refreshPanel(); }, 120);
  }, {passive: true});
  // Ctrl or Cmd and the wheel, and trackpad pinch, zoom; the plain wheel scrolls
  vp.addEventListener('wheel', e => {
    if (!(e.ctrlKey || e.metaKey) || !G) return;
    e.preventDefault();
    const r = vp.getBoundingClientRect();
    const dy = Math.max(-50, Math.min(50, e.deltaMode ? e.deltaY * 16 : e.deltaY));
    zoomSoon(clampK((pendK && raf ? pendK : state.k) * Math.exp(-dy * 0.01)), e.clientY - r.top);
  }, {passive: false});
  // two-finger pinch on touch screens
  let pinch = null;
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  vp.addEventListener('touchstart', e => {
    if (e.touches.length === 2 && G) {
      const r = vp.getBoundingClientRect();
      pinch = {d: dist(e.touches), k: state.k, y: (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top};
    }
  }, {passive: true});
  vp.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    zoomSoon(clampK(pinch.k * dist(e.touches) / pinch.d), pinch.y);
  }, {passive: false});
  vp.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });
  // Safari trackpad gestures
  let g0 = null;
  vp.addEventListener('gesturestart', e => { e.preventDefault(); g0 = state.k; });
  vp.addEventListener('gesturechange', e => { e.preventDefault(); if (g0) zoomSoon(clampK(g0 * e.scale), e.clientY - vp.getBoundingClientRect().top); });
  vp.addEventListener('keydown', e => {
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomTo(state.k * 1.4); }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomTo(state.k / 1.4); }
  });
  let rt = 0;
  new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => draw(true), 120); }).observe(vp);

  /* ---------- toolbar and panels ---------- */
  function syncTools() {
    $$('#toolbar [data-tool]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tool === panel)));
    const m = $('#toolbar [data-act="mfs"]');
    if (m) { m.setAttribute('aria-pressed', String(mfsOn.size > 0)); m.dataset.tip = mfsOn.size ? 'Hide all MFS lines' : 'Show all MFS lines'; }
    const l = $('#toolbar [data-act="lith"]');
    if (l) { l.setAttribute('aria-pressed', String(disp.lith === 'pattern')); l.dataset.tip = disp.lith === 'pattern' ? 'Lithology as flat colour' : 'Lithology as patterns'; }
  }
  function toggleAllMfs() {
    if (mfsOn.size) mfsOn.clear(); else D.mfs.forEach(m => mfsOn.add(m.code));
    saveDisp(); redraw();
  }
  function setLith(mode) { disp.lith = mode; saveDisp(); redraw(); }
  $('#toolbar').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tool) return openPanel(panel === b.dataset.tool ? null : b.dataset.tool);
    if (b.dataset.act === 'all') { state.young = 0; state.old = D.oldest; state.isos = D.countries.map(c => c.iso3); state.k = null; state.at = 0; G = null; draw(false); }
    if (b.dataset.act === 'in') zoomTo(state.k * 1.5);
    if (b.dataset.act === 'out') zoomTo(state.k / 1.5);
    if (b.dataset.act === 'mfs') toggleAllMfs();
    if (b.dataset.act === 'lith') setLith(disp.lith === 'pattern' ? 'flat' : 'pattern');
  });
  $('#pclose').addEventListener('click', () => openPanel(null));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (pinned) hideTip(); else if (panel) openPanel(null); } });

  const TITLES = {countries: 'Countries', range: 'Age range', compare: 'Compare countries', map: 'Map', legend: 'Legend', export: 'Export a figure', edit: 'Edit contacts'};
  function openPanel(name) {
    const wasEdit = ed.on;
    panel = name;
    ed.on = name === 'edit';
    if (!ed.on) ed.sel = null;
    if (wasEdit !== ed.on && G) redraw();
    $('#panel').hidden = !name;
    syncTools();
    if (name) { $('#ptitle').textContent = TITLES[name]; refreshPanel(); }
  }
  function refreshPanel() {
    if (!panel) return;
    const P = {countries: pCountries, range: pRange, compare: pCompare, map: pMap, legend: pLegend, export: pExport, edit: pEdit}[panel];
    $('#pbody').innerHTML = P();
  }
  const area = iso => (D.colLoc[iso] || {}).area_name || '';

  function pCountries() {
    return '<p class="note">Pick a country to show its column alone.</p><ul class="list">' + D.countries.map(c =>
      `<li><button type="button" data-one="${c.iso3}"${state.isos.length === 1 && state.isos[0] === c.iso3 ? ' class="on"' : ''}><b>${esc(c.name)}</b><small>${esc(area(c.iso3))}</small></button></li>`).join('') + '</ul>';
  }
  function presets() {
    const o = [['Whole record', 0, D.oldest]];
    D.eras.filter(e => e.top_ma < D.oldest).forEach(e => o.push([e.name, e.top_ma, Math.min(e.base_ma, D.oldest)]));
    const per = D.periods.filter(p => p.top_ma < D.oldest).map(p => [p.name, p.top_ma, Math.min(p.base_ma, D.oldest)]);
    const ms = D.tms.map(t => [t.code, t.top_ma, t.base_ma, t.plate_setting]);
    return {o, per, ms};
  }
  function pRange() {
    const {o, per, ms} = presets();
    const pill = p => `<button type="button" class="pill" data-rng="${p[1]},${p[2]}" aria-pressed="${Math.abs(p[1] - state.young) < 1e-6 && Math.abs(p[2] - state.old) < 1e-6}"${p[3] ? ` title="${esc(p[3])}"` : ''}>${esc(p[0])}</button>`;
    return `<div class="grp"><h3>Eras</h3><div class="pills">${o.map(pill).join('')}</div></div>` +
      `<div class="grp"><h3>Periods</h3><div class="pills">${per.map(pill).join('')}</div></div>` +
      `<div class="grp"><h3>Megasequences</h3><div class="pills">${ms.map(pill).join('')}</div></div>` +
      `<div class="grp"><h3>Your own ages (Ma)</h3><div class="fields"><label>Youngest<input id="ry" type="number" min="0" max="1000" step="0.1" inputmode="decimal" value="${fmt(state.young)}"></label>` +
      `<label>Oldest<input id="ro" type="number" min="0" max="1000" step="0.1" inputmode="decimal" value="${fmt(state.old)}"></label></div>` +
      '<div class="row" style="margin-top:10px"><button type="button" class="btn primary" id="rapply">Apply</button></div></div>';
  }
  function pCompare() {
    return '<p class="note">Tick two or more countries to compare them side by side.</p><ul class="list">' + D.countries.map(c =>
      `<li><label><input type="checkbox" value="${c.iso3}"${state.isos.includes(c.iso3) ? ' checked' : ''}><b>${esc(c.name)}</b><small>${esc(area(c.iso3))}</small></label></li>`).join('') +
      '</ul><div class="row"><button type="button" class="btn primary" id="capply">Compare</button><button type="button" class="btn" id="cnone">Clear</button></div><p class="msg" id="cmsg"></p>';
  }
  function pMap() {
    const iso = mapIso || state.isos[0] || 'SAU';
    const c = D.country[iso], loc = D.colLoc[iso];
    const covered = c.covered_by_source !== 'no';
    const subs = D.subs[iso] || [];
    const pick = subs.length > 1 ? subs.find(x => x.sub_order === mapSub) : null;
    let cap;
    if (!covered) cap = '<br>The source gives no column for this country.';
    else if (pick) cap = ` <span class="badge">approximate area</span><br><b>${esc(pick.name)}</b>. ${esc(pick.basis || '')}.`;
    else if (subs.length > 1) cap = `<br>The column is split into ${subs.length} areas. Pick one on the map, below or in the chart heading.`;
    else cap = loc ? ` <span class="badge">approximate area</span><br>${esc(loc.area_name)}. ${esc(loc.basis || '')}.` : '';
    const pills = subs.length > 1 ? '<div class="pills" style="margin-top:10px">' + subs.map(x =>
      `<button type="button" class="pill" data-msub="${x.sub_order}" aria-pressed="${pick ? pick.sub_order === x.sub_order : false}">${esc(x.name)}</button>`).join('') + '</div>' : '';
    return `<div class="mapbox">${StratMap.render(iso, pick ? pick.sub_order : null)}</div><div class="mapcap"><b>${esc(c.name)}</b>${cap}</div>${pills}` +
      '<p class="note">Click a country on the map or a column heading to switch. Outlines from Natural Earth (public domain).</p>';
  }
  function pickSub(iso, order) {
    mapIso = iso; mapSub = order; selSub = order ? iso + '|' + order : null;
    if (G) $('#heads').innerHTML = svgWrap(Math.ceil(G.bodyW), G.headH, C.colHead(D, spec(), G, true, opts()));
  }
  function pLegend() {
    const seg = '<div class="grp"><h3>Lithology</h3><div class="seg sm" role="radiogroup" aria-label="Lithology display">' +
      [['flat', 'Flat colour'], ['pattern', 'Pattern']].map(([k, l]) => `<button type="button" role="radio" data-lith="${k}" aria-checked="${disp.lith === k}">${l}</button>`).join('') + '</div></div>' +
      `<div class="grp"><h3>Flooding surfaces</h3><p class="note" style="margin-top:0">${mfsOn.size ? mfsOn.size + ' of ' + D.mfs.length + ' MFS lines shown.' : 'MFS lines are hidden.'} Click a code in the MFS column to show or hide its line.</p>` +
      `<div class="row" style="margin-top:6px"><button type="button" class="btn" data-mfsall="1">${mfsOn.size ? 'Hide all' : 'Show all'}</button></div></div>`;
    if (!lastSeen) return seg + '<p class="note">Nothing in view.</p>';
    const sp = C.SPEC.screen, w = 26, h = 14;
    $('#legdefs').innerHTML = disp.lith === 'pattern' ? StratPatterns.defs('L', D.lithologies, 1) : '';
    const items = C.legendItems(D, lastSeen, sp, 'L', w, h, opts());
    return seg + '<ul class="legend">' + items.map(it => `<li><svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${it.sw}</svg>${esc(it.t)}</li>`).join('') + '</ul>' +
      '<p class="note">The legend lists what the current countries and age range hold. Exports use the same display choices. Hover or tap a unit, gap or flooding surface for details.</p>';
  }
  const ex = {kind: 'pdf', size: 'double'};
  function pExport() {
    const v = visible();
    const pills = (key, opts) => opts.map(([k, l]) => `<button type="button" class="pill" data-${key}="${k}" aria-pressed="${ex[key] === k}">${esc(l)}</button>`).join('');
    return `<p class="note">The figure shows what is in view now: ${v ? fmt(v.young) + '–' + fmt(v.old) + ' Ma' : 'nothing'}, ${state.isos.length} ${state.isos.length === 1 ? 'country' : 'countries'}, on white with the legend and source line. Lithology is drawn as ${disp.lith === 'pattern' ? 'patterns' : 'flat colour'}, with ${mfsOn.size ? mfsOn.size + ' MFS line' + (mfsOn.size === 1 ? '' : 's') : 'no MFS lines'}, as on screen.</p>` +
      `<div class="grp"><h3>Format</h3><div class="pills">${pills('kind', [['svg', 'SVG'], ['png', 'PNG, 300 dpi'], ['pdf', 'PDF']])}</div></div>` +
      `<div class="grp"><h3>Size</h3><div class="pills">${pills('size', Object.entries(StratExport.SIZES).map(([k, s]) => [k, s.label]))}</div></div>` +
      `<div class="row"><button type="button" class="btn primary" id="xgo"${v ? '' : ' disabled'}>${icon('download', 16)}Export</button></div><p class="msg" id="xmsg" role="status"></p>`;
  }

  $('#pbody').addEventListener('click', async e => {
    const t = e.target;
    const one = t.closest('[data-one]');
    if (one) { state.isos = [one.dataset.one]; mapIso = one.dataset.one; draw(true); return; }
    const rng = t.closest('[data-rng]');
    if (rng) { const [a, b] = rng.dataset.rng.split(',').map(Number); setRange(a, b); return; }
    if (t.closest('#rapply')) {
      const a = parseFloat($('#ry').value), b = parseFloat($('#ro').value);
      if (isFinite(a) && isFinite(b) && a !== b) setRange(Math.max(0, Math.min(a, b)), Math.max(a, b));
      return;
    }
    if (t.closest('#capply')) {
      const pick = $$('#pbody input[type=checkbox]:checked').map(i => i.value);
      if (pick.length < 2) { $('#cmsg').textContent = 'Tick at least two countries.'; return; }
      state.isos = D.countries.map(c => c.iso3).filter(i => pick.includes(i)); draw(true); return;
    }
    if (t.closest('#cnone')) { $$('#pbody input[type=checkbox]').forEach(i => { i.checked = false; }); return; }
    const mi = t.closest('[data-iso]');
    if (mi) { pickSub(mi.dataset.iso, null); refreshPanel(); return; }
    const k = t.closest('[data-kind]'), s = t.closest('[data-size]');
    if (k) { ex.kind = k.dataset.kind; refreshPanel(); return; }
    if (s) { ex.size = s.dataset.size; refreshPanel(); return; }
    if (t.closest('#xgo')) doExport(t.closest('#xgo'));
    const lb = t.closest('[data-lith]');
    if (lb) { setLith(lb.dataset.lith); return; }
    if (t.closest('[data-mfsall]')) { toggleAllMfs(); return; }
    const ms = t.closest('[data-msub]');
    if (ms) { pickSub(mapIso, +ms.dataset.msub); refreshPanel(); return; }
    const sb = t.closest('[data-sub]');
    if (sb) { pickSub(mapIso, +sb.dataset.sub); refreshPanel(); return; }
    editClick(t);
  });
  $('#pbody').addEventListener('change', e => editChange(e.target));
  function setRange(a, b) {
    state.young = a; state.old = b; state.k = null; state.at = a; G = null; draw(false);
  }
  async function doExport(btn) {
    const v = visible();
    if (!v) return;
    const base = 'arabian-plate-columns_' + fmt(v.young) + '-' + fmt(v.old) + 'Ma_' + (state.isos.length === D.countries.length ? 'all' : state.isos.join('-'));
    btn.disabled = true;
    $('#xmsg').textContent = 'Preparing the ' + ex.kind.toUpperCase() + ' file…';
    try {
      const r = await StratExport.exportFigure(ex.kind, D, Object.assign({isos: state.isos}, v), ex.size, base, {lith: disp.lith, mfsOn});
      $('#xmsg').textContent = r && r.status === 'declined' ? 'Saving was cancelled.' : 'Saved ' + base + '_' + ex.size + '.' + ex.kind;
    } catch (err) {
      $('#xmsg').textContent = err.message || 'The file could not be made.';
    }
    btn.disabled = false;
  }

  /* ---------- editing corners and contacts ---------- */
  // Edits stay in this browser as change records shaped like the change_history table (one row per changed
  // column, with editor, time and reason). They are applied over the source data on every load, can be
  // undone one step at a time, and export as JSON or CSV for loading into PostgreSQL.
  const ed = {on: false, sel: null, editor: store.get('editor') || '', reason: '', clear: false};
  let edits = store.get('edits') || [], BASE = null, drag = null;
  const clone = x => x == null ? x : JSON.parse(JSON.stringify(x));
  const ROWS = {unit_occurrences: () => D.unit_occurrences, contacts: () => D.contacts};
  const CORNER = {TL: ['x_tl', 'top_left_ma', ['top', 'left']], TR: ['x_tr', 'top_right_ma', ['top', 'right']],
    BR: ['x_br', 'base_right_ma', ['right', 'base']], BL: ['x_bl', 'base_left_ma', ['base', 'left']]};
  const OCC_F = ['x_tl', 'x_tr', 'x_bl', 'x_br', 'top_left_ma', 'top_right_ma', 'base_left_ma', 'base_right_ma'];
  function applyOne(r) {
    const L = ROWS[r.table_name] && ROWS[r.table_name]();
    if (!L) return;
    const i = L.findIndex(x => x.id === r.row_id);
    if (r.column_name === '*') {
      if (r.new_value == null) { if (i >= 0) L.splice(i, 1); } else if (i < 0) L.push(clone(r.new_value)); else L[i] = clone(r.new_value);
    } else if (i >= 0) L[i][r.column_name] = clone(r.new_value);
  }
  function rebuild() {
    D.unit_occurrences = clone(BASE.o); D.contacts = clone(BASE.c);
    edits.forEach(applyOne);
    StratSource.reindexOcc(D);
  }
  function record(list) {
    const at = new Date().toISOString();
    const recs = list.filter(x => JSON.stringify(x.old_value) !== JSON.stringify(x.new_value)).map(x => Object.assign({changed_at: at, editor: ed.editor.trim() || 'anonymous'}, x,
      {reason: ed.reason.trim() || 'Edited in the browser', source: 'Browser edit, approximate'}));
    if (!recs.length) { drawHandles(); return; }
    recs.forEach(applyOne);
    edits = edits.concat(recs); store.set('edits', edits);
    StratSource.reindexOcc(D); redraw();
  }
  // move one corner; a contact that ends at that corner moves with it
  function moveCorner(o, cons, h, x, age) {
    const [xk, ak, sides] = CORNER[h], ox = o[xk], oa = o[ak];
    sides.forEach(sd => {
      const c = cons[sd];
      if (!c || !c.points) return;
      c.points = c.points.map(p => Math.abs(p[0] - ox) < 1e-3 && Math.abs(p[1] - oa) < 1e-3 ? [x, age] : p);
    });
    o[xk] = x; o[ak] = age;
  }
  function commit(o0, o1, c0, c1) {
    const list = OCC_F.map(f => ({table_name: 'unit_occurrences', row_id: o0.id, column_name: f, old_value: o0[f], new_value: o1[f]}));
    Object.keys(c1).forEach(sd => { if (c0[sd]) list.push({table_name: 'contacts', row_id: c0[sd].id, column_name: 'points', old_value: c0[sd].points, new_value: c1[sd].points}); });
    record(list);
  }
  function drawHandles() {
    const g = $('#edl');
    if (!g) return;
    const base = ed.on && ed.sel != null ? D.occById[ed.sel] : null;
    if (!base || !G || !state.isos.includes(base.country_iso3)) { g.innerHTML = ''; return; }
    const o = drag ? drag.tmp : base, cons = drag ? drag.cons : (D.contactOf[o.id] || {});
    const ol = C.outline(G, o, cons), r = phone() ? 9 : 6.5;
    let h = `<path d="${ol.path}" fill="none" stroke="#F1A93B" stroke-width="2.6" stroke-linejoin="round" pointer-events="none"/>`;
    const dot = (k, p, tip) => `<circle data-h="${k}" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${r}" fill="${tip ? '#F1A93B' : '#FFFFFF'}" stroke="#1B1F3C" stroke-width="1.6" style="cursor:move;touch-action:none"><title>Drag to move</title></circle>`;
    ['TL', 'TR', 'BR', 'BL'].forEach(k => { h += dot(k, ol.k[k]); });
    Object.values(cons).filter(c => c.type === 'pinch-out' && c.points && c.points.length === 3).forEach(c =>
      { h += dot('P' + c.side, [ol.k.X(c.points[1][0]), G.yu(c.points[1][1])], true); });
    g.innerHTML = h;
  }
  $('#body').addEventListener('pointerdown', e => {
    const hnd = e.target.closest('[data-h]');
    if (!hnd || !ed.on || ed.sel == null) return;
    e.preventDefault(); e.stopPropagation();
    hideTip();
    const o = D.occById[ed.sel];
    drag = {h: hnd.dataset.h, o, tmp: clone(o), c0: clone(D.contactOf[o.id] || {}), cons: clone(D.contactOf[o.id] || {}), moved: false};
  });
  window.addEventListener('pointermove', e => {
    if (!drag) return;
    e.preventDefault();
    const r = $('#body svg').getBoundingClientRect(), o = drag.tmp;
    const x = +Math.max(0, Math.min(1, (e.clientX - r.left - G.X(o.country_iso3, o.sub_order, 0)) / G.subW)).toFixed(3);
    const age = +Math.max(0, Math.min(D.oldest, state.young + (e.clientY - r.top - PAD) / state.k)).toFixed(2);
    if (drag.h[0] === 'P') drag.cons[drag.h.slice(1)].points[1] = [x, age];
    else moveCorner(o, drag.cons, drag.h, x, age);
    drag.moved = true;
    drawHandles();
  }, {passive: false});
  window.addEventListener('pointerup', () => {
    if (!drag) return;
    const d0 = drag; drag = null;
    if (d0.moved) commit(d0.o, d0.tmp, d0.c0, d0.cons); else drawHandles();
  });

  const TYPES = [['straight', 'Straight'], ['zigzag', 'Interfingering'], ['curved', 'Gradational'], ['pinch-out', 'Pinch-out'], ['unconformity', 'Unconformity']];
  const SIDE_LABEL = {top: 'Top', right: 'Right', base: 'Base', left: 'Left'};
  function pEdit() {
    const who = `<div class="fields"><label>Your name<input id="ename" type="text" value="${esc(ed.editor)}" autocomplete="name"></label>` +
      `<label>Reason<input id="ereason" type="text" value="${esc(ed.reason)}" placeholder="Why this change"></label></div>`;
    const n = edits.length;
    const tools = `<div class="grp" style="margin-top:16px"><h3>Change history in this browser</h3><p class="note" style="margin-top:0">${n ? n + ' change' + (n === 1 ? '' : 's') + ' kept here. They are applied each time the page opens.' : 'No changes yet.'}</p>` +
      `<div class="row" style="margin-top:6px"><button type="button" class="btn" data-ed="undo"${n ? '' : ' disabled'}>${icon('undo-2', 16)}Undo last</button>` +
      `<button type="button" class="btn" data-ed="json"${n ? '' : ' disabled'}>JSON</button><button type="button" class="btn" data-ed="csv"${n ? '' : ' disabled'}>CSV</button>` +
      `<button type="button" class="btn" data-ed="clear"${n ? '' : ' disabled'}>${icon('trash-2', 16)}${ed.clear ? 'Click again to clear' : 'Clear'}</button></div><p class="msg" id="emsg" role="status"></p></div>`;
    const o = ed.sel != null ? D.occById[ed.sel] : null;
    if (!o) return '<p class="note">Click a unit in the chart to select it. Drag its round handles to move a corner: sideways to change how far it reaches across its column area, up or down to change the age.</p>' + who + tools;
    const u = D.unit[o.formation_id], sb = (D.subs[o.country_iso3] || []).find(x => x.sub_order === o.sub_order);
    const cons = D.contactOf[o.id] || {};
    const age = (f, l) => `<label>${l}<input type="number" step="0.1" min="0" inputmode="decimal" data-ef="${f}" value="${fmt(o[f])}"></label>`;
    let sides = '';
    ['top', 'right', 'base', 'left'].forEach(sd => {
      const c = cons[sd], t = c ? c.type : 'straight';
      sides += `<div class="erow"><span>${SIDE_LABEL[sd]}</span><select data-es="${sd}" aria-label="${SIDE_LABEL[sd]} contact">${TYPES.map(([k, l]) => `<option value="${k}"${k === t ? ' selected' : ''}>${l}</option>`).join('')}</select>` +
        (t === 'zigzag' ? `<label>Teeth<input type="number" min="1" max="40" step="1" data-et="${sd}" value="${c.teeth || ''}" placeholder="auto"></label>` : '<span></span>') +
        (t === 'zigzag' || t === 'curved' || t === 'unconformity' ? `<label>Size<input type="number" min="0.01" max="0.3" step="0.01" data-ea="${sd}" value="${c.amplitude != null ? c.amplitude : ''}"></label>` : '<span></span>') + '</div>';
    });
    return `<p class="sel"><b>${esc(u ? u.name : 'Unit')}</b><br><small>${esc(D.country[o.country_iso3].name + (sb && (D.subs[o.country_iso3] || []).length > 1 ? ', ' + sb.name : ''))}${o.piece > 1 ? ', part ' + o.piece : ''}</small></p>` +
      `<div class="grp"><h3>Ages here (Ma)</h3><div class="fields f2">${age('top_left_ma', 'Top, left')}${age('top_right_ma', 'Top, right')}${age('base_left_ma', 'Base, left')}${age('base_right_ma', 'Base, right')}</div></div>` +
      `<div class="grp"><h3>Contacts</h3>${sides}</div>` + who +
      '<div class="row" style="margin-top:10px"><button type="button" class="btn" data-ed="done">Done with this unit</button></div>' + tools;
  }
  function editChange(t) {
    if (!ed.on) return;
    if (t.id === 'ename') { ed.editor = t.value; store.set('editor', ed.editor); return; }
    if (t.id === 'ereason') { ed.reason = t.value; return; }
    const o = ed.sel != null ? D.occById[ed.sel] : null;
    if (!o) return;
    if (t.dataset.ef) {
      const v = parseFloat(t.value);
      if (!isFinite(v)) return;
      const f = t.dataset.ef, h = Object.keys(CORNER).find(k => CORNER[k][1] === f);
      const o1 = clone(o), c0 = clone(D.contactOf[o.id] || {}), c1 = clone(c0);
      moveCorner(o1, c1, h, o1[CORNER[h][0]], +v.toFixed(2));
      return commit(o, o1, c0, c1);
    }
    if (t.dataset.es) return setType(o, t.dataset.es, t.value);
    const sd = t.dataset.et || t.dataset.ea, c = (D.contactOf[o.id] || {})[sd];
    if (!c) return;
    const col = t.dataset.et ? 'teeth' : 'amplitude', v = t.value === '' ? null : parseFloat(t.value);
    record([{table_name: 'contacts', row_id: c.id, column_name: col, old_value: c[col] == null ? null : c[col], new_value: v == null || !isFinite(v) ? null : (col === 'teeth' ? Math.round(v) : v)}]);
  }
  // default points for a contact on one side, from the unit's corners (x across the column area, age)
  function sidePoints(o, sd, type) {
    const P = {top: [[o.x_tl, o.top_left_ma], [o.x_tr, o.top_right_ma]], right: [[o.x_tr, o.top_right_ma], [o.x_br, o.base_right_ma]],
      base: [[o.x_br, o.base_right_ma], [o.x_bl, o.base_left_ma]], left: [[o.x_bl, o.base_left_ma], [o.x_tl, o.top_left_ma]]}[sd];
    if (type !== 'pinch-out') return P;
    const mx = (P[0][0] + P[1][0]) / 2, ma = (P[0][1] + P[1][1]) / 2, th = Math.abs(o.base_left_ma - o.top_left_ma);
    const tip = sd === 'right' ? [Math.min(1, mx + 0.2), ma] : sd === 'left' ? [Math.max(0, mx - 0.2), ma] : [mx, sd === 'top' ? ma - th * 0.2 : ma + th * 0.2];
    return [P[0], tip.map(v => +v.toFixed(3)), P[1]];
  }
  function setType(o, sd, type) {
    const c = (D.contactOf[o.id] || {})[sd];
    const amp = {zigzag: 0.12, curved: 0.1, unconformity: 0.05}[type];
    if (!c) {
      if (type === 'straight') return;
      const id = Math.max(0, ...D.contacts.map(x => +x.id || 0), ...BASE.c.map(x => +x.id || 0)) + 1;
      const row = {id, occurrence_id: o.id, side: sd, type, points: sidePoints(o, sd, type), teeth: type === 'zigzag' ? 5 : null, amplitude: amp == null ? null : amp,
        neighbour_occurrence_id: null, approximate: true, basis: 'Drawn in the browser', source: 'Browser edit', source_pages: ''};
      return record([{table_name: 'contacts', row_id: id, column_name: '*', old_value: null, new_value: row}]);
    }
    const list = [{table_name: 'contacts', row_id: c.id, column_name: 'type', old_value: c.type, new_value: type}];
    const wasPinch = c.type === 'pinch-out', isPinch = type === 'pinch-out';
    if (wasPinch !== isPinch) list.push({table_name: 'contacts', row_id: c.id, column_name: 'points', old_value: c.points, new_value: sidePoints(o, sd, type)});
    if (amp != null && c.amplitude == null) list.push({table_name: 'contacts', row_id: c.id, column_name: 'amplitude', old_value: null, new_value: amp});
    record(list);
  }
  async function editClick(t) {
    const b = t.closest('[data-ed]');
    if (!b || !ed.on) return;
    const a = b.dataset.ed, msg = m => { const e = $('#emsg'); if (e) e.textContent = m; };
    if (a === 'done') { ed.sel = null; redraw(); return; }
    if (a === 'undo') {
      if (!edits.length) return;
      const last = edits[edits.length - 1].changed_at;
      edits = edits.filter(r => r.changed_at !== last); store.set('edits', edits);
      rebuild(); redraw(); return;
    }
    if (a === 'clear') {
      if (!ed.clear) { ed.clear = true; refreshPanel(); setTimeout(() => { ed.clear = false; if (panel === 'edit') refreshPanel(); }, 4000); return; }
      ed.clear = false; edits = []; store.set('edits', edits); rebuild(); redraw(); return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    try {
      let r;
      if (a === 'json') {
        r = await StratExport.save('geoscience-arabia_edits_' + stamp + '.json', new Blob([JSON.stringify({table: 'change_history', records: edits}, null, 1)], {type: 'application/json'}));
      } else {
        const cols = ['changed_at', 'editor', 'table_name', 'row_id', 'column_name', 'old_value', 'new_value', 'reason', 'source'];
        const cell = v => { const s0 = v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v); return /[",\n]/.test(s0) ? '"' + s0.replace(/"/g, '""') + '"' : s0; };
        const csv = [cols.join(',')].concat(edits.map(e => cols.map(c => cell(c === 'old_value' || c === 'new_value' ? (e[c] == null ? null : JSON.stringify(e[c])) : e[c])).join(','))).join('\n');
        r = await StratExport.save('geoscience-arabia_edits_' + stamp + '.csv', new Blob([csv], {type: 'text/csv'}));
      }
      msg(r && r.status === 'declined' ? 'Saving was cancelled.' : 'Saved ' + edits.length + ' changes.');
    } catch (err) { msg(err.message || 'The file could not be saved.'); }
  }

  /* ---------- tooltips ---------- */
  const tip = $('#tip');
  let pinned = false;
  function hideTip() { tip.hidden = true; pinned = false; tip.classList.remove('pinned'); }
  function row(k, v) { return v ? `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>` : ''; }
  function rowH(k, html) { return html ? `<dt>${esc(k)}</dt><dd>${html}</dd>` : ''; }
  const pills = a => a.length ? `<span class="pills">${a.map(x => `<span class="pill">${esc(x)}</span>`).join('')}</span>` : '';
  const sw = c => `<span class="sw" style="background:${esc(c)}"></span>`;
  // one popup layout: header (chip, title, subtitle), optional age band, labelled rows, optional footer with a "+" to submit new information
  let addCtx = null;
  function card({title, sub, chip, age, ageNote, rows, add}) {
    if (add) addCtx = {title, sub: sub || '', ...add};
    return `<div class="th">${chip ? `<span class="chip" style="background:${esc(chip)}"></span>` : ''}<div><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div></div>` +
      (age ? `<div class="age"><strong>${esc(age)}</strong>${ageNote ? `<span>${esc(ageNote)}</span>` : ''}</div>` : '') +
      (rows ? `<dl>${rows}</dl>` : '') +
      (add ? `<div class="tf"><button class="add" type="button" title="Submit new information" aria-label="Submit new information">${icon('plus', 16)}</button></div>` : '');
  }
  // references as Author (year) or Author et al. (year), each linked to its DOI where one is known;
  // the book comes first, with its pages, as Sharland et al. (2001, p. 103, 295)
  const doiUrl = d => 'https://doi.org/' + encodeURI(d);
  const ref1 = (b, label) => { label = label || b.short_citation;
    return b.doi ? `<a href="${esc(doiUrl(b.doi))}" target="_blank" rel="noopener">${esc(label)}</a>` : esc(label); };
  const srcRef = pg => {
    const b = D.bibliography.find(x => x.list === 'source');
    if (!b) return '';
    const p = String(pg || '').split(';').map(x => x.trim()).filter(Boolean).join(', ');
    return ref1(b, p ? b.short_citation.replace(/\)$/, `, p. ${p})`) : b.short_citation);
  };
  const cites = (r, pg) => {
    const rest = r || [], head = srcRef(pg);
    const shown = rest.slice(0, 8).map(b => ref1(b));
    return [head].concat(shown).filter(Boolean).join('; ') + (rest.length > 8 ? `; and ${rest.length - 8} more` : '');
  };
  const ages = (b, t) => `${fmt(b)}–${fmt(t)} Ma`;
  const CT = {zigzag: 'interfingering', curved: 'gradational', 'pinch-out': 'pinch-out', unconformity: 'unconformity'};
  function describe(key, occId) {
    const t = key[0], id = key.slice(1);
    if (t === 'u') {
      const u = D.unit[id];
      if (!u) return '';
      const L = D.lith, lp = L[u.lith_primary], ls = u.lith_secondary ? L[u.lith_secondary] : null;
      const o = occId != null ? D.occById[occId] : null;
      const subs = o ? (D.subs[o.country_iso3] || []) : [];
      const sb = o ? subs.find(x => x.sub_order === o.sub_order) : null;
      const sub = [D.country[u.country_iso3].name, sb && subs.length > 1 ? sb.name : u.region].filter(Boolean).join(' · ');
      let here = '', cons = [];
      if (o) {
        cons = Object.values(D.contactOf[o.id] || {}).filter(c => c.type !== 'straight').map(c => c.side + ' ' + (CT[c.type] || c.type));
        if (o.top_left_ma !== o.top_right_ma || o.base_left_ma !== o.base_right_ma)
          here = `Base ${fmt(o.base_left_ma)} to ${fmt(o.base_right_ma)}, top ${fmt(o.top_left_ma)} to ${fmt(o.top_right_ma)} Ma, left to right`;
      }
      const lith = `<div>${sw(lp.flat_colour || lp.colour)}${esc(lp.name)}</div>` + (ls ? `<div>${sw(ls.flat_colour || ls.colour)}${esc(ls.name)} <span style="color:var(--muted)">(secondary)</span></div>` : '');
      return card({title: u.name, sub, chip: lp.flat_colour || lp.colour,
        age: ages(u.base_ma, u.top_ma), ageNote: `${stageAt(u.base_ma - 0.001)} to ${stageAt(u.top_ma + 0.001)}`,
        rows: rowH('Lithology', lith) + row('In this area', here) + rowH('Megasequence', u.tms ? pills([u.tms]) : '') +
          rowH('MFS', pills(u.mfs)) + row('Members', u.members.join(', ')) +
          row('Contacts', cons.length ? cons.join(', ') + ' (approximate)' : '') + row('Age basis', QUAL[u.age_quality]) + rowH('References', cites(u.refs, u.source_pages)),
        add: {kind: 'Formation', id: u.id}});
    }
    if (t === 'h') {
      const h = D.hiatuses.find(x => String(x.id) === id);
      if (!h) return '';
      return card({title: h.kind === 'not-compiled' ? 'Not compiled' : h.name, sub: D.country[h.country_iso3].name,
        age: ages(h.base_ma, h.top_ma), ageNote: 'missing interval',
        rows: row('Type', h.kind === 'unconformity' ? 'Unconformity with hiatus' : h.kind === 'gap' ? 'No unit compiled for this interval' : 'Younger record not compiled yet') +
          rowH('Megasequence', h.tms ? pills([h.tms]) : '') + row('Note', h.note)});
    }
    if (t === 'm' || t === 'o' || t === 'M') {
      const [code, iso] = id.split('|');
      const m = D.mfsByCode[code];
      if (!m) return '';
      const occ = D.mfs_occurrences.filter(o => o.mfs_code === code && o.status !== 'absent');
      let extra;
      if (iso) {
        const here = occ.filter(o => o.country_iso3 === iso);
        extra = row('Found in', here.map(o => (o.formation_id && D.unit[o.formation_id] ? D.unit[o.formation_id].name : o.area_label || 'unnamed unit') + (o.position ? ' (' + o.position + ')' : '') + (o.status === 'uncertain' ? ', uncertain' : '')).join('; '));
      } else {
        extra = row('Identified in', [...new Set(occ.map(o => D.country[o.country_iso3].name))].join(', '));
      }
      if (t === 'M') extra += row('Line', mfsOn.has(code) ? 'Shown. Click the code to hide it' : 'Hidden. Click the code to show it');
      return card({title: 'MFS ' + m.code, sub: iso ? D.country[iso].name : PRES[m.preservation], chip: StratChart.MFS_STYLE[m.preservation].colour,
        age: fmt(m.age_ma) + ' Ma', ageNote: m.age_text,
        rows: rowH('Megasequence', m.tms ? pills([m.tms]) : '') + (iso ? row('Preservation', PRES[m.preservation]) : '') + extra + rowH('Reference', srcRef(m.source_page)),
        add: {kind: 'MFS', id: m.code}});
    }
    if (t === 'a') {
      const a = D.tms.find(x => x.code === id);
      if (!a) return '';
      return card({title: 'Megasequence ' + a.code, sub: a.plate_setting, age: ages(a.base_ma, a.top_ma), ageNote: a.start_age_text,
        rows: row('Initiated by', a.initiating_event) + rowH('Reference', srcRef(a.source_page)),
        add: {kind: 'Megasequence', id: a.code}});
    }
    if (t === 'c' || t === 'n') {
      const c = D.country[id], loc = D.colLoc[id];
      if (!c) return '';
      return card({title: c.name, sub: c.covered_by_source === 'no' ? 'Not covered by the source' : (loc ? loc.area_name : '') + ' (approximate)',
        rows: row('Map', 'Click the heading to see it on the map')});
    }
    if (t === 's') {
      const [iso, ord] = id.split('|');
      const sb = (D.subs[iso] || []).find(x => x.sub_order === +ord);
      if (!sb) return '';
      const many = (D.subs[iso] || []).length > 1;
      return card({title: D.country[iso].name + (many ? ': ' + sb.name : ''),
        sub: D.country[iso].covered_by_source === 'no' ? 'Not covered by the source' : (many ? sb.basis : (D.colLoc[iso] || {}).area_name) + ' (approximate)',
        rows: row('Map', 'Click to see it on the map')});
    }
    if (t === 't') {
      const s = D.time_scale.find(x => String(x.id) === id);
      if (!s) return '';
      return card({title: s.name, sub: s.rank.charAt(0).toUpperCase() + s.rank.slice(1), chip: s.colour, age: ages(s.base_ma, s.top_ma),
        rows: row('Zoom', 'Click to fit it in view')});
    }
    return '';
  }
  function place(x, y) {
    const r = tip.getBoundingClientRect();
    let left = x + 14, top = y + 14;
    if (left + r.width > innerWidth - 8) left = Math.max(8, x - r.width - 14);
    if (top + r.height > innerHeight - 8) top = Math.max(8, y - r.height - 14);
    tip.style.left = left + 'px'; tip.style.top = top + 'px';
  }
  function show(key, x, y, pin, occId) {
    addCtx = null;
    const html = describe(key, occId);
    if (!html) return hideTip();
    tip.innerHTML = (pin ? `<button class="x" type="button" aria-label="Close">${icon('x', 14)}</button>` : '') + html;
    tip.hidden = false;
    pinned = !!pin;
    tip.classList.toggle('pinned', pinned);
    place(x, y);
  }
  /* "+" in a popup: a short form that opens a prefilled issue in the public repository for review; nothing is stored here */
  const ISSUES = 'https://github.com/geosciencearabia/strata/issues/new';
  const ADD_TYPES = ['Age', 'Lithology', 'Reference', 'Correction'];
  function addForm() {
    const c = addCtx;
    if (!c) return;
    tip.innerHTML = `<button class="x" type="button" aria-label="Close">${icon('x', 14)}</button>` +
      `<form class="addf"><div class="th"><div><b>Submit new information</b><small>${esc(c.title)}${c.sub ? ' · ' + esc(c.sub) : ''}</small></div></div>` +
      `<label>Type<select name="type">${ADD_TYPES.map(t => `<option>${t}</option>`).join('')}</select></label>` +
      `<label>Note<textarea name="note" rows="4" required placeholder="What should change or be added"></textarea></label>` +
      `<label>DOI or citation<input name="ref" type="text" placeholder="10.xxxx/... or Author (year)"></label>` +
      `<p>Opens a GitHub issue for review. A GitHub account is needed.</p>` +
      `<div class="fb"><button type="button" class="btn back">Back</button><button type="submit" class="btn primary">Submit</button></div></form>`;
    tip.querySelector('textarea').focus();
  }
  function issueUrl(c, type, note, ref) {
    const title = `[${type}] ${c.title}${c.sub ? ' (' + c.sub.replace(/ · /g, ', ') + ')' : ''}`;
    const body = [`**${c.kind}:** ${c.title} (id ${c.id})`, c.sub ? `**Country and area:** ${c.sub}` : '', `**Type:** ${type}`, '',
      `**Note:**`, note, '', `**DOI or citation:** ${ref || 'none given'}`].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
    return `${ISSUES}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}&labels=${encodeURIComponent(type.toLowerCase())}`;
  }
  let backKey = null;
  tip.addEventListener('click', e => {
    if (e.target.closest('.x')) return hideTip();
    if (e.target.closest('.add')) return addForm();
    if (e.target.closest('.back') && backKey) { const r = tip.getBoundingClientRect(); show(backKey[0], r.left - 14, r.top - 14, true, backKey[1]); }
  });
  tip.addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target, c = addCtx;
    if (!c) return;
    window.open(issueUrl(c, f.elements['type'].value, f.elements['note'].value.trim(), f.elements['ref'].value.trim()), '_blank', 'noopener');
    hideTip();
  });
  const grid = $('#grid');
  grid.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || pinned) return;
    const g = e.target.closest('[data-k]');
    if (!g) return hideTip();
    if (drag) return;
    show(g.dataset.k, e.clientX, e.clientY, false, g.dataset.o);
  });
  grid.addEventListener('pointerleave', () => { if (!pinned) hideTip(); });
  grid.addEventListener('click', e => {
    const g = e.target.closest('[data-k]');
    if (!g) return hideTip();
    const k = g.dataset.k;
    if (k[0] === 't') {
      const t = D.time_scale.find(x => String(x.id) === k.slice(1));
      if (t) { hideTip(); fitInterval(Math.max(t.top_ma, state.young), Math.min(t.base_ma, state.old), true); }
      return;
    }
    if (k[0] === 'a') {
      const t = D.tms.find(x => x.code === k.slice(1));
      if (t) { hideTip(); fitInterval(Math.max(t.top_ma, state.young), Math.min(t.base_ma, state.old), true); }
      return;
    }
    if (k[0] === 'c') { hideTip(); pickSub(k.slice(1), null); openPanel('map'); return; }
    if (k[0] === 's') { const [iso, ord] = k.slice(1).split('|'); hideTip(); pickSub(iso, (D.subs[iso] || []).length > 1 ? +ord : null); openPanel('map'); return; }
    if (k[0] === 'M') { const code = k.slice(1); if (mfsOn.has(code)) mfsOn.delete(code); else mfsOn.add(code); saveDisp(); hideTip(); redraw(); return; }
    if (ed.on && k[0] === 'u' && g.dataset.o) { hideTip(); ed.sel = +g.dataset.o; redraw(); return; }
    backKey = [k, g.dataset.o];
    show(k, e.clientX, e.clientY, true, g.dataset.o);
  });

  /* ---------- data table ---------- */
  const TABS = {
    formations: {label: 'Formations', file: 'formations.csv',
      cols: [['Country', u => D.country[u.country_iso3].name], ['Name', u => u.name], ['Rank', u => u.rank], ['Base Ma', u => u.base_ma, 1], ['Top Ma', u => u.top_ma, 1],
        ['Lithology', u => D.lith[u.lith_primary].name + (u.lith_secondary ? ', ' + D.lith[u.lith_secondary].name : ''), 0, u => D.lith[u.lith_primary].flat_colour || D.lith[u.lith_primary].colour],
        ['MFS', u => u.mfs.join(', ')], ['Members', u => u.members.join(', ')], ['Age basis', u => QUAL[u.age_quality]], ['Region', u => u.region], ['Pages', u => String(u.source_pages || '').split(';').join(', ')]],
      rows: () => D.formations},
    mfs: {label: 'Flooding surfaces', file: 'mfs.csv',
      cols: [['Code', m => m.code], ['Age Ma', m => m.age_ma, 1], ['Age', m => m.age_text], ['Megasequence', m => m.tms], ['Preservation', m => PRES[m.preservation]],
        ['Countries', m => [...new Set(D.mfs_occurrences.filter(o => o.mfs_code === m.code && o.status !== 'absent').map(o => o.country_iso3))].join(', ')], ['Page', m => m.source_page]],
      rows: () => D.mfs, country: (m, iso) => D.mfs_occurrences.some(o => o.mfs_code === m.code && o.country_iso3 === iso && o.status !== 'absent')},
    hiatuses: {label: 'Gaps and unconformities', file: 'hiatuses.csv',
      cols: [['Country', h => D.country[h.country_iso3].name], ['Name', h => h.kind === 'not-compiled' ? 'Not compiled' : h.name], ['Type', h => h.kind], ['Base Ma', h => h.base_ma, 1], ['Top Ma', h => h.top_ma, 1], ['Megasequence', h => h.tms]],
      rows: () => D.hiatuses},
    megasequences: {label: 'Megasequences', file: 'megasequences.csv',
      cols: [['Code', t => t.code], ['Setting', t => t.plate_setting], ['Base Ma', t => t.base_ma, 1], ['Top Ma', t => t.top_ma, 1], ['Starts', t => t.start_age_text], ['Initiated by', t => t.initiating_event], ['Page', t => t.source_page]],
      rows: () => D.tms, country: () => true},
    columns: {label: 'Column areas', file: 'column_locations.csv',
      cols: [['Order', c => c.column_order, 1], ['Country', c => D.country[c.iso3].name], ['Area', c => c.area_name], ['Basis', c => c.basis], ['Approximate', c => String(c.approximate) === 'true' ? 'yes' : 'no'], ['Covered by source', c => D.country[c.iso3].covered_by_source === 'no' ? 'no' : 'yes']],
      rows: () => D.column_locations.slice().sort((a, b) => a.column_order - b.column_order), country: (c, iso) => c.iso3 === iso},
    subcols: {label: 'Sub-columns', file: 'sub_columns.csv',
      cols: [['Country', c => D.country[c.iso3].name], ['Order', c => c.sub_order, 1], ['Code', c => c.code], ['Area', c => c.name], ['Basis', c => c.basis], ['Approximate', c => c.approximate === false ? 'no' : 'yes']],
      rows: () => D.sub_columns, country: (c, iso) => c.iso3 === iso},
    occurrences: {label: 'Unit placements', file: 'unit_occurrences.csv',
      cols: [['Country', o => D.country[o.country_iso3].name], ['Area', o => subName(o)], ['Unit', o => (D.unit[o.formation_id] || {}).name], ['Part', o => o.piece, 1],
        ['x left', o => o.x_tl, 1], ['x right', o => o.x_tr, 1], ['Top left Ma', o => o.top_left_ma, 1], ['Top right Ma', o => o.top_right_ma, 1], ['Base left Ma', o => o.base_left_ma, 1], ['Base right Ma', o => o.base_right_ma, 1],
        ['Approximate', o => o.approximate === false ? 'no' : 'yes'], ['Basis', o => o.basis]],
      rows: () => D.unit_occurrences},
    contacts: {label: 'Contacts', file: 'contacts.csv',
      cols: [['Country', c => occCountry(c)], ['Unit', c => occUnit(c)], ['Side', c => c.side], ['Type', c => c.type], ['Teeth', c => c.teeth, 1], ['Size', c => c.amplitude, 1],
        ['Next to', c => c.neighbour_occurrence_id && D.occById[c.neighbour_occurrence_id] ? (D.unit[D.occById[c.neighbour_occurrence_id].formation_id] || {}).name : ''], ['Basis', c => c.basis], ['Pages', c => c.source_pages]],
      rows: () => D.contacts, country: (c, iso) => D.occById[c.occurrence_id] && D.occById[c.occurrence_id].country_iso3 === iso},
    links: {label: 'Lateral links', file: 'lateral_links.csv',
      cols: [['Country', l => D.country[l.country_iso3].name], ['From', l => (D.unit[l.from_formation_id] || {}).name], ['Relation', l => l.relation.replace(/-/g, ' ')], ['To', l => (D.unit[l.to_formation_id] || {}).name],
        ['Contact', l => l.contact_type], ['Note', l => l.note], ['Pages', l => l.source_pages]],
      rows: () => D.lateral_links},
    history: {label: 'Change history', file: 'change_history.csv',
      cols: [['When', r => String(r.changed_at || '').replace('T', ' ').slice(0, 16)], ['Editor', r => r.editor], ['Table', r => r.table_name], ['Row', r => r.row_id, 1], ['Column', r => r.column_name === '*' ? 'whole row' : r.column_name],
        ['Old', r => r.old_value == null ? '' : JSON.stringify(r.old_value)], ['New', r => r.new_value == null ? '' : JSON.stringify(r.new_value)], ['Reason', r => r.reason], ['Kept', r => r.source && /Browser/.test(r.source) ? 'this browser' : 'database']],
      rows: () => (D.change_history || []).concat(edits), country: () => true},
    lithologies: {label: 'Lithology key', file: 'lithologies.csv',
      cols: [['Code', l => l.code], ['Name', l => l.name, 0, l => l.flat_colour || l.colour], ['Flat colour', l => l.flat_colour], ['Pattern colour', l => l.colour], ['Pattern', l => l.pattern_description]],
      rows: () => D.lithologies, country: () => true}
  };
  const subName = o => { const sb = (D.subs[o.country_iso3] || []).find(x => x.sub_order === o.sub_order); return sb ? sb.name : ''; };
  const occCountry = c => { const o = D.occById[c.occurrence_id]; return o ? D.country[o.country_iso3].name : ''; };
  const occUnit = c => { const o = D.occById[c.occurrence_id]; return o && D.unit[o.formation_id] ? D.unit[o.formation_id].name + (subName(o) && (D.subs[o.country_iso3] || []).length > 1 ? ' (' + subName(o) + ')' : '') : ''; };
  const ds = Object.assign({tab: 'formations', q: '', iso: '', sort: null, dir: 1}, store.get('data') || {});
  if (!TABS[ds.tab]) ds.tab = 'formations';
  function setupData() {
    $('#tabs').innerHTML = Object.entries(TABS).map(([k, t]) => `<button role="tab" type="button" data-t="${k}">${esc(t.label)}</button>`).join('');
    $('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) { ds.tab = b.dataset.t; ds.sort = null; renderTable(); } });
    $('#dcountry').innerHTML = '<option value="">All countries</option>' + D.countries.map(c => `<option value="${c.iso3}">${esc(c.name)}</option>`).join('');
    $('#q').addEventListener('input', e => { ds.q = e.target.value; renderTable(); });
    $('#dcountry').addEventListener('change', e => { ds.iso = e.target.value; renderTable(); });
    $('#dtable').addEventListener('click', e => {
      const th = e.target.closest('th');
      if (!th) return;
      const i = +th.dataset.i;
      ds.dir = ds.sort === i ? -ds.dir : 1; ds.sort = i;
      renderTable();
    });
    $('#dcsv').addEventListener('click', async () => {
      const t = TABS[ds.tab];
      const rows = currentRows();
      const csv = [t.cols.map(c => c[0])].concat(rows.map(r => t.cols.map(c => c[1](r)))).map(r => r.map(v => {
        const s = v == null ? '' : String(v);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',')).join('\n');
      try {
        const r = await StratExport.save('geoscience-arabia_' + t.file, new Blob([csv], {type: 'text/csv'}));
        $('#dcount').textContent = r.status === 'declined' ? 'Saving was cancelled.' : 'Saved ' + rows.length + ' rows.';
      } catch (err) { $('#dcount').textContent = err.message; }
    });
  }
  function currentRows() {
    const t = TABS[ds.tab];
    const q = ds.q.trim().toLowerCase();
    let rows = t.rows().filter(r => !ds.iso || (t.country ? t.country(r, ds.iso) : r.country_iso3 === ds.iso));
    if (q) rows = rows.filter(r => t.cols.some(c => String(c[1](r) == null ? '' : c[1](r)).toLowerCase().includes(q)));
    if (ds.sort != null && t.cols[ds.sort]) {
      const f = t.cols[ds.sort][1], num = t.cols[ds.sort][2];
      rows = rows.slice().sort((a, b) => num ? (f(a) - f(b)) * ds.dir : String(f(a)).localeCompare(String(f(b))) * ds.dir);
    }
    return rows;
  }
  function renderTable() {
    store.set('data', {tab: ds.tab, iso: ds.iso});
    const t = TABS[ds.tab];
    $$('#tabs [data-t]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.t === ds.tab)));
    $('#q').value = ds.q; $('#dcountry').value = ds.iso;
    const rows = currentRows();
    $('#dcount').textContent = rows.length + ' of ' + t.rows().length + ' rows';
    $('#dtable').innerHTML = '<thead><tr>' + t.cols.map((c, i) => `<th data-i="${i}" scope="col">${esc(c[0])}${ds.sort === i ? (ds.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('') + '</tr></thead><tbody>' +
      rows.map(r => '<tr>' + t.cols.map(c => {
        const v = c[1](r);
        const sw = c[3] ? `<span class="sw" style="background:${esc(c[3](r))}"></span>` : '';
        return `<td${c[2] ? ' class="n"' : ''}>${sw}${esc(c[2] ? fmt(v) : v)}</td>`;
      }).join('') + '</tr>').join('') + '</tbody>';
  }

  /* ---------- bibliography ---------- */
  function renderBib() {
    const B = D.bibliography.slice().sort((a, b) => a.reference.localeCompare(b.reference, 'en', {sensitivity: 'base'}));
    const li = b => `<li id="ref${b.id}">${esc(b.reference)}${b.doi ? ` <a href="${esc(doiUrl(b.doi))}" target="_blank" rel="noopener">doi:${esc(b.doi)}</a>` : ''}</li>`;
    $('#bib-cited').innerHTML = B.filter(b => b.list !== 'other relevant').map(li).join('');
    $('#bib-other').innerHTML = B.filter(b => b.list === 'other relevant').map(li).join('');
    $('#bibnote').textContent = `${B.length.toLocaleString("en")} works, as listed in Sharland et al. (2001). ${D.formation_citations.length.toLocaleString("en")} links tie ${new Set(D.formation_citations.map(c => c.formation_id)).size} units to the works cited for them. ${B.filter(b => b.doi).length} works are linked to their DOI.`;
  }
  $('#tobib').addEventListener('click', e => { e.preventDefault(); $('#bibliography').scrollIntoView({behavior: 'smooth'}); });

  /* ---------- start ---------- */
  StratSource.load().then(d => {
    D = d;
    BASE = {o: clone(d.unit_occurrences), c: clone(d.contacts)};
    if (edits.length) rebuild();
    const s = d.sources[0];
    $('#cite').textContent = s.citation + ' ' + s.publisher + ', ' + s.year + '.';
    renderBib();
    $('#geosrc').textContent = StratMap.source() || 'Natural Earth';
    if (!Array.isArray(state.isos)) state.isos = d.countries.map(c => c.iso3);
    state.isos = d.countries.map(c => c.iso3).filter(i => state.isos.includes(i));
    if (state.old == null || state.old <= state.young) { state.young = 0; state.old = d.oldest; state.k = null; state.at = 0; }
    setupData();
    route();
  }).catch(e => {
    document.querySelector('main').insertAdjacentHTML('afterbegin', `<p class="cite">The data could not be loaded: ${esc(e.message)}</p>`);
  });
}
