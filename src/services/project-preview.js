'use strict';

// A shared project link's preview: what a chat app (iMessage, WhatsApp,
// Slack, X) draws when somebody pastes `/app/<slug>`, the address Share
// copies for a public project (21 Oct 2026 review: a shared link is the
// real landing page, and every one previewed as the bare word "Homeroom").
//
//   previewTags(app, origin)  the head tags for a public project's page: its
//                             name, what it is, its address and its cover.
//   withPreview(html, app, origin)  the shell document with those tags,
//                             and its <title> named for the project.
//   landingTags({ origin, canonical })  the same for the front page, signed
//                             out: what Homeroom is, a brand picture, and
//                             the records that name the site and who runs it.
//   withHead(html, tags, title)  the shell document with any page's tags
//                             and exactly that <title>.
//   projectContent(app)       a public project's page in words, for a reader
//                             that runs no JavaScript: its name, what it is
//                             and its address, in a <noscript> block.
//   landingContent(apps)      the same for the front page: what Homeroom is,
//                             and a link to each listed public project.
//   withBody(html, block)     the shell document with that block as the last
//                             thing in its <body>.
//   fallbackTags({ origin })  the front page's card for every page a visitor
//                             with no session opens that has none of its own
//                             (a private or unknown project, a signed-in
//                             screen): its title, description and picture,
//                             and no address, so nothing names that page.
//   coverJpeg(app, { icon, picture, address })
//                             the project's picture, 1200 x 630
//                             (link-picture.js projectJpeg): its Discover
//                             picture filling the card, its icon and name on
//                             a dark band along the bottom.
//
// Only a project the public directory lists (public-app-directory.js) gets
// any of this; every other address is the shell as `app.get('*')` serves it,
// so a link to a private project discloses nothing.

const crypto = require('crypto');
const sharp = require('sharp');
const emojiTile = require('./emoji-tile');
const embed = require('./project-embed');
const linkPicture = require('./link-picture');

const WIDTH = linkPicture.WIDTH;
const HEIGHT = linkPicture.HEIGHT;
// The client's fallbacks (frontend/src/lib/community-color.ts): a project
// with no icon at all takes its name's swatch, anything else unreadable the
// graphite.
const SWATCHES = ['#5b7553', '#c0532f', '#6fb3a8', '#4a6fa5', '#8a5a83', '#b08344'];
const GRAPHITE = '#2a2e34';

function escapeAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// The front page's own words, signed out, and every page's without its own
// card. The description is head.html's sentence; the title says what
// Homeroom is, where the bare word "Homeroom" told a search result nothing.
const LANDING_TITLE = 'Homeroom: apps the internet builds together';
const LANDING_DESCRIPTION = 'Use an app, suggest a change, and vote on what ships. Every app has a community behind it, and you can join in.';
// The picture a shared link to the front page shows (link-picture.js
// generalJpeg): the home page's sky with the line in Source Serif, the
// wordmark and address along the top and the landing's four people along
// the bottom, at exactly 1200 x 630 so no chat app crops it. Served by
// routes/project-preview.js, which also answers LEGACY_LANDING_PATH, the
// address cards pasted before it still name.
const LANDING_PICTURE = {
  path: '/api/public/link-preview.jpg', width: 1200, height: 630, type: 'image/jpeg',
  alt: 'Apps the internet builds together, on Homeroom: a sky over four people working on laptops and a tablet.',
};
const LEGACY_LANDING_PATH = '/api/public/link-preview.png';
const LANDING_LOGO_PATH = '/brand/homeroom-mark.png';
const ORIGIN_RE = /^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?$/;

// The shell document's own description (frontend/src/head.html), one line.
// `withHead` takes it out before inserting a page's, so the page has
// exactly one. A document from an older build has none, and the removal is
// a no-op.
const SHELL_DESCRIPTION_RE = /[ \t]*<meta name="description" content="Use an app, suggest a change, and vote on what ships\. Every app has a community behind it, and you can join in\.">\n?/;

/**
 * JSON for an inline data block: `<`, `>`, `&` and the two line separators
 * escaped, so no project's name or description can close the tag or break
 * the script. The block is data, never executed.
 */
function safeJson(value) {
  return JSON.stringify(value).replace(new RegExp('[<>&\\u2028\\u2029]', 'g'),
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** The day a project was made (YYYY-MM-DD), or null when it cannot be read. */
function createdDay(app) {
  const t = Date.parse(app && app.created_at ? app.created_at : '');
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

/** A name's swatch, picked as the client picks it (FNV-1a, then mixed). */
function swatchFor(key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i += 1) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  h ^= h >>> 16; h = Math.imul(h, 0x45d9f3b); h ^= h >>> 16;
  return SWATCHES[(h >>> 0) % SWATCHES.length];
}

function hexOf([r, g, b]) {
  return `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * An icon's colour from its pixels: the average of its coloured ones (not
 * near-grey, not near-white or near-black), or null when too few are
 * coloured to lend a hue. A plainer reading than the client's, close enough
 * for a link's picture.
 */
function colorFromPixels(png) {
  let n = 0; let r = 0; let g = 0; let b = 0; let opaque = 0;
  for (let i = 0; i + 3 < png.data.length; i += 4) {
    if (png.data[i + 3] < 128) continue;
    opaque += 1;
    const pr = png.data[i]; const pg = png.data[i + 1]; const pb = png.data[i + 2];
    const max = Math.max(pr, pg, pb); const min = Math.min(pr, pg, pb);
    if (max - min < 40 || max < 50 || min > 235) continue;
    n += 1; r += pr; g += pg; b += pb;
  }
  if (!n || n / Math.max(1, opaque) < 0.03) return null;
  return hexOf([r / n, g / n, b / n]);
}

// The icon kinds a card draws from a project's own file. An SVG is left
// out: its markup is the project's, and the server draws no markup it did
// not write.
const ICON_TYPES = /^image\/(png|jpeg|webp|gif)$/i;

/**
 * The icon as PNG bytes a card can draw: the project's own file, else its
 * emoji on a white tile (emoji-tile.js), else null.
 */
async function iconPng(app, icon) {
  if (icon && icon.data && ICON_TYPES.test(icon.contentType || '')) {
    try {
      return await sharp(icon.data).png().toBuffer();
    } catch {
      // An unreadable file: the emoji, if it has one.
    }
  }
  return app.icon_emoji ? emojiTile.tilePng({ emoji: app.icon_emoji, color: '#ffffff' }) || null : null;
}

/** The cover's colour: the one the project set, else its icon's, else its name's swatch. */
function coverColor(app, picture) {
  const set = emojiTile.parseColor(app.icon_color);
  if (set) return set;
  const read = picture ? colorFromPixels(picture) : null;
  return emojiTile.parseColor(read || (app.icon_url || app.icon_emoji ? GRAPHITE : swatchFor(app.slug || '')));
}

// The kinds of picture a card draws from the project's own card picture.
const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/**
 * The project's picture, 1200 x 630 JPEG bytes (link-picture.js
 * projectJpeg). `icon` is its icon file ({ contentType, data }) or null;
 * `picture` its card picture, the one its group chose for Discover, or null;
 * `address` the host the card names.
 */
async function coverJpeg(app, { icon = null, picture = null, address = '' } = {}) {
  const drawn = await iconPng(app, icon);
  let pixels = null;
  if (drawn) {
    pixels = await sharp(drawn).ensureAlpha().raw().toBuffer().then((data) => ({ data })).catch(() => null);
  }
  const color = hexOf(coverColor(app, pixels));
  const own = picture && picture.data && PICTURE_TYPES.includes(picture.contentType) ? picture.data : null;
  return linkPicture.projectJpeg({
    name: app.name || app.slug || '', color, icon: drawn, picture: own, address,
  });
}

/** What the link says the project is: its own words, and that it is made together. */
function descriptionOf(app) {
  const own = app.description ? String(app.description).trim() : '';
  const together = 'Made together on Homeroom.';
  return own ? `${own}${/[.!?…]$/.test(own) ? '' : '.'} ${together}` : together;
}

/**
 * What the cover is drawn from, as a short version for its address: a chat
 * app keeps a card's picture by its address, so a new name, icon or picture
 * gets a new one and is fetched again.
 */
function coverVersion(app) {
  const from = [app.name, app.icon_url, app.icon_emoji, app.icon_color, app.illustration_url]
    .map((v) => (v == null ? '' : String(v))).join('|');
  return crypto.createHash('sha256').update(from).digest('hex').slice(0, 10);
}

/** The address of a project's page, and of its cover. */
function pageUrl(origin, slug) { return `${origin}/app/${encodeURIComponent(slug)}`; }
function coverPath(slug, version = '') {
  return `/api/public/apps/${encodeURIComponent(slug)}/cover.jpg${version ? `?v=${encodeURIComponent(version)}` : ''}`;
}

/**
 * The head tags for a public project's page. Its picture is always its
 * cover (coverJpeg), on a large card. `player`: whether the project can be
 * used in a post on X (services/project-embed.js embedFor), which makes X's
 * card a frame around its embed page, with the picture as the still before
 * it plays and where X runs no players.
 */
function previewTags(app, origin, { player = false, canonical = null } = {}) {
  // Where the page is listed: the platform's configured origin when the
  // caller has one (as landingTags), else the origin the pictures use.
  const home = ORIGIN_RE.test(String(canonical || '')) ? canonical : origin;
  const address = pageUrl(home, app.slug);
  const title = app.name || app.slug;
  const description = descriptionOf(app);
  const image = `${origin}${coverPath(app.slug, coverVersion(app))}`;
  // `player` is X's frame around the embed page (request 6274) and stays
  // wherever that page will answer.
  const card = player ? 'player' : 'summary_large_image';
  const tags = [
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="Homeroom">',
    `<meta property="og:title" content="${escapeAttr(title)}">`,
    `<meta property="og:description" content="${escapeAttr(description)}">`,
    `<meta property="og:url" content="${escapeAttr(address)}">`,
    // One address per project for a search engine: the page's clean path,
    // whichever way it was reached (Discover's cards, a share, the sitemap).
    `<link rel="canonical" href="${escapeAttr(address)}">`,
    `<meta name="description" content="${escapeAttr(description)}">`,
    `<meta name="twitter:card" content="${card}">`,
    `<meta name="twitter:title" content="${escapeAttr(title)}">`,
    `<meta name="twitter:description" content="${escapeAttr(description)}">`,
  ];
  if (player) {
    tags.push(
      `<meta name="twitter:image" content="${escapeAttr(image)}">`,
      `<meta name="twitter:player" content="${escapeAttr(`${origin}${embed.embedPath(app.slug)}`)}">`,
      `<meta name="twitter:player:width" content="${embed.PLAYER_WIDTH}">`,
      `<meta name="twitter:player:height" content="${embed.PLAYER_HEIGHT}">`,
    );
  }
  tags.push(
    `<meta property="og:image" content="${escapeAttr(image)}">`,
    '<meta property="og:image:type" content="image/jpeg">',
    `<meta property="og:image:width" content="${WIDTH}">`,
    `<meta property="og:image:height" content="${HEIGHT}">`,
    `<meta property="og:image:alt" content="${escapeAttr(`${title} on Homeroom`)}">`,
  );
  // A hidden record for a search engine: what the project is, where it is,
  // and the day it was made on Homeroom. Inline and same-origin: a data
  // block, never an outside script.
  const root = `${home}/`;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: title,
    description,
    url: address,
  };
  const made = createdDay(app);
  if (made) data.dateCreated = made;
  data.image = image;
  data.isPartOf = { '@type': 'WebSite', name: 'Homeroom', url: root };
  data.publisher = { '@type': 'Organization', name: 'Homeroom', url: root };
  tags.push(`<script type="application/ld+json">${safeJson(data)}</script>`);
  return tags.join('\n');
}

/**
 * The head tags for the front page as somebody signed out gets it: what
 * Homeroom is, for a search result and for a link pasted into a chat.
 *
 * `canonical` is the platform's CONFIGURED origin (app-identity-env.js
 * platformOrigin) or null: the page's one address and its og:url come from
 * it alone, never from the request's Host, so a forged Host cannot name
 * another site as this page (the rule search-robots.js shellCanonicalLink
 * keeps for the Link header). A staging copy and a server with no configured
 * address pass null and get neither. `origin` is where the pictures are
 * fetched from when there is no configured origin (the request's own, as a
 * project's cover uses); with neither, the tags carry words only.
 * `records: false` leaves out the records that name the site, for a page
 * that is not the front page (fallbackTags).
 */
function landingTags({ origin = null, canonical = null, records = true } = {}) {
  const own = ORIGIN_RE.test(String(canonical || '')) ? canonical : null;
  const base = own || (ORIGIN_RE.test(String(origin || '')) ? origin : null);
  const tags = [
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="Homeroom">',
    `<meta property="og:title" content="${escapeAttr(LANDING_TITLE)}">`,
    `<meta property="og:description" content="${escapeAttr(LANDING_DESCRIPTION)}">`,
  ];
  if (own) {
    tags.push(
      `<meta property="og:url" content="${escapeAttr(`${own}/`)}">`,
      `<link rel="canonical" href="${escapeAttr(`${own}/`)}">`,
    );
  }
  tags.push(
    `<meta name="description" content="${escapeAttr(LANDING_DESCRIPTION)}">`,
    `<meta name="twitter:card" content="${base ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${escapeAttr(LANDING_TITLE)}">`,
    `<meta name="twitter:description" content="${escapeAttr(LANDING_DESCRIPTION)}">`,
  );
  if (!base) return tags.join('\n');
  const image = `${base}${LANDING_PICTURE.path}`;
  tags.push(
    `<meta name="twitter:image" content="${escapeAttr(image)}">`,
    `<meta name="twitter:image:alt" content="${escapeAttr(LANDING_PICTURE.alt)}">`,
    `<meta property="og:image" content="${escapeAttr(image)}">`,
    `<meta property="og:image:type" content="${LANDING_PICTURE.type}">`,
    `<meta property="og:image:width" content="${LANDING_PICTURE.width}">`,
    `<meta property="og:image:height" content="${LANDING_PICTURE.height}">`,
    `<meta property="og:image:alt" content="${escapeAttr(LANDING_PICTURE.alt)}">`,
  );
  if (!records) return tags.join('\n');
  // The records a search engine reads for the site's name and who runs it:
  // the two a project's page already points at (isPartOf, publisher).
  const root = `${base}/`;
  const data = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${root}#website`,
        name: 'Homeroom',
        url: root,
        description: LANDING_DESCRIPTION,
        publisher: { '@id': `${root}#organization` },
      },
      {
        '@type': 'Organization',
        '@id': `${root}#organization`,
        name: 'Homeroom',
        url: root,
        logo: `${base}${LANDING_LOGO_PATH}`,
      },
    ],
  };
  tags.push(`<script type="application/ld+json">${safeJson(data)}</script>`);
  return tags.join('\n');
}

/**
 * The head tags for any page somebody with no session opens that has no
 * card of its own (server.js's catch-all: a private or unknown project, a
 * signed-in screen): the front page's title, description and picture, so a
 * pasted link shows what Homeroom is rather than a bare word. No og:url, no
 * canonical and no records: nothing names the page, which stays noindex, and
 * nothing says what is behind it. `origin` is where the picture is fetched
 * from (the request's own); without one, the tags carry words only.
 */
function fallbackTags({ origin = null } = {}) {
  return landingTags({ origin, canonical: null, records: false });
}

/**
 * The shell document with a page's tags in its head and exactly `title` as
 * its <title>. The shell's own description comes out, so the page has the
 * one its tags carry.
 */
function withHead(html, tags, title) {
  const at = html.indexOf('</head>');
  if (at === -1) return html;
  const named = html
    .replace('<title>Homeroom</title>', () => `<title>${escapeAttr(title)}</title>`)
    .replace(SHELL_DESCRIPTION_RE, '');
  const end = named.indexOf('</head>');
  return `${named.slice(0, end)}${tags}\n${named.slice(end)}`;
}

/** The shell document with the project's tags in its head and its name in the title. */
function withPreview(html, tags, title) {
  return withHead(html, tags, `${title} · Homeroom`);
}

// ── The page in words, for a reader that runs no JavaScript (request 7166) ──
// The served document is the app's shell for every address: the landing's
// story and a project's page are drawn by the client, so a link previewer, an
// AI crawler or a search engine that runs no script got a head and an empty
// page. These two blocks say in the body what the head's tags already say.
//
// They are <noscript>, so a browser that runs scripts never builds their
// elements: it keeps the block's inside as inert text, and the page a person
// sees is unchanged. That is also why the heading is an <h1>: the shell
// serves none of its own (tests/shell-build.test.js, PR #7192: a screen names
// itself once it is drawn), so this is the page's one top-level heading for a
// reader without scripts, and no heading at all for a reader with them.
//
// Every value is escaped, and the links are paths on this origin, made from
// the slug alone: nothing here reads the request's Host.

/** How many projects the front page links to: a page of links, not the whole directory. */
const LANDING_LINKS_MAX = 50;

/** A project's page path on this origin. */
function pagePath(slug) { return `/app/${encodeURIComponent(slug)}`; }

/**
 * A public project's page in words: its name as the heading, the sentence
 * its description tag carries (descriptionOf), and its address. Only ever
 * called for a project the public directory lists.
 */
function projectContent(app) {
  const title = app.name || app.slug;
  return [
    '<noscript>',
    `<h1>${escapeAttr(title)}</h1>`,
    `<p>${escapeAttr(descriptionOf(app))}</p>`,
    `<p><a href="${escapeAttr(pagePath(app.slug))}">Open ${escapeAttr(title)}</a></p>`,
    '<p><a href="/">Homeroom</a></p>',
    '</noscript>',
  ].join('');
}

/**
 * The front page in words: the title and the description its head carries,
 * then a link to each project in `apps`, at most LANDING_LINKS_MAX. `apps`
 * is the caller's list of public projects worth finding (the sitemap's own
 * list, routes/project-preview.js listedProjects); with none, the list and
 * its heading are left out.
 */
function landingContent(apps = []) {
  const links = (Array.isArray(apps) ? apps : [])
    .filter((app) => app && app.slug)
    .slice(0, LANDING_LINKS_MAX)
    .map((app) => `<li><a href="${escapeAttr(pagePath(app.slug))}">${escapeAttr(app.name || app.slug)}</a></li>`);
  return [
    '<noscript>',
    `<h1>${escapeAttr(LANDING_TITLE)}</h1>`,
    `<p>${escapeAttr(LANDING_DESCRIPTION)}</p>`,
    links.length ? `<h2>Public projects on Homeroom</h2><ul>${links.join('')}</ul>` : '',
    '</noscript>',
  ].join('');
}

/**
 * The shell document with `block` as the last thing in its <body>. Last, and
 * with no space around it, on purpose: the client hydrates the body's
 * children as the shell rendered them (frontend/scripts/build-shell.mjs), and
 * an element after the last of them is left alone, where one before or
 * between them would be a mismatch.
 */
function withBody(html, block) {
  const at = html.lastIndexOf('</body>');
  if (at === -1 || !block) return html;
  return `${html.slice(0, at)}${block}${html.slice(at)}`;
}

module.exports = {
  previewTags,
  withPreview,
  landingTags,
  fallbackTags,
  withHead,
  projectContent,
  landingContent,
  withBody,
  LANDING_LINKS_MAX,
  LANDING_TITLE,
  LANDING_DESCRIPTION,
  LANDING_PICTURE,
  LEGACY_LANDING_PATH,
  SHELL_DESCRIPTION_RE,
  createdDay,
  coverJpeg,
  iconPng,
  descriptionOf,
  colorFromPixels,
  swatchFor,
  coverPath,
  coverVersion,
  pageUrl,
  WIDTH,
  HEIGHT,
};
