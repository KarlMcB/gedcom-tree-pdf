const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const PDFLib = require(path.join(root, 'vendor/pdf-lib.min.js'));
const fkm = require(path.join(root, 'vendor/fontkit.umd.min.js')); const fontkit = fkm.default || fkm;
for (const f of ['gedcom', 'format', 'fonts', 'settings', 'layout', 'render']) require(path.join(root, 'src', f + '.js'));
const GT = globalThis.GT; GT.fonts.init(fontkit);
for (const fam of JSON.parse(fs.readFileSync(path.join(root, 'fonts-src/manifest.json')))) {
  const d = {}; for (const k of Object.values(fam.styles)) d[k] = new Uint8Array(fs.readFileSync(path.join(root, 'fonts-src', k + '.ttf'))); GT.fonts.addFamily(fam, d);
}
const S0 = GT.settings.defaults;
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
async function full(model, id, over) {
  const S = Object.assign({}, S0, over || {});
  const sc = GT.layout.computeScene(model, id, S), pg = GT.layout.composePage(sc, S);
  const pdf = await GT.render.toPdf(PDFLib, fontkit, pg, {});
  return { sc, pg, pdf };
}
(async () => {
  // 1. encodings
  const base = '0 HEAD\n1 CHAR UTF-8\n0 @I1@ INDI\n1 NAME Zoë /Müller/\n1 SEX F\n1 BIRT\n2 DATE 3 FEB 1901\n2 PLAC Köln, Germany\n0 TRLR\n';
  const m8 = GT.gedcom.load(new TextEncoder().encode(base));
  ok(m8.indis.get('@I1@').name.given === 'Zoë', 'utf-8 decode');
  const u16 = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(base, 'utf16le')]);
  ok(GT.gedcom.load(new Uint8Array(u16)).indis.get('@I1@').name.surname === 'Müller', 'utf-16 BOM decode');
  const ansel = Buffer.concat([Buffer.from('0 HEAD\n1 CHAR ANSEL\n0 @I1@ INDI\n1 NAME Zo'), Buffer.from([0xE8]), Buffer.from('e /M'), Buffer.from([0xE8]), Buffer.from('uller/\n0 TRLR\n')]);
  const ma = GT.gedcom.load(new Uint8Array(ansel));
  ok(ma.indis.get('@I1@').name.given === 'Zoë' && ma.indis.get('@I1@').name.surname === 'Müller', 'ANSEL decode (umlaut before letter)');
  const win = Buffer.concat([Buffer.from('0 HEAD\r\n1 CHAR ANSI\r\n0 @I1@ INDI\r\n1 NAME Ren'), Buffer.from([0xE9]), Buffer.from(' /Lef'), Buffer.from([0xE8]), Buffer.from('vre/\r\n0 TRLR\r\n')]);
  ok(GT.gedcom.load(new Uint8Array(win)).indis.get('@I1@').name.given === 'René', 'windows-1252 + CRLF');
  const bad = Buffer.concat([Buffer.from('0 HEAD\n0 @I1@ INDI\n1 NAME J'), Buffer.from([0xF6]), Buffer.from('rg /Bach/\n0 TRLR\n')]);   // invalid UTF-8, no CHAR line
  ok(GT.gedcom.load(new Uint8Array(bad)).indis.get('@I1@').name.given === 'Jörg', 'invalid utf-8 falls back to 1252');

  // 2. person with no parents; generations=1; empty names; garbage dates; cycles; dangling refs
  const odd = `0 HEAD
0 @I1@ INDI
1 NAME /Solo/
1 BIRT
2 DATE sometime in spring
0 @I2@ INDI
1 NAME
1 FAMC @F9@
1 BIRT
2 DATE 31 FEB 1900
2 PLAC , , ,
0 @I3@ INDI
1 NAME Loop /Ancestor/
1 FAMC @F1@
1 FAMS @F2@
0 @I4@ INDI
1 NAME Looper /Child/
1 FAMC @F2@
1 FAMS @F1@
0 @F1@ FAM
1 HUSB @I4@
1 WIFE @I99@
1 CHIL @I3@
0 @F2@ FAM
1 HUSB @I3@
1 CHIL @I4@
0 TRLR`;
  const mo = GT.gedcom.load(new TextEncoder().encode(odd));
  let r = await full(mo, '@I1@'); ok(r.sc.stats.people === 1 && r.pdf.length > 1000, 'lone person (no parents) renders');
  r = await full(mo, '@I2@'); ok(r.sc.stats.people === 1, 'empty name + garbage date + dangling FAMC renders');
  r = await full(mo, '@I3@', { generations: 12 }); ok(r.sc.stats.people <= 3, 'ancestor cycle terminates (' + r.sc.stats.people + ' people)');
  r = await full(mo, '@I1@', { generations: 1, showLabels: false, showTitle: false, frame: false, bands: false }); ok(r.pdf.length > 500, 'no labels/title/frame/bands');
  // all four directions / shapes / styles don't throw
  for (const lineShape of ['elbow', 'rounded', 'curved', 'straight']) for (const direction of ['up', 'down']) await full(GT.gedcom.load(fs.readFileSync(path.join(root, 'tests/sample-big.ged'))), '@I1@', { lineShape, direction, generations: 5, rotateGens: 2, shrink: 20, nameBand: true, boxStyle: 'double', lineStyle: 'dotted', missing: 'placeholder' });
  ok(true, 'all connector shapes x both directions x rotation/shrink/band/double/dotted/placeholders');

  // 3. stress: complete 12-generation binary pedigree
  let g = '0 HEAD\n', n = 0; const fams = [];
  const mk = (sex) => { const id = '@I' + (++n) + '@'; g += `0 ${id} INDI\n1 NAME Person${n} /Fam${n % 50}/\n1 SEX ${sex}\n1 BIRT\n2 DATE ${1000 + (n % 900)}\n2 PLAC Town${n % 30}, County, State, Country\n`; return id; };
  const ids = []; const root1 = mk('F'); let layer = [root1]; const famLines = [];
  for (let d = 0; d < 12; d++) { const next = []; for (const c of layer) { const f = '@F' + (fams.length + 1) + '@'; fams.push(f); const h = mk('M'), w = mk('F'); next.push(h, w); g += ''; famLines.push(`0 ${f} FAM\n1 HUSB ${h}\n1 WIFE ${w}\n1 CHIL ${c}\n1 MARR\n2 DATE ${1000 + d}\n2 PLAC Somewhere, Far, Away\n`); (ids[c] = f); } layer = next; }
  // attach FAMC to children: rebuild text with FAMC lines
  const text = g.replace(/0 (@I\d+@) INDI\n/g, (m, id) => ids[id] ? m : m) ; // placeholder (FAMC added below)
  let withFamc = ''; for (const blk of g.split(/(?=0 @I\d+@ INDI)/)) { const m = /^0 (@I\d+@) INDI/.exec(blk); withFamc += m && ids[m[1]] ? blk + `1 FAMC ${ids[m[1]]}\n` : blk; }
  const big = GT.gedcom.load(withFamc + famLines.join('') + '0 TRLR\n');
  let t0 = Date.now();
  r = await full(big, root1, { generations: 12, rotateGens: 5, boxW: 1.6, boxH: 0.9, pageMode: 'auto' });
  console.log(`stress: ${r.sc.stats.people} people, ${r.sc.items.length} items, page ${(r.pg.W / 72).toFixed(0)}x${(r.pg.H / 72).toFixed(0)} in, scale ${r.pg.s.toFixed(3)}, pdf ${(r.pdf.length / 1048576).toFixed(1)} MB, ${Date.now() - t0} ms`);
  ok(r.sc.stats.people === 8191 && Date.now() - t0 < 30000, 'full 12-generation pedigree (8191 people) lays out & exports');
  ok(r.pg.s === 1 && r.pg.W > 14400, 'a 12-generation pedigree keeps full size (page ' + (r.pg.W / 72).toFixed(0) + ' in wide, no shrinking to 200 in)');

  // 4. pages over 200 in are written with a UserUnit, and the PDF still loads
  const uu = await PDFLib.PDFDocument.load(r.pdf);
  const pg0 = uu.getPage(0), unit = pg0.node.get(PDFLib.PDFName.of('UserUnit'));
  const mb = pg0.getMediaBox();
  ok(unit && unit.asNumber() > 1 && Math.max(mb.width, mb.height) <= 14400.5 && Math.abs(Math.max(mb.width, mb.height) * unit.asNumber() - Math.max(r.pg.W, r.pg.H)) < 1, `UserUnit x${unit && unit.asNumber()}: media box ${mb.width.toFixed(0)} x ${mb.height.toFixed(0)} pt = page ${r.pg.W.toFixed(0)} x ${r.pg.H.toFixed(0)} pt`);
  ok(GT.render.userUnitFor(14400, 100) === 1 && GT.render.userUnitFor(14401, 100) === 2 && GT.render.userUnitFor(1.08e9, 5) <= 75000, 'userUnitFor: 200 in stays plain, 15,000,000 in fits Acrobat\'s limit');

  // 5. generation count: box counter agrees with the real layout, and very deep (60 generation) lines work
  const sb = GT.gedcom.load(fs.readFileSync(path.join(root, 'tests/sample-big.ged')));
  for (const missing of ['hide', 'placeholder']) for (const gens of [1, 3, 6, 11]) {
    const S = Object.assign({}, S0, { generations: gens, missing }), cnt = GT.layout.slotCounts(sb, '@I1@', S, gens)[gens];
    const real = GT.layout.buildTree(sb, '@I1@', S).nodes.length;
    ok(cnt === real, `slotCounts (${missing}, ${gens} gens) = ${cnt} = ${real} boxes in the real tree`);
  }
  let chain = '0 HEAD\n'; for (let i = 1; i <= 61; i++) chain += `0 @I${i}@ INDI\n1 NAME Gen${i} /Chain/\n1 SEX ${i % 2 ? 'M' : 'F'}\n` + (i < 61 ? `1 FAMC @F${i}@\n` : ''); 
  for (let i = 1; i <= 60; i++) chain += `0 @F${i}@ FAM\n1 HUSB @I${i + 1}@\n1 CHIL @I${i}@\n`;
  const deep = GT.gedcom.load(chain + '0 TRLR\n');
  r = await full(deep, '@I1@', { generations: 60, rotateGens: 20, labelKind: 'repeat' });
  ok(r.sc.stats.gens === 60 && r.pdf.length > 1000, '60-generation line lays out and exports (labels fall back to ordinals: "' + GT.fmt.genLabel(40, 'repeat', 'Self') + '")');

  // 6. big chart: a path too long for one pdf-lib call is split, tiles only draw what they overlap
  r = await full(big, root1, { generations: 11, rotateGens: 3, pageMode: 'tile', tileAcross: 6, paper: 'letter' });
  const tdoc = await PDFLib.PDFDocument.load(r.pdf);
  ok(tdoc.getPageCount() === r.pg.tiles.cols * r.pg.tiles.rows && r.sc.stats.people === 4095, `tile mode on a 4,095-person pedigree: ${tdoc.getPageCount()} sheets`);
  // a small chart asked to span 250 sheets is enlarged at most 2.5x, not to hundreds of thousands of pages
  { const S = Object.assign({}, S0, { generations: 6, pageMode: 'tile', tileAcross: 250, paper: 'letter' });
    const pgT = GT.layout.composePage(GT.layout.computeScene(sb, '@I1@', S), S);
    ok(pgT.s <= 2.5 + 1e-9 && pgT.tiles.cols * pgT.tiles.rows < 200, `tile mode caps enlargement: ${pgT.tiles.cols} x ${pgT.tiles.rows} sheets at ${Math.round(pgT.s * 100)}%`); }
  console.log(fails ? fails + ' FAILURES' : 'ALL OK'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
