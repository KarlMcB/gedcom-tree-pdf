/* Ancestor-tree layout: builds the pedigree, positions every box, and emits a renderer-neutral draw list.
   Draw-list items:  {t:'path', d, fill, stroke, sw, dash, cap, op, pid}   {t:'text', x, y(baseline), str, font(key), size, color, op, pid}
   All coordinates are points (1/72 in), y grows downward. */
(function (G) {
  'use strict';
  const FM = G.fonts, F = G.fmt, C = G.fmt.color;
  const PT = 72, KAPPA = 0.5523;
  const r2 = v => Math.round(v * 100) / 100;
  const NL = 1.16, IL = 1.26;                   // line-height factors for names / info lines

  // ---------- geometry helpers ----------
  function rrPath(x, y, w, h, r, c) {
    c = c || [1, 1, 1, 1];
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    const tl = c[0] ? r : 0, tr = c[1] ? r : 0, br = c[2] ? r : 0, bl = c[3] ? r : 0;
    const k = KAPPA;
    let p = `M${r2(x + tl)} ${r2(y)}H${r2(x + w - tr)}`;
    if (tr) p += `C${r2(x + w - tr + tr * k)} ${r2(y)} ${r2(x + w)} ${r2(y + tr - tr * k)} ${r2(x + w)} ${r2(y + tr)}`;
    p += `V${r2(y + h - br)}`;
    if (br) p += `C${r2(x + w)} ${r2(y + h - br + br * k)} ${r2(x + w - br + br * k)} ${r2(y + h)} ${r2(x + w - br)} ${r2(y + h)}`;
    p += `H${r2(x + bl)}`;
    if (bl) p += `C${r2(x + bl - bl * k)} ${r2(y + h)} ${r2(x)} ${r2(y + h - bl + bl * k)} ${r2(x)} ${r2(y + h - bl)}`;
    p += `V${r2(y + tl)}`;
    if (tl) p += `C${r2(x)} ${r2(y + tl - tl * k)} ${r2(x + tl - tl * k)} ${r2(y)} ${r2(x + tl)} ${r2(y)}`;
    return p + 'Z';
  }

  function dashFor(style, w) {
    w = Math.max(w, 0.5);
    switch (style) {
      case 'dashed': return { dash: [r2(w * 4 + 1), r2(w * 2.5 + 1)], cap: 'butt' };
      case 'dotted': return { dash: [0.01, r2(w * 2 + 1.2)], cap: 'round' };
      case 'dashdot': return { dash: [r2(w * 4 + 1), r2(w * 1.8 + 1), r2(w), r2(w * 1.8 + 1)], cap: 'butt' };
      default: return { dash: null, cap: 'butt' };
    }
  }

  function ellipsize(key, str, size, maxW) {
    if (FM.measure(key, str, size) <= maxW) return str;
    const ell = FM.has(key, '…') ? '…' : '...';
    let s = str;
    while (s.length > 1 && FM.measure(key, s.replace(/\s+$/, '') + ell, size) > maxW) s = s.slice(0, -1);
    return s.replace(/\s+$/, '') + ell;
  }

  // Split a name over at most two lines so that both fit in maxW; null if impossible.
  function wrapName(key, text, size, maxW) {
    if (FM.measure(key, text, size) <= maxW) return [text];
    const words = text.split(' ');
    let best = null, bestW = Infinity;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
      const m = Math.max(FM.measure(key, a, size), FM.measure(key, b, size));
      if (m < bestW) { bestW = m; best = [a, b]; }
    }
    return best && bestW <= maxW ? best : null;
  }

  // Wrap text for label boxes: break at spaces and after hyphens, up to maxLines.
  function wrapLabel(key, text, size, maxW, maxLines) {
    const tokens = text.match(/[^\s-]+-?|\s+/g) || [text];
    const lines = [];
    let cur = '';
    for (const t of tokens) {
      if (/^\s+$/.test(t)) { if (cur) cur += ' '; continue; }
      const trial = cur + t;
      if (!cur || FM.measure(key, trial.replace(/\s+$/, ''), size) <= maxW) cur = trial;
      else { lines.push(cur.replace(/\s+$/, '')); cur = t; }
    }
    if (cur) lines.push(cur.replace(/\s+$/, ''));
    if (lines.length > maxLines) return null;
    return lines.every(l => FM.measure(key, l, size) <= maxW) ? lines : null;
  }

  // ---------- the ancestor tree ----------
  function buildTree(model, rootId, S) {
    const nodes = [];
    function build(id, gen, path) {
      const person = model.indis.get(id);
      const node = { person, gen, father: null, mother: null, fam: null, placeholder: false };
      nodes.push(node);
      if (gen < S.generations) {
        const fam = G.gedcom.parentFamily(model, person);
        if (fam) {
          node.fam = fam;
          const hOk = fam.husb && !path.has(fam.husb), wOk = fam.wife && !path.has(fam.wife);
          if (hOk) { path.add(fam.husb); node.father = build(fam.husb, gen + 1, path); path.delete(fam.husb); }
          if (wOk) { path.add(fam.wife); node.mother = build(fam.wife, gen + 1, path); path.delete(fam.wife); }
          if (S.missing === 'placeholder' && !!hOk !== !!wOk) {
            const ph = { person: null, gen: gen + 1, father: null, mother: null, placeholder: true };
            nodes.push(ph);
            if (hOk) node.mother = ph; else node.father = ph;
          }
        }
      }
      return node;
    }
    const root = build(rootId, 0, new Set([rootId]));
    return { root, nodes, maxGen: nodes.reduce((m, n) => Math.max(m, n.gen), 0) };
  }

  // Reingold–Tilford style placement for a binary ancestor tree; each row has its own box width.
  function layoutX(node, M, hgap) {
    const w = M[node.gen].w;
    const parents = [node.father, node.mother].filter(Boolean);
    if (!parents.length) { node.L = [-w / 2]; node.R = [w / 2]; return; }
    parents.forEach(p => layoutX(p, M, hgap));
    if (parents.length === 1) {
      const p = parents[0];
      p.dx = 0;
      node.L = [-w / 2].concat(p.L);
      node.R = [w / 2].concat(p.R);
      return;
    }
    const f = node.father, m = node.mother;
    let d = 0;
    const rows = Math.min(f.L.length, m.L.length);
    for (let k = 0; k < rows; k++) d = Math.max(d, f.R[k] - m.L[k] + hgap);
    f.dx = -d / 2; m.dx = d / 2;
    node.L = [-w / 2]; node.R = [w / 2];
    const depth = Math.max(f.L.length, m.L.length);
    for (let k = 0; k < depth; k++) {
      const l = Math.min(k < f.L.length ? f.L[k] - d / 2 : Infinity, k < m.L.length ? m.L[k] + d / 2 : Infinity);
      const r = Math.max(k < f.R.length ? f.R[k] - d / 2 : -Infinity, k < m.R.length ? m.R[k] + d / 2 : -Infinity);
      node.L.push(l); node.R.push(r);
    }
  }

  // ---------- event/info text ----------
  const MARKS = {
    abbr: { b: 'b.', chr: 'chr.', d: 'd.', bur: 'bur.', m: 'm.' },
    symbols: { b: '*', chr: '~', d: '†', bur: 'bur.', m: 'm.' },
    words: { b: 'Born', chr: 'Christened', d: 'Died', bur: 'Buried', m: 'Married' }
  };
  function isLiving(p) {
    if (p.death || p.bur) return false;
    const y = F.yearOf(p.birth && p.birth.date);
    return y !== null && new Date().getFullYear() - y <= 110;
  }

  // ---------- the scene ----------
  function computeScene(model, rootId, S) {
    const tree = buildTree(model, rootId, S);
    const Gm = tree.maxGen;
    const nameKey = FM.key(S.nameFont, S.nameStyle);
    const infoKey = FM.key(S.infoFont, S.infoStyle);
    const labelKey = FM.key(S.labelFont === 'same' ? S.nameFont : S.labelFont, S.labelStyle);
    const hgap = S.hGap * PT;
    const items = [];
    const P = (d, o) => items.push(Object.assign({ t: 'path', d }, o));
    const T = (x, y, str, font, size, color, extra) => items.push(Object.assign({ t: 'text', x: r2(x), y: r2(y), str, font, size: r2(size), color }, extra));

    const markFor = kind => {
      const set = MARKS[S.eventMarks] || MARKS.abbr;
      const t = set[kind];
      return [...t].every(ch => FM.has(infoKey, ch)) ? t : MARKS.abbr[kind];
    };

    // per-generation metrics
    const M = [];
    for (let g = 0; g <= Gm; g++) {
      const k = 1 - (S.shrink / 100) * (Gm > 0 ? g / Gm : 0);
      const rot = S.rotateGens > 0 && g >= 2 && g > Gm - S.rotateGens;
      M.push({ k, rot, w: (rot ? S.rotW : S.boxW) * PT * k, h: (rot ? S.rotH : S.boxH) * PT * k, nameSize: S.nameSize * k, infoSize: S.infoSize * k, pad: Math.max(3, 0.075 * PT * k) });
    }

    // ---- horizontal placement
    layoutX(tree.root, M, hgap);
    tree.root.x = 0;
    (function place(n) { for (const p of [n.father, n.mother]) if (p) { p.x = n.x + p.dx; place(p); } })(tree.root);
    let minX = Infinity, maxX = -Infinity;
    for (const n of tree.nodes) { minX = Math.min(minX, n.x - M[n.gen].w / 2); maxX = Math.max(maxX, n.x + M[n.gen].w / 2); }
    const treeW = maxX - minX;

    // ---- title
    const people = tree.nodes.filter(n => !n.placeholder).length;
    const rootPerson = tree.root.person;
    const rootName = F.displayName(rootPerson, Object.assign({}, S, { nameFormat: 'first-last', middleInitials: false }));
    const expand = s => String(s || '').replace(/\{name\}/g, rootName).replace(/\{people\}/g, people).replace(/\{gens\}/g, Gm);
    const titleText = S.showTitle ? FM.clean(nameKey, expand(S.title)) : '';
    const subText = S.showTitle ? FM.clean(infoKey, expand(S.subtitle)) : '';
    const titleSize = S.titleSize, subSize = Math.max(8, Math.min(16, S.titleSize * 0.4));
    let titleW = 0, titleBlockH = 0;
    if (titleText) {
      titleW = FM.measure(nameKey, titleText, titleSize);
      titleBlockH = titleSize * 0.85;
      if (subText) { titleW = Math.max(titleW, FM.measure(infoKey, subText, subSize)); titleBlockH += subSize * 1.75; }
      titleBlockH += Math.max(24, titleSize * 0.9);
    } else if (subText) {
      titleW = FM.measure(infoKey, subText, subSize); titleBlockH = subSize * 1.2 + 24;
    }

    // ---- columns / rows
    const labelColW = S.showLabels ? S.labelW * PT + 0.28 * PT : 0;
    const bodyW = labelColW + treeW;
    const contentW = Math.max(bodyW, titleW);
    const offX = (contentW - bodyW) / 2;
    const treeLeft = offX + labelColW;

    const marrInfo = n => {
      if (!S.marriage || !n.father || !n.mother || n.father.placeholder || n.mother.placeholder || !n.fam || !n.fam.marr) return null;
      const d = F.formatDate(n.fam.marr.date, S.dateFormat);
      const p = S.showPlaces ? F.formatPlace(n.fam.marr.place, S.placeFormat) : '';
      return d || p ? { d: FM.clean(infoKey, d), p: FM.clean(infoKey, p), yr: FM.clean(infoKey, F.formatDate(n.fam.marr.date, 'year')) } : null;
    };
    const anyMarriage = tree.nodes.some(n => marrInfo(n));
    let rowGap = S.rowGap * PT;
    if (anyMarriage) {
      const bs = S.infoSize * M[Math.min(1, Gm)].k * 0.92;
      rowGap = Math.max(rowGap, bs * 1.22 * 2 + 5 + 14);
    }
    const top0 = titleBlockH;
    const rowTop = new Array(Gm + 1);
    if (S.direction === 'down') {
      rowTop[0] = top0;
      for (let g = 1; g <= Gm; g++) rowTop[g] = rowTop[g - 1] + M[g - 1].h + rowGap;
    } else {
      rowTop[Gm] = top0;
      for (let g = Gm - 1; g >= 0; g--) rowTop[g] = rowTop[g + 1] + M[g + 1].h + rowGap;
    }
    let contentH = 0;
    for (let g = 0; g <= Gm; g++) contentH = Math.max(contentH, rowTop[g] + M[g].h);

    for (const n of tree.nodes) { n.cx = treeLeft + (n.x - minX); n.y = rowTop[n.gen]; n.w = M[n.gen].w; n.h = M[n.gen].h; }

    // ---- colours
    const fillOf = n => !n.person ? S.bgColor : n.person.sex === 'F' ? S.femaleFill : n.person.sex === 'M' ? S.maleFill : S.unknownFill;
    const outlineOf = fill => S.outlineAuto ? (C.luminance(fill) > 0.28 ? C.darken(fill, 0.38) : C.lighten(fill, 0.5)) : S.outlineColor;
    const bandOf = fill => C.luminance(fill) > 0.28 ? C.darken(fill, 0.1) : C.lighten(fill, 0.14);

    // ---- title items
    if (titleText) {
      T(contentW / 2 - FM.measure(nameKey, titleText, titleSize) / 2, titleSize * 0.85, titleText, nameKey, titleSize, S.nameColor);
      if (subText) T(contentW / 2 - FM.measure(infoKey, subText, subSize) / 2, titleSize * 0.85 + subSize * 1.75, subText, infoKey, subSize, S.infoColor);
    } else if (subText) {
      T(contentW / 2 - FM.measure(infoKey, subText, subSize) / 2, subSize, subText, infoKey, subSize, S.infoColor);
    }

    // ---- connectors (one compound path, drawn under the boxes)
    const lw = S.lineW, lineDash = dashFor(S.lineStyle, lw);
    let conn = '';
    const badges = [];
    for (const n of tree.nodes) {
      const pars = [n.father, n.mother].filter(Boolean);
      if (!pars.length) continue;
      const up = S.direction !== 'down';
      const dir = up ? 1 : -1;                                   // +1: child lies below parents
      const pm = M[n.gen + 1];
      const ya = up ? pars[0].y + pm.h : pars[0].y;              // parents' near edge
      const yc = up ? n.y : n.y + n.h;                           // child's near edge
      const ym = (ya + yc) / 2;
      const yaX = ya - dir * 1.5, ycX = yc + dir * 1.5;          // tuck ends under the boxes
      const cx = n.cx;
      if (pars.length === 1) {
        const px = pars[0].cx;
        if (Math.abs(px - cx) < 0.01 || S.lineShape === 'elbow' || S.lineShape === 'rounded') {
          conn += `M${r2(px)} ${r2(yaX)}V${r2(ycX)}`;
        } else conn += `M${r2(px)} ${r2(yaX)}C${r2(px)} ${r2(ym)} ${r2(cx)} ${r2(ym)} ${r2(cx)} ${r2(ycX)}`;
        continue;
      }
      const fx = n.father.cx, mx = n.mother.cx;
      switch (S.lineShape) {
        case 'elbow':
          conn += `M${r2(fx)} ${r2(yaX)}V${r2(ym)}H${r2(mx)}V${r2(yaX)}M${r2(cx)} ${r2(ym)}V${r2(ycX)}`;
          break;
        case 'curved':
          conn += `M${r2(fx)} ${r2(yaX)}C${r2(fx)} ${r2(ym)} ${r2(cx)} ${r2(ym)} ${r2(cx)} ${r2(ycX)}M${r2(mx)} ${r2(yaX)}C${r2(mx)} ${r2(ym)} ${r2(cx)} ${r2(ym)} ${r2(cx)} ${r2(ycX)}`;
          break;
        case 'straight':
          conn += `M${r2(fx)} ${r2(yaX)}L${r2(cx)} ${r2(ycX)}M${r2(mx)} ${r2(yaX)}L${r2(cx)} ${r2(ycX)}`;
          break;
        default: { // rounded
          const rho = Math.max(0, Math.min(11, Math.abs(ym - ya) - 1, (mx - fx) / 2 - 1));
          const kr = KAPPA * rho, y1 = ym - dir * rho;
          conn += `M${r2(fx)} ${r2(yaX)}V${r2(y1)}C${r2(fx)} ${r2(y1 + dir * kr)} ${r2(fx + rho - kr)} ${r2(ym)} ${r2(fx + rho)} ${r2(ym)}`
            + `H${r2(mx - rho)}C${r2(mx - rho + kr)} ${r2(ym)} ${r2(mx)} ${r2(y1 + dir * kr)} ${r2(mx)} ${r2(y1)}V${r2(yaX)}`
            + `M${r2(cx)} ${r2(ym)}V${r2(ycX)}`;
        }
      }
      const mi = marrInfo(n);
      if (mi) badges.push({ n, mi, cx, ym, span: mx - fx });
    }
    if (conn && lw > 0) P(conn, { fill: null, stroke: S.lineColor, sw: lw, dash: lineDash.dash, cap: lineDash.cap });

    // ---- fitting text into a box
    function fitContent(nameStr, lines, m) {
      const maxW = m.w - 2 * m.pad;
      const band = S.nameBand;
      const padB = Math.max(3, m.pad * 0.75), padI = m.pad * 0.6;
      const heightOf = (nl, ns, L, is) => band
        ? nl.length * ns * NL + 2 * padB + (L.length ? L.length * is * IL + 2 * padI : 0)
        : nl.length * ns * NL + (L.length ? is * 0.55 + L.length * is * IL : 0);
      const avail = band ? m.h : m.h - 2 * m.pad;
      // Keep type sizes consistent across a row: shrink only a little, then ellipsise, then drop
      // low-priority lines (places before dates); only as a last resort shrink the name further.
      const dropLines = (arr, k) => {
        const L = arr.slice();
        for (let i = 0; i < k && L.length; i++) {
          let idx = -1, mp = -1;
          L.forEach((l, j) => { if (l.prio >= mp) { mp = l.prio; idx = j; } });
          L.splice(idx, 1);
        }
        return L;
      };
      for (const minN of [0.85, 0.6]) {
        for (let drop = 0; drop <= lines.length; drop++) {
          const L = dropLines(lines, drop);
          for (const [fi, ell] of [[1, false], [0.92, false], [0.85, false], [0.85, true]]) {
            const is = m.infoSize * fi;
            if (!ell && !L.every(l => FM.measure(infoKey, l.text, is) <= maxW)) continue;
            const LL = ell ? L.map(l => ({ text: ellipsize(infoKey, l.text, is, maxW), prio: l.prio })) : L;
            for (let fn = 1; fn >= minN - 1e-9; fn -= 0.05) {
              const ns = m.nameSize * fn;
              const nl = wrapName(nameKey, nameStr, ns, maxW);
              if (!nl) continue;
              if (heightOf(nl, ns, LL, is) <= avail) return { ns, is, nl, lines: LL, padB, padI, band };
            }
          }
        }
      }
      const ns = m.nameSize * 0.6;
      return { ns, is: m.infoSize * 0.85, nl: [ellipsize(nameKey, nameStr, ns, maxW)], lines: [], padB, padI, band };
    }

    function infoLines(p) {
      const lines = [];
      if (S.hideLiving && isLiving(p)) return { lines: [{ text: 'Living', prio: 1 }], hidden: true };
      const ev = (primary, fb, kindP, kindF) => {
        if (primary && (primary.date || primary.place)) return { kind: kindP, ev: primary };
        if (S.fallbackEvents && fb && (fb.date || fb.place)) return { kind: kindF, ev: fb };
        return null;
      };
      const add = (e, show) => {
        if (!e || !show) return;
        const d = FM.clean(infoKey, F.formatDate(e.ev.date, S.dateFormat));
        const pl = S.showPlaces ? FM.clean(infoKey, F.formatPlace(e.ev.place, S.placeFormat)) : '';
        const mk = markFor(e.kind);
        if (S.infoLayout === 'single') {
          const body = [d, pl].filter(Boolean).join(' · ');
          if (body) lines.push({ text: mk + ' ' + body, prio: pl ? 2 : 1 });
        } else if (d) {
          lines.push({ text: mk + ' ' + d, prio: 1 });
          if (pl) lines.push({ text: pl, prio: 2 });
        } else if (pl) lines.push({ text: mk + ' ' + pl, prio: 2 });
      };
      add(ev(p.birth, p.chr, 'b', 'chr'), S.showBirth);
      add(ev(p.death, p.bur, 'd', 'bur'), S.showDeath);
      return { lines, hidden: false };
    }

    // ---- boxes
    const boxes = [];
    const sw0 = S.boxLine, boxDash = dashFor(S.boxStyle, sw0);
    function boxShapes(x, y, w, h, fill, stroke, sw, style, pid, band) {
      const r = S.radius;
      if (S.shadow > 0 && fill !== 'none') P(rrPath(x + S.shadow, y + S.shadow, w, h, r), { fill: '#000000', op: 0.17, pid });
      if (fill !== 'none') P(rrPath(x, y, w, h, r), { fill, pid });
      if (band) P(band.rot ? rrPath(x, y, band.h, h, r, [1, 0, 0, 1]) : rrPath(x, y, w, band.h, r, [1, 1, 0, 0]), { fill: band.fill, pid });
      if (sw > 0 && style !== 'none') {
        if (style === 'double') {
          const l = Math.max(0.5, sw * 0.7), o = l * 1.1;
          P(rrPath(x - o, y - o, w + 2 * o, h + 2 * o, r + o), { stroke, sw: l, pid });
          if (w > 4 * o && h > 4 * o) P(rrPath(x + o, y + o, w - 2 * o, h - 2 * o, Math.max(0, r - o)), { stroke, sw: l, pid });
        } else {
          const ds = dashFor(style, sw);
          P(rrPath(x, y, w, h, r), { stroke, sw, dash: ds.dash, cap: ds.cap, pid });
        }
      }
    }

    for (const n of tree.nodes) {
      const m = M[n.gen];
      const x = n.cx - n.w / 2, y = n.y;
      if (n.placeholder) {
        const ds = dashFor('dashed', 1);
        P(rrPath(x, y, n.w, n.h, S.radius), { fill: S.bgColor });
        P(rrPath(x, y, n.w, n.h, S.radius), { stroke: C.mix(S.infoColor, S.bgColor, 0.45), sw: 1, dash: ds.dash, cap: ds.cap });
        const t = 'Unknown', sz = m.infoSize * 1.1;
        T(n.cx - FM.measure(infoKey, t, sz) / 2, y + n.h / 2 + FM.capHeight(infoKey) * sz / 2, t, infoKey, sz, S.infoColor, { op: 0.55 });
        continue;
      }
      const p = n.person, pid = p.id;
      const fill = fillOf(n);
      const isRoot = n === tree.root;
      let stroke = outlineOf(fill), sw = sw0, style = S.boxStyle;
      if (isRoot && S.rootHighlight) { stroke = S.rootAccent; sw = Math.max(sw0 * 1.6, 2); if (style === 'none') style = 'solid'; }
      const nameStr = FM.clean(nameKey, F.displayName(p, S));
      const { lines } = infoLines(p);
      // rotated boxes are laid out in a local frame (w = long side) and mapped back to the page
      const loc = m.rot ? { w: n.h, h: n.w, nameSize: m.nameSize, infoSize: m.infoSize, pad: m.pad } : m;
      const fit = fitContent(nameStr, lines, loc);
      const nameH = fit.nl.length * fit.ns * NL, infoH = fit.lines.length * fit.is * IL;
      const band = fit.band ? { h: Math.min(loc.h, nameH + 2 * fit.padB), fill: bandOf(fill), rot: m.rot } : null;
      boxShapes(x, y, n.w, n.h, fill, stroke, sw, style, pid, band);
      if (isRoot && S.rootHighlight) {
        const o = 3.2 + sw / 2;
        P(rrPath(x - o, y - o, n.w + 2 * o, n.h + 2 * o, S.radius + o), { stroke: S.rootAccent, sw: 0.9, op: 0.65, pid });
      }
      const capN = FM.capHeight(nameKey), capI = FM.capHeight(infoKey);
      let ny, iy;
      if (band) { ny = fit.padB; iy = band.h + (loc.h - band.h - infoH) / 2; }
      else {
        const gap = fit.lines.length ? fit.is * 0.55 : 0;
        ny = (loc.h - (nameH + gap + infoH)) / 2;
        iy = ny + nameH + gap;
      }
      const mapPt = m.rot ? (lx, ly) => [x + ly, y + n.h - lx] : (lx, ly) => [x + lx, y + ly];
      const ex = m.rot ? { pid, rot: -90 } : { pid };
      fit.nl.forEach((t, i) => {
        const base = ny + i * fit.ns * NL + (fit.ns * NL) / 2 + capN * fit.ns / 2;
        const [gx, gy] = mapPt(loc.w / 2 - FM.measure(nameKey, t, fit.ns) / 2, base);
        T(gx, gy, t, nameKey, fit.ns, S.nameColor, ex);
      });
      fit.lines.forEach((l, i) => {
        const base = iy + i * fit.is * IL + (fit.is * IL) / 2 + capI * fit.is / 2;
        const [gx, gy] = mapPt(loc.w / 2 - FM.measure(infoKey, l.text, fit.is) / 2, base);
        T(gx, gy, l.text, infoKey, fit.is, S.infoColor, ex);
      });
      boxes.push({ pid, x, y, w: n.w, h: n.h, gen: n.gen });
    }

    // ---- marriage badges (after boxes so they sit on top of the connectors)
    if (badges.length) {
      const byRow = new Map();
      for (const b of badges) { const a = byRow.get(b.n.gen) || []; a.push(b); byRow.set(b.n.gen, a); }
      for (const arr of byRow.values()) {
        arr.sort((a, b) => a.cx - b.cx);
        arr.forEach((b, i) => {
          const dl = i > 0 ? b.cx - arr[i - 1].cx : Infinity, dr = i < arr.length - 1 ? arr[i + 1].cx - b.cx : Infinity;
          b.maxW = Math.min(b.span - 10, Math.min(dl, dr) - 6, M[b.n.gen + 1].w * 2.6);
        });
      }
      for (const b of badges) {
        const bs = S.infoSize * M[b.n.gen + 1].k * 0.92;
        const mk = markFor('m');
        const hpad = 4, vpad = 2.5;
        const build = (d, pl) => { const l = []; if (d) { l.push(mk + ' ' + d); if (pl) l.push(pl); } else if (pl) l.push(mk + ' ' + pl); return l; };
        const cands = [build(b.mi.d, b.mi.p), build(b.mi.d, ''), build(b.mi.yr, '')].filter(l => l.length);
        const widest = l => Math.max(...l.map(t => FM.measure(infoKey, t, bs)));
        let ls = cands.find(l => widest(l) <= b.maxW - 2 * hpad);
        if (!ls) { if (b.maxW < 60) continue; ls = cands[0].map(t => ellipsize(infoKey, t, bs, b.maxW - 2 * hpad)); }
        const tw = Math.max(...ls.map(t => FM.measure(infoKey, t, bs)));
        const bw = tw + 2 * hpad, bh = ls.length * bs * 1.22 + 2 * vpad;
        const bx = b.cx - bw / 2, by = b.ym - bh / 2;
        P(rrPath(bx, by, bw, bh, Math.min(6, bh / 2)), { fill: S.bgColor, stroke: S.lineColor, sw: 0.75 });
        const capI = FM.capHeight(infoKey);
        ls.forEach((t, i) => {
          const base = by + vpad + i * bs * 1.22 + (bs * 1.22) / 2 + capI * bs / 2;
          T(b.cx - FM.measure(infoKey, t, bs) / 2, base, t, infoKey, bs, S.infoColor);
        });
      }
    }

    // ---- generation labels
    const rows = [];
    for (let g = 0; g <= Gm; g++) rows.push({ gen: g, y: rowTop[g], h: M[g].h });
    if (S.showLabels) {
      const lw0 = S.labelW * PT;
      for (let g = 0; g <= Gm; g++) {
        const label = FM.clean(labelKey, F.genLabel(g, S.labelKind, S.rootLabel));
        const m = M[g], x = offX, y = rowTop[g];
        if (!label && !(S.labelGenNum && g > 0)) continue;
        const stroke = outlineOf(S.labelFill);
        boxShapes(x, y, lw0, m.h, S.labelFill, stroke, sw0, S.boxStyle, null, null);
        const maxW = lw0 - 2 * m.pad - 2;
        let ls = null, size = S.labelSize * m.k;
        const numTxt = S.labelGenNum && g > 0 ? 'Generation ' + g : '';
        for (let f = 1; f >= 0.55 && !ls; f -= 0.05) {
          size = S.labelSize * m.k * f;
          ls = wrapLabel(labelKey, label, size, maxW, 3);
        }
        if (!ls) { size = S.labelSize * m.k * 0.55; ls = [ellipsize(labelKey, label, size, maxW)]; }
        const lh = size * 1.18, numSize = size * 0.72, numH = numTxt ? numSize * 1.4 : 0;
        const total = ls.length * lh + numH;
        const y0 = y + (m.h - total) / 2, cap = FM.capHeight(labelKey);
        ls.forEach((t, i) => T(x + lw0 / 2 - FM.measure(labelKey, t, size) / 2, y0 + i * lh + lh / 2 + cap * size / 2, t, labelKey, size, S.labelText));
        if (numTxt) {
          const nt = FM.clean(infoKey, numTxt);
          T(x + lw0 / 2 - FM.measure(infoKey, nt, numSize) / 2, y0 + ls.length * lh + numH * 0.5 + FM.capHeight(infoKey) * numSize / 2, nt, infoKey, numSize, S.labelText, { op: 0.85 });
        }
      }
    }

    const fontsUsed = new Set(items.filter(i => i.t === 'text').map(i => i.font));
    return { items, rows, rowGap, boxes, contentW, contentH, fontsUsed, rootName, stats: { people, gens: Gm, nodes: tree.nodes.length }, tree };
  }

  // ---------- paper & page composition ----------
  function paperPts(S) {
    let [w, h] = S.paper === 'custom' ? [S.customW, S.customH] : G.settings.paper[S.paper];
    w = Math.max(1, w); h = Math.max(1, h);
    const lo = Math.min(w, h), hi = Math.max(w, h);
    return S.orient === 'portrait' ? [lo * PT, hi * PT] : [hi * PT, lo * PT];
  }

  const TILE_MARGIN = 0.5 * PT;
  // Plain PDF pages stop at 200 in (14,400 pt). Bigger pages use the PDF "UserUnit" scale factor (see render.js),
  // which Acrobat accepts up to 15,000,000 in.
  const MAX_PAGE = 15000000 * PT;

  // How many boxes will a chart of `gens` generations contain? (a pedigree repeats people whose lines cross, so this
  // can be far more than the number of different ancestors). counts[g] is the answer for g generations, g = 0..maxG.
  function slotCounts(model, rootId, S, maxG) {
    const memo = new Map(), placeholder = S.missing === 'placeholder';
    function cnt(id, r) {
      if (r <= 0) return 1;
      const key = id + '|' + r, hit = memo.get(key);
      if (hit !== undefined) return hit;
      let n = 1;
      const person = model.indis.get(id), fam = person && G.gedcom.parentFamily(model, person);
      if (fam) {
        const h = fam.husb && model.indis.has(fam.husb), w = fam.wife && model.indis.has(fam.wife);
        if (h) n += cnt(fam.husb, r - 1);
        if (w) n += cnt(fam.wife, r - 1);
        if (placeholder && !!h !== !!w) n += 1;
      }
      memo.set(key, n);
      return n;
    }
    const counts = [];
    for (let g = 0; g <= maxG; g++) counts.push(cnt(rootId, g));
    return counts;
  }

  function composePage(scene, S) {
    const m = S.margin * PT;
    const Lw = scene.contentW + 2 * m, Lh = scene.contentH + 2 * m;
    let W, H, s, lx = 0, ly = 0, tiles = null, note = '';
    if (S.pageMode === 'fit') {
      const [pw, ph] = paperPts(S), safe = 0.2 * PT;
      s = Math.min((pw - 2 * safe) / Lw, (ph - 2 * safe) / Lh, 2.5);
      W = pw; H = ph; lx = (W - Lw * s) / 2; ly = (H - Lh * s) / 2;
    } else if (S.pageMode === 'tile') {
      const [pw, ph] = paperPts(S);
      const uw = pw - 2 * TILE_MARGIN, uh = ph - 2 * TILE_MARGIN, colsWanted = Math.max(1, Math.round(S.tileAcross));
      s = Math.min(colsWanted * uw / Lw, 2.5);                         // never enlarge a small chart more than 2.5x
      const cols = Math.min(colsWanted, Math.max(1, Math.ceil(Lw * s / uw - 1e-6)));
      const rowsN = Math.max(1, Math.ceil(Lh * s / uh - 1e-6));
      W = cols * uw; H = rowsN * uh;
      tiles = { cols, rows: rowsN, uw, uh, tm: TILE_MARGIN, pw, ph };
    } else {
      s = 1;
      if (Lw > MAX_PAGE || Lh > MAX_PAGE) { s = Math.min(MAX_PAGE / Lw, MAX_PAGE / Lh); note = 'Shrunk to the largest page PDF allows (15,000,000 in)'; }
      W = Lw * s; H = Lh * s;
    }
    const ox = lx + m * s, oy = ly + m * s;

    // page-level decorations (physical coordinates)
    const pageItems = [{ t: 'path', d: `M0 0H${r2(W)}V${r2(H)}H0Z`, fill: S.bgColor }];
    if (S.bands) {
      for (const r of scene.rows) {
        if (r.gen % 2 === 0) continue;
        const y0 = oy + (r.y - scene.rowGap / 2) * s, h0 = (r.h + scene.rowGap) * s;
        pageItems.push({ t: 'path', d: `M0 ${r2(y0)}H${r2(W)}V${r2(y0 + h0)}H0Z`, fill: S.bandColor });
      }
    }
    if (S.frame && S.frameW > 0) {
      const f = m * 0.4 * s, fw = S.frameW * s;
      const x = lx + f, y = ly + f, w = Lw * s - 2 * f, h = Lh * s - 2 * f;
      const ds = dashFor(S.frameStyle, fw);
      if (S.frameStyle === 'double') {
        pageItems.push({ t: 'path', d: rrPath(x, y, w, h, 0), stroke: S.frameColor, sw: fw });
        const g = fw * 4;
        pageItems.push({ t: 'path', d: rrPath(x + g, y + g, w - 2 * g, h - 2 * g, 0), stroke: S.frameColor, sw: fw * 0.5 });
      } else if (S.frameStyle !== 'none') {
        pageItems.push({ t: 'path', d: rrPath(x, y, w, h, 0), stroke: S.frameColor, sw: fw, dash: ds.dash, cap: ds.cap });
      }
    }
    return { W, H, s, ox, oy, lx, ly, Lw, Lh, pageItems, items: scene.items, tiles, note, fontsUsed: scene.fontsUsed };
  }

  G.layout = { buildTree, computeScene, composePage, slotCounts, rrPath, dashFor, paperPts, PT };
})(typeof globalThis !== 'undefined' ? (globalThis.GT = globalThis.GT || {}) : (window.GT = window.GT || {}));
