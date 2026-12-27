// Draws every card twice (light and dark) into cards/ and writes ../README.md.
// Edit config.json, not this file, to change what the cards say.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const here = (p) => new URL(p, import.meta.url);
const config = JSON.parse(await readFile(here('config.json'), 'utf8'));
const fontFile = (w) => readFile(here(`node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${w}-normal.woff2`));
const FONTS = { 400: await fontFile(400), 700: await fontFile(700) };

// ---------- small helpers ----------

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const n = (v) => String(Math.round(v * 100) / 100);
const fmt = (v) => v.toLocaleString('en-US');
const CHAR = 0.6; // JetBrains Mono: every letter is 0.6 of the font size wide

// Same seed, same numbers: the cards don't change between runs unless the data does.
function random(seed) {
  let a = parseInt(createHash('sha1').update(seed).digest('hex').slice(0, 8), 16);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mix(a, b, t) {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [rgb(a), rgb(b)];
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

// ---------- animation ----------
// Every piece builds at its own delay, all pieces hold, then they clear together.
// With no animation (or reduced motion) each piece is simply drawn finished.

const HIDDEN = {
  pop: 'opacity:0;transform:scale(0)',
  fade: 'opacity:0',
  drop: 'opacity:0;transform:translateY(-60px)',
  flip: 'opacity:0;transform:scaleX(0)',
  draw: 'transform:scaleY(0)',
};
const SHOWN = {
  pop: 'opacity:1;transform:scale(1)',
  fade: 'opacity:1',
  drop: 'opacity:1;transform:translateY(0)',
  flip: 'opacity:1;transform:scaleX(1)',
  draw: 'transform:scaleY(1)',
};
const LONGEST_BUILD = 4;

class Card {
  constructor(name, width, height, theme, seconds = 13) {
    Object.assign(this, { name, width, height, theme, seconds });
    this.c = config.colors[theme];
    this.body = [];
    this.defs = [];
    this.css = new Map();
    this.letters = { 400: new Set(), 700: new Set() };
  }

  pct(s) { return n((s / this.seconds) * 100) + '%'; }

  // Returns a class that plays `type` starting at `delay` seconds.
  anim(type, delay, length = 0.4) {
    const d = Math.round(Math.min(delay, LONGEST_BUILD) * 10) / 10;
    const id = `${type[0]}${type[1]}${Math.round(d * 10)}_${Math.round(length * 10)}`;
    if (!this.css.has(id)) {
      const clear = this.seconds - 1.2 + (0.7 * d) / LONGEST_BUILD;
      const hide = HIDDEN[type];
      const show = SHOWN[type];
      this.css.set(id,
        `@keyframes ${id}{0%,${this.pct(d)}{${hide}}${this.pct(d + length)},${this.pct(clear)}{${show}}${this.pct(clear + 0.3)},100%{${hide}}}` +
        `.${id}{animation:${id} ${this.seconds}s ease-out infinite}`);
    }
    return `${type} ${id}`;
  }

  add(...svg) { this.body.push(...svg); return this; }

  square(x, y, size, fill, cls = '') {
    return `<rect x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" rx="${n(size * 0.2)}" fill="${fill}"${cls && ` class="${cls}"`}/>`;
  }

  text(x, y, value, { size = 22, bold = false, fill = this.c.text, anchor = 'start', cls = '' } = {}) {
    const weight = bold ? 700 : 400;
    for (const ch of String(value)) this.letters[weight].add(ch);
    return `<text x="${n(x)}" y="${n(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${cls && ` class="${cls}"`} xml:space="preserve">${esc(value)}</text>`;
  }

  title(command) {
    return this.text(36, 52, '$ ', { size: 24, bold: true, fill: this.c.squares[3] }) +
      this.text(36 + 2 * 24 * CHAR, 52, command, { size: 24, bold: true });
  }

  sampleLabel() {
    const w = 11 * 17 * CHAR + 24;
    return `<rect x="${n(this.width - 36 - w)}" y="28" width="${n(w)}" height="32" rx="6" fill="none" stroke="${this.c.muted}"/>` +
      this.text(this.width - 36 - w / 2, 50, 'Sample data', { size: 17, fill: this.c.muted, anchor: 'middle' });
  }

  async save(alt) {
    let fonts = '';
    for (const weight of [400, 700]) {
      const letters = [...this.letters[weight]].join('');
      if (!letters) continue;
      const cut = await subsetFont(FONTS[weight], letters, { targetFormat: 'woff2' });
      fonts += `@font-face{font-family:JBM;font-weight:${weight};src:url(data:font/woff2;base64,${cut.toString('base64')}) format("woff2")}`;
    }
    const css = fonts +
      'text{font-family:JBM,ui-monospace,Consolas,monospace}' +
      '.pop,.drop,.flip,.draw{transform-box:fill-box}.pop,.flip{transform-origin:center}.draw{transform-origin:top}' +
      [...this.css.values()].join('') +
      '@media (prefers-reduced-motion:reduce){*{animation:none!important}}';
    const { width: w, height: h, c } = this;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(alt)}">` +
      `<style>${css}</style>${this.defs.length ? `<defs>${this.defs.join('')}</defs>` : ''}` +
      `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="16" fill="${c.card}" stroke="${c.border}" stroke-width="2"/>` +
      `${this.body.join('')}</svg>\n`;
    await writeFile(here(`cards/${this.name}-${this.theme}.svg`), svg);
  }
}

// ---------- logos ----------

function icon(card, key, x, y, size, color) {
  const found = simpleIcons['si' + key[0].toUpperCase() + key.slice(1)];
  const wrap = (inner) => `<g transform="translate(${n(x)} ${n(y)}) scale(${n(size / 24)})">${inner}</g>`;
  if (found) return wrap(`<path d="${found.path}" fill="${color}"/>`);
  const line = `fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
  // Logos that simple-icons doesn't have are drawn as simple line icons.
  const drawn = {
    csharp: `<path ${line} d="M12 1.5 21 6.7v10.6l-9 5.2-9-5.2V6.7zM11 9.2a3.6 3.6 0 1 0 0 5.6M14.6 9.5v5M17.4 9.5v5M13.4 11h5.2M13.4 13h5.2"/>`,
    linkedin: `<path ${line} d="M4 2h16a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM7 10.5V17M7 7v.1M11.5 17v-6.5M11.5 13.5a2.8 2.8 0 0 1 5.5 0V17"/>`,
    email: `<path ${line} d="M3 4.5h18a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1zM2.5 6l9.5 7 9.5-7"/>`,
  };
  return wrap(drawn[key] ?? `<path ${line} d="M8 6l-6 6 6 6M16 6l6 6-6 6"/>`);
}

// ---------- the photo as squares ----------

async function readPhoto() {
  const { file, left, top, size, squares: grid = 40, lines = 0 } = config.photo;
  const path = fileURLToPath(here(file));
  const { data, info } = await sharp(path).rotate().flatten({ background: '#fff' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels } = info;
  const at = (x, y) => data.subarray((y * w + x) * channels, (y * w + x) * channels + 3);
  const grey = (x, y) => { const [r, g, b] = at(x, y); return 0.299 * r + 0.587 * g + 0.114 * b; };
  const plain = at(0, 0); // the top left corner shows the background colour
  const isPlain = (x, y) => at(x, y).every((v, i) => Math.abs(v - plain[i]) < (config.photo.tolerance ?? 10));

  // The background is everything in the corner's colour that connects to the top or upper sides of the photo.
  const back = new Uint8Array(w * h);
  const queue = [];
  const visit = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h || back[y * w + x] || !isPlain(x, y)) return;
    back[y * w + x] = 1;
    queue.push([x, y]);
  };
  for (let x = 0; x < w; x++) visit(x, 0);
  for (let y = 0; y < h / 2; y++) { visit(0, y); visit(w - 1, y); }
  while (queue.length) {
    const [x, y] = queue.pop();
    visit(x + 1, y); visit(x - 1, y); visit(x, y + 1); visit(x, y - 1);
  }

  const cells = [];
  for (let row = 0; row < grid; row++) {
    for (let col = 0; col < grid; col++) {
      const seen = [];
      let all = 0;
      for (let y = Math.floor(top + (row * size) / grid); y < top + ((row + 1) * size) / grid; y++) {
        for (let x = Math.floor(left + (col * size) / grid); x < left + ((col + 1) * size) / grid; x++) {
          all++;
          if (x < 0 || y < 0 || x >= w || y >= h || back[y * w + x]) continue;
          seen.push(grey(x, y));
        }
      }
      // "lines" mixes in the darkest part of each square, so thin drawn lines survive.
      seen.sort((a, b) => a - b);
      const mean = seen.reduce((a, b) => a + b, 0) / seen.length;
      const dark = seen[Math.floor(seen.length * 0.15)];
      cells.push({ row, col, light: seen.length > all / 2 ? mean * (1 - lines) + dark * lines : null });
    }
  }
  // Seven equal-sized groups from darkest to lightest, softened with the real brightness.
  const sorted = cells.filter((c) => c.light !== null).map((c) => c.light).sort((a, b) => a - b);
  const low = sorted[Math.floor(sorted.length * 0.03)];
  const high = sorted[Math.floor(sorted.length * 0.97)];
  for (const c of cells) {
    if (c.light === null) continue;
    const rank = sorted.findIndex((v) => v >= c.light) / sorted.length;
    const real = Math.min(1, Math.max(0, (c.light - low) / (high - low)));
    c.shade = Math.min(6, Math.floor((rank * 0.5 + real * 0.5) * 7)); // 0 = darkest, 6 = lightest
  }
  return cells;
}

// ---------- 5x7 pixel letters ----------

const PIXELS = {
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01110 10001 10000 10000 10000 10001 01110', D: '11110 10001 10001 10001 10001 10001 11110',
  E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01110', H: '10001 10001 10001 11111 10001 10001 10001',
  I: '11111 00100 00100 00100 00100 00100 11111', J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 11001 10101 10011 10001 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110', P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110', V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 11011 10001', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
};

// ---------- the cards ----------

function header(theme, photo) {
  const card = new Card('header', 1280, 420, theme, 14);
  const { c } = card;
  const levels = c.squares;

  // Left: the photo. Shades run from the first filled square to the fullest one.
  const shades = Array.from({ length: 7 }, (_, i) => {
    const t = (i / 6) * 3;
    const k = Math.min(2, Math.floor(t));
    return mix(levels[k + 1], levels[k + 2], t - k);
  });
  const rand = random('photo');
  const grid = Math.sqrt(photo.length);
  const cell = 360 / grid, side = n(cell * 0.84);
  const groups = new Map();
  for (const p of photo) {
    // On light cards dark hair gets the strongest colour; on dark cards bright skin does.
    const fill = p.light === null ? levels[0] : shades[theme === 'light' ? 6 - p.shade : p.shade];
    const step = Math.round(((p.row + p.col) / (2 * grid - 2)) * 22 + rand() * 5);
    // Squares of one colour that appear together share one path, which keeps the file small.
    if (!groups.has(step)) groups.set(step, new Map());
    const shapes = groups.get(step);
    shapes.set(fill, `${shapes.get(fill) ?? ''}M${n(30 + p.col * cell)} ${n(30 + p.row * cell)}h${side}v${side}h-${side}z`);
  }
  for (const [step, squares] of groups) card.add(`<g class="${card.anim('fade', step / 10)}">${[...squares].map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join('')}</g>`);

  // Right: the name on a contribution graph.
  const letters = [...config.name.toUpperCase()].slice(0, 8);
  const nameCols = letters.length * 6 - 1;
  const pitch = Math.min(19.5, 800 / (nameCols + 4));
  const cols = Math.floor(800 / pitch);
  const rows = 11;
  const size = pitch * 0.83;
  const x0 = 442;
  const y0 = 36;
  const startCol = Math.floor((cols - nameCols) / 2);
  const lit = new Set();
  letters.forEach((ch, i) => (PIXELS[ch] ?? '').split(' ').forEach((bits, r) =>
    [...bits].forEach((bit, b) => bit === '1' && lit.add(`${startCol + i * 6 + b},${r + 2}`))));

  const noise = random('name');
  const on = [], clip = [];
  for (let col = 0; col < cols; col++) {
    const random2 = [], name = [];
    for (let row = 0; row < rows; row++) {
      const x = x0 + col * pitch, y = y0 + row * pitch;
      card.add(card.square(x, y, size, levels[0]));
      const v = noise();
      if (v > 0.45) random2.push(card.square(x, y, size, levels[v > 0.9 ? 3 : v > 0.72 ? 2 : 1]));
      if (lit.has(`${col},${row}`)) {
        name.push(card.square(x, y, size, levels[theme === 'light' ? 3 : 4]));
        clip.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" rx="${n(size * 0.2)}"/>`);
      }
    }
    // The random graph appears, then dims as the name lights up over it.
    const start = Math.round((col / cols) * 8) / 10;
    const dim = 1.5 + start * 2.2;
    const id = `no${Math.round(start * 10)}`;
    card.css.set(id, `@keyframes ${id}{0%,${card.pct(start)}{opacity:0}${card.pct(start + 0.3)},${card.pct(dim)}{opacity:1}${card.pct(dim + 0.5)},${card.pct(12.9)}{opacity:.16}${card.pct(13.3)},100%{opacity:0}}.${id}{animation:${id} 14s linear infinite}`);
    card.add(`<g opacity=".16" class="${id}">${random2.join('')}</g>`);
    if (name.length) on.push(`<g class="${card.anim('fade', dim + 0.1)}">${name.join('')}</g>`);
  }
  card.add(...on);

  // A soft light that sweeps across the name.
  card.defs.push(`<clipPath id="name">${clip.join('')}</clipPath>`,
    '<linearGradient id="light"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>');
  card.css.set('sweep', `@keyframes sweep{0%,${card.pct(4.4)}{transform:translateX(0);opacity:1}${card.pct(6.4)},100%{transform:translateX(1060px);opacity:1}}.sweep{animation:sweep 14s ease-in-out infinite}`);
  card.add(`<g clip-path="url(#name)"><rect x="${x0 - 230}" y="${y0}" width="220" height="${n(rows * pitch)}" fill="url(#light)" opacity="0" class="sweep"/></g>`);

  const roleSize = Math.min(26, Math.floor(790 / (config.role.length * CHAR)));
  card.add(
    card.text(x0, 312, config.role, { size: roleSize, bold: true, cls: card.anim('fade', 1) }),
    card.square(x0, 341, 16, levels[3], card.anim('pop', 1.3)),
    card.text(x0 + 28, 356, config.location, { size: 22, fill: c.muted, cls: card.anim('fade', 1.3) }),
  );
  return [card, `${config.name}. ${config.role}. ${config.location}.`];
}

function about(theme) {
  const rowH = 58;
  const card = new Card('about', 1280, 92 + config.about.length * rowH + 14, theme, 13);
  const { c } = card;
  card.add(card.title('git log --graph'));
  const x = 50, y0 = 104;
  const last = config.about.length - 1;
  card.add(`<rect x="${x - 2}" y="${y0}" width="4" height="${last * rowH}" rx="2" fill="${c.squares[2]}" class="${card.anim('draw', 0.3, last * 0.6)}"/>`);
  config.about.forEach((item, i) => {
    const y = y0 + i * rowH, d = 0.3 + i * 0.6;
    const hash = createHash('sha1').update(item.message).digest('hex').slice(0, 7);
    const head = i === 0 ? '(HEAD -> main) ' : '';
    card.add(card.square(x - 11, y - 11, 22, c.squares[i === 0 ? 3 : 2], card.anim('pop', d)));
    const at = 86, w = 22 * CHAR;
    card.add(`<g class="${card.anim('fade', d + 0.1)}">` +
      card.text(at, y + 8, hash, { fill: c.muted }) +
      (head ? card.text(at + 9 * w, y + 8, head, { bold: true, fill: theme === 'light' ? c.squares[3] : c.squares[4] }) : '') +
      card.text(at + (9 + head.length) * w, y + 8, item.message, { bold: i === 0 }) +
      card.text(1244, y + 8, item.date, { fill: c.muted, anchor: 'end' }) + '</g>');
  });
  return [card, 'About me: ' + config.about.map((a) => `${a.message} (${a.date})`).join('; ')];
}

function stack(theme) {
  const tools = config.stack.slice(0, 16);
  const gap = 16, tile = (1280 - 72 - 7 * gap) / 8;
  const rows = Math.ceil(tools.length / 8);
  const card = new Card('stack', 1280, 80 + rows * (tile + gap) + 20, theme, 13);
  const { c } = card;
  card.add(card.title('ls stack/'));
  tools.forEach((tool, i) => {
    const x = 36 + (i % 8) * (tile + gap), y = 80 + Math.floor(i / 8) * (tile + gap);
    card.add(`<g class="${card.anim('flip', 0.2 + i * 0.18)}">` +
      `<rect x="${n(x)}" y="${n(y)}" width="${tile}" height="${tile}" rx="14" fill="${c.squares[0]}" stroke="${c.border}" stroke-width="2"/>` +
      icon(card, tool.icon, x + tile / 2 - 25, y + 26, 50, theme === 'light' ? c.squares[3] : c.squares[4]) +
      card.text(x + tile / 2, y + 112, tool.name, { size: 18, bold: true, anchor: 'middle' }) + '</g>');
  });
  return [card, 'Tools I use: ' + tools.map((t) => t.name).join(', ')];
}

function stats(theme, data) {
  const card = new Card('stats', 630, 420, theme, 12);
  const { c } = card;
  card.add(card.title('git stats'));
  if (data.sample) card.add(card.sampleLabel());
  const items = [['Commits', data.commits], ['PRs', data.pullRequests], ['Issues', data.issues], ['Stars', data.stars], ['Repos', data.repos]];
  const top = Math.log10(Math.max(10, ...items.map((i) => i[1])) + 1);
  const blockH = 24, base = 356, colW = (630 - 72) / 5;
  items.forEach(([label, value], i) => {
    const mid = 36 + colW * (i + 0.5);
    // Log scale, so small numbers still show. Zero is one empty row.
    const blocks = value ? Math.max(1, Math.round((Math.log10(value + 1) / top) * 9)) : 0;
    for (let b = 0; b < Math.max(1, blocks); b++) {
      const fill = blocks ? c.squares[Math.min(4, 1 + Math.floor((b / 9) * 4))] : c.squares[0];
      card.add(`<g class="${card.anim('drop', 0.2 + i * 0.25 + b * 0.15)}">` +
        [-1, 0, 1].map((k) => card.square(mid - 10 + k * blockH, base - (b + 1) * blockH + 4, 20, fill)).join('') + '</g>');
    }
    card.add(card.text(mid, base - Math.max(1, blocks) * blockH - 10, fmt(value), { size: 24, bold: true, anchor: 'middle', cls: card.anim('fade', 0.5 + i * 0.25 + blocks * 0.15) }));
    card.add(card.text(mid, 388, label, { size: 18, fill: c.muted, anchor: 'middle' }));
  });
  return [card, (data.sample ? 'Sample data. ' : '') + 'GitHub stats: ' + items.map(([l, v]) => `${fmt(v)} ${l.toLowerCase()}`).join(', ')];
}

function languages(theme, data) {
  const card = new Card('languages', 630, 420, theme, 12);
  const { c } = card;
  card.add(card.title('code --by-language'));
  if (data.sample) card.add(card.sampleLabel());
  const total = data.languages.reduce((s, l) => s + l.size, 0);
  let list = data.languages.slice(0, 6);
  const rest = data.languages.slice(6).reduce((s, l) => s + l.size, 0);
  if (rest) list = [...list, { name: 'Other', color: c.muted, size: rest }];
  // Whole percentages that add up to exactly 100.
  const parts = list.map((l) => ({ ...l, exact: total ? (l.size / total) * 100 : 0 }));
  parts.forEach((p) => (p.count = Math.floor(p.exact)));
  let left = total ? 100 - parts.reduce((s, p) => s + p.count, 0) : 0;
  for (const p of [...parts].sort((a, b) => (b.exact % 1) - (a.exact % 1))) if (left-- > 0) p.count++;

  const cells = parts.flatMap((p) => Array(p.count).fill(p.color ?? c.muted));
  for (let i = 0; i < 100; i++) {
    const x = 36 + (i % 10) * 30.5, y = 84 + Math.floor(i / 10) * 30.5;
    card.add(card.square(x, y, 26, c.squares[0]));
    if (cells[i]) card.add(card.square(x, y, 26, cells[i], card.anim('pop', 0.2 + i * 0.03)));
  }
  let shown = 0;
  parts.forEach((p, i) => {
    const y = 104 + i * 42, cls = card.anim('fade', 0.2 + shown * 0.03);
    shown += p.count;
    card.add(`<g class="${cls}">` + card.square(368, y - 14, 18, p.color ?? c.muted) +
      card.text(396, y + 1, p.name.length > 12 ? p.name.slice(0, 11) + '…' : p.name, { size: 19 }) +
      card.text(594, y + 1, p.count ? `${p.count}%` : '<1%', { size: 19, bold: true, anchor: 'end' }) + '</g>');
  });
  return [card, (data.sample ? 'Sample data. ' : '') + 'Languages: ' + parts.map((p) => `${p.name} ${p.count || 'under 1'}%`).join(', ')];
}

function findStreaks(days) {
  let longest = { length: 0 }, run = [];
  for (const day of days) {
    run = day.count ? [...run, day] : [];
    if (run.length > longest.length) longest = { length: run.length, days: run };
  }
  // Today may still be empty, so a streak that reached yesterday is still going.
  const upTo = days.at(-1)?.count ? days : days.slice(0, -1);
  const current = [];
  for (let i = upTo.length - 1; i >= 0 && upTo[i].count; i--) current.unshift(upTo[i]);
  return { longest: longest.days ?? [], current };
}

function streak(theme, data) {
  const card = new Card('streak', 1280, 290, theme, 14);
  const { c } = card;
  const { days, total } = data.calendar;
  const { longest, current } = findStreaks(days);
  card.add(card.title('git log --since="1 year ago"'));
  if (data.sample) card.add(card.sampleLabel());
  const pitch = 16.4, x0 = 36, y0 = 118;
  const month = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  const short = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const lastWeek = days.at(-1).week;
  let lastLabel = -3;
  for (const day of days) {
    const x = x0 + day.week * pitch, y = y0 + day.weekday * pitch;
    if (day.date.endsWith('-01') && day.week - lastLabel >= 3 && day.week < lastWeek - 1) {
      lastLabel = day.week;
      card.add(card.text(x, y0 - 12, month(day.date), { size: 16, fill: c.muted }));
    }
    card.add(card.square(x, y, 13.4, c.squares[0]));
    if (day.level) card.add(card.square(x, y, 13.4, c.squares[day.level], card.anim('pop', 0.1 + day.week * 0.03)));
  }
  // Then the longest streak lights up, one day at a time.
  const step = Math.min(0.2, 2 / Math.max(1, longest.length));
  longest.forEach((day, i) => {
    const x = x0 + day.week * pitch, y = y0 + day.weekday * pitch;
    card.add(`<rect x="${n(x - 0.5)}" y="${n(y - 0.5)}" width="14.4" height="14.4" rx="3" fill="${c.squares[theme === 'light' ? 3 : 4]}" stroke="${c.text}" stroke-width="2" class="${card.anim('pop', 1.9 + i * step)}"/>`);
  });
  const range = (list) => (list.length ? `${short(list[0].date)} to ${short(list.at(-1).date)}` : 'none yet');
  const plural = (v) => `${v} ${v === 1 ? 'day' : 'days'}`;
  [
    [fmt(total), 'contributions', 'in the last year'],
    [plural(current.length), 'current streak', range(current)],
    [plural(longest.length), 'longest streak', range(longest)],
  ].forEach(([big, label, dates], i) => {
    const y = 104 + i * 62;
    card.add(`<g class="${card.anim('fade', 0.3 + i * 0.6)}">` + card.square(944, y - 19, 20, c.squares[i + 1]) +
      card.text(976, y, big, { size: 25, bold: true }) +
      card.text(976 + (big.length + 1) * 25 * CHAR, y, label, { size: 17, fill: c.muted }) +
      card.text(976, y + 24, dates, { size: 17, fill: c.muted }) + '</g>');
  });
  return [card, `${data.sample ? 'Sample data. ' : ''}${fmt(total)} contributions in the last year. Current streak ${plural(current.length)}, longest streak ${plural(longest.length)}.`];
}

function projectsHeading(theme) {
  const card = new Card('projects', 1280, 84, theme, 13);
  card.add(card.title('ls projects/'));
  const count = 24;
  for (let i = 0; i < count; i++) card.add(card.square(1244 - (count - i) * 22, 34, 18, card.c.squares[1 + Math.floor((i / count) * 4)], card.anim('pop', i * 0.08)));
  return [card, 'Projects'];
}

function wrap(text, max) {
  const lines = [''];
  for (const word of text.split(' ')) {
    if ((lines.at(-1) + ' ' + word).trim().length > max) lines.push(word);
    else lines[lines.length - 1] = (lines.at(-1) + ' ' + word).trim();
  }
  return lines;
}

function project(theme, p, i) {
  const card = new Card(`project-${i + 1}`, 630, 240, theme, 13);
  const { c } = card;
  const d = i * 0.2;
  const size = Math.min(26, Math.floor(520 / (p.name.length * CHAR)));
  card.add(card.square(36, 34, 24, c.squares[3], card.anim('pop', d)),
    card.text(74, 55, p.name, { size, bold: true, cls: card.anim('fade', d + 0.2) }));
  wrap(p.description, 46).slice(0, 3).forEach((line, k) => card.add(card.text(36, 100 + k * 30, line, { size: 20, fill: c.muted, cls: card.anim('fade', d + 0.4 + k * 0.2) })));
  card.add(`<g class="${card.anim('fade', d + 1)}"><circle cx="45" cy="201" r="9" fill="${p.languageColor}"/>${card.text(62, 207, p.language, { size: 18 })}</g>`);
  let right = 594;
  [...p.tags].reverse().forEach((tag, k) => {
    const w = tag.length * 17 * CHAR + 22;
    right -= w;
    card.add(`<g class="${card.anim('pop', d + 1.2 + (p.tags.length - k) * 0.15)}"><rect x="${n(right)}" y="184" width="${n(w)}" height="34" rx="7" fill="${c.squares[0]}" stroke="${c.border}"/>${card.text(right + w / 2, 207, tag, { size: 17, anchor: 'middle' })}</g>`);
    right -= 10;
  });
  return [card, `${p.name}: ${p.description} ${p.language}.`];
}

function link(theme, l, i) {
  const card = new Card(`link-${i + 1}`, 300, 84, theme, 13);
  const { c } = card;
  const w = 34 + 16 + l.name.length * 22 * CHAR;
  const x = (300 - w) / 2;
  card.add(`<g class="${card.anim('flip', 0.2 + i * 0.25)}">` + icon(card, l.icon, x, 25, 34, theme === 'light' ? c.squares[3] : c.squares[4]) + '</g>',
    card.text(x + 50, 50, l.name, { bold: true, cls: card.anim('fade', 0.4 + i * 0.25) }));
  return [card, l.name];
}

function footer(theme) {
  const card = new Card('footer', 1280, 176, theme, 12);
  const { c } = card;
  card.add(card.title('git push origin main'));
  const count = 46;
  for (let i = 0; i < count; i++) {
    const x = 36 + i * 26.3;
    card.add(card.square(x, 78, 22, c.squares[0]), card.square(x, 78, 22, c.squares[1 + Math.floor((i / count) * 4)], card.anim('pop', 0.3 + i * 0.06)));
  }
  card.add(card.text(36, 144, 'Everything up-to-date', { size: 22, fill: c.muted, cls: card.anim('fade', 3.3) }));
  return [card, 'git push origin main. Everything up-to-date.'];
}

// ---------- data ----------

function sampleData() {
  const rand = random('sample');
  const today = new Date().toLocaleDateString('en-CA', { timeZone: config.timezone });
  const end = new Date(today + 'T00:00:00Z');
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 364 - end.getUTCDay());
  const days = [];
  for (let i = 0, d = new Date(start); d <= end; i++, d.setUTCDate(d.getUTCDate() + 1)) {
    const v = rand();
    const level = (i > 200 && i < 215) || i > 360 ? 1 + Math.floor(v * 4) : v > 0.6 ? 1 + Math.floor((v - 0.6) * 10) : 0;
    days.push({ date: d.toISOString().slice(0, 10), week: Math.floor(i / 7), weekday: i % 7, count: level * 2, level });
  }
  return {
    sample: true, commits: 240, pullRequests: 18, issues: 7, stars: 12, repos: 20, followers: 5,
    languages: [['Python', '#3572A5', 40], ['C#', '#178600', 25], ['TypeScript', '#3178c6', 18], ['C++', '#f34b7d', 10], ['HTML', '#e34c26', 7]].map(([name, color, size]) => ({ name, color, size })),
    calendar: { total: days.reduce((s, d) => s + d.count, 0), days },
  };
}

let data;
try {
  data = JSON.parse(await readFile(here('data/github.json'), 'utf8'));
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
  data = sampleData();
  console.log('No data/github.json, so the number cards use sample data.');
}

// ---------- draw everything ----------

await mkdir(here('cards/'), { recursive: true });
const photo = await readPhoto();
const alts = {};
for (const theme of ['light', 'dark']) {
  const cards = [
    header(theme, photo), about(theme), stack(theme), stats(theme, data), languages(theme, data), streak(theme, data),
    projectsHeading(theme), ...config.projects.map((p, i) => project(theme, p, i)),
    ...config.links.map((l, i) => link(theme, l, i)), footer(theme),
  ];
  await Promise.all(cards.map(([card, alt]) => { alts[card.name] = alt; return card.save(alt); }));
}

const picture = (name, width) =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alts[name])}"></picture>`;
const linked = (name, width, url) => `<a href="${esc(url)}">${picture(name, width)}</a>`;
const row = (...items) => `<p align="center">\n${items.join('\n')}\n</p>`;

const lines = [
  '<!-- Made by profile/render.mjs. Edit profile/config.json instead of this file. -->',
  row(picture('header', '100%')), row(picture('about', '100%')), row(picture('stack', '100%')),
  row(picture('stats', '49%'), picture('languages', '49%')),
  row(picture('streak', '100%')), row(picture('projects', '100%')),
];
for (let i = 0; i < config.projects.length; i += 2) {
  lines.push(row(...config.projects.slice(i, i + 2).map((p, k) => linked(`project-${i + k + 1}`, '49%', p.url))));
}
lines.push(row(...config.links.map((l, i) => linked(`link-${i + 1}`, '23%', l.url))), row(picture('footer', '100%')));
await writeFile(here('../README.md'), lines.join('\n\n') + '\n');
console.log(`Drew ${Object.keys(alts).length} cards in light and dark, and wrote README.md.`);
