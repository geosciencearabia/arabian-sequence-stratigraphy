/* Lithology patterns in the spirit of the FGDC geologic map symbol standard.
   Each pattern sits on the lithology colour, and the line work alone still reads in black and white. */
(function () {
  const INK = '#3B4055';
  // K draws every symbol K times larger with K times the spacing; strokes are divided by K so lines keep their weight
  const K = 2;
  const L = (x1, y1, x2, y2, w) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${INK}" stroke-opacity="0.55" stroke-width="${(w || 0.4) / K}"/>`;
  const C = (cx, cy, r, fill) => `<circle cx="${cx}" cy="${cy}" r="${r}" ${fill ? `fill="${INK}" fill-opacity="0.5"` : `fill="none" stroke="${INK}" stroke-opacity="0.55" stroke-width="${0.4 / K}"`}/>`;
  const P = (d, fill) => `<path d="${d}" ${fill ? `fill="${INK}" fill-opacity="0.5"` : `fill="none" stroke="${INK}" stroke-opacity="0.55" stroke-width="${0.4 / K}"`}/>`;

  // name: [tileW, tileH, inner svg]
  const TILES = {
    brick: [16, 10, L(0, 0.35, 16, 0.35) + L(0, 5, 16, 5) + L(0.35, 0, 0.35, 5) + L(8, 5, 8, 10)],
    rhomb: [16, 10, L(0, 0.35, 16, 0.35) + L(0, 5, 16, 5) + L(3, 0, 1, 5) + L(11, 5, 9, 10)],
    dots: [8, 8, C(2, 2, 0.6, 1) + C(6, 6, 0.6, 1)],
    dotdash: [12, 8, L(1, 2, 5, 2) + C(9, 2, 0.6, 1) + C(3, 6, 0.6, 1) + L(7, 6, 11, 6)],
    dash: [12, 6, L(1, 1.5, 7, 1.5) + L(7, 4.5, 12, 4.5) + L(0, 4.5, 1, 4.5)],
    marl: [16, 12, L(0, 0.35, 16, 0.35) + L(0, 6, 16, 6) + L(0.35, 0, 0.35, 6) + L(8, 6, 8, 12) + L(3, 3, 6, 3) + L(10, 3, 13, 3) + L(2, 9, 5, 9) + L(11, 9, 14, 9)],
    chalk: [20, 12, L(0, 0.35, 20, 0.35, 0.5) + L(0, 6, 20, 6, 0.5) + L(0.35, 0, 0.35, 6, 0.5) + L(10, 6, 10, 12, 0.5)],
    hatch: [8, 8, L(0, 8, 8, 0, 0.6) + L(0, 0, 8, 8, 0.6)],
    cross: [10, 10, L(2, 3, 6, 3) + L(4, 1, 4, 5) + L(7, 8, 11, 8) + L(9, 6, 9, 10) + L(-1, 8, 1, 8)],
    circles: [10, 10, C(3, 3, 1.8) + C(8, 8, 1.4)],
    triangles: [12, 10, P('M2 4 L4.5 0.5 L7 4 Z') + P('M8 9.5 L10.5 6 L13 9.5 Z') + P('M-4 9.5 L-1.5 6 L1 9.5 Z')],
    diamict: [14, 12, C(3, 3, 1.6) + L(8, 3, 12, 3) + C(10, 9, 1.1) + L(1, 9, 5, 9)],
    pellets: [8, 8, '<ellipse cx="2" cy="2" rx="1.2" ry="0.8" fill="' + INK + '" fill-opacity="0.5"/><ellipse cx="6" cy="6" rx="1.2" ry="0.8" fill="' + INK + '" fill-opacity="0.5"/>'],
    vee: [12, 10, P('M1 1 L3 4 L5 1') + P('M7 6 L9 9 L11 6')],
    wavy: [12, 6, P('M0 3 Q3 0 6 3 T12 3')]
  };

  /* Returns a <defs> string with one pattern per lithology code, plus the hiatus fills.
     prefix keeps ids unique when several charts share a page. */
  function defs(prefix, lithos, scale) {
    const tr = scale && scale !== 1 ? ` patternTransform="scale(${scale})"` : '';
    const out = lithos.map(l => {
      const t = TILES[l.pattern] || TILES.dots;
      const w = t[0] * K, h = t[1] * K;
      return `<pattern id="${prefix}p-${l.code}" patternUnits="userSpaceOnUse"${tr} width="${w}" height="${h}">` +
        `<rect width="${w}" height="${h}" fill="${l.colour}"/><g transform="scale(${K})">${t[2]}</g></pattern>`;
    });
    out.push(`<pattern id="${prefix}p-unc" patternUnits="userSpaceOnUse"${tr} width="7" height="7">` +
      `<rect width="7" height="7" fill="#F1F1F1"/>${L(0, 7, 7, 0, 0.5 * K).replace(INK, '#6B6F7E')}</pattern>`);
    out.push(`<pattern id="${prefix}p-gap" patternUnits="userSpaceOnUse"${tr} width="12" height="12">` +
      `<rect width="12" height="12" fill="#F7F7F7"/>${L(0, 12, 12, 0, 0.4 * K).replace(INK, '#A3A6B0')}</pattern>`);
    return '<defs>' + out.join('') + '</defs>';
  }

  window.StratPatterns = {defs, ink: INK};
})();
