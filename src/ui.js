/* The app: settings panel, person picker, live SVG preview, PDF export. */
(function () {
  'use strict';
  const GT = window.GT, FM = GT.fonts, F = GT.fmt;
  const defaults = GT.settings.defaults, THEMES = GT.settings.themes, PAPER = GT.settings.paper;
  const $ = (s, r) => (r || document).querySelector(s);

  function el(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null) e.append(kid);
    return e;
  }

  // ---------- fonts ----------
  FM.init(window.fontkit.default || window.fontkit);
  {
    const manifest = JSON.parse($('#font-manifest').textContent);
    const data = JSON.parse($('#font-data').textContent);
    for (const fam of manifest) {
      const d = {};
      for (const k of Object.values(fam.styles)) d[k] = data[k];
      FM.addFamily(fam, d);
    }
  }
  const faceLoaded = new Set();
  async function ensureFaces(keys) {
    const jobs = [];
    for (const k of keys) {
      if (faceLoaded.has(k)) continue;
      faceLoaded.add(k);
      const buf = FM.bytes(k).slice().buffer;
      const face = new FontFace('gt-' + k, buf);
      document.fonts.add(face);
      jobs.push(face.load().catch(e => console.warn('font failed', k, e)));
    }
    await Promise.all(jobs);
  }

  // ---------- settings ----------
  const LS_KEY = 'gedcom-tree-maker.settings.v1';
  const STYLE_KEYS = ['femaleFill', 'maleFill', 'unknownFill', 'bgColor', 'outlineAuto', 'outlineColor', 'lineColor', 'nameColor', 'infoColor', 'labelFill', 'labelText',
    'bands', 'bandColor', 'rootHighlight', 'rootAccent', 'radius', 'boxLine', 'boxStyle', 'shadow', 'nameBand', 'lineW', 'lineStyle', 'lineShape',
    'nameFont', 'nameStyle', 'nameSize', 'infoFont', 'infoStyle', 'infoSize', 'labelFont', 'labelStyle', 'labelSize', 'frame', 'frameStyle', 'frameW', 'frameColor'];

  function sanitize(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) {
      if (!(k in defaults) || typeof v !== typeof defaults[k]) continue;
      if (typeof v === 'number' && !isFinite(v)) continue;
      out[k] = v;
    }
    return out;
  }
  function fixFonts(s) {
    for (const k of ['nameFont', 'infoFont', 'labelFont']) {
      if (k === 'labelFont' && s[k] === 'same') continue;
      if (!FM.families.some(f => f.id === s[k])) s[k] = defaults[k];
    }
    return s;
  }
  let S = (() => {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch (e) { /* private mode */ }
    return fixFonts(Object.assign({}, defaults, sanitize(saved)));
  })();
  let saveTimer = 0;
  function saveSettings() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } }, 300);
  }

  // ---------- state ----------
  const state = { model: null, rootId: null, rootDepth: 0, fileName: '', people: [], depth: new Map(), page: null, scene: null, zoom: 'fit', ppp: 1, simple: false, clamp: null, boxes: 0 };
  // Charts bigger than this many boxes get a simplified preview; bigger than `hard` are cut back to fewer generations.
  const LIMITS = { fullDetail: 6000, hard: 100000 };

  // ---------- toast ----------
  let toastTimer = 0;
  function toast(msg, isErr) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'show' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = isErr ? 'err' : ''; }, isErr ? 6500 : 3200);
  }

  // ---------- panel schema ----------
  const R = (key, label, min, max, step, unit, o) => Object.assign({ type: 'range', key, label, min, max, step, unit }, o);
  const Num = (key, label, min, max, step, unit, o) => Object.assign({ type: 'number', key, label, min, max, step, unit }, o);
  const Sel = (key, label, options, o) => Object.assign({ type: 'select', key, label, options }, o);
  const Chk = (key, label, o) => Object.assign({ type: 'check', key, label }, o);
  const Col = (key, label, o) => Object.assign({ type: 'color', key, label }, o);
  const Txt = (key, label, o) => Object.assign({ type: 'text', key, label }, o);
  const FontF = (fk, sk, zk, label, min, max, step, o) => Object.assign({ type: 'font', fontKey: fk, styleKey: sk, sizeKey: zk, label, min, max, step }, o);

  const LINE_STYLES = [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted'], ['dashdot', 'Dash-dot']];
  const BOX_STYLES = LINE_STYLES.concat([['double', 'Double line'], ['none', 'No outline']]);

  const SECTIONS = [
    { id: 'colors', title: 'Colors', cols: true, fields: [
      Col('femaleFill', 'Female boxes'), Col('maleFill', 'Male boxes'), Col('unknownFill', 'Unknown / other'), Col('bgColor', 'Page background'),
      Col('nameColor', 'Name text'), Col('infoColor', 'Date & place text'), Col('lineColor', 'Connecting lines'), Col('labelFill', 'Generation label boxes'),
      Col('labelText', 'Generation label text'),
      Chk('outlineAuto', 'Box outlines: automatic darker shade of each box color'),
      Col('outlineColor', 'Box outline color', { when: s => !s.outlineAuto }),
      Chk('rootHighlight', 'Highlight the starting person'),
      Col('rootAccent', 'Highlight color', { when: s => s.rootHighlight }),
      Chk('bands', 'Tint every other generation row'),
      Col('bandColor', 'Row tint color', { when: s => s.bands })
    ] },
    { id: 'boxes', title: 'Boxes & spacing', fields: [
      R('boxW', 'Box width', 1.0, 3.5, 0.05, ' in'), R('boxH', 'Box height', 0.5, 2.2, 0.05, ' in'),
      R('radius', 'Corner roundness', 0, 24, 1, ' pt'),
      R('boxLine', 'Outline thickness', 0, 6, 0.25, ' pt'),
      Sel('boxStyle', 'Outline style', BOX_STYLES),
      R('shadow', 'Drop shadow', 0, 6, 0.5, ' pt'),
      Chk('nameBand', 'Shaded name band across the top of each box'),
      R('hGap', 'Space between boxes', 0.04, 0.8, 0.01, ' in'),
      R('rowGap', 'Space between generations', 0.25, 1.6, 0.05, ' in'),
      R('shrink', 'Make older generations smaller', 0, 50, 1, ' %'),
      R('rotateGens', 'Tall, narrow boxes for the oldest generations', 0, 12, 1, '',
        { fmt: v => v < 1 ? 'None' : v === 1 ? 'Oldest generation' : 'Oldest ' + v + ' generations', help: 'Text runs vertically. This makes very deep trees far narrower.' }),
      R('rotW', 'Tall box width', 0.4, 1.4, 0.02, ' in', { when: s => s.rotateGens > 0 }),
      R('rotH', 'Tall box height', 1.2, 4.5, 0.1, ' in', { when: s => s.rotateGens > 0 })
    ] },
    { id: 'lines', title: 'Connecting lines', fields: [
      R('lineW', 'Line thickness', 0, 6, 0.25, ' pt'),
      Sel('lineStyle', 'Line style', LINE_STYLES),
      Sel('lineShape', 'Line shape', [['rounded', 'Elbow with rounded corners'], ['elbow', 'Elbow with square corners'], ['curved', 'Curved'], ['straight', 'Straight diagonals']]),
      Chk('marriage', 'Show marriage date & place where the lines join')
    ] },
    { id: 'fonts', title: 'Fonts', fields: [
      FontF('nameFont', 'nameStyle', 'nameSize', 'Names', 6, 28, 0.5),
      FontF('infoFont', 'infoStyle', 'infoSize', 'Dates, places & marriage notes', 4, 16, 0.25),
      FontF('labelFont', 'labelStyle', 'labelSize', 'Generation labels & title', 6, 24, 0.5, { allowSame: true }),
      { type: 'button', label: 'Add your own font file…', action: () => $('#fileFont').click(), help: 'TrueType or OpenType (.ttf / .otf). It appears at the bottom of every font list.' }
    ] },
    { id: 'content', title: 'What each box shows', fields: [
      Chk('showBirth', 'Birth'), Chk('showDeath', 'Death'), Chk('showPlaces', 'Places (as well as dates)'),
      Chk('fallbackEvents', 'Use christening / burial if birth / death is missing'),
      Sel('infoLayout', 'Layout', [['stacked', 'Date on one line, place on the next'], ['single', 'Date · place on one line']]),
      Sel('eventMarks', 'Event markers', [['abbr', 'b.  d.  m.'], ['symbols', '*  †  m.'], ['words', 'Born  Died  Married']]),
      Sel('nameFormat', 'Name style', [['first-last', 'Mary Ann Smith'], ['first-LAST', 'Mary Ann SMITH'], ['last-first', 'Smith, Mary Ann']]),
      Chk('middleInitials', 'Shorten middle names to initials'),
      Sel('dateFormat', 'Date style', [['dmy', '12 Mar 1850'], ['mdy', 'Mar 12, 1850'], ['long', '12 March 1850'], ['usLong', 'March 12, 1850'], ['year', '1850  (year only)'], ['iso', '1850-03-12']]),
      Sel('placeFormat', 'Place style', [['full', 'Full place as written'], ['state', 'Town, State / Province'], ['country', 'Town, Country'], ['town', 'Town only']]),
      Chk('hideLiving', 'Hide dates & places of people who may be living'),
      Sel('missing', 'Unknown parents', [['hide', 'Leave out (compact)'], ['placeholder', 'Show a dashed “Unknown” box']])
    ] },
    { id: 'labels', title: 'Generation labels (left side)', fields: [
      Chk('showLabels', 'Show a label box for each generation'),
      R('labelW', 'Label box width', 0.8, 2.6, 0.05, ' in', { when: s => s.showLabels }),
      Txt('rootLabel', 'Label for the starting person’s row', { when: s => s.showLabels }),
      Sel('labelKind', 'Great-grandparent wording', [['ordinal', '2nd Great-Grandparents'], ['repeat', 'Great-Great-Grandparents']], { when: s => s.showLabels }),
      Chk('labelGenNum', 'Add “Generation 3” under each label', { when: s => s.showLabels })
    ] },
    { id: 'title', title: 'Title', fields: [
      Chk('showTitle', 'Show a title at the top'),
      Txt('title', 'Title', { when: s => s.showTitle, help: '{name} = starting person' }),
      Txt('subtitle', 'Subtitle', { when: s => s.showTitle, help: '{people} = number of ancestors, {gens} = generations' }),
      R('titleSize', 'Title size', 14, 72, 1, ' pt', { when: s => s.showTitle })
    ] },
    { id: 'page', title: 'Page & output', fields: [
      Sel('pageMode', 'Page', [['auto', 'Custom size — page grows to fit the tree'], ['fit', 'Fit to a paper size'], ['tile', 'Tile across several sheets']]),
      Sel('paper', 'Paper', Object.entries(PAPER).map(([k, v]) => [k, v[2]]), { when: s => s.pageMode !== 'auto' }),
      Sel('orient', 'Orientation', [['landscape', 'Landscape'], ['portrait', 'Portrait']], { when: s => s.pageMode !== 'auto' }),
      Num('customW', 'Custom width', 4, 15000000, 1, 'inches', { when: s => s.pageMode !== 'auto' && s.paper === 'custom', help: 'Any size up to 15,000,000 in. Pages over 200 in use the PDF “UserUnit” setting.' }),
      Num('customH', 'Custom height', 4, 15000000, 1, 'inches', { when: s => s.pageMode !== 'auto' && s.paper === 'custom' }),
      Num('tileAcross', 'Sheets across', 1, 1000, 1, 'sheets', { when: s => s.pageMode === 'tile', help: 'Each sheet gets trim marks; trim and tape them together.' }),
      R('margin', 'Margin around the chart', 0.1, 1.6, 0.05, ' in'),
      Chk('frame', 'Decorative border'),
      Sel('frameStyle', 'Border style', BOX_STYLES.filter(o => o[0] !== 'none'), { when: s => s.frame }),
      R('frameW', 'Border thickness', 0.25, 6, 0.25, ' pt', { when: s => s.frame }),
      Col('frameColor', 'Border color', { when: s => s.frame })
    ] },
    { id: 'settings', title: 'Save & reset settings', fields: [
      { type: 'button', label: 'Save settings to a file…', action: () => saveSettingsFile() },
      { type: 'button', label: 'Load settings from a file…', action: () => $('#fileSettings').click() },
      { type: 'button', label: 'Reset everything to the defaults', action: () => { S = Object.assign({}, defaults); syncControls(); refresh(); saveSettings(); toast('Settings reset.'); } },
      { type: 'note', text: 'Your settings are also remembered automatically in this browser.' }
    ] }
  ];

  // ---------- panel building ----------
  const panel = $('#panel');
  const controls = {};            // key -> { set(v) }
  const rowsWithWhen = [];

  function fontOptions(select, includeSame) {
    select.replaceChildren();
    if (includeSame) select.append(el('option', { value: 'same', text: 'Same as names' }));
    const cats = {};
    for (const f of FM.families) (cats[f.category] = cats[f.category] || []).push(f);
    for (const [cat, fams] of Object.entries(cats)) {
      const g = el('optgroup', { label: cat });
      for (const f of fams) g.append(el('option', { value: f.id, text: f.label }));
      select.append(g);
    }
  }
  const fontSelects = [];

  function changed(key) {
    if (STYLE_KEYS.includes(key) && S.theme !== 'custom') { S.theme = 'custom'; syncTheme(); }
    updateVisibility(); refresh(); saveSettings();
  }

  function buildField(f, body) {
    let node;
    const bind = (input, read, write) => {
      controls[f.key] = { set: v => write(v) };
      input.addEventListener('input', () => { S[f.key] = read(); if (f.type === 'range') out.value = fmtVal(f, S[f.key]); changed(f.key); });
    };
    let out;
    switch (f.type) {
      case 'color': {
        const inp = el('input', { type: 'color' });
        node = el('label', { class: 'f f-color' }, inp, el('span', { class: 'lbl', text: f.label }));
        bind(inp, () => inp.value, v => { inp.value = v; });
        break;
      }
      case 'check': {
        const inp = el('input', { type: 'checkbox' });
        node = el('label', { class: 'f f-check' }, inp, el('span', { text: f.label }));
        bind(inp, () => inp.checked, v => { inp.checked = !!v; });
        break;
      }
      case 'range': {
        const inp = el('input', { type: 'range', min: f.min, max: f.max, step: f.step });
        out = el('output');
        node = el('div', { class: 'f f-range' }, el('div', { class: 'top' }, el('span', { class: 'lbl', text: f.label }), out), inp, f.help ? el('span', { class: 'help', text: f.help }) : null);
        bind(inp, () => parseFloat(inp.value), v => { inp.value = v; out.value = fmtVal(f, parseFloat(inp.value)); });
        controls[f.key].setMax = m => { inp.max = String(Math.max(m, f.min)); inp.value = S[f.key]; out.value = fmtVal(f, parseFloat(inp.value)); };
        break;
      }
      case 'number': {
        const inp = el('input', { type: 'number', min: f.min, max: f.max, step: f.step });
        node = el('div', { class: 'f f-number' }, el('div', { class: 'top' }, el('span', { class: 'lbl', text: f.label }), el('span', { class: 'unit', text: f.unit || '' })), inp, f.help ? el('span', { class: 'help', text: f.help }) : null);
        controls[f.key] = { set: v => { inp.value = v; } };
        const commit = () => {
          let v = parseFloat(inp.value);
          if (!isFinite(v)) return;
          v = Math.min(f.max, Math.max(f.min, v));
          S[f.key] = v; changed(f.key);
        };
        inp.addEventListener('input', commit);
        inp.addEventListener('change', () => { inp.value = S[f.key]; });
        break;
      }
      case 'select': {
        const inp = el('select', {}, f.options.map(([v, t]) => el('option', { value: v, text: t })));
        node = el('div', { class: 'f f-select' }, el('span', { class: 'lbl', text: f.label }), inp, f.help ? el('span', { class: 'help', text: f.help }) : null);
        const numeric = typeof defaults[f.key] === 'number';
        bind(inp, () => numeric ? parseFloat(inp.value) : inp.value, v => { inp.value = String(v); });
        break;
      }
      case 'text': {
        const inp = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false' });
        node = el('div', { class: 'f f-text' }, el('span', { class: 'lbl', text: f.label }), inp, f.help ? el('span', { class: 'help', text: f.help }) : null);
        bind(inp, () => inp.value, v => { inp.value = v; });
        break;
      }
      case 'font': {
        const fsel = el('select'), ssel = el('select');
        fontSelects.push({ sel: fsel, same: !!f.allowSame });
        fontOptions(fsel, f.allowSame);
        const size = el('input', { type: 'range', min: f.min, max: f.max, step: f.step });
        const sizeOut = el('output');
        const rebuild = desired => {
          const fam = FM.family(fsel.value === 'same' ? S.nameFont : fsel.value);
          const avail = [['regular', 'Regular'], ['bold', 'Bold'], ['italic', 'Italic']].filter(([k]) => fam.styles[k]);
          ssel.replaceChildren(...avail.map(([k, t]) => el('option', { value: k, text: t })));
          ssel.value = avail.some(([k]) => k === desired) ? desired : 'regular';
          return ssel.value;
        };
        node = el('div', { class: 'f f-font' },
          el('div', { style: 'display:flex;justify-content:space-between' }, el('span', { class: 'lbl', text: f.label }), sizeOut),
          el('div', { class: 'fontrow' }, fsel, ssel), size);
        controls[f.fontKey] = { set: v => { fsel.value = v; } };
        controls[f.styleKey] = { set: v => { rebuild(v); }, rebuild };
        controls[f.sizeKey] = { set: v => { size.value = v; sizeOut.value = v + ' pt'; } };
        fsel.addEventListener('input', () => {
          S[f.fontKey] = fsel.value; S[f.styleKey] = rebuild(S[f.styleKey]);
          if (f.fontKey === 'nameFont' && S.labelFont === 'same') S.labelStyle = controls.labelStyle.rebuild(S.labelStyle);
          changed(f.fontKey);
        });
        ssel.addEventListener('input', () => { S[f.styleKey] = ssel.value; changed(f.styleKey); });
        size.addEventListener('input', () => { S[f.sizeKey] = parseFloat(size.value); sizeOut.value = size.value + ' pt'; changed(f.sizeKey); });
        break;
      }
      case 'button': {
        node = el('div', { class: 'f' }, el('button', { class: 'btn small', type: 'button', text: f.label, onclick: f.action }), f.help ? el('span', { class: 'help', text: f.help }) : null);
        break;
      }
      case 'note': node = el('p', { class: 'hint', text: f.text }); break;
    }
    if (f.when) rowsWithWhen.push({ node, when: f.when });
    body.append(node);
  }
  function fmtVal(f, v) {
    if (f.fmt) return f.fmt(v);
    const dec = f.step < 0.1 ? 2 : f.step < 1 ? 2 : 0;
    return (f.step >= 1 ? String(Math.round(v)) : Number(v).toFixed(dec).replace(/(\.\d)0$/, '$1')) + (f.unit || '');
  }
  function updateVisibility() { for (const r of rowsWithWhen) r.node.hidden = !r.when(S); }
  function syncControls() {
    for (const [k, c] of Object.entries(controls)) if (k in S) c.set(S[k]);
    controls.labelStyle.set(S.labelStyle);            // depends on the name font when "same as names"
    syncTheme(); updateVisibility();
  }

  // --- theme + person sections (custom)
  const themeSel = el('select');
  function syncTheme() {
    themeSel.replaceChildren();
    if (S.theme === 'custom') themeSel.append(el('option', { value: 'custom', text: 'Custom (your changes)' }));
    for (const [id, t] of Object.entries(THEMES)) themeSel.append(el('option', { value: id, text: t.label }));
    themeSel.value = S.theme in THEMES || S.theme === 'custom' ? S.theme : 'custom';
  }
  themeSel.addEventListener('change', () => {
    const t = THEMES[themeSel.value]; if (!t) return;
    for (const k of STYLE_KEYS) S[k] = defaults[k];
    for (const [k, v] of Object.entries(t)) if (k !== 'label') S[k] = v;
    S.theme = themeSel.value;
    syncControls(); refresh(); saveSettings();
  });

  const search = el('input', { type: 'text', placeholder: 'Search people by name…', autocomplete: 'off', spellcheck: 'false', disabled: true });
  const plist = el('div', { id: 'plist', role: 'listbox', 'aria-label': 'People in the file' });
  const fileName = el('span', { class: 'name', text: 'No file open' });
  const chosen = el('div', { class: 'chosen', hidden: true });
  const plCount = el('span', { class: 'help' });

  function buildPanel() {
    const personBody = el('div', { class: 'sec-body' },
      el('div', { class: 'filebar' }, el('button', { class: 'btn small', type: 'button', text: 'Open GEDCOM…', onclick: () => $('#fileGed').click() }), fileName),
      search, plist, plCount, chosen);
    const personSec = el('details', { class: 'sec', open: true }, el('summary', { text: '1 · Choose the person' }), personBody);
    panel.append(personSec);

    // Tree options (generations / direction) live in the same section
    const treeFields = [
      R('generations', 'Generations to show', 1, 12, 1, '', { help: 'Parents = 1, grandparents = 2, and so on. The slider reaches as far back as this person’s ancestors do in the file.' }),
      { type: 'button', label: 'Show every generation in the file', action: () => { if (!state.rootDepth) return; S.generations = state.rootDepth; syncControls(); refresh(); saveSettings(); } },
      Sel('direction', 'Tree direction', [['up', 'Person at bottom, ancestors above'], ['down', 'Person at top, ancestors below']])
    ];
    for (const f of treeFields) buildField(f, personBody);

    const themeSec = el('details', { class: 'sec', open: true }, el('summary', { text: '2 · Look & feel' }),
      el('div', { class: 'sec-body' }, el('div', { class: 'f' }, el('span', { class: 'lbl', text: 'Start from a theme, then adjust anything below' }), themeSel)));
    panel.append(themeSec);

    for (const sec of SECTIONS) {
      const body = el('div', { class: 'sec-body' + (sec.cols ? ' cols' : '') });
      for (const f of sec.fields) buildField(f, body);
      panel.append(el('details', { class: 'sec', open: sec.id === 'colors' }, el('summary', { text: sec.title }), body));
    }
    // About & licenses (the full texts travel inside this file, as the font and library licenses ask)
    const pre = el('pre', { class: 'licenses' });
    const about = el('details', { class: 'sec' }, el('summary', { text: 'About & licenses' }),
      el('div', { class: 'sec-body' },
        el('p', { class: 'hint' }, 'Free, open-source software (MIT license). Source code and updates: ',
          el('a', { href: 'https://github.com/KarlMcB/gedcom-tree-pdf', target: '_blank', rel: 'noopener', text: 'github.com/KarlMcB/gedcom-tree-pdf' }), '.'),
        el('p', { class: 'hint', text: 'Bundled fonts and libraries keep their own licenses, listed below.' }), pre));
    about.addEventListener('toggle', () => { if (about.open && !pre.textContent) pre.textContent = ($('#license-text') || {}).textContent || ''; });
    panel.append(about);
  }
  buildPanel();
  function refreshFontLists() {
    for (const { sel, same } of fontSelects) { const v = sel.value; fontOptions(sel, same); sel.value = v; }
  }

  // ---------- people ----------
  const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function indexPeople() {
    const memo = new Map();
    const list = [];
    for (const p of state.model.indis.values()) {
      const nm = F.displayName(p, { nameFormat: 'first-last', middleInitials: false });
      const by = F.yearOf(p.birth && p.birth.date), dy = F.yearOf(p.death && p.death.date);
      const depth = GT.gedcom.ancestorDepth(state.model, p.id, memo);
      list.push({ id: p.id, name: nm, sort: norm((p.name.surname || '~') + ' ' + p.name.given), hay: norm(nm + ' ' + p.name.surname + ' ' + p.id.replace(/@/g, '')),
        years: by || dy ? (by || '?') + '–' + (dy || (p.death ? '?' : '')) : '', depth });
    }
    list.sort((a, b) => a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0);
    state.people = list; state.depth = memo;
  }
  function renderPeople() {
    if (!state.people.length) { plist.replaceChildren(el('div', { class: 'pempty', text: 'Open a GEDCOM file to see the people in it.' })); plCount.textContent = ''; return; }
    const q = norm(search.value).split(/\s+/).filter(Boolean);
    const list = q.length ? state.people.filter(p => q.every(t => p.hay.includes(t))) : state.people;
    const shown = list.slice(0, 150);
    const sel = state.people.find(p => p.id === state.rootId);
    if (sel && !shown.includes(sel)) shown.unshift(sel);               // always keep the chosen person visible
    if (!shown.length) plist.replaceChildren(el('div', { class: 'pempty', text: 'No one matches that search.' }));
    else plist.replaceChildren(...shown.map(p => el('button', { class: 'pitem', type: 'button', role: 'option', 'data-id': p.id, 'aria-selected': p.id === state.rootId ? 'true' : 'false', onclick: () => setRoot(p.id) },
      el('span', { class: 'pn', text: p.name }), el('span', { class: 'py', text: p.years || ' ' }),
      p.depth ? el('span', { class: 'pg', text: p.depth + (p.depth === 1 ? ' gen.' : ' gens.') }) : null)));
    plCount.textContent = list.length > 150 ? `Showing the first 150 of ${list.length.toLocaleString()} — type to narrow down.` : `${list.length.toLocaleString()} ${list.length === 1 ? 'person' : 'people'}`;
  }
  search.addEventListener('input', renderPeople);

  function setRoot(id) {
    if (!state.model || !state.model.indis.has(id)) return;
    state.rootId = id;
    const info = state.people.find(p => p.id === id);
    state.rootDepth = info.depth;
    for (const k of ['generations', 'rotateGens']) if (controls[k] && controls[k].setMax) controls[k].setMax(Math.max(info.depth, 1));
    chosen.hidden = false;
    chosen.replaceChildren(el('b', { text: info.name }), ` ${info.years ? '(' + info.years + ') ' : ''}— ${info.depth ? info.depth + ' generation' + (info.depth === 1 ? '' : 's') + ' of ancestors in this file' : 'no parents recorded in this file'}.`);
    renderPeople();
    const cur = plist.querySelector('[aria-selected=true]');
    if (cur) plist.scrollTop = Math.max(0, cur.offsetTop - plist.offsetTop - 40);
    refresh(true);
  }

  // ---------- loading files ----------
  function loadBytes(bytes, name) {
    let model;
    try { model = GT.gedcom.load(bytes); } catch (e) { console.error(e); toast('Sorry, that file could not be read as GEDCOM.', true); return; }
    if (!model.indis.size) { toast('No people were found in that file. Is it a GEDCOM (.ged) file?', true); return; }
    state.model = model; state.fileName = name;
    indexPeople();
    fileName.textContent = `${name} — ${model.indis.size.toLocaleString()} people`;
    search.disabled = false; search.value = '';
    let best = state.people.find(p => p.id === model.indis.keys().next().value);
    if (best.depth === 0) { const deepest = state.people.reduce((a, b) => b.depth > a.depth ? b : a, best); if (deepest.depth > 0) best = deepest; }
    $('#empty').hidden = true;
    setRoot(best.id);
  }
  async function loadFile(file) {
    if (!file) return;
    loadBytes(new Uint8Array(await file.arrayBuffer()), file.name);
  }
  $('#btnOpen').onclick = $('#btnOpen2').onclick = () => $('#fileGed').click();
  $('#fileGed').addEventListener('change', e => { loadFile(e.target.files[0]); e.target.value = ''; });
  const loadSample = () => loadBytes(new TextEncoder().encode($('#sample-ged').textContent), 'Sample family (fictional).ged');
  $('#btnSample').onclick = $('#btnSample2').onclick = loadSample;
  let dragDepth = 0;
  window.addEventListener('dragenter', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { dragDepth++; document.body.classList.add('dragging'); e.preventDefault(); } });
  window.addEventListener('dragover', e => { e.preventDefault(); });
  window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) document.body.classList.remove('dragging'); });
  window.addEventListener('drop', e => { e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragging'); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) loadFile(f); });

  // user fonts
  $('#fileFont').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const fam = FM.addUserFont(f.name.replace(/\.[^.]+$/, ''), new Uint8Array(await f.arrayBuffer()));
      refreshFontLists(); syncControls();
      toast(`Added “${fam.label}” — pick it from any font list.`);
    } catch (err) { toast('That font file could not be read. Try a .ttf or .otf file.', true); }
  });

  // settings files
  function saveSettingsFile() {
    download(new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' }), 'family-tree-settings.json');
  }
  $('#fileSettings').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const obj = sanitize(JSON.parse(await f.text()));
      S = fixFonts(Object.assign({}, defaults, obj)); syncControls(); refresh(); saveSettings(); toast('Settings loaded.');
    } catch (err) { toast('That does not look like a settings file.', true); }
  });

  function download(blob, name) {
    const a = el('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // ---------- rendering ----------
  const host = $('#pageHost'), viewport = $('#viewport');
  let token = 0, pending = 0;
  function refresh(immediate) {
    clearTimeout(pending);
    pending = setTimeout(render, immediate ? 0 : 60);
  }
  async function render() {
    if (!state.model || !state.rootId) return;
    const my = ++token;
    try {
      // How many boxes would this be? A pedigree repeats people whose lines cross, so it can be far more than the
      // number of different ancestors. Past `hard` boxes the chart is cut back to the generations that fit.
      const gens = Math.min(Math.max(1, Math.round(S.generations)), Math.max(state.rootDepth, 1));
      const counts = GT.layout.slotCounts(state.model, state.rootId, S, gens);
      let shown = gens, use = S;
      while (shown > 1 && counts[shown] > LIMITS.hard) shown--;
      if (shown < gens) use = Object.assign({}, S, { generations: shown });
      const boxes = counts[shown];
      if (boxes > 3000) {
        $('#info').textContent = `Laying out ${boxes.toLocaleString()} boxes…`;
        await new Promise(r => setTimeout(r, 30));
        if (my !== token) return;
      }
      const scene = GT.layout.computeScene(state.model, state.rootId, use);
      const page = GT.layout.composePage(scene, use);
      await ensureFaces(page.fontsUsed);
      if (my !== token) return;
      state.scene = scene; state.page = page; state.boxes = boxes; state.simple = boxes > LIMITS.fullDetail;
      state.clamp = shown < gens ? { asked: gens, shown, boxes: counts[gens] } : null;
      host.innerHTML = GT.render.toSvg(page, { tileGrid: true, simple: state.simple });
      host.hidden = false;
      $('#btnPdf').disabled = false; $('#btnSvg').disabled = false;
      applyZoom(true);
      updateInfo();
    } catch (err) {
      console.error(err);
      toast('Something went wrong drawing the chart: ' + (err && err.message ? err.message : err), true);
    }
  }

  const dim = pt => {
    const i = pt / 72;
    return i >= 1200 ? `${Math.round(i).toLocaleString()} in (${Math.round(i / 12).toLocaleString()} ft)` : `${i >= 100 ? i.toFixed(0) : i.toFixed(1)} in`;
  };
  function updateInfo() {
    const p = state.page, sc = state.scene, info = $('#info');
    info.replaceChildren();
    const add = (...parts) => info.append(...parts);
    const warn = t => el('span', { class: 'warn', text: t });
    add(el('b', { text: sc.rootName }), `  ·  ${sc.stats.people.toLocaleString()} people, ${sc.stats.gens} generation${sc.stats.gens === 1 ? '' : 's'}  ·  `);
    if (p.tiles) add(`${p.tiles.cols} × ${p.tiles.rows} sheets (${(p.tiles.cols * p.tiles.rows).toLocaleString()} pages)  ·  chart at ${Math.round(p.s * 100)}% size`);
    else add(`page ${dim(p.W)} × ${dim(p.H)}` + (S.pageMode === 'fit' ? `  ·  chart at ${Math.round(p.s * 100)}% size` : ''));
    const big = Math.max(p.W, p.H);
    if (p.note) add('  ·  ', warn(p.note));
    else if (big > 14400) add('  ·  ', `Over 200 in: saved as a large-format PDF page (UserUnit ×${GT.render.userUnitFor(p.W, p.H)}). “Tile across several sheets” prints it on ordinary paper.`);
    else if (S.pageMode === 'auto' && big > 48 * 72) add('  ·  ', warn('Very large page — try “Tile across several sheets”, fewer generations, or tall boxes for the oldest generations.'));
    if (state.clamp) add('  ·  ', warn(`Showing ${state.clamp.shown} of ${state.clamp.asked} generations — all ${state.clamp.asked} would need ${Math.round(state.clamp.boxes).toLocaleString()} boxes, more than can be drawn at once.`));
    if (state.simple) add('  ·  ', warn('Preview simplified (names hidden) because the chart is so large — the PDF has everything.'));
    if (S.generations > sc.stats.gens && !state.clamp && !sc.tree.nodes.some(n => n.gen === S.generations)) add('  ·  ', `(file has only ${sc.stats.gens})`);
  }

  // ---------- zoom / pan ----------
  function fitScale() {
    const p = state.page; if (!p) return 1;
    const vw = viewport.clientWidth - 48, vh = viewport.clientHeight - 48;
    return Math.max(MIN_PPP, Math.min(vw / p.W, vh / p.H, 4));
  }
  // Browsers stop drawing elements that are more than ~16 million CSS pixels across, so very large pages can't be
  // zoomed in as far as small ones. The lower limit is tiny so a banner many miles long can still be "fit".
  const MIN_PPP = 1e-7;
  const maxPpp = p => Math.min(8, 16e6 / Math.max(p.W, p.H));
  const pct = v => { const c = v * 96 / 72 * 100; return (c >= 10 ? String(Math.round(c)) : c >= 0.1 ? c.toFixed(1) : c.toPrecision(2)) + '%'; };
  function applyZoom(keepCenter) {
    const p = state.page; if (!p) return;
    const svg = host.firstElementChild; if (!svg) return;
    const prev = state.ppp;
    state.ppp = state.zoom === 'fit' ? fitScale() : Math.min(state.zoom, maxPpp(p));
    svg.style.width = p.W * state.ppp + 'px'; svg.style.height = p.H * state.ppp + 'px';
    $('#zLabel').textContent = state.zoom === 'fit' ? 'Fit' : pct(state.ppp);
    if (keepCenter && prev !== state.ppp && state.zoom !== 'fit') { /* scroll handled by caller */ }
  }
  function setZoom(z, cx, cy) {
    const p = state.page; if (!p) return;
    const before = state.ppp;
    state.zoom = z === 'fit' ? 'fit' : Math.max(MIN_PPP, Math.min(maxPpp(p), z));
    // keep the point under (cx,cy) fixed
    const rect = viewport.getBoundingClientRect();
    const px = (cx === undefined ? rect.left + rect.width / 2 : cx), py = (cy === undefined ? rect.top + rect.height / 2 : cy);
    const hostRect = host.getBoundingClientRect();
    const ux = (px - hostRect.left) / before, uy = (py - hostRect.top) / before;     // point in page points
    applyZoom();
    if (state.zoom !== 'fit') {
      const nh = host.getBoundingClientRect();
      viewport.scrollLeft += (nh.left + ux * state.ppp) - px;
      viewport.scrollTop += (nh.top + uy * state.ppp) - py;
    } else { viewport.scrollLeft = 0; viewport.scrollTop = 0; }
  }
  const step = f => setZoom(state.ppp * f);
  $('#zIn').onclick = () => step(1.25); $('#zOut').onclick = () => step(0.8);
  $('#zFit').onclick = () => setZoom('fit');
  // wide banners: make the chart as tall as the window and scroll sideways
  $('#zFitH').onclick = () => { if (!state.page) return; setZoom(Math.max(MIN_PPP, (viewport.clientHeight - 48) / state.page.H)); viewport.scrollLeft = 0; viewport.scrollTop = 0; }; $('#z100').onclick = () => setZoom(72 / 96);
  viewport.addEventListener('wheel', e => {
    if (!(e.ctrlKey || e.metaKey) || !state.page) return;
    e.preventDefault();
    setZoom(state.ppp * Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY);
  }, { passive: false });
  window.addEventListener('resize', () => { if (state.zoom === 'fit') applyZoom(); });
  new ResizeObserver(() => { if (state.zoom === 'fit') applyZoom(); }).observe(viewport);

  // drag to pan; double-click a person to chart their ancestors instead
  let pan = null;
  viewport.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !state.page || e.target.closest('#empty')) return;
    pan = { x: e.clientX, y: e.clientY, sl: viewport.scrollLeft, st: viewport.scrollTop, moved: false };
  });
  window.addEventListener('pointermove', e => {
    if (!pan) return;
    const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < 4) return;
    pan.moved = true; viewport.classList.add('panning');
    viewport.scrollLeft = pan.sl - dx; viewport.scrollTop = pan.st - dy;
  });
  window.addEventListener('pointerup', () => { pan = null; viewport.classList.remove('panning'); });
  host.addEventListener('dblclick', e => {
    const t = e.target.closest && e.target.closest('[data-pid]');
    if (t && t.dataset.pid && t.dataset.pid !== state.rootId) { setRoot(t.dataset.pid); toast('Now charting the ancestors of this person.'); }
  });

  // ---------- export ----------
  function safeName() { return ((state.scene && state.scene.rootName) || 'family tree').replace(/[\\/:*?"<>|]+/g, '').trim() || 'family tree'; }
  $('#btnPdf').addEventListener('click', async () => {
    if (!state.page) return;
    const btn = $('#btnPdf'), old = btn.textContent;
    btn.disabled = true; btn.textContent = 'Building PDF…';
    try {
      if (state.boxes > 5000) toast(`Building the PDF for ${state.boxes.toLocaleString()} boxes — this can take ${state.boxes > 40000 ? 'several minutes' : 'a minute or two'}. Please keep this tab open.`);
      await new Promise(r => setTimeout(r, 60));
      const bytes = await GT.render.toPdf(window.PDFLib, window.fontkit.default || window.fontkit, state.page, {
        title: 'Ancestors of ' + safeName(),
        onProgress: f => { btn.textContent = `Building PDF… ${Math.round(f * 100)}%`; }
      });
      download(new Blob([bytes], { type: 'application/pdf' }), `Ancestors of ${safeName()}.pdf`);
      toast(`PDF saved (${(bytes.length / 1048576).toFixed(bytes.length > 1048576 ? 1 : 2)} MB).`);
    } catch (err) { console.error(err); toast('The PDF could not be created: ' + (err && err.message ? err.message : err), true); }
    btn.textContent = old; btn.disabled = false;
  });
  $('#btnSvg').addEventListener('click', () => {
    if (!state.page) return;
    download(new Blob([GT.render.toSvg(state.page, { embedFonts: true })], { type: 'image/svg+xml' }), `Ancestors of ${safeName()}.svg`);
  });

  // ---------- start ----------
  syncControls();
  renderPeople();
  window.__gt = { state, get S() { return S; }, loadSample, setRoot, refresh, render };   // handy for debugging / tests
})();
