// The one-shot Suggest link (#7881):
//
//   /?do=suggest&path=<inner path, URL-encoded>#app/<slug>
//
// opens the app inside Homeroom, under the header, on that page of its own,
// with the app's menu up so "Suggest an improvement" is the person's next
// tap. It is modelled on `?report=app` (tests/app-footer-links.test.js), and
// it only OPENS things: nothing is sent, filed or captured by the link.
//
// Three files hold it, and this suite runs each:
//   * the router (public/js/app.js `_holdDoLink`, `_takeHeldDoLink`,
//     restoreFromHash) reads `do` and `path` on the first pass that sees
//     them, signed in or not, takes both off the address at once, holds the
//     link through a sign-in, and starts the App tab on the inner path;
//   * the menu's controller (frontend/src/features/app-context/
//     app-context-controller.js `openFromLink`) opens the menu marked
//     `byLink`, for the app in context only;
//   * the menu (app-context-sheet.tsx) does not draw comment mode's picture
//     of the page for a menu a link opened, until the person presses
//     something in it.
// Waiting for the app to be on screen is the launch's own lifecycle, so that
// half is in tests/app-launch.test.js.
//
// Run with: node --test tests/suggest-link.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { legacyScript } = require('./lib/legacy-script');
const { runModules, makeStoreStub } = require('./helpers/bundle-module');
const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const APP_SRC = read('public/js/app.js');
const APP_VIEW_SRC = read('public/js/app-view.js');
const AUTH_SRC = read('public/js/auth-screens.js');
const CONTROLLER = read('frontend/src/features/app-context/app-context-controller.js');
const SHEET = read('frontend/src/features/app-context/app-context-sheet.tsx');

// ── the router ───────────────────────────────────────────────────────────

/**
 * The real public/js/app.js over a fake address bar, as
 * tests/clean-app-paths.test.js loads it. `AppView` records what the router
 * hands it: the inner path as the launch reads it (beginLaunch), and the
 * link it holds for the open.
 */
function loadApp({
  pathname = '/', search = '', hash = '', user = { id: 7, username: 'evan' }, authScreens = null,
  // The real public/js/auth-screens.js, loaded before app.js as the shell does.
  realAuth = false,
  // The tab's sessionStorage: handed from one load to the next, it is a
  // reload. Without one the link is held in the document alone.
  storage = null,
  // /api/auth/me's answer, for AuthScreens.finishLogin.
  me = null,
  now = () => Date.now(),
} = {}) {
  const origin = 'https://homeroom.test';
  const location = { origin, pathname, search, hash };
  const applyUrl = (value) => {
    const next = new URL(value, `${origin}${location.pathname}${location.search}${location.hash}`);
    location.pathname = next.pathname;
    location.search = next.search;
    location.hash = next.hash;
  };
  Object.defineProperty(location, 'href', {
    get() { return `${origin}${location.pathname}${location.search}${location.hash}`; },
    set(value) { applyUrl(value); },
  });
  const calls = [];
  const history = {
    state: { kept: true },
    pushState(_state, _title, value) { calls.push(['push', value]); applyUrl(value); },
    replaceState(state, _title, value) { calls.push(['replace', value, state]); applyUrl(value); },
  };
  const element = {
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {}, removeAttribute() {}, appendChild() {},
  };
  const document = {
    visibilityState: 'visible',
    title: '',
    addEventListener() {},
    getElementById() { return element; },
    querySelector() { return null; },
    createElement() { return { ...element }; },
    head: element,
  };
  const AppView = {
    appData: null,
    pendingInnerPath: null,
    // The Suggest link as App.navigateToApp starts it (the real
    // AppView._startSuggestLink, which tests/app-launch.test.js runs with the
    // real launch): `{ slug, innerPath }`, or null for an ordinary navigation.
    _started: null,
    _startSuggestLink(slug, link) {
      calls.push(['start', link ? link.innerPath : undefined]);
      AppView._started = link ? { slug, innerPath: link.innerPath } : null;
    },
    _settleSuggestLink() {},
    _dropSuggestLink() { AppView._started = null; },
    launchRecordFor() { return null; },
    // The inner page the launch would build its frame on.
    beginLaunch() {
      calls.push(['launch', AppView.pendingInnerPath || (AppView._started ? AppView._started.innerPath : null)]);
      return true;
    },
    open() { calls.push(['open']); return new Promise(() => {}); },
    close() { calls.push(['close']); AppView.pendingInnerPath = null; AppView._started = null; },
    _getViewMode() { return 'kanban'; },
  };
  const window = { location, history, addEventListener() {}, AppView };
  if (authScreens) window.AuthScreens = authScreens;
  class FakeDate extends Date {
    static now() { return now(); }
  }
  const context = vm.createContext({
    window, document, location, history, AppView,
    ...(authScreens ? { AuthScreens: authScreens } : {}),
    ...(storage ? { sessionStorage: storage } : {}),
    Home: { load() { calls.push(['home']); } },
    PlatformUI: { transition(fn) { fn(); }, pullToRefresh() {} },
    URL, URLSearchParams, AbortController, Date: FakeDate,
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    navigator: {}, console, clearTimeout,
    // Unref'd: finishLogin's 12 s session-check timer must not hold the run
    // open in the test whose page "reloads" and never returns.
    setTimeout: (fn, ms, ...args) => { const t = setTimeout(fn, ms, ...args); t.unref?.(); return t; },
    fetch: async () => (me ? { ok: true, status: 200, json: async () => ({ user: me }) } : { ok: false }),
  });
  if (realAuth) {
    // Its own `window` is the context's (it reads window.App, window.PlatformUI).
    Object.assign(window, { PlatformUI: context.PlatformUI, document });
    legacyScript(AUTH_SRC).runInContext(context);
    context.AuthScreens = window.AuthScreens;
  }
  legacyScript(APP_SRC).runInContext(context);
  const App = window.App;
  App._departingScreen = () => element;
  App._setScreenVisible = () => {};
  App._showOnlyScreen = () => {};
  App._ensureHomeVisible = () => {};
  App.setHeaderTitle = () => {};
  App.ImproveStatus = { setAppOpen() {}, setPendingApp() {} };
  App.user = user;
  const address = () => `${location.pathname}${location.search}${location.hash}`;
  const held = () => (AppView._started ? { ...AppView._started } : null);
  return { App, AppView, calls, location, history, address, held, windowAuth: () => window.AuthScreens };
}

const launches = (calls) => calls.filter(([kind]) => kind === 'launch').map(([, innerPath]) => innerPath);

test('the link opens the app under the header, on its inner page, and leaves a clean address', () => {
  const r = loadApp({ search: '?do=suggest&path=%2Frecipes%2F12%3Ftab%3Dnotes', hash: '#app/notes-ab12' });
  r.App.restoreFromHash();

  assert.equal(r.address(), '/app/notes-ab12',
    'the ordinary app address: no /full, and neither parameter');
  assert.equal(r.App.chromeless, false, 'Homeroom\'s header stays');
  assert.equal(r.App.currentApp, 'notes-ab12');
  assert.equal(r.App.currentTab, 'app');
  assert.deepEqual(launches(r.calls), ['/recipes/12?tab=notes'],
    'the frame is launched on the inner page, the first time');
  assert.equal(r.AppView.pendingInnerPath, null,
    'the chromeless route\'s stash is not what carries it');
  assert.deepEqual(r.held(), { slug: 'notes-ab12', innerPath: '/recipes/12?tab=notes' },
    'the navigation starts the link: the page, and the menu it is owed');
  const order = r.calls.map(([kind]) => kind).filter((kind) => ['start', 'launch', 'open'].includes(kind));
  assert.deepEqual(order, ['start', 'launch', 'open'], 'started before the launch, which is before the open');
});

test('`do` and `path` come off as they are read, before the route does anything else', () => {
  const r = loadApp({ search: '?token=a%20b&do=suggest&path=%2Fweek%2F3&lang=fr', hash: '#app/notes-ab12' });
  r.App.restoreFromHash();
  const replaces = r.calls.filter(([kind]) => kind === 'replace');
  assert.deepEqual(replaces[0], ['replace', '/?token=a%20b&lang=fr#app/notes-ab12', { kept: true }],
    'first, in place, with the entry\'s own state and every other parameter byte for byte');
  assert.ok(r.calls.indexOf(replaces[0]) < r.calls.findIndex(([kind]) => kind === 'open'),
    'before the app is opened');
  assert.equal(r.address(), '/app/notes-ab12?token=a%20b&lang=fr');
  // A reload, or Back onto this entry, is the plain app.
  const again = loadApp({ pathname: '/app/notes-ab12', search: '?token=a%20b&lang=fr' });
  again.App.restoreFromHash();
  assert.equal(again.held(), null);
  assert.deepEqual(launches(again.calls), [null]);
});

test('`do` is an allowlist of one: any other value is taken off and ignored', () => {
  for (const value of ['report', 'vote', 'Suggest', 'suggest%20', '']) {
    const r = loadApp({ search: `?do=${value}&path=%2Fweek%2F3`, hash: '#app/notes-ab12' });
    r.App.restoreFromHash();
    assert.equal(r.address(), '/app/notes-ab12', `do=${value}: both parameters are gone`);
    assert.equal(r.held(), null, `do=${value}: no menu`);
    assert.deepEqual(launches(r.calls), [null], `do=${value}: the app opens at its root, as any app link does`);
  }
});

test('a path that is not a safe inner path falls back to the app\'s root', () => {
  const bad = [
    'https%3A%2F%2Fevil.example%2F', '%2F%2Fevil.example%2Fx', 'recipes', '%2Fa%20b', '%2Fa%5Cb',
    '%2F%3Cscript%3E', `%2F${'a'.repeat(600)}`, '',
  ];
  for (const value of bad) {
    const r = loadApp({ search: `?do=suggest&path=${value}`, hash: '#app/notes-ab12' });
    r.App.restoreFromHash();
    assert.equal(r.address(), '/app/notes-ab12');
    assert.deepEqual(launches(r.calls), [null], `path=${value.slice(0, 30)}: the root`);
    assert.deepEqual(r.held(), { slug: 'notes-ab12', innerPath: null }, 'the menu still opens');
  }
  // No `path` at all is the root too.
  const none = loadApp({ search: '?do=suggest', hash: '#app/notes-ab12' });
  none.App.restoreFromHash();
  assert.deepEqual(none.held(), { slug: 'notes-ab12', innerPath: null });
  // The validator is the chromeless route's own (#743).
  assert.match(APP_SRC, /innerPath: App\._validateInnerPath\(params\.get\('path'\) \|\| ''\),/);
});

test('the clean form of the address is read the same way', () => {
  const r = loadApp({ pathname: '/app/notes-ab12', search: '?do=suggest&path=%2Fweek%2F3' });
  r.App.restoreFromHash();
  assert.equal(r.address(), '/app/notes-ab12');
  assert.deepEqual(r.held(), { slug: 'notes-ab12', innerPath: '/week/3' });
  assert.deepEqual(launches(r.calls), ['/week/3']);
});

test('an ordinary app address is unchanged: `path` alone starts nothing', () => {
  const plain = loadApp({ search: '?path=%2Fweek%2F3', hash: '#app/notes-ab12' });
  plain.App.restoreFromHash();
  assert.deepEqual(launches(plain.calls), [null], 'the inner path is the chromeless route\'s, as before');
  assert.equal(plain.held(), null);
  assert.equal(plain.address(), '/app/notes-ab12');

  const full = loadApp({ pathname: '/app/notes-ab12/full', search: '?path=%2Fweek%2F3' });
  full.App.restoreFromHash();
  assert.equal(full.App.chromeless, true);
  assert.equal(full.AppView.pendingInnerPath, '/week/3', 'and the chromeless route still honours its own');
  assert.equal(full.address(), '/app/notes-ab12/full?path=%2Fweek%2F3');
  assert.equal(full.held(), null);
});

test('only an app\'s App tab uses the link; every other route still takes it off', () => {
  // The chromeless route: no header there for the menu to hang from.
  const full = loadApp({ search: '?do=suggest&path=%2Fweek%2F3', hash: '#app/notes-ab12/full' });
  full.App.restoreFromHash();
  assert.equal(full.held(), null);
  assert.equal(full.AppView.pendingInnerPath, null);
  assert.doesNotMatch(full.address(), /[?&](?:do|path)=/);

  // …and its clean form, where `path` is the chromeless route's own (#743):
  // only `do` comes off, whatever its value, and the route is as it was.
  for (const value of ['suggest', 'vote']) {
    const fullPath = loadApp({ pathname: '/app/notes-ab12/full', search: `?do=${value}&path=%2Fweek%2F3` });
    fullPath.App.restoreFromHash();
    assert.equal(fullPath.address(), '/app/notes-ab12/full?path=%2Fweek%2F3', `do=${value}`);
    assert.equal(fullPath.App.chromeless, true);
    assert.equal(fullPath.held(), null, 'no menu on a route with no header');
    assert.equal(fullPath.AppView.pendingInnerPath, '/week/3', 'the chromeless link still opens its page');
  }

  // The project's Workshop.
  const workshop = loadApp({ search: '?do=suggest&path=%2Fweek%2F3', hash: '#app/notes-ab12/workshop' });
  workshop.App.restoreFromHash();
  assert.equal(workshop.held(), null);
  assert.equal(workshop.AppView.pendingInnerPath, null);
  assert.equal(workshop.address(), '/app/notes-ab12/workshop');

  // Home: nothing to open, and nothing left for a later address write to carry
  // (App._routeSearch keeps the query).
  const home = loadApp({ search: '?do=suggest&path=%2Fweek%2F3&lang=fr' });
  home.App.restoreFromHash();
  assert.equal(home.address(), '/?lang=fr');
  assert.equal(home.held(), null);
  assert.equal(home.App._appUrl('notes-ab12', 'app'), '/app/notes-ab12?lang=fr');
});

test('an app already on screen stays where the person has it', () => {
  const r = loadApp({ search: '?do=suggest&path=%2Fweek%2F3', hash: '#app/notes-ab12' });
  r.App.currentApp = 'notes-ab12';
  r.App.currentTab = 'app';
  r.App.switchTab = () => { r.calls.push(['switch']); };
  r.App.restoreFromHash();
  assert.equal(r.address(), '/app/notes-ab12', 'the parameters still go');
  assert.equal(r.held(), null);
  assert.equal(r.AppView.pendingInnerPath, null, 'no inner path is left for a later render to send its frame to');
  assert.deepEqual(r.calls.filter(([kind]) => ['open', 'switch', 'start', 'launch'].includes(kind)), []);
  assert.equal(r.App._heldDoLink(), null, 'and the link is spent');
});

test('opened from another app, the link is started after that app is closed and before this one is launched', () => {
  const r = loadApp({ search: '?do=suggest&path=%2Fweek%2F3', hash: '#app/notes-ab12' });
  r.App.currentApp = 'other-cd34';
  r.App.currentTab = 'app';
  r.AppView._started = { slug: 'other-cd34', innerPath: '/old' };
  r.App.restoreFromHash();
  const order = r.calls.map(([kind]) => kind).filter((kind) => ['close', 'start', 'launch'].includes(kind));
  assert.deepEqual(order, ['close', 'start', 'launch'],
    'close() drops the last app\'s state first; the launch then builds on the link\'s page');
  assert.deepEqual(launches(r.calls), ['/week/3']);
  assert.deepEqual(r.held(), { slug: 'notes-ab12', innerPath: '/week/3' });
});

test('every other navigation into an app ends an earlier link\'s menu', () => {
  const r = loadApp({ hash: '#app/notes-ab12' });
  r.AppView._started = { slug: 'notes-ab12', innerPath: null };
  r.App.restoreFromHash();
  assert.deepEqual(r.calls.find(([kind]) => kind === 'start'), ['start', undefined]);
  assert.equal(r.held(), null);
});

test('`?report=app` beside it makes the address a report link: nothing of the Suggest link is held', () => {
  const r = loadApp({ search: '?report=app&do=suggest&path=%2Fweek%2F3', hash: '#app/notes-ab12' });
  r.App.restoreFromHash();
  assert.deepEqual(r.calls[0], ['replace', '/?report=app#app/notes-ab12', { kept: true }],
    '`do` and its `path` come off; the report link stays for its own reader (AppView._openReportFromLink)');
  assert.equal(r.held(), null);
  assert.deepEqual(launches(r.calls), [null], 'the app\'s root');
  assert.equal(r.App._heldDoLink(), null);
});

test('an address that cannot be rewritten is not acted on', () => {
  const r = loadApp({ search: '?do=suggest&path=%2Fweek%2F3', hash: '#app/notes-ab12' });
  const write = r.history.replaceState;
  let refused = 0;
  r.history.replaceState = (...args) => {
    if (refused === 0) { refused += 1; throw new Error('SecurityError'); }
    return write(...args);
  };
  r.App.restoreFromHash();
  assert.equal(refused, 1);
  assert.equal(r.held(), null, 'the link is still on the address, so a reload would read it again: no menu');
  assert.deepEqual(launches(r.calls), [null], 'and the app opens at its root');
  assert.equal(r.App._heldDoLink(), null, 'nothing is held either');

  // With a link held from before it: that one is not acted on either.
  const storage = tabStorage();
  const earlier = loadApp({ search: '?do=suggest&path=%2Fold', hash: '#app/notes-ab12', storage, user: null });
  earlier.App.embeddedPanel = false;
  earlier.App._holdDoLink('app/notes-ab12');
  assert.deepEqual({ ...earlier.App._heldDoLink() }, { slug: 'notes-ab12', innerPath: '/old' });
  earlier.location.search = '?do=suggest&path=%2Fnew';
  earlier.history.replaceState = () => { throw new Error('SecurityError'); };
  earlier.App._holdDoLink('app/notes-ab12');
  assert.equal(earlier.App._heldDoLink(), null, 'neither the new link nor the one held before it');
  assert.equal(storage.getItem('usernode:do-link'), null);
  earlier.App.user = { id: 7, username: 'evan' };
  assert.equal(earlier.App._takeHeldDoLink(), null, 'so the signed-in pass has nothing to take');
});

// ── through a sign-in ────────────────────────────────────────────────────
//
// The address cannot carry the link to the app. Every address the shell
// writes goes through App._routeSearch, which drops `path` (it is the
// chromeless route's); a fragment link is remembered across the sign-in as
// its fragment alone (App._deepLinkTarget, AuthScreens.deepLinkUrl); and the
// landing rewrites the address as its sheet closes. So the first route pass
// reads the link, signed in or not, takes it off the address and holds it.
// These run the real router and the real public/js/auth-screens.js together:
// showSignInFor, deepLinkUrl and finishLogin are the shell's own, and so is
// every address written on the way.

/** One tab's sessionStorage. */
function tabStorage() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

const EVAN = { id: 7, username: 'evan', hasPlatformAccess: true };

/**
 * A visitor with no session opens the link. `enterAuthed` is the one stand-in:
 * the shell's own does a signed-in boot's work (sockets, meters, the header)
 * around the two lines kept here, the user and the route pass.
 */
function visitor({ search = '?do=suggest&path=%2Fx&lang=fr', hash = '#app/notes-ab12', pathname = '/', storage = tabStorage(), clock = { at: 1_000_000 } } = {}) {
  const r = loadApp({ pathname, search, hash, user: null, realAuth: true, storage, me: EVAN, now: () => clock.at });
  r.App.enterAuthed = (user) => { r.App.user = user; r.App.restoreFromHash(); };
  r.App._moveToLiveShell = async () => {};
  r.App.clearSessionSnapshot = () => {};
  r.App.saveSessionSnapshot = () => {};
  return { ...r, auth: r.windowAuth(), storage, clock };
}

test('signed out, the link is read at once, taken off the address and held for the app it named', () => {
  const v = visitor();
  v.App.restoreFromHash();

  assert.deepEqual(v.calls[0], ['replace', '/?lang=fr#app/notes-ab12', { kept: true }],
    'the entry the link came in on is rewritten in place, first: no history entry keeps the link');
  assert.equal(v.address(), '/?lang=fr#app/notes-ab12');
  assert.equal(v.auth._pendingHash, '#app/notes-ab12', 'the normal sign-in, for that app');
  assert.equal(v.auth._deepLinkSignIn, '#app/notes-ab12');
  assert.equal(v.auth._current, 'landing');
  assert.deepEqual(launches(v.calls), [], 'nothing is opened');
  assert.equal(v.held(), null);
  assert.deepEqual(JSON.parse(v.storage.getItem('usernode:do-link')),
    { slug: 'notes-ab12', innerPath: '/x', at: 1_000_000, user: null },
    'held for this tab: the app, the validated inner path, when, and no account\'s yet');
  assert.deepEqual({ ...v.App._heldDoLink() }, { slug: 'notes-ab12', innerPath: '/x' });
});

test('the inner path reaches the app after a sign-in by emailed code', async () => {
  const v = visitor();
  v.App.restoreFromHash();
  // The code is typed in the sheet over the landing; every success there ends
  // in finishLogin, which writes the remembered link back and enters the shell.
  assert.equal(await v.auth.finishLogin(), null);

  assert.equal(v.App.user.id, 7);
  assert.deepEqual(v.calls.filter(([kind]) => kind === 'replace').map(([, url]) => url), [
    '/?lang=fr#app/notes-ab12', // the link, read
    '/?lang=fr#app/notes-ab12', // finishLogin: AuthScreens.deepLinkUrl(_pendingHash)
    '/app/notes-ab12?lang=fr', // the signed-in route's canonical address
  ]);
  assert.equal(v.App.currentApp, 'notes-ab12');
  assert.equal(v.App.chromeless, false);
  assert.deepEqual(launches(v.calls), ['/x'], 'the frame is launched on the link\'s inner page');
  assert.deepEqual(v.held(), { slug: 'notes-ab12', innerPath: '/x' },
    'the action and its path together: the navigation is started with both');
  assert.equal(v.storage.getItem('usernode:do-link'), null, 'taken: nothing is left in the tab');
  assert.equal(v.App._heldDoLink(), null);
});

test('the sign-in sheet closed and opened again: the link is still held', async () => {
  const v = visitor();
  v.App.restoreFromHash();
  // features/auth/landing.tsx closeGate: the story, under its own address.
  v.history.replaceState(v.history.state, '', v.App._rootUrl('#landing'));
  v.App.restoreFromHash();
  assert.equal(v.address(), '/?lang=fr#landing');
  assert.equal(v.auth._pendingHash, '#app/notes-ab12', 'the link stays remembered (landing.tsx)');
  // Get started from the story: the sheet's own addresses, each a route pass.
  for (const step of ['#signup', '#login', '#landing', '#signup']) {
    v.location.hash = step;
    v.App.restoreFromHash();
  }
  assert.deepEqual(launches(v.calls), []);
  assert.match(read('frontend/src/features/auth/landing.tsx'),
    /history\.replaceState\(history\.state, '', legacy\(\)\.App\?\._rootUrl\?\.\('#landing'\) \?\? '\/#landing'\);/,
    'the write this test makes is the landing\'s own');

  assert.equal(await v.auth.finishLogin(), null);
  assert.equal(v.address(), '/app/notes-ab12?lang=fr');
  assert.deepEqual(launches(v.calls), ['/x']);
  assert.deepEqual(v.held(), { slug: 'notes-ab12', innerPath: '/x' });
});

test('a new account: the username step is minutes long, and the shell may reload onto the live build', async () => {
  const v = visitor();
  v.App.restoreFromHash();
  // The account step (the username, sign-in-sheet.tsx) is in the same sheet,
  // before finishLogin. Then the page moves to the live build: the reload
  // lands on the address finishLogin restored, in a new document.
  v.clock.at += 9 * 60 * 1000;
  let reloaded = null;
  v.App._moveToLiveShell = () => { reloaded = v.address(); return new Promise(() => {}); };
  void v.auth.finishLogin();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(reloaded, '/?lang=fr#app/notes-ab12', 'the reload\'s address: no `do`, no `path`');
  assert.deepEqual(launches(v.calls), [], 'this document never entered the shell');

  const next = loadApp({ search: '?lang=fr', hash: '#app/notes-ab12', user: EVAN, storage: v.storage, now: () => v.clock.at });
  next.App.restoreFromHash();
  assert.deepEqual(launches(next.calls), ['/x'], 'held by the tab across the reload');
  assert.deepEqual(next.held(), { slug: 'notes-ab12', innerPath: '/x' });
  assert.equal(next.address(), '/app/notes-ab12?lang=fr');
});

test('the link is used once: a reload or Back opens the plain app', async () => {
  const v = visitor();
  v.App.restoreFromHash();
  await v.auth.finishLogin();
  assert.deepEqual(launches(v.calls), ['/x']);

  // A reload of the address it left.
  const reload = loadApp({ pathname: '/app/notes-ab12', search: '?lang=fr', user: EVAN, storage: v.storage, now: () => v.clock.at });
  reload.App.restoreFromHash();
  assert.deepEqual(launches(reload.calls), [null]);
  assert.equal(reload.held(), null);

  // Back, onto the entry the link came in on: it was rewritten as it was read.
  const back = loadApp({ search: '?lang=fr', hash: '#app/notes-ab12', user: EVAN, storage: v.storage, now: () => v.clock.at });
  back.App.restoreFromHash();
  assert.deepEqual(launches(back.calls), [null]);
  assert.equal(back.held(), null);

  // Home and the app again in the same document: an ordinary open.
  v.location.hash = '#home';
  v.App.restoreFromHash();
  v.App.currentApp = null;
  v.AppView._started = null;
  v.location.hash = '#app/notes-ab12';
  v.App.restoreFromHash();
  assert.equal(v.held(), null);
  assert.deepEqual(launches(v.calls), ['/x', null]);
});

test('the clean form of the link is held through a sign-in the same way', async () => {
  const v = visitor({ pathname: '/app/notes-ab12', search: '?do=suggest&path=%2Fx', hash: '' });
  v.App.restoreFromHash();
  assert.equal(v.address(), '/app/notes-ab12');
  assert.equal(v.auth._pendingHash, '/app/notes-ab12', 'remembered as its path, with nothing of the link in it');
  await v.auth.finishLogin();
  assert.deepEqual(launches(v.calls), ['/x']);
  assert.equal(v.address(), '/app/notes-ab12');
});

test('a held link is for the app it named, for the first signed-in route, and not for ever', async () => {
  // Signed in somewhere else: the first signed-in pass spends it on nothing.
  const other = visitor();
  other.App.restoreFromHash();
  other.location.hash = '#app/other-cd34';
  other.App.restoreFromHash();
  assert.equal(other.auth._pendingHash, '#app/other-cd34', 'the visitor looked at another project and signed in there');
  await other.auth.finishLogin();
  assert.equal(other.App.currentApp, 'other-cd34');
  assert.deepEqual(launches(other.calls), [null], 'that app opens at its root: the path was never its own');
  assert.equal(other.held(), null);
  assert.equal(other.storage.getItem('usernode:do-link'), null, 'and the link is gone');
  other.location.hash = '#app/notes-ab12';
  other.App.restoreFromHash();
  assert.equal(other.held(), null, 'so the app it named opens as any app does afterwards');
  assert.deepEqual(launches(other.calls), [null, null]);

  // Left too long.
  const late = visitor();
  late.App.restoreFromHash();
  late.clock.at += late.App.DO_LINK_TTL_MS;
  await late.auth.finishLogin();
  assert.deepEqual(launches(late.calls), [null]);
  assert.equal(late.held(), null);

  // A newer link replaces the one held; one that is not Suggest drops it.
  const twice = visitor();
  twice.App.restoreFromHash();
  twice.location.search = '?do=suggest&path=%2Fy';
  twice.App.restoreFromHash();
  assert.deepEqual({ ...twice.App._heldDoLink() }, { slug: 'notes-ab12', innerPath: '/y' });
  twice.location.search = '?do=vote&path=%2Fz';
  twice.App.restoreFromHash();
  assert.equal(twice.App._heldDoLink(), null);
  assert.equal(twice.address(), '/#app/notes-ab12');
});

test('a held link goes with the account that saw it: a sign-out, or another account on the tab, ends it', () => {
  const evan = { id: 7, username: 'evan' };
  const other = { id: 8, username: 'someone-else' };
  // Held signed out, then an account the platform has not let in yet signs
  // in: the link waits, as that account's.
  const start = (user = null) => {
    const storage = tabStorage();
    const r = loadApp({ search: '?do=suggest&path=%2Fx', hash: '#app/notes-ab12', storage, user });
    r.App._holdDoLink('app/notes-ab12');
    return { ...r, storage, stored: () => JSON.parse(storage.getItem('usernode:do-link') || 'null') };
  };
  const signIn = (r, user) => { r.App.user = user; r.App._syncViewer(); };

  const waiting = start();
  assert.equal(waiting.stored().user, null, 'nobody\'s yet');
  waiting.App._syncViewer();
  assert.equal(waiting.stored().user, null, 'a signed-out pass (a reload of the sign-in page) leaves it waiting');
  signIn(waiting, evan);
  assert.equal(waiting.stored().user, '7', 'the first account the tab is signed in as takes it for its own');
  signIn(waiting, evan);
  assert.deepEqual({ ...waiting.App._heldDoLink() }, { slug: 'notes-ab12', innerPath: '/x' }, 'and keeps it, pass after pass');

  // That account signs out (Settings and the waiting room both run this sweep).
  waiting.App._dropCachedSession();
  assert.equal(waiting.stored(), null, 'gone from the tab');
  assert.equal(waiting.App._doLink, null, 'and from the document');
  signIn(waiting, other);
  assert.equal(waiting.App._takeHeldDoLink(), null, 'the next account to sign in here is handed nothing');

  // The session ends some other way: the cookie lapsed, and the boot's real
  // "no" runs the same sweep.
  const lapsed = start();
  signIn(lapsed, evan);
  lapsed.App.user = null;
  lapsed.App._dropCachedSession();
  lapsed.App._syncViewer();
  assert.equal(lapsed.stored(), null);

  // A boot the server did not answer (a 500, a timeout) shows the signed-out
  // screen before it tries again. Nobody can read the link meanwhile, and the
  // same account, recovered, still has it; anybody else ends it.
  const hiccup = start();
  signIn(hiccup, evan);
  signIn(hiccup, null);
  assert.equal(hiccup.stored().user, '7', 'kept, as that account\'s');
  assert.equal(hiccup.App._heldDoLink(), null, 'and read by nobody while signed out');
  signIn(hiccup, evan);
  assert.deepEqual({ ...hiccup.App._heldDoLink() }, { slug: 'notes-ab12', innerPath: '/x' }, 'the same account, recovered');
  const stranger = start();
  signIn(stranger, evan);
  signIn(stranger, null);
  signIn(stranger, other);
  assert.equal(stranger.stored(), null, 'another account after the gap ends it');

  // Another account without a sign-out in between (credentials typed over a stale session).
  const swapped = start();
  signIn(swapped, evan);
  signIn(swapped, other);
  assert.equal(swapped.stored(), null);
  assert.equal(swapped.App._takeHeldDoLink(), null);

  // …and after a reload, which only the tab's storage survives.
  const reloaded = start();
  signIn(reloaded, evan);
  const next = loadApp({ hash: '#app/notes-ab12', storage: reloaded.storage, user: other });
  assert.equal(next.App._heldDoLink(), null, 'not readable as another account');
  next.App.restoreFromHash();
  assert.deepEqual(launches(next.calls), [null], 'the app opens for them as any app does');
  assert.equal(next.held(), null);
  const same = loadApp({ hash: '#app/notes-ab12', storage: start(evan).storage, user: evan });
  same.App._syncViewer();
  same.App.restoreFromHash();
  assert.deepEqual(launches(same.calls), ['/x'], 'the same account, reloaded, still has its link');

  // A signed-out boot's sweep (the server answered "no session") is not a
  // sign-out of anybody: the link waiting for a sign-in stays.
  const fresh = start();
  fresh.App._dropCachedSession();
  assert.equal(fresh.stored().user, null);
  // A session whose token merely changed keeps it until the account is known.
  const restored = start(evan);
  assert.equal(restored.stored().user, '7', 'held signed in: that account\'s from the start');
  restored.App._dropCachedSession({ keepUnsent: true });
  assert.notEqual(restored.stored(), null);
  signIn(restored, other);
  assert.equal(restored.stored(), null);
});

test('what the tab holds is read back through the same checks', () => {
  const held = (value, at = 1_000_000) => {
    const storage = tabStorage();
    storage.setItem('usernode:do-link', typeof value === 'string' ? value : JSON.stringify(value));
    const r = loadApp({ hash: '#app/notes-ab12', storage, now: () => at });
    r.App.restoreFromHash();
    return { r, storage };
  };
  const bad = held({ slug: 'notes-ab12', innerPath: 'https://evil.example/', at: 1_000_000 });
  assert.deepEqual(launches(bad.r.calls), [null], 'an inner path that is not one is the root');
  assert.deepEqual(bad.r.held(), { slug: 'notes-ab12', innerPath: null });
  for (const value of ['{', 'null', '7', { slug: '', innerPath: '/x', at: 1_000_000 }, { innerPath: '/x', at: 1_000_000 },
    { slug: 'notes-ab12', innerPath: '/x' }, { slug: 'notes-ab12', innerPath: '/x', at: 2_000_000 }]) {
    const { r, storage } = held(value);
    assert.equal(r.held(), null, `${JSON.stringify(value)}: not a held link`);
    assert.deepEqual(launches(r.calls), [null]);
    assert.equal(storage.getItem('usernode:do-link'), null, 'and it is cleared');
  }
});

test('with no sessionStorage the link is still held, in the document', async () => {
  const r = loadApp({ search: '?do=suggest&path=%2Fx', hash: '#app/notes-ab12', user: null, realAuth: true, me: EVAN });
  r.App.enterAuthed = (user) => { r.App.user = user; r.App.restoreFromHash(); };
  r.App._moveToLiveShell = async () => {};
  r.App.clearSessionSnapshot = () => {};
  r.App.saveSessionSnapshot = () => {};
  r.App.restoreFromHash();
  assert.equal(r.address(), '/#app/notes-ab12');
  await r.windowAuth().finishLogin();
  assert.deepEqual(launches(r.calls), ['/x']);
});

test('an account still waiting keeps the link held: it is taken only by a pass that routes signed in', () => {
  const storage = tabStorage();
  const r = loadApp({
    search: '?do=suggest&path=%2Fx', hash: '#app/notes-ab12', realAuth: true, storage,
    user: { id: 7, username: 'evan', hasPlatformAccess: false },
  });
  r.App.restoreFromHash();
  assert.deepEqual(r.calls[0], ['replace', '/#app/notes-ab12', { kept: true }], 'off the address all the same');
  assert.deepEqual(launches(r.calls), [], 'the waiting room\'s pages, not the app');
  assert.deepEqual({ ...r.App._heldDoLink() }, { slug: 'notes-ab12', innerPath: '/x' });
  r.App.restoreFromHash();
  assert.notEqual(r.App._heldDoLink(), null, 'a second pass there does not spend it');

  // The side panel's document runs no app: it takes the parameters off, and
  // neither holds a link nor spends the one the top window holds.
  const panel = loadApp({ search: '?do=suggest&path=%2Fx', hash: '#app/notes-ab12', storage });
  panel.App.embeddedPanel = true;
  panel.App.restoreFromHash();
  assert.doesNotMatch(panel.address(), /[?&](?:do|path)=/);
  assert.equal(panel.held(), null);
});

// ── the menu's controller ────────────────────────────────────────────────

const { createStandingSheet } = loadTsx('frontend/src/lib/sheet.ts', {
  stubs: {
    react: {},
    './back-stack': { pushDismissible: () => () => {} },
    './open-surfaces': { claimSurface: () => () => {}, isTopSurface: () => true },
  },
  cache: false,
});

/**
 * The REAL controller over the REAL standing sheet and the REAL menu store
 * (so closing resets what it resets), in a vm, as
 * tests/invite-sheet-once.test.js loads it.
 */
function loadMenu({ panel = true, target = 'app', slug = 'notes-ab12' } = {}) {
  const sandbox = {
    console,
    Promise,
    setTimeout: () => 0,
    clearTimeout: () => {},
    location: { search: '', href: 'https://homeroom.test/app/notes-ab12' },
    URLSearchParams,
    addEventListener: () => {},
    document: {
      getElementById: (id) => (panel && id === 'apps-switcher-sheet' ? { id } : null),
      addEventListener: () => {},
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  // The standing sheet looks its root up in the document it runs against.
  globalThis.document = sandbox.document;

  const { appContextStore } = loadTsx('frontend/src/features/app-context/app-context-store.js');
  const improve = makeStoreStub({ target, slug });
  runModules(sandbox, [['app-context-controller.js', CONTROLLER]], {
    imports: {
      '../../lib/sheet': { createStandingSheet },
      '../improve/improve-store.js': { improveStore: improve },
      './app-context-store.js': { appContextStore },
      './invite-data': { prepareInvite: () => Promise.resolve() },
    },
  });
  const state = () => {
    const { open, view, byLink } = appContextStore.get();
    return { open, view, byLink };
  };
  return { AppContext: sandbox.AppContext, store: appContextStore, improve, state };
}

test('the link opens the menu on its first pane, marked as a link\'s', () => {
  const m = loadMenu();
  assert.equal(m.store.get().byLink, false, 'never, until a link says so');
  m.AppContext.openFromLink('notes-ab12');
  assert.deepEqual(m.state(), { open: true, view: 'menu', byLink: true });
});

test('only for the app the menu is about, and never over a menu the person opened', () => {
  const other = loadMenu({ slug: 'other-cd34' });
  other.AppContext.openFromLink('notes-ab12');
  assert.deepEqual(other.state(), { open: false, view: 'menu', byLink: false }, 'another app is in context by now');

  const platform = loadMenu({ target: 'platform', slug: 'notes-ab12' });
  platform.AppContext.openFromLink('notes-ab12');
  assert.equal(platform.state().open, false, 'Homeroom\'s own row is not an app\'s menu');

  const none = loadMenu();
  none.AppContext.openFromLink('');
  assert.equal(none.state().open, false);

  const theirs = loadMenu();
  theirs.AppContext.open();
  theirs.AppContext.openFromLink('notes-ab12');
  assert.deepEqual(theirs.state(), { open: true, view: 'menu', byLink: false },
    'already up: it stays the person\'s own, and prepares as theirs does');
});

test('the mark is the opening\'s only: a close, or an open the sheet refused, clears it', async () => {
  const m = loadMenu();
  m.AppContext.openFromLink('notes-ab12');
  void m.AppContext.close();
  assert.deepEqual(m.state(), { open: false, view: 'menu', byLink: false });
  m.AppContext.open();
  assert.deepEqual(m.state(), { open: true, view: 'menu', byLink: false },
    'the person\'s own next open is an ordinary one');

  const refused = loadMenu({ panel: false });
  refused.AppContext.openFromLink('notes-ab12');
  assert.deepEqual(refused.state(), { open: false, view: 'menu', byLink: false });
});

// ── the menu: nothing is captured for a link ─────────────────────────────

/**
 * The menu drawn once, and then EVERY effect that draw registered run, as a
 * mount runs them (renderToStaticMarkup runs none): no effect is picked out
 * by its source. Against a counting `prepareComment`, with the network and
 * the window stood in so the menu's other effects (its reads, its listeners)
 * have something to call. Answers how many times the picture was asked for,
 * and the press handler the sheet's root carries, if any.
 */
function menuHarness() {
  const frontendRequire = (spec) => require(require.resolve(spec, { paths: [path.join(ROOT, 'frontend')] }));
  const React = frontendRequire('react');
  const runtime = frontendRequire('react/jsx-runtime');
  let prepared = 0;
  let root = null;
  let effects = [];
  const watch = (make) => (type, props, ...rest) => {
    if (props && props.id === 'apps-switcher-sheet') root = props;
    return make(type, props, ...rest);
  };
  const queue = (fn) => { effects.push(fn); };
  const ui = loadTsx('tests/fixtures/app-context-sheet-api.ts', {
    stubs: {
      react: { ...React, useEffect: queue, useLayoutEffect: queue },
      'react/jsx-runtime': { ...runtime, jsx: watch(runtime.jsx), jsxs: watch(runtime.jsxs) },
      '../improve/suggest-shortcut': { prepareComment: () => { prepared += 1; } },
    },
  });
  ui.improveStore.set({ ...ui.improveStore.get(), target: 'app', slug: 'notes-ab12', name: 'Notes' });
  const stood = {
    window: { App: { user: { id: 7, username: 'evan' } }, addEventListener() {}, removeEventListener() {} },
    document: { addEventListener() {}, removeEventListener() {}, getElementById: () => null, querySelector: () => null },
    localStorage: { getItem: () => null, setItem() {} },
    fetch: () => new Promise(() => {}),
  };
  return {
    store: ui.appContextStore,
    draw(patch) {
      ui.appContextStore.set(patch);
      prepared = 0;
      root = null;
      effects = [];
      const had = Object.keys(stood).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
      for (const [k, v] of Object.entries(stood)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
      const quiet = console.error;
      let ran = 0;
      try {
        const html = renderToHtml(createElement(ui.AppsSwitcherSheet));
        assert.match(html, /id="improve-row-feedback"/, 'the menu\'s Suggest button is in it');
        // A state write from an effect has no mounted tree to land in here;
        // React says so on the console, and it changes nothing drawn.
        console.error = () => {};
        for (const fn of effects) {
          ran += 1;
          try { fn(); } catch (_) { /* an effect that needs a real node */ }
        }
      } finally {
        console.error = quiet;
        for (const [k, d] of had) {
          if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
        }
      }
      return { prepared, ran, press: root && root.onPointerDownCapture };
    },
  };
}

test('a menu the person opens gets the picture ready as it opens, as before', () => {
  const menu = menuHarness();
  const closed = menu.draw({ open: false, byLink: false });
  assert.equal(closed.prepared, 0, 'a closed menu draws nothing');
  const opened = menu.draw({ open: true, byLink: false });
  assert.ok(opened.ran > 1, 'every effect of the open menu ran, not one picked out');
  assert.equal(opened.prepared, 1);
  assert.equal(opened.press, undefined, 'and carries no press handler');
});

test('a menu the link opened gets nothing ready until the person presses something in it', () => {
  const menu = menuHarness();
  const byLink = menu.draw({ open: true, byLink: true });
  assert.ok(byLink.ran > 1);
  assert.equal(byLink.prepared, 0, 'no picture of the page is drawn for the link, by any effect of the menu');
  assert.equal(typeof byLink.press, 'function', 'the sheet waits for the person\'s own press');

  byLink.press();
  assert.equal(menu.store.get().byLink, false, 'the press makes the menu theirs');
  const after = menu.draw({});
  assert.equal(after.prepared, 1, 'and then it is drawn, as for a menu they opened');
  assert.equal(after.press, undefined);
});

test('the menu asks for the picture in one place, and the link reaches the menu through its controller', () => {
  assert.equal(SHEET.split('prepareComment()').length - 1, 1, 'the menu asks for the picture nowhere else');
  assert.match(SHEET, /id="apps-switcher-sheet"[\s\S]{0,400}onPointerDownCapture=\{byLink \? ownPress : undefined\}/,
    'and the press that releases it is the sheet root\'s, so any press inside the menu counts');
  // The legacy side opens the menu by name, and writes no node of the sheet's.
  const link = APP_VIEW_SRC.slice(
    APP_VIEW_SRC.indexOf('  _startSuggestLink(slug, link, generation) {'),
    APP_VIEW_SRC.indexOf('  // #5116: the `?report=app` link (see the call in open())'),
  );
  assert.equal(link.split('window.AppContext?.openFromLink?.(intent.slug);').length - 1, 1);
  assert.doesNotMatch(link, /getElementById|classList|fetch\(|prepare|openComment|openFeedbackModal|giveFeedback/,
    'it opens the menu and does nothing else');
});
