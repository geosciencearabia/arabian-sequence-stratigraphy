/* Stratigraphic column chart in a clean figure style: one sans-serif font, a few fixed sizes, a firm grid,
   flat lithology colours (or optional patterns), plain time-scale cells and white gaps.
   Each country column is split into named sub-columns. A unit is drawn in each sub-column it reaches as a
   polygon from four corners (x from 0 to 1 across the sub-column, an age at each corner), so tops and bases
   can slope. A decorated edge (contact) is drawn from its type: zigzag (interfingering), curved (gradational),
   pinch-out (wedge to a point) or unconformity (wavy line). Edges without a contact are straight.
   The same code draws the screen parts (sticky time scale, sticky headers, scrolling body) and the single-SVG
   figure used for exports. Sizes come from a spec: SPEC.screen in px, SPEC.print in pt. */
(function () {
  const NAVY = '#1B1F3C', ORANGE = '#F1A93B', LINE = '#2F3448', SOFT = '#9EA2B0', TEXT = '#14182B';
  const FONT = 'Arial, Helvetica, sans-serif';
  // Okabe-Ito colours, safe for colour-blind readers
  const MFS_STYLE = {
    1: {colour: '#D55E00', label: 'MFS, plate-wide'},
    2: {colour: '#0072B2', label: 'MFS, sub-regional'},
    3: {colour: '#009E73', label: 'MFS, local'}
  };
  const SPEC = {
    screen: {fs: {h: 12.5, sub: 10.5, l: 11, s: 10}, sw: {thin: 0.6, unit: 0.6, frame: 1.3, heavy: 1.6, mfs: 1.2, unc: 1.5}, dash: '5 3',
      col: {era: 22, per: 22, epo: 22, stg: 84, ma: 36, apm: 30, mfs: 42}, subMin: 72, tick: 30, pat: 1},
    compact: {fs: {h: 11.5, sub: 9.5, l: 10, s: 9}, sw: {thin: 0.6, unit: 0.6, frame: 1.2, heavy: 1.5, mfs: 1.1, unc: 1.4}, dash: '4 3',
      col: {era: 15, per: 15, epo: 15, stg: 58, ma: 28, apm: 22, mfs: 34}, subMin: 60, tick: 28, pat: 0.9},
    print: {fs: {h: 7, sub: 5.4, l: 5.6, s: 5.4}, sw: {thin: 0.3, unit: 0.3, frame: 0.65, heavy: 0.8, mfs: 0.6, unc: 0.7}, dash: '3 1.6',
      col: {era: 9, per: 9, epo: 9, stg: 42, ma: 19, apm: 13, mfs: 19}, subMin: 0, tick: 14, pat: 0.5}
  };
  const LOGO = `<g fill="none" stroke="${NAVY}" stroke-width="27" stroke-linecap="round">` +
    '<path d="M33 232 C 100 224 175 190 249 152"/><path d="M441 152 Q 488 190 525 232"/>' +
    '<path d="M10 345 C 120 330 215 266 300 263 C 385 260 462 308 554 345"/>' +
    '<path d="M45 453 C 150 440 278 394 360 390 C 420 387 470 420 535 455"/></g>' +
    `<circle cx="345" cy="112" r="77" fill="${NAVY}"/><circle cx="345" cy="112" r="55" fill="${ORANGE}"/>`;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const f = n => Math.round(n * 100) / 100;
  let ctx = null;
  function tw(text, size, bold) {
    if (ctx === null) {
      try { ctx = document.createElement('canvas').getContext('2d') || false; } catch (e) { ctx = false; }
    }
    if (!ctx) return String(text).length * size * 0.54;
    ctx.font = (bold ? 'bold ' : '') + '100px ' + FONT;
    return ctx.measureText(text).width * size / 100;
  }
  function fit(text, size, maxW, bold) {
    if (tw(text, size, bold) <= maxW) return text;
    let t = text;
    while (t.length > 1 && tw(t + '…', size, bold) > maxW) t = t.slice(0, -1);
    return t.length > 1 ? t + '…' : '';
  }
  function wrap(text, size, maxW, maxLines, bold) {
    const words = String(text || '').split(/\s+/).filter(Boolean), lines = [];
    let cur = '';
    words.forEach(w => {
      const t = cur ? cur + ' ' + w : w;
      if (tw(t, size, bold) <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] += '…'; }
    return lines.map(l => fit(l, size, maxW, bold));
  }
  const SHORT = {ARE: 'UAE', SAU: 'Saudi Arabia', LBN: 'Lebanon'};
  // plain unit names: drop "Formation", shorten "Group"
  const unitName = n => n.replace(/ Formation\b/, '').replace(/ Group\b/, ' Gp').replace(/ Member\b/, ' Mbr');
  const T = (x, y, s, txt, a) => `<text x="${f(x)}" y="${f(y)}" font-size="${s}"${a || ''}>${esc(txt)}</text>`;
  const R = (x, y, w, h, a) => `<rect x="${f(x)}" y="${f(y)}" width="${f(Math.max(0, w))}" height="${f(Math.max(0, h))}"${a || ''}/>`;
  const Ln = (x1, y1, x2, y2, a) => `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"${a || ''}/>`;
  const P = pts => pts.map((p, i) => (i ? 'L' : 'M') + f(p[0]) + ' ' + f(p[1])).join('');
  // a wavy line between two points (unconformity)
  function wavyPts(a, b, amp, step) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    if (L < 1e-6) return [a, b];
    const ux = dx / L, uy = dy / L, nx = uy, ny = -ux;
    const n = Math.max(2, Math.round(L / step)), out = [];
    for (let i = 0; i <= n * 8; i++) {
      const t = i / (n * 8), s = Math.sin(t * n * Math.PI * 2) * amp;
      out.push([a[0] + ux * L * t + nx * s, a[1] + uy * L * t + ny * s]);
    }
    return out;
  }

  /* ---------- geometry ---------- */
  function subsOf(d, iso) { return d.subs[iso] || [{sub_order: 1, name: d.country[iso].name}]; }
  function subLabel(d, iso, s) {
    const subs = subsOf(d, iso);
    if (subs.length === 1) {
      const loc = d.colLoc && d.colLoc[iso];
      return loc ? loc.area_name : s.name;
    }
    return s.name;
  }

  // a country name in its header: full name, then the short name, then a smaller size, then two lines
  function countryLines(d, iso, w, fs) {
    const room = w - 4, nm = d.country[iso].name, alt = SHORT[iso] || nm;
    for (const t of [nm, alt]) if (tw(t, fs.h, true) <= room) return {lines: [t], size: fs.h};
    for (const t of [nm, alt]) { const sz = fs.h * room / tw(t, fs.h, true); if (sz >= fs.h * 0.72) return {lines: [t], size: sz}; }
    const sz = fs.h * 0.8, two = wrap(alt, sz, room, 2, true);
    if (!two.some(l => !l || l.endsWith('…'))) return {lines: two, size: sz};
    // very narrow: the three-letter code, as large as fits
    const sc = Math.min(fs.h, fs.h * room / tw(iso, fs.h, true));
    return {lines: [sc >= fs.h * 0.3 ? iso : ''], size: Math.max(sc, fs.h * 0.3)};
  }

  /* The sub-columns shown for a country. picked: {iso: [sub_order, ...]} for countries showing only some areas */
  function shownSubs(d, iso, picked) {
    const all = subsOf(d, iso), want = picked && picked[iso];
    if (!want || !want.length) return all;
    const L = all.filter(s => want.includes(s.sub_order));
    return L.length ? L : all;
  }
  // a spec with some axis columns hidden (width 0). show: {era, per, epo, stg, apm, mfs} booleans
  function withCols(spec, show) {
    if (!show) return spec;
    const col = Object.assign({}, spec.col);
    ['era', 'per', 'epo', 'stg', 'apm', 'mfs'].forEach(k => { if (show[k] === false) col[k] = 0; });
    return Object.assign({}, spec, {col});
  }
  // a screen spec with all text and the text-bearing columns scaled (text size setting)
  function scaled(spec, f) {
    if (!f || f === 1) return spec;
    const fs = {}, col = {};
    Object.keys(spec.fs).forEach(k => { fs[k] = +(spec.fs[k] * f).toFixed(2); });
    Object.keys(spec.col).forEach(k => { col[k] = Math.round(spec.col[k] * f); });
    return Object.assign({}, spec, {fs, col, subMin: Math.round(spec.subMin * f)});
  }

  /* Geometry for a view. o: {young, old, isos, subs (areas shown, by country), k (units per Ma) or plotH,
     width (available for axis + columns), menus (room for the area menu beside each country name)} */
  function geom(d, o, spec) {
    const young = Math.max(0, Math.min(o.young, o.old)), old = Math.max(o.young, o.old);
    const isos = d.countries.map(c => c.iso3).filter(i => o.isos.includes(i));
    const c = spec.col;
    const axisW = c.era + c.per + c.epo + c.stg + c.ma + c.apm + c.mfs;
    const shown = {}, pos = {};
    isos.forEach(iso => { shown[iso] = shownSubs(d, iso, o.subs); pos[iso] = {}; shown[iso].forEach((s, i) => { pos[iso][s.sub_order] = i; }); });
    const nSub = Math.max(1, isos.reduce((n, iso) => n + shown[iso].length, 0));
    const subW = Math.max(spec.subMin, ((o.width || 1000) - axisW) / nSub);
    const colX = {}, colW = {};
    let x = 0;
    isos.forEach(iso => { colX[iso] = x; colW[iso] = shown[iso].length * subW; x += colW[iso]; });
    const menuW = spec.fs.h * 1.5;
    // the menu needs room beside the country name, so very narrow columns go without it (the Countries panel has the same choice)
    const menu = iso => !!o.menus && subsOf(d, iso).length > 1 && colW[iso] >= menuW * 3;
    const nameW = iso => colW[iso] - (menu(iso) ? menuW : 0);
    const bodyW = x;
    const range = Math.max(0.2, old - young);
    const k = o.plotH ? o.plotH / range : o.k;
    const plotH = range * k;
    const fs = spec.fs;
    // row 1: country names; row 2: sub-column names, read across when they fit, upright otherwise
    let l1 = 1;
    isos.forEach(iso => { if (countryLines(d, iso, nameW(iso), fs).lines.length > 1) l1 = 2; });
    const h1 = fs.h * (l1 === 1 ? 1.75 : 2.9);
    let l2 = 1, upright = false, longest = 0;
    const subNames = subW >= fs.sub * 1.1;
    isos.forEach(iso => shown[iso].forEach(s => {
      const lab = subLabel(d, iso, s), lines = wrap(lab, fs.sub, subW - 6, 3);
      if (lines.some(l => !l || l.endsWith('…'))) upright = true;
      l2 = Math.max(l2, lines.length);
      longest = Math.max(longest, tw(lab, fs.sub));
    }));
    // too narrow for names: a thin row that still marks the sub-columns (names are in the tooltips and the data)
    let h2 = !subNames ? fs.sub * 0.9 : upright ? Math.min(longest + fs.sub * 1.4, fs.sub * 16) : l2 * fs.sub * 1.22 + fs.sub * 0.9;
    // tall enough for the upright time-scale headings
    const headH = Math.max(h1 + h2, tw('PERIOD', fs.s, true) + fs.s * 1.6);
    h2 = headH - h1;
    const xs = {}; let ax = 0;
    ['era', 'per', 'epo', 'stg', 'ma', 'apm', 'mfs'].forEach(key => { xs[key] = ax; ax += c[key]; });
    const yu = ma => (ma - young) * k;
    return {young, old, isos, headH, h1, h2, l1, upright, subNames, axisW, subW, colX, colW, bodyW, plotH, k, xs, menuW, menu, nameW,
      y: ma => (Math.min(old, Math.max(young, ma)) - young) * k, yu,
      subs: iso => shown[iso], shows: (iso, sub) => pos[iso] != null && pos[iso][sub] != null,
      X: (iso, sub, xx) => colX[iso] + (pos[iso][sub] != null ? pos[iso][sub] : sub - 1) * subW + xx * subW,
      inView: (b, t) => b > young + 1e-6 && t < old - 1e-6};
  }

  /* Corner points of an occurrence in drawing units */
  function corners(g, o) {
    const X = xx => g.X(o.country_iso3, o.sub_order, xx);
    return {TL: [X(o.x_tl), g.yu(o.top_left_ma)], TR: [X(o.x_tr), g.yu(o.top_right_ma)],
      BR: [X(o.x_br), g.yu(o.base_right_ma)], BL: [X(o.x_bl), g.yu(o.base_left_ma)], X};
  }
  const SIDES = [['top', 'TL', 'TR', [0, -1]], ['right', 'TR', 'BR', [1, 0]], ['base', 'BR', 'BL', [0, 1]], ['left', 'BL', 'TL', [-1, 0]]];
  const OPP = {top: 'base', base: 'top', left: 'right', right: 'left'};

  /* Points along one side from corner A to corner B (A excluded), with the contact decoration if any */
  function sidePts(g, o, c, A, B, out) {
    if (!c || c.type === 'straight' || c.type === 'unconformity' || !c.points || c.points.length < 2) return [B];
    const X = xx => g.X(o.country_iso3, o.sub_order, xx);
    let pts = c.points.map(p => [X(p[0]), g.yu(p[1])]);
    const d0 = Math.hypot(pts[0][0] - A[0], pts[0][1] - A[1]), d1 = Math.hypot(pts[pts.length - 1][0] - A[0], pts[pts.length - 1][1] - A[1]);
    if (d1 < d0) pts = pts.slice().reverse();
    if (c.type === 'pinch-out') return pts.slice(1, -1).concat([B]);
    const P0 = pts[0], P1 = pts[pts.length - 1];
    const dx = P1[0] - P0[0], dy = P1[1] - P0[1], L = Math.hypot(dx, dy);
    if (L < 1) return [B];
    const ux = dx / L, uy = dy / L;
    let amp = (c.amplitude || (c.type === 'curved' ? 0.1 : 0.12)) * g.subW;
    amp = Math.min(amp, g.subW * 0.3);
    const res = [P0];
    if (c.type === 'zigzag') {
      amp = Math.min(amp, L * 0.6);
      let n = c.teeth || Math.round(L / (amp * 1.4));
      n = Math.max(1, Math.min(n, Math.floor(L / 5), 40));
      for (let i = 0; i < n; i++) {
        const tm = (i + 0.5) / n, te = (i + 1) / n;
        res.push([P0[0] + dx * tm + out[0] * amp, P0[1] + dy * tm + out[1] * amp]);
        res.push([P0[0] + dx * te, P0[1] + dy * te]);
      }
    } else if (c.type === 'curved') {
      const cx = (P0[0] + P1[0]) / 2 + out[0] * amp * 2, cy = (P0[1] + P1[1]) / 2 + out[1] * amp * 2;
      for (let i = 1; i <= 16; i++) {
        const t = i / 16, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, e = t * t;
        res.push([a * P0[0] + b * cx + e * P1[0], a * P0[1] + b * cy + e * P1[1]]);
      }
    }
    void ux; void uy;
    res.push(B);
    return res;
  }

  /* Outline of an occurrence: [{side, pts: [A, ..., B]}] and the fill path */
  function outline(g, o, cons) {
    const k = corners(g, o), sides = [];
    let path = 'M' + f(k.TL[0]) + ' ' + f(k.TL[1]);
    SIDES.forEach(([side, a, b, out]) => {
      const pts = sidePts(g, o, cons && cons[side], k[a], k[b], out);
      sides.push({side, pts: [k[a]].concat(pts), c: cons && cons[side]});
      path += pts.map(p => 'L' + f(p[0]) + ' ' + f(p[1])).join('');
    });
    return {path: path + 'Z', sides, k};
  }

  /* ---------- axis ---------- */
  function axisHead(spec, g) {
    const c = spec.col, fs = spec.fs.s, base = g.headH - 3;
    const rot = (key, label) => !c[key] ? '' : `<text transform="translate(${f(g.xs[key] + c[key] / 2 + fs * 0.35)} ${f(base)}) rotate(-90)" font-size="${fs}" font-weight="bold">${label}</text>`;
    return `<g fill="${NAVY}">${rot('era', 'ERA')}${rot('per', 'PERIOD')}${rot('epo', 'EPOCH')}` +
      (c.stg ? T(g.xs.stg + 3, base, fs, 'AGE (STAGE)', ' font-weight="bold"') : '') + rot('ma', 'Ma') + rot('apm', 'APM') + rot('mfs', 'MFS') + '</g>' +
      ['per', 'epo', 'stg', 'ma', 'apm', 'mfs'].filter(key => g.xs[key] > 0 && (c[key] || key === 'ma')).map(key => Ln(g.xs[key], 0, g.xs[key], g.headH, ` stroke="${LINE}" stroke-width="${spec.sw.thin}"`)).join('') +
      Ln(0, g.headH - 0.5, g.axisW, g.headH - 0.5, ` stroke="${NAVY}" stroke-width="${spec.sw.frame}"`);
  }

  /* Era, period, epoch, stage, Ma, megasequences and MFS codes as plain cells.
     win: the part of the plot on screen, {y0, y1}; long cells keep their names in that part.
     opts.mfsOn: codes whose lines are shown (they read in colour here; the rest in grey). */
  function axisBody(d, spec, g, win, opts) {
    opts = opts || {};
    const on = opts.mfsOn || new Set();
    const c = spec.col, fs = spec.fs, sw = spec.sw, out = [];
    const part = (y1, y2) => {
      if (!win) return [y1, y2 - y1];
      const a = Math.max(y1, win.y0), b = Math.min(y2, win.y1);
      return b - a > fs.s * 3 ? [a, b - a] : [y1, y2 - y1];
    };
    out.push(R(0, 0, g.axisW, g.plotH, ' fill="#FFFFFF"'));
    const cells = (rank, key) => !c[key] ? null : d.time_scale.filter(t => t.rank === rank && g.inView(t.base_ma, t.top_ma)).forEach(t => {
      const x = g.xs[key], w = c[key], ry1 = g.y(t.top_ma), ry2 = g.y(t.base_ma), [y1, h] = part(ry1, ry2);
      const name = t.name.toUpperCase();
      let lab = '';
      if (rank === 'stage') {
        if (h >= fs.s + 1.5) {
          const sz = Math.max(fs.s * 0.82, Math.min(fs.s, fs.s * (w - 5) / tw(name, fs.s)));
          lab = T(x + 3, y1 + h / 2 + sz * 0.35, f(sz), fit(name, sz, w - 5), ` fill="${TEXT}"`);
        }
      } else {
        let nm = name;
        if (tw(nm, fs.s) > h - 4) nm = nm.replace(/^(EARLY|MIDDLE|LATE) .*/, '$1');
        if (tw(nm, fs.s) > h - 4) nm = nm.length > 3 && h > tw(nm.slice(0, 3) + '.', fs.s) + 4 ? nm.slice(0, 3) + '.' : '';
        if (nm) lab = `<text transform="translate(${f(x + w / 2 + fs.s * 0.35)} ${f(y1 + h / 2)}) rotate(-90)" text-anchor="middle" font-size="${fs.s}" fill="${TEXT}">${esc(nm)}</text>`;
      }
      out.push(`<g data-k="t${t.id}" style="cursor:pointer">${R(x, ry1, w, ry2 - ry1, ` fill="#FFFFFF" stroke="${LINE}" stroke-width="${sw.thin}"`)}${lab}</g>`);
    });
    cells('era', 'era'); cells('period', 'per'); cells('epoch', 'epo'); cells('stage', 'stg');
    // heavier era and period boundaries across the time scale
    d.time_scale.filter(t => (t.rank === 'era' || t.rank === 'period') && t.top_ma > g.young && t.top_ma < g.old).forEach(t =>
      out.push(Ln(t.rank === 'era' ? 0 : g.xs.per, g.y(t.top_ma), g.xs.ma, g.y(t.top_ma), ` stroke="${NAVY}" stroke-width="${t.rank === 'era' ? sw.heavy : sw.frame}"`)));
    // Ma: ages only at boundaries, the most important first, never overlapping
    const xm = g.xs.ma, placed = [], gap = fs.s * 1.15;
    const ranks = ['era', 'period', 'epoch', 'stage'];
    const cand = [];
    ranks.forEach((r, ri) => d.time_scale.filter(t => t.rank === r).forEach(t => [t.top_ma, t.base_ma].forEach(m => {
      if (m >= g.young - 1e-6 && m <= g.old + 1e-6) cand.push({m, ri});
    })));
    cand.sort((a, b) => a.ri - b.ri || a.m - b.m);
    // ages at era, period and epoch boundaries; stage ages only when the view holds too few of those
    const take = maxRi => cand.filter(c => c.ri <= maxRi).forEach(({m, ri}) => {
      const yy = g.y(m);
      if (placed.some(p => Math.abs(p.y - yy) < gap || Math.abs(p.m - m) < 1e-6)) return;
      placed.push({y: yy, m, ri});
    });
    take(2);
    const lo = win ? Math.max(1, win.y0) : 1, hi = win ? Math.min(g.plotH - 1, win.y1) : g.plotH - 1;
    if (placed.filter(p => p.y > lo && p.y < hi).length < 3) take(3);
    placed.forEach(({y: yy, m, ri}) => {
      const ty = Math.min(g.plotH - 1.5, Math.max(fs.s * 0.85, yy + fs.s * 0.35));
      out.push(Ln(xm, yy, xm + c.ma * 0.18, yy, ` stroke="${NAVY}" stroke-width="${ri < 2 ? sw.frame : sw.thin}"`) +
        T(xm + c.ma * 0.24, ty, fs.s, +m.toFixed(2), ` fill="${TEXT}"${ri === 0 ? ' font-weight="bold"' : ''}`));
    });
    // APM megasequences with heavy boundaries
    const xa = g.xs.apm;
    if (c.apm) d.tms.filter(t => g.inView(t.base_ma, t.top_ma)).forEach(t => {
      const ry1 = g.y(t.top_ma), ry2 = g.y(t.base_ma), [y1, h] = part(ry1, ry2);
      const lab = h > tw(t.code, fs.s) + 4 ? `<text transform="translate(${f(xa + c.apm / 2 + fs.s * 0.35)} ${f(y1 + h / 2)}) rotate(-90)" text-anchor="middle" font-size="${fs.s}" font-weight="bold" fill="${NAVY}">${esc(t.code)}</text>` : '';
      out.push(`<g data-k="a${t.code}" style="cursor:pointer">${R(xa, ry1, c.apm, ry2 - ry1, ' fill="#FFFFFF"')}${lab}</g>`);
    });
    if (c.apm) d.tms.forEach(t => { if (t.top_ma > g.young && t.top_ma < g.old) out.push(Ln(xa, g.y(t.top_ma), xa + c.apm, g.y(t.top_ma), ` stroke="${NAVY}" stroke-width="${sw.heavy}"`)); });
    // MFS codes: every code can be switched on or off here; plate-wide ones are placed first
    const xf = g.xs.mfs, used = [];
    if (c.mfs) d.mfs.filter(m => m.age_ma >= g.young && m.age_ma <= g.old).sort((a, b) => a.preservation - b.preservation || a.age_ma - b.age_ma).forEach(m => {
      const yy = g.y(m.age_ma), isOn = on.has(m.code);
      const col = isOn ? MFS_STYLE[m.preservation].colour : '#B4B7C2';
      const tick = Ln(xf, yy, xf + c.mfs * 0.16, yy, ` stroke="${col}" stroke-width="${isOn ? sw.mfs * 1.3 : sw.thin}"`);
      if (used.some(p => Math.abs(p - yy) < fs.s + 1)) { out.push(tick); return; }
      used.push(yy);
      const tx = xf + c.mfs * 0.2, tw0 = tw(m.code, fs.s, isOn);
      out.push(`<g data-k="M${m.code}" style="cursor:pointer">${R(xf, yy - fs.s * 0.62, c.mfs, fs.s * 1.24, ' fill="#FFFFFF" fill-opacity="0"')}${tick}` +
        T(tx, yy + fs.s * 0.35, fs.s, m.code, ` fill="${isOn ? col : '#8C90A0'}"${isOn ? ' font-weight="bold"' : ''}`) +
        (isOn ? Ln(tx, yy + fs.s * 0.62, tx + tw0, yy + fs.s * 0.62, ` stroke="${col}" stroke-width="${sw.thin}"`) : '') + '</g>');
    });
    // column rules and frame
    ['per', 'epo', 'stg', 'ma', 'apm', 'mfs'].filter(key => g.xs[key] > 0 && (c[key] || key === 'ma')).forEach(key => out.push(Ln(g.xs[key], 0, g.xs[key], g.plotH, ` stroke="${LINE}" stroke-width="${sw.thin}"`)));
    out.push(Ln(g.axisW - sw.frame / 2, 0, g.axisW - sw.frame / 2, g.plotH, ` stroke="${NAVY}" stroke-width="${sw.frame}"`));
    return out.join('');
  }

  /* ---------- headers: country above, sub-columns below ---------- */
  function colHead(d, spec, g, clickable, opts) {
    opts = opts || {};
    const fs = spec.fs, sw = spec.sw, out = [];
    out.push(R(0, 0, g.bodyW, g.headH, ' fill="#FFFFFF"'));
    g.isos.forEach(iso => {
      const x = g.colX[iso], w = g.colW[iso], c = d.country[iso], cx = x + w / 2;
      const menu = clickable && g.menu(iso), nw = menu ? g.nameW(iso) : w, ncx = x + nw / 2;
      const {lines, size} = countryLines(d, iso, nw, fs);
      let s = '';
      const y0 = g.h1 / 2 - (lines.length - 1) * size * 0.55 + size * 0.36;
      lines.forEach((l, i) => { s += T(menu ? ncx : cx, y0 + i * size * 1.1, f(size), l, ` text-anchor="middle" font-weight="bold" fill="${NAVY}"`); });
      out.push(`<g data-k="c${iso}"${clickable ? ' style="cursor:pointer"' : ''}><title>${esc(c.name)}</title>${R(x, 0, nw, g.h1, ' fill="#FFFFFF" class="hc"')}${s}</g>`);
      if (menu) {
        // a small menu button: which areas of the country to show (filled when only some are shown)
        const some = g.subs(iso).length < subsOf(d, iso).length, bx = x + w - g.menuW, a = fs.h * 0.3, my = g.h1 / 2;
        out.push(`<g data-k="r${iso}" style="cursor:pointer"><title>Areas of ${esc(c.name)} to show</title>${R(bx, 0, g.menuW, g.h1, ' fill="#FFFFFF" class="hr"')}` +
          (some ? `<circle cx="${f(bx + g.menuW / 2)}" cy="${f(my)}" r="${f(fs.h * 0.62)}" fill="${ORANGE}"/>` : '') +
          `<path d="M${f(bx + g.menuW / 2 - a)} ${f(my - a * 0.45)}l${f(a)} ${f(a)}l${f(a)} ${f(-a)}" fill="none" stroke="${NAVY}" stroke-width="${f(sw.frame)}" stroke-linecap="round" stroke-linejoin="round"/></g>`);
      }
      g.subs(iso).forEach((sb, si) => {
        const sx = g.X(iso, sb.sub_order, 0), lab = subLabel(d, iso, sb), sel = opts.selSub === iso + '|' + sb.sub_order;
        let t = '';
        if (!g.subNames) t = '';
        else if (g.upright) {
          t = `<text transform="translate(${f(sx + g.subW / 2 + fs.sub * 0.35)} ${f(g.headH - 4)}) rotate(-90)" font-size="${fs.sub}" fill="${TEXT}">${esc(fit(lab, fs.sub, g.h2 - 7))}</text>`;
        } else {
          const ls = wrap(lab, fs.sub, g.subW - 6, 3);
          const yt = g.h1 + g.h2 / 2 - (ls.length - 1) * fs.sub * 0.61 + fs.sub * 0.36;
          ls.forEach((l, i) => { t += T(sx + g.subW / 2, yt + i * fs.sub * 1.22, fs.sub, l, ` text-anchor="middle" fill="${TEXT}"`); });
        }
        out.push(`<g data-k="s${iso}|${sb.sub_order}"${clickable ? ' style="cursor:pointer"' : ''}><title>${esc(c.name + ': ' + lab)}</title>` +
          R(sx, g.h1, g.subW, g.h2, ` fill="${sel ? '#FCE9C8' : '#FFFFFF'}" class="hs"`) + t + '</g>');
        if (si > 0) out.push(Ln(sx, g.h1, sx, g.headH, ` stroke="${LINE}" stroke-width="${sw.thin}"`));
      });
      out.push(Ln(x, g.h1, x + w, g.h1, ` stroke="${LINE}" stroke-width="${sw.thin}"`));
    });
    g.isos.forEach((iso, i) => { if (i) out.push(Ln(g.colX[iso], 0, g.colX[iso], g.headH, ` stroke="${NAVY}" stroke-width="${sw.frame}"`)); });
    out.push(Ln(0, g.headH - sw.frame / 2, g.bodyW, g.headH - sw.frame / 2, ` stroke="${NAVY}" stroke-width="${sw.frame}"`));
    return out.join('');
  }

  /* ---------- body ---------- */
  // intervals [a, b] minus a list of intervals
  function subtract(a, b, cuts) {
    let segs = [[a, b]];
    cuts.forEach(([c0, c1]) => {
      const lo = Math.min(c0, c1), hi = Math.max(c0, c1);
      segs = segs.flatMap(([s0, s1]) => {
        if (hi <= s0 + 1e-9 || lo >= s1 - 1e-9) return [[s0, s1]];
        const r = [];
        if (lo > s0 + 1e-9) r.push([s0, lo]);
        if (hi < s1 - 1e-9) r.push([hi, s1]);
        return r;
      });
    });
    return segs.filter(([s0, s1]) => s1 - s0 > 1e-6);
  }
  const near = (a, b) => Math.abs(a - b) < 1e-6;

  /* The parts of each straight side that need a line: shared edges between pieces of the same unit, and
     the neighbour's side under a decorated contact, are left out. Returns {side: [[t0, t1], ...]} where t
     is global x across the country (top, base) or age (left, right). */
  function strokeParts(d, o, list, byNeighbour) {
    const gx = (q, xx) => q.sub_order - 1 + xx;
    const res = {};
    SIDES.forEach(([side]) => {
      const horiz = side === 'top' || side === 'base';
      // a and b follow the direction the outline is drawn: top TL to TR, right TR to BR, base BR to BL, left BL to TL
      const a = horiz ? gx(o, side === 'top' ? o.x_tl : o.x_br) : (side === 'left' ? o.base_left_ma : o.top_right_ma);
      const b = horiz ? gx(o, side === 'top' ? o.x_tr : o.x_bl) : (side === 'left' ? o.top_left_ma : o.base_right_ma);
      const cuts = [];
      list.forEach(q => {
        if (q === o || q.formation_id !== o.formation_id) return;
        if (side === 'top' && near(o.top_left_ma, o.top_right_ma) && near(q.base_left_ma, o.top_left_ma) && near(q.base_right_ma, o.top_left_ma) && q.sub_order === o.sub_order)
          cuts.push([gx(q, q.x_bl), gx(q, q.x_br)]);
        if (side === 'base' && near(o.base_left_ma, o.base_right_ma) && near(q.top_left_ma, o.base_left_ma) && near(q.top_right_ma, o.base_left_ma) && q.sub_order === o.sub_order)
          cuts.push([gx(q, q.x_tl), gx(q, q.x_tr)]);
        if (side === 'right' && near(gx(o, o.x_tr), gx(q, q.x_tl)) && near(o.x_tr, o.x_br) && near(q.x_tl, q.x_bl))
          cuts.push([q.top_left_ma, q.base_left_ma]);
        if (side === 'left' && near(gx(o, o.x_tl), gx(q, q.x_tr)) && near(o.x_tl, o.x_bl) && near(q.x_tr, q.x_br))
          cuts.push([q.top_right_ma, q.base_right_ma]);
      });
      (byNeighbour[o.id] || []).forEach(({c, owner}) => {
        if (OPP[c.side] !== side || c.type === 'unconformity') return;
        const ps = c.points;
        if (horiz) cuts.push([gx(owner, Math.min(...ps.map(p => p[0]))), gx(owner, Math.max(...ps.map(p => p[0])))]);
        else cuts.push([Math.min(...ps.map(p => p[1])), Math.max(...ps.map(p => p[1]))]);
      });
      res[side] = {a, b, segs: subtract(Math.min(a, b), Math.max(a, b), cuts), horiz};
    });
    return res;
  }

  /* The country columns. opts: {lith: 'flat' | 'pattern', mfsOn: Set of codes, sel: occurrence id}.
     Returns {svg, seen} where seen lists what the legend must show. */
  function body(d, spec, g, idp, opts) {
    opts = opts || {};
    const lith = opts.lith === 'pattern' ? 'pattern' : 'flat', on = opts.mfsOn || new Set();
    const fs = spec.fs, sw = spec.sw, back = [], fills = [], strokes = [], deco = [], over = [], labels = [];
    const seen = {lith: new Set(), mfs: new Set(), unc: false, uq: false, occ: false, occq: false, nocov: false, zig: false, pinch: false, curve: false, nc: false};
    const fillOf = code => lith === 'pattern' ? `url(#${idp}p-${code})` : (d.lith[code].flat_colour || d.lith[code].colour);
    back.push(R(0, 0, g.bodyW, g.plotH, ' fill="#FFFFFF"'));
    g.isos.forEach(iso => {
      const cx = g.colX[iso], cw = g.colW[iso];
      if (d.country[iso].covered_by_source === 'no') {
        seen.nocov = true;
        back.push(`<g data-k="n${iso}">${R(cx, 0, cw, g.plotH, ' fill="#F4F4F6"')}</g>`);
        const stepY = Math.max(260, tw('Not covered by the source', fs.s) + 120);
        for (let yy = Math.min(g.plotH / 2, 140); yy < g.plotH; yy += stepY)
          labels.push(`<text transform="translate(${f(cx + cw / 2 + fs.s * 0.35)} ${f(yy)}) rotate(-90)" text-anchor="middle" font-size="${fs.s}" fill="#7A7E8C">Not covered by the source</text>`);
        return;
      }
      // gaps stay white; a transparent target keeps their tooltip
      d.hiatuses.filter(h => h.country_iso3 === iso && g.inView(h.base_ma, h.top_ma)).forEach(h => {
        const y1 = g.y(h.top_ma), hh = g.y(h.base_ma) - y1;
        back.push(`<g data-k="h${h.id}">${R(cx, y1, cw, hh, ' fill="#FFFFFF"')}</g>`);
        if (h.kind === 'not-compiled' && hh > fs.s * 3) {
          // over the shown areas that hold no unit at the label's age
          const ly = y1 + Math.min(hh / 2, fs.s * 3), ma = g.young + ly / g.k;
          const free = g.subs(iso).filter(sb => !(d.occ[iso] || []).some(o => o.sub_order === sb.sub_order &&
            Math.min(o.top_left_ma, o.top_right_ma) <= ma && Math.max(o.base_left_ma, o.base_right_ma) >= ma));
          if (free.length) {
            seen.nc = true;
            const fx0 = g.X(iso, free[0].sub_order, 0), fx1 = g.X(iso, free[free.length - 1].sub_order, 1);
            labels.push(T((fx0 + fx1) / 2, ly, fs.s, fit('Not compiled', fs.s, fx1 - fx0 - 4), ' text-anchor="middle" fill="#9A9DAA"'));
          }
        }
      });
      const rockOk = o => !opts.rock || ((d.unit[o.formation_id] || {}).rock_type || 'sedimentary') === opts.rock;
      const list = (d.occ[iso] || []).filter(o => g.shows(iso, o.sub_order) && rockOk(o) && g.inView(Math.max(o.base_left_ma, o.base_right_ma), Math.min(o.top_left_ma, o.top_right_ma)));
      const cons = o => d.contactOf[o.id];
      // owners of decorated edges draw after their neighbours, so the decoration lies on top
      const decorated = o => { const c = cons(o); return c && Object.values(c).some(x => x.type !== 'unconformity' && x.type !== 'straight'); };
      const order = list.slice().sort((a, b) => (a.draw_order - b.draw_order) || (decorated(a) - decorated(b)));
      const byNeighbour = {};
      list.forEach(o => Object.values(cons(o) || {}).forEach(c => {
        if (c.neighbour_occurrence_id) (byNeighbour[c.neighbour_occurrence_id] = byNeighbour[c.neighbour_occurrence_id] || []).push({c, owner: o});
      }));
      const shapes = {};
      order.forEach(o => {
        const u = d.unit[o.formation_id];
        if (!u) return;
        seen.lith.add(o.lith_primary);
        const q = o.age_quality === 'uncertain';
        if (q) seen.uq = true;
        const ol = outline(g, o, cons(o));
        shapes[o.id] = ol;
        fills.push({z: o.draw_order, s: `<path data-k="u${o.formation_id}" data-o="${o.id}" class="u${opts.sel === o.id ? ' sel' : ''}" d="${ol.path}" fill="${fillOf(o.lith_primary)}" stroke="${fillOf(o.lith_primary)}" stroke-width="${f(sw.thin * 0.8)}" style="cursor:pointer"/>`});
        // outline: decorated sides in full, straight sides only where they separate different units
        const parts = strokeParts(d, o, list, byNeighbour);
        const dash = q ? ` stroke-dasharray="${spec.dash}"` : '';
        let sp = '';
        ol.sides.forEach(sd => {
          const c = sd.c;
          if (c && (c.type === 'zigzag' || c.type === 'curved' || c.type === 'pinch-out')) {
            sp += P(sd.pts);
            if (c.type === 'zigzag') seen.zig = true; else if (c.type === 'pinch-out') seen.pinch = true; else seen.curve = true;
            return;
          }
          const pr = parts[sd.side], A = sd.pts[0], B = sd.pts[sd.pts.length - 1];
          const span = pr.b - pr.a;
          pr.segs.forEach(([s0, s1]) => {
            const t0 = Math.abs(span) < 1e-9 ? 0 : (s0 - pr.a) / span, t1 = Math.abs(span) < 1e-9 ? 1 : (s1 - pr.a) / span;
            sp += P([[A[0] + (B[0] - A[0]) * t0, A[1] + (B[1] - A[1]) * t0], [A[0] + (B[0] - A[0]) * t1, A[1] + (B[1] - A[1]) * t1]]);
          });
          if (c && c.type === 'unconformity') {
            seen.unc = true;
            const amp0 = Math.min((c.amplitude || 0.05) * g.subW, fs.s * 0.32), amp = amp0 * 0.45;
            deco.push(`<path d="${P(wavyPts(A, B, amp, Math.max(amp0 * 3.2, 3)))}" fill="none" stroke="${NAVY}" stroke-width="${sw.unc}"/>`);
          }
        });
        if (sp) strokes.push({z: o.draw_order, s: `<path d="${sp}" fill="none" stroke="${LINE}" stroke-width="${sw.unit}" stroke-linejoin="round"${dash}/>`});
      });
      // labels: one per connected group of pieces of a unit, in its largest open rectangle
      const groups = {};
      order.forEach(o => (groups[o.formation_id] = groups[o.formation_id] || []).push(o));
      const lenses = order.filter(o => o.draw_order > 0);
      Object.entries(groups).forEach(([fid, ps]) => {
        const u = d.unit[fid];
        const rects = ps.map(o => ({x0: g.X(iso, o.sub_order, Math.max(o.x_tl, o.x_bl)), x1: g.X(iso, o.sub_order, Math.min(o.x_tr, o.x_br)),
          y0: g.yu(Math.max(o.top_left_ma, o.top_right_ma)), y1: g.yu(Math.min(o.base_left_ma, o.base_right_ma)), o}));
        // join pieces with the same top and base that meet across sub-columns
        rects.sort((a, b) => a.x0 - b.x0);
        const merged = [];
        rects.forEach(r => {
          const m = merged.find(m => Math.abs(m.x1 - r.x0) < 0.5 && Math.abs(m.y0 - r.y0) < 0.5 && Math.abs(m.y1 - r.y1) < 0.5);
          if (m) m.x1 = r.x1; else merged.push(Object.assign({}, r));
        });
        const cands = [];
        merged.forEach(r => {
          let {x0, x1} = r;
          const y0 = Math.max(0, r.y0), y1 = Math.min(g.plotH, r.y1);
          if (y1 - y0 < 1) return;
          // keep clear of lenses drawn over this unit
          if (ps[0].draw_order === 0) lenses.forEach(l => {
            if (l.formation_id === +fid) return;
            const lx0 = g.X(iso, l.sub_order, Math.min(l.x_tl, l.x_bl)), lx1 = g.X(iso, l.sub_order, Math.max(l.x_tr, l.x_br) + 0.25);
            const ly0 = g.yu(Math.min(l.top_left_ma, l.top_right_ma)), ly1 = g.yu(Math.max(l.base_left_ma, l.base_right_ma));
            if (lx1 <= x0 || lx0 >= x1 || ly1 <= y0 || ly0 >= y1) return;
            if (lx0 - x0 >= x1 - lx1) x1 = Math.min(x1, lx0); else x0 = Math.max(x0, lx1);
          });
          if (x1 - x0 > 2) cands.push({x0, x1, y0, y1});
        });
        if (!cands.length) return;
        const best = cands.sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0))[0];
        const q = ps.some(o => o.age_quality === 'uncertain');
        const name = unitName(u.name) + (q ? ' ?' : ''), nw = tw(name, fs.l);
        const w = best.x1 - best.x0, h = best.y1 - best.y0, mx = (best.x0 + best.x1) / 2, my = (best.y0 + best.y1) / 2;
        if (h >= fs.l * 1.15 && nw <= w - 4) {
          labels.push(T(mx, my + fs.l * 0.36, fs.l, name, ` text-anchor="middle" fill="${TEXT}" pointer-events="none"`));
        } else if (w >= fs.l * 1.15 && nw <= h - 4) {
          labels.push(`<text transform="translate(${f(mx + fs.l * 0.36)} ${f(my)}) rotate(-90)" text-anchor="middle" font-size="${fs.l}" fill="${TEXT}" pointer-events="none">${esc(name)}</text>`);
        } else if (h >= fs.l * 1.15 && w > fs.l * 2.5) {
          const t = fit(name, fs.l, w - 4);
          if (t) labels.push(T(mx, my + fs.l * 0.36, fs.l, t, ` text-anchor="middle" fill="${TEXT}" pointer-events="none"`));
        }
      });
      // MFS identified in this country, at the right edge of its column, for the lines that are on
      const occ = {};
      d.mfs_occurrences.filter(m => m.country_iso3 === iso && m.status !== 'absent' && on.has(m.mfs_code)).forEach(m => { occ[m.mfs_code] = occ[m.mfs_code] === 'present' ? 'present' : m.status; });
      Object.entries(occ).forEach(([code, st]) => {
        const m = d.mfsByCode[code];
        if (!m || m.age_ma < g.young || m.age_ma > g.old) return;
        const yy = g.y(m.age_ma), col = MFS_STYLE[m.preservation].colour, a = fs.s * 0.42, gx = cx + cw - sw.frame;
        st === 'present' ? seen.occ = true : seen.occq = true;
        over.push(`<path data-k="o${code}|${iso}" d="M${f(gx)} ${f(yy)} l${f(-a * 1.7)} ${f(-a)} l0 ${f(2 * a)} Z" fill="${st === 'present' ? col : '#FFFFFF'}" stroke="${col}" stroke-width="${sw.thin * 1.5}" style="cursor:pointer"/>`);
      });
    });
    // MFS lines that are on, across all columns
    d.mfs.filter(m => on.has(m.code) && m.age_ma >= g.young && m.age_ma <= g.old).forEach(m => {
      const yy = g.y(m.age_ma), st = MFS_STYLE[m.preservation];
      seen.mfs.add(m.preservation);
      over.unshift(`<g data-k="m${m.code}" style="cursor:pointer">${Ln(0, yy, g.bodyW, yy, ` stroke="${st.colour}" stroke-width="${sw.mfs}" stroke-dasharray="${spec.dash}"`)}` +
        Ln(0, yy, g.bodyW, yy, ' stroke="#000000" stroke-opacity="0" stroke-width="6"') + '</g>');
    });
    // frame: heavy country dividers and the outer edge
    const frame = g.isos.map((iso, i) => i ? Ln(g.colX[iso], 0, g.colX[iso], g.plotH, ` stroke="${NAVY}" stroke-width="${sw.frame}"`) : '').join('') +
      R(sw.frame / 2, 0, g.bodyW - sw.frame, g.plotH, ` fill="none" stroke="${NAVY}" stroke-width="${sw.frame}"`);
    const zs = [...new Set(fills.map(x => x.z))].sort((a, b) => a - b);
    const layered = zs.map(z => fills.filter(x => x.z === z).map(x => x.s).join('') + strokes.filter(x => x.z === z).map(x => x.s).join('')).join('');
    const clip = `<clipPath id="${idp}clip"><rect width="${f(g.bodyW)}" height="${f(g.plotH)}"/></clipPath>`;
    return {svg: `<defs>${clip}</defs>` + back.join('') + `<g clip-path="url(#${idp}clip)">${layered}${deco.join('')}</g>` + over.join('') + frame + labels.join(''), seen};
  }

  /* Legend entries for what is in view; each swatch is drawn in a w x h box */
  function legendItems(d, seen, spec, idp, w, h, opts) {
    opts = opts || {};
    const it = [], sw = spec.sw, pat = opts.lith === 'pattern';
    d.lithologies.filter(l => seen.lith.has(l.code)).forEach(l => it.push({sw: R(0, 0, w, h, ` fill="${pat ? `url(#${idp}p-${l.code})` : (l.flat_colour || l.colour)}" stroke="${LINE}" stroke-width="${sw.thin}"`), t: l.name}));
    [1, 2, 3].filter(p => seen.mfs.has(p)).forEach(p => it.push({sw: Ln(0, h / 2, w, h / 2, ` stroke="${MFS_STYLE[p].colour}" stroke-width="${sw.mfs * 1.3}" stroke-dasharray="${spec.dash}"`), t: MFS_STYLE[p].label}));
    const a = h * 0.32;
    if (seen.occ) it.push({sw: `<path d="M${f(w * 0.7)} ${f(h / 2)} l${f(-a * 1.7)} ${f(-a)} l0 ${f(2 * a)} Z" fill="${NAVY}"/>`, t: 'MFS found in the country'});
    if (seen.occq) it.push({sw: `<path d="M${f(w * 0.7)} ${f(h / 2)} l${f(-a * 1.7)} ${f(-a)} l0 ${f(2 * a)} Z" fill="#FFFFFF" stroke="${NAVY}" stroke-width="${sw.thin * 1.5}"/>`, t: 'MFS uncertain in the country'});
    if (seen.unc) it.push({sw: `<path d="${P(wavyPts([0, h * 0.55], [w, h * 0.55], h * 0.08, h * 0.55))}" fill="none" stroke="${NAVY}" stroke-width="${sw.unc}"/>`, t: 'Unconformity (gap left blank)'});
    if (seen.zig) {
      const z = [[0, 0], [w * 0.5, 0]];
      for (let i = 0; i < 3; i++) z.push([w * 0.62, h * (i / 3 + 1 / 6)], [w * 0.5, h * (i + 1) / 3]);
      it.push({sw: R(0, 0, w, h, ' fill="#E3E4EA"') + `<path d="${P(z.concat([[0, h]]))}Z" fill="#9FA3B3"/><path d="${P(z.slice(1))}" fill="none" stroke="${LINE}" stroke-width="${sw.unit}"/>`, t: 'Interfingering contact'});
    }
    if (seen.pinch) it.push({sw: R(0, 0, w, h, ' fill="#E3E4EA"') + `<path d="M0 ${f(h * 0.15)}L${f(w * 0.45)} ${f(h * 0.15)}L${f(w * 0.9)} ${f(h * 0.5)}L${f(w * 0.45)} ${f(h * 0.85)}L0 ${f(h * 0.85)}Z" fill="#9FA3B3" stroke="${LINE}" stroke-width="${sw.unit}"/>`, t: 'Pinch-out'});
    if (seen.curve) it.push({sw: R(0, 0, w, h, ' fill="#E3E4EA"') + `<path d="M0 ${f(h)}L0 ${f(h * 0.6)}Q${f(w / 2)} ${f(-h * 0.1)} ${f(w)} ${f(h * 0.6)}L${f(w)} ${f(h)}Z" fill="#9FA3B3" stroke="${LINE}" stroke-width="${sw.unit}"/>`, t: 'Gradational contact'});
    if (seen.uq) it.push({sw: R(0.3, 0.3, w - 0.6, h - 0.6, ` fill="none" stroke="${LINE}" stroke-width="${sw.unit}" stroke-dasharray="${spec.dash}"`), t: 'Age uncertain (?)'});
    if (seen.nocov) it.push({sw: R(0, 0, w, h, ` fill="#F4F4F6" stroke="${LINE}" stroke-width="${sw.thin}"`), t: 'Not covered by the source'});
    return it;
  }

  /* One SVG with title, logo, headers, time scale, columns, legend and source line.
     o: {young, old, isos}; W: total width; plotH: plot height (both in spec units). opts: {lith, mfsOn, idp, mm, minH} */
  function figure(d, o, spec, W, plotH, opts) {
    opts = opts || {};
    const fs = spec.fs, m = fs.h * 1.2, idp = opts.idp || 'x';
    const g = geom(d, Object.assign({}, o, {width: W - 2 * m, plotH}), Object.assign({}, spec, {subMin: 0}));
    const logoH = fs.h * 2.6;
    const names = g.isos.length === d.countries.length ? 'all countries' : g.isos.map(i => d.country[i].name).join(', ');
    const sub = wrap('Geoscience Arabia. ' + names, fs.s, W - 2 * m - logoH * 1.3, 3);
    const titleH = Math.max(logoH, fs.h * 1.05 + sub.length * fs.s * 1.3) + fs.h * 0.8;
    const range = `${+g.young.toFixed(2)}–${+g.old.toFixed(2)} Ma`;
    const top = m + titleH + g.headH;
    const b = body(d, spec, g, idp, opts);
    // legend below, in equal columns
    const swW = fs.l * 2.4, swH = fs.l * 1.3, rowH = fs.l * 1.9;
    const items = legendItems(d, b.seen, spec, idp, swW, swH, opts);
    const colW = Math.min(fs.l * 19, (W - 2 * m) / 2), ncol = Math.max(1, Math.floor((W - 2 * m) / colW));
    const legTop = top + g.plotH + fs.l * 2.2;
    const leg = items.map((it, i) => `<g transform="translate(${f(m + (i % ncol) * colW)} ${f(legTop + Math.floor(i / ncol) * rowH)})">${it.sw}` +
      T(swW + fs.l * 0.6, swH * 0.5 + fs.s * 0.36, fs.s, fit(it.t, fs.s, colW - swW - fs.l), ` fill="${NAVY}"`) + '</g>').join('');
    const legH = Math.ceil(items.length / ncol) * rowH;
    const srcY = legTop + legH + fs.s * 1.6;
    const red = g.isos.some(iso => g.subs(iso).some(s => s.source && s.source !== 'Sharland2001'));
    const src = wrap('Source: Sharland et al. (2001), Arabian Plate Sequence Stratigraphy, GeoArabia Special Publication 2' +
      (red ? '; Red Sea areas from Hughes et al. (1999), Hughes and Johnson (2005), Fedorik et al. (2023) and Coleman et al. (1983)' : '') +
      '. Ages in Ma on the Gradstein and Ogg (1996) time scale. Sub-column areas and lateral contacts are approximate. Compiled by Geoscience Arabia.', fs.s, W - 2 * m, 6);
    const H = Math.max(opts.minH || 0, srcY + src.length * fs.s * 1.3 + m * 0.6);
    const ls = logoH / 547;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${opts.mm ? f(W / 2.834646) + 'mm' : f(W)}" height="${opts.mm ? f(H / 2.834646) + 'mm' : f(H)}" viewBox="0 0 ${f(W)} ${f(H)}" font-family="${FONT}">` +
      `<title>Arabian Plate stratigraphy, ${esc(range)}</title>` + (opts.lith === 'pattern' ? StratPatterns.defs(idp, d.lithologies, spec.pat) : '') +
      R(0, 0, W, H, ' fill="#FFFFFF"') +
      `<g transform="translate(${f(m)} ${f(m)}) scale(${ls.toFixed(5)})">${LOGO}</g>` +
      T(m + logoH * 1.2, m + fs.h * 1.05, fs.h, 'Arabian Plate stratigraphy, ' + range, ` font-weight="bold" fill="${NAVY}"`) +
      sub.map((l, i) => T(m + logoH * 1.2, m + fs.h * 1.05 + fs.s * (1.45 + i * 1.3), fs.s, l, ' fill="#5A5F74"')).join('') +
      `<g transform="translate(${f(m)} ${f(m + titleH)})">${axisHead(spec, g)}</g>` +
      `<g transform="translate(${f(m + g.axisW)} ${f(m + titleH)})">${colHead(d, spec, g, false)}</g>` +
      `<g transform="translate(${f(m)} ${f(top)})">${axisBody(d, spec, g, null, opts)}</g>` +
      `<g transform="translate(${f(m + g.axisW)} ${f(top)})">${b.svg}</g>` +
      R(m, m + titleH, g.axisW + g.bodyW, g.headH + g.plotH, ` fill="none" stroke="${NAVY}" stroke-width="${spec.sw.frame}"`) +
      leg + src.map((s, i) => T(m, srcY + i * fs.s * 1.3, fs.s, s, ' fill="#5A5F74"')).join('') + '</svg>';
    return {svg, width: W, height: H, g};
  }

  window.StratChart = {SPEC, MFS_STYLE, LOGO, NAVY, ORANGE, esc, geom, axisHead, axisBody, colHead, body, legendItems, figure, tw,
    corners, outline, unitName, subsOf, subLabel, shownSubs, withCols, scaled};
})();
