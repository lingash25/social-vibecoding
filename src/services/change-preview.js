'use strict';

// A shared change's link preview (request 7407): what a chat app (Slack,
// iMessage, WhatsApp, X) draws when somebody pastes a change's address,
// `/app/<slug>/dev/changes/<N>` or `/app/<slug>/dev/proposals/<id>`. Every
// such link used to preview as the front page's card, so "please vote on
// this" and "this shipped" looked the same and said nothing about which
// change it was.
//
//   changeStatus(row)          where a change stands (up for a vote, going
//                              live, live, closed or in progress): the key
//                              its picture's address carries, so a card made
//                              while it was up for a vote is fetched again
//                              once it is live. Never drawn or said: a pasted
//                              card is kept, and a status in it goes stale.
//   changeSummary(text)        the change's user-facing summary as one
//                              description line: its first sentences, cut at
//                              a sentence end (or a word, never mid-word)
//                              within DESCRIPTION_MAX characters.
//   changeTags(change, app, { origin, canonical, stills })
//                              the head tags for a change's page: its title,
//                              summary, one address (by pull request number
//                              when it has one) and its picture.
//   changePicturePath(slug, change, stills)
//                              where its picture is served.
//   changeJpeg(change, app, { icon, before, after, address })
//                              the picture, 1200 x 630 JPEG (link-picture.js
//                              changeJpeg): the sky, the wordmark and
//                              address along the top, its public before and
//                              after stills while it is up for a vote, its
//                              after still beside its title once it is live,
//                              else its title, and the project's icon and
//                              name at the foot.
//
// Only a change on a project the public directory lists, and only one the
// project's board already shows anybody (up for a vote, going live, live,
// closed after it was proposed, or shared to the board), gets any of this,
// and on Homeroom's own project only a change its public changelog lists;
// routes/project-preview.js decides that, and every other address is the
// shell as `app.get('*')` serves it, so a link to anything private
// discloses nothing. The stills are only those services/shots-public.js
// lets anybody see.

const crypto = require('crypto');
const linkPicture = require('./link-picture');

const WIDTH = linkPicture.WIDTH;
const HEIGHT = linkPicture.HEIGHT;
const DESCRIPTION_MAX = 155;
const TITLE_MAX = 200;

// Where a change stands. `promoted` is up for a vote; a change closed
// without a vote is closed too.
const STATUS = Object.freeze({
  promoted: { key: 'vote' },
  merging: { key: 'merging' },
  merged: { key: 'live' },
  archived: { key: 'closed' },
  closed: { key: 'closed' },
  active: { key: 'progress' },
  paused: { key: 'progress' },
});

function changeStatus(row) {
  const status = row && typeof row.status === 'string' ? row.status : '';
  return Object.prototype.hasOwnProperty.call(STATUS, status) ? STATUS[status] : STATUS.active;
}

function oneLine(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

/** The change's title, as every other screen names it. */
function changeTitle(row) {
  const own = oneLine(row && (row.pr_title || row.proposed_pr_title || row.session_title));
  const title = own || (row && row.pr_number ? `Change #${row.pr_number}` : 'A change');
  return title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1).trimEnd()}…` : title;
}

// Markdown down to the words a reader sees: no links' addresses, no
// emphasis marks, no headings' hashes, no code fences.
function plainText(markdown) {
  return oneLine(String(markdown || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/[*_`~]/g, ''));
}

/**
 * The summary as one description line: whole sentences while they fit in
 * DESCRIPTION_MAX characters; when even the first does not, cut at the last
 * whole word before the limit, with an ellipsis (#6115: a preview cut a
 * summary mid-sentence, and mid-word reads worse).
 */
function changeSummary(markdown, max = DESCRIPTION_MAX) {
  const text = plainText(markdown);
  if (!text) return '';
  if (text.length <= max) return text;
  const sentences = text.match(/[^.!?…]+[.!?…]+(?=\s|$)/g) || [];
  let out = '';
  for (const s of sentences) {
    const next = `${out}${out ? ' ' : ''}${s.trim()}`;
    if (next.length > max) break;
    out = next;
  }
  if (out) return out;
  const cut = text.slice(0, max - 1);
  const at = cut.lastIndexOf(' ');
  return `${(at > max / 2 ? cut.slice(0, at) : cut).replace(/[\s,;:–—-]+$/, '')}…`;
}

function escapeAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const ORIGIN_RE = /^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?$/;

/** A change's page by the address it is listed under: its pull request number when it has one. */
function changePagePath(slug, row) {
  const base = `/app/${encodeURIComponent(slug)}/dev`;
  return row.pr_number ? `${base}/changes/${row.pr_number}` : `${base}/proposals/${row.id}`;
}

/**
 * Where the picture is served. `v` is the status, the moment the change last
 * moved on (`moved_at`: merged, closed or put up for a vote) and, when it
 * has public stills, which ones, so a chat app that cached the card while it
 * was up for a vote, or before its shots were taken, fetches a new one.
 */
function changePicturePath(slug, row, stills = null) {
  const moved = row.moved_at instanceof Date ? row.moved_at.getTime() : Date.parse(row.moved_at || '');
  const stamp = Number.isFinite(moved) ? Math.floor(moved / 1000).toString(36) : '0';
  const shot = stills && stills.after
    ? `-${crypto.createHash('sha256').update(`${stills.before || ''}|${stills.after}`).digest('hex').slice(0, 8)}`
    : '';
  return `/api/public/apps/${encodeURIComponent(slug)}/changes/${row.id}/picture.jpg?v=${changeStatus(row).key}-${stamp}${shot}`;
}

/** The project's name, as its card says it. */
function projectName(app) {
  return oneLine(app && (app.name || app.slug)) || 'a project';
}

/**
 * The head tags for a change's page. `canonical` is the origin the page is
 * listed under (routes/project-preview.js listedOrigin); `origin` is where the
 * picture is fetched from; `stills` the change's public stills (artifact
 * ids), which its picture shows.
 */
function changeTags(row, app, { origin, canonical = null, stills = null } = {}) {
  const home = ORIGIN_RE.test(String(canonical || '')) ? canonical : origin;
  const title = changeTitle(row);
  const project = projectName(app);
  const summary = changeSummary(row.pr_summary_md);
  const description = summary || `A change to ${project}, made together on Homeroom.`;
  const address = `${home}${changePagePath(app.slug, row)}`;
  const image = `${origin}${changePicturePath(app.slug, row, stills)}`;
  const shown = stills && stills.before && stills.after ? 'Before and after: ' : '';
  const alt = `${shown}${title}, a change to ${project} on Homeroom.`;
  return [
    '<meta property="og:type" content="article">',
    '<meta property="og:site_name" content="Homeroom">',
    `<meta property="og:title" content="${escapeAttr(title)}">`,
    `<meta property="og:description" content="${escapeAttr(description)}">`,
    `<meta property="og:url" content="${escapeAttr(address)}">`,
    `<link rel="canonical" href="${escapeAttr(address)}">`,
    `<meta name="description" content="${escapeAttr(description)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${escapeAttr(title)}">`,
    `<meta name="twitter:description" content="${escapeAttr(description)}">`,
    `<meta name="twitter:image" content="${escapeAttr(image)}">`,
    `<meta name="twitter:image:alt" content="${escapeAttr(alt)}">`,
    `<meta property="og:image" content="${escapeAttr(image)}">`,
    '<meta property="og:image:type" content="image/jpeg">',
    `<meta property="og:image:width" content="${WIDTH}">`,
    `<meta property="og:image:height" content="${HEIGHT}">`,
    `<meta property="og:image:alt" content="${escapeAttr(alt)}">`,
  ].join('\n');
}

/** The page's <title>: the change, then its project (once, for Homeroom's own). */
function changeDocumentTitle(row, app) {
  const project = projectName(app);
  return project === 'Homeroom' ? `${changeTitle(row)} · Homeroom` : `${changeTitle(row)} · ${project} · Homeroom`;
}

/**
 * The change's picture, 1200 x 630 JPEG bytes. `icon` is the project's icon
 * as image bytes, or null; `before` and `after` its public stills as image
 * bytes, or null; `address` the host the card names.
 */
function changeJpeg(row, app, { icon = null, before = null, after = null, address = '' } = {}) {
  return linkPicture.changeJpeg({
    title: changeTitle(row),
    // A title wholly in a script the fonts leave out still names the change.
    fallback: row.pr_number ? `Change #${row.pr_number}` : 'A change',
    project: projectName(app),
    icon,
    before,
    after,
    address,
  });
}

module.exports = {
  changeStatus,
  changeTitle,
  changeSummary,
  changeTags,
  changeDocumentTitle,
  changePagePath,
  changePicturePath,
  changeJpeg,
  DESCRIPTION_MAX,
  WIDTH,
  HEIGHT,
};
