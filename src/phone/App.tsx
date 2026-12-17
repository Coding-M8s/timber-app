import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import { fingerprint } from "../shared/phone/fingerprint";
import type { PhoneEngine } from "../shared/phone/methods";
import { OFFER_PATH } from "../shared/phone/offer";
import { messageOf } from "../shared/error-message";
import { withWaitingOrder } from "../mainview/waiting";
import { THEME_STYLE_ID } from "../shared/theme";
import { type PhoneAppearance, nextAppearance, phoneThemeStyleSheet, readAppearance, themeColor } from "./appearance";
import { type WorktreeColors, readWorktreeColors } from "./worktree-colors";
import type { PhonePlatform } from "./platform";
import type { PushView } from "./push-state";
import { type Folds, changedFolds, openAround, readFolded, toggleFolded } from "./folded";
import { useFileDrafts } from "./use-file-drafts";
import { useRecentFiles } from "./use-recent-files";
import { type SavedPlaces, createPlaces } from "./places";
import { phoneName } from "./phone-format";
import { anotherDesktop, engineKeys, newSavedDesktop, parseSavedDesktop, serializeSavedDesktop, type SavedDesktop } from "./saved-desktop";
import { createConnectionLog, followConnection, inFront, unopenedReason } from "./connection-log";
import { ConnectionLogContext, useConnectionLog } from "./use-connection-log";
import { type Connection, type SocketEngine, createSocketEngine } from "./socket-engine";
import { TAKEN_OVER_REASON, afterRemoval, hasHeader, insteadOfRestored, answersWithin, type OpenedScreen, openedAway, openedEffectPlan, openingScreen, settledRead, shownWorktree, socketHeld, codeStepOffer, comeBackStep, connectedScreen, reconnectWish, endsSetupWaits, forgetReload, keptProblem, linkStep, probeOutcome, reloadsOnce, settleStep, typedCode, workspaceProblem } from "./app-parts";
import type { TerminalSession } from "../shared/terminal";
import { useBadge } from "./use-badge";
import { usePush } from "./use-push";
import { closeNotice, stopPush } from "./push-sync";
import { EMPTY, type FetchAnswer, type Workspace, type WorkspaceReads, createWorkspaceReads, withTerminalChange } from "./workspace-reads";
import { createDemoEngine } from "./demo-engine";
import { createReconnector } from "./reconnect";
import { ConfirmScreen } from "./screens/ConfirmScreen";
import { ConnectionLogScreen } from "./screens/ConnectionLogScreen";
import type { Status } from "./screens/parts";
import type { OpeningTab } from "./worktree-views";
import { WelcomeScreen } from "./screens/WelcomeScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { type HomeView, WorkspaceScreen } from "./screens/WorkspaceScreen";
import { LEFT_NOTE, NOT_KEPT_NOTE, type Offered, appOpening, emptyWhy, refusedWhy } from "./home-screen";
import { useHomeScreen } from "./use-home-screen";
import { startBaseOf } from "./action-plan";
import { createSetupWaits } from "./setup-waits";
import { type PhoneIssueBoard, createPhoneIssueBoard } from "./issue-board";
import { IssuesScreen } from "./screens/IssuesScreen";
import { withListed } from "./repository-words";
import { AddRepositoryScreen } from "./screens/AddRepositoryScreen";
import { NewWorktreeScreen } from "./screens/NewWorktreeScreen";
import { WorktreeScreen } from "./screens/WorktreeScreen";
import { ArenaScreen } from "./screens/ArenaScreen";
import { ArenaCompareScreen } from "./screens/ArenaCompareScreen";
import type { KeepOutcome } from "./arena-view";

/**
 * The phone page: Welcome until a desktop is saved, then Workspace and Worktree
 * over the desktop's Engine (see docs/phone.md). The QR link opens the page
 * with the desktop's offer after #, which goes to Confirm without any network
 * and is cleared from the address bar. Pair on Confirm saves the desktop, then
 * connects.
 *
 * The workspace stays live (issue 452): the desktop passes on every terminal
 * change, which the page applies at once, and every repository change, which
 * the page reads again with `loadRepository` (src/phone/workspace-reads.ts).
 *
 * The demo runs the same screens on the mock engine, with no socket and
 * nothing saved.
 */

export const USED_REASON = "This code was wrong, used, or is too old. Press New code in Settings, Phone on the desktop and scan again.";
export const REMOVED_REASON = "This phone was removed on the desktop.";
export const UNKNOWN_REASON = "This desktop no longer knows this phone. Press New code in Settings, Phone on the desktop and scan again.";
export const STALE_REASON = "This page is older than Timber on your desktop. Close this tab and open the link again.";
export const BUSY_REASON = "Timber is busy with other connections. Try again in a moment.";
/** How long a phone back at the front waits for an answer before it takes the socket for dead. */
const PROBE_MS = 3000;
/** How long Disconnect waits for the desktop to forget this phone's notifications. */
const STOP_PUSH_MS = 1500;
/** How long a change of place waits to be written, so a scroll is one write. */
const WRITE_PLACES_MS = 250;
const unreachableReason = (origin: string) => {
	const { host, protocol } = new URL(origin);
	const where = protocol === "https:" ? "has Tailscale on" : "is on the same Wi-Fi";
	return `Could not reach Timber at ${host}. Check that Let phones connect is on in Settings, Phone and that this phone ${where}.`;
};
/** What the page says for a connection that did not open and proves nothing about the pairing. */
function failureReason(result: Connection, origin: string): string {
	if (result.state === "busy") return BUSY_REASON;
	if (result.state === "lost" && result.replaced) return TAKEN_OVER_REASON;
	return unreachableReason(origin);
}
/** Why the page forgets the saved desktop, for each answer that makes it. */
const FORGET_REASONS = { removed: REMOVED_REASON, used: USED_REASON, unknown: UNKNOWN_REASON, stale: STALE_REASON };

const DARK_QUERY = "(prefers-color-scheme: dark)";

/**
 * Puts a choice's colors on the page: the stylesheet, which follows the
 * phone by itself under System, and the status bar's color, which a script
 * sets. main.tsx calls it before the first draw, so a saved choice shows at
 * once.
 */
export function showAppearance(appearance: PhoneAppearance, header: boolean): void {
	let style = document.getElementById(THEME_STYLE_ID);
	if (style === null) {
		style = document.createElement("style");
		style.id = THEME_STYLE_ID;
		document.head.append(style);
	}
	style.textContent = phoneThemeStyleSheet(appearance);
	document.getElementById("timber-theme-color")?.setAttribute("content", themeColor(appearance, matchMedia(DARK_QUERY).matches, header));
}

/** An arena, by its repository's path and its name. */
interface ArenaPlace {
	repository: string;
	arena: string;
}

type Screen =
	/** `note` says that nothing is saved here, when that is all that is known. */
	| { name: "welcome"; reason: string | null; note?: string | null }
	| ({ name: "confirm"; reason: string | null } & Offered)
	| { name: "workspace" }
	/** `session` opens that session's Terminal screen at once (a mark on the Workspace list, or a tapped notification). */
	/** `restored` is the one the app came back to by itself (issue 911). `from` is the arena it was opened from (issue 920): Back goes there. */
	| { name: "worktree"; id: string; session?: string | undefined; tab?: OpeningTab | undefined; restored?: boolean; from?: ArenaPlace | undefined }
	/** An arena's attempts, opened from its header on Workspace (issue 920). */
	| ({ name: "arena" } & ArenaPlace)
	/** Two of an arena's attempts compared file by file, opened from the Arena screen. */
	| ({ name: "arena-compare" } & ArenaPlace)
	/**
	 * New worktree in a repository, by path, opened from the + on its header on Workspace. With `workflow`, opened from
	 * the Workflows view of the worktree `from`, by id: that workflow is picked, and Back goes there (issue 918).
	 * `issue` is the selector of the issue Start work chose: Name starts with it, and Back goes to the issues (issue 919).
	 * With `base`, opened from the Branch sheet of the worktree `from` to start a new branch from it: Start from holds
	 * `base`, and Back goes to that worktree and the session `session` whose terminal was open (issue 820).
	 * `attemptOf` is the arena the worktree `from` was opened from (issue 920), so Back from that worktree still goes there.
	 */
	| { name: "new-worktree"; repository: string; workflow?: string; from?: string; issue?: string | undefined; base?: string | undefined; session?: string | undefined; attemptOf?: ArenaPlace | undefined }
	/** A repository's issues (issue 919), by path, opened from its header on Workspace. */
	| { name: "issues"; repository: string }
	/** The phone's own settings (issue 808), opened from Workspace's header. */
	| { name: "settings" }
	/** Add repository (issue 914): the desktop's folders, opened from the button at the end of the Workspace list. */
	| { name: "add-repository" };

export interface AppProps {
	platform: PhonePlatform;
	build: string;
	/** Start in the demo when there is no link and no saved desktop: `bun run dev:phone` does. */
	startInDemo?: boolean;
}

export function App({ platform, build, startInDemo = false }: AppProps) {
	const phone = usePhoneState(platform);
	const { reads, load, reload, connect, readPulls, readArenas, fetchNow } = useConnection(phone, platform, build);
	const openLink = useLink(phone);
	const startDemo = useDemo(phone, reads);
	useOpening(phone, platform, connect, openLink, startInDemo ? startDemo : null);
	useComeBack(phone, platform, connect, load);
	useReconnect(phone, platform, connect);
	const looked = useOpenedPlace(phone, platform, load);
	const push = usePush(platform, () => engineOf(phone), phone.connection.state === "connected", phone.demoActive);
	useBadge(platform, push, phone.workspace.sessions, phone.connection.state === "connected", phone.demoActive);
	const home = useHomeScreen(platform, () => engineOf(phone), desktopConnected(phone));
	const { appearance, colors } = usePhoneLooks(platform, hasHeader(phone.screen.name));
	const log = useConnectionLog(phone.log, phone.screen);
	return (
		<ConnectionLogContext value={log}>
			{screenOf({ phone, platform, load, reload, readPulls, readArenas, fetchNow, connect, openLink, startDemo, appearance, colors, push, home, looked })}
			{log.shown && <ConnectionLogScreen lines={log.lines} build={build} protocol={location.protocol} clipboard={platform.clipboard} onClose={log.close} />}
		</ConnectionLogContext>
	);
}

/** The theme and the Worktree colors (issue 912), both kept on this phone only. */
function usePhoneLooks(platform: PhonePlatform, header: boolean) {
	return { appearance: useAppearance(platform, header), colors: useWorktreeColors(platform) };
}

/** How the Workspace list draws tags and header colors (issue 912), kept through the platform. It is this phone's own: nothing is sent to the desktop. */
function useWorktreeColors(platform: PhonePlatform) {
	const [colors, setColors] = useState<WorktreeColors>(() => readWorktreeColors(platform.worktreeColors.get()));
	const change = useCallback((next: WorktreeColors) => {
		platform.worktreeColors.set(next);
		setColors(next);
	}, [platform]);
	return { colors, change };
}

/**
 * The theme choice, kept through the platform and put on the page, and under
 * System the status bar's color again each time the phone changes. `header`
 * is whether the screen has a header, which the status bar's color follows.
 */
function useAppearance(platform: PhonePlatform, header: boolean) {
	const [appearance, setAppearance] = useState<PhoneAppearance>(() => readAppearance(platform.appearance.get()));
	useEffect(() => {
		showAppearance(appearance, header);
		if (appearance !== "system") return;
		const query = matchMedia(DARK_QUERY);
		const changed = () => showAppearance(appearance, header);
		// Safari before iOS 14 has only the older addListener.
		if (typeof query.addEventListener === "function") {
			query.addEventListener("change", changed);
			return () => query.removeEventListener("change", changed);
		}
		query.addListener(changed);
		return () => query.removeListener(changed);
	}, [appearance, header]);
	const change = useCallback(() => {
		const next = nextAppearance(appearance);
		platform.appearance.set(next);
		setAppearance(next);
	}, [appearance, platform]);
	return { appearance, change };
}

/** A tapped notification, and the screen the app came back to, which waits for the page to look for one (issue 911). Answers whether it has. */
function useOpenedPlace(phone: PhoneState, platform: PhonePlatform, load: () => Promise<void>): boolean {
	const { tapped, looked } = useOpenedSession(phone, platform, load);
	useLeftOff(phone, tapped, looked);
	return looked;
}

/** Where the person left off, kept through the platform (src/phone/places.ts), and written at once when the page goes out of sight. */
function usePlaces(platform: PhonePlatform): SavedPlaces {
	const [places] = useState(() => createPlaces({
		store: platform.places,
		hasDesktop: () => platform.secret.get() !== null,
		hidden: () => document.visibilityState === "hidden",
		later(write) {
			const timer = setTimeout(write, WRITE_PLACES_MS);
			return () => clearTimeout(timer);
		},
	}));
	useEffect(() => {
		const hidden = () => void (document.visibilityState === "hidden" && places.flush());
		document.addEventListener("visibilitychange", hidden);
		window.addEventListener("pagehide", places.flush);
		return () => {
			document.removeEventListener("visibilitychange", hidden);
			window.removeEventListener("pagehide", places.flush);
		};
	}, [places]);
	return places;
}

/**
 * Keeps which worktree the app is on, for the next time it opens (issue 911), and gives up one it came back to when it
 * is gone or a notification was tapped. Welcome and Confirm change nothing: a pairing that is cancelled leaves the
 * place as it was. The demo is never kept.
 */
function useLeftOff({ screen, setScreen, places, demoActive, workspace }: PhoneState, tapped: boolean, looked: boolean) {
	useEffect(() => {
		if (demoActive || !hasHeader(screen.name)) return;
		places.setOpen(screen.name === "worktree" ? screen.id : null);
	}, [screen, demoActive, places]);
	useEffect(() => {
		const instead = insteadOfRestored(screen, workspace.repositories, tapped);
		if (instead !== null) return setScreen(instead);
		// Once it has shown it is a screen like any other, so a list that lacks its worktree for a moment does not end it.
		if (looked && workspace.repositories !== null) setScreen(before => before === screen && before.name === "worktree" && before.restored === true ? { name: "worktree", id: before.id } : before);
	}, [screen, workspace.repositories, tapped, looked]);
}

/**
 * The page's state: the screen, the connection, the workspace, whether it waits, the waiting order, the engine, and
 * the demo. The demo's engine is a ref, so effects never read a stale mode; `generation` is bumped by every start of
 * the demo and every change of connection, so a demo that finishes loading after one knows to give up.
 */
function usePhoneState(platform: PhonePlatform) {
	const [screen, setScreen] = useState<Screen>({ name: "welcome", reason: null });
	const { connection, setConnection, log, cameBack } = useConnectionState(platform);
	const [workspace, setWorkspace] = useState<Workspace>(EMPTY);
	const [busy, setBusy] = useState(false);
	/** What the last Keep came to, when its arena left the list and the screen went to Workspace (issue 920). It stays until dismissed. */
	const [keepNotice, setKeepNotice] = useState<KeepOutcome | null>(null);
	const { waitingOrder, setWaitingOrder } = useWaitingOrder(workspace.sessions);
	const { notice, setNotKept, setupWaits, reveal, setReveal } = useSetupWaits();
	const places = usePlaces(platform);
	const { startingDemo, setStartingDemo, demoActive, setDemoActive, folded, foldsNow, keepFolds, fileDrafts } = useDemoAndFolds(platform);
	const recentFiles = useRecentFiles(platform, demoActive);
	const { engine, demo, issueBoards } = useEngines();
	const generation = useRef(0);
	/** Disconnect is running, so a second tap does nothing. */
	const disconnecting = useRef(false);
	const screenName = useRef(screen.name);
	screenName.current = screen.name;
	const reloadTick = useReloadTick(workspace.repositories);
	return { log, cameBack, screen, setScreen, connection, setConnection, workspace, setWorkspace, busy, setBusy, keepNotice, setKeepNotice, waitingOrder, setWaitingOrder, setNotKept, notice, setupWaits, reveal, setReveal, reloadTick, startingDemo, setStartingDemo, demoActive, setDemoActive, folded, foldsNow, keepFolds, recentFiles, fileDrafts, places, engine, demo, issueBoards, generation, disconnecting, screenName };
}

/** The engine of the desktop, the demo's, and the issues boards opened over them (issue 919), by repository path: those go with the desktop, or the demo. */
function useEngines() {
	const engine = useRef<SocketEngine | null>(null);
	const demo = useRef<PhoneEngine | null>(null);
	const issueBoards = useRef(new Map<string, PhoneIssueBoard>());
	return { engine, demo, issueBoards };
}

/** The sessions that need you, the one that has waited longest first. It outlives a refresh, and goes with the desktop. */
function useWaitingOrder(sessions: Workspace["sessions"]) {
	const [waitingOrder, setWaitingOrder] = useState<readonly string[]>([]);
	useEffect(() => setWaitingOrder(order => withWaitingOrder(order, sessions)), [sessions]);
	return { waitingOrder, setWaitingOrder };
}

/**
 * Whether the demo is starting or active, and the repositories folded in the Workspace list: the saved ones, and the
 * demo's own, which are never saved (issue 861). They go together since the demo shows its own folds. So do the edits
 * of files not saved yet (issue 823), which the demo keeps in memory only.
 */
function useDemoAndFolds(platform: PhonePlatform) {
	const [startingDemo, setStartingDemo] = useState(false);
	const [demoActive, setDemoActive] = useState(false);
	const [folds, setFolds] = useState<Folds>(() => ({ saved: readFolded(platform.folded.get()), demo: [] }));
	/** The folds at this moment, not as last drawn: Create worktree can end after the desktop was forgotten and before the page draws again. */
	const foldsNow = useRef(folds);
	const keepFolds = (change: Partial<Folds>) => {
		foldsNow.current = { ...foldsNow.current, ...change };
		setFolds(foldsNow.current);
	};
	const fileDrafts = useFileDrafts(platform, demoActive);
	return { startingDemo, setStartingDemo, demoActive, setDemoActive, folded: demoActive ? folds.demo : folds.saved, foldsNow, keepFolds, fileDrafts };
}

/** What did not start after the last New worktree, shown on Workspace until the person acts, and the agents still waiting for setup (src/phone/setup-waits.ts). Also the path of the worktree just made, for Workspace to scroll its row into view. */
function useSetupWaits() {
	const [notice, setNotice] = useState<string[]>([]);
	const [setupWaits] = useState(() => createSetupWaits(setNotice));
	const [reveal, setReveal] = useState<string | null>(null);
	/** The browser did not keep the pairing this page made, which Workspace says first. */
	const [notKept, setNotKept] = useState(false);
	return { notice: notKept ? [NOT_KEPT_NOTE, ...notice] : notice, setNotKept, setupWaits, reveal, setReveal };
}

/** Goes up each time the workspace's repositories are read again, by a pull or live, so an open worktree reads its changes again. */
function useReloadTick(repositories: Workspace["repositories"]) {
	const [reloadTick, setReloadTick] = useState(0);
	useEffect(() => setReloadTick(tick => tick + 1), [repositories]);
	return reloadTick;
}

type PhoneState = ReturnType<typeof usePhoneState>;
/** Connect to a saved desktop; `pairing` is the Confirm screen it came from, if any. */
type Connect = (saved: SavedDesktop, pairing: Offered | null) => Promise<void>;

/** The saved desktop, or null. */
const savedDesktop = (platform: PhonePlatform): SavedDesktop | null => parseSavedDesktop(platform.secret.get());

/** The desktop being paired and not connected yet, or null. */
const pendingDesktop = (platform: PhonePlatform): SavedDesktop | null => parseSavedDesktop(platform.pending.get());

/** The desktop to connect to: the saved one, else the one a pairing was cut off with, which may have taken the code. */
const heldDesktop = (platform: PhonePlatform): SavedDesktop | null => savedDesktop(platform) ?? pendingDesktop(platform);

/** Connected to a desktop, not running the demo. */
const desktopConnected = ({ connection, demoActive }: PhoneState): boolean => connection.state === "connected" && !demoActive;

/** The engine the page reads now: the demo's while it runs, else the desktop's. */
const engineOf = ({ demo, engine }: PhoneState): PhoneEngine | null => demo.current ?? engine.current;

/** The workspace's reads (src/phone/workspace-reads.ts), made once, over this page's engine and state. */
function useWorkspaceReads(phone: PhoneState) {
	const { setWorkspace, workspace } = phone;
	const shown = useRef(workspace.repositories);
	shown.current = workspace.repositories;
	const [reads] = useState(() => createWorkspaceReads<PhoneEngine>({ engine: () => engineOf(phone), update: setWorkspace, shown: () => shown.current }));
	return reads;
}

/** Reading the workspace, and connecting to the saved desktop. */
function useConnection(phone: PhoneState, platform: PhonePlatform, build: string) {
	const { setScreen, setBusy, engine } = phone;
	const reads = useWorkspaceReads(phone);
	const { load, reload, readPulls, readArenas, fetchChanged, fetchNow, sidebarChanged, pullRequestsChanged, sleepingChanged } = reads;

	/** What to do with how a connection went. Answers whether it is connected. */
	const settle = useCallback((result: Connection, saved: SavedDesktop, pairing: Offered | null): boolean => {
		const step = settleStep(result, pairing !== null);
		if (result.state === "stale") reloadOrSayStale(phone, result.build);
		else if (step === "failed") sayFailure(phone, pairing, failureReason(result, saved.origin));
		else if (step !== "connected") refused(phone, platform, saved, pairing, FORGET_REASONS[step]);
		return step === "connected";
	}, [platform]);

	const connect: Connect = useCallback(async (saved, pairing) => {
		leaveForDesktop(phone, pairing);
		engine.current?.close();
		const next = createSocketEngine({
			origin: saved.origin,
			...engineKeys(saved),
			deviceId: saved.deviceId,
			token: saved.deviceToken,
			name: phoneName(navigator.userAgent, { apple: platform.homeScreen.apple(), ownApp: platform.homeScreen.ownApp() }),
			build,
			onSeen: session => void closeNotice(platform.push, session),
		});
		engine.current = next;
		// Pair on Confirm keeps the desktop as pending, and so does a home-screen app that pairs by its own code with no Confirm screen.
		watchConnection(phone, platform, next, isPending(platform, saved));
		next.onTerminalChanged(change => {
			if (engine.current === next) phone.setWorkspace(before => ({ ...before, sessions: withTerminalChange(before.sessions, change) }));
		});
		next.onRepositoryChanged(path => {
			if (engine.current === next) void reload(next, path);
		});
		next.onFetchChanged(status => fetchChanged(next, status));
		// What only the desktop's settings hold, and the pull requests, arrive as events, so no read follows them (issue 867).
		next.onSidebarChanged(state => sidebarChanged(next, state));
		next.onPullRequestsChanged(path => pullRequestsChanged(next, path));
		// The worktrees where an agent sleeps, told with the whole set (issue 920).
		next.onSleepingChanged(worktrees => sleepingChanged(next, worktrees));
		setBusy(true);
		const result = await next.connect();
		setBusy(false);
		if (engine.current !== next || !settle(result, saved, pairing)) return;
		forgetReload(() => sessionStorage);
		if (pairedLoadsAgain(phone, platform, saved)) return location.reload();
		setScreen(before => connectedScreen(before, pairing !== null));
		await load();
	}, [build, load, platform, settle]);

	return { reads, load, reload, connect, readPulls, readArenas, fetchNow };
}

/** The connection, its log, and when the page last came to the front in milliseconds: 0 while it has been there since it loaded. */
function useConnectionState(platform: PhonePlatform) {
	const [connection, setConnection] = useState<Connection>({ state: "lost", replaced: false });
	const [log] = useState(() => createConnectionLog(platform.connectionLog));
	const cameBack = useRef(0);
	useEffect(() => {
		const changed = () => {
			if (document.visibilityState === "visible") cameBack.current = Date.now();
		};
		document.addEventListener("visibilitychange", changed);
		return () => document.removeEventListener("visibilitychange", changed);
	}, []);
	return { connection, setConnection, log, cameBack };
}

/** A desktop wins over the demo, and the issues boards start afresh for a desktop being paired. */
function leaveForDesktop(phone: PhoneState, pairing: Offered | null) {
	leaveDemo(phone);
	phone.setupWaits.dropAll();
	// Another desktop may hold another repository at the same path.
	if (pairing !== null) phone.issueBoards.current.clear();
}

/** Keeps what just paired. Safari has read this page's manifest by then, so a tab loads once more for the one that pairs the app. */
const pairedLoadsAgain = (phone: PhoneState, platform: PhonePlatform, saved: SavedDesktop): boolean =>
	keepPaired(phone, platform, saved) && platform.homeScreen.separateApp() && platform.homeScreen.linked();

/** Whether this desktop is the one being paired. */
const isPending = (platform: PhonePlatform, desktop: SavedDesktop): boolean => pendingDesktop(platform)?.deviceId === desktop.deviceId;

/** A desktop that connected while it was being paired is saved from now on. Answers whether it was, and the phone kept it. */
function keepPaired(phone: PhoneState, platform: PhonePlatform, connected: SavedDesktop): boolean {
	if (!isPending(platform, connected)) return false;
	// Where the person left off was in the worktrees of the desktop saved before, if another (issue 911).
	if (anotherDesktop(savedDesktop(platform), connected)) phone.places.clear();
	const kept = platform.secret.set(serializeSavedDesktop(connected));
	platform.pending.clear();
	platform.left.clear();
	phone.setNotKept(!kept);
	return kept;
}

/**
 * The desktop refused this phone. A refused pairing forgets only itself: a desktop saved before it stays, and Confirm
 * says why. A refusal of the saved desktop forgets that.
 */
function refused(phone: PhoneState, platform: PhonePlatform, saved: SavedDesktop, pairing: Offered | null, reason: string) {
	if (!isPending(platform, saved)) return forgetDesktop(phone, platform, reason);
	platform.pending.clear();
	if (pairing !== null && savedDesktop(platform) !== null) return sayFailure(phone, pairing, reason);
	dropEngine(phone);
	phone.setScreen({ name: "welcome", reason: refusedWhy({ asked: pairing !== null, reason, left: platform.left.get(), ownApp: platform.homeScreen.ownApp(), used: USED_REASON }) });
}

/**
 * Follows the engine's connection, writes it in the connection log, and forgets the desktop when it says in an
 * encrypted frame that this phone was removed. A refusal counts as one of the pairing code only before the engine
 * made by Pair has connected.
 */
function watchConnection(phone: PhoneState, platform: PhonePlatform, next: SocketEngine, pairing: boolean) {
	const logged = followConnection(pairing);
	next.onChange(change => {
		if (phone.engine.current !== next) return;
		phone.setConnection(change);
		logChange(phone, logged, change);
		if (endsSetupWaits(change.state)) phone.setupWaits.dropAll();
		if (change.state === "revoked") forgetDesktop(phone, platform, REMOVED_REASON);
	});
}

/** Writes a change of the engine's connection in the connection log, when the log says something of it. */
function logChange(phone: PhoneState, logged: ReturnType<typeof followConnection>, change: Connection) {
	const visible = inFront(document.visibilityState === "visible", phone.cameBack.current, Date.now());
	const reason = logged(change, { online: navigator.onLine, visible });
	if (reason !== null) phone.log.add(reason);
}

/** Closes the engine and empties the page's view of the desktop. */
function dropEngine(phone: PhoneState) {
	const { engine, setConnection, setWorkspace, setWaitingOrder } = phone;
	phone.setupWaits.dropAll();
	engine.current?.close();
	engine.current = null;
	phone.issueBoards.current.clear();
	setConnection({ state: "lost", replaced: false });
	setWorkspace(EMPTY);
	setWaitingOrder([]);
	// What a Keep came to is about this desktop's arena.
	phone.setKeepNotice(null);
}

/** Forget the saved desktop and go to Welcome, saying why. */
function forgetDesktop(phone: PhoneState, platform: PhonePlatform, reason: string | null) {
	// A removed phone's subscription is the desktop's to forget already; this phone drops its own too.
	if (reason === REMOVED_REASON) void platform.push.disable().catch(() => undefined);
	platform.secret.clear();
	// The number on the icon is this desktop's: it goes, and the worker's kept time with it, since another desktop has another clock (issue 828).
	platform.badge.forget();
	// The folded paths are this desktop's repositories', so they go with it.
	platform.folded.clear();
	phone.keepFolds({ saved: [] });
	// So are the files opened lately in its worktrees (issue 915), and the edits of its files not saved yet (issue 823).
	phone.recentFiles.forget();
	phone.fileDrafts.forget();
	// And so is where the person left off (issue 911).
	phone.places.clear();
	platform.pending.clear();
	platform.left.set(reason ?? LEFT_NOTE);
	phone.setNotKept(false);
	dropEngine(phone);
	phone.setScreen({ name: "welcome", reason });
}

/** Fold or open repositories: the demo's folds stay in memory, the others are saved on this phone (and nowhere else). */
function changeFolds(phone: PhoneState, platform: PhonePlatform, change: (paths: readonly string[]) => readonly string[]) {
	const changed = changedFolds(phone.foldsNow.current, phone.demo.current !== null, change);
	if (changed === null) return;
	phone.keepFolds(changed.folds);
	if (changed.save !== null) platform.folded.set(changed.save);
}

/**
 * Leave the demo, or a start of it still loading: the sample rows, and a demo read still in flight, must not
 * outlive it. Nothing saved is touched.
 */
function leaveDemo(phone: PhoneState) {
	const { demo, generation, setStartingDemo, setDemoActive, keepFolds, setWorkspace, setWaitingOrder } = phone;
	generation.current += 1;
	setStartingDemo(false);
	if (demo.current === null) return;
	phone.setupWaits.dropAll();
	demo.current = null;
	phone.issueBoards.current.clear();
	setDemoActive(false);
	keepFolds({ demo: [] });
	phone.recentFiles.leaveDemo();
	phone.fileDrafts.leaveDemo();
	setWorkspace(EMPTY);
	setWaitingOrder([]);
	phone.setKeepNotice(null);
}

/** Try the demo: the mock engine in place of the desktop's, loaded when asked. A link, a Disconnect, or a later start since wins. */
function useDemo(phone: PhoneState, reads: WorkspaceReads<PhoneEngine>) {
	const { load } = reads;
	const { setScreen, setConnection, setWorkspace, setStartingDemo, setDemoActive, engine, demo, generation } = phone;
	return useCallback(async () => {
		const mine = ++generation.current;
		setStartingDemo(true);
		let made: PhoneEngine;
		try {
			made = await createDemoEngine();
		} catch (error) {
			if (generation.current !== mine) return;
			setStartingDemo(false);
			setScreen({ name: "welcome", reason: `The demo could not start. ${messageOf(error)}` });
			return;
		}
		if (generation.current !== mine) return;
		setStartingDemo(false);
		phone.setupWaits.dropAll();
		engine.current?.close();
		engine.current = null;
		demo.current = made;
		// The demo's terminals change as the desktop's do: a session the Actions start shows in the lists.
		made.onTerminalChanged(change => {
			if (demo.current === made) setWorkspace(before => ({ ...before, sessions: withTerminalChange(before.sessions, change) }));
		});
		// The mock fires what the desktop would: a repository's change, a tag, a group, the list, and pull requests (issue 867).
		made.onRepositoryChanged(path => void reads.reload(made, path));
		made.onSidebarChanged(state => reads.sidebarChanged(made, state));
		made.onPullRequestsChanged(path => reads.pullRequestsChanged(made, path));
		made.onSleepingChanged(worktrees => reads.sleepingChanged(made, worktrees));
		setDemoActive(true);
		setConnection({ state: "lost", replaced: false });
		setWorkspace(EMPTY);
		setScreen({ name: "workspace" });
		await load();
	}, [reads]);
}

/**
 * A stale page reloads once for the desktop's build; still stale after that, Welcome says so. The saved desktop
 * stays: a close with no answer proves nothing, and a stale page is not a refusal.
 */
function reloadOrSayStale(phone: PhoneState, build: string) {
	if (reloadsOnce(() => sessionStorage, build)) return location.reload();
	dropEngine(phone);
	phone.setScreen({ name: "welcome", reason: STALE_REASON });
}

/**
 * Why a connection failed: on Confirm while pairing (the record stays, since the desktop may have taken the code
 * already, and Pair again tries with the same keys), else as the workspace's problem.
 */
function sayFailure({ setScreen, setWorkspace }: PhoneState, pairing: Offered | null, reason: string) {
	if (pairing !== null) setScreen({ name: "confirm", reason, ...pairing });
	else setWorkspace(before => keptProblem(before, reason));
}

/**
 * A link, from the address bar or pasted, or a short code typed: show Confirm for it. A link needs no network,
 * since a connection would spend the one-time offer. A code reads the desktop's public offer from this page's own
 * origin, which spends nothing, and Confirm shows its fingerprint as for a link. A link to another desktop opens
 * that desktop's own page, which does the same.
 */
function useLink(phone: PhoneState) {
	return useCallback((text: string, fromAddress: boolean) => {
		const code = typedCode(text);
		if (code !== null) return void openCode(phone, code);
		openLink(phone, text, fromAddress);
	}, []);
}

/** Shows Confirm for a pasted or opened link, goes to another desktop's page, or says why the link is no use. */
function openLink(phone: PhoneState, text: string, fromAddress: boolean) {
	const step = linkStep(text, location.origin);
	if ("elsewhere" in step) return location.assign(step.elsewhere);
	if (fromAddress) history.replaceState(null, "", `${location.pathname}${location.search}`);
	// A link wins over the demo, even one still loading.
	leaveDemo(phone);
	if ("reason" in step) return phone.setScreen({ name: "welcome", reason: step.reason });
	phone.setScreen({ name: "confirm", reason: null, ...step });
}

/** Reads the offer on offer from this page's desktop, and shows Confirm for `code`, or says why it cannot. */
async function openCode(phone: PhoneState, code: string) {
	leaveDemo(phone);
	phone.setBusy(true);
	const step = await offerStep(phone, code);
	phone.setBusy(false);
	if ("reason" in step) phone.setScreen({ name: "welcome", reason: step.reason });
	else phone.setScreen({ name: "confirm", reason: null, ...step });
}

/** What the offer on offer from this page's desktop says of `code`, written in the connection log when it is no offer or nothing answered. */
async function offerStep(phone: PhoneState, code: string): Promise<ReturnType<typeof codeStepOffer>> {
	try {
		const answer = await fetch(`${location.origin}${OFFER_PATH}`, { cache: "no-store" });
		// An answer that is not JSON is no offer, not an address that did not answer.
		const offer: unknown = answer.ok ? await answer.json().catch(() => null) : null;
		const step = codeStepOffer(code, location.origin, offer);
		if ("reason" in step) phone.log.add({ reason: "noOffer" });
		return step;
	} catch {
		phone.log.add(unopenedReason(navigator.onLine));
		return { reason: unreachableReason(location.origin) };
	}
}

/**
 * On open: a link goes to Confirm; else a saved desktop connects; else Welcome, or the demo when `startDemo` is given
 * (`bun run dev:phone`). A link opened while the page is open too.
 */
function useOpening(phone: PhoneState, platform: PhonePlatform, connect: Connect, openLink: OpenLink, startDemo: (() => Promise<void>) | null) {
	/** A link in the address bar goes to Confirm, and a home-screen app's own address pairs it. Answers whether there was one to act on. */
	const pairFromAddress = useCallback((): boolean => {
		if (location.hash.length <= 1) return false;
		const step = appOpening(location.href, location.origin, savedDesktop(platform) !== null, platform.homeScreen.ownApp());
		if (step === null) {
			openLink(location.href, true);
			return true;
		}
		history.replaceState(null, "", `${location.pathname}${location.search}`);
		if (step === "saved") return false;
		openApp(phone, platform, connect, step);
		return true;
	}, [connect, openLink, platform]);

	useEffect(() => {
		if (!pairFromAddress()) {
			const keep = heldDesktop(platform);
			if (keep !== null) {
				phone.setScreen(openingScreen(phone.places.open()));
				void connect(keep, null);
			} else if (startDemo !== null) {
				void startDemo();
			} else {
				phone.setScreen({ name: "welcome", ...emptyWhy({ readable: platform.secret.readable(), text: platform.secret.get(), ownApp: platform.homeScreen.ownApp(), left: platform.left.get() }) });
			}
		}
		const opened = () => void pairFromAddress();
		window.addEventListener("hashchange", opened);
		return () => window.removeEventListener("hashchange", opened);
	}, [connect, pairFromAddress, platform, startDemo]);
}

/** An unpaired page opened at a home-screen app's address: the app pairs at once, a tab asks first, and a bad code says why. */
function openApp(phone: PhoneState, platform: PhonePlatform, connect: Connect, step: Exclude<ReturnType<typeof appOpening>, "saved" | null>) {
	leaveDemo(phone);
	if ("reason" in step) return phone.setScreen({ name: "welcome", reason: step.reason });
	if ("confirm" in step) return phone.setScreen({ name: "confirm", reason: null, ...step.confirm });
	phone.setScreen({ name: "workspace" });
	void connect(startPairing(platform, step.pair), null);
}

type OpenLink = (text: string, fromAddress: boolean) => void;

/*
 * Phones close sockets when the screen locks, so the page connects again when it comes back to the front. A
 * socket that still looks open may be dead after a lock: one quick read finds out, and rereads the list.
 */
function useComeBack({ log, engine, demo, screenName }: PhoneState, platform: PhonePlatform, connect: Connect, load: () => Promise<void>) {
	useEffect(() => {
		const reread = async (current: SocketEngine, saved: SavedDesktop) => {
			const alive = await answersWithin(current, PROBE_MS);
			const outcome = probeOutcome(alive, engine.current === current);
			if (outcome === "alive") return void load();
			if (outcome !== "dead") return;
			// A socket that closed meanwhile has its own line already; one that only looks open says nothing when it is dropped.
			if (current.connection().state === "connected") log.add({ reason: "noProbe" });
			void connect(saved, null);
		};
		const visible = async () => {
			if (document.visibilityState !== "visible") return;
			const current = engine.current;
			const saved = heldDesktop(platform);
			const step = comeBackStep(saved, current?.connection().state, screenName.current === "confirm");
			if (step === "probe") return reread(current!, saved!);
			if (step === "connect") void connect(saved!, null);
		};
		// The demo has no desktop to come back to.
		const onVisible = () => void (demo.current === null && visible());
		document.addEventListener("visibilitychange", onVisible);
		return () => document.removeEventListener("visibilitychange", onVisible);
	}, [connect, load, platform]);
}

/**
 * The page keeps its connection by itself (issue 867): a lost one, an unreachable desktop, or a busy one is tried again
 * after 1, 2, 4, 8, then every 15 seconds, while the page is in front with a saved desktop (src/phone/reconnect.ts and
 * `reconnectWish`). The browser coming online tries at once. `connect` reads everything again once it works, and the
 * screen stays where it is, so what was typed on it stays.
 */
function useReconnect({ engine, demo, screenName, connection, screen, demoActive }: PhoneState, platform: PhonePlatform, connect: Connect) {
	const latest = useRef(connect);
	latest.current = connect;
	const [reconnector] = useState(() => createReconnector({
		wish: () => reconnectWish({
			hasSaved: heldDesktop(platform) !== null,
			connection: engine.current?.connection() ?? { state: "lost", replaced: false },
			visible: document.visibilityState === "visible",
			screenName: screenName.current,
			demo: demo.current !== null,
		}),
		connect: () => {
			const saved = heldDesktop(platform);
			return saved === null ? Promise.resolve() : latest.current(saved, null);
		},
	}));
	useEffect(() => reconnector.changed(), [reconnector, connection, screen.name, demoActive]);
	useEffect(() => {
		const changed = () => reconnector.changed();
		const online = () => reconnector.online();
		document.addEventListener("visibilitychange", changed);
		window.addEventListener("online", online);
		return () => {
			document.removeEventListener("visibilitychange", changed);
			window.removeEventListener("online", online);
			reconnector.stop();
		};
	}, [reconnector]);
}

/**
 * A tapped notification opens its session (issue 460): the worker saves the session id where the page reads it, and
 * the page takes it on load, when it comes to the front, and when the worker says so. Once the workspace has been
 * read from the connected desktop it goes to the session's worktree with the session open, or stays on Workspace
 * when the session is not there. The id is kept only until it is used. Answers whether one waits (`tapped`), and
 * whether the page has looked for one since it opened (`looked`): until then a screen the app came back to does not
 * show, so its session is never marked seen before the tapped one opens (issue 911).
 */
function useOpenedSession(phone: PhoneState, platform: PhonePlatform, load: () => Promise<void>): { tapped: boolean; looked: boolean } {
	const { screen, setScreen, connection, workspace, demoActive } = phone;
	const [pending, setPending] = useState<string | null>(null);
	const [looked, setLooked] = useState(false);
	/** The id a read was started for once connected, and whether that read has finished. */
	const [read, setRead] = useState<OpenedRead | null>(null);
	useEffect(() => {
		const take = async () => {
			if (savedDesktop(platform) === null) return;
			const id = await platform.push.takeOpenedSession();
			if (id !== null) setPending(id);
			return id;
		};
		void take().then(id => {
			// The tap wins over the screen the app came back to, also when the list was read first.
			if (typeof id === "string") setScreen(before => before.name === "worktree" && before.restored === true ? { name: "workspace" } : before);
		}).finally(() => setLooked(true));
		const visible = () => void (document.visibilityState === "visible" && take());
		document.addEventListener("visibilitychange", visible);
		const stop = platform.push.onOpenSession(id => {
			setPending(id);
			// The worker saved it too: take that copy, so it does not open again later.
			void platform.push.takeOpenedSession();
		});
		return () => {
			document.removeEventListener("visibilitychange", visible);
			stop();
		};
	}, [platform]);
	useEffect(() => {
		const away = openedAway(demoActive, screen.name);
		const plan = openedEffectPlan({ pending, read, away, connected: connection.state === "connected", repositories: workspace.repositories, sessions: workspace.sessions });
		if (plan.act === "clear") return void setRead(null);
		if (plan.act === "read") return startOpenedRead(pending!, phone, load, setRead);
		if (plan.act === "open") finishOpened(plan.screen, setPending, setScreen);
	}, [pending, read, connection.state, workspace.repositories, workspace.sessions, screen.name, demoActive]);
	return { tapped: pending !== null, looked };
}

/** The tap is done: forget its id, and go to `screen` unless it was dropped. */
function finishOpened(screen: OpenedScreen | null, setPending: (id: string | null) => void, setScreen: (screen: Screen) => void) {
	setPending(null);
	if (screen !== null) setScreen(screen);
}

/** The id a read was started for, and whether it has finished. */
type OpenedRead = { id: string; done: boolean };

/**
 * Read the workspace again for a tapped id, and note when that read has finished. A read on a socket that died meanwhile
 * (a resumed page's often is) counts for nothing: the read is forgotten, and one is made again after the reconnect.
 */
function startOpenedRead(id: string, phone: PhoneState, load: () => Promise<void>, setRead: Dispatch<SetStateAction<OpenedRead | null>>) {
	const started = phone.engine.current;
	setRead(() => ({ id, done: false }));
	void load().finally(() => {
		const held = socketHeld(started, phone.engine.current, () => started?.connection().state === "connected") || phone.demo.current !== null;
		setRead(now => settledRead(now, id, held));
	});
}

interface ScreenView {
	phone: PhoneState;
	platform: PhonePlatform;
	load: () => Promise<void>;
	reload: (current: PhoneEngine, path: string) => Promise<void>;
	readPulls: (current: PhoneEngine, path: string) => Promise<void>;
	readArenas: (current: PhoneEngine, path: string) => Promise<void>;
	fetchNow: (current: PhoneEngine, path: string) => Promise<FetchAnswer | null>;
	connect: Connect;
	openLink: OpenLink;
	startDemo: () => Promise<void>;
	appearance: { appearance: PhoneAppearance; change: () => void };
	colors: { colors: WorktreeColors; change: (colors: WorktreeColors) => void };
	push: PushView | null;
	home: HomeView | null;
	/** The page has looked for a tapped notification since it opened. */
	looked: boolean;
}

/** What the screens show for the connection. */
const statusOf = ({ demoActive, connection }: PhoneState): Status =>
	demoActive ? "demo" : connection.state === "connected" ? "connected" : "not-connected";

/** The screen the page shows. */
function screenOf(view: ScreenView) {
	const { screen } = view.phone;
	if (screen.name === "welcome") return welcomeScreen(view, screen);
	if (screen.name === "confirm") return confirmScreen(view, screen);
	return deeperScreen(view, screen) ?? workspaceScreen(view);
}

/** A screen below Workspace, or null when its repository or worktree is not in the list. */
function deeperScreen(view: ScreenView, screen: Screen) {
	if (screen.name === "new-worktree") return newWorktreeScreen(view, screen);
	if (screen.name === "issues") return issuesScreen(view, screen);
	return listlessScreen(view, screen) ?? openedScreen(view, screen);
}

/** What a row or an arena's header of the list opens: an arena, the comparison of its attempts, or a worktree. Null when it is not listed. */
function openedScreen(view: ScreenView, screen: Screen) {
	return "arena" in screen ? anyArenaScreen(view, screen) : worktreeScreen(view, screen);
}

/** A screen that needs no repository of the list, Settings or Add repository, or null for another. */
function listlessScreen(view: ScreenView, screen: Screen) {
	if (screen.name === "settings") return settingsScreen(view);
	return screen.name === "add-repository" ? addRepositoryScreen(view) : null;
}

/** Add repository, or null while there is no engine. Added goes to Workspace with the repository's row in the list, opened and in view. */
function addRepositoryScreen({ phone, platform }: ScreenView) {
	const engine = engineOf(phone);
	if (engine === null) return null;
	const { setScreen, setReveal, setWorkspace, workspace } = phone;
	return <AddRepositoryScreen engine={engine} repositories={workspace.repositories} status={statusOf(phone)} onBack={() => setScreen({ name: "workspace" })} onAdded={repository => {
		// The row is there at once; the desktop's own change reads the list again after it.
		setWorkspace(before => ({ ...before, repositories: withListed(before.repositories, repository) }));
		changeFolds(phone, platform, paths => openAround(paths, repository.path, workspace.groups));
		setReveal(repository.path);
		setScreen({ name: "workspace" });
	}} />;
}

/** An arena, or the comparison of its attempts. */
const anyArenaScreen = (view: ScreenView, screen: Extract<Screen, ArenaPlace>) =>
	screen.name === "arena" ? arenaScreen(view, screen) : arenaCompareScreen(view, screen);

/** The phone's Settings screen. Disconnect forgets the desktop, or leaves the demo. */
function settingsScreen({ phone, platform, push, colors }: ScreenView) {
	return (
		<SettingsScreen
			status={statusOf(phone)}
			push={push}
			colors={colors.colors}
			onChangeColors={colors.change}
			dictation={platform.dictation}
			onBack={() => phone.setScreen({ name: "workspace" })}
			onDisconnect={() => {
				phone.setReveal(null);
				disconnect(phone, platform);
			}}
		/>
	);
}

/** The worktree screen, or null when the page is not on one, its worktree is not in the list, or a tapped notification may still take its place. */
function worktreeScreen({ phone, platform, appearance, reload, looked }: ScreenView, screen: Screen) {
	const found = shownWorktree(phone.workspace.repositories, screen, looked);
	const engine = engineOf(phone);
	if (found === null || engine === null) return null;
	const { workspace, setScreen, setupWaits, reloadTick } = phone;
	const attemptOf = arenaOfWorktree(screen);
	return <WorktreeScreen key={found.key} engine={engine} place={phone.demoActive ? undefined : phone.places.worktree(found.worktree.id)} restored={found.restored} openSession={found.session} initialTab={found.tab} recentFiles={phone.recentFiles.view} drafts={phone.fileDrafts.view} pullRequests={workspace.pullRequests[found.repository.path]} reloadTick={reloadTick} repository={found.repository} worktree={found.worktree} sessions={workspace.sessions} status={statusOf(phone)} appearance={appearance.appearance} device={platform} onBack={() => setScreen(attemptOf === undefined ? { name: "workspace" } : { name: "arena", ...attemptOf })} onReload={() => void reload(engine, found.repository.path)} onRemoved={() => leaveRemoved(phone, found.worktree.id, () => void reload(engine, found.repository.path))} onSession={session => applySession(phone, session)} onWaiting={waiting => setupWaits.run(engine, () => engineOf(phone), { notes: [], waiting })} onNewWorktree={workflow => setScreen({ name: "new-worktree", repository: found.repository.path, workflow, from: found.worktree.id, attemptOf })} onNewBranch={session => setScreen({ name: "new-worktree", repository: found.repository.path, from: found.worktree.id, base: startBaseOf(found.worktree), session, attemptOf })} onOpenElsewhere={session => setScreen({ name: "worktree", id: session.worktree, session: session.id })} />;
}

/** Done removed a worktree (issue 458): its screen goes to Workspace, and its repository is read again. */
function leaveRemoved({ setScreen }: PhoneState, id: string, readAgain: () => void): void {
	setScreen(screen => afterRemoval(screen, id));
	readAgain();
}

/** The arena a worktree's screen was opened from (issue 920), where Back goes, or undefined for one opened from anywhere else. */
const arenaOfWorktree = (screen: Screen): ArenaPlace | undefined => (screen.name === "worktree" ? screen.from : undefined);

/** The repository an arena screen names, with the engine, or null when the list no longer has the repository: Workspace shows, and a screen is back when it is read again. */
function arenaPlace({ phone }: ScreenView, screen: ArenaPlace) {
	const repository = phone.workspace.repositories?.find(each => each.path === screen.repository && each.available);
	const engine = engineOf(phone);
	return repository === undefined || engine === null ? null : { repository, engine };
}

/** An arena's attempts (issue 920), or null while its repository is not listed. */
function arenaScreen(view: ScreenView, screen: Extract<Screen, { name: "arena" }>) {
	const place = arenaPlace(view, screen);
	if (place === null) return null;
	const { phone, reload, readArenas } = view;
	const { workspace, setScreen, setKeepNotice } = phone;
	const { repository, engine } = place;
	const here: ArenaPlace = { repository: screen.repository, arena: screen.arena };
	return (
		<ArenaScreen
			key={`${repository.path}\0${screen.arena}`}
			engine={engine} repository={repository} arena={screen.arena}
			arenas={workspace.arenas[repository.path]} sessions={workspace.sessions} sleeping={workspace.sleeping} drafts={phone.fileDrafts.view} status={statusOf(phone)}
			onBack={() => setScreen({ name: "workspace" })}
			onOpen={(id, session) => setScreen(session === undefined ? { name: "worktree", id, from: here } : { name: "worktree", id, session, from: here })}
			onCompare={() => setScreen({ name: "arena-compare", repository: screen.repository, arena: screen.arena })}
			onReadAgain={async () => {
				await reload(engine, repository.path);
				await readArenas(engine, repository.path);
			}}
			onLeft={outcome => {
				setKeepNotice(outcome);
				setScreen({ name: "workspace" });
			}}
		/>
	);
}

/** Two of an arena's attempts compared (issue 920), or null while its repository is not listed. */
function arenaCompareScreen(view: ScreenView, screen: Extract<Screen, { name: "arena-compare" }>) {
	const place = arenaPlace(view, screen);
	if (place === null) return null;
	const { phone } = view;
	return (
		<ArenaCompareScreen
			key={`${place.repository.path}\0${screen.arena}`}
			engine={place.engine} repository={place.repository} arena={screen.arena} arenas={phone.workspace.arenas[place.repository.path]}
			status={statusOf(phone)} reloadTick={phone.reloadTick}
			onBack={() => phone.setScreen({ name: "arena", repository: screen.repository, arena: screen.arena })}
		/>
	);
}

/** A session the page started: put in the list at once, as the desktop's own change will do again. */
function applySession({ setWorkspace }: PhoneState, session: TerminalSession) {
	setWorkspace(before => ({ ...before, sessions: withTerminalChange(before.sessions, { id: session.id, session }) }));
}

/**
 * Where Back from New worktree goes: the worktree whose Branch sheet it came from, on the session that was open (issue
 * 820), the Workflows view it came from (issue 918), the issues Start work came from (issue 919), or Workspace.
 */
function newWorktreeBack(screen: Extract<Screen, { name: "new-worktree" }>): Screen {
	if (screen.from !== undefined) return { name: "worktree", id: screen.from, from: screen.attemptOf, ...(screen.base === undefined ? { tab: "workflows" } : { session: screen.session }) };
	if (screen.issue !== undefined) return { name: "issues", repository: screen.repository };
	return { name: "workspace" };
}

/** New worktree for the repository the screen names, or null when the list no longer has it. Done goes to Workspace, with a note for what did not start. */
function newWorktreeScreen({ phone, platform, reload }: ScreenView, screen: Extract<Screen, { name: "new-worktree" }>) {
	const repository = phone.workspace.repositories?.find(each => each.path === screen.repository);
	const engine = engineOf(phone);
	if (repository === undefined || engine === null) return null;
	const { setScreen, setReveal, setupWaits, workspace } = phone;
	return <NewWorktreeScreen key={repository.path} engine={engine} repository={repository} workflow={screen.workflow} tags={workspace.tags} status={statusOf(phone)} startName={screen.issue} startBase={screen.base} onBack={() => setScreen(newWorktreeBack(screen))} onChanged={() => void reload(engine, repository.path)} onDone={run => {
		// A folded repository, and every group around it, opens for the new row, which is saved like a tap.
		if (run.made !== null) changeFolds(phone, platform, paths => openAround(paths, repository.path, workspace.groups));
		setReveal(run.made);
		setScreen({ name: "workspace" });
		setupWaits.run(engine, () => engineOf(phone), run);
	}} />;
}

/**
 * The issues of the repository the screen names, or null when the list no longer has it. Its board is kept until the
 * desktop changes, so Back from New worktree shows the same issue.
 */
function issuesScreen({ phone }: ScreenView, screen: Extract<Screen, { name: "issues" }>) {
	const repository = phone.workspace.repositories?.find(each => each.path === screen.repository);
	if (repository === undefined) return null;
	const { setScreen } = phone;
	return (
		<IssuesScreen
			key={repository.path}
			repository={repository}
			issues={issueBoardOf(phone, repository.path)}
			engine={engineOf(phone)}
			status={statusOf(phone)}
			onBack={() => setScreen({ name: "workspace" })}
			onStart={issue => setScreen({ name: "new-worktree", repository: repository.path, issue })}
			onOpenWorktree={id => setScreen({ name: "worktree", id })}
		/>
	);
}

/** The board of a repository's issues, made the first time it is opened. */
function issueBoardOf(phone: PhoneState, repository: string): PhoneIssueBoard {
	const boards = phone.issueBoards.current;
	const kept = boards.get(repository);
	if (kept !== undefined) return kept;
	const made = createPhoneIssueBoard(repository, () => engineOf(phone));
	boards.set(repository, made);
	return made;
}

function welcomeScreen({ phone, openLink, startDemo }: ScreenView, { reason, note = null }: Extract<Screen, { name: "welcome" }>) {
	return (
		<WelcomeScreen
			reason={reason}
			note={note}
			busy={phone.busy}
			startingDemo={phone.startingDemo}
			onDemo={() => void startDemo()}
			onConnect={link => openLink(link, false)}
		/>
	);
}

function confirmScreen({ phone, platform, connect }: ScreenView, screen: Offered & { reason: string | null }) {
	const { origin, offer } = screen;
	return (
		<ConfirmScreen
			desktopName={offer.desktopName}
			address={offer.endpoint}
			fingerprint={fingerprint(offer.publicKey)}
			busy={phone.busy}
			reason={screen.reason}
			onPair={() => void connect(startPairing(platform, { origin, offer }), { origin, offer })}
			onCancel={() => cancelPairing(phone, platform, connect)}
		/>
	);
}

/**
 * The desktop an offer pairs, kept as pending before the network, so a reload in the middle of pairing still has its
 * keys. Pair again after a failed try keeps the same keys, which the desktop may have taken with the code.
 */
function startPairing(platform: PhonePlatform, { origin, offer }: Offered): SavedDesktop {
	const kept = pendingDesktop(platform);
	if (kept !== null && kept.deviceId === offer.deviceId && kept.origin === origin) return kept;
	const record = newSavedDesktop(origin, offer);
	platform.pending.set(serializeSavedDesktop(record));
	return record;
}

/** Only the pairing under way goes. A paired phone that cancels another link goes back to its desktop. */
function cancelPairing(phone: PhoneState, platform: PhonePlatform, connect: Connect) {
	const { engine, setBusy, setScreen } = phone;
	phone.setupWaits.dropAll();
	engine.current?.close();
	engine.current = null;
	platform.pending.clear();
	setBusy(false);
	const saved = savedDesktop(platform);
	if (saved === null) return setScreen({ name: "welcome", reason: null });
	// Back to where the person was before the link (issue 911), else Workspace.
	setScreen(openingScreen(phone.places.open()));
	void connect(saved, null);
}

/** Disconnect: the demo has nothing saved to forget, so it leaves the demo and keeps any saved desktop as it is. */
function disconnect(phone: PhoneState, platform: PhonePlatform) {
	if (phone.demo.current === null) {
		// A second tap while the first runs would stop and forget twice.
		if (phone.disconnecting.current) return;
		phone.disconnecting.current = true;
		phone.generation.current += 1;
		// Best effort, so the desktop stops notifying this phone, then the saved desktop goes as before.
		const connected = phone.connection.state === "connected" ? phone.engine.current : null;
		void stopPush(connected, platform.push, STOP_PUSH_MS).then(() => {
			phone.disconnecting.current = false;
			forgetDesktop(phone, platform, null);
			// This page's manifest may still hold a code that pairs an app, and Safari reads it once: load the page without it.
			if (platform.homeScreen.separateApp()) location.reload();
		});
		return;
	}
	leaveDemo(phone);
	phone.setScreen({ name: "welcome", reason: null });
}

function workspaceScreen({ phone, platform, load, reload, readPulls, fetchNow, connect, appearance, colors, home }: ScreenView) {
	const { workspace, connection, setScreen, reveal, setReveal } = phone;
	const status = statusOf(phone);
	const engine = engineOf(phone);
	return (
		<WorkspaceScreen
			repositories={workspace.repositories}
			sessions={workspace.sessions}
			tags={workspace.tags}
			sidebarTags={workspace.sidebarTags}
			pullRequests={workspace.pullRequests}
			fetches={workspace.fetches}
			arenas={workspace.arenas}
			groups={workspace.groups}
			engine={engine}
			waitingOrder={phone.waitingOrder}
			problem={workspaceProblem(workspace.problem, connection)}
			status={status}
			refreshing={workspace.refreshing}
			onRefresh={() => {
				// A list read again by hand is not scrolled under the finger to a row that had not come.
				setReveal(null);
				if (status !== "not-connected") void load();
				else {
					const keep = heldDesktop(platform);
					if (keep !== null) void connect(keep, null);
				}
			}}
			notice={phone.notice}
			onOpen={(id, session) => {
				phone.setupWaits.seen();
				setReveal(null);
				setScreen(session === null ? { name: "worktree", id, tab: "sessions" } : { name: "worktree", id, session });
			}}
			onOpenArena={(repository, arena) => {
				phone.setupWaits.seen();
				setReveal(null);
				setScreen({ name: "arena", repository, arena });
			}}
			keepNotice={phone.keepNotice}
			onDismissKeepNotice={() => phone.setKeepNotice(null)}
			onOpenPullRequest={id => {
				phone.setupWaits.seen();
				setReveal(null);
				setScreen({ name: "worktree", id, tab: "pull-request" });
			}}
			onNewWorktree={path => {
				phone.setupWaits.seen();
				setReveal(null);
				setScreen({ name: "new-worktree", repository: path });
			}}
			onIssues={path => {
				phone.setupWaits.seen();
				setReveal(null);
				// From here the list shows, also when an issue was left open by Open worktree or Create. Only Back from New worktree returns to it.
				phone.issueBoards.current.get(path)?.closeIssue();
				setScreen({ name: "issues", repository: path });
			}}
			onReadAgain={() => void load()}
			vibrate={milliseconds => platform.vibrate(milliseconds)}
			folded={phone.folded}
			onToggleFold={path => {
				setReveal(null);
				changeFolds(phone, platform, paths => toggleFolded(paths, path));
			}}
			reveal={reveal}
			onRevealed={() => setReveal(null)}
			onFetch={path => engine === null ? Promise.resolve(null) : fetchNow(engine, path)}
			// A Push moved the branch and its remote-tracking ref: the repository and its pull requests are read again, as the window does after a sync action.
			onSynced={path => {
				if (engine === null) return;
				void reload(engine, path);
				void readPulls(engine, path);
			}}
			onAddRepository={() => {
				setReveal(null);
				setScreen({ name: "add-repository" });
			}}
			onSettings={() => {
				setReveal(null);
				setScreen({ name: "settings" });
			}}
			spot={phone.demoActive ? undefined : phone.places.workspace}
			appearance={appearance.appearance}
			onChangeAppearance={appearance.change}
			home={home}
			colors={colors.colors}
		/>
	);
}
