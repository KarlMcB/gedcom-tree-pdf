/* Renderers: draw list -> SVG string (preview / export) and -> PDF bytes (pdf-lib). */
(function (G) {
  'use strict';
  const FM = G.fonts, C = G.fmt.color;
  const num = v => Math.round(v * 100) / 100;
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // ---------- SVG ----------
  // `simple` is for charts with tens of thousands of boxes: shapes that share a style are merged into one compound
  // path and the text is left out, so the browser only has to draw a handful of elements.
  function svgSimple(items) {
    const groups = new Map();
    for (const it of items) {
      if (it.t !== 'path') continue;
      const key = JSON.stringify([it.fill, it.stroke, it.sw, it.dash, it.cap, it.op]);
      let g = groups.get(key);
      if (!g) groups.set(key, g = { it, ds: [] });
      g.ds.push(it.d);
    }
    return svgItems([...groups.values()].map(g => Object.assign({}, g.it, { d: g.ds.join(''), pid: null })));
  }

  function svgItems(items) {
    let out = '';
    for (const it of items) {
      const pid = it.pid ? ` data-pid="${esc(it.pid)}"` : '';
      if (it.t === 'path') {
        let a = `<path d="${it.d}" fill="${it.fill || 'none'}"`;
        if (it.stroke) {
          a += ` stroke="${it.stroke}" stroke-width="${it.sw}"`;
          if (it.dash) a += ` stroke-dasharray="${it.dash.join(' ')}"`;
          if (it.cap && it.cap !== 'butt') a += ` stroke-linecap="${it.cap}"`;
        }
        if (it.op != null) a += it.stroke && !it.fill ? ` stroke-opacity="${it.op}"` : ` fill-opacity="${it.op}"`;
        out += a + pid + '/>';
      } else {
        out += `<text x="${it.x}" y="${it.y}" font-family="gt-${it.font}" font-size="${it.size}" fill="${it.color}"`
          + (it.op != null ? ` fill-opacity="${it.op}"` : '') + (it.rot ? ` transform="rotate(${it.rot} ${it.x} ${it.y})"` : '') + pid + `>${esc(it.str)}</text>`;
      }
    }
    return out;
  }

  function fontFaceCss(keys) {
    let css = '';
    for (const k of keys) {
      const bytes = FM.bytes(k);
      let b64;
      if (typeof btoa === 'function') { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); b64 = btoa(s); }
      else b64 = Buffer.from(bytes).toString('base64');
      css += `@font-face{font-family:"gt-${k}";src:url(data:font/ttf;base64,${b64}) format("truetype");}`;
    }
    return css;
  }

  function toSvg(page, opts) {
    opts = opts || {};
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" class="gt-svg" viewBox="0 0 ${num(page.W)} ${num(page.H)}" width="${num(page.W)}" height="${num(page.H)}">`;
    if (opts.embedFonts) svg += `<style>${fontFaceCss(page.fontsUsed)}text{font-kerning:none}</style>`;
    svg += `<g>${svgItems(page.pageItems)}</g>`;
    svg += `<g transform="translate(${num(page.ox)} ${num(page.oy)}) scale(${Number(page.s.toPrecision(6))})">${opts.simple ? svgSimple(page.items) : svgItems(page.items)}</g>`;
    if (opts.tileGrid && page.tiles) {
      const t = page.tiles;
      let g = '';
      const fs = Math.max(9, Math.min(t.uw, t.uh) * 0.035);
      for (let c = 0; c <= t.cols; c++) g += `<path d="M${num(c * t.uw)} 0V${num(page.H)}" stroke="#e11d48" stroke-width="${num(fs * 0.12)}" stroke-dasharray="${num(fs * 0.8)} ${num(fs * 0.5)}" fill="none"/>`;
      for (let r = 0; r <= t.rows; r++) g += `<path d="M0 ${num(r * t.uh)}H${num(page.W)}" stroke="#e11d48" stroke-width="${num(fs * 0.12)}" stroke-dasharray="${num(fs * 0.8)} ${num(fs * 0.5)}" fill="none"/>`;
      if (t.rows * t.cols <= 2000) for (let r = 0; r < t.rows; r++) for (let c = 0; c < t.cols; c++) {
        g += `<text x="${num(c * t.uw + fs * 0.6)}" y="${num(r * t.uh + fs * 1.5)}" font-family="system-ui,sans-serif" font-size="${num(fs * 1.2)}" font-weight="700" fill="#e11d48">Page ${r + 1}–${c + 1}</text>`;
      }
      svg += `<g class="gt-tilegrid" opacity="0.8">${g}</g>`;
    }
    return svg + '</svg>';
  }

  // ---------- PDF ----------
  // A plain PDF page may be at most 14,400 pt (200 in) on a side. Larger pages declare a "UserUnit" (PDF 1.6): the page's
  // numbers are in units of 1/72 in x UserUnit, so a 400-in page is written as 200 in with UserUnit 2.
  const PLAIN_LIMIT = 14400;
  const userUnitFor = (w, h) => Math.max(1, Math.ceil(Math.max(w, h) / PLAIN_LIMIT - 1e-9));
  // pdf-lib turns one drawSvgPath call into one huge argument list, which overflows the call stack for the connector
  // path of a big chart. Splitting at the "M" of each sub-path draws exactly the same thing in bite-sized pieces.
  function pathChunks(d, max) {
    if (d.length <= max) return [d];
    const out = []; let cur = '';
    for (const part of d.split(/(?=M)/)) {
      if (cur && cur.length + part.length > max) { out.push(cur); cur = ''; }
      cur += part;
    }
    if (cur) out.push(cur);
    return out;
  }

  // Conservative bounding box [x0, y0, x1, y1] of an SVG path (control points included); null if it can't tell.
  function pathBox(d) {
    if (/[^MLHVCQZ0-9eE.,\s+-]/.test(d)) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, cx = 0, cy = 0;
    const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
    const re = /([MLHVCQZ])([^MLHVCQZ]*)/g; let m;
    while ((m = re.exec(d))) {
      const t = m[2].trim(), n = t ? t.split(/[\s,]+/).map(Number) : [];
      if (n.some(v => !isFinite(v))) return null;
      switch (m[1]) {
        case 'M': case 'L': for (let i = 0; i + 1 < n.length; i += 2) { cx = n[i]; cy = n[i + 1]; add(cx, cy); } break;
        case 'H': for (const v of n) { cx = v; add(cx, cy); } break;
        case 'V': for (const v of n) { cy = v; add(cx, cy); } break;
        case 'C': for (let i = 0; i + 5 < n.length; i += 6) { add(n[i], n[i + 1]); add(n[i + 2], n[i + 3]); cx = n[i + 4]; cy = n[i + 5]; add(cx, cy); } break;
        case 'Q': for (let i = 0; i + 3 < n.length; i += 4) { add(n[i], n[i + 1]); cx = n[i + 2]; cy = n[i + 3]; add(cx, cy); } break;
      }
    }
    return x0 === Infinity ? null : [x0, y0, x1, y1];
  }

  // Which sheets does each item touch? Drawing every item on every sheet would take forever for a wall chart, so the
  // items are sorted into the sheets they overlap (keeping their drawing order).
  function itemsPerSheet(page) {
    const t = page.tiles, perSheet = Array.from({ length: t.rows * t.cols }, () => []);
    const all = [];
    for (const it of page.items) {
      if (it.t === 'path') for (const d of pathChunks(it.d, 6000)) all.push(d === it.d ? it : Object.assign({}, it, { d }));
      else all.push(it);
    }
    for (const it of all) {
      let b;
      if (it.t === 'path') { b = pathBox(it.d); if (b && it.sw) { const h = it.sw / 2; b = [b[0] - h, b[1] - h, b[2] + h, b[3] + h]; } }
      else { const w = FM.measure(it.font, it.str, it.size) + it.size; b = [it.x - w, it.y - w, it.x + w, it.y + w]; }
      let c0 = 0, c1 = t.cols - 1, r0 = 0, r1 = t.rows - 1;
      if (b) {
        const pad = 6;
        c0 = Math.max(0, Math.floor((page.ox + b[0] * page.s - pad) / t.uw)); c1 = Math.min(t.cols - 1, Math.floor((page.ox + b[2] * page.s + pad) / t.uw));
        r0 = Math.max(0, Math.floor((page.oy + b[1] * page.s - pad) / t.uh)); r1 = Math.min(t.rows - 1, Math.floor((page.oy + b[3] * page.s + pad) / t.uh));
      }
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) perSheet[r * t.cols + c].push(it);
    }
    return perSheet;
  }

  async function toPdf(PDFLib, fontkit, page, meta) {
    meta = meta || {};
    const { PDFDocument, PDFName, PDFNumber, rgb, degrees, pushGraphicsState, popGraphicsState, concatTransformationMatrix, rectangle, clip, endPath, LineCapStyle } = PDFLib;
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    doc.setTitle(meta.title || 'Ancestor tree');
    doc.setCreator('GEDCOM Family Tree Maker');
    doc.setProducer('GEDCOM Family Tree Maker (pdf-lib)');
    doc.setCreationDate(new Date());
    const fonts = {};
    for (const key of page.fontsUsed) fonts[key] = await doc.embedFont(FM.bytes(key), { subset: true });
    const anyFont = fonts[[...page.fontsUsed][0]];
    const col = hex => { const [r, g, b] = C.rgb(hex); return rgb(r / 255, g / 255, b / 255); };

    // pdf-lib keeps a JavaScript object for every drawing operator until the file is saved, which needs gigabytes for a
    // chart with tens of thousands of boxes. Every few thousand items the operators so far are written out as a
    // compressed content stream and the objects are let go; a page may have any number of content streams.
    function flush(pg) {
      const cs = pg.contentStream, ref = pg.contentStreamRef;
      if (!cs || !ref || !pg.doc.context.assign) return;
      pg.doc.context.assign(ref, pg.doc.context.flateStream(cs.getUnencodedContents()));
      pg.contentStream = undefined; pg.contentStreamRef = undefined;
    }
    // Between batches, let the browser repaint (a progress bar) and handle clicks. A message-channel hop is used because
    // timers are slowed to one a second when the tab is in the background.
    const yieldNow = () => new Promise(res => {
      if (typeof MessageChannel !== 'function') return setTimeout(res, 0);
      const ch = new MessageChannel(); ch.port1.onmessage = () => { ch.port1.close(); res(); }; ch.port2.postMessage(0);
    });
    let drawn = 0, total = 1;
    async function draw(pg, items, xf, H) {
      for (const it of items) {
        if (++drawn % 4000 === 0) {
          flush(pg);
          if (meta.onProgress) meta.onProgress(Math.min(0.99, drawn / total));
          await yieldNow();
        }
        if (it.t === 'path') {
          const o = { x: xf.ox, y: H - xf.oy, scale: xf.s };
          if (it.fill) o.color = col(it.fill);
          if (it.stroke) {
            o.borderColor = col(it.stroke); o.borderWidth = it.sw;
            if (it.dash) { o.borderDashArray = it.dash; o.borderDashPhase = 0; }
            if (it.cap === 'round') o.borderLineCap = LineCapStyle.Round;
          } else o.borderWidth = 0;
          if (it.op != null) { if (it.fill) o.opacity = it.op; if (it.stroke) o.borderOpacity = it.op; }
          for (const piece of pathChunks(it.d, 6000)) pg.drawSvgPath(piece, o);
        } else {
          const o = { x: xf.ox + it.x * xf.s, y: H - (xf.oy + it.y * xf.s), size: it.size * xf.s, font: fonts[it.font], color: col(it.color) };
          if (it.op != null) o.opacity = it.op;
          if (it.rot) o.rotate = degrees(-it.rot);
          pg.drawText(it.str, o);
        }
      }
    }

    // Pages bigger than 200 in are written at 1/u size and flagged UserUnit = u; a scaling matrix lets the drawing
    // code below keep working in real points whatever the page size.
    function startPage(w, h) {
      const u = userUnitFor(w, h);
      const pg = doc.addPage([w / u, h / u]);
      if (u > 1) {
        pg.node.set(PDFName.of('UserUnit'), PDFNumber.of(u));
        pg.pushOperators(pushGraphicsState(), concatTransformationMatrix(1 / u, 0, 0, 1 / u, 0, 0));
      }
      return { pg, u };
    }
    const endPage = ({ pg, u }) => { if (u > 1) pg.pushOperators(popGraphicsState()); };

    if (page.tiles) {
      const t = page.tiles, perSheet = itemsPerSheet(page);
      total = perSheet.reduce((a, l) => a + l.length, 0) + page.pageItems.length * perSheet.length;
      for (let r = 0; r < t.rows; r++) for (let c = 0; c < t.cols; c++) {
        const sheet = startPage(t.pw, t.ph), pg = sheet.pg;
        const offX = t.tm - c * t.uw, offY = t.tm - r * t.uh;
        pg.pushOperators(pushGraphicsState(), rectangle(t.tm, t.ph - t.tm - t.uh, t.uw, t.uh), clip(), endPath());
        await draw(pg, page.pageItems, { ox: offX, oy: offY, s: 1 }, t.ph);
        await draw(pg, perSheet[r * t.cols + c], { ox: page.ox + offX, oy: page.oy + offY, s: page.s }, t.ph);
        pg.pushOperators(popGraphicsState());
        // trim marks at the corners of the printed area + a caption in the margin
        const gray = rgb(0.4, 0.4, 0.4), L = 14, gap = 3;
        const x0 = t.tm, x1 = t.tm + t.uw, yT = t.ph - t.tm, yB = t.ph - t.tm - t.uh;
        for (const [x, y, sx, sy] of [[x0, yT, -1, 1], [x1, yT, 1, 1], [x0, yB, -1, -1], [x1, yB, 1, -1]]) {
          pg.drawLine({ start: { x: x + sx * gap, y }, end: { x: x + sx * (gap + L), y }, thickness: 0.5, color: gray });
          pg.drawLine({ start: { x, y: y + sy * gap }, end: { x, y: y + sy * (gap + L) }, thickness: 0.5, color: gray });
        }
        const cap = `Page ${r + 1}–${c + 1}   (row ${r + 1} of ${t.rows}, column ${c + 1} of ${t.cols})   •   trim to the corner marks and butt the edges together`;
        const csz = 7.5;
        pg.drawText(G.fonts.clean(page.fontsUsed.values().next().value, cap), { x: t.pw / 2 - anyFont.widthOfTextAtSize(G.fonts.clean(page.fontsUsed.values().next().value, cap), csz) / 2, y: 12, size: csz, font: anyFont, color: gray });
        endPage(sheet);
      }
    } else {
      const sheet = startPage(page.W, page.H), pg = sheet.pg;
      total = page.pageItems.length + page.items.length;
      await draw(pg, page.pageItems, { ox: 0, oy: 0, s: 1 }, page.H);
      await draw(pg, page.items, { ox: page.ox, oy: page.oy, s: page.s }, page.H);
      endPage(sheet);
    }
    if (meta.onProgress) meta.onProgress(1);
    // objectsPerTick: no pauses while saving (timers crawl in a background tab, and a big chart has many objects)
    return doc.save({ objectsPerTick: Infinity });
  }

  G.render = { toSvg, toPdf, svgItems, fontFaceCss, userUnitFor };
})(typeof globalThis !== 'undefined' ? (globalThis.GT = globalThis.GT || {}) : (window.GT = window.GT || {}));
