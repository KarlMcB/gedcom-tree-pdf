/* GEDCOM reading: encoding detection, line parser, and a small person/family model. */
(function (G) {
  'use strict';

  // ---------- character decoding ----------
  // ANSEL (old PAF / Legacy exports).  Combining marks come BEFORE the base letter in ANSEL.
  const ANSEL_COMBINING = {
    0xE0: 0x0309, 0xE1: 0x0300, 0xE2: 0x0301, 0xE3: 0x0302, 0xE4: 0x0303, 0xE5: 0x0304, 0xE6: 0x0306, 0xE7: 0x0307,
    0xE8: 0x0308, 0xE9: 0x030C, 0xEA: 0x030A, 0xEB: 0xFE20, 0xEC: 0xFE21, 0xED: 0x0315, 0xEE: 0x030B, 0xEF: 0x0310,
    0xF0: 0x0327, 0xF1: 0x0328, 0xF2: 0x0323, 0xF3: 0x0324, 0xF4: 0x0325, 0xF5: 0x0333, 0xF6: 0x0332, 0xF7: 0x0326,
    0xF8: 0x031C, 0xF9: 0x032E, 0xFA: 0xFE22, 0xFB: 0xFE23, 0xFE: 0x0313
  };
  const ANSEL_SPECIAL = {
    0xA1: 0x0141, 0xA2: 0x00D8, 0xA3: 0x0110, 0xA4: 0x00DE, 0xA5: 0x00C6, 0xA6: 0x0152, 0xA7: 0x02B9, 0xA8: 0x00B7,
    0xA9: 0x266D, 0xAA: 0x00AE, 0xAB: 0x00B1, 0xAC: 0x01A0, 0xAD: 0x01AF, 0xAE: 0x02BC, 0xB0: 0x02BB, 0xB1: 0x0142,
    0xB2: 0x00F8, 0xB3: 0x0111, 0xB4: 0x00FE, 0xB5: 0x00E6, 0xB6: 0x0153, 0xB7: 0x02BA, 0xB8: 0x0131, 0xB9: 0x00A3,
    0xBA: 0x00F0, 0xBC: 0x01A1, 0xBD: 0x01B0, 0xC0: 0x00B0, 0xC1: 0x2113, 0xC2: 0x2117, 0xC3: 0x00A9, 0xC4: 0x266F,
    0xC5: 0x00BF, 0xC6: 0x00A1, 0xCF: 0x00DF
  };
  function decodeAnsel(bytes) {
    let out = '', marks = '';
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b < 0x80) { out += String.fromCharCode(b) + marks; marks = ''; }
      else if (ANSEL_COMBINING[b]) marks += String.fromCharCode(ANSEL_COMBINING[b]);
      else if (ANSEL_SPECIAL[b]) { out += String.fromCharCode(ANSEL_SPECIAL[b]) + marks; marks = ''; }
      else { out += String.fromCharCode(b) + marks; marks = ''; }
    }
    return out.normalize('NFC');
  }

  function decode(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const td = (label, arr, fatal) => new TextDecoder(label, { fatal: !!fatal }).decode(arr);
    if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return td('utf-8', bytes.subarray(3));
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) return td('utf-16le', bytes.subarray(2));
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) return td('utf-16be', bytes.subarray(2));
    // UTF-16 without BOM: NUL bytes between ASCII characters
    if (bytes.length > 4 && bytes[1] === 0 && bytes[3] === 0 && bytes[0] !== 0) return td('utf-16le', bytes);
    if (bytes.length > 4 && bytes[0] === 0 && bytes[2] === 0 && bytes[1] !== 0) return td('utf-16be', bytes);
    // Look for "1 CHAR xxx" in the header
    const head = String.fromCharCode.apply(null, bytes.subarray(0, Math.min(bytes.length, 4000)));
    const m = /^\s*1\s+CHAR\s+([^\r\n]+)/im.exec(head);
    const cs = m ? m[1].trim().toUpperCase() : '';
    if (cs === 'ANSEL') return decodeAnsel(bytes);
    if (cs === 'ANSI' || cs === 'WINDOWS-1252' || cs === 'IBM WINDOWS' || cs === 'CP1252') return td('windows-1252', bytes);
    try { return td('utf-8', bytes, true); } catch (e) { return td('windows-1252', bytes); }
  }

  // ---------- line parser ----------
  function parseLines(text) {
    const root = { level: -1, tag: 'ROOT', value: '', children: [] };
    const stack = [root];
    let last = null;
    const lines = text.split(/\r\n|\n|\r/);
    const re = /^(\d+)\s+(?:(@[^@\s]+@)\s+)?([A-Za-z0-9_]+)(?: (.*))?$/;
    for (let i = 0; i < lines.length; i++) {
      let line = lines[i];
      if (i === 0) line = line.replace(/^﻿/, '');
      line = line.replace(/^\s+/, '');
      if (!line) continue;
      const m = re.exec(line);
      if (!m) continue;
      const level = +m[1], xref = m[2] || null, tag = m[3].toUpperCase(), value = m[4] === undefined ? '' : m[4];
      if ((tag === 'CONC' || tag === 'CONT') && last) {
        last.value += (tag === 'CONT' ? '\n' : '') + value;
        continue;
      }
      while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop();
      const node = { level, xref, tag, value, children: [] };
      stack[stack.length - 1].children.push(node);
      stack.push(node);
      last = node;
    }
    return root;
  }

  // ---------- model ----------
  const sub = (n, tag) => n.children.find(c => c.tag === tag);
  const subs = (n, tag) => n.children.filter(c => c.tag === tag);
  const subVal = (n, tag) => { const c = sub(n, tag); return c ? c.value.trim() : ''; };

  function parseEvent(n, tag) {
    const ev = sub(n, tag);
    if (!ev) return null;
    return { date: subVal(ev, 'DATE'), place: subVal(ev, 'PLAC'), flag: ev.value.trim().toUpperCase() === 'Y' };
  }

  function parseName(n) {
    const raw = n.value || '';
    let given = '', surname = '', suffix = '';
    const m = /^(.*?)\/(.*?)\/(.*)$/.exec(raw);
    if (m) { given = m[1].trim(); surname = m[2].trim(); suffix = m[3].trim(); }
    else given = raw.replace(/\//g, ' ').trim();
    if (!given) given = subVal(n, 'GIVN');
    if (!surname) surname = subVal(n, 'SURN').split(',')[0].trim();
    if (!suffix) suffix = subVal(n, 'NSFX');
    const spfx = subVal(n, 'SPFX');            // e.g. "von", "de la"
    if (spfx && surname && !surname.toLowerCase().startsWith(spfx.toLowerCase())) surname = spfx + ' ' + surname;
    return { given: given.replace(/\s+/g, ' '), surname: surname.replace(/\s+/g, ' '), suffix: suffix.replace(/\s+/g, ' '), nick: subVal(n, 'NICK'), type: subVal(n, 'TYPE').toLowerCase() };
  }

  function buildModel(root) {
    const indis = new Map(), fams = new Map();
    let header = {};
    for (const n of root.children) {
      if (n.tag === 'HEAD') {
        header = { source: subVal(n, 'SOUR'), file: subVal(n, 'FILE'), char: subVal(n, 'CHAR') };
      } else if (n.tag === 'INDI' && n.xref) {
        const names = subs(n, 'NAME').map(parseName);
        const primary = names.find(x => x.type !== 'aka' && x.type !== 'married' && x.type !== 'nickname') || names[0] || { given: '', surname: '', suffix: '', nick: '' };
        const sx = subVal(n, 'SEX').toUpperCase()[0];
        indis.set(n.xref, {
          id: n.xref,
          sex: sx === 'M' || sx === 'F' ? sx : 'U',
          name: primary,
          birth: parseEvent(n, 'BIRT'),
          chr: parseEvent(n, 'CHR') || parseEvent(n, 'BAPM'),
          death: parseEvent(n, 'DEAT'),
          bur: parseEvent(n, 'BURI') || parseEvent(n, 'CREM'),
          famc: subs(n, 'FAMC').map(f => ({ fam: f.value.trim(), pedi: subVal(f, 'PEDI').toLowerCase() })),
          fams: subs(n, 'FAMS').map(f => f.value.trim())
        });
      } else if (n.tag === 'FAM' && n.xref) {
        fams.set(n.xref, {
          id: n.xref,
          husb: subVal(n, 'HUSB') || null,
          wife: subVal(n, 'WIFE') || null,
          children: subs(n, 'CHIL').map(c => c.value.trim()),
          marr: parseEvent(n, 'MARR')
        });
      }
    }
    return { indis, fams, header };
  }

  // Choose the family a person is a *birth* child of (skip adopted/foster/step when there is a choice).
  function parentFamily(model, p) {
    if (!p || !p.famc.length) return null;
    const ok = p.famc.filter(f => model.fams.has(f.fam));
    if (!ok.length) return null;
    const birth = ok.find(f => !f.pedi || f.pedi === 'birth');
    return model.fams.get((birth || ok[0]).fam);
  }

  function load(input) {
    const text = typeof input === 'string' ? input : decode(input);
    const model = buildModel(parseLines(text));
    // Drop dangling references so the rest of the code can trust ids.
    for (const f of model.fams.values()) {
      if (f.husb && !model.indis.has(f.husb)) f.husb = null;
      if (f.wife && !model.indis.has(f.wife)) f.wife = null;
    }
    return model;
  }

  // How many generations of ancestors (excluding the person) can be reached? (cycle-safe, memoised)
  function ancestorDepth(model, id, memo = new Map(), path = new Set()) {
    if (memo.has(id)) return memo.get(id);
    if (path.has(id)) return 0;
    path.add(id);
    const fam = parentFamily(model, model.indis.get(id));
    let d = 0;
    if (fam) {
      for (const pid of [fam.husb, fam.wife]) if (pid) d = Math.max(d, 1 + ancestorDepth(model, pid, memo, path));
    }
    path.delete(id);
    memo.set(id, d);
    return d;
  }

  G.gedcom = { decode, decodeAnsel, parseLines, buildModel, load, parentFamily, ancestorDepth };
})(typeof globalThis !== 'undefined' ? (globalThis.GT = globalThis.GT || {}) : (window.GT = window.GT || {}));
