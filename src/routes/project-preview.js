'use strict';

// A shared project link's preview (services/project-preview.js):
//
//   GET /                             the shell for somebody signed out,
//                                     with the front page's own title, link
//                                     preview and canonical in its head, and
//                                     the page in words for a reader that
//                                     runs no JavaScript.
//   GET /app/:slug                    the shell, as `app.get('*')` serves it,
//                                     with the project's link preview in its
//                                     head and its page in words in its
//                                     body: for a public project only.
//   GET /api/public/apps/:slug/cover.jpg   its 1200 x 630 picture: its
//                                     Discover picture filling the card, with
//                                     its icon and name (cover.png, the
//                                     address older cards name, answers too).
//   GET /app/:slug/dev/changes/:pr    a change's page, by its pull request
//   GET /app/:slug/dev/proposals/:id  number or its own id: the shell with
//                                     the change's link preview in its head
//                                     (services/change-preview.js), for a
//                                     change the public board shows, and for
//                                     one of Homeroom's own that its public
//                                     changelog lists.
//   GET /api/public/apps/:slug/changes/:id/picture.jpg   its 1200 x 630
//                                     picture: its public stills or title,
//                                     and its project (picture.png too).
//   GET /api/public/link-preview.jpg  the front page's 1200 x 630 picture,
//                                     which every page without its own card
//                                     shows (link-preview.png too).
//   GET /embed/:slug                  the project inside a post on X, for a
//                                     public project somebody with no
//                                     account can use (services/
//                                     project-embed.js): the page its link's
//                                     player card names. A public path, as
//                                     everybody there is a guest.
//   GET /robots.txt                   the crawl rules: everything, and the
//                                     sitemap; nothing on a staging copy.
//   GET /sitemap.xml                  the front page, the page about
//                                     private communities, and the page of
//                                     every public project worth finding.
//   GET /communities                  the signed-out page about private
//                                     communities, with its own title,
//                                     description and canonical in its head
//                                     (services/communities-page.js).
//   GET /changelog                    the signed-out public changelog, with
//                                     its own head, and its newest live day
//                                     in the sitemap (services/
//                                     changelog-page.js).
//
// Share copies `/app/<slug>` for a public project (features/dialogs/
// share.tsx), which a member's shell opens as the app and anybody else's as
// the project's page. Mounted BEFORE the catch-all, which would answer the
// page with the front page's card (fallbackShell); anything that is not a
// listed public project falls through to it, so a link to a private one
// discloses nothing.

const fs = require('fs');
const path = require('path');
const { Router } = require('express');
const { getPool } = require('../db/pool');
const log = require('../services/logger');
const { listPublicApps } = require('../services/public-app-directory');
const preview = require('../services/project-preview');
const changePreview = require('../services/change-preview');
const linkPicture = require('../services/link-picture');
const { publicStillsFor, publicChangelogStills } = require('../services/shots-public');
const mediaStore = require('../services/media-store');
const embed = require('../services/project-embed');
const { applyShellDocumentHeaders, shellAssetCacheControl } = require('../services/static-cache');
const { publicProjectReadLimiter } = require('../middleware/rate-limits');
const { requestOrigin } = require('./community-invites');
const communitiesPage = require('../services/communities-page');
const changelogPage = require('../services/changelog-page');
const changelog = require('../services/changelog');
const searchRobots = require('../services/search-robots');
const { platformOrigin } = require('../services/app-identity-env');

const INDEX_PATH = path.join(__dirname, '..', '..', 'public', 'index.html');
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,99}$/;
// A project's card and icon, kept for a minute: a link pasted into a busy
// chat is unfurled by every client at once.
const ENTRY_TTL_MS = 60 * 1000;
const ENTRY_MAX = 500;
// Drawn pictures kept per process, each kind: a card is a JPEG of about
// 100 to 250 KB.
const PICTURE_MAX = 60;
// The sitemap, rebuilt at most this often: crawlers read it rarely, and the
// directory query is the landing's own.
const SITEMAP_TTL_MS = 10 * 60 * 1000;

/** A staging copy (a proposal's preview) is never indexed: only production is. */
function isStagingCopy(env = process.env) {
  return env.USERNODE_ENV === 'staging';
}

/**
 * The origin a page is listed under (its canonical, og:url and record, the
 * sitemap's addresses): the platform's CONFIGURED one on production, as the
 * front page and the page about private communities use, so every listed
 * page names the same site whatever Host a request came with. A staging
 * copy, or a server with no configured address, is not listed anywhere and
 * keeps the request's own.
 */
function listedOrigin(req) {
  return (isStagingCopy() ? null : platformOrigin()) || requestOrigin(req);
}

/** The crawl rules for this origin. */
function robotsTxt(origin, { staging = isStagingCopy() } = {}) {
  if (staging) return 'User-agent: *\nDisallow: /\n';
  return ['User-agent: *', 'Allow: /', origin ? `Sitemap: ${origin}/sitemap.xml` : null]
    .filter(Boolean).join('\n') + '\n';
}

/**
 * Whether a public project's page is worth a search engine's time: it says
 * what it is (its own description), or somebody uses it (people active
 * lately). The rest (a test, a diagnostic, an app made and left) stays out
 * of the sitemap; its page still opens for anybody with the link.
 */
function worthListing(app) {
  return !!(app && ((app.description && String(app.description).trim()) || Number(app.active_users) > 0));
}

/** The public projects a search engine is pointed at: the sitemap's list, and the front page's links. */
function listedProjects(apps) {
  return (apps || []).filter((app) => worthListing(app) && SLUG_RE.test(String(app.slug || '')));
}

function escapeXml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** The day a project last changed: its last voted-in change, else when it was made. */
function lastModified(app) {
  const t = Date.parse(app.last_merged_at || app.created_at || '');
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

/**
 * The sitemap: the front page, the page about private communities, the
 * changelog, then each listed project's clean address. The front page lists
 * those projects, so its date is the newest of theirs. `pageDay` is the day
 * the shell document was built (communities-page.js documentDay), the last
 * day the page about private communities changed; `changelogDay` is the
 * newest day anything went live on Homeroom (services/changelog.js
 * newestDay). Without either that entry has no date. Neither is ever "now":
 * a date that moves on every read tells a search engine nothing.
 */
function sitemapXml(origin, apps, { pageDay = null, changelogDay = null } = {}) {
  const projects = [];
  let newest = null;
  for (const app of listedProjects(apps)) {
    const lastmod = lastModified(app);
    if (lastmod && (!newest || lastmod > newest)) newest = lastmod;
    projects.push(`  <url><loc>${escapeXml(preview.pageUrl(origin, app.slug))}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`);
  }
  const dated = (loc, day) => `  <url><loc>${escapeXml(loc)}</loc>${day ? `<lastmod>${day}</lastmod>` : ''}</url>`;
  const urls = [
    dated(`${origin}/`, newest),
    dated(`${origin}${communitiesPage.COMMUNITIES_PATH}`, /^\d{4}-\d{2}-\d{2}$/.test(String(pageDay || '')) ? pageDay : null),
    dated(`${origin}${changelogPage.CHANGELOG_PATH}`, /^\d{4}-\d{2}-\d{2}$/.test(String(changelogDay || '')) ? changelogDay : null),
    ...projects,
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

function projectPreviewRoutes(config) {
  const router = Router();
  const pool = getPool(config);
  const entries = new Map();
  const covers = new Map();
  const changes = new Map();
  const pictures = new Map();
  let sitemap = null;
  let landingLinks = null;

  // The projects the front page links to for a reader with no JavaScript:
  // the sitemap's own list, name and slug only, read at most as often as the
  // sitemap is. A read that fails leaves the page without its list, never
  // without the page.
  async function landingProjects() {
    if (landingLinks && landingLinks.expiresAt > Date.now()) return landingLinks.apps;
    try {
      const apps = listedProjects(await listPublicApps(pool, { includeWallets: false }))
        .slice(0, preview.LANDING_LINKS_MAX)
        .map((app) => ({ slug: app.slug, name: app.name }));
      landingLinks = { apps, expiresAt: Date.now() + SITEMAP_TTL_MS };
      return apps;
    } catch (err) {
      log.error('project-preview', 'Listing the front page\'s projects failed', { err: err.message });
      return landingLinks ? landingLinks.apps : [];
    }
  }

  // The public project and its icon's bytes; null for anything the public
  // directory does not list.
  async function entryFor(slug) {
    const hit = entries.get(slug);
    if (hit && hit.expiresAt > Date.now()) return hit.entry;
    // A cheap look first, so a made-up address costs one indexed read.
    const { rows: known } = await pool.query(
      `SELECT 1 FROM apps WHERE slug = $1 AND view_visibility = 'public' AND NOT self_hosted`, [slug]);
    const [app] = known.length ? await listPublicApps(pool, { includeWallets: false, slug }) : [];
    let entry = null;
    if (app) {
      const iconId = app.icon_url ? app.icon_url.split('/').pop() : null;
      const icon = iconId
        ? (await pool.query('SELECT content_type, data FROM app_icons WHERE id = $1', [iconId])).rows[0] || null
        : null;
      entry = { app, icon: icon ? { contentType: icon.content_type, data: icon.data } : null };
    }
    if (entries.size >= ENTRY_MAX) entries.clear();
    entries.set(slug, { entry, expiresAt: Date.now() + ENTRY_TTL_MS });
    return entry;
  }

  // Homeroom's own project, as a change's link names it: for the changes
  // its public changelog lists (services/changelog.js), and nothing else.
  // Null for any other address.
  let platform = null;
  async function platformEntryFor(slug) {
    if (!platform || platform.expiresAt <= Date.now()) {
      const app = await changelog.platformApp(pool);
      platform = {
        entry: app ? { app: { id: app.id, slug: app.slug, name: 'Homeroom' }, icon: null, platform: true } : null,
        expiresAt: Date.now() + SITEMAP_TTL_MS,
      };
    }
    return platform.entry && platform.entry.app.slug === slug ? platform.entry : null;
  }

  async function changeEntryFor(slug) {
    return (await entryFor(slug)) || platformEntryFor(slug);
  }

  // The address a picture names: the platform's configured one on
  // production, else the request's own.
  function pictureAddress(req) {
    return linkPicture.addressOf(listedOrigin(req));
  }

  // The front page, signed out: the shell with what Homeroom is in its head
  // (request 7166: a pasted link to it showed the bare word "Homeroom" and no
  // picture). A signed-in load, and anything that fails here, goes on to the
  // static shell as before. The page's address is the platform's configured
  // one, on production only, exactly as the Link header's is
  // (search-robots.js shellCanonicalLink): never the Host a request came with.
  // The header is set here too, because the middleware that sets it for the
  // static shell comes after this router.
  router.get('/', (req, res, next) => (req.user ? next('route') : next()), async (req, res, next) => {
    if (!req.accepts('html')) return next();
    try {
      const html = await fs.promises.readFile(INDEX_PATH, 'utf8');
      const configured = platformOrigin();
      const link = searchRobots.shellCanonicalLink({
        method: req.method, path: '/', origin: configured, staging: isStagingCopy(),
      });
      const tags = preview.landingTags({ origin: requestOrigin(req), canonical: link ? configured : null });
      if (link) res.setHeader('Link', link);
      res.setHeader('Cache-Control', shellAssetCacheControl('index.html'));
      applyShellDocumentHeaders(res, INDEX_PATH);
      const content = preview.landingContent(await landingProjects());
      return res.type('html').send(preview.withBody(preview.withHead(html, tags, preview.LANDING_TITLE), content));
    } catch (err) {
      log.error('project-preview', 'Serving the front page failed', { err: err.message });
      return next();
    }
  });

  // A signed-in person's own load of the address goes straight to the
  // catch-all: the preview is for whoever unfurls a link, and they carry no
  // session.
  router.get('/app/:slug', (req, res, next) => (req.user ? next('route') : next()), publicProjectReadLimiter, async (req, res, next) => {
    if (!req.accepts('html')) return next();
    const slug = String(req.params.slug || '');
    if (!SLUG_RE.test(slug)) return next();
    try {
      const entry = await entryFor(slug);
      if (!entry) return next();
      const html = await fs.promises.readFile(INDEX_PATH, 'utf8');
      const tags = preview.previewTags(entry.app, requestOrigin(req) || '', {
        player: !!embed.embedFor(entry.app, { sign: false }),
        canonical: listedOrigin(req),
      });
      res.setHeader('Cache-Control', shellAssetCacheControl('index.html'));
      applyShellDocumentHeaders(res, INDEX_PATH);
      const page = preview.withPreview(html, tags, entry.app.name || slug);
      return res.type('html').send(preview.withBody(page, preview.projectContent(entry.app)));
    } catch (err) {
      log.error('project-preview', 'Serving a project page failed', { slug, err: err.message });
      return next();
    }
  });

  // The project's picture (project-preview.js coverJpeg), drawn from its
  // icon and the picture its group chose for its card (the public
  // directory's `illustration_url`, which anybody may already fetch).
  // `cover.png` is the address cards pasted before this one name.
  router.get(['/api/public/apps/:slug/cover.jpg', '/api/public/apps/:slug/cover.png'], publicProjectReadLimiter, async (req, res) => {
    const slug = String(req.params.slug || '');
    if (!SLUG_RE.test(slug)) return res.status(404).end();
    try {
      const entry = await entryFor(slug);
      if (!entry) return res.status(404).end();
      const address = pictureAddress(req);
      const key = [slug, preview.coverVersion(entry.app), address].join('|');
      let jpeg = covers.get(key);
      if (!jpeg) {
        const pictureId = entry.app.illustration_url ? entry.app.illustration_url.split('/').pop() : null;
        // A picture that cannot be read leaves the icon on the project's colour.
        const stored = pictureId
          ? (await pool.query('SELECT content_type, data FROM app_illustrations WHERE id = $1', [pictureId])
            .catch(() => ({ rows: [] }))).rows[0] || null
          : null;
        const picture = stored ? { contentType: stored.content_type, data: stored.data } : null;
        jpeg = await preview.coverJpeg(entry.app, { icon: entry.icon, picture, address });
        if (covers.size >= PICTURE_MAX) covers.clear();
        covers.set(key, jpeg);
      }
      res.set('Content-Type', 'image/jpeg');
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Cache-Control', 'public, max-age=3600');
      return res.send(jpeg);
    } catch (err) {
      log.error('project-preview', 'Drawing a cover failed', { slug, err: err.message });
      return res.status(500).end();
    }
  });

  // The project inside a post on X. Anything it may not show gets a page
  // saying so, framed like the real one, so the post shows a line and a way
  // to Homeroom rather than the browser's own error.
  router.get('/embed/:slug', publicProjectReadLimiter, async (req, res) => {
    const origin = requestOrigin(req) || '';
    const refuse = () => {
      res.set(embed.embedHeaders(null));
      return res.status(404).type('html').send(embed.refusedPage(origin));
    };
    const slug = String(req.params.slug || '');
    if (!SLUG_RE.test(slug)) return refuse();
    try {
      const entry = await entryFor(slug);
      const frame = entry ? embed.embedFor(entry.app) : null;
      if (!frame) return refuse();
      res.set(embed.embedHeaders(entry.app.url));
      return res.type('html').send(embed.embedPage(entry.app, origin, frame.token));
    } catch (err) {
      log.error('project-preview', 'Serving a project embed failed', { slug, err: err.message });
      return refuse();
    }
  });
  // `/embed/` is a public path (middleware/auth.js), so nothing else under it
  // reaches the shell's catch-all.
  router.get(/^\/embed(?:\/.*)?$/, (req, res) => {
    res.set(embed.embedHeaders(null));
    return res.status(404).type('html').send(embed.refusedPage(requestOrigin(req) || ''));
  });

  // ── For search engines (Evan, 21 Oct 2026: search traffic is wanted) ──
  // Both are public paths (middleware/auth.js), and both name only what the
  // public directory already shows anybody.
  // A private path is marked noindex (server.js's catch-all), never
  // disallowed here: a blocked address is never read, so a search engine
  // would never see that it should drop it.
  router.get('/robots.txt', (req, res) => {
    res.set('Cache-Control', 'public, max-age=3600');
    return res.type('text/plain').send(robotsTxt(listedOrigin(req)));
  });

  router.get('/sitemap.xml', publicProjectReadLimiter, async (req, res) => {
    const origin = listedOrigin(req);
    if (!origin || isStagingCopy()) return res.status(404).end();
    try {
      if (!sitemap || sitemap.origin !== origin || sitemap.expiresAt <= Date.now()) {
        const apps = await listPublicApps(pool, { includeWallets: false });
        // The day this build's document was made; no date when it is not built.
        const built = await fs.promises.stat(INDEX_PATH).catch(() => null);
        const pageDay = built ? communitiesPage.documentDay(built.mtimeMs) : null;
        // The newest day anything went live; a read that fails leaves the
        // entry without a date, never without the sitemap.
        const changelogDay = await changelog.newestDay(pool).catch((err) => {
          log.error('project-preview', 'Reading the changelog\'s newest day failed', { err: err.message });
          return null;
        });
        sitemap = { origin, xml: sitemapXml(origin, apps, { pageDay, changelogDay }), expiresAt: Date.now() + SITEMAP_TTL_MS };
      }
      res.set('Cache-Control', 'public, max-age=600');
      return res.type('application/xml').send(sitemap.xml);
    } catch (err) {
      log.error('project-preview', 'Building the sitemap failed', { err: err.message });
      return res.status(500).end();
    }
  });

  // The page about private communities, for a visitor with no session (a
  // crawler, a link preview): the shell with the page's own title and
  // description in its head, and no `X-Robots-Tag`, so it can be listed.
  // A signed-in load goes to the catch-all, as a project page's does. Its
  // canonical names the platform's CONFIGURED address and only on
  // production; nothing here reads the request's Host.
  router.get(communitiesPage.COMMUNITIES_PATH, (req, res, next) => (req.user ? next('route') : next()), publicProjectReadLimiter, async (req, res, next) => {
    if (!req.accepts('html')) return next();
    try {
      const html = await fs.promises.readFile(INDEX_PATH, 'utf8');
      const origin = isStagingCopy() ? null : platformOrigin();
      res.setHeader('Cache-Control', shellAssetCacheControl('index.html'));
      applyShellDocumentHeaders(res, INDEX_PATH);
      return res.type('html').send(communitiesPage.withCommunitiesHead(html, origin));
    } catch (err) {
      log.error('project-preview', 'Serving the page about private communities failed', { err: err.message });
      return next();
    }
  });

  // The public changelog, for a visitor with no session (a crawler, a link
  // preview): the shell with the page's own title and description in its
  // head, and no `X-Robots-Tag`, so it can be listed. A signed-in load goes
  // to the catch-all and Home opens, as `/communities` does. Its canonical
  // names the platform's CONFIGURED address and only on production.
  router.get(changelogPage.CHANGELOG_PATH, (req, res, next) => (req.user ? next('route') : next()), publicProjectReadLimiter, async (req, res, next) => {
    if (!req.accepts('html')) return next();
    try {
      const html = await fs.promises.readFile(INDEX_PATH, 'utf8');
      const origin = isStagingCopy() ? null : platformOrigin();
      res.setHeader('Cache-Control', shellAssetCacheControl('index.html'));
      applyShellDocumentHeaders(res, INDEX_PATH);
      return res.type('html').send(changelogPage.withChangelogHead(html, origin));
    } catch (err) {
      log.error('project-preview', 'Serving the public changelog failed', { err: err.message });
      return next();
    }
  });

  // ── A change's link preview (request 7407, services/change-preview.js) ──
  // A change is previewed only on a project the public directory lists
  // (entryFor), and only when the project's board already shows it to
  // anybody: up for a vote, going live, live, closed after it got a pull
  // request, or shared to the board. On Homeroom's own project
  // (platformEntryFor) only a change the public changelog lists is: merged,
  // live and numbered. A private thread's draft, a session nobody shared and
  // anything on a private project fall through to the shell with the front
  // page's card, so a pasted link discloses nothing.
  // Static text, each whole, so the SQL checker reads them (sql-validation).
  // Several sessions can share a pull request number; the newest one that is
  // listed is the change its page shows.
  const CHANGE_BY_ID_SQL = `SELECT cs.id, cs.pr_number, cs.pr_title, cs.proposed_pr_title, cs.session_title,
         cs.status, cs.pr_summary_md, COALESCE(cs.merged_at, cs.archived_at, cs.promoted_at) AS moved_at
    FROM chat_sessions cs
   WHERE cs.app_id = $1 AND cs.id = $2
     AND (cs.status IN ('promoted', 'merging', 'merged')
          OR (cs.status IN ('archived', 'closed') AND cs.pr_number IS NOT NULL)
          OR cs.shared_at IS NOT NULL)`;
  const CHANGE_BY_PR_SQL = `SELECT cs.id, cs.pr_number, cs.pr_title, cs.proposed_pr_title, cs.session_title,
         cs.status, cs.pr_summary_md, COALESCE(cs.merged_at, cs.archived_at, cs.promoted_at) AS moved_at
    FROM chat_sessions cs
   WHERE cs.app_id = $1 AND cs.pr_number = $2
     AND (cs.status IN ('promoted', 'merging', 'merged')
          OR (cs.status IN ('archived', 'closed') AND cs.pr_number IS NOT NULL)
          OR cs.shared_at IS NOT NULL)
   ORDER BY cs.id DESC LIMIT 1`;
  // Homeroom's own: the public changelog's rule (services/changelog.js).
  const LIVE_CHANGE_BY_ID_SQL = `SELECT cs.id, cs.pr_number, cs.pr_title, cs.proposed_pr_title, cs.session_title,
         cs.status, cs.pr_summary_md, cs.merged_at AS moved_at
    FROM chat_sessions cs
   WHERE cs.app_id = $1 AND cs.id = $2
     AND cs.status = 'merged' AND cs.live_at IS NOT NULL AND cs.pr_number IS NOT NULL`;
  const LIVE_CHANGE_BY_PR_SQL = `SELECT cs.id, cs.pr_number, cs.pr_title, cs.proposed_pr_title, cs.session_title,
         cs.status, cs.pr_summary_md, cs.merged_at AS moved_at
    FROM chat_sessions cs
   WHERE cs.app_id = $1 AND cs.pr_number = $2
     AND cs.status = 'merged' AND cs.live_at IS NOT NULL AND cs.pr_number IS NOT NULL
   ORDER BY cs.id DESC LIMIT 1`;

  async function changeFor(entry, { id = null, pr = null }) {
    const key = `${entry.app.slug}|${id || ''}|${pr || ''}`;
    const hit = changes.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit.row;
    let rows;
    if (entry.platform) {
      ({ rows } = id
        ? await pool.query(LIVE_CHANGE_BY_ID_SQL, [entry.app.id, id])
        : await pool.query(LIVE_CHANGE_BY_PR_SQL, [entry.app.id, pr]));
    } else {
      ({ rows } = id
        ? await pool.query(CHANGE_BY_ID_SQL, [entry.app.id, id])
        : await pool.query(CHANGE_BY_PR_SQL, [entry.app.id, pr]));
    }
    const row = rows[0] || null;
    if (changes.size >= ENTRY_MAX) changes.clear();
    changes.set(key, { row, expiresAt: Date.now() + ENTRY_TTL_MS });
    return row;
  }

  // The change's public stills (services/shots-public.js), as artifact ids:
  // its before and after pair while it is up for a vote, its after still
  // once it is live (on Homeroom's own project, the one the changelog
  // shows), else null. A read that fails leaves the card its title.
  const stillsSeen = new Map();
  async function stillsFor(entry, row) {
    const key = `${entry.app.slug}|${row.id}|${row.status}`;
    const hit = stillsSeen.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit.stills;
    const id = Number(row.id);
    let stills = null;
    try {
      if (entry.platform) {
        const pick = (await publicChangelogStills(pool, [id])).get(id);
        if (pick && pick.slug === entry.app.slug && pick.after) stills = { before: null, after: pick.after };
      } else if (row.status === 'promoted' || row.status === 'merging') {
        const pick = (await publicStillsFor(pool, [id])).get(id);
        if (pick && pick.slug === entry.app.slug && pick.after) stills = { before: pick.before || null, after: pick.after };
      } else if (row.status === 'merged') {
        const pick = (await publicStillsFor(pool, [id], { live: true })).get(id);
        if (pick && pick.slug === entry.app.slug && pick.after) stills = { before: null, after: pick.after };
      }
    } catch (err) {
      log.error('project-preview', 'Reading a change\'s public stills failed', { id, err: err.message });
    }
    if (stillsSeen.size >= ENTRY_MAX) stillsSeen.clear();
    stillsSeen.set(key, { stills, expiresAt: Date.now() + ENTRY_TTL_MS });
    return stills;
  }

  // One still's bytes, or null when it cannot be read.
  async function stillBytes(artifactId) {
    if (!artifactId) return null;
    try {
      const { rows } = await pool.query('SELECT object_key FROM shot_artifacts WHERE id = $1', [artifactId]);
      if (!rows[0] || !rows[0].object_key) return null;
      return await mediaStore.bytes(mediaStore.getStore(), { object_key: rows[0].object_key });
    } catch (err) {
      log.error('project-preview', 'Reading a still for a change picture failed', { artifactId, err: err.message });
      return null;
    }
  }

  const NUMBER_RE = /^[1-9][0-9]{0,9}$/;

  async function serveChange(req, res, next, lookup) {
    if (!req.accepts('html')) return next();
    const slug = String(req.params.slug || '');
    if (!SLUG_RE.test(slug)) return next();
    try {
      const entry = await changeEntryFor(slug);
      if (!entry) return next();
      const row = await changeFor(entry, lookup);
      if (!row) return next();
      const html = await fs.promises.readFile(INDEX_PATH, 'utf8');
      const tags = changePreview.changeTags(row, entry.app, {
        origin: requestOrigin(req) || '',
        canonical: listedOrigin(req),
        stills: await stillsFor(entry, row),
      });
      res.setHeader('Cache-Control', shellAssetCacheControl('index.html'));
      applyShellDocumentHeaders(res, INDEX_PATH);
      return res.type('html').send(preview.withHead(html, tags, changePreview.changeDocumentTitle(row, entry.app)));
    } catch (err) {
      log.error('project-preview', 'Serving a change page failed', { slug, err: err.message });
      return next();
    }
  }

  const signedOut = (req, res, next) => (req.user ? next('route') : next());
  // `/dev/changes/<N>/<sessionId>` names one of several changes sharing a number.
  router.get(['/app/:slug/dev/changes/:pr', '/app/:slug/dev/changes/:pr/:id'], signedOut, publicProjectReadLimiter, (req, res, next) => {
    const pr = String(req.params.pr || '');
    const id = req.params.id === undefined ? null : String(req.params.id);
    if (!NUMBER_RE.test(pr) || (id !== null && !NUMBER_RE.test(id))) return next();
    return serveChange(req, res, next, id ? { id: Number(id) } : { pr: Number(pr) });
  });
  router.get('/app/:slug/dev/proposals/:id', signedOut, publicProjectReadLimiter, (req, res, next) => {
    const id = String(req.params.id || '');
    if (!NUMBER_RE.test(id)) return next();
    return serveChange(req, res, next, { id: Number(id) });
  });

  // The front page's picture (project-preview.js LANDING_PICTURE), which
  // every page without its own card shows too: drawn once per address, the
  // same bytes for everybody. LEGACY_LANDING_PATH is the address cards
  // pasted before it name.
  const general = new Map();
  router.get([preview.LANDING_PICTURE.path, preview.LEGACY_LANDING_PATH], publicProjectReadLimiter, async (req, res) => {
    try {
      const address = pictureAddress(req);
      let jpeg = general.get(address);
      if (!jpeg) {
        jpeg = await linkPicture.generalJpeg({ address });
        if (general.size >= 4) general.clear();
        general.set(address, jpeg);
      }
      res.set('Content-Type', 'image/jpeg');
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Cache-Control', 'public, max-age=86400');
      return res.send(jpeg);
    } catch (err) {
      log.error('project-preview', 'Drawing the front page\'s picture failed', { err: err.message });
      return res.status(500).end();
    }
  });

  router.get(['/api/public/apps/:slug/changes/:id/picture.jpg', '/api/public/apps/:slug/changes/:id/picture.png'], publicProjectReadLimiter, async (req, res) => {
    const slug = String(req.params.slug || '');
    const id = String(req.params.id || '');
    if (!SLUG_RE.test(slug) || !NUMBER_RE.test(id)) return res.status(404).end();
    try {
      const entry = await changeEntryFor(slug);
      const row = entry ? await changeFor(entry, { id: Number(id) }) : null;
      if (!row) return res.status(404).end();
      const stills = await stillsFor(entry, row);
      const address = pictureAddress(req);
      const app = entry.app;
      const key = [slug, changePreview.changePicturePath(slug, row, stills), changePreview.changeTitle(row),
        app.name || '', app.icon_url || '', app.icon_emoji || '', address].join('|');
      let jpeg = pictures.get(key);
      if (!jpeg) {
        const icon = entry.platform ? await linkPicture.homeroomMark() : await preview.iconPng(app, entry.icon);
        const [before, after] = stills
          ? await Promise.all([stillBytes(stills.before), stillBytes(stills.after)])
          : [null, null];
        jpeg = await changePreview.changeJpeg(row, app, { icon, before, after, address });
        if (pictures.size >= PICTURE_MAX) pictures.clear();
        pictures.set(key, jpeg);
      }
      res.set('Content-Type', 'image/jpeg');
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Cache-Control', 'public, max-age=3600');
      return res.send(jpeg);
    } catch (err) {
      log.error('project-preview', 'Drawing a change picture failed', { slug, id, err: err.message });
      return res.status(500).end();
    }
  });

  return router;
}

/**
 * The shell document for somebody with no session at an address no route
 * answered with a card of its own (server.js's catch-all: a private or
 * unknown project, a signed-in screen, a change nobody may see): the front
 * page's card in its head (project-preview.js fallbackTags), so a pasted
 * link shows what Homeroom is. No address is named, the page keeps its
 * noindex header, and its <title> stays the shell's.
 */
async function fallbackShell(req) {
  const html = await fs.promises.readFile(INDEX_PATH, 'utf8');
  return preview.withHead(html, preview.fallbackTags({ origin: requestOrigin(req) }), 'Homeroom');
}

module.exports = projectPreviewRoutes;
module.exports.fallbackShell = fallbackShell;
module.exports.robotsTxt = robotsTxt;
module.exports.sitemapXml = sitemapXml;
module.exports.worthListing = worthListing;
module.exports.listedProjects = listedProjects;
