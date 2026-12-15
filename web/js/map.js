/* Small map of the Arabian Plate area: Natural Earth country outlines (public domain, bundled in data/geo.js),
   the chosen country outlined and the area its column represents shaded and named. Column areas are approximate. */
(function () {
  const W0 = 32, W1 = 62, S0 = 11, S1 = 41.5, KX = Math.cos(26 * Math.PI / 180);
  const SC = 20; // px per degree of latitude
  const VW = (W1 - W0) * KX * SC, VH = (S1 - S0) * SC;
  const X = lon => (lon - W0) * KX * SC, Y = lat => (S1 - lat) * SC;
  const ring = r => 'M' + r.map(p => X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join('L') + 'Z';
  const path = polys => polys.map(poly => poly.map(ring).join('')).join('');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));

  function centre(r) {
    let x = 0, y = 0;
    const n = r.length - 1;
    for (let i = 0; i < n; i++) { x += r[i][0]; y += r[i][1]; }
    return [x / n, y / n];
  }

  /* Returns an SVG string. iso: the selected country, or none to show the whole area.
     sub: the sub-column order to highlight. All sub-column areas of the country are outlined, clipped to
     the country, and the chosen one is shaded and named. */
  function render(iso, sub) {
    const G = window.STRAT_GEO;
    if (!G) return '<p>The map outlines did not load.</p>';
    const sel = G.countries.find(c => c.iso3 === iso);
    const col = G.columns.find(c => c.iso3 === iso);
    const subs = (G.subs || []).filter(s => s.iso3 === iso && s.ring);
    const many = subs.length > 1;
    const pick = many ? (subs.find(s => s.order === sub) || null) : null;
    const lab = pick ? pick.name : (col && col.ring ? col.area : '');
    let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW.toFixed(0)} ${VH.toFixed(0)}" role="img" aria-label="${esc(sel ? 'Map of ' + sel.name + (lab ? ', area ' + lab : '') : 'Map of the Arabian Plate area')}" font-family="Arial, Helvetica, sans-serif">` +
      `<defs><clipPath id="mapclip"><rect width="${VW.toFixed(0)}" height="${VH.toFixed(0)}"/></clipPath>` +
      (sel ? `<clipPath id="mapcty"><path d="${path(sel.polys)}"/></clipPath>` : '') +
      '<pattern id="maphatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="#C77F12" stroke-width="1.2" stroke-opacity="0.55"/></pattern></defs>' +
      `<rect width="${VW.toFixed(0)}" height="${VH.toFixed(0)}" fill="#EEF3F7"/><g clip-path="url(#mapclip)">`;
    G.countries.forEach(c => {
      const on = c.iso3 === iso;
      s += `<path d="${path(c.polys)}" fill="${on ? '#E3E6EF' : c.ours ? '#F7F6F1' : '#FBFBFA'}" stroke="${c.ours ? '#9EA3B5' : '#C9CCD6'}" stroke-width="${c.ours ? 0.7 : 0.5}" stroke-linejoin="round"${c.ours ? ` data-iso="${c.iso3}" style="cursor:pointer"` : ''}><title>${esc(c.name)}</title></path>`;
    });
    if (many) {
      // every sub-column area of the country, clipped to the country; click one to choose it
      s += '<g clip-path="url(#mapcty)">';
      subs.forEach(b => {
        const on = pick && b.order === pick.order;
        s += `<path d="${ring(b.ring)}" data-sub="${b.order}" fill="${on ? '#F1A93B' : '#FFFFFF'}" fill-opacity="${on ? 0.42 : 0.5}" stroke="${on ? '#C77F12' : '#7D8296'}" stroke-width="${on ? 1.4 : 0.8}" stroke-dasharray="${on ? '4 2.5' : '3 2'}" stroke-linejoin="round" style="cursor:pointer"><title>${esc(b.name)}</title></path>`;
        if (on) s += `<path d="${ring(b.ring)}" fill="url(#maphatch)" pointer-events="none"/>`;
      });
      s += '</g>';
      subs.forEach(b => {
        if (pick && b.order === pick.order) return;
        const [lon, lat] = centre(b.ring);
        s += `<text x="${X(lon).toFixed(1)}" y="${Y(lat).toFixed(1)}" font-size="11" text-anchor="middle" fill="#4A4F66" pointer-events="none" paint-order="stroke" stroke="#FFFFFF" stroke-width="3">${esc(b.code)}</text>`;
      });
    } else if (col && col.ring) {
      s += `<g clip-path="url(#mapcty)"><path d="${ring(col.ring)}" fill="#F1A93B" fill-opacity="0.35" stroke="#C77F12" stroke-width="1.3" stroke-dasharray="4 2.5" stroke-linejoin="round" pointer-events="none"/>` +
        `<path d="${ring(col.ring)}" fill="url(#maphatch)" pointer-events="none"/></g>`;
    }
    if (sel) s += `<path d="${path(sel.polys)}" fill="none" stroke="#1B1F3C" stroke-width="1.6" stroke-linejoin="round" pointer-events="none"/>`;
    // country names for the columns
    G.countries.filter(c => c.ours).forEach(c => {
      const cc = (window.STRAT_DATA && window.STRAT_DATA.countries || []).find(x => x.iso3 === c.iso3);
      if (!cc) return;
      const x = X(cc.centroid_lon), y = Y(cc.centroid_lat);
      if (x < 4 || x > VW - 4 || y < 6 || y > VH - 4) return;
      const on = c.iso3 === iso, small = ['BHR', 'QAT', 'KWT', 'LBN'].includes(c.iso3);
      if (on && many) return;
      s += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${on ? 18 : small ? 12 : 14}" text-anchor="middle" fill="${on ? '#1B1F3C' : '#6B6F7E'}"${on ? ' font-weight="bold"' : ''} pointer-events="none" paint-order="stroke" stroke="#FFFFFF" stroke-width="3.5" stroke-opacity="0.85">${esc(c.iso3 === 'ARE' ? 'UAE' : c.name)}</text>`;
    });
    const hl = pick ? pick.ring : (!many && col && col.ring ? col.ring : null);
    if (hl && lab) {
      const [lon, lat] = centre(hl);
      const half = lab.length * 15 * 0.29;
      const lx = Math.min(VW - half - 6, Math.max(half + 6, X(lon)));
      const ly = Math.min(VH - 30, Math.max(18, Y(lat) + 5));
      s += `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" font-size="15" text-anchor="middle" fill="#8A5408" font-weight="bold" pointer-events="none" paint-order="stroke" stroke="#FFFFFF" stroke-width="3">${esc(lab)}</text>`;
    }
    s += '</g>' + `<rect width="${VW.toFixed(0)}" height="${VH.toFixed(0)}" fill="none" stroke="#C9CCD6"/>`;
    // scale bar, 500 km at 26° N
    const km = 500, px = km / 111.32 * SC;
    s += `<g transform="translate(14 ${(VH - 16).toFixed(0)})" font-size="13" fill="#4A4F66"><rect x="-4" y="-13" width="${(px + 52).toFixed(0)}" height="24" fill="#FFFFFF" fill-opacity="0.8"/>` +
      `<path d="M0 0H${px.toFixed(1)}M0 -4V0M${px.toFixed(1)} -4V0" stroke="#4A4F66" stroke-width="1" fill="none"/><text x="${(px + 4).toFixed(1)}" y="3">${km} km</text></g>`;
    return s + '</svg>';
  }

  function info(iso) {
    const G = window.STRAT_GEO;
    const col = G && G.columns.find(c => c.iso3 === iso);
    return col || null;
  }

  window.StratMap = {render, info, subs: iso => ((window.STRAT_GEO || {}).subs || []).filter(s => s.iso3 === iso), source: () => (window.STRAT_GEO || {}).source || ''};
})();
