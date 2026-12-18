'use strict';

// The public changelog (request #7268, the page at /changelog drawn by
// frontend/src/features/guest/changelog.tsx): what went live on Homeroom,
// one day at a time, newest first.
//
// It reads only the platform's OWN project's changes (apps.self_hosted, the
// lowest id), every one merged and live, grouped by the UTC day it went
// live. Each day leads with one change (its picture, title and summary)
// and folds the rest into Fixes, Improvements, API and MCP server
// (services/changelog-categories.js). No author, voter or requester is
// returned: titles, summaries, numbers and dates only.
//
// No database change. Pictures are the platform's own stills, which
// services/shots-public.js lets show here under the same rules a public
// project's do (member account, phone, light, cleared by the shots agent).

const { publicChangeTitle } = require('./public-app-directory');
const { plainSummary } = require('./public-project');
const { publicChangelogStills } = require('./shots-public');
const { sortChange } = require('./changelog-categories');
const { fetchBuckets, pickTop } = require('./topic-attributes');

// Days a page of the changelog holds, and how far back the right-hand list
// of dates reaches.
const DAYS_PER_PAGE = 14;
const DATES_DAYS = 365;

const PLATFORM_APP_SQL = 'SELECT id, slug FROM apps WHERE self_hosted = TRUE ORDER BY id LIMIT 1';

// The newest days first, one more than a page holds so `next` is known.
const DAYS_SQL = `SELECT DISTINCT to_char((cs.live_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day
   FROM chat_sessions cs
  WHERE cs.app_id = $1 AND cs.status = 'merged' AND cs.live_at IS NOT NULL AND cs.pr_number IS NOT NULL
    AND ($2::date IS NULL OR (cs.live_at AT TIME ZONE 'UTC')::date < $2::date)
  ORDER BY day DESC
  LIMIT $3`;

// Every change on those days, in merged order within the day.
const CHANGES_SQL = `SELECT cs.id, cs.pr_number,
       COALESCE(cs.pr_title, cs.proposed_pr_title, cs.session_title) AS title,
       cs.pr_summary_md, cs.merged_at, cs.linked_issues,
       to_char((cs.live_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day
  FROM chat_sessions cs
 WHERE cs.app_id = $1 AND cs.status = 'merged' AND cs.live_at IS NOT NULL AND cs.pr_number IS NOT NULL
   AND to_char((cs.live_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') = ANY($2::text[])
 ORDER BY day DESC, cs.merged_at ASC NULLS LAST, cs.id ASC`;

// Every day in the last year, for the right-hand list.
const DATES_SQL = `SELECT DISTINCT to_char((cs.live_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day
   FROM chat_sessions cs
  WHERE cs.app_id = $1 AND cs.status = 'merged' AND cs.live_at IS NOT NULL AND cs.pr_number IS NOT NULL
    AND cs.live_at >= NOW() - make_interval(days => $2::int)
  ORDER BY day DESC`;

const NEWEST_DAY_SQL = `SELECT to_char(MAX((cs.live_at AT TIME ZONE 'UTC')::date), 'YYYY-MM-DD') AS day
   FROM chat_sessions cs
  WHERE cs.app_id = $1 AND cs.status = 'merged' AND cs.live_at IS NOT NULL AND cs.pr_number IS NOT NULL`;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A `before` the changelog accepts (YYYY-MM-DD), else null. */
function cleanBefore(raw) {
  const text = String(raw || '');
  if (!DAY_RE.test(text)) return null;
  const t = Date.parse(`${text}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === text ? text : null;
}

function changeHref(slug, prNumber) {
  return `/app/${encodeURIComponent(slug)}/dev/changes/${Number(prNumber)}`;
}

function pictureUrl(changeId, artifactId) {
  return `/api/public/changelog/stills/${Number(changeId)}/${encodeURIComponent(artifactId)}`;
}

async function platformApp(db) {
  const { rows } = await db.query(PLATFORM_APP_SQL);
  return rows[0] || null;
}

/** The top-voted category of a change (its proposal, else its first request). */
function categoryReader(proposalBuckets, issueBuckets, issueRefs) {
  return (id) => {
    const own = pickTop(proposalBuckets.get(`${id}|category`) || []);
    if (own) return own.value;
    const issue = issueRefs.get(Number(id));
    if (!issue) return null;
    const fromIssue = pickTop(issueBuckets.get(`${issue}|category`) || []);
    return fromIssue ? fromIssue.value : null;
  };
}

/**
 * One page of the changelog: `days` (up to 14, newest first, each with its
 * lead change and its four lists), every live day in the last year as
 * `dates`, and `next` — the `before` for the page after this one, or null.
 * `before` an unlucky value is ignored and the newest page is read.
 */
async function loadChangelog(db, { before } = {}) {
  const app = await platformApp(db);
  if (!app) return { days: [], dates: [], next: null };
  const pageBefore = cleanBefore(before);

  const [{ rows: dayRows }, { rows: dateRows }] = await Promise.all([
    db.query(DAYS_SQL, [app.id, pageBefore, DAYS_PER_PAGE + 1]),
    db.query(DATES_SQL, [app.id, DATES_DAYS]),
  ]);
  const dated = dayRows.map((r) => r.day);
  const kept = dated.slice(0, DAYS_PER_PAGE);
  const next = dated.length > DAYS_PER_PAGE ? kept[kept.length - 1] : null;
  if (!kept.length) return { days: [], dates: dateRows.map((r) => r.day), next: null };

  const { rows } = await db.query(CHANGES_SQL, [app.id, kept]);
  const ids = rows.map((r) => Number(r.id));
  const issueRefs = new Map();
  for (const row of rows) {
    const first = Array.isArray(row.linked_issues) ? Number(row.linked_issues[0]) : NaN;
    if (Number.isInteger(first) && first > 0) issueRefs.set(Number(row.id), first);
  }
  const issueIds = [...new Set(issueRefs.values())];
  const [proposalBuckets, issueBuckets, stills] = await Promise.all([
    fetchBuckets(db, app.id, 'proposal', ids),
    fetchBuckets(db, app.id, 'issue', issueIds),
    publicChangelogStills(db, ids),
  ]);
  const categoryOf = categoryReader(proposalBuckets, issueBuckets, issueRefs);

  const byDay = new Map(kept.map((day) => [day, []]));
  for (const row of rows) {
    const list = byDay.get(row.day);
    if (!list) continue;
    const id = Number(row.id);
    const title = publicChangeTitle(row.title);
    const summary = plainSummary(row.pr_summary_md);
    const picture = stills.get(id);
    list.push({
      id,
      pr_number: Number(row.pr_number),
      title,
      summary,
      picture: picture ? pictureUrl(id, picture.after) : null,
      href: changeHref(app.slug, row.pr_number),
      list: sortChange({ title, summary, category: categoryOf(id) }),
    });
  }

  const days = [];
  for (const day of kept) {
    const changes = byDay.get(day) || [];
    if (!changes.length) continue;
    const leadAt = changes.findIndex((c) => c.picture);
    const lead = changes[leadAt === -1 ? 0 : leadAt];
    const lists = { fixes: [], improvements: [], api: [], mcp: [] };
    for (const change of changes) {
      if (change === lead) continue;
      lists[change.list].push({ id: change.id, pr_number: change.pr_number, title: change.title, href: change.href });
    }
    days.push({
      day,
      lead: {
        id: lead.id,
        pr_number: lead.pr_number,
        title: lead.title,
        summary: lead.summary,
        picture: lead.picture,
        href: lead.href,
      },
      lists,
    });
  }

  return { days, dates: dateRows.map((r) => r.day), next };
}

/** The newest day anything went live on Homeroom (YYYY-MM-DD), or null. */
async function newestDay(db) {
  const app = await platformApp(db);
  if (!app) return null;
  const { rows } = await db.query(NEWEST_DAY_SQL, [app.id]);
  const day = rows[0] && rows[0].day;
  return DAY_RE.test(String(day || '')) ? day : null;
}

module.exports = {
  loadChangelog,
  newestDay,
  platformApp,
  cleanBefore,
  DAYS_PER_PAGE,
  DATES_DAYS,
  DAYS_SQL,
  CHANGES_SQL,
  DATES_SQL,
  PLATFORM_APP_SQL,
  NEWEST_DAY_SQL,
};
