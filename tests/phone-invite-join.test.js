'use strict';

// An invite's Join with a phone number (#4069's APIs, connected): a private
// member signs up with a phone, so the Join sheet asks for a name and a
// phone first whenever phone sign-in is offered (no username: the handle is
// picked from the name), the code request carries the reCAPTCHA Firebase
// asks a web caller for, an account with no verified phone is not made a
// private member by any of the ways a link is followed, and the waiting room
// lets such an account add one. The joining itself is pinned against
// PostgreSQL in tests/private-member-postgres.test.js, and #4069's own fixes
// (signed-out access, Firebase's error detail, reCAPTCHA) in
// tests/phone-auth-fixes.test.js.
//
// Run with: node --test tests/phone-invite-join.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { message } = require('./lib/platform-i18n');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const express = require('express');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const phoneAuth = require('../src/services/firebase-phone-auth');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const SHEET = 'frontend/src/features/auth/sign-in-sheet.tsx';

async function withServer(app, fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('every way a link is followed asks for a phone or a confirmed email while phone sign-in is offered', () => {
  const offered = /requirePhone: phoneAuth\.offered\(config\)/;
  assert.match(read('src/routes/community-invites.js'), offered, 'Join pressed while signed in');
  assert.match(read('src/routes/community-invites.js'),
    /invites\.joinQueued\(pool, req\.user\.id, \{ requirePhone: phoneAuth\.offered\(config\) \}\)/,
    'the waiting room joining what it was queued on');
  assert.match(read('src/routes/auth.js'), offered, 'the email code');
  assert.match(read('src/routes/sign-in-providers.js'), offered, 'Apple and Google');
  assert.match(read('src/routes/phone-auth.js'), /redeemCarried\(pool, req, res, result\.userId, \{ requirePhone: true \}\)/);
  const svc = read('src/services/community-invites.js');
  assert.match(svc, /async function redeem\(pool, \{ token, user, browser = null, requirePhone = false \}\)/);
  assert.match(svc, /joinAsPrivateMember\(client, user\.id, redemptionId, \{ requirePhone \}\)/);
  assert.match(svc, /const result = await redeem\(pool, \{ token, user, browser, requirePhone \}\);/);
  // Checked before anything joins them, so a refusal leaves the row queued.
  const join = svc.slice(svc.indexOf('async function joinAsPrivateMember('));
  assert.ok(join.indexOf('user_phone_identities') < join.indexOf('apply_community_invite'));
  // A confirmed address is as good as a phone (Evan, 28 Oct 2026): an email
  // code, or Apple or Google vouching for it, sets it.
  assert.match(join, /\(u\.email_confirmed = TRUE AND u\.email IS NOT NULL\)\s+OR EXISTS \(SELECT 1 FROM user_phone_identities p WHERE p\.user_id = u\.id\)/);
  assert.ok(join.indexOf('email_confirmed') < join.indexOf('apply_community_invite'));
  assert.match(svc, /async function joinQueued\(pool, userId, \{ requirePhone = true \} = \{\}\)/);
  assert.match(svc, /const result = await redeem\(pool, \{ token, user, requirePhone \}\);/);
  assert.match(read('src/middleware/auth.js'), /'\/api\/auth\/oauth\/',[\s\S]{0,400}'\/api\/auth\/phone\/',/);
});

test('the invite\'s Join sheet starts with a phone number when the server offers it', () => {
  const { SignInSheet, phoneE164 } = loadTsx(SHEET);
  const render = (props) => renderToHtml(createElement(SignInSheet, {
    open: true, title: 'Join Best brunch spots', intro: '',
    from: 'invite', followInvite: true, onClose() {}, primaryClass: 'pill', ...props,
  }));
  const phone = render({ phone: true, providers: ['apple', 'google'] });
  assert.match(phone, /data-sign-in-sheet="phone"/);
  assert.match(phone, /<label for="sign-in-sheet-name"[^>]*>Your name<\/label>/);
  assert.match(phone, /<label for="sign-in-sheet-phone"[^>]*>Phone number<\/label>/);
  assert.ok(phone.indexOf('sign-in-sheet-name') < phone.indexOf('sign-in-sheet-phone"'), 'the name first, as the canvas draws it');
  // No lead, no line about who sees the number, no separate reCAPTCHA line (#4207).
  assert.doesNotMatch(phone, /No app, no password|sees your|never your number|This is protected by reCAPTCHA|data-sign-in-sheet-recaptcha/);
  assert.doesNotMatch(phone, /<p class="mt-1 text-\[15px\]/, 'an empty lead draws no paragraph');
  assert.doesNotMatch(phone, /sign-in-sheet-provider-username|>Username</, 'no username is asked for');
  // Above the name, one line on who sees it (Evan, 20 Oct 2026): only the
  // group joined, as a provisional handle, and a public app asks for a
  // username first (username-first-run.js askForPublic).
  assert.match(phone, /<p data-sign-in-sheet-name-note=""[^>]*class="text-\[13px\] text-zinc-500 dark:text-zinc-400">Your name is private to the app you are joining\. You will be asked to make a username before using public apps\.<\/p>/);
  assert.ok(phone.indexOf('data-sign-in-sheet-name-note') < phone.indexOf('sign-in-sheet-name"'), 'the line sits above the name');
  assert.match(phone, /id="sign-in-sheet-phone"[^>]*type="tel"[^>]*autoComplete="tel"|id="sign-in-sheet-phone"[^>]*type="tel"/);
  assert.match(phone, />Text me a code</);
  // Under the phone step, past an "or", Apple and Google as the first step
  // draws them, then the email for a new account and the way in for an
  // account made before (#4377; the bring-a-friend Join, Nov 2026).
  assert.match(phone, /<div data-sign-in-sheet-ways=""[^>]*><button type="button" data-sign-in-sheet-to-email-signup=""[^>]*>Sign up with email instead<\/button><p[^>]*>Already on Homeroom\? <a href="#login" data-sign-in-sheet-to-email=""[^>]*>Sign in<\/a><\/p><\/div>/);
  assert.doesNotMatch(phone, /Sign in with email/, 'the old single line is gone from the invite');
  assert.match(phone, /<div data-sign-in-sheet-or=""[^>]*class="[^"]*text-\[13px\][^"]*text-zinc-500[^"]*"><span aria-hidden="true" class="h-px flex-1 bg-\[color:var\(--app-sheet-line\)\]"><\/span>or<span aria-hidden="true" class="h-px flex-1 bg-\[color:var\(--app-sheet-line\)\]"><\/span><\/div>/);
  assert.match(phone, /<button type="button" data-sign-in-provider="apple"[^>]*class="[^"]*rounded-full bg-black[^"]*text-white[^"]*"><svg[\s\S]*?<\/svg>Continue with Apple<\/button>/);
  assert.match(phone, /<button type="button" data-sign-in-provider="google"[^>]*class="[^"]*rounded-full bg-white[^"]*shadow-\[inset_0_0_0_1px_rgba\(0,0,0,0\.15\)\][^"]*"><svg[\s\S]*?<\/svg>Continue with Google<\/button>/);
  const at = (needle) => { const i = phone.indexOf(needle); assert.ok(i >= 0, needle); return i; };
  const order = ['>Text me a code<', 'data-sign-in-sheet-or=', '>Continue with Apple<', '>Continue with Google<', '>Sign up with email instead<', '>Sign in</a>', 'data-terms-notice=', 'data-recaptcha-line='];
  for (let i = 1; i < order.length; i += 1) assert.ok(at(order[i - 1]) < at(order[i]), `${order[i - 1]} before ${order[i]}`);
  assert.doesNotMatch(phone, /Continue with email|Sign in another way/);
  // Inside the app the list is the app's own, and only Google may be on.
  const googleOnly = render({ phone: true, providers: ['google'] });
  assert.match(googleOnly, /data-sign-in-sheet-or=""/);
  assert.match(googleOnly, />Continue with Google</);
  assert.doesNotMatch(googleOnly, /Continue with Apple/);
  // With none set up (production today, previews): no "or", no buttons, the two links.
  const bare = render({ phone: true, providers: [] });
  assert.match(bare, /data-sign-in-sheet="phone"/);
  assert.match(bare, /data-sign-in-sheet-to-email-signup=""[^>]*>Sign up with email instead<\/button>/);
  assert.match(bare, /Already on Homeroom\? <a href="#login" data-sign-in-sheet-to-email=""[^>]*>Sign in<\/a>/);
  assert.doesNotMatch(bare, /data-sign-in-sheet-or|data-sign-in-sheet-providers|data-sign-in-provider=|Continue with/);
  assert.match(bare, /data-recaptcha-line=""/);
  // Google's notice, for the badge the sheet hides, is its own quieter line
  // under the terms (#4379).
  assert.match(phone, /data-terms-notice="recaptcha"[^>]*>By continuing, you agree to Homeroom&#x27;s (<!-- -->)?terms(<!-- -->)? and acknowledge the (<!-- -->)?privacy notice(<!-- -->)?\.<\/p><p data-recaptcha-line=""[^>]*class="[^"]*text-\[12px\][^"]*text-zinc-400[^"]*">Protected by reCAPTCHA · Google (<!-- -->)?<a href="https:\/\/policies\.google\.com\/privacy"[^>]*>Privacy<\/a>(<!-- -->)? · (<!-- -->)?<a href="https:\/\/policies\.google\.com\/terms"[^>]*>Terms<\/a><\/p>/);
  assert.doesNotMatch(phone, /Privacy Policy|Terms of Service|\(reCAPTCHA\)/);
  assert.doesNotMatch(phone, /Use a password|This makes your account/, 'the password is a step on from the email way');
  assert.ok(phone.indexOf('sign-in-sheet-phone"') < phone.indexOf('Continue with Apple'), 'the phone stays first');
  assert.doesNotMatch(phone, /—/);
  // Without the offer it is the sheet it was.
  const before = render({ phone: false, providers: [], intro: 'Sign in or make an account with your email. It takes a minute.' });
  assert.match(before, /data-sign-in-sheet="email"/);
  assert.doesNotMatch(before, /Phone number|Your name|reCAPTCHA|Join with your phone/);

  // The number goes as the server takes it; no country code is guessed.
  assert.equal(phoneE164('+1 (415) 555-0123'), '+14155550123');
  assert.equal(phoneE164('+44 20 7946 0958'), '+442079460958');
  assert.equal(phoneE164('+1.415.555.0123'), '+14155550123');
  assert.equal(phoneE164('4155550123'), null);
  assert.equal(phoneE164('+0 415'), null);
  assert.equal(phoneE164(''), null);
});

test('the sheet\'s phone steps: the code, then the username on the phone\'s own route', () => {
  const src = read(SHEET);
  assert.match(src, /const firstStep: Step = phone \? 'phone' : otherWays;/);
  // "Already on Homeroom? Sign in": the email way, which leads on to the
  // password, whatever is set up (tests/invite-join-sheet.test.js).
  assert.match(src, /data-sign-in-sheet-to-email=""\s+onClick=\{\(e\) => \{ e\.preventDefault\(\); onTake\('sign-in'\); \}\}/,
    'the email way, which leads on to the password, whatever is set up');
  assert.match(src, /const \{ res, data \} = await postPhoneCodeRequest\('\/api\/auth\/phone\/request', value\);/);
  // The token and the body are the shared helper's (./recaptcha.ts), which
  // also earns the Firebase backup's check when the server asks for one.
  const helper = read('frontend/src/features/auth/recaptcha.ts');
  assert.match(helper, /const first = await send\(await phoneRecaptchaToken\(\)\);/);
  assert.match(helper, /body: JSON\.stringify\(\{ phoneNumber, backup: true, \.\.\.\(recaptchaToken \? \{ recaptchaToken \} : \{\}\) \}\)/);
  const verify = src.slice(src.indexOf('const verifyPhone = useCallback'), src.indexOf('const finishAccount = useCallback'));
  assert.match(verify, /fetchSessionMint\('\/api\/auth\/phone\/verify'/);
  assert.match(verify, /sessionInfo: phoneSession\.current,\s+code,\s+\.\.\.\(phoneName\.current \? \{ name: phoneName\.current \} : \{\}\),\s+\.\.\.\(followInvite \? \{ followInvite: true \} : \{\}\),/);
  assert.match(src, /if \(!name\) \{ setError\(translate\('auth:signInSheet\.phone\.nameMissing'\)\);/);
  assert.equal(message('auth:signInSheet.phone.nameMissing'), 'Enter your name.');
  assert.match(verify, /if \(data\.next === 'signed-in'\) \{\s+await finish\(data\.created === true \? 'new' : 'existing'\);/);
  assert.match(verify, /setUsernameVia\('phone'\);\s+setStep\('username'\);/);
  assert.match(src, /fetchSessionMint\(usernameVia === 'phone' \? '\/api\/auth\/phone\/finish' : '\/api\/auth\/oauth\/finish'/);
  assert.match(src, /t\('auth:signInSheet\.phoneCode\.title'\)/);
  assert.equal(message('auth:signInSheet.phoneCode.title'), 'Check your texts');
  assert.match(src, /t\('auth:signInSheet\.phoneCode\.lead', \{ lastDigits: phoneNumber\.slice\(-4\) \}\)/);
  assert.equal(message('auth:signInSheet.phoneCode.lead', { lastDigits: '0123' }), 'We sent a 6-digit code to the number ending 0123.');
  // No line under the code about phones filling it in (Evan, 20 Oct 2026):
  // it does, or it does not.
  assert.doesNotMatch(src, /phoneCode\.autofill/);
  // The landing hands the offer to the invite's sheet only.
  const landing = read('frontend/src/features/auth/landing.tsx');
  assert.match(landing, /const phoneSignIn = waitlistPayload\?\.phone_sign_in === true;/);
  assert.equal((landing.match(/phone=\{phoneSignIn\}/g) || []).length, 1);
  assert.ok(landing.indexOf('phone={phoneSignIn}') < landing.indexOf('{storyOn ? (\n        <SignInSheet'));
  assert.match(read('frontend/src/features/auth/waitlist-shared.tsx'), /phone_sign_in\?: boolean;/);
});

test('one tap on a step\'s main button submits with the keyboard up (#4214)', () => {
  // iPhone Safari: the press blurred the field, the sheet rode down with the
  // keys before the click, and the click landed on nothing. The main buttons
  // keep the field focused through the press, as the composers' Send does.
  const { HOLD_FIELD_FOCUS, SignInSheet } = loadTsx(SHEET);
  let prevented = 0;
  HOLD_FIELD_FOCUS.onMouseDown({ preventDefault() { prevented += 1; } });
  assert.equal(prevented, 1, 'the press moves no focus');
  assert.deepEqual(Object.keys(HOLD_FIELD_FOCUS), ['onMouseDown'], 'only the mousedown: a pointerdown or touch default still taps');
  const src = read(SHEET);
  const submits = src.match(/<button type="submit"[^>]*>/g) || [];
  assert.ok(submits.length >= 7, 'every step has its main button');
  for (const tag of submits) assert.match(tag, /\{\.\.\.HOLD_FIELD_FOCUS\}/, tag);
  const html = renderToHtml(createElement(SignInSheet, {
    open: true, title: 'Join Best brunch spots', intro: '', from: 'invite', followInvite: true,
    phone: true, onClose() {}, primaryClass: 'pill',
  }));
  assert.match(html, /<button type="submit"[^>]*>Text me a code<\/button>/);
  // Google's notice is in the fine print on both steps that run reCAPTCHA
  // (the code step's "Send a new code" asks again), and on no other.
  assert.match(src, /<TermsNotice className="mt-3" recaptcha=\{recaptchaInUse \? RECAPTCHA_LINE : null\} \/>/);
  const email = renderToHtml(createElement(SignInSheet, {
    open: true, title: 'Join Best brunch spots', intro: 'x', from: 'invite', onClose() {}, primaryClass: 'pill',
  }));
  // An invite's email step only makes an account, so it says the terms (#5257).
  assert.match(email, /By continuing, you agree to Homeroom/);
  assert.doesNotMatch(email, /reCAPTCHA|policies\.google\.com/);
});

test('Google\'s script loads only for a phone code, never with the shell', () => {
  const src = read('frontend/src/features/auth/recaptcha.ts');
  assert.match(src, /const SCRIPT_SRC = 'https:\/\/www\.google\.com\/recaptcha\/api\.js\?render=explicit';/);
  assert.match(src, /fetch\('\/api\/auth\/phone\/recaptcha'/);
  assert.match(src, /size: 'invisible',\s+badge: 'inline',/);
  // The site key is read first: no key (Brevo sends the texts, #5840) means
  // no token and no Google script fetched at all.
  assert.match(src, /const siteKey = key \|\| await readSiteKey\(\);\s+if \(!siteKey\) return null;\s+const g = await loadScript\(\);/);
  assert.match(src, /export function phoneRecaptchaInUse\(\): Promise<boolean> \{/);
  assert.doesNotMatch(src, /Both start at once/);
  assert.doesNotMatch(read('frontend/src/head.html'), /recaptcha/i);
  // Only the phone screens reach for it: the sheet and the waiting room's card.
  const users = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(rel);
      else if (/\.(tsx?|jsx?)$/.test(entry.name) && /from '\.\/recaptcha'|features\/auth\/recaptcha/.test(read(rel))) users.push(rel);
    }
  };
  walk('frontend/src');
  assert.deepEqual(users.sort(), [
    path.join('frontend/src/features/auth/add-phone.tsx'),
    path.join('frontend/src/features/auth/sign-in-sheet.tsx'),
  ]);
});

test('a new phone account gives a name: verify finishes it, with a provisional handle picked from the name', () => {
  const { handlesFromName } = require('../src/services/usernames');
  assert.deepEqual(handlesFromName('Lina Park', 1), ['lina_park']);
  assert.deepEqual(handlesFromName('José Álvarez', 1), ['jose_alvarez']);
  assert.match(handlesFromName('Lina', 2)[1], /^lina_[0-9]{3,4}$/, 'then digits, for when it is taken');
  assert.deepEqual(handlesFromName('Al', 1), ['al_member'], 'too short alone');
  assert.deepEqual(handlesFromName('李小龙', 1), ['member'], 'nothing foldable');
  assert.match(handlesFromName('Homeroom Fan', 1)[0], /^member_[0-9]{3,4}$/, 'never a reserved prefix');
  for (const h of handlesFromName('O\'Brien-Smith the Third of Many Names', 4)) assert.match(h, /^[a-z0-9_]{3,32}$/);
  assert.equal(phoneAuth.cleanName('  Lina   Park '), 'Lina Park');
  assert.equal(phoneAuth.cleanName(''), null);
  assert.equal(phoneAuth.cleanName('x'.repeat(41)), null, 'the profile\'s 40');
  assert.equal(phoneAuth.cleanName('a\u0007b'), null);
  const routes = read('src/routes/phone-auth.js');
  const verify = routes.slice(routes.indexOf("router.post('/api/auth/phone/verify'"), routes.indexOf("router.post('/api/auth/phone/finish'"));
  assert.match(verify, /const name = result\.next === 'username' && !invite\?\.public\s+\? phoneAuth\.cleanName\(req\.body\?\.name\) : null;/);
  assert.match(verify, /phoneAuth\.finishWithName\(pool, \{ signupToken: result\.signupToken, name, createSession: mintSession \}\)/);
  assert.ok(verify.indexOf('finishWithName') > verify.indexOf('redeemCarried'), 'the link is followed by the account first');
  assert.ok(verify.indexOf('finishWithName') < verify.indexOf("privateCookie(res, 'hr_phone_signup'"), 'before any username step');
});

test('a signed-in account adds a phone through routes the waiting room can reach', async () => {
  const routes = read('src/routes/phone-auth.js');
  // Limiters first, then the same-origin check (tests/same-site-browser.test.js).
  // A test number skips the text buckets (tests/phone-test-numbers.test.js).
  assert.match(routes, /router\.post\(\s+'\/api\/auth\/phone-link\/request',\s+requireOffered,\s+unlessTestNumber\(phoneOtpRequestLimiter\),\s+unlessTestNumber\(phoneOtpRequestPhoneLimiter\),\s+sameOriginBrowserOnly,\s+signedIn,/);
  assert.match(routes, /router\.post\(\s+'\/api\/auth\/phone-link\/verify',\s+requireOffered,\s+phoneVerifyLimiter,\s+sameOriginBrowserOnly,\s+signedIn,/);
  assert.match(routes, /const linked = await phoneAuth\.linkPhone\(pool, claims, req\.user\.id\);\s+const joined = await communityInvites\.joinQueued\(pool, req\.user\.id\);/);
  // Under /api/auth/, which the platform-access gate leaves open to a waiting
  // account, and outside the pre-login /api/auth/phone/, so the session is read.
  const auth = read('src/middleware/auth.js');
  assert.match(auth, /const GATE_OPEN_PATHS = \[[\s\S]*?'\/api\/auth\/',/);
  assert.equal('/api/auth/phone-link/verify'.startsWith('/api/auth/phone/'), false);
  // Signed out, with the offer off, it answers its own gate.
  const { authMiddleware } = require('../src/middleware/auth');
  const { phoneAuthRoutes } = require('../src/routes/phone-auth');
  const app = express();
  app.use(express.json());
  app.use(authMiddleware({ databaseUrl: 'postgres://nobody@127.0.0.1:1/none' }));
  app.use(phoneAuthRoutes({ firebasePhoneAuthEnabled: false }));
  await withServer(app, async (base) => {
    const res = await fetch(`${base}/api/auth/phone-link/request`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 401, 'no session: the session middleware answers, not the phone route');
  });
});

test('the waiting room: a queued group can be joined now by adding a phone, and lands in its app', () => {
  const { AddPhoneCard } = loadTsx('frontend/src/features/auth/add-phone.tsx');
  const card = renderToHtml(createElement(AddPhoneCard, { groups: ['Best brunch spots'], onJoined() {} }));
  assert.match(card, /data-add-phone="phone"/);
  assert.match(card, />Join Best brunch spots now</);
  assert.match(card, /Add your phone number and you’re in, no waiting\. The group sees your name, never your number\./);
  assert.match(card, /<label for="add-phone-number"[^>]*>Phone number<\/label>/);
  assert.match(card, />Text me a code</);
  assert.match(card, /data-sign-in-sheet-recaptcha=""[^>]*>Protected by reCAPTCHA · Google (<!-- -->)?<a href="https:\/\/policies\.google\.com\/privacy"[^>]*>Privacy<\/a>(<!-- -->)? · (<!-- -->)?<a href="https:\/\/policies\.google\.com\/terms"[^>]*>Terms<\/a><\/p>/);
  assert.doesNotMatch(card, /This is protected by reCAPTCHA|Privacy Policy|Terms of Service/);
  assert.doesNotMatch(card, /—/);
  const two = renderToHtml(createElement(AddPhoneCard, { groups: ['A', 'B'], onJoined() {} }));
  assert.match(two, />Join them now</);
  const src = read('frontend/src/features/auth/add-phone.tsx');
  // The phone and code forms share a slot: each is keyed, or React reuses the
  // number's <input> as the Code field and the number shows up in it (#4143).
  assert.match(src, /<form key="phone" /);
  assert.match(src, /<form key="code" /);
  assert.match(src, /postPhoneCodeRequest\('\/api\/auth\/phone-link\/request', value\)/);
  assert.match(src, /fetch\('\/api\/auth\/phone-link\/verify'/);
  const waiting = read('frontend/src/features/auth/waiting.tsx');
  assert.match(waiting, /setPhoneOffered\(options\?\.phone_sign_in === true\);/);
  assert.match(waiting, /\{phoneOffered && queued\.length \? \(\s+<AddPhoneCard groups=\{queued\.map\(\(q\) => q\.name\)\} onJoined=\{onJoined\} \/>/);
  assert.match(waiting, /if \(host && joined\[0\]\?\.slug\) host\._pendingHash = `\/app\/\$\{joined\[0\]\.slug\}`;\s+void check\(\);/);
  // deepLinkUrl takes that app path as it is.
  assert.match(read('public/js/auth-screens.js'), /if \(value\.startsWith\('\/app\/'\)\) return value;/);
});

test('the waiting room joins what it was queued on when the account may now, and lands in the first app', () => {
  // 28 Oct 2026: somebody who signed up by email from an invite waited here
  // with "Join Ear Trainer now" while a phone was the only way in. A
  // confirmed address lets them in now, without a reload of anything else.
  const waiting = read('frontend/src/features/auth/waiting.tsx');
  assert.match(waiting, /fetch\('\/api\/invite-links\/queued\/join', \{ method: 'POST', credentials: 'same-origin' \}\)/);
  // On show: follow the page's own link, then join, and only list what is
  // left when nothing joined (no flash of the card before the app opens).
  const follow = waiting.slice(waiting.indexOf('const followAndList = useCallback('));
  assert.match(follow, /const joined = await joinQueued\(\);\s+if \(joined\.length\) \{\s+onJoined\(joined\);\s+return;\s+\}\s+await listQueued\(\);/);
  // A pasted link that joins lands in its app too.
  const paste = waiting.slice(waiting.indexOf('const joinWithLink = useCallback('));
  assert.match(paste, /if \(body\?\.status === 'joined' && typeof body\.slug === 'string'\) \{\s+onJoined\(\[\{ slug: body\.slug, name: [^\n]+ \}\]\);\s+return;\s+\}/);
  // Under a path the platform-access gate leaves open to a waiting account,
  // and held to the page itself like every other invite write.
  assert.ok('/api/invite-links/queued/join'.startsWith('/api/invite-links/queued'));
  assert.match(read('src/middleware/auth.js'), /const GATE_OPEN_PATHS = \[[\s\S]*?'\/api\/invite-links\/queued',/);
  assert.match(read('src/routes/community-invites.js'),
    /router\.post\('\/api\/invite-links\/queued\/join', drainGuard, inviteRedeemLimiter, sameOriginBrowserOnly, async \(req, res\) => \{\s+if \(!req\.user\) return res\.status\(401\)/);
});

test('a provisional handle: private groups see it, public places ask for a username first', () => {
  // A public community's invite asks no name: the username step follows the code.
  const { SignInSheet } = loadTsx(SHEET);
  const pub = renderToHtml(createElement(SignInSheet, {
    open: true, title: 'Join Open garden', intro: '',
    from: 'invite', followInvite: true, phone: true, askName: false, onClose() {}, primaryClass: 'pill',
  }));
  assert.match(pub, /<label for="sign-in-sheet-phone"/);
  assert.doesNotMatch(pub, /sign-in-sheet-name|Your name/);
  assert.doesNotMatch(pub, /Nobody sees your number/);
  const landing = read('frontend/src/features/auth/landing.tsx');
  assert.match(landing, /askName=\{!invite!\.project!\.public\}/);
  assert.doesNotMatch(landing, /\bintro=/, 'no line under the title, the phone join included');
  assert.doesNotMatch(landing, /No app, no password/);
  assert.match(read('src/routes/phone-auth.js'), /const name = result\.next === 'username' && !invite\?\.public\s+\? phoneAuth\.cleanName\(req\.body\?\.name\) : null;/);
  assert.match(read('src/services/firebase-phone-auth.js'), /username_provisional_since = NOW\(\),/);

  // Every place a handle would go public refuses a provisional one.
  const server = read('server.js');
  assert.match(server, /if \(provisionalHandle && appRow\.view_visibility === 'public'\) \{\s+return res\.status\(409\)\.json\(usernames\.USERNAME_REQUIRED\);/);
  assert.match(read('src/services/edge-gate.js'), /if \(publicApp && user\.provisional === true\) return null;/);
  assert.match(read('src/services/edge-gate.js'), /mintIdentity\(pool, vis\.appId, identityFor, \{ publicApp: !vis\.viewPrivate, platformPreview: !isProduction/);
  assert.match(read('src/routes/apps.js'), /if \(app\.view_visibility === 'public' && await usernames\.isProvisional\(pool, req\.user\.id\)\) \{\s+return res\.status\(409\)\.json\(usernames\.USERNAME_REQUIRED\);/);
  const svc = read('src/services/community-invites.js');
  assert.match(svc, /if \(invite\.view_visibility === 'public'\s+&& await require\('\.\/usernames'\)\.isProvisional\(client, user\.id\)\) \{\s+await client\.query\('ROLLBACK'\);\s+return \{ ok: false, status: 409, reason: 'username_required' \};/);
  assert.match(read('src/routes/community-invites.js'), /if \(result\.reason === 'username_required'\) \{\s+return res\.status\(409\)\.json\(\{ \.\.\.require\('\.\.\/services\/usernames'\)\.USERNAME_REQUIRED, reason: result\.reason \}\);/);
  const { USERNAME_REQUIRED } = require('../src/services/usernames');
  assert.equal(USERNAME_REQUIRED.code, 'username_required');
  assert.match(USERNAME_REQUIRED.error, /Public places show your username, not your name\./);
  // The choice replaces it once, without a ledger row or a cooldown.
  const profile = read('src/routes/profile.js');
  assert.match(profile, /const result = provisional\s+\? await usernames\.replaceProvisionalUsername\(pool, req\.user\.id, next\)\s+: await usernames\.chooseFirstUsername\(pool, req\.user\.id, next\);/);
  assert.match(read('src/routes/auth.js'), /\(u\.username_provisional_since IS NOT NULL\) AS username_provisional,/);

  // The shell asks before a public app, and on a refused public join.
  const app = read('public/js/app.js');
  // The navigation's own options ride through the ask (#7881: a Suggest
  // link's page and menu, tests/app-launch.test.js).
  assert.match(app, /if \(App\.user\?\.usernameProvisional && !opts\?\.usernameChecked\) \{\s+return App\._navigateAfterUsername\(slug, tab, ref, subTab, opts\);/);
  assert.match(app, /if \(!\(await App\._usernameBeforePublic\(slug\)\)\) \{[\s\S]{0,200}return App\.navigateToApp\(slug, tab, ref, subTab, \{ \.\.\.\(opts \|\| \{\}\), usernameChecked: true \}\);/);
  assert.match(app, /if \(audience !== 'open'\) return true;\s+return !!\(await window\.UsernameFirstRun\?\.askForPublic\?\.\(\)\);/);
  assert.match(app, /await window\.UsernameFirstRun\.publicRetry\(redeem\)/);
  assert.match(read('frontend/src/features/home/home.js'), /const res = desired && retry \? await retry\(write\) : await write\(\);/);
  assert.match(read('frontend/src/features/dev-board/workshop/invite-offer.ts'), /if \(result\.reason === 'username_required'\) \{/);
  const gate = read('frontend/src/features/auth/username-first-run.js');
  const { message } = require('./lib/platform-i18n');
  assert.match(gate, /forPublic \? PlatformI18n\.t\('onboarding:username\.titleForPublic'\) : PlatformI18n\.t\('onboarding:username\.title'\)/);
  assert.deepEqual([message('onboarding:username.titleForPublic'), message('onboarding:username.title')], ['Pick a username', 'Choose your username']);
  assert.match(gate, /\? PlatformI18n\.t\('onboarding:username\.introForPublic'\)/);
  assert.equal(message('onboarding:username.introForPublic'), 'Public apps show this, not your name. Letters, numbers and underscores, 3 to 32 characters.');
  assert.match(gate, /PlatformI18n\.t\('onboarding:username\.notNow'\)\);/);
  assert.equal(message('onboarding:username.notNow'), 'Not now');
  assert.match(gate, /sheet = PlatformUI\.modal\(\{ contentEl: panel, dismissible: forPublic, onDismiss \}\);/);
  assert.match(gate, /if \(body\.code !== 'username_required'\) return res;/);
});
