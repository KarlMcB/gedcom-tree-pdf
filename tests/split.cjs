const fs = require('fs'); const { PDFDocument } = require('../vendor/pdf-lib.min.js');
(async () => {
  const src = await PDFDocument.load(fs.readFileSync(process.argv[2]));
  console.log('pages:', src.getPageCount(), 'size of p1:', src.getPage(0).getSize());
  for (const i of process.argv.slice(4).map(Number)) {
    const d = await PDFDocument.create(); const [pg] = await d.copyPages(src, [i]); d.addPage(pg);
    fs.writeFileSync(`${process.argv[3]}_p${i + 1}.pdf`, await d.save());
  }
})();
