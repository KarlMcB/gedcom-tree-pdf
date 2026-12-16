// Inlines everything (libs, fonts, sample, source) into one self-contained HTML file.
//   node tools/build.mjs [outfile]
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const rd = p => readFileSync(join(root, p), 'utf8');
const safe = (code, what) => { if (/<\/script/i.test(code)) { console.warn(`escaping </script in ${what}`); return code.replace(/<\/script/gi, '<\\/script'); } return code; };

const manifest = JSON.parse(rd('fonts-src/manifest.json'));
const fontData = {};
for (const fam of manifest) for (const k of Object.values(fam.styles)) fontData[k] = readFileSync(join(root, 'fonts-src', k + '.ttf')).toString('base64');

const core = ['gedcom', 'format', 'fonts', 'settings', 'layout', 'render'].map(f => `/* ---- ${f}.js ---- */\n` + rd(`src/${f}.js`)).join('\n');
let html = rd('src/template.html');
const put = (marker, text) => { html = html.replace(`/*{{${marker}}}*/`, () => text); };
put('FONT_MANIFEST', JSON.stringify(manifest));
put('FONT_DATA', JSON.stringify(fontData));
put('SAMPLE', safe(rd('tests/sample-small.ged'), 'sample'));
const licenses = [rd('LICENSE'), rd('THIRD_PARTY_NOTICES.md'), ...readdirSync(join(root, 'licenses')).sort().map(f => `===== licenses/${f} =====\n` + rd('licenses/' + f))].join('\n\n');
put('LICENSES', safe(licenses, 'licenses'));
put('PDFLIB', safe(rd('vendor/pdf-lib.min.js'), 'pdf-lib'));
put('FONTKIT', safe(rd('vendor/fontkit.umd.min.js'), 'fontkit'));
put('CORE', safe(core, 'core'));
put('UI', safe(rd('src/ui.js'), 'ui'));
const out = process.argv[2] || join(root, 'Family-Tree-PDF-Maker.html');
writeFileSync(out, html);
console.log(`wrote ${out}  (${(html.length / 1048576).toFixed(2)} MB)`);
