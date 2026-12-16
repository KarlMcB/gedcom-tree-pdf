// Headless pipeline test:  node tests/run.cjs <file.ged> <out.pdf> [--root @I1@] [--theme midnight] [--svg out.svg] [key=value ...]
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const PDFLib = require(path.join(root, 'vendor/pdf-lib.min.js'));
const fontkitMod = require(path.join(root, 'vendor/fontkit.umd.min.js'));
const fontkit = fontkitMod.default || fontkitMod;
for (const f of ['gedcom', 'format', 'fonts', 'settings', 'layout', 'render']) require(path.join(root, 'src', f + '.js'));
const GT = globalThis.GT;
GT.fonts.init(fontkit);
for (const fam of JSON.parse(fs.readFileSync(path.join(root, 'fonts-src/manifest.json')))) {
  const data = {};
  for (const k of Object.values(fam.styles)) data[k] = new Uint8Array(fs.readFileSync(path.join(root, 'fonts-src', k + '.ttf')));
  GT.fonts.addFamily(fam, data);
}

const args = process.argv.slice(2);
const gedPath = args[0], outPath = args[1];
let rootId = null, svgOut = null, theme = null; const over = {};
for (let i = 2; i < args.length; i++) {
  if (args[i] === '--root') rootId = args[++i];
  else if (args[i] === '--theme') theme = args[++i];
  else if (args[i] === '--svg') svgOut = args[++i];
  else if (args[i].includes('=')) { const [k, v] = args[i].split('='); over[k] = v === 'true' ? true : v === 'false' ? false : (v !== '' && !isNaN(+v) ? +v : v); }
}
const S = Object.assign({}, GT.settings.defaults, theme ? GT.settings.themes[theme] : {}, over);

let t0 = Date.now();
const model = GT.gedcom.load(new Uint8Array(fs.readFileSync(gedPath)));
console.log(`parsed ${model.indis.size} people, ${model.fams.size} families in ${Date.now() - t0} ms`);
if (!rootId) rootId = model.indis.keys().next().value;
console.log('root', rootId, GT.fmt.displayName(model.indis.get(rootId), S), 'ancestor depth', GT.gedcom.ancestorDepth(model, rootId));

t0 = Date.now();
const scene = GT.layout.computeScene(model, rootId, S);
const page = GT.layout.composePage(scene, S);
console.log(`scene: ${scene.items.length} items, ${scene.stats.people} people, ${scene.stats.gens} gens, content ${(scene.contentW / 72).toFixed(1)}x${(scene.contentH / 72).toFixed(1)} in; page ${(page.W / 72).toFixed(1)}x${(page.H / 72).toFixed(1)} in, scale ${page.s.toFixed(3)} (${Date.now() - t0} ms) ${page.note}`);

// ---- sanity: no two boxes overlap, parents centred over children, rows consistent
let bad = 0;
const byGen = {};
for (const n of scene.tree.nodes) (byGen[n.gen] = byGen[n.gen] || []).push(n);
for (const g of Object.keys(byGen)) {
  const row = byGen[g].slice().sort((a, b) => a.cx - b.cx);
  for (let i = 1; i < row.length; i++) {
    const gap = (row[i].cx - row[i].w / 2) - (row[i - 1].cx + row[i - 1].w / 2);
    if (gap < S.hGap * 72 - 0.01) { bad++; if (bad < 6) console.log('OVERLAP/TIGHT gen', g, gap.toFixed(2)); }
  }
}
for (const n of scene.tree.nodes) if (n.father && n.mother) {
  const mid = (n.father.cx + n.mother.cx) / 2;
  if (Math.abs(mid - n.cx) > 0.02) { bad++; console.log('NOT CENTRED', n.gen, mid, n.cx); }
}
console.log(bad ? `!! ${bad} layout problems` : 'layout OK (no overlaps, children centred under parents)');

(async () => {
  t0 = Date.now();
  const pdf = await GT.render.toPdf(PDFLib, fontkit, page, { title: 'Test' });
  fs.writeFileSync(outPath, pdf);
  console.log(`pdf: ${(pdf.length / 1024).toFixed(0)} KB in ${Date.now() - t0} ms -> ${outPath}`);
  if (svgOut) fs.writeFileSync(svgOut, GT.render.toSvg(page, { embedFonts: true }));
})().catch(e => { console.error(e); process.exit(1); });
