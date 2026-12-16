/* Text formatting helpers: GEDCOM dates, places, names, generation labels and colours. */
(function (G) {
  'use strict';

  // ---------- dates ----------
  const MON = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
  const MON_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MON_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const QUAL = { ABT: 'abt.', ABOUT: 'abt.', CAL: 'cal.', EST: 'est.', BEF: 'bef.', BEFORE: 'bef.', AFT: 'aft.', AFTER: 'aft.', INT: 'abt.' };

  function parseSimple(s) {
    const m = /^(?:(?:(\d{1,2})\s+)?([A-Z]{3,9})\.?\s+)?(\d{3,4})(?:\/\d{1,4})?$/.exec(s.trim().replace(/\s+/g, ' '));
    if (!m) return null;
    let mo = null;
    if (m[2]) { mo = MON[m[2].slice(0, 3)]; if (mo === undefined) return null; }
    return { y: +m[3], m: mo, d: m[1] && mo !== null ? +m[1] : null };
  }

  function parseDate(str) {
    if (!str) return null;
    let s = String(str).trim();
    if (!s) return null;
    s = s.replace(/@#D[^@]*@\s*/gi, '');
    let m = /^\((.*)\)$/.exec(s);
    if (m) return { kind: 'text', text: m[1].trim() };
    const U = s.toUpperCase();
    if ((m = /^BET(?:WEEN)?\s+(.+?)\s+AND\s+(.+)$/.exec(U)) || (m = /^FROM\s+(.+?)\s+TO\s+(.+)$/.exec(U))) {
      const a = parseSimple(m[1]), b = parseSimple(m[2]);
      if (a && b) return { kind: 'range', a, b };
    }
    if ((m = /^(FROM|TO)\s+(.+)$/.exec(U))) {
      const a = parseSimple(m[2]);
      if (a) return { kind: 'open', q: m[1] === 'FROM' ? 'from' : 'to', a };
    }
    if ((m = /^(ABT|ABOUT|CAL|EST|BEF|BEFORE|AFT|AFTER|INT)\.?\s+(.+)$/.exec(U))) {
      const rest = m[2].replace(/\(.*\)\s*$/, '').trim();
      const a = parseSimple(rest);
      if (a) return { kind: 'qual', q: QUAL[m[1]], a };
    }
    const a = parseSimple(U);
    if (a) return { kind: 'simple', a };
    return { kind: 'text', text: s };
  }

  function fmtSimple(a, fmt) {
    if (!a) return '';
    if (fmt === 'year' || a.m === null) return String(a.y);
    const day = a.d ? a.d : null;
    switch (fmt) {
      case 'long': return (day ? day + ' ' : '') + MON_LONG[a.m] + ' ' + a.y;
      case 'mdy': return day ? `${MON_ABBR[a.m]} ${day}, ${a.y}` : `${MON_ABBR[a.m]} ${a.y}`;
      case 'usLong': return day ? `${MON_LONG[a.m]} ${day}, ${a.y}` : `${MON_LONG[a.m]} ${a.y}`;
      case 'iso': return a.y + '-' + String(a.m + 1).padStart(2, '0') + (day ? '-' + String(day).padStart(2, '0') : '');
      default: return (day ? day + ' ' : '') + MON_ABBR[a.m] + ' ' + a.y;      // dmy
    }
  }

  function formatDate(str, fmt) {
    const d = parseDate(str);
    if (!d) return '';
    switch (d.kind) {
      case 'simple': return fmtSimple(d.a, fmt);
      case 'qual': return d.q + ' ' + fmtSimple(d.a, fmt);
      case 'range': {
        const a = d.a, b = d.b;
        if (fmt === 'year' || (a.m === null && b.m === null)) return a.y === b.y ? String(a.y) : a.y + '–' + b.y;
        return fmtSimple(a, fmt) + ' – ' + fmtSimple(b, fmt);
      }
      case 'open': return d.q + ' ' + fmtSimple(d.a, fmt);
      default: return d.text;
    }
  }

  function yearOf(str) {
    const d = parseDate(str);
    if (!d) return null;
    if (d.kind === 'simple' || d.kind === 'qual' || d.kind === 'open') return d.a.y;
    if (d.kind === 'range') return d.a.y;
    const m = /\b(\d{3,4})\b/.exec(d.text || '');
    return m ? +m[1] : null;
  }

  // ---------- places ----------
  function formatPlace(str, fmt) {
    if (!str) return '';
    const parts = String(str).split(',').map(s => s.trim()).filter(Boolean);
    if (!parts.length) return '';
    switch (fmt) {
      case 'town': return parts[0];
      case 'country': return parts.length > 1 ? parts[0] + ', ' + parts[parts.length - 1] : parts[0];
      case 'state': return parts.length >= 3 ? parts[0] + ', ' + parts[parts.length - 2] : parts.join(', ');
      default: return parts.join(', ');
    }
  }

  // ---------- names ----------
  function abbreviateGiven(given) {
    const parts = given.split(' ').filter(Boolean);
    return parts.map((w, i) => {
      if (i === 0) return w;
      if (/^[A-Za-zÀ-ɏ]\.?$/.test(w)) return w.endsWith('.') ? w : w + '.';
      if (/^[a-zà-ÿ]/.test(w)) return w;                 // particles: de, van, von
      return /^[A-Za-zÀ-ɏ]/.test(w) ? w[0].toUpperCase() + '.' : w;
    }).join(' ');
  }

  function displayName(person, S) {
    if (!person) return '';
    let { given, surname, suffix } = person.name;
    if (S.middleInitials) given = abbreviateGiven(given);
    const sx = suffix ? ' ' + suffix : '';
    let out;
    switch (S.nameFormat) {
      case 'first-LAST': out = [given, surname.toUpperCase()].filter(Boolean).join(' ') + sx; break;
      case 'last-first': out = surname ? (given ? surname + ', ' + given : surname) + sx : given + sx; break;
      default: out = [given, surname].filter(Boolean).join(' ') + sx;
    }
    out = out.trim();
    return (out || 'Unknown').normalize('NFC');
  }

  // ---------- generation labels ----------
  function ordinal(n) {
    const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }
  function genLabel(g, kind, rootLabel) {
    if (g === 0) return rootLabel || '';
    if (g === 1) return 'Parents';
    if (g === 2) return 'Grandparents';
    if (g === 3) return 'Great-Grandparents';
    if (kind === 'repeat' && g <= 8) return 'Great-'.repeat(g - 2) + 'Grandparents';   // a longer run of "Great-" stops being readable
    return ordinal(g - 2) + ' Great-Grandparents';
  }

  // ---------- colours ----------
  function norm(hex) {
    hex = String(hex || '#000000').trim();
    if (/^#[0-9a-f]{3}$/i.test(hex)) hex = '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3];
    return /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : '#000000';
  }
  function rgb(hex) { hex = norm(hex); return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]; }
  function toHex(r, g, b) { return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
  function mix(a, b, t) { const A = rgb(a), B = rgb(b); return toHex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); }
  const darken = (hex, t) => mix(hex, '#000000', t);
  const lighten = (hex, t) => mix(hex, '#ffffff', t);
  function luminance(hex) { const [r, g, b] = rgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }

  G.fmt = { parseDate, formatDate, yearOf, formatPlace, displayName, genLabel, ordinal, color: { norm, rgb, mix, darken, lighten, luminance } };
})(typeof globalThis !== 'undefined' ? (globalThis.GT = globalThis.GT || {}) : (window.GT = window.GT || {}));
