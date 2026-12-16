/* Font manager: bundled + user fonts, glyph-accurate text measuring (via fontkit) for layout. */
(function (G) {
  'use strict';

  function b64ToBytes(b64) {
    if (typeof atob === 'function') {
      const bin = atob(b64), out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }

  const SUBST = { '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', '·': '.', '†': '+', ' ': ' ' };

  const FM = {
    fontkit: null,
    families: [],         // [{id,label,category,styles:{regular:key,bold:key,italic:key}, user?}]
    data: {},             // key -> base64 string | Uint8Array
    _fk: {},
    _w: new Map(),
    _userCount: 0,

    init(fontkit) { this.fontkit = fontkit; return this; },

    addFamily(def, data) {
      this.families.push(def);
      Object.assign(this.data, data || {});
    },

    family(id) { return this.families.find(f => f.id === id) || this.families[0]; },

    // familyId + style -> file key (falls back to regular, then to anything)
    key(familyId, style) {
      const fam = this.family(familyId);
      const s = fam.styles;
      return s[style] || s.regular || s[Object.keys(s)[0]];
    },

    bytes(key) {
      let d = this.data[key];
      if (typeof d === 'string') { d = b64ToBytes(d); this.data[key] = d; }
      return d;
    },

    font(key) {
      if (!this._fk[key]) this._fk[key] = this.fontkit.create(this.bytes(key));
      return this._fk[key];
    },

    // Advance width of `str` in em units (ligatures applied, kerning not – same as the PDF writer).
    em(key, str) {
      const ck = key + '\u0000' + str;
      let w = this._w.get(ck);
      if (w === undefined) {
        const f = this.font(key);
        w = 0;
        if (str) for (const g of f.layout(str).glyphs) w += g.advanceWidth;
        w /= f.unitsPerEm;
        if (this._w.size > 60000) this._w.clear();
        this._w.set(ck, w);
      }
      return w;
    },

    measure(key, str, size) { return this.em(key, str) * size; },

    has(key, ch) { return this.font(key).hasGlyphForCodePoint(ch.codePointAt(0)); },

    capHeight(key) {
      const f = this.font(key);
      const c = f.capHeight || (f['OS/2'] && f['OS/2'].capHeight) || 0;
      return c ? c / f.unitsPerEm : 0.7;
    },

    // Replace characters the font cannot draw so neither the preview nor the PDF shows boxes.
    clean(key, str) {
      if (!str) return '';
      const f = this.font(key);
      let out = '';
      for (const ch of String(str).normalize('NFC')) {
        const cp = ch.codePointAt(0);
        if (cp < 32 || cp === 127) continue;
        if (f.hasGlyphForCodePoint(cp)) { out += ch; continue; }
        const alt = SUBST[ch];
        if (alt && [...alt].every(a => f.hasGlyphForCodePoint(a.codePointAt(0)))) out += alt;
        else {
          // try stripping accents (decompose and drop combining marks)
          const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
          out += base && base !== ch && [...base].every(a => f.hasGlyphForCodePoint(a.codePointAt(0))) ? base : '?';
        }
      }
      return out;
    },

    // Register a font file chosen by the user (TTF/OTF/WOFF).  Returns the new family or throws.
    addUserFont(label, bytes) {
      const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      const f = this.fontkit.create(u8);
      if (!f || !f.unitsPerEm) throw new Error('Unreadable font file');
      const id = 'user' + (++this._userCount);
      const key = id + '-r';
      this.families.push({ id, label: label + ' (your file)', category: 'Your fonts', user: true, styles: { regular: key } });
      this.data[key] = u8;
      return this.family(id);
    }
  };

  G.fonts = FM;
})(typeof globalThis !== 'undefined' ? (globalThis.GT = globalThis.GT || {}) : (window.GT = window.GT || {}));
