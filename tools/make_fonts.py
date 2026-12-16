#!/usr/bin/env python3
"""
Download open-licensed fonts from the Google Fonts repository, turn variable
fonts into static Regular/Bold/Italic instances, subset them to Latin (plus
Vietnamese/Welsh extensions and common punctuation) and write them to
fonts-src/.  Run once; the build script embeds the results in the HTML.

Licenses: every family below is SIL Open Font License 1.1, except Roboto Slab and
Special Elite which are Apache 2.0.  Both allow embedding/redistribution.

The files written here are MODIFIED versions (static instances, subset).  The OFL does not let a
modified version use a Reserved Font Name, so for the families listed in RESERVED_NAME the internal
font names are replaced with neutral ones (ChartFont01, ...).  The copyright and license records
(name IDs 0, 13, 14) are kept in every file.  See THIRD_PARTY_NOTICES.md.
"""
import io, json, os, sys, urllib.parse, urllib.request
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

RAW = "https://raw.githubusercontent.com/google/fonts/main/"
OUT = os.path.join(os.path.dirname(__file__), "..", "fonts-src")
os.makedirs(OUT, exist_ok=True)

# id, label, category, {style: (path, wght or None)}
FAMILIES = [
    ("playfair", "Playfair Display", "Serif", {
        "regular": ("ofl/playfairdisplay/PlayfairDisplay[wght].ttf", 400),
        "bold": ("ofl/playfairdisplay/PlayfairDisplay[wght].ttf", 700),
        "italic": ("ofl/playfairdisplay/PlayfairDisplay-Italic[wght].ttf", 400)}),
    ("cormorant", "Cormorant Garamond", "Serif", {
        "regular": ("ofl/cormorantgaramond/CormorantGaramond[wght].ttf", 500),
        "bold": ("ofl/cormorantgaramond/CormorantGaramond[wght].ttf", 700),
        "italic": ("ofl/cormorantgaramond/CormorantGaramond-Italic[wght].ttf", 500)}),
    ("ebgaramond", "EB Garamond", "Serif", {
        "regular": ("ofl/ebgaramond/EBGaramond[wght].ttf", 400),
        "bold": ("ofl/ebgaramond/EBGaramond[wght].ttf", 700),
        "italic": ("ofl/ebgaramond/EBGaramond-Italic[wght].ttf", 400)}),
    ("baskerville", "Libre Baskerville", "Serif", {
        "regular": ("ofl/librebaskerville/LibreBaskerville[wght].ttf", 400),
        "bold": ("ofl/librebaskerville/LibreBaskerville[wght].ttf", 700),
        "italic": ("ofl/librebaskerville/LibreBaskerville-Italic[wght].ttf", 400)}),
    ("lora", "Lora", "Serif", {
        "regular": ("ofl/lora/Lora[wght].ttf", 400),
        "bold": ("ofl/lora/Lora[wght].ttf", 700),
        "italic": ("ofl/lora/Lora-Italic[wght].ttf", 400)}),
    ("robotoslab", "Roboto Slab", "Slab", {
        "regular": ("apache/robotoslab/RobotoSlab[wght].ttf", 400),
        "bold": ("apache/robotoslab/RobotoSlab[wght].ttf", 700)}),
    ("cinzel", "Cinzel", "Display", {
        "regular": ("ofl/cinzel/Cinzel[wght].ttf", 400),
        "bold": ("ofl/cinzel/Cinzel[wght].ttf", 700)}),
    ("montserrat", "Montserrat", "Sans-serif", {
        "regular": ("ofl/montserrat/Montserrat[wght].ttf", 400),
        "bold": ("ofl/montserrat/Montserrat[wght].ttf", 700),
        "italic": ("ofl/montserrat/Montserrat-Italic[wght].ttf", 400)}),
    ("lato", "Lato", "Sans-serif", {
        "regular": ("ofl/lato/Lato-Regular.ttf", None),
        "bold": ("ofl/lato/Lato-Bold.ttf", None),
        "italic": ("ofl/lato/Lato-Italic.ttf", None)}),
    ("raleway", "Raleway", "Sans-serif", {
        "regular": ("ofl/raleway/Raleway[wght].ttf", 400),
        "bold": ("ofl/raleway/Raleway[wght].ttf", 700),
        "italic": ("ofl/raleway/Raleway-Italic[wght].ttf", 400)}),
    ("josefin", "Josefin Sans", "Sans-serif", {
        "regular": ("ofl/josefinsans/JosefinSans[wght].ttf", 400),
        "bold": ("ofl/josefinsans/JosefinSans[wght].ttf", 700)}),
    ("dancing", "Dancing Script", "Script", {
        "regular": ("ofl/dancingscript/DancingScript[wght].ttf", 500),
        "bold": ("ofl/dancingscript/DancingScript[wght].ttf", 700)}),
    ("greatvibes", "Great Vibes", "Script", {
        "regular": ("ofl/greatvibes/GreatVibes-Regular.ttf", None)}),
    ("caveat", "Caveat", "Handwriting", {
        "regular": ("ofl/caveat/Caveat[wght].ttf", 500),
        "bold": ("ofl/caveat/Caveat[wght].ttf", 700)}),
    ("specialelite", "Special Elite", "Typewriter", {
        "regular": ("apache/specialelite/SpecialElite-Regular.ttf", None)}),
]

# families whose OFL copyright line declares a Reserved Font Name
RESERVED_NAME = {"playfair", "baskerville", "lora", "lato", "raleway", "josefin", "dancing"}

def neutral_names(font, number, style):
    """Replace the family / full / PostScript names with ChartFontNN (keeps copyright + license records)."""
    fam = f"ChartFont{number:02d}"
    ps_style = {"regular": "Regular", "bold": "Bold", "italic": "Italic"}[style]
    full = fam if style == "regular" else f"{fam} {ps_style}"
    names = {1: fam, 3: f"{fam}-{ps_style}", 4: full, 6: f"{fam}-{ps_style}"}
    table = font["name"]
    for rec in list(table.names):
        if rec.nameID in names:
            table.setName(names[rec.nameID], rec.nameID, rec.platformID, rec.platEncID, rec.langID)

UNICODES = ("U+0020-007E,U+00A0-024F,U+0259,U+1E00-1EFF,U+2010-2027,U+2030,U+2032-2033,"
            "U+2039-203A,U+2044,U+20AC,U+2122,U+2190-2193,U+25CA,U+2605,U+2606,U+2020,U+2021")

_cache = {}
def fetch(path):
    if path not in _cache:
        url = RAW + urllib.parse.quote(path, safe="/")
        print("  GET", path, file=sys.stderr)
        with urllib.request.urlopen(url, timeout=60) as r:
            _cache[path] = r.read()
    return _cache[path]

def build(path, wght, rename=None):
    font = TTFont(io.BytesIO(fetch(path)))
    if "fvar" in font:
        axes = {a.axisTag: (a.minValue, a.defaultValue, a.maxValue) for a in font["fvar"].axes}
        loc = {}
        for tag, (lo, dflt, hi) in axes.items():
            loc[tag] = dflt
        if wght is not None and "wght" in axes:
            lo, _, hi = axes["wght"]
            loc["wght"] = max(lo, min(hi, wght))
        font = instancer.instantiateVariableFont(font, loc, inplace=False)
    opts = subset.Options()
    opts.unicodes = subset.parse_unicodes(UNICODES)
    opts.layout_features = ["kern", "liga", "ccmp", "locl", "mark", "mkmk"]
    opts.name_IDs = [0, 1, 2, 3, 4, 6, 13, 14]       # 0 = copyright, 13/14 = license text and URL (the OFL wants them kept)
    opts.notdef_outline = True
    opts.glyph_names = False
    opts.hinting = False          # smaller; PDF viewers/browsers don't need TT hints
    opts.drop_tables += ["DSIG", "STAT", "meta", "MVAR", "HVAR", "avar", "fvar", "gvar"]
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=opts.unicodes)
    sub.subset(font)
    if rename:
        neutral_names(font, *rename)
    buf = io.BytesIO()
    font.save(buf)
    return buf.getvalue()

manifest = []
total = 0
for number, (fid, label, cat, styles) in enumerate(FAMILIES, 1):
    entry = {"id": fid, "label": label, "category": cat, "styles": {}}
    print(label, file=sys.stderr)
    for style, (path, wght) in styles.items():
        data = build(path, wght, (number, style) if fid in RESERVED_NAME else None)
        key = f"{fid}-{style[0]}"
        with open(os.path.join(OUT, key + ".ttf"), "wb") as fh:
            fh.write(data)
        entry["styles"][style] = key
        total += len(data)
        print(f"    {key}.ttf  {len(data)/1024:.0f} KB", file=sys.stderr)
    manifest.append(entry)

with open(os.path.join(OUT, "manifest.json"), "w") as fh:
    json.dump(manifest, fh, indent=1)
print(f"Total {total/1024:.0f} KB (base64 will be ~{total*4/3/1024:.0f} KB)", file=sys.stderr)
