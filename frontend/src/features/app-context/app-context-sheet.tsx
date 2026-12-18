/**
 * #apps-switcher-sheet — the menu behind the header's Homeroom mark (#1443, #2784).
 *
 * ── The rule ───────────────────────────────────────────────────────────
 *
 * ONE CONTROL NAMES WHERE YOU ARE, AND ITS MENU LISTS EVERYWHERE YOU CAN
 * GO. Everything in here has its own page. Nothing that isn't a destination
 * belongs in this sheet at all — an inbox's CONTENTS are not a destination,
 * which is why the notifications list is a sheet of its own and only the
 * Messages ROW is here. A row that is neither is the signal this menu is
 * decaying back into the hamburger it replaced.
 *
 * ── Wallet and Validator are the rule bent on purpose (#2382) ──────────
 *
 * On the native app the menu also lists Wallet and Validator, under Profile.
 * Neither has a page of its own: Wallet opens the kit sheet Profile's
 * #account-row-wallet opens, and Validator lands on Settings › Homeroom app,
 * where block production is asked for. They were kept OUT of this menu once,
 * on exactly the rule above (see ../profile/account-panel.tsx), and that left
 * the two things a phone member most often comes back for two screens deep —
 * behind Profile, or behind Settings › Advanced. An admin asked for them here
 * (#2382), and the cost is bounded: two rows, native only, each going to one
 * place. Profile and Settings keep theirs; these are extra ways in, not moves.
 * A third row that reports rather than navigates is still the decay signal.
 *
 * ── What #1431 built and what #1443 changed ────────────────────────────
 *
 * #1431 made this the Apps sheet: a title row with "Create New", a strip of
 * the viewer's apps, and a `Home | Explore` footer, presented as a kit bottom
 * sheet on touch by ./app-context-controller.js. All of that is kept — the
 * lifecycle, the strip, the create action.
 *
 * What changed is that it now carries the platform's destinations too, so it
 * is reachable from every screen rather than only from inside an app. The two
 * footer buttons became the first two rows of that list, and `canOpen`'s
 * `!!slug` gate went with the chip's — a menu you can only open inside an app
 * is not a way to get to an app.
 *
 * ── The app's own views: a row, not a control (#2761) ──────────────────
 *
 * App / Board / Activity sat here for one round of #1443, moved out to the
 * Improve panel, and came back as an App | Workshop segmented control when
 * that panel retired (#2718 review). The owner's call in #2761 was that it
 * should not be a toggle at all: the Workshop is one more place this menu
 * goes, so it is a row in the list like the others ("Go to community hub"
 * since #3287, the page it opens on), and
 * nothing replaces the App segment — the parked app on the bar (#2762) is
 * how you get back to a running app.
 *
 * The app's general chat spent one round here as a fourth row, because
 * Activity had taken its name and it was otherwise reachable only from a
 * notification. It is not here now: it belongs to the board, which carries it
 * as a card on the kanban and as an activity row in the Feed (see
 * ../dev-board/discussion-store.ts). A menu that lists the app's chat beside
 * Home and Settings is answering the WHICH-PART-OF-THIS-APP question in the
 * one place that exists to answer WHICH APP.
 *
 * ── Why the strip is horizontal, and why that is the scroll fix ────────
 *
 * The first cut of this menu (on the superseded #1436 branch) made the apps a
 * VERTICAL list, and with the 39 apps on a real account that list ran to
 * ~1800px inside an 844px panel: Home, Discover, Messages, Profile and
 * Settings were pushed past the fold and CLIPPED, with no scroller anywhere
 * to reach them. That is what "the menu is missing home and profile" was.
 *
 * #1431's horizontal strip makes the bug structurally impossible instead of
 * fixing it: 39 apps occupy exactly the vertical space that 2 do, so the
 * destinations below can never be pushed anywhere. The strip scrolls
 * sideways; the DESTINATIONS get the vertical scroller, so on a short
 * viewport they give way rather than clip. Nothing here is ever unreachable,
 * at any app count and any height.
 *
 * ── Where it comes from, per surface ───────────────────────────────────
 *
 * Three presentations, one always-mounted element, all of them in app.css
 * (the `#apps-switcher-sheet` block): a kit bottom sheet on touch, a CSS
 * bottom sheet below `sm`, and at `sm`+ for a mouse a POPOVER anchored under
 * the Homeroom mark that opened it, undimmed, like the dev board's vote
 * popover (#2784). That last one was a right-edge rail like the notifications
 * sheet, then a dropdown centred under the header's title chip — stranded in
 * the middle of the screen once the trigger moved to the mark. Those rails
 * are lists with no natural end; this is a menu, and a menu belongs under its
 * trigger. Nothing in here changes with the presentation — the markup is one
 * panel and the CSS decides where it is. The one measurement, the mark's
 * rect, lives in ./index.tsx beside the Escape binding, and reaches the CSS as
 * two custom properties the desktop rule reads.
 *
 * ── Same MATERIAL as the two rails, different SHAPE ────────────────────
 *
 * It wears `.dc-lift dc-lift-panel`, which is the frosted fill, the hairline
 * colour and bounded lift shadows the Improve and notifications rails wear.
 * Below `sm` OverlayScrim paints the surrounding dim through a rounded
 * cutout, keeping the glass over an undimmed page; at `sm`+ the popover casts
 * no dim at all (lib/overlay-scrim.js skips it), the way the kit's own
 * desktop menus do.
 *
 * Blurred text behind a menu can read as a smudge rather than as depth, and
 * the popover sits over content rather than page margin. If that ever needs
 * fixing it is this surface's fill alpha, not the mechanism.
 * That is the whole of what it takes from them, and it is deliberate that it
 * is not more: `.dc-lift` rounds a DOCKED sheet — 1.75rem on the corners that
 * meet the page, square on the ones that run off the display — and at `sm`+
 * this thing docks to nothing. It hangs off the mark, so all four of its
 * corners are real and it keeps the kit's own 12px menu radius
 * (`--un-radius-card`) and the `--brand-line` hairline. Below `sm` it IS floor-docked, and there it takes the pane's
 * 1.75rem top corners like the other two.
 *
 * What this replaced was `bg-white dark:bg-zinc-900` with a zinc hairline and
 * `shadow-2xl` — a heavier, greyer drop than the lift's, and the last of the
 * pre-lift panel look in the shell's floating surfaces.
 *
 * First render is the prerender: closed, no apps, no app-scoped rows.
 */

import { OverlayScrim } from '../../lib/overlay-scrim-view';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useIsomorphicLayoutEffect } from '../../lib/legacy-dom';
import type { SheetResult } from '../../lib/sheet';

import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FlagIcon,
  InfoCircleIcon,
  PhonePlusIcon,
  PlayIcon,
  PlusWideIcon,
  TerminalIcon,
  UserGroupIcon,
  XIcon,
} from '@/components/ui/icons';

import { AboutPane, ExternalMark } from './about-pane';
import { offeringGoToHomeroom, owedHomeWalk, useAboutApp, usePlatformAbout } from './about-data';
import { versionRowText } from './about-model';
import { InvitePane, inviteTitle } from './invite-pane';
import { isNativeApp } from '../mobile-install/environment';
import { InstallStepsSheet } from '../mobile-install/install-steps-sheet';
import type { MobileOs } from '../mobile-install/detect';
import { homeroomHomeScreen, openHomeroomInBrowser, takeArrival } from '../mobile-install/homeroom-home-screen';
import { useMessages } from '../../lib/i18n/react';
import { useStoreState } from '../../lib/use-store-state';
import { ImproveQuickActions, UpdateStatus } from '../improve/actions';
import { prepareComment } from '../improve/suggest-shortcut';
import { openReport } from '../dialogs/report';
import { waitlistOptions } from '../auth/waitlist-shared';
import { improveStore } from '../improve/improve-store.js';
import { Improve } from '../improve/improve-controller.js';
import { appContextStore } from './app-context-store.js';
import { AppContext } from './app-context-controller.js';
import { recordAppUse } from './app-recency';
import { hydrateNeedsSeen, unseenNeeds } from '../workshop/needs-seen';
import { navStore } from '../nav/nav-store.js';
import { useBackSlot } from '../header/platform-header';
import { readInterfaceMode } from '../settings/interface-mode';
import { botNewAddress, goBotAddress } from '../ai/door';
import { platformSlug } from '../messages/channel-hub';
import { carryLiveStartToNewChat } from '../messages/new-chat-carry';
import { offersLive } from '../messages/new-thread';

/**
 * The keyboard's ring on a row of this menu (#5927): drawn inside the row,
 * in the accent, and a step lighter on the dark theme, where the browser's
 * own outline was hard to find on the frosted glass. Focus only; a tap
 * draws nothing.
 */
const FOCUS_RING = 'outline-none focus-visible:ring-2 focus-visible:ring-inset '
  + 'focus-visible:ring-violet-500 dark:focus-visible:ring-violet-400';

const ROW = 'flex items-center gap-3 px-5 min-h-[44px] text-sm '
  + 'text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 '
  + 'transition-colors ' + FOCUS_RING;

/**
 * A section label's TYPE, without the row it sits in.
 *
 * Split out because the Apps label cannot use SECTION: it shares its row with
 * Create New and the close button, so the row owns the padding and the label
 * owns only how it reads. Two constants rather than one string repeated, so
 * "the same as the other section labels" stays true by construction — it was
 * a `text-lg font-semibold` title until #1443's menu grew more labels
 * underneath it, and a heading above a list of labels reads as a different
 * kind of thing from the labels themselves.
 */
const SECTION_TYPE = 'text-[0.7rem] font-semibold uppercase tracking-wide '
  + 'text-zinc-400 dark:text-zinc-500';

/**
 * A second pane's way back: the header's back disc (BACK_BTN_CLASS in
 * ../header/platform-header.tsx, and the Workshop's `.dev-ws-page-back`),
 * drawn at 36px with the kit's 44pt hit box. `un-touch-target` last, as
 * there: its ::after grows the hit box, never the disc.
 */
const BACK_DISC = 'shrink-0 inline-flex items-center justify-center w-9 h-9 rounded-full'
  + ' border border-[color:var(--brand-line)] bg-[color:var(--brand-tint)]'
  + ' text-[color:var(--brand-ink)] un-touch-target';

/** A section label that owns its whole row. */
const SECTION = 'px-5 pt-4 pb-1 ' + SECTION_TYPE;

/**
 * One destination. An ANCHOR, always — whether clean-path or fragment-routed,
 * cmd/ctrl click, middle-click and "open in new tab" all have to work, the same
 * reason #back-btn is an <a>. `dismissForNav` closes the sheet on a plain
 * activation; a modified click never reaches it because the browser handles
 * it natively.
 */
/**
 * A row's INSIDES — the glyph, the label, anything trailing, the chevron.
 *
 * Split out because this menu has row shapes that have to read as one kind
 * of thing: two of them are <button>s (About, which is a second pane
 * of this sheet rather than an address, and Improve, which opens a panel) and
 * the rest are <a>s. One fragment is what keeps "the buttons look like the
 * links" true by construction rather than by copies staying in step.
 */
function RowBody({ icon, label, trailing, sub, external }: {
  icon: ReactNode;
  label: string;
  trailing?: ReactNode;
  // Audit D07: a line under the label, for a phrase that would otherwise
  // share the row with it and cut it ("Go to com… 1 decision waiting on you").
  sub?: ReactNode;
  // A row that leaves Homeroom (#5927): the browser, or another site. It
  // ends in the external-link glyph rather than the chevron every row
  // inside the platform ends in, and says so to a screen reader.
  external?: boolean;
}): ReactNode {
  return (
    <>
      <span className="shrink-0 [&>svg]:h-5 [&>svg]:w-5 text-zinc-500 dark:text-zinc-400" aria-hidden="true">
        {icon}
      </span>
      {sub ? (
        <span className="flex-1 min-w-0">
          <span className="block truncate font-medium">{label}</span>
          {sub}
        </span>
      ) : <span className="flex-1 min-w-0 truncate font-medium">{label}</span>}
      {trailing}
      {external ? <ExternalMark /> : (
        <ChevronRightIcon className="w-4 h-4 shrink-0 text-zinc-300 dark:text-zinc-600" aria-hidden="true" />
      )}
    </>
  );
}

/**
 * The Homeroom build THIS document loaded (App.loadedPlatformSha, read off
 * the page at boot), as a short commit. Not the server's: after a deploy a
 * tab still running the previous shell would otherwise name a build it is
 * not running, which is the wrong number for a bug report (#5927). Null
 * when the shell has not recorded one; the about read is the fallback.
 */
function loadedPlatformShort(): string | null {
  if (typeof window === 'undefined') return null;
  const sha = (window as unknown as { App?: { loadedPlatformSha?: unknown } }).App?.loadedPlatformSha;
  return typeof sha === 'string' && /^[0-9a-f]{7,40}$/i.test(sha) ? sha.slice(0, 7) : null;
}

/**
 * A row's plain activation: WRITE THE ADDRESS, THEN CLOSE THE MENU (#3071).
 *
 * The menu holds a record in the browser's history while it is open, so the
 * device's Back closes it (../../lib/sheet.ts). Closing hands that
 * record back as a NAVIGATING release, which spends it one task later if the
 * page is still standing on it (../../lib/back-stack.ts). Left to the
 * anchor's default action, the navigation was written AFTER this handler
 * returned, and nothing ties it to the release's task: wherever the link's
 * own navigation arrives later than that task, the release saw the page still
 * on its record and queued a Back, the conversation opened, and the Back
 * took it away again. That is "the screen flickers and the session never
 * opens", from every screen that follows the link (Home, Messages, an app's
 * Workshop). Inside a running app the side panel takes the same link in its
 * capture-phase click handler and nothing is navigated, which is why the rows
 * worked there.
 *
 * So the row writes the address itself, synchronously, before the menu
 * closes: by the time the release looks, the page is on the new entry and
 * the record stays under it, which lib/back-stack.ts passes through on the
 * way back. A click something else already took (the side panel,
 * `defaultPrevented`) only closes the menu, and a modified click never gets
 * here as a navigation of ours: the browser opens its tab.
 */
/**
 * Where the "Go to community" row opens the project page: always the hub
 * (#7049). It opened the project's Needs you list while the row's badge
 * counted decisions waiting on the viewer (#5927 item 3), but the row says
 * "Go to community", and every other door to a community opens its hub. The
 * `owed` figure stays in the signature for callers, and the badge still shows
 * it; where the row goes no longer depends on it.
 */
/** The menu's figure in words: a message id and its values (owedWords). */
export type OwedWords = { id: string; values: Record<string, number> };

/**
 * WHAT THE FIGURE COUNTS (phone review #22, 23 Nov 2026). Within minutes the
 * same project read "10 to vote" on its hub and "17 decisions waiting on
 * you" here, with nothing to say they count different things: the hub
 * counts votes, and this figure (GET /api/workshop/counts `needs`) is votes
 * and Homeroom bot's questions on your requests together. Its `owed` names
 * each one (`proposal:…`, `governance:…`, `question:…`), so the line says
 * both in the hub's own words: "10 to vote · 7 to answer". `total` is the
 * figure already less what was swiped past (unseenNeeds), which only ever
 * takes off votes. Without the list (an older server) the one figure keeps
 * its old words, which say decisions. Pure but for the seen record.
 */
export function owedWords(slug: string, total: number, owed: readonly string[] | null | undefined): OwedWords | null {
  if (!owed || !owed.length) return null;
  const questions = owed.filter((key) => String(key).startsWith('question:')).length;
  const votes = Math.max(0, total - questions);
  if (votes && questions) return { id: 'agent:appContext.row.owedBoth', values: { votes, questions, count: votes } };
  if (questions) return { id: 'agent:appContext.row.owedAnswer', values: { count: questions } };
  return { id: 'agent:appContext.row.owedVote', values: { count: votes } };
}

export function communityRowPlace(owed: number | null): 'status' {
  return 'status';
}

/**
 * The row's link, for whatever the browser does with it itself: a new tab,
 * a middle click, a copied address. It is the Hub's own address whatever the
 * badge says, so a tab opened from the row lands where a plain tap does
 * (#7049).
 */
export function communityRowHref(slug: string | null | undefined, owed: number | null): string {
  if (!slug) return '#';
  // The Hub's own address (App._placeAddress), so a new tab lands where a
  // plain tap does: a bare /workshop opens the Workshop.
  return `#app/${encodeURIComponent(slug)}/dev/hub`;
}

/**
 * A press on the row. Only a plain click is ours: it lands on the community's
 * hub (AppView._landOnHub, #7049), then follows the page's own address in
 * place. A modified or middle click, or one something else took, changes
 * nothing on this page, and the browser opens the link.
 *
 * ITS MENU CLOSES A TICK LATER (the ordering it has always had). Closing
 * publishes `open: false` synchronously (flushSync), which tears the row
 * down, while the browser reads the link once this handler returns. Deferred,
 * the close comes after that read, so a new tab opens the address the person
 * saw.
 */
export function openCommunityRow(e: React.MouseEvent, slug: string | null | undefined, owed: number | null): void {
  if (!isPlainClick(e)) {
    deferCommunityRowClose();
    return;
  }
  if (slug) {
    const view = (window as any).AppView;
    view?._landOnHub?.(slug);
  }
  followThenDismiss(e, slug ? `#app/${encodeURIComponent(slug)}/workshop` : '#');
}

/**
 * The close a modified click put off, for THIS opening of the menu only: if
 * the menu closes another way before the tick (and maybe opens again), the
 * pending close is dropped rather than shutting the new one, and the sheet's
 * unmount drops it too.
 */
let pendingRowClose: { timer: ReturnType<typeof setTimeout>; off: () => void } | null = null;

export function cancelCommunityRowClose(): void {
  if (!pendingRowClose) return;
  clearTimeout(pendingRowClose.timer);
  pendingRowClose.off();
  pendingRowClose = null;
}

function deferCommunityRowClose(): void {
  cancelCommunityRowClose();
  if (!appContextStore.get().open) return;
  const off = appContextStore.subscribe(() => {
    if (!appContextStore.get().open) cancelCommunityRowClose();
  });
  const timer = setTimeout(() => {
    cancelCommunityRowClose();
    AppContext.dismissForNav();
  }, 0);
  pendingRowClose = { timer, off };
}

// The click followThenDismiss below follows itself: the button alone, not
// one something else took.
function isPlainClick(e: React.MouseEvent): boolean {
  return !(e.defaultPrevented || e.nativeEvent.defaultPrevented || e.button !== 0
    || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
}

function followThenDismiss(e: React.MouseEvent, href: string): void {
  if (e.defaultPrevented || e.nativeEvent.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey
    || !href.startsWith('#') || href === '#') {
    AppContext.dismissForNav();
    return;
  }
  e.preventDefault();
  // The same address again is nothing to navigate: the menu just closes.
  if (window.location.hash !== href) window.location.hash = href;
  AppContext.dismissForNav();
}

function MenuRow({
  id, href, icon, label, trailing, sub, onClick, elRef, shipsHidden, dataContextRow,
}: {
  id: string;
  // Names the destination for selectors that key on it rather than on the id.
  dataContextRow?: string;
  href: string;
  icon: ReactNode;
  label: string;
  trailing?: ReactNode;
  sub?: ReactNode;
  onClick?: (e: React.MouseEvent) => void;
  elRef?: React.Ref<HTMLAnchorElement>;
  // Ships `hidden` in the FIRST render, for a row a classic module reveals.
  // The className stays a constant either way — which is what keeps the
  // outside `hidden` toggle a sanctioned seam rather than a second owner.
  shipsHidden?: boolean;
}): ReactNode {
  return (
    <a
      ref={elRef}
      id={id}
      data-context-row={dataContextRow}
      href={href}
      className={shipsHidden ? `hidden ${ROW}` : ROW}
      onClick={(e) => {
        if (onClick) { onClick(e); return; }
        followThenDismiss(e, href);
      }}
    >
      <RowBody icon={icon} label={label} trailing={trailing} sub={sub} />
    </a>
  );
}

/**
 * Pure: whether the menu offers Start editor for the app in context: a
 * signed-in person who may change it, where New chat would offer its live
 * preview (offersLive: any project of its own, and Homeroom itself only to
 * an admin). Never to a newcomer who has not reached Homeroom yet, whose
 * menu leads with Go to Homeroom instead, nor where the menu's subject is a
 * platform row the viewer is not served (`restricted`).
 */
export function offersEditor({
  slug, selfHosted, signedIn, isAdmin, readOnly, restricted, newcomer, platform,
}: {
  slug: string | null | undefined;
  selfHosted: boolean;
  signedIn: boolean;
  isAdmin: boolean;
  readOnly: boolean;
  restricted: boolean;
  newcomer: boolean;
  platform: string | null;
}): boolean {
  if (!slug || !signedIn || readOnly || restricted || newcomer) return false;
  return offersLive(slug, { [slug]: { selfHosted } }, { platformSlug: platform, isAdmin });
}

/**
 * Start editor, pressed: a new chat with Homeroom bot about the app, which
 * starts its live preview at once (../messages/new-chat-carry.ts
 * carryLiveStartToNewChat), so a draft of the app opens beside the chat.
 * The request is handed over right before the address that opens the chat,
 * since it waits only a moment.
 */
export function startEditor(slug: string): void {
  carryLiveStartToNewChat(slug);
  goBotAddress(botNewAddress({ project: slug }));
}

/** One of Home.menuItemsFor's items for an app (features/home/home.js). */
type MenuItem = { key: string; run: () => void };

export function AppsSwitcherSheet({ sheet }: {
  /** Its presentation (./index.tsx `useSheet`); left out where it is only rendered. */
  sheet?: Pick<SheetResult, 'panelRef' | 'adopted' | 'scrimProps'>;
} = {}): ReactNode {
  const t = useMessages('agent');
  const { open, view, back, byLink } = useStoreState(appContextStore);
  // Held by the kit (a phone): its backdrop dims, and the web overlay stays down.
  const adopted = !!sheet?.adopted;
  // Everything this sheet says about the app comes from ONE store, published
  // by the classic writers that already owned those facts. #2718 adds the
  // three the rows need — the name to label them with, the terminal's gate,
  // and what About prints — and adds no fetch: the Improve panel was reading
  // exactly these for the rows that moved here.
  const {
    target, version, deploying,
    slug, name, showTerminal, restricted, canReport, selfHosted, readOnly: writeBarred,
  } = useStoreState(improveStore);
  // A PRIVATE MEMBER (../nav/nav-store.js): an invite link let them into this
  // app's group before they were let in off the waitlist. Their menu has
  // "Go to Homeroom", which is their way out of the app until they have used
  // it once (App._privateNoClose), and no Developer terminal: they suggest
  // changes to Homeroom bot instead.
  const { privateMember } = useStoreState(navStore);
  // Homeroom's privacy notice and terms, for the foot's two links (#5116,
  // #5927): the addresses GET /api/public/waitlist/options serves
  // (marketing-links.js privacyNoticeUrl; the current terms_versions row's
  // terms_link). Both are the platform's own, whichever app the menu is on: an
  // app's manifest names neither. Asked for when the sheet first opens, not at
  // boot; the fetch is shared with every other screen that names them. Each
  // link is left out until its address is known, and Terms stays out when no
  // version is published, which is why the privacy address, always served,
  // is what says the read is done.
  const [privacyHref, setPrivacyHref] = useState<string | null>(null);
  const [termsHref, setTermsHref] = useState<string | null>(null);
  useEffect(() => {
    if (!open || privacyHref) return undefined;
    let live = true;
    void waitlistOptions().then((options) => {
      if (!live) return;
      if (options?.terms_link) setTermsHref(options.terms_link);
      if (options?.privacy_link) setPrivacyHref(options.privacy_link);
    });
    return () => { live = false; };
  }, [open, privacyHref]);
  const readOnly = writeBarred || privateMember;
  // THE VERSION AT THE FOOT (#5927): what is running, for whoever is about to
  // report a bug, without a trip into About. The same short commit and the
  // same words About's last line prints (./about-model.ts versionRowText):
  // the app's own on an app, Homeroom's on Homeroom, whose figure is the
  // platform's about read (shared and cached with About's). Only while the
  // menu is open, which it never is at hydration, so the prerender and the
  // hydrating render agree.
  const onPlatform = target === 'platform';
  const platformAbout = usePlatformAbout(open && onPlatform);
  // Votes this viewer owes on the app in context — the badge on the
  // "Go to community hub" row. See the fetch below.
  const [owed, setOwed] = useState<number | null>(null);
  // What the figure counts, in the hub's own words (owedWords).
  const [owedLine, setOwedLine] = useState<OwedWords | null>(null);

  // HOMEROOM FOR A VIEWER WHO IS NOT SERVED ITS ROW (SELF_APP_PUBLIC_VOTING
  // off, not an admin): the platform's workshop answers them 404, so the row
  // that goes there is hidden rather than left leading nowhere — feedback on the platform and About Homeroom are theirs as much
  // as anyone's (./platform-target.js, Home._restrictedPlatformTarget).
  //
  // THROUGH A REF, NOT A RENDERED CLASS. Both rows are in the prerendered
  // menu and hydrate from it, and the store that says `restricted` is written
  // by the route's publish after hydration — so the class string stays the
  // constant the prerender shipped and `hidden` is toggled in a layout
  // effect, the seam lib/legacy-dom's useHiddenClass is. Written out rather
  // than calling it because the rows unmount under About and mount again on
  // the way back: `view` has to re-run the effect, or a row that came back
  // would come back without its `hidden`.
  // The discussion and invite rows that went with it left the menu in the UI
  // overhaul: the project's channel is on its hub, and invite links are the
  // hub's Invite (#3362).
  //
  // A NEWCOMER WHILE "GO TO HOMEROOM" IS OFFERED (#4216): a private member
  // who has not used it yet has that one way onward, and the community page
  // comes after it, so "Go to community" is hidden through the same seam
  // until they have used it or are let in (./about-data.ts
  // offeringGoToHomeroom), and so is it for any newcomer while the walk on
  // Home is owed to them (`walkOwed`, below). Hidden, never renamed or
  // dropped: the row is in the prerender, and its id is the Workshop's.
  // AFTER MOUNT ONLY, for the viewer's own rows below (their agent
  // sessions): the hydrating render must print what the prerender printed
  // whatever the store says by then, or it is React #418 on every route. The
  // class toggle below is an effect for the same reason.
  //
  // A NEWCOMER WHO HAS NOT REACHED HOMEROOM YET (Evan, sign-up test, 19 Oct
  // 2026): the first session's walk on Home is still owed to them on this
  // device (./about-data.ts owedHomeWalk), a maker in their first app or an
  // invited person new to Homeroom. "Go to community" opened the project's
  // hub inside the app, where the walk does not run, so they get "Go to
  // Homeroom" instead, as a private member does: Home, and the walk on it.
  // The home-screen row stays a private member's (`newcomer`).
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  // A close the community row put off goes with the sheet.
  useEffect(() => cancelCommunityRowClose, []);
  const newcomer = mounted && offeringGoToHomeroom(!!privateMember);
  const walkOwed = mounted && owedHomeWalk();
  // #4399: the home-screen offer that rides in the Go to Homeroom card while
  // it is offered (the banner is held down meanwhile). It puts THIS app on
  // the home screen (Evan, 20 Oct 2026), not Homeroom: Home.menuItemsFor's
  // `install` item for the app, taken by key and run as is, as About's row
  // does (./about-pane.tsx). That item is a phone's only, and never in the
  // Homeroom app, where it would leave for the system browser. Read only
  // while the menu is open, so a closed menu costs nothing.
  const appRow = useAboutApp(slug || null, open && newcomer && !!slug && !restricted);
  const installItem = useMemo(() => {
    const menuItemsFor = typeof window === 'undefined' ? undefined
      : (window as unknown as { Home?: { menuItemsFor?: (row: unknown) => MenuItem[] } }).Home?.menuItemsFor;
    if (!appRow || typeof menuItemsFor !== 'function') return null;
    try { return (menuItemsFor(appRow) || []).find((i) => i && i.key === 'install') || null; } catch { return null; }
  }, [appRow]);
  const addToHomeScreen = newcomer && !isNativeApp() ? installItem : null;
  // START EDITOR (27 Nov 2026): after mount only, as the card above it is,
  // since who is signed in is known after hydration. Read while the menu is
  // open, so a closed menu asks nothing.
  const viewer = mounted && open && typeof window !== 'undefined'
    ? (window as unknown as { App?: { user?: { username?: string; isAdmin?: boolean } | null } }).App?.user || null
    : null;
  const editorOffered = mounted && open && offersEditor({
    slug,
    selfHosted: !!selfHosted,
    signedIn: !!viewer?.username,
    isAdmin: !!viewer?.isAdmin,
    readOnly: !!readOnly,
    restricted: !!restricted,
    newcomer: newcomer || walkOwed,
    platform: platformSlug(),
  });
  const workshopRowRef = useRef<HTMLAnchorElement | null>(null);
  useIsomorphicLayoutEffect(() => {
    const hide = !!restricted || newcomer || walkOwed;
    for (const el of [workshopRowRef.current]) {
      if (el && el.classList.contains('hidden') !== hide) {
        el.classList.toggle('hidden', hide);
      }
    }
  }, [restricted, newcomer, walkOwed, view, open]);

  // "About Notes", not "About this app". The name is what the viewer is
  // looking at and it is already on the bar above; "this app" is what you
  // write when you do not have it. It falls back to the slug and then to a
  // bare "this app", because the menu opens on Home too — where the context
  // is the platform's own self-hosted row and the name may not have landed.
  const appName = name || slug || null;
  const appLabel = appName || t('agent:appContext.thisApp');
  const shownVersion = onPlatform ? (loadedPlatformShort() || platformAbout?.version || version) : version;
  const versionText = open
    ? versionRowText(shownVersion || null, !!deploying && !onPlatform, onPlatform)
    : null;
  // The back disc's name says where it goes (AppContext.goBack): About, for
  // an invite pane opened from there, or the menu.
  const backLabel = view === 'invite' && back === 'about'
    ? (appName ? t('agent:appContext.backToAbout', { app: appName }) : t('agent:appContext.backToAboutThisApp'))
    : (appName ? t('agent:appContext.backToMenu', { app: appName }) : t('agent:appContext.backToThisAppMenu'));

  const close = useCallback(() => AppContext.close(), []);

  // QUIT APP: the way out on a phone, where the bar's ✕ is gone (this
  // change). It reads the SAME slot the ✕ does — App._backSlotFor answers
  // 'close' only while a project's app is running, so a private member, an
  // app's Workshop, and the desktop rail's own way out have no row, exactly
  // as they have no ✕. The href is the ✕'s destination, so a modified click
  // opens that page in a tab. Post-mount only, like every conditional row
  // here: the stores have the answer only after hydration.
  //
  // EXPERIMENTAL MODE ONLY (asked 14 Dec 2026: "enable this feature only in
  // experimental mode"): the row follows the same device flag as the
  // floating pill in app.css, `html[data-interface-mode="advanced"]`
  // (../settings/interface-mode.ts, Settings › Experimental › Advanced
  // mode). On Basic there is no row, because the bar and its ✕ are still
  // there.
  const backSlot = useBackSlot(false);
  const quitHref = mounted && backSlot.mode === 'close' && readInterfaceMode() === 'advanced'
    ? backSlot.href
    : null;

  // ADD HOMEROOM TO YOUR HOME SCREEN (Evan, 20 Oct 2026): a plain row, on a
  // phone where Homeroom is not on the home screen yet: in the browser it
  // shows the install banner's steps, and in an app saved to the home screen
  // (no Share button there) it opens Homeroom in the browser, whose page puts
  // the same steps up on arrival. ../mobile-install/homeroom-home-screen.ts
  // says which. Read after mount, for the prerender's sake.
  const homeroomOffer = useMemo(() => (mounted ? homeroomHomeScreen() : null), [mounted, open]);
  const [homeroomSteps, setHomeroomSteps] = useState<MobileOs | null>(null);
  useEffect(() => {
    if (!takeArrival()) return undefined;
    let live = true;
    // After the boot settles, so the steps are not drawn under the first screen.
    const boot = (window as any).App?.bootSession?.();
    void Promise.resolve(boot).then(() => {
      const offer = homeroomHomeScreen();
      if (live && offer?.via === 'steps') setHomeroomSteps(offer.os);
    });
    return () => { live = false; };
  }, []);

  // Every way into an app funnels through improveStore.slug, so recording
  // recency here counts a home tile, an /app/<slug> deep link and a
  // notification tap as uses too.
  //
  // THE ONE READER OF THAT HISTORY WAS THE APPS RAIL — the horizontal strip
  // of recent apps that headed this menu, not the App|Workshop strip below,
  // which is a different control that arrived later. The rail is retired (see
  // the note in the markup). The write stays because the history is a
  // fact about this device rather than a fact about this sheet —
  // ../nav/parked-store.js's header already points at it as the thing that
  // knows which apps this device opens, and it is three lines and a
  // localStorage key either way.
  useEffect(() => {
    if (slug) recordAppUse(slug);
  }, [slug]);

  /*
      WHAT THE WORKSHOP ROW OWES YOU, as a trailing figure (#2718).

      BELOW THE RECENCY EFFECT, not between the app-strip loader and it.
      tests/app-switcher-dropdown.test.js reads that loader as a SOURCE SLICE
      bounded by the two comments around it, and asserts things about the
      whole slice — among them that it does not gate on anything but `open`.
      An effect wedged in between joins the slice and fails assertions written
      about a different effect. The order of these three is otherwise free.

      The design study drew "2 to vote" on this row, and it is the one thing
      on this menu that reports rather than navigates — which is exactly what
      the header of this file warns is the decay signal. It earns the
      exception the same way the row itself does: it is not a second inbox,
      it is a PROPERTY OF THE DESTINATION, the way a folder says how many
      files are in it. A row that sends you to a queue and will not say
      whether the queue is empty makes you go and look.

      `/api/workshop/counts` is the Workshop tab's own endpoint and it already
      answers per app, so this is the same number that screen shows on the
      same app's row — one source, two readers. `needs` is votes owed:
      promoted proposals and governance issues somebody else opened that this
      viewer has not voted on.

      Loaded on OPEN, and never during render: the prerender ships no figure
      and a fetch here would be a hydration mismatch. The row that shows it
      renders unconditionally for that same reason; what is conditional is
      the BADGE, which is fine because a number arriving later changes a
      subtree React already owns rather than the child count it hydrated. Failure is silence — a menu row that works is worth more than
      a count, so a refused or offline request leaves `owed` null and the row
      renders exactly as it did before this existed.
  */
  useEffect(() => {
    if (!open || !slug) { setOwed(null); setOwedLine(null); return; }
    let live = true;
    (async () => {
      try {
        const demo = new URLSearchParams(location.search).get('demo') === '1' ? '?demo=1' : '';
        const res = await fetch(`/api/workshop/counts${demo}`);
        if (!res.ok) return;
        const data = await res.json();
        const c = data?.counts?.[slug];
        // #3526: less the votes swiped past in a Needs you feed, as every
        // other count of them is (../workshop/needs-seen.ts).
        hydrateNeedsSeen();
        const keys = c && Array.isArray(c.owed) ? c.owed : null;
        const n = c && typeof c.needs === 'number'
          ? unseenNeeds(slug, c.needs, keys)
          : null;
        if (live && typeof n === 'number' && n > 0) {
          setOwed(n);
          setOwedLine(owedWords(slug, n, keys));
        }
      } catch {
        // Offline is a state, not a failure: no figure, the row still works.
      }
    })();
    return () => { live = false; };
  }, [open, slug]);

  // The menu's blue "Suggest an improvement" opens comment mode, and the
  // page under the menu is still while it is open: the mode's picture of it is drawn now, once the sheet has slid in,
  // so the mode opens on it the moment the menu has gone
  // (../comment-pin/comment-pin.tsx `prepareCommentView`).
  //
  // NOT WHEN A LINK OPENED THE MENU (#7881, `byLink`): a link only opens
  // things, and that picture is a capture of the page. It is drawn at the
  // person's own first press in the menu instead (`ownPress`, on the sheet
  // below); the mode draws its own when it opens with none ready, as it does
  // from the C key.
  useEffect(() => {
    if (open && !byLink) prepareComment();
  }, [open, byLink]);
  const ownPress = useCallback(() => appContextStore.set({ byLink: false }), []);


  return (
    <>
      {/* The overlay is the WEB presentation's dim. Adopted into a kit sheet
          the kit's own backdrop owns it (lib/sheet.ts). Its tap is the
          Sheet's scrim rule: a press that began and ended on it. */}
      <div
        id="apps-switcher-overlay"
        aria-hidden="true"
        {...(open && !adopted ? { 'data-open': '' } : {})}
        className="fixed inset-0 z-40"
        {...sheet?.scrimProps}
      >
      </div>
      <div
        id="apps-switcher-sheet"
        ref={sheet?.panelRef}
        role="dialog"
        aria-label={t('agent:appContext.sheetLabel')}
        aria-hidden={open ? undefined : 'true'}
        {...(open ? { 'data-open': '' } : {})}
        className="fixed z-50 flex flex-col dc-lift dc-lift-panel app-context-transition"
        onPointerDownCapture={byLink ? ownPress : undefined}
      >
        {/* The Apps label's row. `pt-4 pb-1` is SECTION's own padding, applied
            here because the row holds two controls beside the label — so the
            spacing is the same as every other label in this menu even though
            the class string cannot be. */}
        <div className="flex items-center gap-3 px-5 pt-4 pb-1 shrink-0">
          {/*
              THE BACK ARROW IS THE SECOND PANES' (About, Invite), and it
              replaces the label
              rather than sitting beside it: About is one level inside this
              sheet, so the row that names the level has to be the row that
              leaves it. On the menu it is the "Apps" label it has always
              been.
          */}
          {/*
              THE PLATFORM'S BACK DISC (#4218), not a chevron in the label's
              small caps: the header's own disc, in its brand ink, at the
              size the Workshop's page heads draw it one level down (36px),
              with the kit's 44pt hit box (`un-touch-target`). It goes one
              step back: to About for an invite pane opened from there, to
              the menu otherwise (AppContext.goBack).

              NO NAME BESIDE IT. The app's name in small caps sat here, and
              each second pane opens on the same name as its own title (About's
              large name, Invite's "Invite people to …"), so it read twice in
              a row. The disc's accessible name still says where it goes.
          */}
          {view !== 'menu' ? (
            <div className="flex-1 min-w-0 flex items-center">
              {/* Audit D07: a pane the sheet opened on has nothing behind it. */}
              {back === 'none' ? null : (
                <button
                  id="app-about-back"
                  type="button"
                  aria-label={backLabel}
                  className={BACK_DISC}
                  onClick={() => AppContext.goBack()}
                >
                  <ChevronLeftIcon className="w-[18px] h-[18px]" aria-hidden="true" />
                </button>
              )}
              {/* Phone review #51 (23 Nov 2026): Invite's title is on the
                  close button's line, which had a row of its own over it. */}
              {view === 'invite' ? (
                <h3 className={'min-w-0 truncate text-[0.9375rem] font-semibold text-zinc-900 dark:text-zinc-100' + (back === 'none' ? '' : ' ms-3')}>
                  {inviteTitle(appLabel, !appName)}
                </h3>
              ) : null}
            </div>
          ) : (
            /*
                IT SAID "Apps" while a strip of every app sat under it. With
                the strip gone this row names what the sheet is about, which
                is the app in context — so the label that was duplicated
                inside the list below (`<div className={SECTION}>`) is this
                one now, and the list opens on its first row.
            */
            /*
                A TITLE THAT SAYS WHAT THE PANEL IS (#5927). The app's name
                alone, in a section label's small caps, named the subject and
                not the panel, so it read as a caption over nothing. The panel
                is the place to give feedback on the app and to find out about
                it, so that is its title, in the row type (15px, 650); the
                app's name stays under it as the label it was.
            */
            <span className="flex-1 min-w-0">
              <span id="apps-switcher-title" className="block truncate text-[15px] leading-5 font-[650] text-zinc-900 dark:text-zinc-100">
                {t('agent:appContext.title')}
              </span>
              <span className={'flex-1 min-w-0 block truncate ' + SECTION_TYPE}>
                {appLabel}
              </span>
            </span>
          )}
          {/* A 36px target with a 24px ✕ (#5927): the 20px glyph was the
              smallest thing on the sheet. `-me-2` keeps the glyph's edge on
              the rows' 20px margin; `un-touch-target` grows the hit box to
              44px. */}
          <button
            id="apps-switcher-close"
            type="button"
            className={'shrink-0 -me-2 inline-flex items-center justify-center w-9 h-9 rounded-full text-zinc-500 dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 un-touch-target ' + FOCUS_RING}
            aria-label={t('core:common.close')}
            onClick={close}
          >
            <XIcon className="w-6 h-6" />
          </button>
        </div>
        {/* THE APPS STRIP IS GONE (#2718 review).

            A horizontal rail of every app you have, with "Create New" beside
            the label above it, sat here — #1431's answer to a vertical list
            that clipped Home and Settings off the fold on a 39-app account.
            The clipping argument was sound and is now moot: this menu holds
            one app's options, so its length no longer depends on how many
            apps you have.

            What the strip was FOR does not survive the split either. #1443's
            rule was "one control names where you are and its menu lists
            everywhere you can go", and switching apps was the biggest thing
            on that list. Since #2718 the platform's places are a permanent
            bar and this menu is the mini-app's own — so a rail of OTHER apps
            at the top of it is an invitation to leave the thing you opened,
            which is the same objection that kept it out of the About pane.
            Switching apps is Home's job, one tab away.

            Gone with it: the `/api/apps` fetch this sheet ran on every open,
            ./app-recency's read during render, and #apps-switcher-create —
            whose dialog is still reached from Home's own Create tile and from
            App.showCreateModal(). */}
        {/* ── WHAT THE DRAWER USED TO HOLD ───────────────────────────
            The Improve panel is retired (#2718 review); what it held moved up
            into this menu. In its order: what is happening to the build, and
            the two things you can do about it. */}
        {/* THE MENU PANE'S, NOT ABOUT'S. About is facts about the app — what
            it is, who builds it, where to take it — and the design draws it
            as a page of its own with no actions over it; the two buttons and
            the build notice pushed it a row further down a sheet that has to
            scroll as it is. Back on the menu pane they are where they were.
            `view` is 'menu' in the prerender, so the hydrating render is the
            same markup. */}
        {view !== 'menu' ? null : <UpdateStatus />}
        {view !== 'menu' ? null : <ImproveQuickActions />}
        {/* THE App | Workshop STRIP IS RETIRED (#2761). It sat here as a
            segmented control, and a toggle was the wrong shape for it: this
            menu is a list of places, and the strip's one real job was
            getting you to the Workshop. That is the "Go to community hub" row at
            the top of the list below now, carrying the vote-count badge the
            strip's Workshop segment carried. Nothing replaces the App
            segment — the parked app on the bar (#2762) is the way back to a
            running app. See the note on that row for why it is rendered
            unconditionally. */}

        {/* THE ONLY VERTICAL SCROLLER. Everything above is `shrink-0`. */}
        <nav
          id="switcher-nav"
          aria-label={t('agent:appContext.navLabel')}
          className="flex-1 min-h-0 overflow-y-auto pb-2 platform-safe-sheet"
        >
          {view === 'about' ? <AboutPane label={appLabel} unnamed={!appName} /> : view === 'invite' ? (
            <InvitePane slug={slug || null} label={appLabel} unnamed={!appName} titled={false} />
          ) : (
          <>
          {/*
              ── THE APP'S OPTIONS, and nothing else ────────────────────

              This list used to hold the PLATFORM's destinations — Home,
              Workshop, Discover, Challenges, Messages, Profile, Wallet,
              Validator, Settings, Admin — on #1443's rule that one control
              names where you are and its menu lists everywhere you can go.
              #2718 split that rule in two, the way every mini-app host it was
              modelled on already had: the host's sections live on a permanent
              bar (features/nav/) and the menu under a mini-app holds the
              MINI-APP's options. Five of those rows are tabs now; the other
              five are rows of the Profile screen the Me tab lands on
              (../profile/account-panel.tsx), which is where a destination
              about your account belongs.

              What is left is flat and short, which is the shape the study
              found everywhere — WeChat, Telegram, Alipay, Chrome's Custom
              Tabs, Safari's view controller, Discord, Slack, Teams. Nobody
              nests a mini-app's menu.
          */}
          {/*
              GO TO HOMEROOM, for a private member, and for any newcomer the
              first session's walk on Home is still owed to (`walkOwed`, in
              place of "Go to community"), and only after mount (the store
              says who is signed in after hydration, so the prerender has no
              such row). Home, and the first time its walk (features/
              first-session goHome).

              A CARD, NOT A ROW (#4401): as a plain row among the app's own it
              was easy to miss, and it is the one door a private member has to
              the rest of Homeroom. So it leads the list, right under the blue
              "Suggest an improvement" (which stays the menu's one filled
              button): a white card in the shell's card shape (20px, one inset
              hairline), the Homeroom mark as the header's mark button draws
              it, and the row type, 15 over 13. It sits INSIDE #switcher-nav
              so `#improve-quick-actions + #switcher-nav` still holds.

              ADD THIS APP TO YOUR HOME SCREEN, IN THE SAME CARD (#4399):
              while Go to Homeroom is still offered, the install banner stays
              down over the app they were invited into, and the offer is a
              second row here under a hairline instead. It opens the app's
              own install page (`addToHomeScreen`, above), so the icon it
              leaves opens the app they were invited into.

              ONCE THEY HAVE BEEN HOME the card goes, a private member's too
              (Evan, 20 Oct 2026, "after the first time, Go to Homeroom
              would change to Go to community"): "Go to community" is back
              below, and the ✕ is back on the frame (App._privateNoClose).
          */}
          {mounted && (newcomer || walkOwed) ? (
            <div
              id="app-menu-homeroom-card"
              className="mx-4 mt-1 mb-2 w-[calc(100%_-_2rem)] rounded-[20px] bg-white dark:bg-zinc-900 shadow-[inset_0_0_0_1px_var(--app-sheet-line)]"
            >
              <button
                id="app-menu-row-homeroom"
                type="button"
                className={'flex w-full items-center gap-3 rounded-[20px] px-3.5 py-3 text-start hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors ' + FOCUS_RING}
                onClick={() => {
                  const info = { slug: slug || null, name: name || null };
                  void AppContext.dismissForNav().then(() => {
                    (window as any).UsernodeReact?.firstSession?.goHome?.(info);
                  });
                }}
              >
                <span className="shrink-0 inline-flex w-10 h-10 rounded-[11px] overflow-hidden bg-zinc-950" aria-hidden="true">
                  <img
                    src="/brand/homeroom-mark.png"
                    alt=""
                    draggable="false"
                    width={40}
                    height={40}
                    className="platform-mark-tile w-10 h-10 rounded-[11px]"
                  />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-[15px] font-[650] text-zinc-900 dark:text-zinc-100">{t('agent:appContext.goToHomeroom.title')}</span>
                  <span className="block truncate text-[13px] text-zinc-500 dark:text-zinc-400">{t('agent:appContext.goToHomeroom.sub')}</span>
                </span>
                <ChevronRightIcon className="w-4 h-4 shrink-0 text-zinc-300 dark:text-zinc-600" aria-hidden="true" />
              </button>
              {addToHomeScreen ? (
                <>
                  <div aria-hidden="true" className="mx-3.5 h-px bg-[color:var(--app-sheet-line)]" />
                  <button
                    id="app-menu-row-add-home"
                    type="button"
                    className={'flex w-full items-center gap-3 rounded-[20px] px-3.5 py-3 text-start hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors ' + FOCUS_RING}
                    onClick={() => { void AppContext.dismissForNav().then(() => addToHomeScreen.run()); }}
                  >
                    <span className="shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-[11px] bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200" aria-hidden="true">
                      <PhonePlusIcon className="w-5 h-5" aria-hidden="true" />
                    </span>
                    <span className="flex-1 min-w-0 block truncate text-[15px] font-[650] text-zinc-900 dark:text-zinc-100">{t('agent:appContext.addAppToHomeScreen')}</span>
                    <ChevronRightIcon className="w-4 h-4 shrink-0 text-zinc-300 dark:text-zinc-600" aria-hidden="true" />
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
          {/*
              START EDITOR (27 Nov 2026): the app's live preview, one press
              from the app itself. It opens a new chat with Homeroom bot
              about this app and starts the preview at once (startEditor,
              above), so a draft of the app runs beside the chat and what is
              said there changes it. Until now that start was two screens
              away: the project's Workshop, or New chat with the project
              picked.

              THE MENU'S OWN CARD, AND NOTHING NEW. It is drawn with the Go
              to Homeroom card's recipe exactly (the 20px card, one inset
              hairline, the 40px tile, 15 over 13), with the grey tile that
              card's second row has, so the menu still has one filled button,
              one card and its rows. The two cards are never up together: a
              newcomer is not offered this one (offersEditor).

              AFTER MOUNT, and inside #switcher-nav, for the reasons that
              card gives: the prerender has no such row, and
              `#improve-quick-actions + #switcher-nav` still holds.
          */}
          {editorOffered && slug ? (
            <div
              id="app-menu-editor-card"
              className="mx-4 mt-1 mb-2 w-[calc(100%_-_2rem)] rounded-[20px] bg-white dark:bg-zinc-900 shadow-[inset_0_0_0_1px_var(--app-sheet-line)]"
            >
              <button
                id="app-menu-row-editor"
                type="button"
                className={'flex w-full items-center gap-3 rounded-[20px] px-3.5 py-3 text-start hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors ' + FOCUS_RING}
                onClick={() => {
                  const app = slug;
                  void AppContext.dismissForNav().then(() => startEditor(app));
                }}
              >
                <span className="shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-[11px] bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200" aria-hidden="true">
                  <PlayIcon className="w-5 h-5" aria-hidden="true" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-[15px] font-[650] text-zinc-900 dark:text-zinc-100">{t('agent:appContext.startEditor.title')}</span>
                  <span className="block truncate text-[13px] text-zinc-500 dark:text-zinc-400">{t('agent:appContext.startEditor.sub')}</span>
                </span>
                <ChevronRightIcon className="w-4 h-4 shrink-0 text-zinc-300 dark:text-zinc-600" aria-hidden="true" />
              </button>
            </div>
          ) : null}
          {/*
              GIVE FEEDBACK IS NOT A ROW HERE ANY MORE (#2718 review). It led
              this list, on the reading that it is the thing somebody who is
              not a developer of this app wants while every other row assumes
              you are. That reading was about the READER and it cost the
              action its shape: a filled button that says what it DOES became
              the first of eight rows in a menu, which is where you go to
              navigate. It is a button again, in the Improve panel's own well
              beside "New change" (../improve/improve-panel.tsx), which is
              where it was before this issue moved it.

              `#improve-row-feedback` goes back with it, because that id is
              what the outbox dot's writer selects and two elements cannot
              both claim it.
          */}
          {/*
              IMPROVE — the header pill, as a row (#2718).

              `#improve-btn` was a filled violet pill standing between the bell
              and the mark, and retiring it is what lands the app bar on the
              two controls the design draws: close · tile + name · bell · mark.
              Everything it did is here. Its GLYPH is this row's leading icon,
              id and `data-state` intact (../improve/improve-glyph.tsx), and
              its two corner dots are on the mark itself
              (../header/platform-mark.tsx) — the part of it that had to stay
              visible at rest.

              THE LABEL IS THE PILL'S OWN aria-label, not the word it printed.
              "Improve" alone was legible on a control that only ever appeared
              beside an app's name; in a list of rows it has to say what it
              improves, and on Home that is the platform's own self-hosted row
              rather than an app (#1367, Home.publishImproveTarget).

              AN APP'S ROW, NEVER THE PLATFORM'S (#2718 review). The pill
              appeared wherever there was a target, and on the platform screens
              that target is Homeroom's own self-hosted row (#1367), so the
              menu offered "Improve the platform" from Home. That is the split
              this issue made, read backwards: this menu is the MINI-APP's,
              and Homeroom-as-an-app is reached by opening it like any other,
              where its own menu says the same thing about it.

              A BUTTON, not an anchor, for the About row's reason: there is no
              address to open in a new tab, because what it opens is a panel.
              It dismisses this sheet FIRST and waits — the kit cannot present
              a surface while it is still tearing one down, the same ordering
              the terminal row below uses.
          */}
          {/*
              OPEN IN WORKSHOP and GO TO APP DISCUSSION are the two rows the
              study predicted: a mini-app's deeper options LINK OUT to the
              host's own sections, filtered to the app you are in. Telegram
              sends you to the bot's chat as a row of Chats; Steam to that
              game's community hub; Slack and Teams to the channel's files.
              These are the same move — the Workshop tab and the Messages
              tab, arriving scoped rather than at the top of a list.
          */}
          {/*
              GO TO WORKSHOP replaced the App | Workshop strip (#2761): the
              owner asked for a plain row, not a toggle. It is rendered
              UNCONDITIONALLY for the reason the strip was — a `slug ? … :
              null` here changes the child count between the prerender and
              the hydrating render, because public/js/app.js publishes the
              target before this bundle hydrates, and that is React #418.
              With no slug the href falls back to '#', as the strip's did.

              `data-context-row="workshop"` is the key the strip's segment
              carried, kept so the row still names its destination.

              GO TO COMMUNITY HUB is its words since #3287: a project's page
              opens on its hub (the project's channel, Needs you, who is
              here) beside its Workshop, so the row says where it lands, with
              the Communities tab's glyph. The address, id and key are the
              Workshop's still, as every other door to the hub's are.

              THE BADGE IS THE ONE THING CONDITIONAL, and only in a subtree
              React already owns: `owed` is null in the prerender and arrives
              from the fetch above after the sheet opens.
          */}
          <MenuRow
            id="app-menu-row-workshop"
            dataContextRow="workshop"
            elRef={workshopRowRef}
            href={communityRowHref(slug, owed)}
            icon={<UserGroupIcon />}
            label={t('agent:appContext.row.community')}
            // Audit D07: on its own line under the label, which it cut to
            // "Go to com…" when the two shared the row on a phone.
            sub={owed ? (
              <span
                id="app-menu-workshop-owed"
                title={t(owedLine ? owedLine.id : 'agent:appContext.row.toVote', owedLine ? owedLine.values : { count: owed })}
                aria-label={t(owedLine ? owedLine.id : 'agent:appContext.row.toVote', owedLine ? owedLine.values : { count: owed })}
                className="block truncate text-[0.8125rem] font-semibold text-violet-700 dark:text-violet-300"
              >
                {t(owedLine ? owedLine.id : 'agent:appContext.row.toVote', owedLine ? owedLine.values : { count: owed })}
              </span>
            ) : null}
            // It says community, so it opens the hub, not whichever tab
            // the page was last left on (AppView._landOnHub). Beside a
            // running app on a desktop it opens full width, leaving the app,
            // as every link to a community does: a community's page is never
            // the side panel's (../side-panel/routes.ts).
            // #7049: always the hub, even while the badge says decisions
            // wait on you. Those are still one card away there (the hub's
            // For you card); the row used to open Needs you itself (#5927
            // item 3).
            onClick={(e) => openCommunityRow(e, slug, owed)}
          />
          {/*
              GO TO APP DISCUSSION and INVITE TO COMMUNITY LEFT THE MENU (UI
              overhaul). The project's channel is on its hub now, one row
              above, so a second way to it was a row that said the same thing;
              and invite links are the hub's Invite (#3362), beside the people
              they add. #app-menu-row-discussion and #app-menu-row-invite are
              retired with them; the invite PANE is unchanged and opens from
              there.
          */}
          {/*
              The terminal is the one Improve row that stays TOP LEVEL rather
              than moving into About: it is something you do, not a fact about
              the app, and an app whose build is failing is exactly when you
              want it one tap away. Same id, same gate (`showTerminal`, which
              DevConsole publishes), same method.
          */}
          {showTerminal && !privateMember ? (
            <MenuRow
              id="improve-row-terminal"
              href="#"
              icon={<TerminalIcon />}
              label={t('agent:appContext.row.terminal')}
              onClick={(e) => {
                e.preventDefault();
                void AppContext.dismissForNav().then(() => {
                  (window as any).Improve?.openTerminal?.();
                });
              }}
            />
          ) : null}
          {/*
              ABOUT is the second PANE of this sheet, not a second sheet: the
              kit cannot present one while it is still dismissing another, and
              "about" is where the menu goes rather than something that opens
              over it. The row is a button and not an anchor for the same
              reason — there is no address to open in a new tab, because the
              pane is this sheet in another state.
          */}
          <button
            id="app-menu-row-about"
            type="button"
            // `w-full` because a <button> shrinks to its content where the
            // <a> rows above are block-level flex items that fill the sheet.
            // Without it the label's `flex-1` has nothing to push against and
            // the chevron sits against the words instead of at the edge —
            // which reads as a different KIND of row, on the one row where
            // that would be a lie.
            className={`${ROW} w-full text-start`}
            onClick={() => AppContext.showAbout()}
          >
            <RowBody icon={<InfoCircleIcon />} label={appName ? t('agent:appContext.row.about', { app: appName }) : t('agent:appContext.row.aboutThisApp')} />
          </button>
          {homeroomOffer ? (
            <button
              id="app-menu-row-add-homeroom"
              type="button"
              className={`${ROW} w-full text-start`}
              onClick={() => {
                if (homeroomOffer.via === 'browser') {
                  openHomeroomInBrowser();
                  void AppContext.dismissForNav();
                  return;
                }
                const { os } = homeroomOffer;
                void AppContext.close().then(() => setHomeroomSteps(os));
              }}
            >
              <RowBody icon={<PhonePlusIcon />} label={t('agent:appContext.row.addHomeroom')} external={homeroomOffer.via === 'browser'} />
            </button>
          ) : null}
          {/*
              QUIT APP (this change). A phone's running app has no bar and so
              no ✕; the H menu is where the H and the bell still are, so the
              way out lives here. It is the ✕'s own row, not a second close:
              the slot, its href and App.closeApp are the ones #back-btn uses,
              and it appears only where that slot answers 'close' (a running
              project app; never a private member, a Workshop or the desktop
              rail's screens). It stays on a wide screen too, as a second way
              out beside the ✕.
          */}
          {mounted && quitHref ? (
            <MenuRow
              id="app-menu-row-quit"
              dataContextRow="quit"
              href={quitHref}
              icon={<XIcon />}
              label={t('agent:appContext.row.quit')}
              onClick={(e) => {
                // A modified click opens the ✕'s destination in a tab.
                if (!isPlainClick(e)) return;
                e.preventDefault();
                // The sheet goes first: the kit cannot be closing a surface
                // while the router moves the screen out from under it.
                void AppContext.dismissForNav().then(() => {
                  (window as any).App?.closeApp?.();
                });
              }}
            />
          ) : null}
          {/*
              REPORT APP IS SMALL TEXT AT THE FOOT (UI overhaul), not a row in
              the list: it is the one thing here that is about the app rather
              than for it, and a row of the same weight as Go to community
              read as one more place to go. Same id, same gate, same dialog.
          */}
          {/*
              PRIVACY SITS BESIDE IT (#5116): "Privacy · Report app", the
              same two links the bridge's footer carries on an app opened at
              its own address. Privacy is Homeroom's notice, in a new tab.
              TERMS COMES FIRST (#5927): Homeroom's terms, also in a new tab,
              in the order Settings › About lists them.

              READABLE AND TAPPABLE (#5927): 13px in the muted ink a row's
              subtitle uses, a step lighter on dark than the 12px zinc-500 it
              was, each link a 44px-tall target with its own side padding, and
              that padding is the gap between them where a "·" stood.
          */}
          {(slug && canReport) || privacyHref || termsHref ? (
            <div id="app-menu-legal" className="flex flex-wrap items-center justify-center gap-x-1 px-5 pt-2 text-[13px] text-zinc-600 dark:text-zinc-300">
              {termsHref ? (
                <a
                  id="app-menu-terms"
                  href={termsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={'inline-flex items-center min-h-[44px] px-3 rounded-lg hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline ' + FOCUS_RING}
                >
                  {t('agent:appContext.terms')}
                  <ExternalMark className="ms-1 w-3.5 h-3.5" />
                </a>
              ) : null}
              {privacyHref ? (
                <a
                  id="app-menu-privacy"
                  href={privacyHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={'inline-flex items-center min-h-[44px] px-3 rounded-lg hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline ' + FOCUS_RING}
                >
                  {t('agent:appContext.privacy')}
                  <ExternalMark className="ms-1 w-3.5 h-3.5" />
                </a>
              ) : null}
              {slug && canReport ? (
                <button
                  id="improve-row-report"
                  type="button"
                  className={'inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-lg hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline ' + FOCUS_RING}
                  onClick={async () => {
                    await AppContext.close();
                    openReport({ targetType: 'app', target: slug, label: appLabel });
                  }}
                >
                  <FlagIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('agent:appContext.reportApp')}
                </button>
              ) : null}
            </div>
          ) : null}
          {versionText ? (
            <p id="app-menu-version" className="px-5 pb-2 text-center text-[13px] text-zinc-500 dark:text-zinc-400 select-text">
              {versionText}
            </p>
          ) : null}
          </>
          )}
        </nav>
      </div>
      <OverlayScrim panelId="apps-switcher-sheet" backdropId="apps-switcher-overlay" />
      {homeroomSteps ? <InstallStepsSheet os={homeroomSteps} onClose={() => setHomeroomSteps(null)} /> : null}
    </>
  );
}
