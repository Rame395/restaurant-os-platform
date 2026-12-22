/* Flat-vector dish & scene artwork ported from /design/index.html.
   Used automatically whenever a dish or editorial frame has no photo URL. */

const K = {
  ink: '#1A1918',
  linen: '#F1ECE1',
  cream: '#F9F6F0',
  crim: '#9E1B1B',
  wood: '#B98A5A',
  leaf: '#5E9B4B',
  dleaf: '#2E6F40',
  chili: '#C8321E',
  gold: '#D99A3A',
  gold2: '#C77F24',
  glaze: '#A85A1E',
  brown: '#7A4A2A',
  dark: '#4A2C1E',
  rice: '#FBF8EF',
  prawn: '#F0957A',
  tofu: '#F2E3B8',
  yolk: '#F6C445',
  noodle: '#E8C777',
  nut: '#D2A56A',
  carrot: '#E8862E',
  pink: '#F2B8C0',
  pine: '#F3D35A',
};

type Rng = () => number;

function rng(seed: string): Rng {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rr = (r: Rng, a: number, b: number) => a + r() * (b - a);
const n1 = (n: number) => n.toFixed(1);

function pts(r: Rng, n: number, rad: number, min = 18, ox = 0, oy = 0): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let g = 0;
  while (out.length < n && g++ < 500) {
    const a = r() * 6.283;
    const d = Math.sqrt(r()) * rad;
    const x = Math.cos(a) * d + ox;
    const y = Math.sin(a) * d + oy;
    if (out.every((p) => Math.hypot(p[0] - x, p[1] - y) >= min)) out.push([x, y]);
  }
  return out;
}

const at = (r: Rng, x: number, y: number) =>
  `transform="translate(${n1(x)} ${n1(y)}) rotate(${n1(rr(r, 0, 180))})"`;

const D = {
  chunks: (r: Rng, cols: string[], n = 9, rad = 56, ox = 0, oy = 0) =>
    pts(r, n, rad, 21, ox, oy)
      .map(
        ([x, y], i) =>
          `<rect x="-12" y="-9" width="24" height="18" rx="5" fill="${cols[i % cols.length]}" ${at(r, x, y)}/>`,
      )
      .join(''),
  nug: (r: Rng, cols: string[], n = 8, rx = 17, ry = 11, rad = 56, ox = 0, oy = 0) =>
    pts(r, n, rad, rx * 1.5, ox, oy)
      .map(
        ([x, y], i) =>
          `<ellipse rx="${rx}" ry="${ry}" fill="${cols[i % cols.length]}" ${at(r, x, y)}/>`,
      )
      .join(''),
  balls: (r: Rng, cols: string[], n = 6, br = 15, rad = 50) =>
    pts(r, n, rad, br * 2.05)
      .map(
        ([x, y], i) =>
          `<circle cx="${n1(x)}" cy="${n1(y)}" r="${br}" fill="${cols[i % cols.length]}"/>`,
      )
      .join(''),
  rings: (r: Rng, col: string, n = 9) =>
    pts(r, n, 58, 27)
      .map(
        ([x, y]) =>
          `<circle cx="${n1(x)}" cy="${n1(y)}" r="10" fill="none" stroke="${col}" stroke-width="7"/>`,
      )
      .join(''),
  noodles: (r: Rng, cols: string[], sw = 7, n = 12) =>
    Array.from({ length: n }, (_, i) =>
      `<ellipse cx="${n1(rr(r, -14, 14))}" cy="${n1(rr(r, -14, 14))}" rx="${n1(rr(r, 28, 62))}" ry="${n1(rr(r, 16, 48))}" fill="none" stroke="${cols[i % cols.length]}" stroke-width="${sw}" transform="rotate(${n1(rr(r, 0, 180))})"/>`,
    ).join(''),
  rice: (r: Rng, col: string, flecks: string[] = [], rad = 60, ox = 0, oy = 0) =>
    `<circle cx="${ox}" cy="${oy}" r="${rad}" fill="${col}"/>` +
    pts(r, flecks.length ? 30 : 0, rad - 8, 9, ox, oy)
      .map(
        ([x, y], i) =>
          `<circle cx="${n1(x)}" cy="${n1(y)}" r="3" fill="${flecks[i % flecks.length]}"/>`,
      )
      .join(''),
  dumplings: (col: string) =>
    [0, 60, 120, 180, 240, 300]
      .map(
        (a) =>
          `<g transform="rotate(${a}) translate(0 -50)"><path d="M-21 9A21 21 0 0 1 21 9Z" fill="${col}"/><path d="M-10 -3v7M0 -7v11M10 -3v7" stroke="#D5C59A" stroke-width="2" stroke-linecap="round"/></g>`,
      )
      .join(''),
  skewers: () =>
    [-32, 0, 32]
      .map(
        (y) =>
          `<g transform="rotate(-14) translate(0 ${y})"><path d="M-74 0H76" stroke="${K.wood}" stroke-width="3" stroke-linecap="round"/>${[-46, -22, 2, 26]
            .map(
              (x, i) =>
                `<rect x="${x}" y="-9" width="20" height="18" rx="5" fill="${i % 2 ? K.gold2 : K.gold}"/>`,
            )
            .join('')}</g>`,
      )
      .join(''),
  rolls: () =>
    [
      [-18, -34],
      [10, -8],
      [-14, 18],
      [16, 44],
    ]
      .map(
        ([x, y]) =>
          `<g transform="translate(${x} ${y}) rotate(-22)"><rect x="-32" y="-10" width="64" height="20" rx="10" fill="${K.gold}"/><path d="M-20 -8v16M20 -8v16" stroke="${K.gold2}" stroke-width="2"/></g>`,
      )
      .join(''),
  strips: (r: Rng, cols: string[], n = 36) =>
    pts(r, n, 60, 5)
      .map(
        ([x, y], i) =>
          `<rect x="-16" y="-2.200" width="32" height="4.400" rx="2" fill="${cols[i % cols.length]}" ${at(r, x, y)}/>`,
      )
      .join(''),
  chips: (r: Rng, n = 15) =>
    pts(r, n, 54, 11)
      .map(
        ([x, y], i) =>
          `<rect x="-19" y="-5" width="38" height="10" rx="2" fill="${i % 2 ? '#DDA636' : '#E9B949'}" ${at(r, x, y)}/>`,
      )
      .join(''),
  slice: (col: string, top: string) =>
    `<g transform="rotate(-12)"><path d="M-50 30 50 0-50-30Z" fill="${col}"/><path d="M-50 30v-60" stroke="${top}" stroke-width="12"/><circle cx="-30" cy="0" r="6" fill="${top}"/></g>`,
  fish: (col: string) =>
    `<g transform="rotate(-18)"><path d="M48 0l28-22v44z" fill="${col}"/><path d="M-64 0C-42-31 30-31 54 0 30 31-42 31-64 0Z" fill="${col}"/><circle cx="-46" cy="-5" r="3.500" fill="${K.ink}"/><path d="M-14-16 -4 16M8-17 18 15M30-12 36 10" stroke="${K.glaze}" stroke-width="3" stroke-linecap="round"/></g>`,
  leg: (col: string) =>
    `<path d="M14-12 60-46" stroke="#FBF8EF" stroke-width="10" stroke-linecap="round"/><circle cx="62" cy="-48" r="9" fill="#FBF8EF"/><ellipse cx="-12" cy="8" rx="46" ry="31" fill="${col}" transform="rotate(-24 -12 8)"/>`,
  pool: (col: string, rx = 66, ry = 56, ox = 0, oy = 0) =>
    `<ellipse cx="${ox}" cy="${oy}" rx="${rx}" ry="${ry}" fill="${col}"/>`,
  egg: (x: number, y: number) =>
    `<ellipse cx="${x}" cy="${y}" rx="16" ry="20" fill="#fff"/><circle cx="${x}" cy="${y + 2}" r="9" fill="${K.yolk}"/>`,
  fried: (x: number, y: number) =>
    `<circle cx="${x}" cy="${y}" r="21" fill="#fff"/><circle cx="${x + 14}" cy="${y + 10}" r="13" fill="#fff"/><circle cx="${x - 2}" cy="${y - 2}" r="9" fill="${K.yolk}"/>`,
  nori: (x: number, y: number, a = 0) =>
    `<rect x="${x - 15}" y="${y - 21}" width="30" height="42" rx="2" fill="#22331F" transform="rotate(${a} ${x} ${y})"/>`,
  lime: (x: number, y: number, a = 0) =>
    `<g transform="translate(${x} ${y}) rotate(${a})"><path d="M-15 0A15 15 0 0 1 15 0Z" fill="#7FA83A"/><path d="M-11 0A11 11 0 0 1 11 0Z" fill="#D7E8A0"/></g>`,
  dip: (col: string, x: number, y: number) =>
    `<circle cx="${x}" cy="${y}" r="21" fill="#fff" stroke="#E3DCCD" stroke-width="2"/><circle cx="${x}" cy="${y}" r="15" fill="${col}"/>`,
  herb: (r: Rng, n = 7, rad = 58) =>
    pts(r, n, rad, 12)
      .map(([x, y]) => `<ellipse rx="7.500" ry="3.600" fill="${K.leaf}" ${at(r, x, y)}/>`)
      .join(''),
  chili: (r: Rng, n = 6, rad = 58) =>
    pts(r, n, rad, 12)
      .map(
        ([x, y]) =>
          `<rect x="-5.500" y="-1.800" width="11" height="3.600" rx="1.800" fill="${K.chili}" ${at(r, x, y)}/>`,
      )
      .join(''),
  sesame: (r: Rng, n = 16, rad = 56) =>
    pts(r, n, rad, 8)
      .map(([x, y]) => `<ellipse rx="2.800" ry="1.500" fill="#F4E7C3" ${at(r, x, y)}/>`)
      .join(''),
  spring: (r: Rng, n = 9, rad = 58) =>
    pts(r, n, rad, 10)
      .map(
        ([x, y]) =>
          `<circle cx="${n1(x)}" cy="${n1(y)}" r="3.200" fill="none" stroke="${K.leaf}" stroke-width="2.200"/>`,
      )
      .join(''),
  nuts: (r: Rng, n = 8, rad = 54) =>
    pts(r, n, rad, 13)
      .map(([x, y]) => `<ellipse rx="6.500" ry="4" fill="${K.nut}" ${at(r, x, y)}/>`)
      .join(''),
};

const VES = {
  bowl: (s?: string) => `<circle r="100" fill="#fff"/><circle r="86" fill="${s || '#F3EEE3'}"/>`,
  dbowl: (s?: string) => `<circle r="100" fill="#2B2826"/><circle r="86" fill="${s || '#F3EEE3'}"/>`,
  plate: () =>
    `<circle r="104" fill="#fff"/><circle r="80" fill="none" stroke="#E9E3D6" stroke-width="2"/>`,
};

const mainPlate = (r: Rng, pool: string, cols: string[], extra = '') =>
  VES.plate() +
  D.pool(pool, 52, 60, -28, 4) +
  D.chunks(r, cols, 8, 42, -28, 4) +
  D.rice(r, K.rice, [], 34, 50, -6) +
  extra;

const curry = (r: Rng, col: string, cols: string[], extra = '') =>
  VES.bowl(col) + D.chunks(r, cols, 6, 50) + D.herb(r, 6) + D.chili(r, 4) + extra;

const DISH: Record<string, (r: Rng) => string> = {
  'prawn-crackers': (r) => VES.bowl() + D.nug(r, ['#FBF1E4', '#F6DFCB', '#FFF6EC'], 9, 24, 17, 54),
  'salt-and-pepper-squid': (r) => VES.plate() + D.rings(r, K.gold) + D.chili(r, 7) + D.spring(r, 8),
  'chicken-wings': (r) =>
    VES.plate() + D.nug(r, [K.glaze, '#B96A24'], 7, 24, 14, 54) + D.sesame(r) + D.spring(r, 6),
  'chicken-momo': () => VES.plate() + D.dumplings(K.tofu) + D.dip(K.chili, 0, 0),
  'vegetable-momo': () => VES.plate() + D.dumplings('#DDE8C8') + D.dip('#C9772E', 0, 0),
  'chicken-satay': () => VES.plate() + D.skewers() + D.dip(K.nut, 52, 56),
  'papaya-salad': (r) =>
    VES.bowl() +
    D.strips(r, ['#D9E6B0', '#E8F0CC', K.carrot, '#C7DB8E']) +
    D.chili(r, 6) +
    D.nuts(r, 7) +
    D.lime(48, 44, 30),
  'chicken-goodie-parcel': (r) =>
    VES.plate() + D.nug(r, [K.gold, K.gold2], 5, 20, 18, 44) + D.dip(K.chili, 50, 54),
  'golden-dynamite-chicken': (r) =>
    VES.bowl() +
    D.nug(r, [K.gold, K.gold2], 9, 17, 13) +
    D.nug(r, ['#E8632B'], 6, 6, 3, 56) +
    D.spring(r, 7),
  'crispy-prawn-bites': (r) =>
    VES.plate() + D.nug(r, [K.gold, K.prawn], 8, 19, 11, 50) + D.dip('#E8632B', 54, 54),
  'bang-bang-cauliflower': (r) =>
    VES.bowl() +
    D.balls(r, ['#F3E2B5', '#EFD79C'], 7, 16) +
    D.nug(r, ['#E8632B'], 8, 7, 3, 54) +
    D.sesame(r, 14) +
    D.spring(r, 6),
  'vegetable-spring-roll': () => VES.plate() + D.rolls() + D.dip(K.chili, 56, 50),
  'edamame-beans': (r) =>
    VES.bowl() + D.nug(r, [K.leaf, '#6FAE56', '#4F8A3E'], 13, 22, 7, 58) + D.sesame(r, 10),
  'honey-garlic': (r) =>
    mainPlate(r, '#E0A23C', [K.gold2, '#B9741F']) + D.sesame(r, 12, 40) + D.spring(r, 5, 40),
  'chilli-chicken': (r) =>
    mainPlate(r, '#B8402A', [K.glaze, K.leaf, K.glaze, K.chili]) + D.chili(r, 6, 40),
  'crispy-chilli-tofu': (r) =>
    mainPlate(r, '#C4472D', [K.tofu, '#EAD59E']) + D.chili(r, 7, 44) + D.spring(r, 5, 40),
  'sweet-and-sour': (r) => mainPlate(r, '#D9532B', [K.gold, K.leaf, K.pine, K.chili]),
  manchurian: (r) =>
    VES.plate() +
    D.pool(K.brown, 52, 60, -28, 4) +
    D.balls(r, ['#5A3420', '#6B3F26'], 5, 14, 34).replace(/cx="/g, 'transform="translate(-28 4)" cx="') +
    D.rice(r, K.rice, [], 34, 50, -6) +
    D.spring(r, 6, 40),
  schezwan: (r) =>
    mainPlate(r, '#A32A1C', [K.glaze, '#8E4A1A', K.chili]) + D.chili(r, 9, 46),
  'thai-red-curry': (r) => curry(r, '#C4472D', [K.tofu, K.chili, K.leaf]),
  'thai-green-curry': (r) => curry(r, '#8DAA4F', [K.tofu, '#DDE8C8', K.dleaf]),
  'massaman-curry': (r) => curry(r, '#C98A3C', [K.tofu, K.brown]) + D.nuts(r, 7),
  'thai-forest-curry': (r) =>
    curry(r, '#A65A2E', [K.leaf, K.tofu, K.dleaf]) + D.strips(r, [K.leaf], 8),
  'thai-kra-pao': (r) =>
    VES.plate() +
    D.pool('#5A3420', 52, 60, -28, 4) +
    D.nug(r, [K.brown, '#8E5A36'], 9, 9, 6, 40, -28, 4) +
    D.rice(r, K.rice, [], 34, 50, -6) +
    D.fried(50, -8) +
    D.herb(r, 8, 44) +
    D.chili(r, 5, 40),
  'cashew-stir-fry': (r) =>
    mainPlate(r, '#B9741F', [K.gold, K.leaf, K.chili]) + D.nuts(r, 9, 44),
  'crispy-coated-glazed-chicken': (r) =>
    VES.plate() +
    D.nug(r, [K.glaze, '#B96A24'], 7, 20, 14, 40, -28, 4) +
    D.rice(r, K.rice, [], 34, 50, -6) +
    D.sesame(r, 16, 46),
  'crispy-seafood-stir-fry': (r) =>
    VES.plate() +
    D.pool('#D9A441', 54, 62, -28, 4) +
    D.rings(r, K.gold, 5).replace(/<circle/g, '<circle transform="translate(-28 4) scale(.7)"') +
    D.nug(r, [K.prawn], 5, 14, 8, 40, -28, 4) +
    D.rice(r, K.rice, [], 34, 50, -6) +
    D.herb(r, 6, 44),
  donburi: (r) =>
    VES.dbowl(K.rice) +
    D.pool(K.glaze, 60, 36, 0, -26) +
    D.nug(r, ['#8E4A1A', K.glaze], 5, 18, 10, 34, 0, -28) +
    D.egg(-20, 34) +
    D.spring(r, 8, 50) +
    D.sesame(r, 10, 40),
  katsu: (r) =>
    VES.plate() +
    D.pool('#B9741F', 46, 54, -34, 10) +
    [-30, -16, -2, 12, 26]
      .map(
        (x) =>
          `<rect x="${x - 20}" y="-36" width="12" height="62" rx="5" fill="${K.gold}" transform="rotate(-12)"/>`,
      )
      .join('') +
    D.rice(r, K.rice, [], 32, 54, -4) +
    D.strips(r, [K.leaf, '#C7DB8E'], 8).replace(/translate\(/g, 'translate(30 60) scale(.3) translate('),
  teriyaki: (r) =>
    VES.plate() +
    [-34, -18, -2, 14]
      .map(
        (x) =>
          `<rect x="${x - 26}" y="-34" width="13" height="60" rx="6" fill="${K.dark}" transform="rotate(18)"/>`,
      )
      .join('') +
    D.rice(r, K.rice, [], 34, 48, 4) +
    D.sesame(r, 14, 50) +
    D.spring(r, 5, 44),
  'tori-yasai-itame': (r) =>
    VES.plate() +
    D.chunks(r, [K.tofu, K.leaf, '#EAD59E', K.dleaf], 11, 58) +
    D.strips(r, [K.carrot], 9),
  'three-flavour-fish': (r) =>
    `<ellipse rx="112" ry="88" fill="#fff"/>` +
    D.pool('#D9532B', 84, 58) +
    D.fish(K.gold) +
    D.chili(r, 8, 60) +
    D.herb(r, 7, 60),
  'tamarind-duck-confit': (r) =>
    VES.plate() +
    D.pool('#5A2A1A', 66, 54) +
    D.leg('#8E4A1A') +
    D.herb(r, 6, 50) +
    D.sesame(r, 8, 44),
  'lamb-shanks': (r) =>
    VES.bowl('#7A4A2A') + D.leg('#5A3420') + D.balls(r, [K.tofu], 3, 11, 60) + D.herb(r, 6),
  'pad-thai': (r) =>
    VES.plate() +
    D.noodles(r, ['#E0A458', '#D38F3E']) +
    D.nug(r, [K.prawn], 4, 13, 8, 40) +
    D.nuts(r, 8, 46) +
    D.spring(r, 6, 46) +
    D.lime(60, 46, 35),
  'pad-see-ew': (r) =>
    VES.plate() +
    D.noodles(r, ['#8B5A2B', '#74481F'], 11, 9) +
    D.nug(r, [K.dleaf, K.leaf], 6, 16, 7, 46) +
    D.chunks(r, [K.tofu], 3, 36),
  yakisoba: (r) =>
    VES.plate() +
    D.noodles(r, ['#C98A3C', '#B5762B']) +
    D.strips(r, [K.pink, K.dleaf, K.carrot], 12),
  'chicken-and-mushroom-yaki-udon': (r) =>
    VES.dbowl() +
    D.noodles(r, ['#F0DFB6', '#E6D09B'], 10, 9) +
    D.nug(r, [K.brown, K.tofu], 7, 12, 8, 44) +
    D.spring(r, 7, 46),
  'chow-mein': (r) =>
    VES.plate() +
    D.noodles(r, [K.noodle, '#D9B25C']) +
    D.strips(r, [K.leaf, K.carrot, K.dleaf], 12),
  'thai-fried-rice': (r) =>
    VES.plate() +
    D.rice(r, '#F1D9A0', [K.chili, K.leaf, K.yolk], 66) +
    D.lime(54, 50, 30) +
    D.herb(r, 4, 40),
  'japanese-fried-rice': (r) =>
    VES.dbowl() + D.rice(r, '#F3E6C4', [K.yolk, K.leaf, K.pink], 70) + D.nori(34, -26, 20),
  'chinese-fried-rice': (r) =>
    VES.bowl() + D.rice(r, '#EBCB8B', [K.leaf, K.yolk, K.prawn], 70) + D.spring(r, 6, 46),
  'tom-yum-soup': (r) =>
    VES.dbowl('#D9622B') +
    D.nug(r, [K.prawn], 5, 15, 9, 50) +
    D.nug(r, [K.tofu], 4, 11, 8, 54) +
    D.herb(r, 7) +
    D.chili(r, 6) +
    D.lime(-44, 40, -30),
  'chicken-miso-ramen': (r) =>
    VES.dbowl('#D8A860') +
    D.noodles(r, ['#F3E3B0', '#E9D390'], 5, 9) +
    D.egg(-36, -26) +
    D.egg(-4, -44) +
    D.nori(52, -30, 24) +
    D.nug(r, [K.tofu, '#EAD59E'], 3, 20, 10, 20, 20, 36) +
    D.spring(r, 8, 50),
  rice: (r) => `<g transform="scale(.78)">${VES.bowl(K.rice)}${D.sesame(r, 0)}</g>`,
  'egg-fried-rice': (r) =>
    `<g transform="scale(.82)">${VES.bowl()}${D.rice(r, '#F1D9A0', [K.yolk, K.leaf, '#fff'], 72)}</g>`,
  chips: (r) => VES.bowl() + D.chips(r),
  'salt-and-pepper-chips': (r) => VES.bowl() + D.chips(r) + D.chili(r, 8) + D.spring(r, 8),
  'salt-and-pepper-spiced-bag': (r) =>
    VES.plate() +
    D.chips(r, 9) +
    D.nug(r, [K.gold, K.gold2], 6, 15, 11, 50) +
    D.chili(r, 8) +
    D.spring(r, 6),
  'curry-sauce': () => `<g transform="scale(.72)">${VES.bowl('#C9962E')}</g>`,
  'sweet-and-sour-sauce': () => `<g transform="scale(.72)">${VES.bowl('#D9532B')}</g>`,
  cheesecake: (r) =>
    VES.plate() +
    D.slice('#F6E7B8', K.chili) +
    D.balls(r, [K.chili], 3, 5, 20).replace(/cx="/g, 'transform="translate(40 40)" cx="'),
  'mochi-balls': (r) => VES.plate() + D.balls(r, [K.pink, '#CFE3B4', '#FBF8EF'], 5, 19, 44),
  'chocolate-cake': () => VES.plate() + D.slice('#6B3F26', K.dark),
  'matilda-cake': () =>
    VES.plate() + D.slice(K.dark, '#2A1810') + D.pool('#2A1810', 14, 8, 44, 40),
  'ice-cream': (r) => VES.bowl() + D.balls(r, ['#FBF1DC', K.pink, '#6B3F26'], 3, 26, 30),
};

const dishG = (id: string) => `<g class="dishg">${(DISH[id] ?? DISH['rice']!)(rng(id))}</g>`;

const sticks = (x: number, y: number, a: number, s = 1) =>
  `<g transform="translate(${x} ${y}) rotate(${a}) scale(${s})"><path d="M-6-120 -3 120M8-118 6 122" stroke="${K.wood}" stroke-width="5" stroke-linecap="round"/><rect x="-14" y="70" width="30" height="12" rx="6" fill="${K.crim}"/></g>`;

const escAttr = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));

const svgWrap = (w: number, h: number, bg: string, body: string, label: string) =>
  `<svg class="art" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${escAttr(label)}"><rect width="${w}" height="${h}" fill="${bg}"/>${body}</svg>`;

const place = (list: Array<[string, number, number, number]>) =>
  list
    .map(
      ([id, x, y, s]) =>
        `<g transform="translate(${x} ${y}) scale(${s})"><g><circle cx="5" cy="7" r="${id === 'three-flavour-fish' ? 112 : 104}" fill="#000" opacity=".12"/>${dishG(id)}</g></g>`,
    )
    .join('');

function dishFrame(slug: string, label: string, isSpecial: boolean): string {
  const r = rng(slug + 'f');
  const side = r() > 0.5;
  return svgWrap(
    400,
    300,
    isSpecial ? K.ink : K.linen,
    (side
      ? `<rect x="300" y="170" width="130" height="150" fill="${isSpecial ? K.crim : '#fff'}" transform="rotate(${n1(rr(r, -14, 8))} 340 240)"/>`
      : '') +
      sticks(352, 150, side ? 6 : -5, 0.95) +
      place([[slug, 186, 150, 1.14]]),
    label,
  );
}

const SCENES: Record<string, () => string> = {
  hero: () =>
    svgWrap(
      1600,
      900,
      K.ink,
      `<rect x="1010" y="-60" width="420" height="1020" fill="#24211F" transform="rotate(8 1220 450)"/>` +
        sticks(880, 380, 24, 2) +
        place([
          ['chicken-miso-ramen', 1160, 350, 2.5],
          ['thai-green-curry', 1450, 700, 1.85],
          ['honey-garlic', 930, 730, 1.7],
          ['chicken-momo', 1490, 170, 1.45],
          ['edamame-beans', 700, 150, 0.9],
          ['sweet-and-sour-sauce', 1250, 760, 0.9],
        ]),
      'Illustration: a table of Shabankyo dishes',
    ),
  'story-home': () =>
    svgWrap(
      800,
      1000,
      K.crim,
      `<rect x="-40" y="600" width="520" height="440" fill="#7F1515" transform="rotate(-8 200 800)"/>` +
        sticks(690, 520, 10, 2) +
        place([
          ['pad-thai', 330, 300, 2.3],
          ['tom-yum-soup', 470, 760, 2],
          ['curry-sauce', 120, 590, 1],
        ]),
      'Illustration: pad thai and tom yum',
    ),
  'story-home2': () =>
    svgWrap(600, 600, K.linen, place([['chicken-satay', 300, 300, 2.3]]), 'Illustration: chicken satay'),
  'city-shanghai': () =>
    svgWrap(
      800,
      600,
      K.ink,
      ((r) =>
        `<g transform="translate(400 310)"><rect x="-26" y="-330" width="52" height="150" rx="14" fill="#3A3531" transform="rotate(38)"/><circle r="215" fill="#2B2826"/><circle r="188" fill="#3A3531"/><g transform="scale(2.200)" class="dishg">${D.chunks(r, [K.gold, K.leaf, K.pine, K.chili, K.gold2], 14, 66)}${D.chili(r, 8, 66)}${D.sesame(r, 18, 60)}</g></g>`)(
        rng('wok'),
      ) + sticks(720, 330, -8, 1.6),
      'Illustration: a wok',
    ),
  'city-bangkok': () =>
    svgWrap(
      800,
      600,
      K.dleaf,
      place([
        ['thai-red-curry', 330, 310, 2.3],
        ['rice', 650, 190, 1.25],
      ]) +
        D.lime(640, 440, 20).replace('<g ', '<g data-s ').replace(/rotate\(20\)/, 'rotate(20) scale(3)') +
        `<g transform="translate(600 520) scale(3)">${D.chili(rng('bk'), 5, 30)}</g>`,
      'Illustration: Thai red curry',
    ),
  'city-tokyo': () =>
    svgWrap(
      800,
      600,
      '#fff',
      `<rect x="40" y="60" width="520" height="480" fill="${K.linen}"/>` +
        sticks(690, 300, 4, 1.9) +
        place([
          ['chicken-miso-ramen', 310, 300, 2.3],
          ['edamame-beans', 650, 480, 0.9],
        ]),
      'Illustration: chicken miso ramen',
    ),
  g1: () =>
    svgWrap(
      800,
      800,
      K.ink,
      sticks(400, 400, 40, 2) +
        place([
          ['three-flavour-fish', 250, 240, 1.8],
          ['thai-green-curry', 590, 240, 1.5],
          ['pad-thai', 250, 590, 1.6],
          ['chicken-momo', 580, 570, 1.7],
        ]),
      'Illustration: sharing spread',
    ),
  g2: () => svgWrap(400, 300, K.linen, place([['yakisoba', 200, 150, 1.3]]), 'Illustration: yakisoba'),
  g3: () => svgWrap(400, 300, K.crim, place([['mochi-balls', 200, 150, 1.25]]), 'Illustration: mochi'),
  g4: () =>
    svgWrap(
      800,
      300,
      '#fff',
      `<rect y="110" width="800" height="80" fill="${K.linen}"/>` +
        place([
          ['chicken-satay', 140, 150, 1.15],
          ['salt-and-pepper-squid', 400, 150, 1.15],
          ['vegetable-spring-roll', 660, 150, 1.15],
        ]),
      'Illustration: starters',
    ),
  g5: () => svgWrap(400, 300, K.dleaf, place([['thai-fried-rice', 200, 150, 1.25]]), 'Illustration: Thai fried rice'),
  g6: () => svgWrap(400, 300, K.ink, place([['katsu', 200, 150, 1.25]]), 'Illustration: katsu'),
};

export function getArtworkSvg(key: string, label: string, isSpecial = false): string {
  if (SCENES[key]) return SCENES[key]!();
  if (DISH[key]) return dishFrame(key, label, isSpecial);
  return dishFrame('rice', label, isSpecial);
}

/**
 * Generates the flat Shabankyo stage backdrop (napkin, chopsticks, and subtle plate shadow)
 * behind uploaded/URL dish photos so they match illustrated dishes identically.
 */
export function getDishPhotoBackdropSvg(slug: string, isSpecial = false): string {
  const r = rng(slug + 'f');
  const side = r() > 0.5;
  const body =
    (side
      ? `<rect x="300" y="170" width="130" height="150" fill="${isSpecial ? K.crim : '#fff'}" transform="rotate(${n1(rr(r, -14, 8))} 340 240)"/>`
      : '') +
    sticks(352, 150, side ? 6 : -5, 0.95) +
    `<circle cx="191" cy="157" r="118" fill="#000" opacity=".12"/>`;
  return `<svg class="art" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="400" height="300" fill="${isSpecial ? K.ink : K.linen}"/>${body}</svg>`;
}
