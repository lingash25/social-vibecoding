/**
 * PRIVATE COMMUNITIES: the page a visitor with no account reads at
 * `/communities` (features/auth/story.tsx COMMUNITIES_PATH), in the guest
 * Discover's place on the landing (features/auth/landing.tsx).
 *
 * WHO IT IS FOR (Evan, 13 Nov 2026). The landing's own pitch is the public
 * library: apps anyone can edit. A private community is a different promise
 * (its maker says who gets in and who approves a change), for somebody who
 * runs a group: friends, a school club, a city's bridge club, a studio
 * collective, a street, a town. So it is a page of its own, behind a door on
 * the landing, and the page the people who go looking for such groups send
 * them. Its job is to let an organizer picture their own group here and
 * start one.
 *
 * VERSION 2, ON VERSION H (10 Dec 2026). The signed-out Home's frame, as a
 * public project's page has it (./guest-project-page.tsx): H's blue bar with
 * its search (the landing's own), the Browse menu down the left from 860px
 * with Private communities as the page it is on (./guest-home.tsx
 * GuestMenu), the page in Home's column, and Home's footer. Top to bottom:
 *   - the hero on H's sky: the headline, Start a community and "or start
 *     from a template", and from 860px a wheel of the apps groups make,
 *     each with what a group did in it (Home's wheel, useWheelTurn);
 *   - Browse templates: a kind of group picks its photograph and its row of
 *     templates, and a search looks through all of them;
 *   - Communities on Homeroom: the first six of the platform's featured
 *     communities (Admin > Featured apps), each with its own picture, words,
 *     members and changes live this week, from the public directory;
 *   - "A new way to run your community." and the green band, Before and Now;
 *   - How it works: A WALK THROUGH A COMMUNITY (HubDemo below), which plays
 *     four scenes in a window of the app: the hub, a change put to the
 *     vote, a comment left on the app itself, and the thread where that
 *     comment becomes a change;
 *   - Who decides: "Nothing ships until your group says yes", the four
 *     approval rules to pick from;
 *   - Bring your group: one sentence about what the group needs.
 *
 * EVERY GROUP, PERSON AND NUMBER ON IT IS MADE UP (the design's own note),
 * BUT THE COMMUNITIES: the wheel's groups and the supper club in the
 * walk-through are made up; Communities on Homeroom are real (above).
 * Templates tagged On Homeroom are kinds of app that run on Homeroom today;
 * the rest are ideas. Its people's handles are constants here, never an
 * account's.
 *
 * ONE WAY IN: every Start, Use template and Use as template
 * opens the landing's own start sheet (`onStart`, noted as 'groups'), and
 * says "Join the waitlist" while new accounts wait, as the bar's does. A
 * featured community's Ask to join is a link to its own page, where its
 * Join is (./guest-project-page.tsx).
 *
 * Its colours are app.css's: H's --gh-* tokens for the frame and the hero,
 * and "THE PAGE ABOUT PRIVATE COMMUNITIES, VERSION H" (`.gc-*`, the small
 * pictures' `.cp-*`) for the rest. The walk-through is a picture of the app
 * and keeps one palette in both modes ("THE PAGE ABOUT PRIVATE COMMUNITIES").
 *
 * Mounted only at its address, never in the prerender, so nothing here is in
 * the landing's first commit.
 */

import { useCallback, useDeferredValue, useEffect, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from 'react';

import {
  AppWindowIcon,
  ArrowRightShortIcon,
  BallotIcon,
  BellIcon,
  BoardIcon,
  BookOpenIcon,
  ChatBubbleTailIcon,
  ChatIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CupIcon,
  EyeIcon,
  FlagIcon,
  HashIcon,
  HomeIcon,
  HomeroomBotIcon,
  PlusIcon,
  SearchIcon,
  SendIcon,
  SparklesIcon,
  Squares2X2Icon,
  UserGroupIcon,
} from '@/components/ui/icons';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Wordmark } from '@/components/ui/wordmark';

import { RichMessage, useMessages } from '../../lib/i18n/react';
import { reducedMotion } from '../../lib/reduced-motion';
import type { MonthActivity } from '../auth/landing';
import { noteSignUpFrom } from '../auth/sign-up-from';
import { CHANGELOG_PATH } from '../auth/story';
import { HomeFooter } from '../home/home-footer';
import { Face, TemplatePicture, type PictureKind } from './community-pictures';
import { featuredApps, projectPath, type GuestApp } from './guest-data';
import { GuestIcon } from './guest-discover';
import { MotionToggle } from './guest-demo';
import { GuestFooterActions, GuestMenu, scrollToPart, useWheelTurn, type MenuAccount, type WheelShape } from './guest-home';

/** The ids the page's own links scroll to. */
export const GROUPS_TEMPLATES_ID = 'guest-groups-templates';
export const GROUPS_HOW_ID = 'guest-groups-how';


/**
 * The walk-through's four scenes, in the order they play. `ms` is how long a
 * scene stays up; `steps` are [milliseconds in, step]: a part of the scene
 * drawn for step k arrives when k is reached, so the steps of a scene count
 * up from 1.
 */
export const SCENES = [
  { key: 'hub', ms: 6400, steps: [[150, 1], [600, 2], [1100, 3], [1500, 4], [2800, 5], [3800, 6]] },
  { key: 'needs', ms: 7200, steps: [[150, 1], [1300, 2], [2300, 3], [3600, 4], [4400, 5]] },
  { key: 'app', ms: 7600, steps: [[300, 1], [1300, 2], [1700, 3], [4000, 4], [4500, 5]] },
  { key: 'workshop', ms: 7400, steps: [[150, 1], [1300, 2], [2600, 3], [3900, 4]] },
] as const;
// The comment is typed out when the third scene reaches this step.
const TYPE_STEP = 3;
// After the pointer leaves the window, the next scene starts this much later.
export const RESUME_MS = 1400;

/** A scene's last step: where it stands once it has played out. */
export function lastStep(scene: number): number {
  const steps = SCENES[scene].steps;
  return steps[steps.length - 1][1];
}

// The supper club's people. Made up, and only ever drawn here.
const MAYA = 'maya.eats';
const SAM = 'samwich';
const LEO = 'leo_bakes';
const PRIYA = 'priyaaa';
const ACTIVE = [MAYA, 'kai', SAM, 'ari.k', LEO];

/** Somebody's face: a brand character or a photograph (`pic`), or an initial. */
function Avatar({ look, children }: { look: string; children?: ReactNode }) {
  return <span className={`hr-av ${look}`} aria-hidden="true">{children}</span>;
}

/**
 * The supper club's own app, as its members made it: this Friday's supper
 * and who is bringing what. Drawn three times (small on the hub, small
 * beside the change, large under the comment), sized by its box's font
 * size. `dessert` is what the comment scene adds to the one open row.
 */
function SupperApp({ dessert }: { dessert?: { className: string; extra: ReactNode } }) {
  const t = useMessages('auth');
  return (
    <div className="sc-app">
      <div className="sc-top"><span className="live">{t('auth:guest.groups.demo.app.when')}</span><span className="meta">{t('auth:guest.groups.demo.app.volume')}</span></div>
      <div className="sc-h">{t('auth:guest.groups.demo.app.title')}</div>
      <div className="sc-chips"><span>{t('auth:guest.groups.demo.app.time')}</span><span>{t('auth:guest.groups.demo.app.place')}</span><span>{t('auth:guest.groups.demo.app.going')}</span></div>
      <div className="sc-list">
        <div className="sc-row"><span className="ini">S</span>{t('auth:guest.groups.demo.app.broth')}<span className="who">{SAM}</span></div>
        <div className="sc-row"><span className="ini">M</span>{t('auth:guest.groups.demo.app.noodles')}<span className="who">{MAYA}</span></div>
        <div className={`sc-row open${dessert ? dessert.className : ''}`}>
          <span className="ini">+</span>{t('auth:guest.groups.demo.app.dessert')}<span className="claim">{t('auth:guest.groups.demo.app.claim')}</span>
          {dessert ? dessert.extra : null}
        </div>
        <div className="sc-row"><span className="ini">L</span>{t('auth:guest.groups.demo.app.drinks')}<span className="who">{LEO}</span></div>
      </div>
    </div>
  );
}

/**
 * A WALK THROUGH A COMMUNITY. Four scenes play in turn in a window of the
 * app; the tab under the window fills while its scene plays. A pointer over
 * the window holds the scene, played out, and leaving starts the next one;
 * a tab jumps to its scene. Somebody who asked for less motion gets each
 * scene played out and still, and moves with the tabs.
 *
 * One state says where it is: the scene, how far its steps have got, and
 * whether it is held. `run` counts every start, so a scene asked for again
 * starts again (its timers and its tab's bar are keyed on it).
 */
function HubDemo({ go }: { go: MutableRefObject<((scene: number) => void) | null> }) {
  const t = useMessages('auth');
  const td = useMessages('dialogs');
  const root = useRef<HTMLDivElement | null>(null);
  const resume = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [at, setAt] = useState({ scene: 0, run: 0, step: 0, held: false });
  const feedback = t('auth:guest.groups.demo.comment.text');
  // How much of the comment has been typed.
  const [typed, setTyped] = useState(0);

  const show = useCallback((scene: number) => {
    if (resume.current) clearTimeout(resume.current);
    setAt((was) => ({ scene: (scene + SCENES.length) % SCENES.length, run: was.run + 1, step: 0, held: false }));
  }, []);
  // The cards under the hero ask for a scene and bring the window into view.
  go.current = (scene) => {
    show(scene);
    root.current?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
  };
  useEffect(() => () => { if (resume.current) clearTimeout(resume.current); }, []);

  useEffect(() => {
    const scene = SCENES[at.scene];
    if (reducedMotion()) {
      // Played out and still: no timer moves it on.
      setTyped(feedback.length);
      setAt((was) => (was.held && was.step === lastStep(was.scene) ? was : { ...was, step: lastStep(was.scene), held: true }));
      return undefined;
    }
    if (at.held) return undefined;
    setTyped(0);
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const [ms, step] of scene.steps) {
      timers.push(setTimeout(() => setAt((was) => ({ ...was, step })), ms));
      if (scene.key === 'app' && step === TYPE_STEP) {
        const each = Math.max(18, Math.min(45, 1900 / Math.max(1, feedback.length)));
        for (let n = 1; n <= feedback.length; n += 1) timers.push(setTimeout(() => setTyped(n), ms + n * each));
      }
    }
    timers.push(setTimeout(() => show(at.scene + 1), scene.ms));
    return () => { for (const timer of timers) clearTimeout(timer); };
  }, [at.scene, at.run, at.held, feedback.length, show]);

  const hold = () => {
    if (reducedMotion()) return;
    if (resume.current) clearTimeout(resume.current);
    setTyped(feedback.length);
    setAt((was) => ({ ...was, step: lastStep(was.scene), held: true }));
  };
  const letGo = () => {
    if (reducedMotion()) return;
    if (resume.current) clearTimeout(resume.current);
    resume.current = setTimeout(() => show(at.scene + 1), RESUME_MS);
  };

  // A part drawn for step `k` of scene `n` has arrived.
  const reached = (n: number, k: number) => at.scene === n && at.step >= k;
  const on = (n: number, k: number) => (reached(n, k) ? ' on' : '');
  const up = (n: number) => (at.scene === n ? ' is-on' : '');
  const nav = (key: string) => (SCENES[at.scene].key === key ? 'hx-nav is-on' : 'hx-nav');

  const club = t('auth:guest.groups.demo.club.name');
  const now = t('auth:guest.groups.demo.now');
  const yes = reached(1, 4) ? 5 : reached(1, 3) ? 4 : 3;
  const typing = reached(2, TYPE_STEP);
  const tabs = [
    t('auth:guest.groups.demo.tab.hub'),
    t('auth:guest.groups.demo.tab.vote'),
    t('auth:guest.groups.demo.tab.comment'),
    t('auth:guest.groups.demo.tab.talk'),
  ];

  return (
    <div ref={root} className={at.held ? 'hr-demo held' : 'hr-demo'} data-guest-groups-demo={SCENES[at.scene].key} role="region" aria-label={t('auth:guest.groups.demo.label')}>
      <div className="hx-win" onMouseEnter={hold} onMouseLeave={letGo}>
        <div className="hx-body">
          <nav className="hx-side" aria-hidden="true">
            <Wordmark className="hx-logo" />
            <span className="hx-nav"><HomeIcon />{t('auth:guest.groups.demo.side.home')}</span>
            <span className="hx-nav"><UserGroupIcon />{t('auth:guest.groups.demo.side.communities')}</span>
            <span className="hx-nav"><HomeroomBotIcon />{t('auth:guest.groups.demo.side.bot')}</span>
            <span className="hx-nav"><ChatIcon />{t('auth:guest.groups.demo.side.messages')}<em>6</em></span>
            <span className="hx-sep" />
            <small>{t('auth:guest.groups.demo.side.projects')}</small>
            <span className="hx-comm"><span className="hx-tile"><CupIcon /></span><span>{club}</span></span>
            <div className="hx-tree">
              <span className={nav('app')}><AppWindowIcon />{t('auth:guest.groups.demo.side.app')}</span>
              <span className={nav('hub')}><Squares2X2Icon />{t('auth:guest.groups.demo.side.hub')}</span>
              <span className={nav('needs')}><BallotIcon />{t('auth:guest.groups.demo.side.needs')}<em>1</em></span>
              <span className={nav('workshop')}><BoardIcon />{t('auth:guest.groups.demo.side.workshop')}</span>
              <span className="hx-nav"><HashIcon />{t('auth:guest.groups.demo.side.general')}</span>
            </div>
          </nav>
          <div className="hx-main">
            <div className="hx-top" aria-hidden="true">
              <span className="hx-search"><SearchIcon />{t('auth:guest.groups.demo.search')}<kbd>⌘K</kbd></span>
              <span className="hx-bell"><BellIcon /><i /></span>
              <Avatar look="pic av-f3 lg" />
            </div>

            {/* The hub: who is here, the app, and what needs you. */}
            <section className={`hr-scene${up(0)}`} data-scene="hub">
              <div className={`hx-title hr-step hr-rise${on(0, 1)}`}>
                <span className="hx-tile lg"><CupIcon /></span>
                <span>{club}<small>{t('auth:guest.groups.demo.club.kind')}</small></span>
              </div>
              <div className={`hx-banner hr-step hr-rise${on(0, 2)}`}>
                <div>
                  <b>{t('auth:guest.groups.demo.hub.banner.title')}</b>
                  <p>{t('auth:guest.groups.demo.hub.banner.body')}</p>
                  <div className="hx-btns">
                    <span className="hx-btn sun">{t('auth:guest.groups.demo.hub.open')} <ArrowRightShortIcon /></span>
                    <span className="hx-btn white">{t('auth:guest.groups.demo.hub.invite')}</span>
                  </div>
                </div>
                <div className="hx-mini-app"><SupperApp /></div>
              </div>
              <div className={`hx-card hx-active hr-step hr-rise${on(0, 3)}`}>
                <span className="hx-stack">
                  <Avatar look="pic av-f1" /><Avatar look="pic av-kai" /><Avatar look="pic av-m3" /><Avatar look="y">A</Avatar><Avatar look="pic av-m4" /><Avatar look="hx-more">+4</Avatar>
                </span>
                <div><b>{t('auth:guest.groups.demo.hub.active')}</b><span>{`${ACTIVE.join(', ')}…`}</span></div>
              </div>
              <div className={`hx-h hr-step hr-rise${on(0, 4)}`}>{t('auth:guest.groups.demo.hub.forYou')}</div>
              <div className={`hx-foryou hr-step hr-rise${on(0, 4)}`}>
                <div className={`hx-tilecard y press${on(0, 6)}`}>
                  <span className="ico"><SparklesIcon /></span>
                  <div><b>{t('auth:guest.groups.demo.side.needs')}</b><span>{t('auth:guest.groups.demo.hub.needs')}</span></div>
                  <em>1</em>
                  <span className={`hr-cursor${on(0, 5)}`} style={{ insetInlineEnd: 30, top: 16 }} />
                </div>
                <div className="hx-tilecard b">
                  <span className="ico"><BoardIcon /></span>
                  <div><b>{t('auth:guest.groups.demo.side.workshop')}</b><span>{t('auth:guest.groups.demo.hub.workshop')}</span></div>
                </div>
              </div>
              <div className={`hx-card hx-thread-row hr-step hr-rise${on(0, 4)}`}>
                <span className="ico"><HashIcon /></span>
                <div><b>{t('auth:guest.groups.demo.hub.chat')}</b><span>{t('auth:guest.groups.demo.hub.chatBy', { name: SAM })}</span></div>
                <span className="hx-stack"><Avatar look="pic av-m3 sm" /><Avatar look="pic av-zoe sm" /><Avatar look="pic av-f4 sm" /></span>
                <span className="hx-count"><ChatBubbleTailIcon />12</span>
              </div>
            </section>

            {/* A change put to the group: try it, vote, and it goes live. */}
            <section className={`hr-scene${up(1)}`} data-scene="needs">
              <div className="hx-title">{t('auth:guest.groups.demo.side.needs')}</div>
              <div className="hx-sub">{t('auth:guest.groups.demo.needs.sub')}</div>
              <div className={`hx-card hx-prop hr-step hr-rise${on(1, 1)}`}>
                <div className="hx-by">
                  <Avatar look="pic av-f1 sm" />
                  <span><RichMessage id="auth:guest.groups.demo.needs.by" values={{ name: MAYA }} components={[<b />]} /></span>
                  <span className="hx-pill blue">{td('dialogs:whoDecides.preset.group_vote.name')}</span>
                </div>
                <h5>{t('auth:guest.groups.demo.needs.change')}</h5>
                <div className="hx-pv">
                  <div className="frame"><SupperApp /></div>
                  <div className="note">
                    <b>{t('auth:guest.groups.demo.needs.tryTitle')}</b>
                    <span>{t('auth:guest.groups.demo.needs.tryBody')}</span>
                    <span className="hx-btn white"><EyeIcon />{t('auth:guest.groups.demo.needs.preview')}</span>
                  </div>
                </div>
                <div className="hx-tally">
                  <span className="hx-stack">
                    <Avatar look="pic av-m3 sm" /><Avatar look="pic av-zoe sm" /><Avatar look="pic av-f4 sm" />
                    <Avatar look={`pic av-f3 sm hr-step hr-pop${on(1, 3)}`} /><Avatar look={`pic av-m4 sm hr-step hr-pop${on(1, 4)}`} />
                  </span>
                  <span className="hx-track"><span className="hx-fill" style={{ width: `${yes * 20}%` }} /></span>
                  <span>{t('auth:guest.groups.demo.needs.tally', { yes, all: 5 })}</span>
                </div>
                <div className="hx-acts">
                  <span className={`hx-btn vote${on(1, 3)}`}>{reached(1, 3) ? t('auth:guest.groups.demo.needs.voted') : t('auth:guest.groups.demo.needs.vote')}</span>
                  <span className="hx-btn line">{t('auth:guest.groups.demo.needs.notYet')}</span>
                  <span className={`hr-cursor${on(1, 2)}`} style={{ insetInlineStart: 36, top: 12 }} />
                  <span className={`hx-pill green hr-step hr-pop${on(1, 5)}`}><CheckIcon />{t('auth:guest.groups.demo.needs.approved')}</span>
                </div>
              </div>
            </section>

            {/* A comment left on the app itself, at the spot it is about. */}
            <section className={`hr-scene${up(2)}`} data-scene="app">
              <div className="hx-cm-bar">
                <span className="ico"><ChatBubbleTailIcon /></span>
                <span><RichMessage id="auth:guest.groups.demo.comment.mode" components={[<b />]} /></span>
                <span className="tog" />
              </div>
              <div className="hx-cm-stage">
                <SupperApp
                  dessert={{
                    className: ` hl hr-step${on(2, 1)}`,
                    extra: (
                      <>
                        <span className={`hx-pin hr-step hr-pop${on(2, 2)}`} />
                        <span className={`hr-cursor${on(2, 1)}`} style={{ insetInlineEnd: '23%', top: 3 }} />
                        <div className={`hx-compose-at hr-step hr-out${on(2, 5)}`}>
                          <div className={`hx-compose hr-step hr-rise${on(2, 2)}`}>
                            <div className="hd"><Avatar look="pic av-f3 sm" />{t('auth:guest.groups.demo.comment.on')}</div>
                            <div className={typing && typed < feedback.length ? 'tx typing' : 'tx'} data-placeholder={t('auth:guest.groups.demo.comment.placeholder')}>{typing ? feedback.slice(0, typed) : ''}</div>
                            <div className="ft">
                              <span>{t('auth:guest.groups.demo.comment.goes')}</span>
                              <span className={`send${on(2, 4)}`}>{t('auth:guest.groups.demo.comment.send')} <SendIcon /></span>
                            </div>
                          </div>
                        </div>
                      </>
                    ),
                  }}
                />
                <div className={`hx-toast hr-step hr-rise${on(2, 5)}`}><span className="ok"><CheckIcon /></span>{t('auth:guest.groups.demo.comment.sent')}</div>
              </div>
            </section>

            {/* The thread where that comment becomes a change. */}
            <section className={`hr-scene${up(3)}`} data-scene="workshop">
              <div className="hx-title">{t('auth:guest.groups.demo.side.workshop')}</div>
              <div className="hx-sub">{t('auth:guest.groups.demo.workshop.sub')}</div>
              <div className={`hx-card hx-ws hr-step hr-rise${on(3, 1)}`}>
                <div className="hx-ws-head">
                  <h5>{t('auth:guest.groups.demo.workshop.title')}</h5>
                  <span className={`hx-pill grey${on(3, 4)}`}>{reached(3, 4) ? t('auth:guest.groups.demo.workshop.upForVote') : t('auth:guest.groups.demo.workshop.feedback')}</span>
                </div>
                <div className="hx-fb">
                  <Avatar look="pic av-f3 lg" />
                  <div className="tx"><span><RichMessage id="auth:guest.groups.demo.workshop.left" components={[<b />, <b />]} /></span>{feedback}</div>
                </div>
                <div className="hx-thread">
                  <div className={`hx-msg hr-step hr-rise${on(3, 2)}`}>
                    <Avatar look="pic av-f1 lg" />
                    <div><b>{MAYA}</b><time>{now}</time><p>{t('auth:guest.groups.demo.workshop.replyMaya')}</p></div>
                  </div>
                  <div className={`hx-msg hr-step hr-rise${on(3, 3)}`}>
                    <Avatar look="k lg"><HomeroomBotIcon /></Avatar>
                    <div>
                      <b>{t('auth:guest.groups.demo.side.bot')}</b><span className="hx-pill blue bot">{t('auth:guest.groups.demo.workshop.botTag')}</span><time>{now}</time>
                      <p>{t('auth:guest.groups.demo.workshop.replyBot')}</p>
                      <span className="hx-btn white"><EyeIcon />{t('auth:guest.groups.demo.workshop.previewChange')}</span>
                    </div>
                  </div>
                  <div className={`hx-msg hr-step hr-rise${on(3, 4)}`}>
                    <Avatar look="lg">P</Avatar>
                    <div><b>{PRIYA}</b><time>{now}</time><p>{t('auth:guest.groups.demo.workshop.replyPriya')}</p></div>
                  </div>
                </div>
                <div className="hx-reply">{t('auth:guest.groups.demo.workshop.replyBox')}<SendIcon /></div>
              </div>
            </section>
          </div>
        </div>
      </div>
      {/* The shared strip (@/components/ui/tabs.tsx) with the landing's own
          story tabs on it: each tab's bar fills while its scene plays. */}
      <Tabs kind="tabs" value={SCENES[at.scene].key} onValueChange={(key) => show(SCENES.findIndex((scene) => scene.key === key))}>
        <TabsList className="hr-tabs" aria-label={t('auth:guest.groups.demo.tabs')}>
          {tabs.map((label, n) => (
            <TabsTrigger
              key={SCENES[n].key}
              value={SCENES[n].key}
              data-guest-groups-tab={SCENES[n].key}
              className={n < at.scene ? 'hr-tab done' : 'hr-tab'}
              activeClassName="is-on"
              style={{ ['--d' as string]: `${SCENES[n].ms}ms` }}
            >
              <span className="bar"><i key={at.scene === n ? at.run : -1} /></span>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  );
}


// ─── Version 2 ─────────────────────────────────────────────────────────────

/** The kinds of group, in the order of their buttons: each one's photograph and glyph. */
export const KINDS = [
  { key: 'friends', photo: 'friends', tint: '#fff6ac', icon: UserGroupIcon },
  { key: 'school', photo: 'school', tint: '#dde7f7', icon: BookOpenIcon },
  { key: 'clubs', photo: 'club', tint: '#e2f2dc', icon: FlagIcon },
  { key: 'biz', photo: 'studio', tint: '#fbe6d5', icon: CupIcon },
  { key: 'hood', photo: 'street', tint: '#e9e2f2', icon: HomeIcon },
] as const;
type KindKey = (typeof KINDS)[number]['key'];

type Tag = 'onHomeroom' | 'template' | 'remix';
/** A template: the catalog key of its words (`guest.groups.tpl.<key>.*`), its picture, its tag and the picture's accent. */
interface Template { key: string; kind: PictureKind; tag: Tag; accent: string }

const tpl = (key: string, kind: PictureKind, tag: Tag, accent: string): Template => ({ key, kind, tag, accent });

/** Each kind of group's templates, in the design's order. */
export const TEMPLATES: Record<KindKey, Template[]> = {
  friends: [tpl('trip', 'trip', 'template', '#3090e1'), tpl('tier', 'tier', 'onHomeroom', '#3090e1'), tpl('findTime', 'calendar', 'onHomeroom', '#3090e1'), tpl('splitBill', 'ledger', 'onHomeroom', '#2c9a4b'), tpl('potluck', 'list', 'onHomeroom', '#b4321e')],
  school: [tpl('studyGuide', 'notes', 'template', '#3090e1'), tpl('studyTimer', 'timer', 'onHomeroom', '#232b43'), tpl('signUp', 'list', 'onHomeroom', '#3090e1'), tpl('clubPoll', 'poll', 'onHomeroom', '#8a80e8'), tpl('lending', 'collection', 'template', '#2c9a4b')],
  clubs: [tpl('runRoute', 'map', 'remix', '#b4321e'), tpl('miles', 'leaderboard', 'onHomeroom', '#b4321e'), tpl('garden', 'garden', 'remix', '#4d6e40'), tpl('harvest', 'collection', 'template', '#4d6e40'), tpl('bookClub', 'calendar', 'onHomeroom', '#8a80e8')],
  biz: [tpl('shifts', 'shifts', 'template', '#b4321e'), tpl('volunteers', 'list', 'onHomeroom', '#2c9a4b'), tpl('eventBoard', 'board', 'template', '#d48eb4'), tpl('supplies', 'list', 'template', '#3090e1'), tpl('teamPoll', 'poll', 'onHomeroom', '#8a80e8')],
  hood: [tpl('toolLibrary', 'list', 'onHomeroom', '#8a80e8'), tpl('streetPotluck', 'list', 'onHomeroom', '#b4321e'), tpl('noticeBoard', 'board', 'onHomeroom', '#ffce4d'), tpl('roster', 'shifts', 'remix', '#2c9a4b'), tpl('fund', 'ledger', 'onHomeroom', '#2c9a4b'), tpl('townPoll', 'poll', 'onHomeroom', '#3090e1')],
};
const ALL_TEMPLATES = Object.values(TEMPLATES).flat();

/** The hero's wheel: a template, the made-up group using it (`names.*`), its size, a face, and what the group did (`wheel.note.*`). */
const WHEEL: { tpl: string; group: string; count: number; face: Parameters<typeof Face>[0]['who']; note: string }[] = [
  { tpl: 'potluck', group: 'supper', count: 12, face: 'f1', note: 'supper' },
  { tpl: 'runRoute', group: 'run', count: 18, face: 'kai', note: 'run' },
  { tpl: 'findTime', group: 'bookClub', count: 9, face: 'zoe', note: 'bookClub' },
  { tpl: 'garden', group: 'gardeners', count: 14, face: 'm3', note: 'gardeners' },
  { tpl: 'shifts', group: 'cafe', count: 7, face: 'f3', note: 'cafe' },
  { tpl: 'studyGuide', group: 'bio', count: 38, face: 'm4', note: 'bio' },
  { tpl: 'trip', group: 'lisbon', count: 6, face: 'kai', note: 'lisbon' },
  { tpl: 'miles', group: 'run', count: 18, face: 'zoe', note: 'miles' },
  { tpl: 'eventBoard', group: 'millbrook', count: 64, face: 'f4', note: 'millbrook' },
  { tpl: 'tier', group: 'lunch', count: 8, face: 'm3', note: 'lunch' },
  { tpl: 'splitBill', group: 'cabin', count: 5, face: 'f1', note: 'cabin' },
  { tpl: 'studyTimer', group: 'chem', count: 24, face: 'm4', note: 'chem' },
];

/** How many featured communities the page shows: the admin's Featured list, in its order (guest-data featuredApps). */
export const COMMUNITIES_MAX = 6;

/** The four presets a community picks from (services/governance-rules.js), in the Who decides dialog's order; a new community starts on the first. */
export const RULES = ['you_or_the_group', 'two_yeses', 'open_floor', 'group_vote'] as const;

/** The hero's wheel of templates: 168px cards, a little wider than tall, one size always (their pictures are drawn at 0.6, app.css). */
const TEMPLATE_WHEEL: WheelShape = { item: '.gc-wheel-c', note: '.gc-wheel-note', min: 168, max: 168, ratio: 0.88, fill: 0.46, rise: 0.58, drop: 0 };

function CommunityWheel() {
  const t = useMessages('auth');
  const root = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [still, setStill] = useState(false);
  const hold = useRef(false);
  const wake = useRef<() => void>(() => {});
  useEffect(() => { setStill(reducedMotion()); }, []);
  useEffect(() => { hold.current = paused; wake.current(); }, [paused]);
  useWheelTurn(root, true, WHEEL, hold, wake, TEMPLATE_WHEEL);
  return (
    <div className="gc-deck">
      <div ref={root} className="gc-wheel" aria-hidden="true">
        {WHEEL.map((item, i) => {
          const one = ALL_TEMPLATES.find((x) => x.key === item.tpl)!;
          return (
            <div key={i} className="gc-wheel-c">
              <div className="gc-wheel-card">
                <span className="gc-wheel-pic">
                  <TemplatePicture kind={one.kind} title={t(`auth:guest.groups.tpl.${one.key}.title` as 'auth:guest.groups.tpl.trip.title')} accent={one.accent} />
                </span>
                <span className="gc-wheel-label">
                  <b>{t(`auth:guest.groups.tpl.${one.key}.name` as 'auth:guest.groups.tpl.trip.name')}</b>
                  <span>{t('auth:guest.groups.wheel.group', { name: t(`auth:guest.groups.names.${item.group}` as 'auth:guest.groups.names.supper'), count: item.count })}</span>
                </span>
              </div>
              <div className="gc-wheel-note">
                <span className="gc-wheel-bubble"><Face who={item.face} />{t(`auth:guest.groups.wheel.note.${item.note}` as 'auth:guest.groups.wheel.note.supper')}</span>
              </div>
            </div>
          );
        })}
      </div>
      {still ? null : (
        <MotionToggle
          className="gh-wheel-motion"
          paused={paused}
          onToggle={() => setPaused((p) => !p)}
          pauseLabel={t('auth:guest.h.wheel.pause')}
          playLabel={t('auth:guest.h.wheel.play')}
        />
      )}
    </div>
  );
}

/** A template's card: its picture, name, line, tag, and Use template. */
function TemplateCard({ item, onUse }: { item: Template; onUse: () => void }) {
  const t = useMessages('auth');
  const w = (part: string) => t(`auth:guest.groups.tpl.${item.key}.${part}` as 'auth:guest.groups.tpl.trip.name');
  const tag = item.tag === 'remix'
    ? t('auth:guest.groups.templates.tag.remix', { name: w('remixOf') })
    : item.tag === 'onHomeroom' ? t('auth:guest.groups.templates.tag.onHomeroom') : t('auth:guest.groups.templates.tag.template');
  return (
    <li className="gc-tcard" data-guest-groups-template={item.key}>
      <span className="gc-tcard-pic"><TemplatePicture kind={item.kind} title={w('title')} accent={item.accent} /></span>
      <span className="gc-tcard-words">
        <h3>{w('name')}</h3>
        <p>{w('body')}</p>
        <span className="gc-tcard-foot">
          <span className={`gc-tag gc-tag-${item.tag}`}>{tag}</span>
          <button type="button" className="gc-tcard-use" data-guest-groups-start="" onClick={onUse}>
            {t('auth:guest.groups.templates.use')}<ArrowRightShortIcon aria-hidden="true" />
          </button>
        </span>
      </span>
    </li>
  );
}

export function GuestCommunities({ waitlist, onStart, apps = null, month = null, onKind = () => {}, account = null, signedIn = false }: {
  /** New accounts wait: every way in says Join the waitlist. */
  waitlist: boolean;
  /** Open the landing's start sheet. */
  onStart: () => void;
  /** The public directory, for the menu's kinds and Most active; null while it loads. */
  apps?: GuestApp[] | null;
  /** The month's figures, for the menu's people box. */
  month?: MonthActivity | null;
  /** A kind picked in the menu: Home, showing that kind. */
  onKind?: (kind: string | null) => void;
  /** Sign in and Sign up at the menu's foot, as on Home. */
  account?: MenuAccount | null;
  /** A waiting account, which is signed in already: no sign-in corner and no footer actions. */
  signedIn?: boolean;
}) {
  const t = useMessages('auth');
  // The walk-through's way to be asked for a scene (HubDemo sets it).
  const go = useRef<((scene: number) => void) | null>(null);
  const rail = useRef<HTMLUListElement>(null);
  const [kind, setKind] = useState<KindKey>('friends');
  const [query, setQuery] = useState('');
  const [rule, setRule] = useState<(typeof RULES)[number]>('you_or_the_group');
  const words = useDeferredValue(query.trim().toLowerCase());

  const start = useCallback(() => { noteSignUpFrom('groups'); onStart(); }, [onStart]);
  const startLabel = waitlist ? t('auth:guest.hero.joinWaitlist') : t('auth:guest.groups.start');
  const toTemplates = () => scrollToPart(GROUPS_TEMPLATES_ID);
  const name = (key: string) => t(`auth:guest.groups.tpl.${key}.name` as 'auth:guest.groups.tpl.trip.name');
  const body = (key: string) => t(`auth:guest.groups.tpl.${key}.body` as 'auth:guest.groups.tpl.trip.body');

  // The featured communities, as Home's wheel takes them (guest-home wheelApps).
  const communities = featuredApps(apps || []).slice(0, COMMUNITIES_MAX);
  const shown = words
    ? ALL_TEMPLATES.filter((x) => `${name(x.key)} ${body(x.key)}`.toLowerCase().includes(words))
    : TEMPLATES[kind];
  const here = KINDS.find((k) => k.key === kind)!;
  const pickKind = (key: KindKey) => {
    setKind(key);
    setQuery('');
    if (rail.current) rail.current.scrollLeft = 0;
  };
  const step = (dir: 1 | -1) => {
    const el = rail.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
    el.scrollBy({ left: dir * rtl * 306, behavior: reducedMotion() ? 'auto' : 'smooth' });
  };

  return (
    <div data-guest-h="" data-guest-groups="" className="gh-page">
      <div className="gh-lay">
        <GuestMenu apps={apps || []} kind={undefined} onKind={onKind} month={month} onHow={() => scrollToPart(GROUPS_HOW_ID)} account={signedIn ? null : account} here="communities" />
        <div className="gh-main">
          <div className="gh-col gc-col">

            {/* THE HERO, on H's sky. */}
            <section className="gc-hero" data-guest-groups-hero="" aria-labelledby="gc-hero-title">
              <div className="gc-hero-words">
                <span className="gc-hero-label">
                  <span className="gc-faces"><Face who="kai" /><Face who="zoe" /></span>
                  {t('auth:guest.groups.label')}
                </span>
                <h1 id="gc-hero-title" className="gc-hero-title">{t('auth:guest.groups.title')}</h1>
                <p className="gc-hero-sub">
                  <RichMessage id="auth:guest.groups.sub" components={[<span />, <strong />]} />
                </p>
                <div className="gc-hero-actions">
                  <button type="button" className="gh-pill gh-pill-sun" data-guest-groups-start="" onClick={start}>
                    <PlusIcon className="gh-pill-plus" strokeWidth="2.4" aria-hidden="true" />
                    {startLabel}
                  </button>
                  <button type="button" className="gc-link" data-guest-groups-to-templates="" onClick={toTemplates}>
                    {t('auth:guest.groups.hero.templates')} ↓
                  </button>
                </div>
              </div>
              <CommunityWheel />
            </section>

            {/* BROWSE TEMPLATES: a kind of group, its photograph and its row. */}
            <section id={GROUPS_TEMPLATES_ID} className="gc-sec" data-guest-groups-templates="" aria-labelledby="gc-templates-title">
              <div className="gc-sec-head">
                <h2 id="gc-templates-title" className="gc-h2">{t('auth:guest.groups.templates.heading')}</h2>
                <label className="gc-search">
                  <span className="sr-only">{t('auth:guest.groups.templates.search')}</span>
                  <SearchIcon className="gc-search-icon" aria-hidden="true" />
                  <input type="search" value={query} onChange={(e) => setQuery(e.currentTarget.value)} placeholder={t('auth:guest.groups.templates.search')} data-guest-groups-search="" />
                </label>
              </div>
              <div className="gc-kinds" role="group" aria-label={t('auth:guest.groups.templates.kinds')}>
                <span className="gc-kinds-label" aria-hidden="true">{t('auth:guest.groups.templates.yourGroup')}</span>
                {KINDS.map((k) => {
                  const Icon = k.icon;
                  return (
                    <button key={k.key} type="button" className="gc-kind" aria-pressed={!words && kind === k.key} data-guest-groups-kind={k.key} onClick={() => pickKind(k.key)}>
                      <Icon aria-hidden="true" />{t(`auth:guest.groups.types.${k.key}.title` as 'auth:guest.groups.types.friends.title')}
                    </button>
                  );
                })}
              </div>
              <div className="gc-browse">
                <div className={`gc-photo gc-photo-${here.photo}`} data-guest-groups-photo={here.key}>
                  <span className="gc-photo-words">
                    <span className="gc-photo-tile" style={{ '--gc-tint': here.tint } as CSSProperties}><here.icon aria-hidden="true" /></span>
                    <b>{t(`auth:guest.groups.types.${here.key}.title` as 'auth:guest.groups.types.friends.title')}</b>
                    <span>{t(`auth:guest.groups.types.${here.key}.body` as 'auth:guest.groups.types.friends.body')}</span>
                  </span>
                </div>
                <div className="gc-rail-col">
                  <div className="gc-rail-head">
                    <span className="gc-count" aria-live="polite">
                      {words ? (
                        shown.length
                          ? <RichMessage id="auth:guest.groups.templates.match" values={{ count: shown.length, n: shown.length, query: query.trim() }} components={[<b />]} />
                          : t('auth:guest.groups.templates.none', { query: query.trim() })
                      ) : (
                        <RichMessage id={`auth:guest.groups.types.${kind}.count` as 'auth:guest.groups.types.friends.count'} values={{ count: shown.length, n: shown.length }} components={[<b />]} />
                      )}
                    </span>
                    <span className="gc-rail-go">
                      <button type="button" className="gc-round" aria-label={t('auth:guest.groups.templates.prev')} onClick={() => step(-1)}><ChevronLeftIcon className="rtl:-scale-x-100" aria-hidden="true" /></button>
                      <button type="button" className="gc-round" aria-label={t('auth:guest.groups.templates.next')} onClick={() => step(1)}><ChevronRightIcon className="rtl:-scale-x-100" aria-hidden="true" /></button>
                    </span>
                  </div>
                  <ul ref={rail} className="gc-rail">
                    {shown.map((item) => <TemplateCard key={item.key} item={item} onUse={start} />)}
                  </ul>
                </div>
              </div>
            </section>

            {/* COMMUNITIES ON HOMEROOM: the platform's featured ones, while the directory has any. */}
            {communities.length ? (
            <section className="gc-sec" data-guest-groups-communities="" aria-labelledby="gc-comms-title">
              <div className="gc-sec-head"><h2 id="gc-comms-title" className="gc-h2">{t('auth:guest.groups.comms.heading')}</h2></div>
              <ul className="gc-comms">
                {communities.map((app) => (
                  <li key={app.slug} className="gc-comm" data-guest-groups-community={app.slug}>
                    <a href={projectPath(app.slug)} className="gc-comm-pic" tabIndex={-1} aria-hidden="true">
                      {app.illustration_url ? (
                        <picture>
                          {app.illustration_dark_url ? <source srcSet={app.illustration_dark_url} media="(prefers-color-scheme: dark)" /> : null}
                          <img src={app.illustration_url} alt="" loading="lazy" draggable={false} />
                        </picture>
                      ) : (
                        <span className="gc-comm-plain"><GuestIcon app={app} size="lg" /></span>
                      )}
                    </a>
                    <span className="gc-comm-words">
                      <span>
                        <b>{app.name}</b>
                        <small>{t('auth:guest.groups.comms.members', { count: app.member_count || 0 })}</small>
                      </span>
                      {app.description ? <span className="gc-comm-about">{app.description}</span> : null}
                      {(app.merged_week || 0) > 0 ? (
                        <span className="gc-live"><i />{t('auth:guest.groups.comms.live', { count: app.merged_week || 0 })}</span>
                      ) : null}
                      <span className="gc-comm-go">
                        <a href={projectPath(app.slug)} className="gc-join" data-guest-groups-join="">{t('auth:guest.groups.comms.join')}</a>
                        <button type="button" className="gc-link gc-link-quiet" data-guest-groups-start="" onClick={start}>{t('auth:guest.groups.comms.useTemplate')}</button>
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            ) : null}

            {/* A NEW WAY TO RUN YOUR COMMUNITY, then Before and Now on the green. */}
            <div className="gc-rule" role="note">
              <i aria-hidden="true" />
              <p><RichMessage id="auth:guest.groups.newWay" components={[<mark />]} /></p>
              <i aria-hidden="true" />
            </div>
            <section className="gc-green" data-guest-groups-one="" aria-labelledby="gc-one-title">
              <div className="gc-green-words">
                <h2 id="gc-one-title" className="gc-h2 gc-h2-lg">{t('auth:guest.groups.one.heading')}</h2>
                <p>{t('auth:guest.groups.one.body')}</p>
              </div>
              <div className="gc-then">
                <div className="gc-before">
                  <span className="gc-caps">{t('auth:guest.groups.one.before')}</span>
                  <span className="gc-organizer"><Face who="zoe" className="lg" /><b>{t('auth:guest.groups.one.organizer')}</b></span>
                  {['sheet', 'chasing', 'reminders', 'alone'].map((k) => (
                    <s key={k}>{t(`auth:guest.groups.one.chore.${k}` as 'auth:guest.groups.one.chore.sheet')}</s>
                  ))}
                </div>
                <div className="gc-now">
                  <span className="gc-caps">{t('auth:guest.groups.one.now')}</span>
                  {([['kai', 'Kai', 'dessert'], ['f1', 'Maya', 'time'], ['m3', 'Jon', 'veggie'], ['zoe', 'Zoe', 'voted']] as const).map(([face, who, k]) => (
                    <span key={k} className="gc-helper">
                      <Face who={face} />
                      <span><RichMessage id={`auth:guest.groups.one.helper.${k}` as 'auth:guest.groups.one.helper.dessert'} values={{ name: who, count: 8 }} components={[<b />]} /></span>
                    </span>
                  ))}
                </div>
              </div>
            </section>

            {/* HOW IT WORKS: the walk through a community. */}
            <section id={GROUPS_HOW_ID} className="gc-sec" data-guest-groups-how="" aria-labelledby="gc-how-title">
              <div className="gc-sec-head gc-sec-head-col">
                <h2 id="gc-how-title" className="gc-h2">{t('auth:guest.groups.how.heading')}</h2>
                <p>{t('auth:guest.groups.how.sub')}</p>
              </div>
              <div className="gc-how" data-guest-groups-hub="">
                <HubDemo go={go} />
              </div>
            </section>

            {/* WHO DECIDES: the four approval rules. */}
            <section className="gc-decides" data-guest-groups-decides="" aria-labelledby="gc-rules-title">
              <div className="gc-decides-words">
                <h2 id="gc-rules-title" className="gc-h2 gc-h2-lg"><RichMessage id="auth:guest.groups.rules.heading" components={[<mark />]} /></h2>
                <p>{t('auth:guest.groups.rules.sub')}</p>
              </div>
              <div className="gc-rules" role="radiogroup" aria-label={t('auth:guest.groups.rules.label')} data-guest-groups-rules="">
                {RULES.map((key, n) => (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={rule === key}
                    tabIndex={rule === key ? 0 : -1}
                    className="gc-rule-opt"
                    data-guest-groups-rule={key}
                    onClick={() => setRule(key)}
                    onKeyDown={(e) => {
                      const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
                      if (!d) return;
                      e.preventDefault();
                      const next = RULES[(n + d + RULES.length) % RULES.length];
                      setRule(next);
                      (e.currentTarget.parentElement?.querySelector(`[data-guest-groups-rule="${next}"]`) as HTMLElement | null)?.focus();
                    }}
                  >
                    <i className="gc-radio" aria-hidden="true" />
                    <h3>{t(`auth:guest.groups.rules.${key}.name` as 'auth:guest.groups.rules.you_or_the_group.name')}</h3>
                    <span className="gc-rule-line">{t(`auth:guest.groups.rules.${key}.line` as 'auth:guest.groups.rules.you_or_the_group.line')}</span>
                    {n === 0 ? <span className="gc-default">{t('auth:guest.groups.decides.default')}</span> : null}
                  </button>
                ))}
              </div>
            </section>

            {/* BRING YOUR GROUP. */}
            <section className="gc-close" data-guest-groups-closing="" aria-labelledby="gc-close-title">
              <div className="gc-close-words">
                <span className="gc-faces gc-faces-lg"><Face who="kai" /><Face who="zoe" /><Face who="f1" /><Face who="m3" /></span>
                <h2 id="gc-close-title" className="gc-h2 gc-h2-lg">{t('auth:guest.groups.closing.title')}</h2>
                <p>{t('auth:guest.groups.closing.body')}</p>
              </div>
              <form className="gc-need" onSubmit={(e) => { e.preventDefault(); start(); }}>
                <label htmlFor="gc-need-field">{t('auth:guest.groups.closing.need')}</label>
                <span className="gc-need-row">
                  <input id="gc-need-field" placeholder={t(`auth:guest.groups.types.${kind}.prompt` as 'auth:guest.groups.types.friends.prompt')} data-guest-groups-need="" />
                  <button type="submit" className="gc-need-go" data-guest-groups-start="">{startLabel}</button>
                </span>
                <span className="gc-need-or">
                  <RichMessage id="auth:guest.groups.closing.or" components={[<button type="button" className="gc-link" onClick={toTemplates} />]} />
                </span>
              </form>
            </section>
          </div>
        </div>
      </div>
      <HomeFooter
        id="guest-groups-footer"
        actions={signedIn ? undefined : <GuestFooterActions onStart={start} />}
        small={<a href={CHANGELOG_PATH} data-landing-story-changelog="">{t('auth:guest.h.changelog')}</a>}
      />
    </div>
  );
}
