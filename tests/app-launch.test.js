// Eager app launch (#931).
//
// Tapping an app used to animate in an EMPTY #app-view and pop the app in
// afterwards: renderAppTab only built the iframe once AppView.open had
// resolved two SEQUENTIAL fetches (detail, then token), which is strictly
// longer than the 380ms zoom. The fix mounts the frame inside the
// transition's reveal callback, behind a cover showing the app's own icon
// and name, and cross-fades the cover out when the frame loads.
//
// That introduces three things worth pinning down, because each has a
// failure mode that is invisible in a screenshot:
//   1. The token mint must be single-flight with a short freshness window,
//      or the three call sites (prewarm, beginLaunch, open) mint three
//      tokens — and, worse, the eager iframe src stops matching the one
//      renderAppTab builds.
//   2. renderAppTab must ADOPT the already-loading frame exactly once. Not
//      adopting means two document loads (the pop-in is back, plus double
//      the app's boot cost); adopting more than once means a status flip or
//      a token refresh silently stops re-rendering.
//   3. Every async branch (load, error, the three ladder rungs, the
//      post-mint src assignment) must be inert once superseded, or a
//      launch the user has navigated away from paints over the screen they
//      actually landed on.
//
// app-view.js is a plain browser script (`const AppView = {…}`), so it goes
// into a vm context with a DOM stub whose innerHTML setter registers the
// ids it finds — same harness family as ensure-staging-preview.test.js.
//
// Run with: node --test tests/app-launch.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { legacyScript } = require('./lib/legacy-script');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app-view.js'), 'utf8');

// ── Controllable clock ──────────────────────────────────────────────────
// Drives BOTH the ladder's setTimeouts and Date.now (the mint's freshness
// window), so a test can sit at t=0 for the mint cases and step through
// 500 / 2000 / 20000ms for the reveal cases without real waiting.
function makeClock() {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  return {
    get now() { return now; },
    setTimeout(fn, ms) {
      const id = ++seq;
      timers.set(id, { fn, at: now + (Number(ms) || 0) });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    pending() { return timers.size; },
    advance(ms) {
      const target = now + ms;
      for (;;) {
        let pick = null;
        for (const [id, t] of timers) {
          if (t.at <= target && (!pick || t.at < pick.t.at)) pick = { id, t };
        }
        if (!pick) break;
        timers.delete(pick.id);
        now = pick.t.at;
        pick.t.fn();
      }
      now = target;
    },
  };
}

// ── DOM stub ────────────────────────────────────────────────────────────
// Elements are registered by scanning assigned HTML for id="…", so
// getElementById('app-iframe') / ('app-launch-cover') work after a mount,
// with the class list, dataset and src the markup declared.
function makeDom() {
  const els = new Map();

  const makeClassList = (initial) => {
    const set = new Set(String(initial || '').split(/\s+/).filter(Boolean));
    return {
      add: (...c) => c.forEach((x) => set.add(x)),
      remove: (...c) => c.forEach((x) => set.delete(x)),
      contains: (c) => set.has(c),
      toggle: (c, v) => (v === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : (v ? set.add(c) : set.delete(c))),
    };
  };

  function mkEl(id, attrs = {}) {
    const el = {
      id,
      isConnected: true,
      tagName: (attrs.tagName || 'div').toUpperCase(),
      dataset: attrs.dataset || {},
      style: {},
      classList: makeClassList(attrs.class),
      onload: null,
      onerror: null,
      _src: attrs.src === undefined ? null : attrs.src,
      _attrs: { sandbox: attrs.sandbox === undefined ? null : attrs.sandbox },
      _text: '',
      _html: '',
      htmlWrites: 0,
      get src() { return el._src || ''; },
      set src(v) { el._src = String(v); },
      getAttribute(name) {
        if (name === 'src') return el._src;
        return Object.prototype.hasOwnProperty.call(el._attrs, name) ? el._attrs[name] : null;
      },
      setAttribute(name, value) { el._attrs[name] = String(value); },
      removeAttribute(name) { delete el._attrs[name]; },
      set textContent(v) { el._text = String(v); },
      get textContent() { return el._text; },
      set innerHTML(v) {
        el.htmlWrites += 1;
        el._html = String(v);
        register(String(v));
      },
      get innerHTML() { return el._html; },
      insertAdjacentHTML(_pos, html) {
        el._html += String(html);
        register(String(html));
      },
      appendChild() {},
      addEventListener() {},
      removeEventListener() {},
      remove() {
        el.isConnected = false;
        if (els.get(el.id) === el) els.delete(el.id);
      },
      querySelector: () => null,
      querySelectorAll: () => ({ forEach() {} }),
    };
    els.set(id, el);
    return el;
  }

  // Every tag carrying an id becomes a stub element; data-* attributes and
  // class/src come along so the launch code's reads see what it wrote.
  function register(html) {
    const tagRe = /<([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
    let m;
    while ((m = tagRe.exec(html)) !== null) {
      const [, tagName, attrs] = m;
      const idM = /\bid="([^"]+)"/.exec(attrs);
      if (!idM) continue;
      const dataset = {};
      const dataRe = /\bdata-([a-zA-Z-]+)="([^"]*)"/g;
      let d;
      while ((d = dataRe.exec(attrs)) !== null) {
        dataset[d[1].replace(/-([a-z])/g, (_x, c) => c.toUpperCase())] = d[2];
      }
      const classM = /\bclass="([^"]*)"/.exec(attrs);
      const srcM = /\bsrc="([^"]*)"/.exec(attrs);
      const sandboxM = /\bsandbox="([^"]*)"/.exec(attrs);
      mkEl(idM[1], {
        tagName,
        dataset,
        class: classM ? classM[1] : '',
        src: srcM ? srcM[1] : undefined,
        sandbox: sandboxM ? sandboxM[1] : undefined,
      });
    }
  }

  // The shell elements that exist in index.html before any launch.
  ['app-content', 'app-view', 'home-screen', 'back-btn', 'app-viewer',
    'app-viewer-frame'].forEach((id) => mkEl(id));

  return {
    els,
    mkEl,
    document: {
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => ({ forEach() {} }),
      addEventListener() {},
      createElement: (tag) => mkEl(`created-${tag}-${els.size}`, { tagName: tag }),
      head: { appendChild() {} },
      body: { appendChild() {} },
    },
  };
}

const RUNNING = {
  slug: 'notes',
  name: 'Notes',
  status: 'running',
  url: 'https://notes.apps.example',
  icon_emoji: '📝',
};

function makeAppView({ fetchImpl, apps = [RUNNING], offline = false, reduceMotion = false, globals = {} } = {}) {
  const clock = makeClock();
  const dom = makeDom();
  const fetches = [];
  class FakeDate extends Date {
    static now() { return clock.now; }
  }
  const sandbox = {
    console,
    relTime: () => 'now',
    Date: FakeDate,
    App: {
      user: { id: 1 },
      currentApp: null,
      // The visibility seam (#1078). app-view.js no longer writes
      // `.hidden` onto a screen root directly — it publishes through
      // App._setScreenVisible, which either forwards to the React store (for
      // a root React owns) or does this classList toggle. Nothing in
      // app-view.js is React-owned yet, so the stub is the legacy branch.
      REACT_SCREEN_IDS: [],
      _setScreenVisible(id, visible) {
        dom.document.getElementById(id)?.classList.toggle('hidden', !visible);
      },
      _isScreenVisible(id) {
        const el = dom.document.getElementById(id);
        return !!el && !el.classList.contains('hidden');
      },
    },
    Home: {
      _apps: apps,
      iconTileFor(app) {
        if (app.icon_url) return { kind: 'image', html: '<img>' };
        if (app.icon_emoji) return { kind: 'emoji', html: `<span>${app.icon_emoji}</span>` };
        return { kind: 'letter', html: String(app.name || '?').charAt(0).toUpperCase() };
      },
    },
    Offline: { isOffline: () => offline },
    document: dom.document,
    fetch: (url, opts) => {
      fetches.push(String(url));
      return fetchImpl(String(url), opts);
    },
    resolveDevHost: (u) => u,
    matchMedia: () => ({ matches: reduceMotion }),
    location: { origin: 'https://platform.example', search: '', hash: '' },
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    clearTimeout: (id) => clock.clearTimeout(id),
    setInterval: () => 0,
    clearInterval: () => {},
    URL,
    URLSearchParams,
    AbortController,
    alert: () => {},
    addEventListener() {},
    localStorage: { getItem: () => null, setItem() {} },
    ...globals,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.PlatformI18n = require('./lib/platform-i18n').englishPlatformI18n();
  vm.createContext(sandbox);
  legacyScript(SRC, '\n;globalThis.__AppView = AppView;').runInContext(sandbox);
  const AppView = sandbox.__AppView;
  return { AppView, dom, clock, fetches, sandbox };
}

const okToken = (token = 'tok-1') => async (url) => {
  if (url.startsWith('/api/iframe-token')) {
    return { ok: true, json: async () => ({ token }) };
  }
  return { ok: true, json: async () => ({ app: { ...RUNNING } }) };
};

// A fetch whose token responses resolve only when the test says so.
function deferredToken() {
  const gates = [];
  const impl = (url) => {
    if (url.startsWith('/api/iframe-token')) {
      return new Promise((resolve) => {
        gates.push(() => resolve({ ok: true, json: async () => ({ token: 'tok-late' }) }));
      });
    }
    return Promise.resolve({ ok: true, json: async () => ({ app: { ...RUNNING } }) });
  };
  return { impl, release: () => gates.splice(0).forEach((g) => g()) };
}

const flush = () => new Promise((r) => setImmediate(r));

// ── 1. Single-flight, short-TTL mint ────────────────────────────────────

test('overlapping mints for one app share a single fetch', async () => {
  const { AppView, fetches } = makeAppView({ fetchImpl: okToken() });
  const [a, b] = await Promise.all([
    AppView._mintToken('notes'),
    AppView._mintToken('notes'),
  ]);
  assert.equal(a, 'tok-1');
  assert.equal(b, 'tok-1', 'the second caller joins the first mint');
  assert.equal(fetches.filter((u) => u.startsWith('/api/iframe-token')).length, 1);
});

test('a mint inside the freshness window makes no request at all', async () => {
  const { AppView, fetches, clock } = makeAppView({ fetchImpl: okToken() });
  await AppView._mintToken('notes');
  clock.advance(30_000);
  assert.equal(await AppView._mintToken('notes'), 'tok-1');
  assert.equal(fetches.length, 1, 'served from the freshness cache');
  assert.equal(AppView.hasFreshToken('notes'), true);

  // …and expires, so a launch minutes later still gets a live token.
  clock.advance(31_000);
  assert.equal(AppView.hasFreshToken('notes'), false);
  await AppView._mintToken('notes');
  assert.equal(fetches.length, 2, 're-mints once the window lapses');
});

test('a different app always mints its own app-scoped token', async () => {
  const { AppView, fetches } = makeAppView({ fetchImpl: okToken() });
  await AppView._mintToken('notes');
  await AppView._mintToken('other');
  assert.equal(fetches.length, 2);
  assert.equal(AppView.hasFreshToken('notes'), false, 'only the newest slug is cached');
  assert.equal(AppView.hasFreshToken('other'), true);
});

test('_mintToken never touches the held iframeToken (prewarm must not repoint it)', async () => {
  const { AppView } = makeAppView({ fetchImpl: okToken() });
  AppView.iframeToken = 'open-app-token';
  AppView.iframeTokenSlug = 'currently-open';
  await AppView._mintToken('some-app-being-hovered');
  assert.equal(AppView.iframeToken, 'open-app-token');
  assert.equal(AppView.iframeTokenSlug, 'currently-open',
    'hovering another app must not steal the open app’s token binding');
});

test('a failed mint clears both token fields and does not poison the next attempt', async () => {
  let ok = false;
  const { AppView, fetches } = makeAppView({
    fetchImpl: async (url) => (url.startsWith('/api/iframe-token')
      ? { ok, json: async () => ({ token: 'tok-2' }) }
      : { ok: true, json: async () => ({ app: { ...RUNNING } }) }),
  });
  AppView.iframeToken = 'stale';
  AppView.iframeTokenSlug = 'notes';
  await AppView.refreshToken('notes');
  assert.equal(AppView.iframeToken, null, 'a rejected mint drops the stale token');
  assert.equal(AppView.iframeTokenSlug, null);
  assert.equal(AppView.hasFreshToken('notes'), false, 'nothing cached on failure');

  ok = true;
  await AppView.refreshToken('notes');
  assert.equal(fetches.length, 2, 'the failure did not leave an in-flight entry behind');
  assert.equal(AppView.iframeToken, 'tok-2');
  assert.equal(AppView.iframeTokenSlug, 'notes');
});

// ── 1b. The Home lookup ─────────────────────────────────────────────────

// The vm harness sets `sandbox.window = sandbox`, so `window.Home` resolves
// in these tests even though it is undefined in a real browser: home.js's
// `const Home = {…}` is a classic-script top-level LEXICAL binding, not a
// window property (see App.resyncCurrentView, which documents the same
// trap). A launch path gated on `window.Home` therefore passes every unit
// test and is dead on the actual platform — hence a source guard.
test('the launch path reads Home as a bareword, not off window', () => {
  // The anti-pattern is a GUARD on window.Home (`window.Home && …`,
  // `window.Home ? …`); the last-resort fallback inside AppView._home is
  // fine, since the lexical read is tried first.
  assert.doesNotMatch(SRC, /window\.Home\s*(&&|\?)/,
    'window.Home is undefined in the browser — resolve Home lexically');
  assert.match(SRC, /typeof Home !== 'undefined'/, 'the lexical read is the primary path');
});

test('the cover falls back to a letter tile when Home is unavailable', () => {
  const { AppView, sandbox } = makeAppView({ fetchImpl: okToken() });
  delete sandbox.Home;
  const html = AppView._launchCoverHtml({ slug: 'notes', name: 'Notes' });
  assert.match(html, /data-icon="letter"/);
  assert.match(html, />\s*N\s*</, 'first letter of the app name');
});

// ── 2. beginLaunch preconditions ────────────────────────────────────────

test('beginLaunch only takes over when the App tab would be a plain app iframe', () => {
  const cases = [
    ['unknown app', { apps: [] }, undefined],
    ['not running', { apps: [{ ...RUNNING, status: 'creating' }] }, undefined],
    ['no url yet', { apps: [{ ...RUNNING, url: null }] }, undefined],
    ['self-hosted (defaults to the Dev tab)', { apps: [{ ...RUNNING, self_hosted: true }] }, undefined],
    ['staging demo tile', { apps: [{ ...RUNNING, demo: true }] }, undefined],
    ['offline', { offline: true }, undefined],
    ['explicit non-app tab', {}, 'dev'],
  ];
  for (const [label, opts, tab] of cases) {
    const { AppView, dom } = makeAppView({ fetchImpl: okToken(), ...opts });
    assert.equal(AppView.beginLaunch('notes', tab), false, `${label}: declines`);
    assert.equal(dom.els.get('app-content').htmlWrites, 0, `${label}: leaves #app-content alone`);
    assert.equal(dom.els.get('app-iframe'), undefined, `${label}: mounts no frame`);
  }
});

// ── 3. The launch surface ───────────────────────────────────────────────

test('beginLaunch mounts the app frame and its cover, and points it at the app in the same tick', async () => {
  const { AppView, dom } = makeAppView({ fetchImpl: okToken() });
  // Prewarm landed, so no await stands between the tap and the request.
  await AppView._mintToken('notes');

  assert.equal(AppView.beginLaunch('notes'), true);

  const iframe = dom.els.get('app-iframe');
  assert.ok(iframe, 'frame mounted');
  assert.equal(iframe.src, 'https://notes.apps.example/?token=tok-1&un-theme=light',
    'src assigned synchronously, with the app-scoped token');
  assert.equal(iframe.style.opacity, undefined, 'not revealed yet (opacity comes from the markup)');
  assert.match(dom.els.get('app-content').innerHTML, /style="opacity:0"/,
    'the frame is mounted transparent so the cover can cross-fade it in');

  const cover = dom.els.get('app-launch-cover');
  assert.ok(cover, 'cover mounted over the frame');
  assert.equal(cover.dataset.pinned, undefined, 'a real launch is revealable');
  assert.match(dom.els.get('app-content').innerHTML, /data-icon="emoji"/,
    'cover shows the app’s own icon tile');
  assert.match(dom.els.get('app-content').innerHTML, /Notes/, 'and its name');
  assert.equal(dom.els.get('app-launch-cover-spinner').classList.contains('hidden'), true,
    'spinner is held back until the wait is long enough to need one');

  // Recorded so renderAppTab can prove the frame it finds is the frame it
  // would have built. (Compared field by field: the object comes from the
  // vm context, so it isn't deepStrictEqual to a host-realm literal.)
  assert.equal(AppView._launchAdopt.launchId, AppView._launchId);
  assert.equal(AppView._launchAdopt.slug, 'notes');
  assert.equal(AppView._launchAdopt.src, iframe.src);
});

test('without a warm token the frame mounts src-less and is pointed at the app once the mint settles', async () => {
  const { impl, release } = deferredToken();
  const { AppView, dom } = makeAppView({ fetchImpl: impl });

  assert.equal(AppView.beginLaunch('notes'), true);
  const iframe = dom.els.get('app-iframe');
  // src="" would resolve against the PARENT document and load the platform
  // shell inside its own app frame — the attribute must be absent.
  assert.equal(iframe.getAttribute('src'), null, 'no src attribute before the mint settles');
  assert.doesNotMatch(dom.els.get('app-content').innerHTML, /src="/, 'and none in the markup');
  assert.equal(AppView._launchAdopt, null, 'nothing to adopt yet');

  release();
  await flush();
  assert.equal(iframe.src, 'https://notes.apps.example/?token=tok-late&un-theme=light');
  assert.equal(AppView._launchAdopt.src, iframe.src);
});

test('a launch superseded before its mint settles never touches the DOM', async () => {
  const { impl, release } = deferredToken();
  const { AppView, dom } = makeAppView({ fetchImpl: impl });
  AppView.beginLaunch('notes');
  const iframe = dom.els.get('app-iframe');
  AppView._teardownLaunch(); // e.g. the user hit Back

  release();
  await flush();
  assert.equal(iframe.getAttribute('src'), null, 'the stale launch did not load the app');
  assert.equal(AppView._launchAdopt, null);
});

// ── 4. The reveal ladder ────────────────────────────────────────────────

test('the cover cross-fades out when the frame loads', () => {
  const { AppView, dom, clock } = makeAppView({ fetchImpl: okToken() });
  AppView._tokenFresh = { slug: 'notes', token: 'tok-1', at: 0 };
  AppView.beginLaunch('notes');
  const iframe = dom.els.get('app-iframe');
  const cover = dom.els.get('app-launch-cover');

  iframe.onload();
  assert.equal(iframe.style.opacity, '1', 'app faded in');
  assert.equal(cover.classList.contains('app-launch-cover--out'), true, 'cover faded out');
  assert.equal(AppView.iframeFocused, true, 'same focus bookkeeping the old render did');
  assert.equal(cover.isConnected, true, 'still in the DOM for the length of the fade');

  clock.advance(AppView.LAUNCH_FADE_MS + 40);
  assert.equal(cover.isConnected, false, 'and removed once the fade finishes');
});

test('an errored launch keeps the cover, marks it failed, and the 2s cap cannot strip it', () => {
  const { AppView, dom, clock } = makeAppView({ fetchImpl: okToken() });
  AppView._tokenFresh = { slug: 'notes', token: 'tok-1', at: 0 };
  AppView.beginLaunch('notes');
  const iframe = dom.els.get('app-iframe');
  const cover = dom.els.get('app-launch-cover');
  const spinner = dom.els.get('app-launch-cover-spinner');
  const note = dom.els.get('app-launch-cover-note');

  iframe.onerror();
  assert.equal(cover.dataset.launchFailed, 'true', 'the cover is marked failed');
  assert.equal(cover.classList.contains('app-launch-cover--out'), false, 'the cover stays up');
  assert.notEqual(iframe.style.opacity, '1', 'a failed launch does not reveal the frame');
  assert.equal(note.textContent, "Couldn't open this app", 'the failed card replaces the wait');
  assert.equal(spinner.classList.contains('hidden'), true, 'the spinner is gone');

  clock.advance(10_000);
  assert.equal(cover.classList.contains('app-launch-cover--out'), false,
    'the 2s cap cannot strip the failed cover');

  // A late load still reveals the app as it normally would.
  iframe.onload();
  assert.equal(iframe.style.opacity, '1', 'revealed on the late load');
  assert.equal(cover.classList.contains('app-launch-cover--out'), true);
});

test('the ladder adds a spinner at 500ms, reveals at 2s, and explains itself at 20s', () => {
  const { impl } = deferredToken(); // mint never settles: no src, no load event
  const { AppView, dom, clock } = makeAppView({ fetchImpl: impl });
  AppView.beginLaunch('notes');
  const cover = dom.els.get('app-launch-cover');
  const spinner = dom.els.get('app-launch-cover-spinner');

  clock.advance(499);
  assert.equal(spinner.classList.contains('hidden'), true, 'no spinner for a fast launch');
  clock.advance(2);
  assert.equal(spinner.classList.contains('hidden'), false, 'spinner once the wait is noticeable');

  clock.advance(1600);
  assert.equal(cover.classList.contains('app-launch-cover--out'), false,
    'the 2s cap must NOT strip the cover off a frame with no src — that is the blank window');
  assert.equal(cover.isConnected, true);

  clock.advance(20_000);
  assert.match(cover.textContent + dom.els.get('app-launch-cover-note').textContent,
    /taking longer than expected/, 'the wait is acknowledged rather than left silent');
});

test('the 2s cap reveals a frame that is loading but has not fired load', () => {
  const { AppView, dom, clock } = makeAppView({ fetchImpl: okToken() });
  AppView._tokenFresh = { slug: 'notes', token: 'tok-1', at: 0 };
  AppView.beginLaunch('notes');
  const cover = dom.els.get('app-launch-cover');
  clock.advance(1999);
  assert.equal(cover.classList.contains('app-launch-cover--out'), false);
  clock.advance(2);
  assert.equal(cover.classList.contains('app-launch-cover--out'), true, 'revealed at the cap');
});

test('a launch that never starts loading fails the cover at 45s and not before', () => {
  const { impl } = deferredToken(); // mint never settles: no src, no load event
  const { AppView, dom, clock } = makeAppView({ fetchImpl: impl });
  AppView.beginLaunch('notes');
  const cover = dom.els.get('app-launch-cover');

  clock.advance(20_000);
  assert.equal(cover.dataset.launchFailed, undefined, 'still waiting at the slow note');
  assert.match(dom.els.get('app-launch-cover-note').textContent, /taking longer than expected/);
  clock.advance(24_999);
  assert.equal(cover.dataset.launchFailed, undefined, 'not failed a moment before the rung');
  clock.advance(2);
  assert.equal(cover.dataset.launchFailed, 'true', 'failed at 45s');
});

test('retryLaunch restores Opening…, re-arms the ladder, and re-points the same element', async () => {
  const { impl, release } = deferredToken();
  const { AppView, dom, clock } = makeAppView({ fetchImpl: impl });
  AppView.beginLaunch('notes');
  const iframe = dom.els.get('app-iframe');
  const cover = dom.els.get('app-launch-cover');
  const spinner = dom.els.get('app-launch-cover-spinner');
  const note = dom.els.get('app-launch-cover-note');

  clock.advance(45_000);
  assert.equal(cover.dataset.launchFailed, 'true');

  assert.equal(AppView.retryLaunch(), true);
  assert.equal(cover.dataset.launchFailed, undefined, 'the failed card is gone');
  assert.equal(note.textContent, 'Opening…', 'the cover is waiting again');
  assert.equal(dom.els.get('app-iframe'), iframe, 'same frame element — no remount');
  assert.equal(iframe.getAttribute('src'), null, 'still waiting for the mint');
  assert.equal(AppView._launchAdopt, null);

  release();
  await flush();
  assert.equal(iframe.src, 'https://notes.apps.example/?token=tok-late&un-theme=light',
    're-pointed once the mint settles');
  assert.equal(AppView._launchAdopt.src, iframe.src);

  // The ladder re-armed off the re-point: its first rung runs again.
  clock.advance(500);
  assert.equal(spinner.classList.contains('hidden'), false);
});

test('retry is inert once the launch is superseded', () => {
  const { impl } = deferredToken();
  const { AppView, dom, clock } = makeAppView({ fetchImpl: impl });
  AppView.beginLaunch('notes');
  clock.advance(45_000);
  const iframe = dom.els.get('app-iframe');

  AppView._teardownLaunch(); // e.g. Back
  assert.equal(AppView.retryLaunch(), false);
  assert.equal(iframe.getAttribute('src'), null, 'the stale retry did not point the frame');
});

test('?shot=app-launching&failed=1 paints the failed card with no app behind it', () => {
  const { AppView, dom } = makeAppView({ fetchImpl: okToken() });
  AppView.showLaunchFailedShot();

  const cover = dom.els.get('app-launch-cover');
  assert.ok(cover, 'cover painted');
  assert.equal(cover.dataset.launchFailed, 'true', 'the failed card is up');
  assert.equal(dom.els.get('app-iframe').getAttribute('src'), null, 'no origin loads');
  assert.match(dom.els.get('app-launch-cover-note').textContent, /Couldn't open this app/);
  assert.equal(dom.els.get('app-launch-cover-spinner').classList.contains('hidden'), true);
  assert.equal(dom.els.get('app-view').classList.contains('hidden'), false);
  assert.equal(dom.els.get('home-screen').classList.contains('hidden'), true);

  // Try again is inert here: the shot sets no _launchRetry, and nothing
  // real sits behind the card for it to reopen.
  assert.equal(AppView.retryLaunch(), false);
});

test('a superseded launch’s load event and timers are inert', () => {
  const { AppView, dom, clock } = makeAppView({ fetchImpl: okToken() });
  AppView._tokenFresh = { slug: 'notes', token: 'tok-1', at: 0 };
  AppView.beginLaunch('notes');
  const iframe = dom.els.get('app-iframe');
  const cover = dom.els.get('app-launch-cover');

  AppView._launchId += 1; // a newer navigation took over

  iframe.onload();
  assert.notEqual(iframe.style.opacity, '1', 'stale load did not reveal');
  assert.equal(cover.classList.contains('app-launch-cover--out'), false);
  clock.advance(30_000);
  assert.equal(cover.isConnected, true, 'stale timers did nothing either');
});

test('reduced motion swaps the cross-fade for an instant swap', () => {
  const { AppView, dom } = makeAppView({ fetchImpl: okToken(), reduceMotion: true });
  AppView._tokenFresh = { slug: 'notes', token: 'tok-1', at: 0 };
  AppView.beginLaunch('notes');
  dom.els.get('app-iframe').onload();
  assert.equal(dom.els.get('app-launch-cover'), undefined, 'cover removed outright, no fade');
});

// ── 4b. The app's own "first screen drawn" (usernode.ready) ─────────────
//
// An app that calls `usernode.ready(firstRender)` says "waiting" while it
// loads and "drawn" once its first real screen is up. Its cover stays up
// past load and the 2s cap, lifts on "drawn", and lifts at the ready cap if
// "drawn" never comes. An app that never calls it keeps the ladder above.

function readyLaunch() {
  const made = makeAppView({ fetchImpl: okToken() });
  made.AppView._tokenFresh = { slug: 'notes', token: 'tok-1', at: 0 };
  made.AppView.beginLaunch('notes');
  const iframe = made.dom.els.get('app-iframe');
  iframe.contentWindow = {};
  const say = (state, source = iframe.contentWindow) => made.AppView.handleReadyBridgeMessage({
    source, data: { __usernode_ready: state },
  });
  return { ...made, iframe, cover: made.dom.els.get('app-launch-cover'), say };
}

const lifted = (cover) => cover.classList.contains('app-launch-cover--out');

test('an app waiting on its first render keeps the cover past load and the 2s cap, and "drawn" lifts it', () => {
  const { AppView, iframe, cover, clock, say } = readyLaunch();
  say('waiting');
  iframe.onload();
  assert.equal(lifted(cover), false, 'load alone does not reveal an app that is still drawing');
  assert.equal(AppView.iframeFocused, true, 'the load bookkeeping still runs');
  clock.advance(AppView.LAUNCH_REVEAL_CAP_MS + 1);
  assert.equal(lifted(cover), false, 'nor does the 2s cap');
  say('drawn');
  assert.equal(lifted(cover), true, 'its first screen is up: the cover cross-fades out');
  assert.equal(iframe.style.opacity, '1');
});

test('an app that never says "drawn" is revealed at the ready cap', () => {
  const { AppView, iframe, cover, clock, say } = readyLaunch();
  say('waiting');
  iframe.onload();
  clock.advance(AppView.LAUNCH_READY_CAP_MS - 1);
  assert.equal(lifted(cover), false);
  clock.advance(2);
  assert.equal(lifted(cover), true, 'never hidden for long');
  assert.ok(AppView.LAUNCH_READY_CAP_MS > AppView.LAUNCH_REVEAL_CAP_MS);
  assert.ok(AppView.LAUNCH_READY_CAP_MS <= 6000, 'a few seconds, not more');
});

test('"drawn" before the load event reveals at once', () => {
  const { iframe, cover, say } = readyLaunch();
  say('waiting');
  say('drawn');
  assert.equal(lifted(cover), true);
  iframe.onload();
  assert.equal(lifted(cover), true, 'the late load is harmless');
});

test('an app that never calls ready() reveals on load, as before', () => {
  const { iframe, cover } = readyLaunch();
  iframe.onload();
  assert.equal(lifted(cover), true);
});

test('only the launched frame, on the launch armed now, is believed', () => {
  const { AppView, iframe, cover, clock, say } = readyLaunch();
  say('waiting');
  iframe.onload();
  say('drawn', {});
  assert.equal(lifted(cover), false, 'a message from another window does nothing');
  AppView._launchId += 1; // a newer navigation took over
  say('drawn');
  assert.equal(lifted(cover), false, 'a superseded launch is not revealed by its app');
  clock.advance(30_000);
  assert.equal(cover.isConnected, true);
  for (const data of [null, {}, { __usernode_ready: 'ready' }, { __usernode_ready: 1 }]) {
    AppView.handleReadyBridgeMessage({ source: iframe.contentWindow, data });
  }
});

test('the shell listens for the ready message beside the other bridge relays', () => {
  assert.match(SRC, /try \{ AppView\.handleReadyBridgeMessage\(e\); \} catch \{\}/);
});

// ── 5. One-shot adoption in renderAppTab ────────────────────────────────

function launchThenRender(overrides = {}) {
  const { AppView, dom, clock, fetches } = makeAppView({ fetchImpl: okToken() });
  AppView._tokenFresh = { slug: 'notes', token: 'tok-1', at: 0 };
  AppView.beginLaunch('notes');
  const content = dom.els.get('app-content');
  const writesAfterLaunch = content.htmlWrites;
  AppView.appData = { ...RUNNING, ...overrides };
  return { AppView, dom, clock, fetches, content, writesAfterLaunch };
}

test('the first App-tab render adopts the launched frame instead of reloading it', () => {
  const { AppView, dom, content, writesAfterLaunch } = launchThenRender();
  const iframe = dom.els.get('app-iframe');
  const srcBefore = iframe.src;

  AppView.renderAppTab();

  assert.equal(content.htmlWrites, writesAfterLaunch, '#app-content untouched');
  assert.equal(dom.els.get('app-iframe'), iframe, 'same frame element');
  assert.equal(iframe.src, srcBefore, 'and the document load was not restarted');
});

test('every later render rebuilds, so status flips and token refreshes still work', () => {
  const { AppView, content, writesAfterLaunch } = launchThenRender();
  AppView.renderAppTab();
  AppView.renderAppTab();
  assert.equal(content.htmlWrites, writesAfterLaunch + 1, 'the adoption offer is one-shot');
});

test('a render for a different app rebuilds rather than adopting', () => {
  const { AppView, content, writesAfterLaunch } = launchThenRender({ slug: 'other', url: 'https://other.example' });
  AppView.renderAppTab();
  assert.equal(content.htmlWrites, writesAfterLaunch + 1);
});

test('a render whose src differs (deep link) rebuilds rather than adopting', () => {
  const { AppView, dom, content, writesAfterLaunch } = launchThenRender();
  AppView.pendingInnerPath = '/t/123';
  AppView.renderAppTab();
  assert.equal(content.htmlWrites, writesAfterLaunch + 1, 'rebuilt');
  assert.match(dom.els.get('app-iframe').src, /\/t\/123\?token=tok-1&un-theme=light$/, 'at the deep-linked path');
});

test('the rebuilt frame keeps the sandbox/allow contract in one place', () => {
  const { AppView, content, dom } = launchThenRender();
  AppView.renderAppTab();
  AppView.renderAppTab();
  assert.match(content.innerHTML, /sandbox=""/,
    'the source-less blank frame starts fully restricted');
  assert.equal(dom.els.get('app-iframe').getAttribute('sandbox'),
    'allow-scripts allow-forms allow-same-origin allow-popups allow-pointer-lock allow-downloads allow-storage-access-by-user-activation',
    'the app sandbox is installed immediately before its safe navigation');
  // #2219: the UNGATED BASE. `geolocation` left this constant when it became
  // a per-user, per-app grant; a frame with no grants delegates exactly this.
  assert.match(content.innerHTML, /allow="clipboard-write"/);
});

test('a non-running render retires the launch generation', () => {
  const { AppView } = launchThenRender({ status: 'error' });
  const before = AppView._launchId;
  AppView.renderAppTab();
  assert.ok(AppView._launchId > before, 'pending launch callbacks go inert');
  assert.equal(AppView._launchAdopt, null);
});

// ── 5b. The permission policy rides the mint (#2219) ─────────────────────
//
// A frame's Permissions Policy is computed from `allow` when it NAVIGATES,
// so the granted set has to be in hand on the line before `src` is assigned.
// That is why it comes back from the token mint rather than from a second
// fetch, and these pin the plumbing end to end: mint answer → held state →
// the attribute a browser actually reads.

const tokenWithPermissions = (effective, token = 'tok-1') => async (url) => {
  if (url.startsWith('/api/iframe-token')) {
    return {
      ok: true,
      json: async () => ({
        token,
        permissions: { declared: effective.map((c) => ({ capability: c, reason: null })), granted: effective, effective },
      }),
    };
  }
  return { ok: true, json: async () => ({ app: { ...RUNNING } }) };
};

test('a granted capability reaches the frame allow attribute', async () => {
  const { AppView, dom } = makeAppView({ fetchImpl: tokenWithPermissions(['camera', 'geolocation']) });
  await AppView.refreshToken('notes');
  AppView.appData = { ...RUNNING };
  AppView.renderAppTab();
  assert.equal(
    dom.els.get('app-iframe').getAttribute('allow'),
    'clipboard-write; geolocation; camera'
  );
});

test('an app with no grants gets the ungated base and nothing else', async () => {
  const { AppView, dom } = makeAppView({ fetchImpl: tokenWithPermissions([]) });
  await AppView.refreshToken('notes');
  AppView.appData = { ...RUNNING };
  AppView.renderAppTab();
  assert.equal(
    dom.els.get('app-iframe').getAttribute('allow'),
    'clipboard-write'
  );
});

test('a mint that answers no permissions at all delegates only the base', async () => {
  // A platform that predates the field, or the best-effort read failing
  // server-side. Failing closed is the whole point.
  const { AppView, dom } = makeAppView({ fetchImpl: okToken() });
  await AppView.refreshToken('notes');
  AppView.appData = { ...RUNNING };
  AppView.renderAppTab();
  assert.equal(
    dom.els.get('app-iframe').getAttribute('allow'),
    'clipboard-write'
  );
});

test('one app’s grants never ride another app’s navigation', async () => {
  // The held permissions are slug-checked exactly like the held token. A
  // camera grant for `notes` must not be delegated to `other` just because
  // it is the value still sitting in memory.
  const { AppView, dom } = makeAppView({ fetchImpl: tokenWithPermissions(['camera']) });
  await AppView.refreshToken('notes');
  assert.deepEqual([...AppView.grantedForSlug('notes')], ['camera']);
  assert.deepEqual([...AppView.grantedForSlug('other')], []);

  AppView.appData = { ...RUNNING, slug: 'other', url: 'https://other.example' };
  AppView.renderAppTab();
  assert.equal(
    dom.els.get('app-iframe').getAttribute('allow'),
    'clipboard-write',
    'the other app navigates with the base only'
  );
});

test('a failed mint drops the held permissions with the token', async () => {
  const { AppView } = makeAppView({
    fetchImpl: async (url) => (url.startsWith('/api/iframe-token')
      ? { ok: false, json: async () => ({}) }
      : { ok: true, json: async () => ({ app: { ...RUNNING } }) }),
  });
  AppView.iframePermissions = { declared: [], granted: [], effective: ['camera'] };
  AppView.iframePermissionsSlug = 'notes';
  await AppView.refreshToken('notes');
  assert.equal(AppView.iframePermissions, null);
  assert.deepEqual([...AppView.grantedForSlug('notes')], []);
});

test('the eager launch path delegates the prewarmed grant set', async () => {
  // beginLaunch assigns src synchronously off the freshness cache. The
  // permissions were cached by that same mint and must be published on the
  // same lines, or the tap-launched frame navigates with the base while the
  // token says the app is fully launched.
  const { AppView, dom } = makeAppView({ fetchImpl: tokenWithPermissions(['microphone']) });
  await AppView._mintToken('notes');
  assert.ok(AppView.hasFreshToken('notes'), 'the prewarm landed');
  AppView.beginLaunch('notes');
  assert.equal(
    dom.els.get('app-iframe').getAttribute('allow'),
    'clipboard-write; microphone'
  );
});

// #6512: Settings revokes a device permission and closes the app. The grant
// set cached by the last mint must not survive that: reopening within the
// freshness window would otherwise put the revoked capability straight back
// into the new frame's `allow`.
function revocableServer(initial) {
  let effective = initial;
  const gates = [];
  let hold = false;
  const answer = () => ({
    ok: true,
    json: async () => ({
      token: 'tok-1',
      permissions: { declared: effective.map((c) => ({ capability: c, reason: null })), granted: effective, effective },
    }),
  });
  return {
    revoke(capability) { effective = effective.filter((c) => c !== capability); },
    holdNext() { hold = true; },
    release() { gates.splice(0).forEach((g) => g()); },
    impl: (url) => {
      if (!url.startsWith('/api/iframe-token')) return Promise.resolve({ ok: true, json: async () => ({ app: { ...RUNNING } }) });
      const snapshot = answer();
      if (!hold) return Promise.resolve(snapshot);
      hold = false;
      return new Promise((resolve) => gates.push(() => resolve(snapshot)));
    },
  };
}

test('revoke, close, reopen: the reopened frame does not get the revoked capability back (#6512)', async () => {
  const server = revocableServer(['camera']);
  const { AppView, dom, fetches } = makeAppView({ fetchImpl: server.impl });
  await AppView.refreshToken('notes');
  assert.deepEqual([...AppView.grantedForSlug('notes')], ['camera'], 'open with the camera');

  server.revoke('camera');
  AppView.forgetToken('notes');
  assert.equal(AppView.hasFreshToken('notes'), false, 'the cached grant set is gone');
  assert.deepEqual([...AppView.grantedForSlug('notes')], [], 'and so is the held one');

  // Reopened a few seconds later, well inside TOKEN_FRESH_MS.
  AppView.beginLaunch('notes');
  for (let i = 0; i < 5; i++) await flush();
  assert.equal(fetches.filter((u) => u.startsWith('/api/iframe-token')).length, 2, 'the reopen re-mints');
  assert.equal(dom.els.get('app-iframe').getAttribute('allow'), 'clipboard-write',
    'the new frame is delegated what the server says now');
});

test('a mint already in flight at the revoke cannot cache its old grant set (#6512)', async () => {
  const server = revocableServer(['camera']);
  const { AppView, fetches } = makeAppView({ fetchImpl: server.impl });
  server.holdNext();
  const early = AppView._mintToken('notes');
  await flush();
  AppView.forgetToken('notes');
  server.revoke('camera');
  server.release();
  assert.equal(await early, 'tok-1', 'its caller still gets a token');
  assert.equal(AppView.hasFreshToken('notes'), false, 'but its answer, from before the revoke, is not cached');

  await AppView.refreshToken('notes');
  assert.equal(fetches.filter((u) => u.startsWith('/api/iframe-token')).length, 2, 'the next open mints afresh');
  assert.deepEqual([...AppView.grantedForSlug('notes')], []);
});

// Two tabs of one browser: a BroadcastChannel stand-in that delivers to every
// other channel of the same name, as the real one does (never to itself).
function makeBroadcastBus() {
  const channels = new Set();
  class FakeBroadcastChannel {
    constructor(name) { this.name = name; this.onmessage = null; channels.add(this); }
    postMessage(data) {
      for (const other of channels) {
        if (other !== this && other.name === this.name && other.onmessage) other.onmessage({ data });
      }
    }
  }
  return FakeBroadcastChannel;
}

test('a revoke in one tab drops the cached grant set in this browser’s other tabs (#6512)', async () => {
  const BroadcastChannel = makeBroadcastBus();
  const server = revocableServer(['camera']);
  const settingsTab = makeAppView({ fetchImpl: server.impl, globals: { BroadcastChannel } });
  const otherTab = makeAppView({ fetchImpl: server.impl, globals: { BroadcastChannel } });
  await otherTab.AppView._mintToken('notes');
  assert.equal(otherTab.AppView.hasFreshToken('notes'), true, 'the other tab prewarmed with the camera');

  server.revoke('camera');
  settingsTab.AppView.forgetToken('notes');
  assert.equal(otherTab.AppView.hasFreshToken('notes'), false, 'told, and forgot');

  otherTab.AppView.beginLaunch('notes');
  for (let i = 0; i < 5; i++) await flush();
  assert.equal(otherTab.dom.els.get('app-iframe').getAttribute('allow'), 'clipboard-write',
    'a reopen in the other tab gets what the server says now');
});

test('a tab that hears a forget does not post it on again', () => {
  const posted = [];
  class CountingChannel {
    constructor() { this.onmessage = null; }
    postMessage(data) { posted.push(data); }
  }
  const { AppView } = makeAppView({ fetchImpl: okToken(), globals: { BroadcastChannel: CountingChannel } });
  AppView._grantsChannel().onmessage({ data: { kind: 'forget', slug: 'notes' } });
  assert.deepEqual(posted, [], 'no echo, so two tabs cannot ping-pong');
  AppView.forgetToken('notes');
  assert.equal(posted.length, 1);
  assert.equal(posted[0].kind, 'forget');
  assert.equal(posted[0].slug, 'notes');
});

test('forgetting one app leaves another app’s cached mint alone (#6512)', async () => {
  const { AppView } = makeAppView({ fetchImpl: tokenWithPermissions(['camera']) });
  await AppView._mintToken('other');
  AppView.forgetToken('notes');
  assert.equal(AppView.hasFreshToken('other'), true);
});

test('the pending source-less frame delegates the base before it navigates', () => {
  const { AppView, dom, content } = launchThenRender();
  AppView.renderAppTab();
  AppView.renderAppTab();
  assert.match(content.innerHTML, /allow="clipboard-write"/);
  assert.ok(dom.els.get('app-iframe'));
});

// ── 6. AppView.open parallelization ─────────────────────────────────────

test('open mints the token alongside the detail fetch instead of after it', async () => {
  let detailResolve;
  const { AppView, fetches } = makeAppView({
    fetchImpl: (url) => {
      if (url.startsWith('/api/iframe-token')) {
        return Promise.resolve({ ok: true, json: async () => ({ token: 'tok-1' }) });
      }
      return new Promise((r) => { detailResolve = () => r({ ok: true, json: async () => ({ app: { ...RUNNING } }) }); });
    },
  });
  ['startActivityTracking', 'startTokenRefresh', 'renderForkBadge']
    .forEach((m) => { AppView[m] = () => {}; });

  const p = AppView.open('notes');
  await flush();
  assert.equal(fetches.length, 2, 'both requests are in flight before either resolves');
  assert.ok(fetches.some((u) => u.startsWith('/api/iframe-token')));
  assert.ok(fetches.some((u) => u === '/api/apps/notes?manifest=summary'));

  detailResolve();
  await p;
  assert.equal(AppView.iframeToken, 'tok-1');
  assert.equal(AppView.appData.slug, 'notes');
});

test('open tears the launch down when the server will not confirm the app', async () => {
  const { AppView, dom } = makeAppView({
    fetchImpl: async (url) => (url.startsWith('/api/iframe-token')
      ? { ok: true, json: async () => ({ token: 'tok-1' }) }
      : { ok: false, json: async () => ({}) }),
  });
  // A launch is already mounted off the cached list record.
  AppView._tokenFresh = { slug: 'notes', token: 'tok-1', at: 0 };
  AppView.beginLaunch('notes');
  const cover = dom.els.get('app-launch-cover');
  const launchIdBefore = AppView._launchId;

  await AppView.open('notes');

  assert.equal(AppView.appData, null,
    'the stub record is dropped so switchTab lands on "App not available"');
  assert.ok(AppView._launchId > launchIdBefore, 'launch retired');
  assert.equal(AppView._launchAdopt, null);
  // The cover is left standing until renderAppTab replaces #app-content —
  // what matters is that nothing will reveal an orphan frame under it.
  dom.els.get('app-iframe').onload();
  assert.equal(cover.classList.contains('app-launch-cover--out'), false);
});

// ── 6b. AppView.open ownership ────────────────────────────────────────

test('an older app detail response cannot replace the app opened after it', async () => {
  const releases = {};
  const { AppView, sandbox } = makeAppView({
    fetchImpl: (url) => {
      if (url.startsWith('/api/iframe-token')) {
        const slug = new URL(url, 'https://platform.example').searchParams.get('app');
        return Promise.resolve({ ok: true, json: async () => ({ token: `tok-${slug}` }) });
      }
      const slug = String(url).split('?')[0].split('/').pop();
      return new Promise((resolve) => {
        releases[slug] = () => resolve({
          ok: true,
          json: async () => ({ app: { ...RUNNING, slug, name: slug } }),
        });
      });
    },
  });
  // These effects are unrelated to the ownership race and would start
  // background work the harness deliberately does not model.
  AppView.prefetchDevData = () => {};
  AppView.startActivityTracking = () => {};
  AppView.startTokenRefresh = () => {};

  sandbox.App.currentApp = 'older-app';
  const older = AppView.open('older-app', { needsToken: false });
  sandbox.App.currentApp = 'newer-app';
  const newer = AppView.open('newer-app', { needsToken: false });

  releases['newer-app']();
  await newer;
  assert.equal(AppView.appData.slug, 'newer-app');

  releases['older-app']();
  await older;
  assert.equal(AppView.appData.slug, 'newer-app',
    'a superseded request must not overwrite the current app context');
});

// ── 7. Screenshot state ─────────────────────────────────────────────────

test('?shot=app-launching paints a pinned cover with no app behind it', () => {
  const { AppView, dom, clock } = makeAppView({ fetchImpl: okToken() });
  AppView.showLaunchCoverShot();

  const cover = dom.els.get('app-launch-cover');
  assert.ok(cover, 'cover painted');
  assert.equal(cover.dataset.pinned, 'true', 'pinned — nothing may reveal it away');
  assert.equal(dom.els.get('app-iframe'), undefined, 'no frame, so no real origin is loaded');
  assert.equal(dom.els.get('app-launch-cover-spinner').classList.contains('hidden'), false,
    'spinner visible: the shot is the loading state');
  assert.equal(dom.els.get('app-view').classList.contains('hidden'), false);
  assert.equal(dom.els.get('home-screen').classList.contains('hidden'), true);
  assert.match(dom.els.get('app-content').innerHTML, /app-icon-tile/, 'real icon tile');

  // Pinned means the reveal path is a no-op even if something calls it.
  AppView._revealLaunch();
  clock.advance(1000);
  assert.equal(cover.isConnected, true);
});

test('?shot=app-launching still renders against an empty database', () => {
  const { AppView, dom } = makeAppView({ fetchImpl: okToken(), apps: [] });
  AppView.showLaunchCoverShot();
  assert.match(dom.els.get('app-content').innerHTML, /Staging demo app/,
    'falls back to a self-contained stub record');
  assert.match(dom.els.get('app-content').innerHTML, /Opening…/, 'and the dapp.json check’s text');
});

// ── 8. The anonymous landing viewer ─────────────────────────────────────

test('mountViewerCover covers the landing viewer’s long-lived frame without replacing it', () => {
  const { AppView, dom, clock } = makeAppView({ fetchImpl: okToken() });
  const host = dom.els.get('app-viewer');
  const frame = dom.els.get('app-viewer-frame');
  const timers = [];
  let current = true;

  AppView.mountViewerCover(host, frame, RUNNING, { timers, isCurrent: () => current });

  assert.equal(host.htmlWrites, 0, 'the frame element survives — appended, not re-rendered');
  assert.equal(frame.style.opacity, '0', 'frame starts transparent');
  const cover = dom.els.get('app-viewer-cover');
  assert.ok(cover, 'cover appended to the viewer host');

  frame._src = 'https://notes.apps.example';
  frame.onload();
  assert.equal(frame.style.opacity, '1');
  assert.equal(cover.classList.contains('app-launch-cover--out'), true);
  clock.advance(AppView.LAUNCH_FADE_MS + 40);
  assert.equal(cover.isConnected, false);
});

test('the landing viewer’s cover honours its own generation counter', () => {
  const { AppView, dom, clock } = makeAppView({ fetchImpl: okToken() });
  const frame = dom.els.get('app-viewer-frame');
  const timers = [];
  let current = true;
  AppView.mountViewerCover(dom.els.get('app-viewer'), frame, RUNNING, { timers, isCurrent: () => current });
  const cover = dom.els.get('app-viewer-cover');

  current = false; // viewer closed
  frame._src = 'https://notes.apps.example';
  frame.onload();
  assert.notEqual(frame.style.opacity, '1', 'a late load cannot repaint a closed viewer');
  clock.advance(30_000);
  assert.equal(cover.isConnected, true, 'and its ladder is inert');
});

test('the landing viewer still reveals on error — its cover has no failed state', () => {
  const { AppView, dom, clock } = makeAppView({ fetchImpl: okToken() });
  const frame = dom.els.get('app-viewer-frame');
  const timers = [];
  let current = true;
  AppView.mountViewerCover(dom.els.get('app-viewer'), frame, RUNNING, { timers, isCurrent: () => current });
  const cover = dom.els.get('app-viewer-cover');

  frame._src = 'https://notes.apps.example';
  frame.onerror();
  assert.equal(frame.style.opacity, '1', 'revealed — the app renders whatever it got');
  assert.equal(cover.classList.contains('app-launch-cover--out'), true);
  assert.equal(cover.dataset.launchFailed, undefined, 'no failed card on the landing cover');
  clock.advance(AppView.LAUNCH_FADE_MS + 40);
  assert.equal(cover.isConnected, false);
});

// ── 8. The Suggest link (#7881), through the router and the launch together ──
//
// /?do=suggest&path=<inner path>#app/<slug> opens the app on that page of its
// own and then its menu (tests/suggest-link.test.js has the address, the
// sign-in and the menu itself). Everything here runs the real public/js/app.js
// and the real public/js/app-view.js in one context, as the shell loads them:
// the router's pass, App.navigateToApp, AppView.close / beginLaunch / open /
// renderAppTab and App.switchTab are the shell's own, in the shell's order.
// Only the address bar, the clock, fetch and the menu are stand-ins.

const APP_SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');

const OTHER = { slug: 'other', name: 'Other', status: 'running', url: 'https://other.apps.example', icon_emoji: '🧪' };

function makeShell({
  search = '', hash = '', pathname = '/', apps = [RUNNING, OTHER], reduceMotion = false,
  // Per-slug answers: `detail` the app's own record (false: the server will
  // not confirm it), `token` its mint.
  detail = {}, token = () => 'tok-1', user = { id: 7, username: 'evan', hasPlatformAccess: true },
  replaceThrows = 0, holdDetail = false,
} = {}) {
  const origin = 'https://platform.example';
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
  const writes = [];
  let refused = 0;
  const history = {
    state: null,
    pushState(state, _t, value) { writes.push(['push', value]); history.state = state; applyUrl(value); },
    replaceState(state, _t, value) {
      // The browser refusing a write (Safari's limit on them): the first
      // `replaceThrows` writes fail, as a burst does, and later ones go through.
      if (refused < replaceThrows) { refused += 1; throw new Error('SecurityError'); }
      writes.push(['replace', value]); history.state = state; applyUrl(value);
    },
  };
  const opened = [];
  const intervals = [];
  // `holdDetail`: the app's own record does not answer until release().
  const gate = { promise: null, release() {} };
  if (holdDetail) gate.promise = new Promise((resolve) => { gate.release = resolve; });
  const byApp = Object.fromEntries(apps.map((a) => [a.slug, a]));
  const h = makeAppView({
    apps,
    reduceMotion,
    fetchImpl: async (url) => {
      if (url.startsWith('/api/iframe-token')) {
        const slug = new URLSearchParams(url.split('?')[1] || '').get('app') || '';
        return { ok: true, status: 200, json: async () => ({ token: token(slug) }) };
      }
      const m = /^\/api\/apps\/([^/?]+)/.exec(url);
      const slug = m ? decodeURIComponent(m[1]) : '';
      const own = Object.prototype.hasOwnProperty.call(detail, slug) ? detail[slug] : byApp[slug];
      if (gate.promise) await gate.promise;
      if (!own) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ app: { ...own } }) };
    },
    globals: {
      location, history,
      navigator: {},
      setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
      PlatformUI: { transition(fn, opts) { fn(); if (opts && opts.after) opts.after(); }, pullToRefresh() {}, detachScreenFx() {} },
      AppContext: { openFromLink: (slug) => opened.push(slug) },
      // Left behind by close(): another suite's.
      GroupChat: { disconnect() {} },
    },
  });
  const { sandbox } = h;
  // Home's own screen is another suite's: going there only has to be possible.
  Object.assign(sandbox.Home, { load() {}, publishImproveTarget() {} });
  sandbox.localStorage.removeItem = () => {};
  legacyScript(APP_SRC, '\n;globalThis.__App = App;').runInContext(sandbox);
  const App = sandbox.__App;
  App.user = user;
  // A write of #app-content replaces what was in it: the frame and its cover
  // go, as in a browser (this file's DOM stub only ever adds ids).
  const content = h.dom.els.get('app-content');
  const html = Object.getOwnPropertyDescriptor(content, 'innerHTML');
  Object.defineProperty(content, 'innerHTML', {
    configurable: true,
    get: html.get,
    set(value) {
      ['app-iframe', 'app-launch-cover', 'app-launch-cover-spinner', 'app-launch-cover-note']
        .forEach((id) => h.dom.els.get(id)?.remove());
      html.set.call(content, value);
    },
  });
  // The project's Workshop is another suite's screen: here it only takes the
  // content area, as its render does.
  h.AppView.renderDevView = () => { content.innerHTML = '<div id="dev-view"></div>'; };
  h.dom.document.removeEventListener = () => {};
  const frame = () => h.dom.els.get('app-iframe');
  // The router's pass, then everything the open behind it awaits.
  const route = async (to) => {
    if (to) Object.assign(location, { pathname: '/', search: '', hash: '' }, to);
    App.restoreFromHash();
    await settle();
  };
  return {
    ...h, App, location, history, writes, opened, intervals, frame, route,
    release: () => gate.release(),
    address: () => `${location.pathname}${location.search}${location.hash}`,
    // The app's document fires `load`, the cover fades and goes, the menu's moment passes.
    load() {
      frame().onload();
      h.clock.advance(h.AppView.LAUNCH_FADE_MS + 40);
    },
    WAIT: h.AppView.SUGGEST_LINK_SETTLE_MS,
  };
}

const settle = async () => { for (let i = 0; i < 10; i += 1) await flush(); };
const LINK = { search: '?do=suggest&path=%2Fweek%2F3', hash: '#app/notes' };
const pathOf = (src) => new URL(src).pathname;

test('the link opens the app on its inner page, and its menu once that document has loaded and the cover is off', async () => {
  const s = makeShell(LINK);
  await s.route();

  assert.equal(s.address(), '/app/notes', 'the ordinary app address');
  assert.equal(s.App.currentApp, 'notes');
  assert.equal(s.App.chromeless, false);
  const iframe = s.frame();
  assert.equal(pathOf(iframe.src), '/week/3', 'launched on the link\'s page');
  assert.ok(s.dom.els.get('app-launch-cover'), 'behind the launch cover');
  assert.equal(s.fetches.filter((u) => u.startsWith('/api/apps/notes')).length, 1);

  s.clock.advance(1000);
  assert.deepEqual(s.opened, [], 'nothing while it loads');
  iframe.onload();
  s.clock.advance(s.AppView.LAUNCH_FADE_MS);
  assert.deepEqual(s.opened, [], 'nor while the cover fades');
  s.clock.advance(40 + s.WAIT - 1);
  assert.deepEqual(s.opened, []);
  s.clock.advance(1);
  assert.deepEqual(s.opened, ['notes'], 'the menu, for this app');
  assert.equal(s.frame(), iframe, 'one frame, one document load');
  assert.equal(pathOf(iframe.src), '/week/3');

  // Once: a later load of that frame, or a later render, opens nothing.
  iframe.onload();
  s.AppView.renderAppTab();
  s.clock.advance(60_000);
  assert.deepEqual(s.opened, ['notes']);
  assert.equal(s.AppView._suggest, null);
});

test('a frame that never loads gets no menu: not when the launch lifts its cover on a timer, not at the cap', async () => {
  const s = makeShell(LINK);
  await s.route();
  s.clock.advance(s.AppView.LAUNCH_REVEAL_CAP_MS + s.AppView.LAUNCH_FADE_MS + 40);
  assert.equal(s.dom.els.get('app-launch-cover'), undefined, 'the launch showed the frame anyway, as it does');
  assert.ok(s.AppView._appFrame().showing('notes'), 'and the frame is "showing": it has a src');
  s.clock.advance(s.WAIT);
  assert.deepEqual(s.opened, [], 'shown is not loaded');

  s.clock.advance(s.AppView.SUGGEST_LINK_CAP_MS);
  assert.deepEqual(s.opened, []);
  assert.equal(s.AppView._suggest, null, 'and past the cap the menu is not owed at all');
  // A load that comes after it is an ordinary load.
  s.frame().onload();
  s.clock.advance(60_000);
  assert.deepEqual(s.opened, []);

  assert.ok(s.AppView.SUGGEST_LINK_CAP_MS > s.AppView.LAUNCH_READY_CAP_MS + s.AppView.LAUNCH_FADE_MS + 40 + s.WAIT,
    'the cap outlasts the launch\'s own last rung, so a cover the launch lifts on a loaded frame is not given up on');
});

test('a frame mounted without a cover waits for its load too', async () => {
  // No launcher record on this device, so nothing is launched eagerly.
  const s = makeShell({ ...LINK, apps: [], detail: { notes: RUNNING } });
  await s.route();
  assert.equal(s.dom.els.get('app-launch-cover'), undefined);
  assert.equal(pathOf(s.frame().src), '/week/3', 'the render builds it on the link\'s page');
  s.clock.advance(2000);
  assert.deepEqual(s.opened, [], 'mounted is not loaded');
  s.frame().onload();
  s.clock.advance(s.WAIT);
  assert.deepEqual(s.opened, ['notes']);
});

test('a frame that loaded while the app\'s record was still out is not waited for again', async () => {
  const s = makeShell({ ...LINK, holdDetail: true });
  await s.route();
  s.load();
  s.clock.advance(s.WAIT);
  assert.deepEqual(s.opened, [], 'loaded, but the app is not confirmed yet');
  s.release();
  await settle();
  assert.deepEqual(s.opened, []);
  s.clock.advance(s.WAIT);
  assert.deepEqual(s.opened, ['notes']);
});

test('a frame the render replaces is waited for again: the load that counts is the document on screen', async () => {
  let minted = 0;
  const s = makeShell({ ...LINK, holdDetail: true, token: () => `tok-${minted += 1}` });
  await s.route();
  const launched = s.frame();
  s.load();
  // The token is minted again before the record lands, so the render's
  // address is not the launch's and it mounts a frame of its own.
  s.AppView._tokenFresh = null;
  await s.AppView.refreshToken('notes');
  s.release();
  await settle();
  assert.notEqual(s.frame(), launched);
  assert.equal(pathOf(s.frame().src), '/week/3', 'still this open\'s first settled frame: on the link\'s page');
  s.clock.advance(s.WAIT * 4);
  assert.deepEqual(s.opened, [], 'the frame that loaded is gone');
  s.frame().onload();
  s.clock.advance(s.WAIT);
  assert.deepEqual(s.opened, ['notes']);
});

test('the menu is owed to the navigation that asked: leaving it drops it for good, coming back included', async () => {
  // The project's Workshop tab and back, before the app has loaded.
  const tab = makeShell(LINK);
  await tab.route();
  await tab.App.switchTab('dev');
  assert.equal(tab.App.currentTab, 'dev');
  assert.equal(tab.frame(), undefined, 'the Workshop has the content area');
  await tab.App.switchTab('app');
  await settle();
  assert.equal(tab.App.currentApp, 'notes');
  assert.equal(tab.App.currentTab, 'app', 'back on the App tab of the same app');
  assert.equal(tab.dom.els.get('app-launch-cover'), undefined);
  tab.frame().onload();
  assert.ok(tab.AppView._appFrame().showing('notes'), 'the app is up, loaded, with no cover: only the navigation is not the link\'s');
  tab.clock.advance(60_000);
  assert.deepEqual(tab.opened, []);

  // The same app's chromeless route and back.
  const full = makeShell(LINK);
  await full.route();
  await full.route({ pathname: '/app/notes/full' });
  assert.equal(full.App.chromeless, true);
  await full.route({ pathname: '/app/notes' });
  assert.equal(full.App.chromeless, false);
  assert.equal(full.App.currentTab, 'app');
  full.load();
  full.clock.advance(60_000);
  assert.deepEqual(full.opened, []);

  // …and that route in an installed app, which keeps the header there.
  const installed = makeShell(LINK);
  installed.sandbox.navigator.standalone = true;
  assert.equal(installed.App._installedDisplay(), true);
  await installed.route();
  assert.notEqual(installed.AppView._suggest, null);
  await installed.route({ pathname: '/app/notes/full' });
  assert.equal(installed.App.chromeless, false, 'under the header still');
  assert.equal(installed.App.currentApp, 'notes');
  assert.equal(installed.AppView._suggest, null, 'the /full route owes no menu, with the header or without');
  await installed.route({ pathname: '/app/notes' });
  installed.load();
  installed.clock.advance(60_000);
  assert.deepEqual(installed.opened, []);

  // Another navigation to the same app (a notification's, a tile's).
  const again = makeShell(LINK);
  await again.route();
  await again.App.navigateToApp('notes');
  await settle();
  again.load();
  again.clock.advance(60_000);
  assert.deepEqual(again.opened, []);

  // Home, and the app again from its tile.
  const home = makeShell(LINK);
  await home.route();
  home.App.navigateHome();
  assert.equal(home.AppView._suggest, null);
  assert.equal(home.AppView._linkStart, null, 'close() drops the link\'s page with it');
  await home.App.navigateToApp('notes');
  await settle();
  assert.equal(pathOf(home.frame().src), '/', 'an ordinary open, at the app\'s root');
  home.load();
  home.clock.advance(60_000);
  assert.deepEqual(home.opened, []);

  // In the moment before the menu, too.
  const late = makeShell(LINK);
  await late.route();
  late.load();
  late.clock.advance(late.WAIT - 1);
  await late.App.switchTab('dev');
  late.clock.advance(60_000);
  assert.deepEqual(late.opened, []);
});

test('an open that fails owes nothing, and a later open of the same app is an ordinary one', async () => {
  const detail = { notes: false };
  const s = makeShell({ ...LINK, detail });
  await s.route();
  assert.equal(s.AppView.appData, null, 'the server would not confirm the app');
  assert.equal(s.AppView._suggest, null, 'dropped as the open settled, not at the cap');
  assert.equal(s.AppView._linkStart, null, 'and so is the page it would have started on');

  // The app answers now (access given, a typo fixed): opened again.
  detail.notes = RUNNING;
  await s.App.navigateToApp('notes');
  await settle();
  assert.equal(pathOf(s.frame().src), '/', 'at its root');
  s.load();
  s.clock.advance(60_000);
  assert.deepEqual(s.opened, [], 'with no menu');
});

test('an open that fails after the menu\'s cap drops the link\'s page too', async () => {
  const detail = { notes: false };
  const s = makeShell({ ...LINK, detail, holdDetail: true });
  await s.route();
  s.clock.advance(s.AppView.SUGGEST_LINK_CAP_MS);
  assert.equal(s.AppView._suggest, null, 'the cap ended the menu');
  assert.equal(s.AppView._linkStart.innerPath, '/week/3', 'the open is still out: the app still starts on the link\'s page');
  s.release();
  await settle();
  assert.equal(s.AppView.appData, null, 'and then the server would not confirm the app');
  assert.equal(s.AppView._linkStart, null, 'so the page goes, with no menu left to carry it');

  // The app answers now, and is opened again.
  detail.notes = RUNNING;
  assert.equal(s.AppView._sendingInnerPath('notes'), null);
  assert.equal(s.AppView._innerPath('notes'), null, 'no frame is built on the link\'s page from here on');
  await s.App.navigateToApp('notes');
  await settle();
  assert.equal(pathOf(s.frame().src), '/', 'an ordinary open, at the app\'s root');
  s.load();
  s.clock.advance(60_000);
  assert.deepEqual(s.opened, []);

  // A page no open ever settled (it never answered) goes with the next navigation.
  const hung = makeShell({ ...LINK, holdDetail: true });
  await hung.route();
  hung.clock.advance(hung.AppView.SUGGEST_LINK_CAP_MS);
  assert.notEqual(hung.AppView._linkStart, null);
  hung.AppView._startSuggestLink('notes', undefined, hung.App._appNavigationGeneration + 1);
  assert.equal(hung.AppView._linkStart, null);
});

test('the link is for a signed-in viewer of an app that has an App tab', async () => {
  const own = makeShell({ ...LINK, detail: { notes: { ...RUNNING, self_hosted: true } } });
  await own.route();
  assert.equal(own.AppView._suggest, null, 'Homeroom\'s own row');
  assert.equal(own.AppView._linkStart, null);
  own.clock.advance(60_000);
  assert.deepEqual(own.opened, []);

  // `?report=app` beside it: the address is a report link, and nothing of the
  // Suggest link is started (tests/suggest-link.test.js has the address).
  const report = makeShell({ search: '?report=app&do=suggest&path=%2Fweek%2F3', hash: '#app/notes' });
  await report.route();
  assert.equal(pathOf(report.frame().src), '/');
  assert.equal(report.AppView._suggest, null);
  assert.deepEqual(report.writes[0], ['replace', '/?report=app#app/notes'],
    'the report link is left on the address for its own reader');
  report.load();
  report.clock.advance(60_000);
  assert.deepEqual(report.opened, []);
});

test('an account asked for a username first (a phone sign-in) still gets the link once it has answered', async () => {
  let asked = 0;
  const s = makeShell({
    ...LINK,
    apps: [{ ...RUNNING, audience: 'open' }],
    user: { id: 7, username: 'user-7', usernameProvisional: true, hasPlatformAccess: true },
  });
  s.sandbox.UsernameFirstRun = { askForPublic: async () => { asked += 1; return true; } };
  await s.route();
  assert.equal(asked, 1, 'the public app asks for a username before it opens');
  assert.equal(pathOf(s.frame().src), '/week/3', 'then the navigation it interrupted runs, with the link');
  s.load();
  s.clock.advance(s.WAIT);
  assert.deepEqual(s.opened, ['notes']);
});

test('the link\'s page is the first launch only: nothing navigates the frame there again', async () => {
  let minted = 0;
  const s = makeShell({ ...LINK, token: () => `tok-${minted += 1}` });
  await s.route();
  s.load();
  const first = s.frame().src;
  assert.equal(pathOf(first), '/week/3');
  assert.deepEqual({ ...s.AppView._linkStart },
    { slug: 'notes', innerPath: '/week/3', generation: s.App._appNavigationGeneration, ok: true, launched: true });
  assert.equal(s.AppView._sendingInnerPath('notes'), null, 'the app is not being sent anywhere any more');
  assert.equal(s.AppView.pendingInnerPath, null, 'and the chromeless route\'s stash never held it');
  // What a later render and the token hand-over ask the frame about is still
  // the document it is on, so a frame that survives them is known and kept.
  assert.equal(pathOf(s.AppView.buildAppIframeSrc()), '/week/3');

  // The 45-minute refresh, for an app that does not take the token through
  // its bridge: the frame is pointed at the app's own start with the new one.
  const tick = s.intervals.find((i) => i.ms === s.AppView.TOKEN_REFRESH_MS);
  assert.ok(tick, 'the open armed the refresh');
  s.AppView._tokenFresh = null;
  await tick.fn();
  const refreshed = new URL(s.frame().src);
  assert.equal(refreshed.pathname, '/', 'the root, as for any app');
  assert.notEqual(refreshed.searchParams.get('token'), new URL(first).searchParams.get('token'));
  assert.equal(s.AppView._linkStart, null);
  assert.equal(pathOf(s.AppView.buildAppIframeSrc()), '/');

  // A frame mounted again by a later render (this harness's frame does not
  // survive one) starts at the root too.
  const r = makeShell(LINK);
  await r.route();
  r.load();
  await r.App.switchTab('dev');
  await r.App.switchTab('app');
  await settle();
  assert.equal(pathOf(r.frame().src), '/');
  assert.equal(r.AppView._linkStart, null);

  // …and so does a reload for a permission the person just granted.
  const g = makeShell(LINK);
  await g.route();
  g.load();
  await g.AppView._renavigateForPermissions('notes');
  assert.equal(pathOf(g.frame().src), '/');
});

test('from another app with this one\'s token already warm, the first document asked for is the link\'s page', async () => {
  const s = makeShell({ hash: '#app/other' });
  await s.route();
  s.load();
  assert.equal(new URL(s.frame().src).origin, 'https://other.apps.example');

  // Warm: the launch below sets the frame's src in the same tick as the route.
  s.AppView._tokenFresh = { slug: 'notes', token: 'tok-warm', at: s.clock.now };
  Object.assign(s.location, { pathname: '/', ...LINK });
  s.App.restoreFromHash();
  const iframe = s.frame();
  assert.equal(new URL(iframe.src).origin, 'https://notes.apps.example', 'launched before the route pass returned');
  assert.equal(pathOf(iframe.src), '/week/3',
    'on the link\'s page: close() dropped the last app\'s state before the link was started, not after');
  await settle();
  assert.equal(s.frame(), iframe, 'and the render adopts that frame: the root is never loaded first');
  assert.equal(pathOf(iframe.src), '/week/3');
  s.load();
  s.clock.advance(s.WAIT);
  assert.deepEqual(s.opened, ['notes']);
});

test('an address that cannot be rewritten is not acted on', async () => {
  const s = makeShell({ ...LINK, replaceThrows: 1 });
  await s.route();
  assert.match(s.location.search, /do=suggest/, 'the link is still on the address: a reload would read it again');
  assert.equal(s.App._heldDoLink(), null, 'so it is not held');
  assert.equal(s.App.currentApp, 'notes', 'the app opens as any app link does');
  assert.equal(pathOf(s.frame().src), '/', 'at its root');
  assert.equal(s.AppView._suggest, null);
  s.load();
  s.clock.advance(60_000);
  assert.deepEqual(s.opened, []);
});
