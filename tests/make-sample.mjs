// Generates a fictional GEDCOM file with a deep, realistic-looking, *messy* pedigree.
//   node tests/make-sample.mjs <out.ged> [generations=10] [siblingProb=0.6] [seed=7]
// All people are invented.  The file deliberately contains awkward cases the parser and
// layout must survive: missing parents, one known parent, pedigree collapse (the same
// couple appearing in two branches), non-ASCII names, very long names, CONC/CONT lines,
// odd date forms (ABT/BEF/BET..AND/FROM..TO, month-year only, phrases), places with empty
// comma slots, adoptive/step FAMC links, and people without any sex.
import { writeFileSync } from 'node:fs';

const [, , outPath = 'tests/sample.ged', gensArg = '10', sibArg = '0.6', seedArg = '7'] = process.argv;
const GENS = +gensArg, SIB = +sibArg;
let seed = +seedArg >>> 0;
const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const chance = p => rnd() < p;
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));

const MALE = ['John', 'William', 'James', 'George', 'Charles', 'Thomas', 'Henry', 'Robert', 'Joseph', 'Edward', 'Samuel', 'Frederick', 'Albert', 'Walter', 'Arthur', 'Johann', 'Friedrich', 'Wilhelm', 'Heinrich', 'Carl', 'Patrick', 'Michael', 'Eoin', 'Lars', 'Anders', 'Ole', 'Giuseppe', 'Antonio', 'José', 'Pierre', 'Jean', 'Stanisław', 'Józef', 'Ludwig', 'Gustav', 'Ernest', 'Harold', 'Raymond', 'Donald', 'Kenneth', 'Eugene', 'Clarence', 'Elmer', 'Alexander', 'Duncan', 'Angus'];
const FEMALE = ['Mary', 'Elizabeth', 'Sarah', 'Margaret', 'Anna', 'Catherine', 'Ann', 'Jane', 'Emma', 'Martha', 'Eliza', 'Louisa', 'Charlotte', 'Harriet', 'Ellen', 'Susannah', 'Hannah', 'Maria', 'Johanna', 'Wilhelmina', 'Katharina', 'Brigid', 'Nora', 'Ingrid', 'Karin', 'Åsa', 'Giulia', 'Rosa', 'Françoise', 'Élise', 'Zofia', 'Helena', 'Dorothy', 'Helen', 'Ruth', 'Edna', 'Mildred', 'Florence', 'Alice', 'Gertrude', 'Ida', 'Bertha', 'Agnes', 'Isobel'];
const MIDDLE = ['Edward', 'Marie', 'Ann', 'Lee', 'James', 'Louise', 'Henry', 'May', 'Grace', 'Joseph', 'Rose', 'Allen', 'Jean', 'Franklin', 'Lynn', 'Alexander', 'Theodore', 'Wilhelmina', 'Magdalena'];
const SURN = ['Smith', 'Johnson', 'Miller', 'Brown', 'Davis', 'Wilson', 'Anderson', 'Taylor', 'Thomas', 'Moore', 'Martin', 'Jackson', 'Thompson', 'White', 'Harris', 'Clark', 'Lewis', 'Robinson', 'Walker', 'Young', 'Allen', 'King', 'Wright', 'Scott', 'Green', 'Baker', 'Adams', 'Nelson', 'Hill', 'Campbell', 'Mitchell', 'Roberts', 'Carter', 'Phillips', 'Evans', 'Turner', 'Parker', 'Collins', 'Edwards', 'Stewart', 'Morris', 'Murphy', 'Cook', 'Rogers', 'Morgan', 'Cooper', 'Peterson', 'Reed', 'Bailey', 'Bell', 'Müller', 'Schmidt', 'Schneider', 'Fischer', 'Weber', 'Meyer', 'Wagner', 'Becker', 'Hoffmann', 'Schäfer', 'Koch', 'Bauer', 'Richter', 'O\'Brien', 'Kelly', 'Sullivan', 'Gallagher', 'McCarthy', 'Fitzgerald', 'Lindqvist', 'Johansson', 'Olsen', 'Hansen', 'Bergström', 'Rossi', 'Russo', 'Ferrari', 'Esposito', 'García', 'Fernández', 'Dubois', 'Lefèvre', 'Nowak', 'Kowalski', 'Wiśniewski', 'Zieliński', 'Brontë', 'MacDonald', 'Stuart', 'von Hohenzollern-Sigmaringen'];
const PLACES = [
  ['Springfield', 'Sangamon', 'Illinois', 'USA'], ['Chicago', 'Cook', 'Illinois', 'USA'], ['Columbus', 'Franklin', 'Ohio', 'USA'], ['Lancaster', 'Lancaster', 'Pennsylvania', 'USA'],
  ['Richmond', 'Henrico', 'Virginia', 'USA'], ['Boston', 'Suffolk', 'Massachusetts', 'USA'], ['Portland', 'Multnomah', 'Oregon', 'USA'], ['Salem', 'Essex', 'Massachusetts', 'USA'],
  ['Burlington', 'Chittenden', 'Vermont', 'USA'], ['Atlanta', 'Fulton', 'Georgia', 'USA'], ['Dallas', 'Dallas', 'Texas', 'USA'], ['Cedar Rapids', 'Linn', 'Iowa', 'USA'],
  ['Milwaukee', 'Milwaukee', 'Wisconsin', 'USA'], ['Cork', 'County Cork', 'Ireland'], ['Dublin', 'County Dublin', 'Ireland'], ['Galway', 'County Galway', 'Ireland'],
  ['Hamburg', 'Germany'], ['Köln', 'Nordrhein-Westfalen', 'Germany'], ['Stuttgart', 'Württemberg', 'Germany'], ['München', 'Bayern', 'Germany'],
  ['Göteborg', 'Västra Götaland', 'Sweden'], ['Bergen', 'Hordaland', 'Norway'], ['Napoli', 'Campania', 'Italy'], ['Kraków', 'Małopolskie', 'Poland'],
  ['London', 'Middlesex', 'England'], ['Leeds', 'Yorkshire', 'England'], ['Edinburgh', 'Midlothian', 'Scotland'], ['Cardiff', 'Glamorgan', 'Wales'], ['Rouen', 'Normandie', 'France'],
  ['', '', 'Ohio', 'USA'], ['Wheeling', '', 'West Virginia', 'USA']
];

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const indis = [], fams = [];
let nid = 1, fid = 1;
const famsByGen = {};

function dateFor(year, precise = 0.75) {
  const r = rnd();
  if (r > precise + 0.15) return null;
  const d = `${int(1, 28)} ${pick(MONTHS)} ${year}`;
  if (r < precise * 0.7) return d;
  if (r < precise) return `${pick(MONTHS)} ${year}`;
  const q = rnd();
  if (q < 0.25) return `ABT ${year}`;
  if (q < 0.45) return `BEF ${year + 1}`;
  if (q < 0.6) return `AFT ${year - 1}`;
  if (q < 0.75) return `BET ${year - 2} AND ${year + 2}`;
  if (q < 0.85) return `EST ${year}`;
  if (q < 0.92) return `${year}`;
  return `(about the time of the harvest ${year})`;
}
const placeStr = pl => pl.join(', ');
function newPerson(sex, surname, birthYear, extra = {}) {
  const given = [pick(sex === 'M' ? MALE : FEMALE)];
  if (chance(0.45)) given.push(pick(MIDDLE));
  if (chance(0.06)) given.push(pick(MIDDLE), pick(sex === 'M' ? MALE : FEMALE));
  const lifespan = int(35, 92) - (birthYear < 1800 ? 6 : 0);
  const living = birthYear > 1935 && chance(0.85);
  const p = { id: '@I' + (nid++) + '@', sex, given: given.join(' '), surname, birthYear,
    birth: dateFor(birthYear), birthPlace: chance(0.85) ? pick(PLACES) : null,
    death: living ? null : dateFor(birthYear + lifespan, 0.7), deathPlace: !living && chance(0.7) ? pick(PLACES) : null,
    deceased: !living, famc: [], fams: [], notes: chance(0.12), ...extra };
  indis.push(p);
  return p;
}
function newFamily(h, w, marrYear) {
  const f = { id: '@F' + (fid++) + '@', husb: h, wife: w, kids: [], marr: dateFor(marrYear, 0.6), marrPlace: chance(0.7) ? pick(PLACES) : null };
  if (h) h.fams.push(f);
  if (w) w.fams.push(f);
  fams.push(f);
  return f;
}
function addChild(f, p, pedi) { f.kids.push(p); p.famc.push({ f, pedi }); }

// Root person.
const rootYear = 1976;
const root = newPerson('F', 'Thompson', rootYear, { given: 'Alexandra Marie', birth: '14 JUN 1976', birthPlace: ['Columbus', 'Franklin', 'Ohio', 'USA'], death: null, deathPlace: null, deceased: false });

function grow(person, gen) {
  if (gen >= GENS) return;
  // Probability a parent pair is known declines with depth.
  const pKnown = gen < 4 ? 1 : Math.max(0.35, 0.97 - (gen - 3) * 0.09);
  if (!chance(pKnown)) return;
  const gy = person.birthYear;
  // pedigree collapse: reuse an earlier couple of this generation
  const pool = famsByGen[gen + 1] || [];
  if (gen >= 5 && pool.length > 4 && chance(0.05)) {
    const f = pick(pool);
    if (!f.kids.includes(person)) { addChild(f, person, null); return; }
  }
  const fy = gy - int(22, 40), my = gy - int(19, 34);
  const sur = person.sex === 'M' || true ? person.surname : person.surname;
  const father = newPerson('M', sur, fy);
  // Only mother may be known, or only father.
  const roll = rnd();
  const mother = newPerson('F', pick(SURN), my);
  const f = newFamily(father, mother, gy - int(1, 5));
  (famsByGen[gen + 1] ||= []).push(f);
  addChild(f, person, chance(0.02) ? 'adopted' : null);
  // siblings
  const nsib = chance(SIB) ? int(1, 4) : 0;
  for (let i = 0; i < nsib; i++) {
    const s = newPerson(chance(0.5) ? 'M' : 'F', sur, gy + int(-8, 8));
    addChild(f, s, null);
  }
  if (roll < 0.04 && gen >= 3) { mother.__drop = true; }       // father only
  else if (roll > 0.97 && gen >= 3) { father.__drop = true; }  // mother only
  if (!father.__drop) grow(father, gen + 1);
  if (!mother.__drop) grow(mother, gen + 1);
  if (father.__drop) { f.husb = null; father.fams = []; indis.splice(indis.indexOf(father), 1); }
  if (mother.__drop) { f.wife = null; mother.fams = []; indis.splice(indis.indexOf(mother), 1); }
}
grow(root, 0);

// Root's own spouse and child so "descendants" exist in the file.
const spouse = newPerson('M', 'Bennett', 1974, { given: 'Marcus David' });
const fam0 = newFamily(spouse, root, 2003);
const kid = newPerson('M', 'Bennett', 2006, { given: 'Owen Thomas' });
addChild(fam0, kid, null);
// A step-parent family for the root (second FAMC, pedigree "step") so birth parents must win.
const stepDad = newPerson('M', 'Hargrove', 1948, { given: 'Raymond' });
const stepFam = newFamily(stepDad, root.famc[0]?.f.wife || null, 1985);
addChild(stepFam, root, 'step');
// A person with unknown sex and a bare-bones record.
const stray = newPerson('U', 'Quincy', 1950, { given: 'Pat', birth: null, birthPlace: null, death: null, deathPlace: null, deceased: false });

// ---------- Write GEDCOM ----------
const L = [];
const push = (lvl, tag, val, xref) => L.push(`${lvl}${xref ? ' ' + xref : ''} ${tag}${val !== undefined && val !== '' ? ' ' + val : ''}`);
const conc = (lvl, tag, text) => { // wrap long text with CONC/CONT at 70 chars
  const parts = text.split('\n');
  parts.forEach((part, i) => {
    let first = true;
    for (let k = 0; k < part.length || k === 0; k += 70) {
      const chunk = part.slice(k, k + 70);
      if (i === 0 && first) push(lvl, tag, chunk); else if (first) push(lvl + 1, 'CONT', chunk); else push(lvl + 1, 'CONC', chunk);
      first = false;
    }
  });
};
push(0, 'HEAD'); push(1, 'SOUR', 'SAMPLE-GEN'); push(2, 'NAME', 'Sample Ancestry Generator'); push(1, 'GEDC'); push(2, 'VERS', '5.5.1'); push(2, 'FORM', 'LINEAGE-LINKED');
push(1, 'CHAR', 'UTF-8'); push(1, 'SUBM', '@U1@');
push(0, 'SUBM', '', '@U1@'); push(1, 'NAME', 'Test User');
const emit = (lvl, tag, date, place, y) => {
  if (!date && !place && !y) return;
  push(lvl, tag, y && !date && !place ? 'Y' : '');
  if (date) push(lvl + 1, 'DATE', date);
  if (place) push(lvl + 1, 'PLAC', placeStr(place));
};
for (const p of indis) {
  push(0, 'INDI', '', p.id);
  push(1, 'NAME', `${p.given} /${p.surname}/`);
  if (p.given.includes(' ') && chance(0.5)) { push(2, 'GIVN', p.given); push(2, 'SURN', p.surname); }
  if (chance(0.05)) push(2, 'NICK', pick(['Bud', 'Sis', 'Red', 'Lizzie']));
  if (chance(0.04)) { push(1, 'NAME', `${p.given} /${pick(SURN)}/`); push(2, 'TYPE', 'married'); }
  if (p.sex !== 'U') push(1, 'SEX', p.sex);
  emit(1, 'BIRT', p.birth, p.birthPlace);
  if (!p.birth && !p.birthPlace && chance(0.4)) { push(1, 'CHR'); push(2, 'DATE', `${p.birthYear + 1}`); }
  if (p.deceased) emit(1, 'DEAT', p.death, p.deathPlace, true);
  for (const f of p.famc) { push(1, 'FAMC', f.f.id); if (f.pedi) push(2, 'PEDI', f.pedi); }
  for (const f of p.fams) push(1, 'FAMS', f.id);
  if (p.notes) conc(1, 'NOTE', `Lived a long and interesting life.\nMoved west in search of land, then back again. ${'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(2)}`);
  push(1, '_UID', 'ABCDEF' + p.id.replace(/\D/g, ''));
}
for (const f of fams) {
  push(0, 'FAM', '', f.id);
  if (f.husb) push(1, 'HUSB', f.husb.id);
  if (f.wife) push(1, 'WIFE', f.wife.id);
  emit(1, 'MARR', f.marr, f.marrPlace);
  for (const k of f.kids) push(1, 'CHIL', k.id);
}
push(0, 'TRLR');
writeFileSync(outPath, L.join('\n') + '\n', 'utf8');
console.log(`${outPath}: ${indis.length} people, ${fams.length} families, ${L.length} lines`);
