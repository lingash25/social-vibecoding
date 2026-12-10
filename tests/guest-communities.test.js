// The signed-out page about private communities
// (frontend/src/features/guest/guest-communities.tsx), at `/communities`.
//
// The landing's own pitch is the public library, apps anyone can edit. A
// private community is a different promise (its maker says who gets in and
// who approves a change), for somebody who runs a group, so it has a page
// of its own behind a door on the landing (features/auth/story.tsx). The
// page is Version 2 (10 Dec 2026), in the signed-out Home's Version H frame.
// This holds:
//   - its frame: H's bar, the Browse menu with Private communities as the
//     page it is on, Home's column and footer;
//   - what the page says, top to bottom, and its templates, communities and
//     wheel, every word a catalog entry;
//   - the walk through a community under How it works: four scenes whose
//     steps count up, the first one up before anything has run, and what
//     holds or moves it;
//   - that its approval rules are the product's four, in its order;
//   - its ways in, which say "Join the waitlist" while new accounts wait and
//     note themselves as where a sign-up came from;
//   - its address: the landing draws it at that pathname in the guest
//     Discover's place, and a visitor with no account may open it;
//   - its look: H's tokens and its own, declared for light and dark, and its
//     pictures, each one shipped and accounted for.
//
// Run with: node --test tests/guest-communities.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsx, renderComponent } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const PAGE = 'frontend/src/features/guest/guest-communities.tsx';
const PICTURES = 'frontend/src/features/guest/community-pictures.tsx';
const HOME = 'frontend/src/features/guest/guest-home.tsx';
const LANDING = 'frontend/src/features/auth/landing.tsx';
const STORY = 'frontend/src/features/auth/story.tsx';
const CATALOG = JSON.parse(read('frontend/locales/en/auth.json'));
const STUBS = { stubs: { '../auth/sign-up-from': { noteSignUpFrom() {} } } };

const text = (html) => html.replace(/<[^>]+>/g, '\n').split('\n').map((t) => t.trim()).filter(Boolean)
  .map((t) => t.replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"'));
const render = (over = {}) => renderComponent(PAGE, 'GuestCommunities', { waitlist: true, onStart() {}, ...over }, { cache: false, ...STUBS });
// A public directory: seven featured apps out of order, one not featured.
const app = (slug, over = {}) => ({ slug, name: `App ${slug}`, description: `About ${slug}`, member_count: 3, merged_week: 0, ...over });
const DIRECTORY = [
  app('g', { featured: true, featured_order: 6 }),
  app('a', { featured: true, featured_order: 0, illustration_url: '/pic/a.webp', illustration_dark_url: '/pic/a-dark.webp', member_count: 12, merged_week: 2 }),
  app('plain', { member_count: 99, merged_week: 9 }),
  app('c', { featured: true, featured_order: 2, merged_week: 1, member_count: 1 }),
  app('b', { featured: true, featured_order: 1 }),
  app('e', { featured: true, featured_order: 4 }),
  app('d', { featured: true, featured_order: 3 }),
  app('f', { featured: true, featured_order: 5 }),
];

/** The walk-through's own markup, from its frame to the end of its section. */
const demoOf = (html) => html.slice(html.indexOf('<div class="hr-demo"'), html.indexOf('data-guest-groups-decides'));

test('its frame is the signed-out Home\'s: the Browse menu with this page as its row, Home\'s column and footer', () => {
  const html = render({ account: { waitlist: true, onSignIn() {}, onSignUp() {} } });
  assert.match(html, /^<div data-guest-h="" data-guest-groups="" class="gh-page"><div class="gh-lay">/);
  assert.match(html, /<div class="gh-main"><div class="gh-col gc-col">/);
  // Private communities is the page the menu stands beside.
  assert.match(html, /<a href="\/communities" class="gh-row" aria-current="page">/);
  assert.equal([...html.matchAll(/aria-current="page"/g)].length, 1);
  assert.match(read(HOME), /aria-current=\{here === 'communities' \? 'page' : undefined\}/);
  assert.match(read('public/css/app.css'), /\.gh-row:is\(\[aria-pressed="true"\], \[aria-current="page"\]\) \{/);
  // Home's footer, with the changelog's link.
  assert.match(html, /id="guest-groups-footer"/);
  assert.match(html, /data-landing-story-changelog=""/);
  // A waiting account is signed in: no sign-in corner and no footer actions.
  const signedIn = render({ signedIn: true, account: { waitlist: true, onSignIn() {}, onSignUp() {} } });
  assert.ok(signedIn.length < html.length);
});

test('the page, top to bottom: the hero, Browse templates, the communities, the green, How it works, the rules, and Bring your group', () => {
  const html = render({ apps: DIRECTORY });
  assert.deepEqual([...html.matchAll(/<(?:section|div) [^>]*data-guest-groups-(hero|templates|communities|one|how|decides|closing)=""/g)].map((m) => m[1]),
    ['hero', 'templates', 'communities', 'one', 'how', 'decides', 'closing']);
  assert.equal([...html.matchAll(/<h1 /g)].length, 1);
  const headings = [...html.matchAll(/<h([12]) [^>]*>(.*?)<\/h\1>/g)].map((m) => m[2].replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'"));
  assert.deepEqual(headings, [
    'An app for your group, made by your group',
    'Browse templates',
    'Communities on Homeroom',
    'It’s not all on one person anymore.',
    'How it works',
    'Nothing ships until your group says yes.',
    'Bring your group.',
  ]);
  const words = text(html);
  for (const line of [
    'Say what your group needs and Homeroom builds it.', 'Only the people you invite can see it.',
    'or start from a template ↓', 'Your group:', 'Friend groups', 'Neighborhoods & towns',
    'A new way to run your', 'community', 'Before', 'One organizer', 'Making the spreadsheet', 'Now',
    'One place to talk, decide and build.', 'You choose who approves changes.', 'What does your group need?',
  ]) assert.ok(words.includes(line), line);
  // The address's own title is the hero's (tests/project-preview.test.js).
  assert.equal(message('auth:guest.groups.title'), 'An app for your group, made by your group');
});

test('Browse templates: five kinds of group, the first one\'s photograph and row, every template\'s words in the catalog', () => {
  const { KINDS, TEMPLATES } = loadTsx(PAGE, STUBS);
  assert.deepEqual(KINDS.map((k) => k.key), ['friends', 'school', 'clubs', 'biz', 'hood']);
  assert.deepEqual(Object.keys(TEMPLATES), KINDS.map((k) => k.key));
  const html = render();
  // The first kind is picked, and its photograph and its five templates show.
  assert.deepEqual([...html.matchAll(/aria-pressed="(true|false)" data-guest-groups-kind="([a-z]+)"/g)].map((m) => [m[2], m[1]]),
    KINDS.map((k, i) => [k.key, String(i === 0)]));
  assert.match(html, /<div class="gc-photo gc-photo-friends" data-guest-groups-photo="friends">/);
  assert.deepEqual([...html.matchAll(/data-guest-groups-template="([a-zA-Z]+)"/g)].map((m) => m[1]), TEMPLATES.friends.map((t) => t.key));
  assert.ok(text(html).includes('5 templates'), 'the count says how many');
  // Every template has its name, line and picture title; a remix names what it copies.
  const all = Object.values(TEMPLATES).flat();
  assert.equal(new Set(all.map((t) => t.key)).size, all.length, 'each template once');
  for (const t of all) {
    for (const part of ['name', 'body', 'title']) assert.ok(CATALOG[`guest.groups.tpl.${t.key}.${part}`], `${t.key}.${part}`);
    assert.equal(Boolean(CATALOG[`guest.groups.tpl.${t.key}.remixOf`]), t.tag === 'remix', `${t.key}'s remix`);
  }
  for (const k of KINDS) {
    for (const part of ['title', 'body', 'prompt', 'count_one', 'count_other']) assert.ok(CATALOG[`guest.groups.types.${k.key}.${part}`], `${k.key}.${part}`);
    assert.ok(TEMPLATES[k.key].length >= 5, `${k.key} has a row`);
  }
  // A search looks through every kind's templates by name and line.
  assert.match(read(PAGE), /\? ALL_TEMPLATES\.filter\(\(x\) => `\$\{name\(x\.key\)\} \$\{body\(x\.key\)\}`\.toLowerCase\(\)\.includes\(words\)\)\s+: TEMPLATES\[kind\];/);
});

test('the pictures of made-up apps: one for each kind, hidden from assistive tech, every word from the catalog', () => {
  const src = read(PICTURES);
  const kinds = src.match(/export type PictureKind =([\s\S]*?);/)[1].match(/'([a-z]+)'/g).map((k) => k.slice(1, -1));
  const { TEMPLATES } = loadTsx(PAGE, STUBS);
  const used = new Set(Object.values(TEMPLATES).flat().map((t) => t.kind));
  for (const k of kinds) {
    assert.match(src, new RegExp(`kind === '${k}'`), `${k} is drawn`);
    assert.ok(used.has(k), `${k} is a template's picture`);
  }
  assert.match(src, /<div className=\{`cp cp-k-\$\{kind\}`\} style=\{accentStyle\(accent\)\} aria-hidden="true"/);
  for (const m of src.matchAll(/'((?:list|ledger|poll|calendar|tier|notes|timer|map|garden|collection|shifts|board|trip)\.[a-zA-Z]+)'/g)) {
    assert.ok(CATALOG[`guest.groups.pic.${m[1]}`], `pic.${m[1]}`);
  }
  // Boxes and CSS, never a drawing of its own (tests/shell-icon-set.test.js).
  for (const file of [PAGE, PICTURES]) assert.doesNotMatch(read(file), /<svg|\sd="M/);
  const css = read('public/css/app.css');
  for (const k of ['timer', 'map', 'garden', 'board']) assert.match(css, new RegExp(`\\.cp-k-${k} \\{`), `.cp-k-${k}`);
});

test('Communities on Homeroom: the platform\'s first six featured communities, with their own picture, words and figures', () => {
  const { COMMUNITIES_MAX } = loadTsx(PAGE, STUBS);
  assert.equal(COMMUNITIES_MAX, 6);
  const html = render({ apps: DIRECTORY, waitlist: false });
  // Featured only, in the admin's order, six at most.
  assert.deepEqual([...html.matchAll(/data-guest-groups-community="([a-z]+)"/g)].map((m) => m[1]), ['a', 'b', 'c', 'd', 'e', 'f']);
  const first = html.slice(html.indexOf('data-guest-groups-community="a"'), html.indexOf('data-guest-groups-community="b"'));
  // Its own picture (dark one too), name, description, members and changes live this week.
  assert.match(first, /<img src="\/pic\/a\.webp" alt="" loading="lazy" draggable="false"\/>/);
  assert.match(first, /<source srcSet="\/pic\/a-dark\.webp" media="\(prefers-color-scheme: dark\)"\/>/);
  const words = text(first);
  for (const line of ['App a', '12 members', 'About a', '2 changes live this week', 'Ask to join', 'Use as template']) assert.ok(words.includes(line), line);
  // Ask to join opens its own page; no picture falls back to its icon; no change this week, no line.
  assert.match(first, /<a href="\/app\/a" class="gc-join" data-guest-groups-join="">Ask to join<\/a>/);
  const second = html.slice(html.indexOf('data-guest-groups-community="b"'), html.indexOf('data-guest-groups-community="c"'));
  assert.match(second, /class="gc-comm-plain"/);
  assert.doesNotMatch(second, /live this week/);
  assert.ok(text(html).includes('1 member'));
  assert.doesNotMatch(html, /App plain|App g/);
  // Nothing made up: no list of communities in the page's source.
  assert.doesNotMatch(read(PAGE), /const COMMUNITIES\b|Friday Supper Club', photo/);
  // No directory yet, or nothing featured: no section.
  assert.doesNotMatch(render(), /data-guest-groups-communities/);
  assert.doesNotMatch(render({ apps: [app('x')] }), /data-guest-groups-communities/);
});

test('the wheel: twelve templates, each with its made-up group and what it did, turned by Home\'s loop', () => {
  const html = render();
  assert.match(html, /<div class="gc-deck"><div class="gc-wheel" aria-hidden="true">/);
  assert.equal([...html.matchAll(/class="gc-wheel-c"/g)].length, 12);
  assert.ok(text(html).includes('Maya suggested a dish list'));
  assert.match(read(PAGE), /useWheelTurn\(root, true, WHEEL, hold, wake, TEMPLATE_WHEEL\);/);
  assert.match(read(HOME), /useWheelTurn\(root, cards\.length >= WHEEL_MIN, cards, hold, wake\);/);
});

test('the walk-through: four scenes whose steps count up, and the first one up before anything has run', () => {
  const { SCENES, lastStep, RESUME_MS } = loadTsx(PAGE, STUBS);
  assert.deepEqual(SCENES.map((s) => s.key), ['hub', 'needs', 'app', 'workshop']);
  for (const [n, scene] of SCENES.entries()) {
    assert.deepEqual(scene.steps.map((s) => s[1]), scene.steps.map((_, i) => i + 1), `${scene.key}'s steps count up from 1`);
    const times = scene.steps.map((s) => s[0]);
    assert.deepEqual(times, [...times].sort((a, b) => a - b), `${scene.key}'s steps arrive in order`);
    assert.ok(times[times.length - 1] < scene.ms, `${scene.key} ends after its last step`);
    assert.equal(lastStep(n), scene.steps.length);
  }
  assert.equal(RESUME_MS, 1400);

  // Every part drawn for a step names a step its scene has, and every step
  // of a scene draws something.
  const src = read(PAGE);
  const used = SCENES.map(() => new Set());
  for (const m of src.matchAll(/\b(?:on|reached)\((\d), (\d|TYPE_STEP)\)/g)) {
    const step = m[2] === 'TYPE_STEP' ? Number(src.match(/const TYPE_STEP = (\d);/)[1]) : Number(m[2]);
    assert.ok(step >= 1 && step <= lastStep(Number(m[1])), `scene ${m[1]} has a step ${step}`);
    used[Number(m[1])].add(step);
  }
  for (const [n, scene] of SCENES.entries()) assert.equal(used[n].size, scene.steps.length, `every step of ${scene.key} draws something`);

  // BEFORE ANYTHING HAS RUN: the hub is up, none of its parts has arrived,
  // its tab is the chosen one, and its row is lit in the window's sidebar.
  const html = render();
  assert.match(html, /<div class="gc-how" data-guest-groups-hub=""><div class="hr-demo" data-guest-groups-demo="hub" role="region" aria-label="A walk through a private community on Homeroom">/);
  const demo = demoOf(html);
  assert.deepEqual([...demo.matchAll(/<section class="hr-scene( is-on)?" data-scene="([a-z]+)">/g)].map((m) => [m[2], Boolean(m[1])]),
    [['hub', true], ['needs', false], ['app', false], ['workshop', false]]);
  assert.doesNotMatch(demo, /class="[^"]*(?<![\w-])on(?![\w-])[^"]*"/, 'no part has arrived yet');
  assert.equal([...demo.matchAll(/class="hx-nav is-on"/g)].length, 1);
  assert.deepEqual([...demo.matchAll(/<button type="button" role="tab" aria-selected="(true|false)" data-guest-groups-tab="([a-z]+)" class="hr-tab( is-on)?" style="--d:(\d+)ms">/g)].map((m) => [m[2], m[1], Boolean(m[3]), Number(m[4])]),
    SCENES.map((s, n) => [s.key, String(n === 0), n === 0, s.ms]));
  assert.match(demo, /<span class="hx-fill" style="width:60%"><\/span>/);

  // WHAT MOVES IT, and LESS MOTION: played out and still.
  assert.match(src, /timers\.push\(setTimeout\(\(\) => show\(at\.scene \+ 1\), scene\.ms\)\);/);
  assert.match(src, /<div className="hx-win" onMouseEnter=\{hold\} onMouseLeave=\{letGo\}>/);
  assert.match(src, /import \{ reducedMotion \} from '\.\.\/\.\.\/lib\/reduced-motion';/);
  const css = read('public/css/app.css');
  assert.match(css, /:where\(html\[data-motion="reduce"\]\) #auth-landing-screen \.hr-demo \.hr-tab\.is-on \.bar i \{ animation: none; width: 100%; \}/);
  // How it works in the bar and the menu scroll to this page's own.
  assert.match(src, /onHow=\{\(\) => scrollToPart\(GROUPS_HOW_ID\)\}/);
  assert.match(read(LANDING), /scrollToPart\(groupsPage \? GROUPS_HOW_ID : GUEST_HOW_ID\)/);
});

test('the approval rules are the product\'s four, in its order, picked one at a time', () => {
  const html = render();
  const { PRESET_KEYS, DEFAULT_PRESET } = require('../src/services/governance-rules');
  assert.deepEqual([...html.matchAll(/data-guest-groups-rule="([a-z_]+)"/g)].map((m) => m[1]), [...PRESET_KEYS]);
  assert.equal(DEFAULT_PRESET, PRESET_KEYS[0], 'the pill sits on the rule a new community has');
  assert.match(html, /<div class="gc-rules" role="radiogroup" aria-label="Who approves changes" data-guest-groups-rules="">/);
  assert.deepEqual([...html.matchAll(/role="radio" aria-checked="(true|false)" tabindex="(0|-1)"/g)].map((m) => [m[1], m[2]]),
    PRESET_KEYS.map((_, i) => [String(i === 0), i === 0 ? '0' : '-1']));
  assert.equal([...html.matchAll(/>Default</g)].length, 1);
  for (const key of ['you_or_the_group', 'open_floor', 'group_vote']) {
    assert.equal(message(`auth:guest.groups.rules.${key}.name`), message(`dialogs:whoDecides.preset.${key}.name`));
  }
  assert.match(html, /data-guest-groups-rule="you_or_the_group"><i class="gc-radio" aria-hidden="true"><\/i><h3>You or the group<\/h3>/);
});

test('every way in opens the start sheet, says what it does, and notes where the sign-up came from', () => {
  const waiting = render({ waitlist: true });
  const open = render({ waitlist: false });
  // The hero's and the closing band's say Join the waitlist while accounts wait.
  assert.equal([...waiting.matchAll(/data-guest-groups-start=""[^>]*>(?:<svg[^>]*>.*?<\/svg>)?Join the waitlist<\/button>/g)].length, 2);
  assert.equal([...open.matchAll(/data-guest-groups-start=""[^>]*>(?:<svg[^>]*>.*?<\/svg>)?Start a community<\/button>/g)].length, 2);
  assert.doesNotMatch(open, /Join the waitlist/);
  // And the rest: Use template on five cards, Use as template on each featured community.
  assert.equal([...open.matchAll(/data-guest-groups-start=""/g)].length, 2 + 5);
  assert.equal([...render({ apps: DIRECTORY }).matchAll(/data-guest-groups-start=""/g)].length, 2 + 5 + 6);
  const src = read(PAGE);
  assert.match(src, /const start = useCallback\(\(\) => \{ noteSignUpFrom\('groups'\); onStart\(\); \}, \[onStart\]\);/);
  assert.match(src, /const startLabel = waitlist \? t\('auth:guest\.hero\.joinWaitlist'\) : t\('auth:guest\.groups\.start'\);/);
  assert.match(src, /<form className="gc-need" onSubmit=\{\(e\) => \{ e\.preventDefault\(\); start\(\); \}\}>/);
  assert.ok(require('../src/services/sign-up-from').SIGN_UP_FROM.includes('groups'));
  assert.match(src, /<Wordmark className="hx-logo" \/>/);
});

test('its address: the landing draws it at /communities in Discover\'s place, in H\'s frame, and anybody may open that document', () => {
  assert.equal(loadTsx(STORY).COMMUNITIES_PATH, '/communities');
  const landing = read(LANDING);
  assert.match(landing, /useState\(\s+\(\) => typeof location !== 'undefined' && location\.pathname === COMMUNITIES_PATH,\s+\);/);
  assert.match(landing, /const groupsPage = guestPages && onGroupsPath && !guestProject && !linkPending && !gate;/);
  // Back and Forward between Home and this page, one document.
  assert.match(landing, /const read = \(\) => setOnGroupsPath\(location\.pathname === COMMUNITIES_PATH\);\s+window\.addEventListener\('popstate', read\);/);
  // H's frame and bar.
  assert.match(landing, /const guestGroupsPage = groupsPage && !openApp;\s+const guestHPage = guestHomePage \|\| guestProjectPage \|\| guestGroupsPage;/);
  assert.match(landing, /const guestBarH = guestTop && \(guestHomePage \|\| \(\(guestProjectPage \|\| guestGroupsPage\) && !\(storyOn && inApp\)\)\);/);
  // The bar's search, and a kind in the menu, go to Home at `/`.
  assert.match(landing, /if \(\(guestProject \|\| groupsPage\) && value\.trim\(\)\) \{ toHome\(\{ query: value \}\); return; \}/);
  assert.match(landing, /if \(location\.pathname === COMMUNITIES_PATH\) \{\s+try \{ window\.history\.pushState\(null, '', '\/'\); \}/);
  assert.match(landing, /\) : groupsPage \? \(\s+<GuestCommunities\s+waitlist=\{accountsWait\}\s+onStart=\{\(\) => setSheet\('start'\)\}\s+apps=\{apps\}\s+month=\{month\}\s+onKind=\{\(k\) => toHome\(\{ kind: k, part: GUEST_APPS_ID \}\)\}\s+account=\{menuAccount\}\s+signedIn=\{waitingGuest\}\s+\/>/);
  const at = landing.indexOf('<GuestCommunities');
  assert.ok(at > 0 && at < landing.indexOf('<GuestDiscover'));

  const auth = read('src/middleware/auth.js');
  const source = auth.match(/function isSpaDocumentPath\(pathname\) \{[\s\S]*?\n\}/);
  assert.ok(source, 'isSpaDocumentPath is one function');
  const isSpaDocumentPath = new Function(`${source[0]}; return isSpaDocumentPath;`)();
  assert.equal(isSpaDocumentPath('/communities'), true);
  assert.equal(isSpaDocumentPath('/'), true);
  assert.equal(isSpaDocumentPath('/communities/'), false);
  assert.equal(isSpaDocumentPath('/communities/anything'), false);
  assert.equal(isSpaDocumentPath('/community'), false);
});

test('its look: every --gc- token used is declared for light and for dark, and the walk-through keeps its own palette', () => {
  const css = read('public/css/app.css');
  const light = css.match(/html:root #auth-landing-screen\[data-guest-h\] \[data-guest-groups\] \{[^}]*\}/);
  const dark = css.match(/html:root\.dark #auth-landing-screen\[data-guest-h\] \[data-guest-groups\] \{[^}]*\}/);
  assert.ok(light && dark);
  const used = new Set([...css.matchAll(/var\((--gc-[a-z-]+)\)/g)].map((m) => m[1]));
  assert.ok(used.size > 10);
  for (const name of used) {
    if (name === '--gc-tint') continue; // the component's own, per kind
    assert.ok(light[0].includes(`${name}:`), `${name} light`);
    assert.ok(dark[0].includes(`${name}:`), `${name} dark`);
  }
  // A dark value is a --dark-* ink, a translucent cream, or a dark fill: never a bright literal.
  assert.doesNotMatch(dark[0], /#(?:fff|ffffff|fffeea|ffee6f)\b/i);
  // THE WALK-THROUGH IS A PICTURE OF THE APP: one palette, which no dark rule moves.
  assert.match(css, /#auth-landing-screen \.hr-demo \{\s+--ink: #14161a;/);
  assert.doesNotMatch(css, /\.dark [^{]*\.(?:hr|hx|sc)-[a-z]/);
  // The old B3 look's bands are gone with it.
  assert.doesNotMatch(css, /\.site-stars|\.wg-item|\.gr-photo/);
});

test('its pictures: each one drawn is shipped, each one shipped is drawn, and the README says where it came from', () => {
  const src = read(PAGE);
  const css = read('public/css/app.css');
  const readme = read('public/brand/README.md');
  for (const dir of ['groups', 'communities']) {
    const shipped = fs.readdirSync(path.join(ROOT, 'public/brand', dir)).sort();
    const drawn = new Set([...css.matchAll(new RegExp(`url\\('\\/brand\\/${dir}\\/([a-z0-9-]+\\.webp)'\\)`, 'g'))].map((m) => m[1]));
    if (dir === 'communities') for (const m of src.matchAll(/photo: '([a-z]+)'/g)) drawn.add(`${m[1]}.webp`);
    assert.deepEqual([...drawn].sort(), shipped, `${dir}: drawn and shipped`);
    for (const file of shipped) assert.ok(readme.includes(`${dir}/${file}`), `${dir}/${file} is in the README`);
    const bytes = shipped.reduce((sum, file) => sum + fs.statSync(path.join(ROOT, 'public/brand', dir, file)).size, 0);
    assert.ok(bytes < 260 * 1024, `${dir}: ${bytes} bytes of pictures`);
  }
});
