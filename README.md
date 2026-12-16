# Family Tree PDF Maker

Turn a GEDCOM (`.ged`) file into a printable ancestor chart PDF.

**Try it now:** [karlmcb.github.io/gedcom-tree-pdf](https://karlmcb.github.io/gedcom-tree-pdf/). The page is just a copy of the file below. Your GEDCOM is read and drawn inside your browser and is never uploaded.

**Or keep a copy:** [download `Family-Tree-PDF-Maker.html`](https://github.com/KarlMcB/gedcom-tree-pdf/raw/main/Family-Tree-PDF-Maker.html) (right-click → Save link as…) and double-click it. It is one self-contained file. It needs no install, no internet connection and no server, and your family data never leaves your computer.

1. Click **Open GEDCOM…** (or drag a `.ged` file onto the page). **Try sample** loads a fictional family so you can explore first.
2. Pick the person the tree starts from. The list is searchable. You can also double-click any box in the preview to re-root the chart on that person.
3. Adjust the controls on the left. The preview updates as you go.
4. Click **Export PDF**. Text stays as real, selectable text and everything is vector, so it prints sharply at any size. **SVG** export is also available.

## What you can adjust

| Area | Controls |
|---|---|
| Colors | Female / male / unknown box fill, page background, name text, date & place text, connecting lines, generation-label boxes, plus 6 ready-made themes |
| Boxes & spacing | Box width and height, corner radius, line thickness, line style (solid, dashed, dotted, double), sideways and row spacing, shrink older generations, tall rotated boxes for the oldest generations |
| Connecting lines | Thickness, color and shape (rounded, elbow, curved, straight) |
| Fonts | Separate font, style and size for names, for dates and places, and for generation labels. 15 bundled font families, or add your own TTF / OTF / WOFF file |
| Box contents | Birth, death and marriage date and place, each switchable. Date, place and name formats. Option to hide dates and places of people who may be living |
| Generation labels | Colored boxes down the left edge: Parents, Grandparents, Great-Grandparents, 2nd Great-Grandparents… (or "Great-Great-…" style) |
| Page | Auto-size to the tree, fit to a paper size, or tile across several sheets with trim marks. Title, subtitle, decorative frame |
| Generations | No fixed limit. The slider reaches as far back as the chosen person's ancestors go in the file (45 generations in one of my test files), and **Show every generation in the file** jumps to the end |
| Direction | Person at the bottom with ancestors above (default), or flipped |

Settings are remembered between visits. **Save & reset settings** at the bottom of the panel exports them to a file you can reload.

## Big trees and banners

A full pedigree doubles in width with every generation, so deep charts become long banners. There is no cap on generations or page size beyond what the PDF format and your computer allow:

- **Page size:** the page grows to fit the tree, up to 15,000,000 in. Pages over 200 in are written with the PDF "UserUnit" setting (the info bar says when). I checked them with qpdf and Ghostscript. Acrobat supports UserUnit. Not every viewer or print driver does, so for printing on ordinary paper use **Tile across several sheets** (up to 1,000 sheets across; a small chart is never enlarged more than 2.5×).
- **Type a size:** custom paper width and height are number boxes, so banners of any length can be entered.
- **Fit height** (next to Fit above the preview) makes the chart as tall as the window so you can scroll along a banner.
- **Tall, narrow boxes for the oldest generations** (Boxes & spacing) can cover as many generations as you like. This is the biggest saver of width.
- Also helpful: **Make older generations smaller**, narrower boxes, and **Unknown parents** set to "Leave out (compact)".

Practical limits, so the browser tab survives:

- A pedigree repeats people whose lines cross, so the number of boxes can be far larger than the number of different ancestors. The app counts the boxes before drawing.
- Above 6,000 boxes the preview is simplified (boxes and lines, no names) so it stays fast. The PDF always has everything.
- Above 100,000 boxes the chart is cut back to the most generations that fit, and the info bar says so. That is about 16 generations of a complete pedigree, but 45 or more generations of an ordinary family file.
- Rough PDF times in a desktop browser: 8,000 boxes about 4 s, 32,000 about 25 s. Very large files can be tens of MB.

## GEDCOM support

UTF-8 (with or without BOM), UTF-16, ANSEL and ANSI/Windows-1252 files, with continuation lines. Birth parents are preferred over adoptive or step-parents. Repeated ancestors (pedigree collapse) and circular data are handled.

## Rebuilding from source

The HTML file is generated. You only need this if you want to change the program.

```bash
python3 tools/make_fonts.py   # only to re-download / re-subset fonts (needs fonttools)
node tools/build.mjs          # writes Family-Tree-PDF-Maker.html
node tests/run.cjs tests/sample-big.ged tree.pdf generations=8   # layout check + PDF (extra key=value settings allowed)
node tests/edge.cjs           # encodings, odd data, stress test (12-generation, 8,191-person pedigree)
```

Layout: `src/` holds the parser, layout engine, renderer and UI. `vendor/` holds pdf-lib 1.17.1 and @pdf-lib/fontkit 1.1.1 (copy `pdf-lib.min.js` and `fontkit.umd.min.js` from those npm packages' `dist` folders if it is ever missing). `fonts-src/` holds the font files. `tests/` has a generator and sample GEDCOM files (all people are fictional).

## License

The code is MIT licensed (see [LICENSE](LICENSE)). The bundled fonts (SIL Open Font License 1.1, plus two Apache 2.0)
and the pdf-lib and fontkit libraries (MIT) keep their own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
and the [licenses](licenses/) folder. The same texts are inside `Family-Tree-PDF-Maker.html` (settings panel →
"About & licenses").

## Known limits

- Tested in Chrome-based browsers. Safari and Firefox should work but haven't been tried.
- Photos are not included in boxes.
- Pages over 200 in rely on the PDF UserUnit feature. I could not test every viewer.
- Tile mode can leave the last row of sheets mostly empty when the chart only just overflows. Reduce the box size slightly to pull it back onto fewer sheets.
