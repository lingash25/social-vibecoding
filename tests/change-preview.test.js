'use strict';
// A shared change's link preview (request 7407: src/services/change-preview.js,
// src/services/link-picture.js, src/routes/project-preview.js). A pasted
// change link used to unfurl as the front page's card; now a change the
// public board shows, and one of Homeroom's own that its changelog lists,
// carries its own title, summary and a 1200 x 630 picture (its public before
// and after stills, its after still, or its title), and nothing private does.
// No picture or tag says a status: a pasted card is kept, and goes stale.
//
// Run with: node --test tests/change-preview.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const sharp = require('sharp');

const change = require('../src/services/change-preview');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const APP = { id: 7, slug: 'game-corner', name: 'Game Corner' };
const LIVE = {
  id: 15827, pr_number: 7404, status: 'merged', pr_title: 'One private thread, every step',
  pr_summary_md: 'A private thread with Homeroom bot now takes a change all the way from asking to live, and can hold several changes at once. The opening message and the replies are one card, with each change\'s step listed under it.',
  moved_at: '2026-12-04T17:40:00.000Z',
};

test('where a change stands is a key for its picture\'s address, never words a card would keep', () => {
  assert.deepEqual(change.changeStatus({ status: 'promoted' }), { key: 'vote' });
  assert.equal(change.changeStatus({ status: 'merging' }).key, 'merging');
  assert.deepEqual(change.changeStatus({ status: 'merged' }), { key: 'live' });
  assert.equal(change.changeStatus({ status: 'archived' }).key, 'closed');
  assert.equal(change.changeStatus({ status: 'paused' }).key, 'progress');
  assert.equal(change.changeStatus({ status: 'something-new' }).key, 'progress');
});

test('the summary is whole sentences that fit, else whole words and an ellipsis, never markup', () => {
  assert.equal(change.changeSummary(LIVE.pr_summary_md),
    'A private thread with Homeroom bot now takes a change all the way from asking to live, and can hold several changes at once.');
  assert.equal(change.changeSummary('**Short** and [linked](https://x.example).'), 'Short and linked.');
  const long = change.changeSummary('word '.repeat(80));
  assert.ok(long.length <= change.DESCRIPTION_MAX, long);
  assert.match(long, /word…$/, 'cut at a word, not inside one');
  assert.equal(change.changeSummary(''), '');
  assert.equal(change.changeSummary(null), '');
});

test('the tags name the change, its summary, one address by pull request number, and a 1200 x 630 picture', () => {
  const tags = change.changeTags(LIVE, APP, { origin: 'https://pics.example', canonical: 'https://app.example' });
  for (const tag of [
    '<meta property="og:site_name" content="Homeroom">',
    '<meta property="og:title" content="One private thread, every step">',
    '<meta property="og:url" content="https://app.example/app/game-corner/dev/changes/7404">',
    '<link rel="canonical" href="https://app.example/app/game-corner/dev/changes/7404">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta property="og:image:type" content="image/jpeg">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:image:alt" content="One private thread, every step, a change to Game Corner on Homeroom.">',
  ]) assert.ok(tags.includes(tag), tag);
  assert.match(tags, /<meta property="og:description" content="A private thread with Homeroom bot now takes a change all the way from asking to live, and can hold several changes at once\.">/);
  assert.match(tags, /<meta property="og:image" content="https:\/\/pics\.example\/api\/public\/apps\/game-corner\/changes\/15827\/picture\.jpg\?v=live-[0-9a-z]+">/);
  // Without a pull request the change is listed by its own id.
  const draft = change.changeTags({ id: 9, status: 'active', session_title: 'Shared draft' }, APP, { origin: 'https://app.example' });
  assert.match(draft, /<meta property="og:url" content="https:\/\/app\.example\/app\/game-corner\/dev\/proposals\/9">/);
  assert.match(draft, /content="A change to Game Corner, made together on Homeroom\."/, 'no summary yet: says what it is');
  // Nothing says where it stands: the card is kept long after it moves on.
  for (const status of ['promoted', 'merging', 'merged', 'closed', 'active']) {
    const said = change.changeTags({ id: 9, status, session_title: 'A title' }, APP, { origin: 'https://app.example' });
    assert.doesNotMatch(said, /Up for a vote|Going live|Live|Closed|In progress/, status);
  }
  // Its before and after stills: the picture says it shows them.
  const paired = change.changeTags({ ...LIVE, status: 'promoted' }, APP, { origin: 'https://app.example', stills: { before: 'b'.repeat(32), after: 'a'.repeat(32) } });
  assert.match(paired, /<meta property="og:image:alt" content="Before and after: One private thread, every step, a change to Game Corner on Homeroom\.">/);
  // A title cannot close an attribute or open a tag.
  const odd = change.changeTags({ ...LIVE, pr_title: '"><script>x</script>' }, APP, { origin: 'https://app.example' });
  assert.doesNotMatch(odd, /<script/);
  assert.equal(change.changeDocumentTitle(LIVE, APP), 'One private thread, every step · Game Corner · Homeroom');
  assert.equal(change.changeDocumentTitle(LIVE, { slug: 'usernode-self', name: 'Homeroom' }), 'One private thread, every step · Homeroom');
});

test('the picture\'s address changes when the change moves on or its stills arrive, so a cached card is fetched again', () => {
  const voting = change.changePicturePath('game-corner', { ...LIVE, status: 'promoted', moved_at: '2026-12-01T10:00:00.000Z' });
  const live = change.changePicturePath('game-corner', LIVE);
  assert.notEqual(voting, live);
  assert.match(voting, /\?v=vote-[0-9a-z]+$/);
  assert.match(live, /\/picture\.jpg\?v=live-[0-9a-z]+$/);
  assert.equal(change.changePicturePath('game-corner', { ...LIVE, moved_at: new Date(LIVE.moved_at) }), live, 'a Date reads as its string');
  const shot = change.changePicturePath('game-corner', LIVE, { before: null, after: 'a'.repeat(32) });
  assert.match(shot, /\?v=live-[0-9a-z]+-[0-9a-f]{8}$/);
  assert.notEqual(shot, change.changePicturePath('game-corner', LIVE, { before: null, after: 'c'.repeat(32) }));
});

// A phone-sized still in one colour, as the shots agent saves one.
const still = (background) => sharp({ create: { width: 390, height: 844, channels: 3, background } }).png().toBuffer();
async function pixels(jpeg) {
  const { data, info } = await sharp(jpeg).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, info, at: (x, y) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)] };
}
const near = ([r, g, b], [er, eg, eb], by = 40) => Math.abs(r - er) < by && Math.abs(g - eg) < by && Math.abs(b - eb) < by;
const sky = ([r, , b]) => b > r + 20;

test('a change\'s picture: 1200 x 630 JPEG on the sky, its stills or its title, drawn with no system fonts', async () => {
  const icon = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#c03030' } }).png().toBuffer();
  const titled = await change.changeJpeg(LIVE, APP, { icon, address: 'app.example' });
  const { format, width, height } = await sharp(titled).metadata();
  assert.deepEqual([format, width, height], ['jpeg', 1200, 630]);
  const plain = await pixels(titled);
  assert.ok(sky(plain.at(5, 5)), `the sky in the corner: ${plain.at(5, 5)}`);
  // Ink was drawn: the title and the wordmark are outlines, not text the renderer may drop.
  let dark = 0;
  for (let i = 0; i < plain.data.length; i += 3) if (plain.data[i] < 60 && plain.data[i + 1] < 60 && plain.data[i + 2] < 60) dark += 1;
  assert.ok(dark > 5000, `dark pixels: ${dark}`);
  // The project's icon at the foot.
  assert.ok(near(plain.at(80 + 26, 520 + 26), [0xc0, 0x30, 0x30]), `the icon: ${plain.at(106, 546)}`);

  // Up for a vote with both stills: before on the left, after on the right.
  const pair = await pixels(await change.changeJpeg({ ...LIVE, status: 'promoted' }, APP,
    { icon, before: await still('#d02020'), after: await still('#20a040'), address: 'app.example' }));
  assert.ok(near(pair.at(400, 332), [0xd0, 0x20, 0x20]), `before: ${pair.at(400, 332)}`);
  assert.ok(near(pair.at(800, 332), [0x20, 0xa0, 0x40]), `after: ${pair.at(800, 332)}`);
  // Live, with its after still: the still on the right, the title on the left.
  const after = await pixels(await change.changeJpeg(LIVE, APP, { icon, after: await still('#20a040') }));
  assert.ok(near(after.at(1032, 340), [0x20, 0xa0, 0x40]), `after: ${after.at(1032, 340)}`);
  assert.ok(sky(after.at(400, 332)) || after.at(400, 332)[0] < 60, 'no before still');
  // A still that cannot be read leaves the title.
  const broken = await change.changeJpeg(LIVE, APP, { before: Buffer.from('nope'), after: Buffer.from('nope') });
  assert.equal((await sharp(broken).metadata()).width, 1200);

  // A character the fonts leave out (an emoji) is skipped, not boxed.
  assert.ok(await change.changeJpeg({ ...LIVE, pr_title: 'Ship it 🚀 now' }, APP));
  assert.ok(await change.changeJpeg({ ...LIVE, pr_title: '新しい機能' }, APP), 'a title the fonts cannot draw at all');
  // A title too long for three lines still fits, with an ellipsis.
  const long = await change.changeJpeg({ ...LIVE, pr_title: 'word '.repeat(60) }, APP);
  assert.deepEqual([(await sharp(long).metadata()).width], [1200]);
  // The words come from the fonts the repository carries, not the server's.
  for (const file of ['src/services/change-preview.js', 'src/services/link-picture.js']) {
    assert.doesNotMatch(read(file), /<text[\s>]/, file);
  }
  for (const file of ['source-serif-4-460.ttf', 'geist-500.ttf']) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'src', 'assets', 'link-preview', file)), file);
  }
});

test('the front page\'s picture: the sky, the line in the middle and the four people along the bottom, at the size its tags say', async () => {
  const preview = require('../src/services/project-preview');
  const linkPicture = require('../src/services/link-picture');
  assert.equal(preview.LANDING_PICTURE.path, '/api/public/link-preview.jpg');
  assert.deepEqual([preview.LANDING_PICTURE.width, preview.LANDING_PICTURE.height, preview.LANDING_PICTURE.type], [1200, 630, 'image/jpeg']);
  // The address older cards name still answers.
  assert.equal(preview.LEGACY_LANDING_PATH, '/api/public/link-preview.png');
  assert.match(read('src/routes/project-preview.js'), /router\.get\(\[preview\.LANDING_PICTURE\.path, preview\.LEGACY_LANDING_PATH\], publicProjectReadLimiter/);
  assert.equal(linkPicture.HEADLINE, 'Apps the internet builds together');
  const jpeg = await linkPicture.generalJpeg({ address: 'app.onhomeroom.com' });
  const { format, width, height } = await sharp(jpeg).metadata();
  assert.deepEqual([format, width, height], ['jpeg', 1200, 630]);
  const card = await pixels(jpeg);
  assert.ok(sky(card.at(5, 5)), 'the sky');
  // The headline is centred: ink both sides of the middle, on its line.
  const inked = (x0, x1) => {
    let n = 0;
    for (let y = 170; y < 250; y += 1) for (let x = x0; x < x1; x += 1) { const [r, g, b] = card.at(x, y); if (r < 60 && g < 60 && b < 60) n += 1; }
    return n;
  };
  assert.ok(inked(150, 600) > 1000 && inked(600, 1050) > 1000, 'the line spans the middle');
  // The people stand on the bottom edge, in the middle (their hair and
  // clothes are the only dark there); the corners below the words stay sky.
  const darkIn = (x0, x1) => {
    let n = 0;
    for (let y = 330; y < 630; y += 1) for (let x = x0; x < x1; x += 1) if (Math.max(...card.at(x, y)) < 90) n += 1;
    return n;
  };
  assert.ok(darkIn(420, 780) > 2000, `the people: ${darkIn(420, 780)}`);
  assert.equal(darkIn(0, 300) + darkIn(900, 1200), 0, 'sky either side');
  assert.equal(linkPicture.addressOf('https://app.onhomeroom.com'), 'app.onhomeroom.com');
  assert.equal(linkPicture.addressOf('http://localhost:3000'), 'localhost');
  for (const bad of [null, '', 'javascript:alert(1)', 'https://x.example/"><y']) assert.equal(linkPicture.addressOf(bad), '');
});

test('Copy link on a change copies its clean path, which a link previewer can read', () => {
  // The change page's own menu.
  assert.match(read('public/js/app-view.js'), /`\$\{window\.location\.origin\}\/app\/\$\{slug\}\/dev\/proposals\/\$\{pr\.id\}`/);
  // A message's Copy link for a change.
  const clip = read('frontend/src/features/message-actions/clipboard.ts');
  assert.match(clip, /CHANGE_ROUTE_RE = \/\^app\\\/\[a-z0-9\]/);
  assert.match(clip, /if \(pathname === '\/' && CHANGE_ROUTE_RE\.test\(route\)\) return `\$\{origin\}\/\$\{route\}`;/);
});

// ── The routes, against a stand-in database ────────────────────────────────

const GAME = {
  id: 7, name: 'Game Corner', slug: 'game-corner', status: 'running', view_visibility: 'public', collab_visibility: 'public',
  icon_emoji: '📊', icon_image_id: null, icon_color: '#2e6660', anon_shell: 'gated', guest_shell: null,
  description: 'Classic games.', member_count: 87, active_users: 42, created_at: '2026-06-19T00:00:00.000Z',
};
// Up for a vote, with a public before and after pair.
const VOTE = { id: 15900, pr_number: 7410, status: 'promoted', pr_title: 'Bigger buttons on the board', moved_at: '2026-12-10T09:00:00.000Z' };
const BEFORE_ID = 'b'.repeat(32);
const AFTER_ID = 'a'.repeat(32);
// Homeroom's own project, and one of its changes the public changelog lists.
const PLATFORM = { id: 1, slug: 'usernode-self' };
const SHIPPED = { id: 16001, pr_number: 7500, status: 'merged', pr_title: 'A changelog for everybody', moved_at: '2026-12-12T12:00:00.000Z' };

function fakePool(seen) {
  return {
    async query(sql, params = []) {
      const s = String(sql);
      if (/SELECT 1 FROM apps WHERE slug = \$1/.test(s)) return { rows: params[0] === 'game-corner' ? [{}] : [] };
      if (/FROM apps a/.test(s) && /last_deploy_at DESC NULLS LAST/.test(s)) return { rows: params[1] === 'game-corner' ? [GAME] : [] };
      if (/FROM apps WHERE self_hosted = TRUE ORDER BY id LIMIT 1/.test(s)) return { rows: [PLATFORM] };
      // A change's public stills (services/shots-public.js): VOTE's pair.
      if (/JOIN shot_runs r/.test(s)) {
        seen.push('stills');
        if (!params[0].map(Number).includes(VOTE.id) || /a\.self_hosted\n/.test(s) || /s\.status = 'merged'/.test(s)) return { rows: [] };
        const row = { session_id: VOTE.id, slug: 'game-corner', story_id: 's1', viewport: 'phone', variant: 'focus' };
        return { rows: [{ ...row, id: BEFORE_ID, side: 'base' }, { ...row, id: AFTER_ID, side: 'head' }] };
      }
      if (/SELECT object_key FROM shot_artifacts WHERE id = \$1/.test(s)) return { rows: [{ object_key: `key-${params[0]}` }] };
      if (/SELECT cs\.id, cs\.pr_number/.test(s)) {
        seen.push(s);
        if (params[0] === PLATFORM.id) {
          // Homeroom's own: the public changelog's rule, nothing wider.
          assert.match(s, /cs\.status = 'merged' AND cs\.live_at IS NOT NULL AND cs\.pr_number IS NOT NULL/);
          assert.doesNotMatch(s, /shared_at|'promoted'/);
          const byId = /cs\.id = \$2/.test(s);
          if ((byId && params[1] === SHIPPED.id) || (!byId && params[1] === SHIPPED.pr_number)) return { rows: [SHIPPED] };
          return { rows: [] };
        }
        // The board's own rule: only what it shows anybody.
        assert.match(s, /cs\.status IN \('promoted', 'merging', 'merged'\)/);
        assert.match(s, /cs\.shared_at IS NOT NULL/);
        assert.equal(params[0], 7, 'only the project the address names');
        const byId = /cs\.id = \$2/.test(s);
        if ((byId && params[1] === 15827) || (!byId && params[1] === 7404)) return { rows: [LIVE] };
        if ((byId && params[1] === VOTE.id) || (!byId && params[1] === VOTE.pr_number)) return { rows: [VOTE] };
        return { rows: [] };
      }
      return { rows: [] };
    },
  };
}

// The stored stills: before is red, after is green.
const fakeMedia = {
  getStore: () => ({}),
  bytes: async (store, row) => still(row.object_key === `key-${BEFORE_ID}` ? '#d02020' : '#20a040'),
};

async function startServer({ user = null, seen = [] } = {}) {
  const poolPath = require.resolve('../src/db/pool');
  const mediaPath = require.resolve('../src/services/media-store');
  const routePath = require.resolve('../src/routes/project-preview');
  const original = require.cache[poolPath];
  const originalMedia = require.cache[mediaPath];
  require.cache[poolPath] = { exports: { getPool: () => fakePool(seen) }, loaded: true, id: poolPath, filename: poolPath, paths: [] };
  require.cache[mediaPath] = { exports: fakeMedia, loaded: true, id: mediaPath, filename: mediaPath, paths: [] };
  delete require.cache[routePath];
  try {
    const routes = require('../src/routes/project-preview');
    const app = express();
    app.use((req, res, next) => { req.user = user; next(); });
    app.use(routes({}));
    app.use((req, res) => res.status(404).send('catch-all'));
    return await new Promise((resolve) => {
      const server = app.listen(0, () => resolve({
        base: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((r) => server.close(r)),
      }));
    });
  } finally {
    if (original) require.cache[poolPath] = original; else delete require.cache[poolPath];
    if (originalMedia) require.cache[mediaPath] = originalMedia; else delete require.cache[mediaPath];
    delete require.cache[routePath];
  }
}

const jpegOf = async (res) => {
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/jpeg');
  const bytes = Buffer.from(await res.arrayBuffer());
  const { format, width, height } = await sharp(bytes).metadata();
  assert.deepEqual([format, width, height], ['jpeg', 1200, 630]);
  return bytes;
};

test('GET a change\'s page: a listed change carries its preview; private ones and signed-in loads are the catch-all\'s', async (t) => {
  if (!fs.existsSync(path.join(__dirname, '..', 'public', 'index.html'))) { t.skip('no built shell'); return; }
  const srv = await startServer();
  try {
    for (const address of ['/app/game-corner/dev/changes/7404', '/app/game-corner/dev/proposals/15827', '/app/game-corner/dev/changes/7404/15827']) {
      const page = await fetch(`${srv.base}${address}`, { headers: { accept: 'text/html' } });
      assert.equal(page.status, 200, address);
      const html = await page.text();
      assert.match(html, /<title>One private thread, every step · Game Corner · Homeroom<\/title>/, address);
      assert.match(html, /<link rel="canonical" href="http:\/\/127\.0\.0\.1:\d+\/app\/game-corner\/dev\/changes\/7404">/, address);
      assert.match(html, /<meta property="og:image" content="http:\/\/127\.0\.0\.1:\d+\/api\/public\/apps\/game-corner\/changes\/15827\/picture\.jpg\?v=live-[0-9a-z]+">/, address);
      assert.equal((html.match(/name="description"/g) || []).length, 1, address);
      assert.ok(html.indexOf('og:title') < html.indexOf('</head>'), address);
    }
    for (const address of [
      '/app/game-corner/dev/proposals/1', // not on the board (a private draft)
      '/app/secret-thing/dev/changes/7404', // a project that is not public
      '/app/game-corner/dev/changes/abc',
    ]) {
      const page = await fetch(`${srv.base}${address}`, { headers: { accept: 'text/html' } });
      assert.equal(await page.text(), 'catch-all', address);
    }
    await jpegOf(await fetch(`${srv.base}/api/public/apps/game-corner/changes/15827/picture.jpg?v=live-x`));
    // The address cards pasted before this one name still answers.
    await jpegOf(await fetch(`${srv.base}/api/public/apps/game-corner/changes/15827/picture.png?v=live-x`));
    assert.equal((await fetch(`${srv.base}/api/public/apps/game-corner/changes/1/picture.jpg`)).status, 404);
    assert.equal((await fetch(`${srv.base}/api/public/apps/secret-thing/changes/15827/picture.jpg`)).status, 404);
    for (const brand of ['/api/public/link-preview.jpg', '/api/public/link-preview.png']) {
      await jpegOf(await fetch(`${srv.base}${brand}`));
    }
  } finally { await srv.close(); }
  const member = await startServer({ user: { id: 1 } });
  try {
    const own = await fetch(`${member.base}/app/game-corner/dev/changes/7404`, { headers: { accept: 'text/html' } });
    assert.equal(await own.text(), 'catch-all', 'a signed-in load is the plain shell');
  } finally { await member.close(); }
});

test('a change up for a vote shows its public before and after stills; one of Homeroom\'s own shows when its changelog lists it', async (t) => {
  if (!fs.existsSync(path.join(__dirname, '..', 'public', 'index.html'))) { t.skip('no built shell'); return; }
  const seen = [];
  const srv = await startServer({ seen });
  try {
    const html = await (await fetch(`${srv.base}/app/game-corner/dev/changes/7410`, { headers: { accept: 'text/html' } })).text();
    assert.match(html, /<meta property="og:image:alt" content="Before and after: Bigger buttons on the board, a change to Game Corner on Homeroom\.">/);
    const image = html.match(/<meta property="og:image" content="http:\/\/127\.0\.0\.1:\d+(\/api\/public\/apps\/game-corner\/changes\/15900\/picture\.jpg\?v=vote-[0-9a-z]+-[0-9a-f]{8})">/);
    assert.ok(image, 'the stills are in the picture\'s address');
    assert.ok(seen.includes('stills'));
    const pair = await pixels(await jpegOf(await fetch(`${srv.base}${image[1]}`)));
    assert.ok(near(pair.at(400, 332), [0xd0, 0x20, 0x20]), `before: ${pair.at(400, 332)}`);
    assert.ok(near(pair.at(800, 332), [0x20, 0xa0, 0x40]), `after: ${pair.at(800, 332)}`);

    // Homeroom's own live change, by number or id: its own card, named Homeroom once.
    for (const address of ['/app/usernode-self/dev/changes/7500', '/app/usernode-self/dev/proposals/16001']) {
      const own = await (await fetch(`${srv.base}${address}`, { headers: { accept: 'text/html' } })).text();
      assert.match(own, /<title>A changelog for everybody · Homeroom<\/title>/, address);
      assert.match(own, /<meta property="og:image:alt" content="A changelog for everybody, a change to Homeroom on Homeroom\.">/, address);
      assert.match(own, /\/api\/public\/apps\/usernode-self\/changes\/16001\/picture\.jpg\?v=live-/, address);
    }
    await jpegOf(await fetch(`${srv.base}/api/public/apps/usernode-self/changes/16001/picture.jpg`));
    // Anything else of Homeroom's own, and its project page, are the catch-all's.
    for (const address of ['/app/usernode-self/dev/changes/7404', '/app/usernode-self/dev/proposals/15900', '/app/usernode-self']) {
      assert.equal(await (await fetch(`${srv.base}${address}`, { headers: { accept: 'text/html' } })).text(), 'catch-all', address);
    }
    assert.equal((await fetch(`${srv.base}/api/public/apps/usernode-self/changes/15900/picture.jpg`)).status, 404);
  } finally { await srv.close(); }
});
