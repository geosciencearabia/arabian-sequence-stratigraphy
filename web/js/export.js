/* Exports the current view as a figure on white at journal widths: single column (89 mm),
   double column (183 mm) or full page (183 × 247 mm). SVG and PDF are vector; PNG is 300 dpi.
   Inside a claude.ai artifact the file is offered through the page's downloads capability;
   on a normal web server a plain browser download is used. */
(function () {
  const PT_PER_MM = 72 / 25.4;
  const SIZES = {
    single: {label: 'Single column, 89 mm', w: 89},
    double: {label: 'Double column, 183 mm', w: 183},
    page: {label: 'Full page, 183 × 247 mm', w: 183, h: 247}
  };
  let dl = null;
  if (window.claude && typeof window.claude.use === 'function') {
    window.claude.use('downloads').then(n => { dl = n; }).catch(() => {});
  }
  const hosted = () => !!(window.claude && typeof window.claude.use === 'function');

  async function save(filename, blob) {
    if (hosted()) {
      if (!dl) dl = await window.claude.use('downloads').catch(() => null);
      if (!dl) throw new Error('Saving files is not available in this view.');
      try { return await dl.save({filename, data: blob}); } catch (e) {
        if (e && e.code === 'declined') return {status: 'declined'};
        throw new Error(e && e.message ? e.message : 'The file could not be saved.');
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return {status: 'saved'};
  }

  /* Build the figure (units: pt) for one of the sizes. opts: {lith, mfsOn} so the file matches the screen. */
  function compose(d, view, size, opts) {
    const o = Object.assign({idp: 'e', mm: true}, opts || {});
    const s = SIZES[size], spec = StratChart.withCols(StratChart.SPEC.print, o.cols);
    const W = s.w * PT_PER_MM;
    // the rest of the figure (title, headers, legend, source) does not depend on the plot height
    const probe = StratChart.figure(d, view, spec, W, 300, o);
    const room = 247 * PT_PER_MM - (probe.height - 300);
    const plotH = s.h ? Math.max(120, room) : Math.max(120, Math.min(room, Math.min(560, Math.max(220, W * 1.1))));
    return StratChart.figure(d, view, spec, W, plotH, Object.assign({}, o, {minH: s.h ? s.h * PT_PER_MM : 0}));
  }

  /* Draw an SVG (sized in pt) onto a canvas at the given dpi. */
  function toCanvas(svg, wPt, hPt, dpi) {
    return new Promise((res, rej) => {
      let scale = (dpi || 300) / 72;
      scale = Math.min(scale, Math.sqrt(40e6 / (wPt * hPt)));
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = Math.round(wPt * scale); c.height = Math.round(hPt * scale);
        const g = c.getContext('2d');
        g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        res(c);
      };
      img.onerror = () => rej(new Error('The chart could not be drawn as an image.'));
      // the image is drawn at its viewBox size, so give it plain width and height in user units
      const flat = svg.replace(/width="[\d.]+mm" height="[\d.]+mm"/, `width="${wPt}" height="${hPt}"`);
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(flat);
    });
  }
  const canvasBlob = c => new Promise(r => c.toBlob(r, 'image/png'));

  /* 300 dpi PNG, with the resolution written into a pHYs chunk so it opens at the right size */
  async function png(svg, w, h) {
    const c = await toCanvas(svg, w, h, 300);
    const blob = await canvasBlob(c);
    try {
      const buf = new Uint8Array(await blob.arrayBuffer());
      const ppm = Math.round(c.width / (w / 72) / 0.0254);
      const chunk = new Uint8Array(21);
      const dv = new DataView(chunk.buffer);
      dv.setUint32(0, 9); chunk.set([112, 72, 89, 115], 4); dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
      dv.setUint32(17, crc(chunk.subarray(4, 17)));
      const out = new Uint8Array(buf.length + 21);
      out.set(buf.subarray(0, 33)); out.set(chunk, 33); out.set(buf.subarray(33), 54);
      return new Blob([out], {type: 'image/png'});
    } catch (e) { return blob; }
  }
  let CRC = null;
  function crc(b) {
    if (!CRC) {
      CRC = new Uint32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; }
    }
    let c = 0xFFFFFFFF;
    for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  async function pdf(svg, w, h) {
    const {jsPDF} = window.jspdf;
    const mk = () => new jsPDF({orientation: w > h ? 'landscape' : 'portrait', unit: 'pt', format: [w, h], compress: true});
    const doc = mk();
    doc.setProperties({title: 'Arabian Plate stratigraphy', creator: 'Geoscience Arabia'});
    const fn = window.svg2pdf && (window.svg2pdf.svg2pdf || window.svg2pdf);
    if (typeof fn === 'function') {
      const holder = document.createElement('div');
      holder.style.cssText = 'position:fixed;left:-99999px;top:0;width:1px;height:1px;overflow:hidden';
      holder.innerHTML = svg.replace(/width="[\d.]+mm" height="[\d.]+mm"/, `width="${w}" height="${h}"`);
      document.body.appendChild(holder);
      try {
        await fn(holder.firstElementChild, doc, {x: 0, y: 0, width: w, height: h});
        holder.remove();
        return doc.output('blob');
      } catch (e) {
        holder.remove();
        console.warn('Vector PDF failed, using a 300 dpi image instead', e);
      }
    }
    const c = await toCanvas(svg, w, h, 300);
    const raster = mk();
    raster.addImage(c.toDataURL('image/png'), 'PNG', 0, 0, w, h);
    return raster.output('blob');
  }

  async function exportFigure(kind, d, view, size, base, opts) {
    const fig = compose(d, view, size, opts);
    const name = base + '_' + size;
    if (kind === 'svg') return save(name + '.svg', new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + fig.svg], {type: 'image/svg+xml'}));
    if (kind === 'png') return save(name + '.png', await png(fig.svg, fig.width, fig.height));
    if (kind === 'pdf') {
      if (!window.jspdf) throw new Error('The PDF tool has not loaded yet. Try again in a moment.');
      return save(name + '.pdf', await pdf(fig.svg, fig.width, fig.height));
    }
  }

  window.StratExport = {SIZES, compose, exportFigure, save, toCanvas, png, pdf};
})();
