/**
 * When a session's status calls for a desktop notification or a sound, and
 * what the notification says. The main process decides, since it hears every
 * session even while the window is hidden, and knows from `attend` what is on
 * screen. The mock engine decides with the same code. The policy is pure: the
 * clock is passed in.
 */
import type { Attention } from "./attention";
import type { ChildStatus } from "./program-status";
import { type ShownStatus, alertStatus, childName, describeShownStatus, hasStatusMark, shortMessage, shownChildStatus, statusName } from "./session-status";
import type { SoundChoice, StateSounds } from "./sound-setting";
import type { BotItem } from "./bots";
import { displayText } from "./timber-record";
import type { TerminalChange, TerminalSession } from "./terminal";

/**
 * The least time between two alerts of one session for the same status, as
 * the spec asks to rate limit notifications and sounds. A different status,
 * such as Needs you right after Done, is never held back. One inside the
 * interval waits and goes out when it ends, if its status still holds.
 */
export const NOTICE_INTERVAL_MILLISECONDS = 10_000;

/**
 * How long a program must ask for a sign-in before it is told about.
 * Antigravity CLI says it needs one for about 0.1 seconds at each start,
 * until it has read the login it saved (issue 1065).
 */
export const SIGN_IN_HOLD_MILLISECONDS = 2_000;

/** The statuses that call for the person, in the order Settings lists them. */
export const ALERT_STATES = ["needs-you", "done", "error", "crashed"] as const;
export type AlertState = typeof ALERT_STATES[number];

/** What the person chose in Settings, Notifications. */
export interface AlertSettings {
	/** The main switch for desktop notifications. */
	notify: boolean;
	/** The statuses that get a desktop notification while `notify` is on. */
	notifyStates: readonly AlertState[];
	/** The sound each status plays, or null for none. */
	sounds: StateSounds;
}

/** A desktop notification to show for a session. */
export interface StatusNotice {
	/** The session it is for, to select its worktree and show it on a click. */
	session: string;
	/** Such as "Codex needs you". */
	title: string;
	/** Such as "In feature-login: approve Write: src/a.ts". */
	body: string;
}

/**
 * What to do now. A notice replaces the session's earlier one, so a session
 * has at most one on screen. `sound`, the sound chosen for that status, plays
 * with it, or alone when only the sound is chosen; null plays nothing.
 */
export type AlertAction =
	| { kind: "show"; notice: StatusNotice; sound: SoundChoice | null }
	| { kind: "sound"; session: string; sound: SoundChoice }
	| { kind: "withdraw"; session: string };

const HEADLINES: Record<AlertState, string> = {
	"needs-you": "needs you",
	"done": "is done",
	"error": "reported an error",
	"crashed": "crashed",
};

function isAlertState(kind: ShownStatus["kind"]): kind is AlertState {
	return (ALERT_STATES as readonly string[]).includes(kind);
}

/** The worktree's folder name, such as `feature-login` for `/work/timber-worktrees/feature-login`. */
function folderName(path: string): string {
	return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

/**
 * The words of a notification for a terminal that rang its bell (issue 825): the session's name and its worktree's
 * folder only, never any of the terminal's output.
 */
export function describeBell(session: Pick<TerminalSession, "id" | "name" | "path">): StatusNotice {
	return { session: session.id, title: `${session.name} rang its bell`, body: `In ${folderName(session.path)}: Terminal bell` };
}

/** Whether the session's worktree is on screen in a window that shows and has the focus. */
export function shownInFocusedWindow(session: Pick<TerminalSession, "repository" | "path">, attention: Attention): boolean {
	return attention.visible && attention.focused
		&& attention.selected?.repository === session.repository && attention.selected.worktree === session.path;
}

/** The most of a child's name a notification title shows, in characters. */
const CHILD_NAME_LIMIT = 60;

/**
 * The words of a notification for a session that reached a notable status,
 * itself or through one of its children, such as "Claude Code: task review
 * needs you".
 */
export function describeNotice(session: TerminalSession, status: ShownStatus, child: ChildStatus | null = null): Omit<StatusNotice, "session"> {
	const message = session.state.kind !== "running" ? null : child !== null ? child.message : session.status?.message ?? null;
	const detail = message === null ? describeShownStatus(status) : shortMessage(message);
	const headline = isAlertState(status.kind) ? HEADLINES[status.kind] : describeShownStatus(status).toLowerCase();
	if (child === null) return { title: `${statusName(session)} ${headline}`, body: `In ${folderName(session.path)}: ${detail}` };
	const name = Array.from(childName(child));
	const shortName = name.length <= CHILD_NAME_LIMIT ? name.join("") : `${name.slice(0, CHILD_NAME_LIMIT - 3).join("").trimEnd()}...`;
	return { title: `${statusName(session)}: task ${shortName} ${headline}`, body: `In ${folderName(session.path)}: ${detail}` };
}

/**
 * Asked later, whether an alert decided for a session may still go out (issue
 * 1342): false once the status moved, the session ended or was seen, its
 * worktree is on screen in a focused window, or the settings no longer ask for
 * that kind of alert.
 */
export type AlertStanding = (kind: "show" | "sound") => boolean;

export interface StatusAlerts {
	/**
	 * A session changed. Only a marked session that moves into Needs you,
	 * Done, Error, or crashed is told about, when the settings ask for it and
	 * its worktree is not on screen in a focused window. Inside the interval
	 * for that status, or while a sign-in has not held long enough, it waits
	 * instead (see `review`). A session whose
	 * notification no longer holds has it withdrawn.
	 */
	changed(change: TerminalChange, attention: Attention, settings: AlertSettings, now: number): AlertAction[];
	/**
	 * Look again at every session: withdraw a notification whose worktree is
	 * now on screen or whose status the settings no longer notify for, drop a
	 * waiting one that no longer holds, and let out each waiting one that is
	 * due. For `attend`, a saved setting, and the timer.
	 */
	review(attention: Attention, settings: AlertSettings, now: number): AlertAction[];
	/**
	 * The person has seen this session, on the desktop or on a phone (issue 827):
	 * drop its waiting alert and withdraw the one on screen. The status it is
	 * in stays quiet until the session moves, so a seen session is not told
	 * about again while it holds that status. An unknown session does nothing.
	 */
	seen(id: string): AlertAction[];
	/**
	 * The sessions that need the person right now and were not seen: marked,
	 * with Needs you counting, since the status last moved. It goes by what the
	 * sessions say and not by the settings or what was shown, so it is right
	 * after the app restarted too. A session whose notification is out for
	 * another status, such as Done (issue 825), counts too until it is seen.
	 */
	held(): string[];
	/**
	 * Take what the session's status is now, for an alert that goes out later:
	 * the answer says whether it still may (see `AlertStanding`). A sound alone
	 * is withdrawn by nothing, so whoever holds it back asks this.
	 */
	standing(id: string): (kind: "show" | "sound", attention: Attention, settings: AlertSettings) => boolean;
	/** When the next waiting alert is due, or null when none waits. */
	nextDue(): number | null;
	/** Forget everything, such as for quitting. Answers a withdrawal for each notification on screen. */
	clear(): AlertAction[];
}

interface Tracked {
	session: TerminalSession;
	/** The status that counts for alerts (`alertStatus`): the root's, or a child's that needs you or reported an error. */
	status: ShownStatus;
	/** The path of the child `status` comes from, or null for the root. */
	child: string | null;
	/**
	 * The children already told about, with the status they were told for.
	 * One stays here while it holds that status, so a task left in Error, or
	 * still waiting for the person, is not told again each time the root
	 * moves away and back.
	 */
	toldChildren: Map<string, AlertState>;
	/** The status of the notification on screen, or null. */
	shown: AlertState | null;
	/** When each status was last told about, by notification or sound. */
	last: Map<AlertState, number>;
	/** A status that waits for its interval, or the hold on a sign-in, to end, and when it may go out. */
	waiting: { state: AlertState; due: number } | null;
	/** The person saw the session since its status last moved (issue 827), so it no longer needs a notification. */
	seen: boolean;
	/** How many times the status that counts has moved, so an alert held back knows it is an old one. */
	moves: number;
}

function wantsNotice(settings: AlertSettings, state: AlertState): boolean {
	return settings.notify && settings.notifyStates.includes(state);
}

function wantsSound(settings: AlertSettings, state: AlertState): boolean {
	return settings.sounds[state] !== null;
}

/** What the policy keeps: every session it has seen, and the least time between two alerts of one status. */
interface AlertsState {
	tracked: Map<string, Tracked>;
	interval: number;
}

/** What a decision is made against: what is on screen, the settings, and the time. */
interface AlertMoment {
	attention: Attention;
	settings: AlertSettings;
	now: number;
}

/** Tell about the session's current status now, built from what it says now. */
function alert(id: string, entry: Tracked, state: AlertState, settings: AlertSettings, now: number): AlertAction[] {
	entry.waiting = null;
	entry.last.set(state, now);
	const sound = settings.sounds[state];
	if (entry.child !== null) entry.toldChildren.set(entry.child, state);
	if (wantsNotice(settings, state)) {
		entry.shown = state;
		const child = entry.child === null ? null : entry.session.children.find(task => task.id === entry.child) ?? null;
		return [{ kind: "show", notice: { session: id, ...describeNotice(entry.session, entry.status, child) }, sound }];
	}
	const actions: AlertAction[] = [];
	if (entry.shown !== null) {
		entry.shown = null;
		actions.push({ kind: "withdraw", session: id });
	}
	if (sound !== null) actions.push({ kind: "sound", session: id, sound });
	return actions;
}

function withdraw(id: string, entry: Tracked): AlertAction[] {
	if (entry.shown === null) return [];
	entry.shown = null;
	return [{ kind: "withdraw", session: id }];
}

/** The status that counts now, and its child's path, keeping the child that counted before while it holds the same status. */
function countedNow(entry: Tracked, session: TerminalSession, counted: ReturnType<typeof alertStatus>): { status: ShownStatus; child: string | null } {
	const status = counted.status;
	const child = counted.child?.id ?? null;
	// The child that counted before keeps counting while it holds the same status, so a second task needing you is not told again, whatever its path.
	const kept = entry.child === null ? undefined : session.children.find(task => task.id === entry.child);
	if (child !== null && kept !== undefined && session.state.kind === "running" && shownChildStatus(kept).kind === status.kind) {
		return { status: shownChildStatus(kept), child: kept.id };
	}
	return { status, child };
}

/** Forget the children that left the status they were told for. */
function forgetLeftChildren(entry: Tracked, session: TerminalSession): void {
	// A child that left the status it was told for may be told again later.
	for (const [path, told] of entry.toldChildren) {
		const task = session.state.kind === "running" ? session.children.find(each => each.id === path) : undefined;
		if (task === undefined || shownChildStatus(task).kind !== told) entry.toldChildren.delete(path);
	}
}

/** Whether a move into an alert status is not told about: nothing chosen for it, its child already told, or its worktree on screen. */
function staysQuiet(entry: Tracked, state: AlertState, moment: AlertMoment): boolean {
	if (!wantsNotice(moment.settings, state) && !wantsSound(moment.settings, state)) return true;
	// A child already told about for this status, which never left it, is not told again.
	if (entry.child !== null && entry.toldChildren.get(entry.child) === state) return true;
	return shownInFocusedWindow(entry.session, moment.attention);
}

/** Whether the session's own program, not one of its tasks, waits for a sign-in. */
function asksSignIn(entry: Tracked): boolean {
	return entry.child === null && entry.status.kind === "needs-you" && entry.status.reason === "auth";
}

/** When a session that just moved to `state` may be told about: after the interval since the last time, and a sign-in only once it held. */
function dueAt(alerts: AlertsState, entry: Tracked, state: AlertState, now: number): number {
	const last = entry.last.get(state);
	return Math.max(asksSignIn(entry) ? now + SIGN_IN_HOLD_MILLISECONDS : now, last === undefined ? now : last + alerts.interval);
}

/** Tell about a session that just moved to its status, or let it wait until it is due. `actions` withdraw what was on screen. */
function tellMove(alerts: AlertsState, id: string, entry: Tracked, marked: boolean, moment: AlertMoment, actions: AlertAction[]): AlertAction[] {
	const kind = entry.status.kind;
	// A session with no status mark, such as a plain shell, is never told about, not even when it ends badly.
	if (!marked || !isAlertState(kind)) return actions;
	const state = kind;
	if (staysQuiet(entry, state, moment)) return actions;
	const due = dueAt(alerts, entry, state, moment.now);
	if (due > moment.now) {
		entry.waiting = { state, due };
		return actions;
	}
	// A new notification replaces the old one, so there is nothing to withdraw first.
	const told = alert(id, entry, state, moment.settings, moment.now);
	return told.some(action => action.kind === "show") ? told : [...actions, ...told];
}

/** A waiting alert whose reason became, or stopped being, a sign-in is due at another time. */
function retimeWaiting(alerts: AlertsState, id: string, entry: Tracked, marked: boolean, moment: AlertMoment): AlertAction[] {
	if (entry.waiting === null) return [];
	entry.waiting = null;
	return tellMove(alerts, id, entry, marked, moment, []);
}

/** A session that ended: it is no longer tracked, and its notification goes. */
function dropSession(alerts: AlertsState, id: string, entry: Tracked | undefined): AlertAction[] {
	alerts.tracked.delete(id);
	return entry?.shown != null ? [{ kind: "withdraw", session: id }] : [];
}

/** `StatusAlerts.changed`. */
function changeSession(alerts: AlertsState, change: TerminalChange, moment: AlertMoment): AlertAction[] {
	const entry = alerts.tracked.get(change.id);
	const session = change.session;
	if (session === null) return dropSession(alerts, change.id, entry);
	const counted = alertStatus(session);
	if (entry === undefined) {
		// The first sight of a session is never told about: it may be one that was already there.
		alerts.tracked.set(change.id, { session, status: counted.status, child: counted.child?.id ?? null, toldChildren: new Map(), shown: null, last: new Map(), waiting: null, seen: false, moves: 0 });
		return [];
	}
	const { status, child } = countedNow(entry, session, counted);
	forgetLeftChildren(entry, session);
	const marked = hasStatusMark(session) || hasStatusMark(entry.session);
	// Another child taking over the same status is a move too: the notification on screen was about the one before.
	const moved = entry.status.kind !== status.kind || entry.child !== child;
	const askedSignIn = asksSignIn(entry);
	entry.session = session;
	entry.status = status;
	entry.child = child;
	if (!moved) return askedSignIn === asksSignIn(entry) ? [] : retimeWaiting(alerts, change.id, entry, marked, moment);
	entry.seen = false;
	entry.moves += 1;
	// The notification on screen, and any waiting one, were for the status it just left.
	entry.waiting = null;
	return tellMove(alerts, change.id, entry, marked, moment, withdraw(change.id, entry));
}

/** `StatusAlerts.review`. */
function reviewSessions(alerts: AlertsState, attention: Attention, settings: AlertSettings, now: number): AlertAction[] {
	const actions: AlertAction[] = [];
	for (const [id, entry] of alerts.tracked) actions.push(...reviewEntry(id, entry, attention, settings, now));
	return actions;
}

/** Whether a waiting alert still holds: its status is still the session's, off screen, and still chosen. */
function waitingHolds(entry: Tracked, state: AlertState, here: boolean, settings: AlertSettings): boolean {
	return entry.status.kind === state && !here && (wantsNotice(settings, state) || wantsSound(settings, state));
}

/** Look again at one session: withdraw its notification, or drop or let out its waiting alert. */
function reviewEntry(id: string, entry: Tracked, attention: Attention, settings: AlertSettings, now: number): AlertAction[] {
	const here = shownInFocusedWindow(entry.session, attention);
	const actions = entry.shown !== null && (here || !wantsNotice(settings, entry.shown)) ? withdraw(id, entry) : [];
	const waiting = entry.waiting;
	if (waiting === null) return actions;
	if (!waitingHolds(entry, waiting.state, here, settings)) entry.waiting = null;
	else if (waiting.due <= now) actions.push(...alert(id, entry, waiting.state, settings, now));
	return actions;
}

/** `StatusAlerts.seen`. */
function seeSession(alerts: AlertsState, id: string): AlertAction[] {
	const entry = alerts.tracked.get(id);
	if (entry === undefined) return [];
	entry.seen = true;
	entry.waiting = null;
	return withdraw(id, entry);
}

/** `StatusAlerts.held`. */
function heldSessions(alerts: AlertsState): string[] {
	return [...alerts.tracked].filter(([, entry]) => (entry.status.kind === "needs-you" || entry.shown !== null) && !entry.seen && hasStatusMark(entry.session)).map(([id]) => id);
}

/** `StatusAlerts.standing`. */
function standingOf(alerts: AlertsState, id: string): ReturnType<StatusAlerts["standing"]> {
	const entry = alerts.tracked.get(id);
	const moves = entry?.moves;
	return (kind, attention, settings) => {
		if (entry === undefined || alerts.tracked.get(id) !== entry || entry.moves !== moves || entry.seen) return false;
		const state = entry.status.kind;
		if (!isAlertState(state) || shownInFocusedWindow(entry.session, attention)) return false;
		return kind === "show" ? wantsNotice(settings, state) : wantsSound(settings, state);
	};
}

/** `StatusAlerts.nextDue`. */
function nextDueOf(alerts: AlertsState): number | null {
	let next: number | null = null;
	for (const entry of alerts.tracked.values()) {
		if (entry.waiting !== null && (next === null || entry.waiting.due < next)) next = entry.waiting.due;
	}
	return next;
}

export function createStatusAlerts(interval: number = NOTICE_INTERVAL_MILLISECONDS): StatusAlerts {
	const alerts: AlertsState = { tracked: new Map(), interval };
	return {
		changed: (change, attention, settings, now) => changeSession(alerts, change, { attention, settings, now }),
		review: (attention, settings, now) => reviewSessions(alerts, attention, settings, now),
		seen: id => seeSession(alerts, id),
		held: () => heldSessions(alerts),
		standing: id => standingOf(alerts, id),
		nextDue: () => nextDueOf(alerts),
		clear() {
			const actions: AlertAction[] = [];
			for (const [id, entry] of alerts.tracked) actions.push(...withdraw(id, entry));
			alerts.tracked.clear();
			return actions;
		},
	};
}

/** What a runner needs from where it runs: the main process, or the mock engine. */
export interface AlertRunnerDependencies {
	attention(): Attention;
	settings(): AlertSettings;
	/** Carry out each action, in order. */
	act(action: AlertAction): void;
	now?: () => number;
	setTimer?: (run: () => void, delay: number) => unknown;
	clearTimer?: (timer: unknown) => void;
	interval?: number;
}

export interface AlertRunner {
	/** A session changed. */
	changed(change: TerminalChange): void;
	/** What is on screen or the settings changed. */
	review(): void;
	/** The person saw this session (see `StatusAlerts.seen`). */
	seen(id: string): void;
	/** The sessions that need the person and were not seen (see `StatusAlerts.held`). */
	held(): string[];
	/** See `StatusAlerts.standing`; read with what is on screen and the settings at the time of asking. */
	standing(id: string): AlertStanding;
	/** Withdraw every notification and stop the timer, for quitting. */
	stop(): void;
}

/**
 * The policy with its clock and its one timer, so a waiting alert goes out
 * when its interval ends without anything else happening. Shared by the main
 * process and the mock engine, so both decide the same way.
 */
export function createAlertRunner(dependencies: AlertRunnerDependencies): AlertRunner {
	const { attention, settings, act, now = Date.now, interval } = dependencies;
	const setTimer = dependencies.setTimer ?? ((run: () => void, delay: number) => setTimeout(run, delay));
	const clearTimer = dependencies.clearTimer ?? ((timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>));
	const policy = createStatusAlerts(interval);
	let timer: unknown = null;
	let stopped = false;

	const carry = (actions: AlertAction[]) => {
		for (const action of actions) act(action);
		schedule();
	};
	const schedule = () => {
		if (timer !== null) clearTimer(timer);
		timer = null;
		const due = policy.nextDue();
		if (due === null || stopped) return;
		timer = setTimer(() => {
			timer = null;
			if (!stopped) carry(policy.review(attention(), settings(), now()));
		}, Math.max(0, due - now()));
	};

	return {
		changed(change) {
			if (!stopped) carry(policy.changed(change, attention(), settings(), now()));
		},
		review() {
			if (!stopped) carry(policy.review(attention(), settings(), now()));
		},
		seen(id) {
			if (!stopped) carry(policy.seen(id));
		},
		held: () => policy.held(),
		standing(id) {
			const stands = policy.standing(id);
			return kind => stands(kind, attention(), settings());
		},
		stop() {
			if (stopped) return;
			for (const action of policy.clear()) act(action);
			stopped = true;
			if (timer !== null) clearTimer(timer);
			timer = null;
		},
	};
}

/**
 * A desktop notification for a bot item that needs the person and has no
 * session to show it (see `BotItem` in ./bots.ts): a staged worktree, a
 * notify match, a take that failed, and, from the `pr` level on, a pull
 * request with no commits, a merge that does not hold what it should, or
 * one closed without merging. `key` is the issue's key, or "" for a summary
 * of several.
 */
export interface BotNotice {
	repository: string;
	bot: string;
	key: string;
	title: string;
	body: string;
}

/** The most notifications one check of a bot raises one by one. Past it, one more says how many others there are. */
export const BOT_NOTICE_LIMIT = 3;

const BOT_NOTICE_PREFIX = "bot:";

/** The id a bot notice is kept under, apart from every session's: one per repository, bot, and issue. */
export function botNoticeId(notice: Pick<BotNotice, "repository" | "bot" | "key">): string {
	return `${BOT_NOTICE_PREFIX}${JSON.stringify([notice.repository, notice.bot, notice.key])}`;
}

/** Whether a notification's id is a bot notice's rather than a session's. */
export function isBotNoticeId(id: string): boolean {
	return id.startsWith(BOT_NOTICE_PREFIX);
}

const CHECKS_NOTICE_PREFIX = "checks:";

/** The notice that a worker's pull request still fails after the last try (issue 1246). Its id names the worktree, never a session, so no status notice replaces or withdraws it. */
export function stuckChecksNotice(worktree: string, pull: number): StatusNotice {
	return { session: `${CHECKS_NOTICE_PREFIX}${worktree}`, title: `Pull request #${pull} still fails`, body: `In ${folderName(worktree)}: Timber sends its failing checks no more. Look at it, or write in Follow up on its card.` };
}

/** The session a click on a notice shows: the one it names, for one about a pull request's checks the first in its worktree, and none for a bot's. */
export function clickedNoticeSession(id: string, sessionsIn: (worktree: string) => readonly { id: string }[]): string | null {
	if (isBotNoticeId(id)) return null;
	return id.startsWith(CHECKS_NOTICE_PREFIX) ? sessionsIn(id.slice(CHECKS_NOTICE_PREFIX.length))[0]?.id ?? null : id;
}

const BOT_NOTICE_HEADLINES: Record<BotItem["kind"], string> = {
	"staged": "staged",
	"notify": "found",
	"no-commits": "has no commits for",
	"mismatch": "found a merge that does not hold",
	"pr-closed": "saw the pull request closed for",
	"take-failed": "could not take",
};

/**
 * The words of a bot item's notification, such as "planner staged #12" over
 * the issue's title. Text from Timber or the tracker is made safe to show and
 * cut short (`displayText`), so the main process never refuses the notice.
 */
export function describeBotNotice(repository: string, item: BotItem): BotNotice {
	const key = /^\d+$/.test(item.key) ? `#${item.key}` : item.key;
	const detail = displayText(item.detail, 300).trim();
	const body = item.kind === "staged" ? `${detail} Start its agent in the Bots view.`.trim() : detail;
	return { repository, bot: item.bot, key: item.key, title: displayText(`${item.bot} ${BOT_NOTICE_HEADLINES[item.kind]} ${key}`, 200), body: body === "" ? "See the Bots view." : body };
}

/** The one notification for the items of a check past `BOT_NOTICE_LIMIT`. */
export function describeBotNoticeRest(repository: string, bot: string, count: number): BotNotice {
	return { repository, bot, key: "", title: `${bot}: ${count} more need you`, body: "See the Bots view." };
}

/** The longest title or body a bot notice may have, in characters. */
const BOT_NOTICE_TEXT_LIMIT = 500;

/** Whether a value from the window is a bot notice the main process may show: short text, with no control character. */
export function isBotNotice(value: unknown): value is BotNotice {
	if (typeof value !== "object" || value === null) return false;
	const notice = value as Record<string, unknown>;
	const text = (field: unknown, filled: boolean) => typeof field === "string" && field.length <= BOT_NOTICE_TEXT_LIMIT && (!filled || field.trim() !== "")
		&& !/[\u0000-\u001f\u007f]/u.test(field);
	return text(notice.repository, true) && text(notice.bot, true) && text(notice.key, false) && text(notice.title, true) && text(notice.body, true);
}
