'use strict';

// The app chip's sheet is the APP's menu, and About is its second pane
// (#2718).
//
// What this file exists to pin is the seam rather than the rows: a pane that
// can open empty, a pane that does not reset when the sheet closes, and a
// "back" that is really a second sheet are each the kind of defect that looks
// right in a diff and is obvious the first time somebody uses it.

const test = require('node:test');
const assert = require('node:assert/strict');
const { message } = require('./lib/platform-i18n');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SHEET = read('frontend/src/features/app-context/app-context-sheet.tsx');
const CONTROLLER = read('frontend/src/features/app-context/app-context-controller.js');

// ONE bundle for the component and the store it reads: render-tsx bundles
// each entry separately, so a store imported on its own is a second copy and
// setting it changes nothing the component can see.
const ui = loadTsx('tests/fixtures/about-pane-api.ts');

const render = (patch) => {
  const before = { ...ui.improveStore.get() };
  ui.improveStore.set({ ...before, ...patch });
  try {
    return renderToHtml(createElement(ui.AboutPane, { label: patch.name || 'Notes' }));
  } finally {
    ui.improveStore.set(before);
  }
};

test('About never opens empty', () => {
  // Every other line in it is conditional — a description the manifest may
  // not have, a repository, a share the platform may not allow yet, a version
  // it may never have deployed, a home screen the device may not have — and
  // all of them are absent at once often enough that a pane without an
  // unconditional line would regularly open blank. A row that sometimes leads
  // nowhere is the one thing a menu row must not be. The name and Add are
  // always there; the address no longer stands in for a missing tagline
  // (#4218), and the build line that was the other constant is gone, from
  // every pane.
  const bare = render({ target: 'app', name: 'Notes', slug: 'notes-ab12', repoUrl: null, canShare: false, version: null });
  assert.match(bare, /id="app-about-identity"/);
  assert.match(bare, />Notes</, 'the app is named');
  assert.match(bare, /id="app-about-add"/, 'and what you can do with it is there');
  assert.doesNotMatch(bare, /app-about-note|app-about-how/, 'no line about how it is built');
  assert.doesNotMatch(bare, /\/app\/notes-ab12</, 'without its address under the name');
});

test('each fact appears only when there is one', () => {
  const bare = render({ target: 'app', name: 'Notes', slug: 'notes-ab12', repoUrl: null, canShare: false, version: null });
  assert.doesNotMatch(bare, /improve-row-github/, 'no repository, no row');
  assert.doesNotMatch(bare, /improve-row-share/, 'no share, no row');
  assert.doesNotMatch(bare, /app-about-version/, 'no version, no row');

  const full = render({
    target: 'app', name: 'Notes', slug: 'notes-ab12',
    repoUrl: 'https://github.com/example/notes', canShare: true, version: '14',
  });
  assert.match(full, /id="improve-row-github"[\s\S]{0,200}href="https:\/\/github\.com\/example\/notes"/);
  assert.match(full, /target="_blank"/, 'the repository opens away from the shell');
  // The row says what the code is: every repository is public on GitHub
  // (services/github.js createRepo), whoever the project lets open it.
  assert.match(full, /id="improve-row-github"[^>]*>[\s\S]*?>Code<\/span><span class="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">Public on GitHub<\/span><svg [^>]*data-external-mark=""[\s\S]*?<\/svg><span class="sr-only">\(opens outside Homeroom\)<\/span><\/a>/,
    'Code, with Public on GitHub muted, then the mark of a link that leaves Homeroom (#5927)');
  assert.doesNotMatch(full, /View on GitHub/);
  assert.doesNotMatch(full, /improve-row-share/, 'no Share, even with an address: Invite brings people in');
  // The version is a plain row at the foot of More (#4218), not the pill
  // beside the builders' avatars it was: a newcomer reads the top first.
  assert.match(full, /id="app-about-more"[\s\S]*?id="app-about-version"[^>]*>App version: 14</,
    'the version is a plain row under More');
  // Code is the last row, under Remix, and only the version follows it.
  assert.ok(full.indexOf('id="improve-row-github"') < full.indexOf('id="app-about-version"'),
    'the version stays at the foot');
});

test('two panes of ONE sheet, not two sheets', () => {
  // The kit cannot present a sheet while it is still dismissing another —
  // the ordering the wallet row already worked around — and About is where
  // the menu GOES rather than something that opens over it.
  // The invite pane is a third, on the same terms (./invite-pane.tsx).
  assert.match(SHEET, /view === 'about' \? <AboutPane label=\{appLabel\} unnamed=\{!appName\} \/> : view === 'invite' \? \(\s*<InvitePane slug=\{slug \|\| null\} label=\{appLabel\} unnamed=\{!appName\} titled=\{false\} \/>\s*\) : \(/,
    'the pane replaces the rows inside the same scroller');
  assert.match(SHEET, /id="app-about-back"/, 'and the label row becomes the way back');
  // The platform's back disc, at a 44pt hit box (#4218).
  assert.match(SHEET, /id="app-about-back"[\s\S]{0,200}className=\{BACK_DISC\}/);
  assert.match(SHEET, /const BACK_DISC = '[^']*w-9 h-9 rounded-full'[\s\S]{0,200}un-touch-target';/);
  // The label row's own text is the pane switch's other half: the menu names
  // the app, and a second pane (About, Invite) has only the back disc, as
  // each opens on its own title naming the app.
  assert.match(SHEET, /\{view !== 'menu' \? \(/, 'one row, two states');
  const backAt = SHEET.indexOf("{view !== 'menu' ? (");
  const backRow = SHEET.slice(backAt, SHEET.indexOf(') : (', backAt));
  assert.match(backRow, /id="app-about-back"/);
  assert.doesNotMatch(backRow, /\{appLabel\}/, 'no name beside the back disc');
  // Back is one step back: to About for an invite pane opened from it.
  assert.match(SHEET, /onClick=\{\(\) => AppContext\.goBack\(\)\}/);
  assert.match(CONTROLLER, /goBack\(\) \{\s*const \{ view, back \} = appContextStore\.get\(\);\s*appContextStore\.set\(\{ view: view === 'invite' && back === 'about' \? 'about' : 'menu', back: 'menu' \}\);/);
  // What used to be tested here — that Create New and the app strip belonged
  // to the MENU pane rather than to About — is gone with both of them
  // (#2718 review). About was never the reason: a rail of other apps at the
  // top of a sheet about ONE app was an invitation to leave it, and that is
  // just as true of the menu pane.
  assert.ok(!SHEET.includes('id="apps-switcher-create"'), 'no Create entry');
  assert.ok(!SHEET.includes('id="apps-switcher-list"'), 'no app strip');
});

test('closing resets the pane, by any route', () => {
  // A SUBSCRIPTION rather than a wrapper around close(): the kit's own
  // dismissal — a swipe, a tap on its backdrop — publishes `open: false`
  // without passing through the controller at all, and a sheet that reopens
  // on the pane you left is a sheet that ignores what you asked for.
  assert.match(CONTROLLER, /appContextStore\.subscribe\(\(\) => \{/);
  // …and what marked the opening as a link's (#7881, tests/suggest-link.test.js).
  assert.match(CONTROLLER, /if \(wasOpen && !open\) appContextStore\.set\(\{ view: 'menu', back: 'menu', byLink: false \}\);/);
  assert.doesNotMatch(CONTROLLER, /AppContext\.close = /,
    'close() is not wrapped — that would miss the kit\'s own dismissal');
});

test('the menu row that opens it is a button, and says so', () => {
  // There is no address to open in a new tab, because the pane is this sheet
  // in another state — which is exactly why every OTHER row here is an
  // anchor and this one is not.
  const at = SHEET.indexOf('id="app-menu-row-about"');
  assert.ok(at > 0);
  const row = SHEET.slice(SHEET.lastIndexOf('<', at), SHEET.indexOf('</button>', at));
  assert.match(row, /type="button"/);
  assert.match(row, /AppContext\.showAbout\(\)/);
  assert.match(row, /w-full/, 'and fills the sheet, so its chevron sits at the edge');
});

test('the Workshop row says what it owes you, and stays silent when it cannot', () => {
  // The design study drew "2 to vote" here. It is the one thing on this menu
  // that REPORTS rather than navigates, which the sheet's own header calls
  // the decay signal — and it earns the exception the way the row does: it is
  // a property of the destination, like a folder saying how many files are in
  // it. A row that sends you to a queue and will not say whether the queue is
  // empty makes you go and look.
  // IT RIDES THE "Go to workshop" ROW (#2761). It spent a round on the App |
  // Workshop strip's Workshop segment; the strip retired to a plain row, and
  // the figure came with it. The number is a count badge and the words are
  // its accessible name.
  const sheet = read('frontend/src/features/app-context/app-context-sheet.tsx');
  assert.match(sheet, /id="app-menu-row-workshop"[\s\S]{0,500}sub=\{owed \?/,
    'the badge is the Workshop row\'s line under its label (audit D07: beside it, it cut the label)');
  assert.match(sheet, /id="app-menu-workshop-owed"/);
  assert.match(sheet, /aria-label=\{t\(owedLine \? owedLine\.id : 'agent:appContext\.row\.toVote', owedLine \? owedLine\.values : \{ count: owed \}\)\}/);
  // Phone review #22: the figure is votes AND Homeroom bot's questions, so it
  // says each in the hub's words ("10 to vote · 7 to answer"); the hub's own
  // count is votes. Without the server's list of what it counts, the old words.
  const { owedWords } = loadTsx('frontend/src/features/app-context/app-context-sheet.tsx');
  const say = (w) => message(w.id, w.values);
  const keys = (votes, questions) => [...Array.from({ length: votes }, (_, i) => `proposal:${i + 1}@0`), ...Array.from({ length: questions }, (_, i) => `question:${i + 1}`)];
  assert.equal(say(owedWords('garden', 17, keys(10, 7))), '10 to vote · 7 to answer');
  assert.equal(say(owedWords('garden', 3, keys(3, 0))), '3 to vote');
  assert.equal(say(owedWords('garden', 2, keys(0, 2))), '2 to answer');
  assert.equal(say(owedWords('garden', 9, keys(10, 2))), '7 to vote · 2 to answer', 'votes swiped past come off the votes');
  assert.equal(owedWords('garden', 4, null), null, 'no list: the one figure keeps its words');
  // #5927 item 3: "3 to vote" did not say what was voted on, and read like a
  // notification. It says it in words.
  assert.equal(message('agent:appContext.row.toVote', { count: 3 }), '3 decisions waiting on you');
  assert.equal(message('agent:appContext.row.toVote', { count: 1 }), '1 decision waiting on you');

  // ONE SOURCE, TWO READERS: /api/workshop/counts is the Workshop tab's own
  // endpoint, so this is the same figure that screen shows on the same app's
  // row rather than a second count computed a second way.
  assert.match(sheet, /fetch\(`\/api\/workshop\/counts\$\{demo\}`\)/);
  const at = sheet.indexOf("if (!open || !slug)");
  const effect = sheet.slice(at, sheet.indexOf('}, [open, slug]);', at));
  assert.ok(at > 0, 'it loads on open, keyed to the app in context');

  // FAILURE IS SILENCE. A menu row that works is worth more than a count, so
  // an offline or refused request leaves the row exactly as it was.
  assert.match(effect, /catch \{/);
  assert.match(effect, /typeof n === 'number' && n > 0/,
    'zero is silence too — "0 decisions" is a row shouting that it has nothing');

  // Nothing during render, so the prerender ships no figure and hydration has
  // nothing to correct.
  assert.ok(!read('public/index.html').includes('id="app-menu-workshop-owed"'),
    'a figure read from data is not in a cold document');
});

test('a platform screen is named by the bar, and says it once', () => {
  // The two screens spent a round disagreeing about what a title is —
  // Messages at 28px, the Workshop wearing the grouped list's 15px muted
  // SECTION LABEL — and were made to agree at 28px. They agree on something
  // simpler now (#2718 review): they do not say it at all. The bar above was
  // already reading "Messages" over an <h2> reading Messages, and Workshop
  // over an <h1> reading Workshop — the same word twice, an inch apart, on
  // every visit. The bar is the title, which is what it is for on every
  // other screen in the shell.
  //
  // HOME REACHED THIS FIRST and for the same reason, which is why it was
  // never a caller: the bar carries the Homeroom wordmark, and a screen
  // called Home under a wordmark is the same word twice.
  const workshop = read('frontend/src/features/workshop/index.tsx');
  const messages = read('frontend/src/features/messages/index.tsx');
  const home = read('frontend/src/features/home/home.js');
  for (const [name, src] of [['Workshop', workshop], ['Messages', messages], ['Home', home]]) {
    assert.ok(!src.includes('platform-screen-title'), `${name} does not title itself`);
  }
  assert.ok(!workshop.includes('<SectionHeader>Workshop</SectionHeader>'),
    'and certainly not with a muted section label');
  // 10 Dec 2026 (MESSAGES IS THE WORKSHOP'S CARD): from 768px the bar is
  // version H's sky band with the wordmark alone, so Messages names itself
  // once, in its panel's title line, as the Workshop's List does. On a phone
  // the bar still says "Messages", and the title line is not drawn there.
  assert.match(messages, /<h2 className="messages-list-title">\{t\('messages:inbox\.title'\)\}<\/h2>/);
  const css = read('public/css/app.css');
  const phone = css.slice(css.indexOf('/* ── A PHONE: NO CARD ── */'), css.indexOf('/* ── END MESSAGES IS THE WORKSHOP\'S CARD ── */'));
  assert.match(phone, /> \.messages-list-pane > \.messages-list-head \{ display: none; \}/, 'a phone\'s bar names it');
  // What each screen DOES say is the thing the bar cannot. Messages: what
  // its rows are. The Workshop says which workshop with a scope
  // chip: #2759 took it off while the screen was only the list of your apps,
  // and #3051 brought it back as "All apps" over the list it scopes, with
  // the votes owed across it as one Needs you row. One Home (#6361) left
  // only the feed on the page, under the bar's "Needs you".
  assert.doesNotMatch(workshop, /AllAppsScope/,
    'the all-apps screen\'s "All" is the bar\'s own title now (#852), not a chip under it');
  assert.match(workshop, /<div data-workshop-pane="needs">/);
  // Messages says which of its rows wait to be read: Unread, then Earlier
  // (10 Dec 2026; one People heading from 16 Oct 2026).
  assert.match(messages, /<SectionHead section="unread" count=\{foundUnread\.length\} \/>/);
  assert.match(messages, /<SectionHead section="earlier" \/>/);
});

test('the desktop rail un-centres the header title', () => {
  // use-header-layout.ts centres on the room it measures, and on a 1280px
  // desktop with an empty left group there is room for anything — so the
  // wordmark landed in the middle of the window, floating over the content
  // column with the rail's 224px to its left. What the hook centres against
  // is the WINDOW, and the window stopped being the content area the moment a
  // rail took a fifth of it.
  const css = read('public/css/app.css');
  const at = css.indexOf('NOT WHILE THE DESKTOP RAIL IS UP');
  assert.ok(at > 0, 'the rule states its reason');
  const block = css.slice(at, css.indexOf('}', css.indexOf('text-align: start;', at)));
  // From 640px since the overnight audit's U03: the band between, where only
  // the iPhone Duo held upright lives, was the one place a title centred.
  assert.match(block, /@media \(min-width: 640px\)/);
  // IT IS NOT KEYED OFF THE RAIL ANY MORE (#2718 review). That left exactly
  // one live case for centring — a desktop window with no rail, which is a
  // running app — so an app's name floated mid-bar while every platform
  // screen's sat left: the two states of one bar disagreeing about where a
  // title goes, on the one navigation where they alternate.
  assert.match(block, /\n  #header-title\.is-centered \{/,
    'every desktop title is in flow, whatever is beside it');
  assert.doesNotMatch(block, /body:has\(#platform-tabs/,
    'the rail is no longer what decides it');
  assert.match(block, /position: static;/);
  assert.match(block, /text-align: start;/, 'left-aligned in English, the start edge in Arabic');
  // Expressed in CSS rather than in the hook: "is there room" is a
  // measurement, "is there a rail" is a layout fact the stylesheet knows, and
  // a media query cannot get out of step with the one that draws the rail.
  const hook = read('frontend/src/features/header/use-header-layout.ts');
  assert.ok(!hook.includes('platform-tabs'), 'the hook still only measures');
});
