'use strict';

// The pictures a pasted Homeroom link shows: the image a chat app (iMessage,
// WhatsApp, Slack, X) draws under a link it unfurls. Each is a 1200 x 630
// JPEG, the size every large card is drawn at, so no chat app crops it.
//
//   generalJpeg({ address })  the front page's picture, which every page
//                             without one of its own shows too: the home
//                             page's sky, the wordmark and the address along
//                             the top, "Apps the internet builds together" in
//                             the middle and the landing's four people along
//                             the bottom edge.
//   projectJpeg({ name, color, icon, picture, address })
//                             a public project's: its Discover picture fills
//                             the card, with its icon and name on a dark band
//                             along the bottom and the wordmark and address
//                             at the bottom right. A picture squarer than 3:2
//                             is kept whole at full height, its sides filled
//                             from its own edge colours. With no picture, its
//                             icon, large, on its colour stands in.
//   changeJpeg({ title, fallback, project, icon, before, after, address })
//                             a change's: the sky, with the wordmark and
//                             address along the top, then its before and
//                             after stills, else its after still beside its
//                             title, else its title alone, and the project's
//                             icon and "A change to <project>" at the foot.
//   addressOf(origin)         the address a picture names: the origin's host.
//
// No picture says a status or a count. A pasted card is drawn once and kept,
// so "Up for a vote" or "87 members" would be wrong by the time somebody
// read it.
//
// The words are drawn as outlines from the fonts in src/assets/link-preview
// (static instances of the shell's own Source Serif 4 and Geist, cut to the
// Latin letters and punctuation titles use), never as text elements left to
// the renderer: the server's image has no system fonts, so such text would
// come out blank or in whatever font was there.

const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');
const sharp = require('sharp');

const WIDTH = 1200;
const HEIGHT = 630;
const PAD = 80;
const TRACKING = -0.035;
const HEADLINE = 'Apps the internet builds together';

const ASSETS = path.join(__dirname, '..', 'assets', 'link-preview');
const BRAND = path.join(__dirname, '..', '..', 'public', 'brand');

let fonts = null;
function loadFonts() {
  if (!fonts) {
    const parse = (file) => {
      const buf = fs.readFileSync(path.join(ASSETS, file));
      return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    };
    fonts = { serif: parse('source-serif-4-460.ttf'), sans: parse('geist-500.ttf') };
  }
  return fonts;
}

function oneLine(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

// ── Words ────────────────────────────────────────────────────────────────

// One run of text as an outline: each glyph placed by its advance, kerning
// and the given tracking (em fraction, negative tightens).
function runPath(font, text, x, y, size, tracking = 0) {
  const scale = size / font.unitsPerEm;
  const glyphs = font.stringToGlyphs(text);
  let pen = x;
  const parts = [];
  for (let i = 0; i < glyphs.length; i += 1) {
    const glyph = glyphs[i];
    // Anything `drawable` let through that still has no glyph is skipped
    // rather than drawn as a box.
    if (glyph.index === 0) continue;
    parts.push(glyph.getPath(pen, y, size).toPathData(2));
    pen += (glyph.advanceWidth || 0) * scale + tracking * size;
    if (i + 1 < glyphs.length) pen += font.getKerningValue(glyph, glyphs[i + 1]) * scale;
  }
  return { d: parts.join(''), width: pen - x - (glyphs.length ? tracking * size : 0) };
}

// The text without the characters the font does not carry (an emoji, a
// script the fonts leave out), and the spaces they leave closed up, so a
// title is never drawn with boxes or holes in it.
function drawable(font, text) {
  return oneLine(Array.from(String(text || '')).filter((ch) => /\s/.test(ch) || font.charToGlyphIndex(ch) > 0).join(''));
}

function runWidth(font, text, size, tracking = 0) {
  return runPath(font, text, 0, 0, size, tracking).width;
}

// Words into lines no wider than `width`; a word wider than a line alone is
// cut by characters.
function wrap(font, text, size, width, tracking) {
  const lines = [];
  let line = '';
  for (const word of oneLine(text).split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (runWidth(font, next, size, tracking) <= width) { line = next; continue; }
    if (line) lines.push(line);
    line = word;
    while (runWidth(font, line, size, tracking) > width && line.length > 1) {
      let cut = line.length - 1;
      while (cut > 1 && runWidth(font, line.slice(0, cut), size, tracking) > width) cut -= 1;
      lines.push(line.slice(0, cut));
      line = line.slice(cut);
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Text at the largest of `sizes` whose lines fit `width`, number at most
 * `maxLines` and stand no taller than `height`; else the smallest size with
 * its last line ending in an ellipsis.
 */
function fitLines(font, text, width, { sizes, maxLines, height = Infinity, leading = 1.06, tracking = TRACKING }) {
  for (const size of sizes) {
    const lines = wrap(font, text, size, width, tracking);
    if (lines.length <= maxLines && lines.length * size * leading <= height) return { size, lines, tracking, leading };
  }
  const size = sizes[sizes.length - 1];
  const lines = wrap(font, text, size, width, tracking);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last.length > 1 && runWidth(font, `${last}…`, size, tracking) > width) last = last.slice(0, -1).trimEnd();
    lines[maxLines - 1] = `${last.replace(/[\s,;:.–—-]+$/, '')}…`;
  }
  return { size, lines, tracking, leading };
}

// One line of `text` cut at the end, with an ellipsis, to fit `width`.
function fitOne(font, text, size, width) {
  let line = text;
  if (runWidth(font, line, size) <= width) return line;
  while (line.length > 1 && runWidth(font, `${line}…`, size) > width) line = line.slice(0, -1).trimEnd();
  return `${line}…`;
}

function svgDoc(parts) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">${parts.join('')}</svg>`);
}

// Lines of serif from `top`, each `size * leading` under the last.
function drawLines(parts, fit, x, top, fill) {
  let baseline = top + fit.size * 0.82;
  for (const line of fit.lines) {
    parts.push(`<path d="${runPath(loadFonts().serif, line, x, baseline, fit.size, fit.tracking).d}" fill="${fill}"/>`);
    baseline += fit.size * fit.leading;
  }
}

/** The host of an origin, as a picture names it: `app.onhomeroom.com`. Empty when there is none. */
function addressOf(origin) {
  const m = /^https?:\/\/([A-Za-z0-9.-]+)(?::\d+)?$/.exec(String(origin || ''));
  return m ? m[1].toLowerCase() : '';
}

// ── Pictures ─────────────────────────────────────────────────────────────

// The brand's pictures, read and sized once per process.
const kept = new Map();
function once(key, make) {
  if (!kept.has(key)) kept.set(key, make().catch((err) => { kept.delete(key); throw err; }));
  return kept.get(key);
}

function skyPng() {
  return once('sky', () => sharp(path.join(BRAND, 'sky.webp')).resize(WIDTH, HEIGHT, { fit: 'cover' }).png().toBuffer());
}

function peoplePng() {
  return once('people', async () => {
    const buf = await sharp(path.join(BRAND, 'landing-people.webp'))
      .resize({ width: WIDTH, height: 320, fit: 'inside' }).png().toBuffer();
    const { width, height } = await sharp(buf).metadata();
    return { buf, width, height };
  });
}

// The wordmark at `width`, black or white.
function wordmark(width, white = false) {
  return once(`wordmark|${width}|${white}`, async () => {
    let img = sharp(path.join(BRAND, 'homeroom-logotype-black.png')).resize({ width });
    if (white) img = img.negate({ alpha: false });
    const buf = await img.png().toBuffer();
    return { buf, width, height: (await sharp(buf).metadata()).height };
  });
}

/** Homeroom's own icon, as a project's icon is passed: PNG bytes. */
function homeroomMark() {
  return once('mark', () => fs.promises.readFile(path.join(BRAND, 'homeroom-mark.png')));
}

function flat(color) {
  return sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: color } }).png().toBuffer();
}

/**
 * A picture cut to w x h (cover), with rounded corners, an optional ring and
 * a soft shadow under it: what `place` puts on a card.
 */
async function tile(input, w, h, { radius, ring = 0, ringColor = 'rgba(255,255,255,0.9)', shadow = 0.3, drop = 8, blur = 14 }) {
  const mask = Buffer.from(`<svg width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${radius}" fill="#fff"/></svg>`);
  let pic = await sharp(input).resize(w, h, { fit: 'cover' }).flatten({ background: '#ffffff' })
    .composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  if (ring) {
    const outer = Buffer.from(`<svg width="${w + ring * 2}" height="${h + ring * 2}"><rect width="${w + ring * 2}" height="${h + ring * 2}" rx="${radius + ring}" fill="${ringColor}"/></svg>`);
    pic = await sharp(outer).composite([{ input: pic, left: ring, top: ring }]).png().toBuffer();
  }
  const fw = w + ring * 2;
  const fh = h + ring * 2;
  const pad = 30;
  const under = await sharp(Buffer.from(`<svg width="${fw + pad * 2}" height="${fh + pad * 2}"><rect x="${pad}" y="${pad + drop}" width="${fw}" height="${fh}" rx="${radius + ring}" fill="rgba(0,0,0,${shadow})"/></svg>`))
    .blur(blur).png().toBuffer();
  return { pic, shadow: under, pad, w: fw, h: fh };
}

// A picture fitted inside a box (never enlarged past `upscale`), as a tile.
async function framed(input, boxW, boxH, { radius, upscale = 1.25 }) {
  const meta = await sharp(input).metadata();
  const scale = Math.min(boxW / meta.width, boxH / meta.height, upscale);
  const w = Math.max(1, Math.round(meta.width * scale));
  const h = Math.max(1, Math.round(meta.height * scale));
  return tile(input, w, h, { radius, shadow: 0.22, drop: 6, blur: 12 });
}

function place(t, x, y) {
  return [
    { input: t.shadow, left: Math.round(x - t.pad), top: Math.round(y - t.pad) },
    { input: t.pic, left: Math.round(x), top: Math.round(y) },
  ];
}

// The wordmark at the top left and the address at the top right.
async function topRow(parts, layers, address, ink = '#000') {
  const mark = await wordmark(170, ink !== '#000');
  layers.push({ input: mark.buf, left: PAD, top: 56 });
  const { sans } = loadFonts();
  const text = drawable(sans, address);
  if (!text) return;
  const size = 24;
  parts.push(`<path d="${runPath(sans, text, WIDTH - PAD - runWidth(sans, text, size), 92, size).d}" fill="${ink}"/>`);
}

/** The front page's picture, and every page's without one of its own. */
async function generalJpeg({ address = '' } = {}) {
  const { serif } = loadFonts();
  const parts = [];
  const layers = [];
  const fit = fitLines(serif, HEADLINE, WIDTH - PAD * 2, { sizes: [84, 76, 68, 60], maxLines: 2 });
  let baseline = 238;
  for (const line of fit.lines) {
    const w = runWidth(serif, line, fit.size, fit.tracking);
    parts.push(`<path d="${runPath(serif, line, (WIDTH - w) / 2, baseline, fit.size, fit.tracking).d}" fill="#000"/>`);
    baseline += fit.size * fit.leading;
  }
  await topRow(parts, layers, address);
  const people = await peoplePng();
  return sharp(await skyPng()).composite([
    { input: people.buf, left: Math.round((WIDTH - people.width) / 2), top: HEIGHT - people.height },
    { input: svgDoc(parts) },
    ...layers,
  ]).jpeg({ quality: 84 }).toBuffer();
}

// A picture as wide as 3:2 or wider covers the card.
const WIDE_FILL = 1.5;
const FEATHER = 56;

/**
 * A project's picture across the whole card. A wide one covers it. A squarer
 * one is kept whole at full height, and each side is its own outer strip,
 * averaged to a colour per sixth of its height, stretched and blurred, with
 * the seams feathered: the background runs on, and nothing of the subject
 * (a tier list's bottom row, a game's title) is cut off or pulled into it.
 */
async function fillCard(bytes) {
  const opaque = await sharp(bytes).rotate().flatten({ background: '#ffffff' }).png().toBuffer();
  const m = await sharp(opaque).metadata();
  if (!m.width || !m.height) throw new Error('unreadable picture');
  if (m.width / m.height >= WIDE_FILL) return sharp(opaque).resize(WIDTH, HEIGHT, { fit: 'cover' }).png().toBuffer();
  const w = Math.round(HEIGHT * m.width / m.height);
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${HEIGHT}"><defs><linearGradient id="f" x1="0" y1="0" x2="1" y2="0">`
    + `<stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="${FEATHER / w}" stop-color="#fff" stop-opacity="1"/>`
    + `<stop offset="${1 - FEATHER / w}" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>`
    + `<rect width="${w}" height="${HEIGHT}" fill="url(#f)"/></svg>`);
  const middle = await sharp(opaque).resize(w, HEIGHT).ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  const side = Math.ceil((WIDTH - w) / 2) + FEATHER;
  const strip = Math.max(4, Math.min(m.width, Math.round(m.width * 0.04)));
  const edge = async (left) => {
    const avg = await sharp(opaque).extract({ left, top: 0, width: strip, height: m.height })
      .resize(1, 6, { fit: 'fill', kernel: 'cubic' }).png().toBuffer();
    return sharp(await sharp(avg).resize(side, HEIGHT, { fit: 'fill', kernel: 'cubic' }).png().toBuffer()).blur(40).png().toBuffer();
  };
  const ground = await sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: '#808080' } })
    .composite([
      { input: await edge(0), left: 0, top: 0 },
      { input: await edge(m.width - strip), left: WIDTH - side, top: 0 },
    ]).png().toBuffer();
  return sharp(ground).composite([{ input: middle, left: Math.round((WIDTH - w) / 2), top: 0 }]).png().toBuffer();
}

// No picture: the icon, large, on the project's colour stands in for one.
async function iconGround(color, icon) {
  const ground = await flat(color);
  if (!icon) return ground;
  const size = 248;
  try {
    const big = await tile(icon, size, size, { radius: 56 });
    return sharp(ground).composite(place(big, (WIDTH - size) / 2, 92)).png().toBuffer();
  } catch {
    return ground;
  }
}

/**
 * A public project's picture. `icon` and `picture` are image bytes (any kind
 * sharp reads) or null; `color` is the project's colour, behind its icon
 * when it has no picture.
 */
async function projectJpeg({ name = '', color = '#2a2e34', icon = null, picture = null, address = '' } = {}) {
  const { serif, sans } = loadFonts();
  let ground = null;
  if (picture) ground = await fillCard(picture).catch(() => null);
  const pictured = Boolean(ground);
  if (!ground) ground = await iconGround(color, icon);
  const parts = [];
  const layers = [];
  // One dark band along the bottom carries the words; the top of the
  // picture stays clear.
  const shade = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><defs>`
    + '<linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/>'
    + '<stop offset="0.45" stop-color="#000" stop-opacity="0.5"/><stop offset="1" stop-color="#000" stop-opacity="0.82"/></linearGradient></defs>'
    + `<rect y="290" width="${WIDTH}" height="${HEIGHT - 290}" fill="url(#b)"/></svg>`);
  const T = 96;
  const left = 72;
  const right = WIDTH - 72;
  const iy = HEIGHT - 56 - T - 8;
  let x = left;
  if (pictured && icon) {
    const small = await tile(icon, T, T, { radius: 22, ring: 4 }).catch(() => null);
    if (small) {
      layers.push(...place(small, left, iy));
      x = left + T + 8 + 26;
    }
  }
  // The wordmark over the address, right-aligned, level with the icon.
  const mark = await wordmark(150, true);
  layers.push({ input: mark.buf, left: right - mark.width, top: iy + 18 });
  const host = drawable(sans, address);
  const hostSize = 20;
  const hostWidth = host ? runWidth(sans, host, hostSize) : 0;
  if (host) {
    parts.push(`<path d="${runPath(sans, host, right - hostWidth, iy + 18 + mark.height + 34, hostSize).d}" fill="#fff" fill-opacity="0.85"/>`);
  }
  const title = drawable(serif, name);
  if (title) {
    const column = Math.max(mark.width, hostWidth);
    const fit = fitLines(serif, title, right - column - 48 - x, { sizes: [72, 64, 58, 52, 46], maxLines: 2, leading: 1.04 });
    const lineHeight = fit.size * fit.leading;
    const middle = iy + (T + 8) / 2;
    const first = middle - ((fit.lines.length - 1) * lineHeight) / 2 + fit.size * 0.32;
    drawLines(parts, fit, x, first - fit.size * 0.82, '#fff');
  }
  return sharp(ground).composite([{ input: shade }, ...layers, { input: svgDoc(parts) }]).jpeg({ quality: 86 }).toBuffer();
}

// A small pill over a still: "Before" or "After".
function pill(parts, label, cx, y) {
  const { sans } = loadFonts();
  const size = 22;
  const padX = 18;
  const h = 38;
  const w = runWidth(sans, label, size) + padX * 2;
  parts.push(`<rect x="${cx - w / 2}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="#fff"/>`);
  parts.push(`<path d="${runPath(sans, label, cx - w / 2 + padX, y + h / 2 + size * 0.36, size).d}" fill="#000"/>`);
}

// The middle of a change's picture: its before and after stills side by side.
async function pairMiddle(parts, layers, before, after) {
  const boxW = 330;
  const boxH = 300;
  const gap = 70;
  const top = 182;
  const start = (WIDTH - boxW * 2 - gap) / 2;
  const stills = [await framed(before, boxW, boxH, { radius: 18 }), await framed(after, boxW, boxH, { radius: 18 })];
  stills.forEach((still, i) => {
    const bx = start + i * (boxW + gap);
    layers.push(...place(still, bx + (boxW - still.w) / 2, top + (boxH - still.h) / 2));
    pill(parts, i ? 'After' : 'Before', bx + boxW / 2, 128);
  });
  const ax = WIDTH / 2;
  const ay = top + boxH / 2;
  parts.push(`<circle cx="${ax}" cy="${ay}" r="24" fill="#fff"/>`
    + `<path d="M${ax - 10} ${ay} H${ax + 9} M${ax + 2} ${ay - 8} L${ax + 10} ${ay} L${ax + 2} ${ay + 8}" stroke="#000" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`);
}

// Its after still on the right, its title on the left.
async function afterMiddle(parts, layers, heading, after) {
  const still = await framed(after, 400, 380, { radius: 18 });
  const sx = WIDTH - PAD - still.w;
  layers.push(...place(still, sx, 150 + (380 - still.h) / 2));
  const fit = fitLines(loadFonts().serif, heading, sx - PAD - 60, { sizes: [68, 60, 54, 48, 44], maxLines: 4, height: 300 });
  drawLines(parts, fit, PAD, 160, '#000');
}

// Its title alone.
function titleMiddle(parts, heading) {
  const fit = fitLines(loadFonts().serif, heading, WIDTH - PAD * 2, { sizes: [84, 76, 68, 60, 54, 48, 44], maxLines: 3, height: 320 });
  drawLines(parts, fit, PAD, 168, '#000');
}

/**
 * A change's picture. `before` and `after` are the change's public stills
 * (image bytes) or null: both draw the pair, `after` alone draws it beside
 * the title, neither draws the title. `fallback` names the change when its
 * title is wholly in a script the fonts leave out.
 */
async function changeJpeg({ title = '', fallback = 'A change', project = '', icon = null, before = null, after = null, address = '' } = {}) {
  const { serif, sans } = loadFonts();
  const heading = drawable(serif, title) || fallback;
  let parts = [];
  let layers = [];
  try {
    if (before && after) await pairMiddle(parts, layers, before, after);
    else if (after) await afterMiddle(parts, layers, heading, after);
    else titleMiddle(parts, heading);
  } catch {
    // A still that cannot be read leaves the title.
    parts = [];
    layers = [];
    titleMiddle(parts, heading);
  }
  await topRow(parts, layers, address);
  // The project at the foot: its icon and "A change to <project>".
  const footY = 520;
  let x = PAD;
  if (icon) {
    const small = await tile(icon, 52, 52, { radius: 12, shadow: 0.22, drop: 6, blur: 12 }).catch(() => null);
    if (small) {
      layers.push(...place(small, PAD, footY));
      x = PAD + 52 + 18;
    }
  }
  const size = 26;
  const foot = fitOne(sans, drawable(sans, `A change to ${oneLine(project)}`), size, WIDTH - PAD - x);
  parts.push(`<path d="${runPath(sans, foot, x, footY + 26 + size * 0.36, size).d}" fill="#000"/>`);
  return sharp(await skyPng()).composite([...layers, { input: svgDoc(parts) }]).jpeg({ quality: 86 }).toBuffer();
}

module.exports = {
  generalJpeg,
  projectJpeg,
  changeJpeg,
  homeroomMark,
  addressOf,
  loadFonts,
  drawable,
  runWidth,
  fitLines,
  HEADLINE,
  WIDTH,
  HEIGHT,
};
