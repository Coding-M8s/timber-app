import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { fingerprint } from "../shared/phone/fingerprint";
import type { PhoneEngine } from "../shared/phone/methods";
import { OFFER_PATH } from "../shared/phone/offer";
import { withWaitingOrder } from "../mainview/waiting";
import { THEME_STYLE_ID } from "../shared/theme";
import { type PhoneAppearance, nextAppearance, phoneThemeStyleSheet, readAppearance, themeColor } from "./appearance";
import { type WorktreeColors, readWorktreeColors } from "./worktree-colors";
import type { PhonePlatform } from "./platform";
import type { PushView } from "./push-state";
import { type Folds, changedFolds, openAround, readFolded, toggleFolded } from "./folded";
import { useFileDrafts } from "./use-file-drafts";
import { useRecentFiles } from "./use-recent-files";
import { turnHelp } from "./turn-repair";
import { type SavedPlaces, createPlaces } from "./places";
import { phoneName } from "./phone-format";
import { engineKeys, newSavedDesktop, parseSavedDesktop, serializeSavedDesktop, type SavedDesktop } from "./saved-desktop";
import { type ConnectionLog, createConnectionLog, inFront, unopenedReason } from "./connection-log";
import { ConnectionLogContext, useConnectionLog } from "./use-connection-log";
import { type SocketEngine, createSocketEngine } from "./socket-engine";
import { type CurrentDesktop, type Outcome, createCurrentDesktop } from "./current-desktop";
import { useKept } from "./use-kept";
import { REMOVED_REASON, USED_REASON, afterRemoval, hasHeader, insteadOfRestored, answersWithin, type OpenedScreen, openedAway, openedEffectPlan, openingScreen, settledRead, shownWorktree, socketHeld, codeStepOffer, comeBackStep, connectedScreen, reconnectWish, keptProblem, linkStep, probeOutcome, typedCode, unreachableReason, workspaceProblem } from "./app-parts";
import type { TerminalSession } from "../shared/terminal";
import { useBadge } from "./use-badge";
import { usePermissions } from "./use-permissions";
import { usePush } from "./use-push";
import { closeNotice, stopPush } from "./push-sync";
import { EMPTY, type FetchAnswer, type Workspace, type WorkspaceReads, createWorkspaceReads, withTerminalChange } from "./workspace-reads";
import { createDemoEngine } from "./demo-engine";
import { readSwitch } from "./terminal-switches";
import { createReconnector } from "./reconnect";
import { ConfirmScreen } from "./screens/ConfirmScreen";
import { ConnectionLogScreen } from "./screens/ConnectionLogScreen";
import type { Status } from "./screens/parts";
import type { OpeningTab } from "./worktree-views";
import { WelcomeScreen } from "./screens/WelcomeScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { type HomeView, WorkspaceScreen } from "./screens/WorkspaceScreen";
import { NOT_KEPT_NOTE, type Offered, appOpening, emptyWhy, refusedWhy } from "./home-screen";
import { useHomeScreen } from "./use-home-screen";
import { startBaseOf } from "./action-plan";
import { createSetupWaits } from "./setup-waits";
import { type PhoneIssueBoard, createPhoneIssueBoard } from "./issue-board";
import { type IssueWrites, createIssueWrites } from "./issue-writes";
import { orchestrationOn, readOrchestrationChoice, writeOrchestrationChoice } from "./orchestration";
import { type PhoneOrchestration, createPhoneOrchestration } from "./orchestration-reads";
import { IssuesScreen, type IssuesScreenProps } from "./screens/IssuesScreen";
import { DispatchScreen } from "./screens/DispatchScreen";
import { OrchestrationScreen } from "./screens/OrchestrationScreen";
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
 *
 * Which of the two the page talks to, connecting, and what each desktop keeps
 * until it leaves are the current desktop's (src/phone/current-desktop.ts).
 * The page maps its outcomes to screens.
 */

/** How long a phone back at the front waits for an answer before it takes the socket for dead. */
const PROBE_MS = 3000;
/** How long Disconnect waits for the desktop to forget this phone's notifications. */
const STOP_PUSH_MS = 1500;
/** How long a change of place waits to be written, so a scroll is one write. */
const WRITE_PLACES_MS = 250;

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

/** What a worktree was opened from, where Back goes: an arena, or a repository's Orchestration board (issue 1093), which has no `arena`. */
type Origin = ArenaPlace | { repository: string; arena?: undefined };

type Screen =
	/** `note` says that nothing is saved here, when that is all that is known. */
	| { name: "welcome"; reason: string | null; note?: string | null }
	| ({ name: "confirm"; reason: string | null } & Offered)
	| { name: "workspace" }
	/** `session` opens that session's Terminal screen at once (a mark on the Workspace list, or a tapped notification). */
	/** `restored` is the one the app came back to by itself (issue 911). `from` is the arena (issue 920) or the Orchestration board (issue 1093) it was opened from: Back goes there. */
	| { name: "worktree"; id: string; session?: string | undefined; tab?: OpeningTab | undefined; restored?: boolean; from?: Origin | undefined }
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
	 * `origin` is what the worktree `from` was itself opened from, so Back from that worktree still goes there.
	 */
	| { name: "new-worktree"; repository: string; workflow?: string; from?: string; issue?: string | undefined; base?: string | undefined; session?: string | undefined; origin?: Origin | undefined }
	/** A repository's issues (issue 919), by path, opened from its header on Workspace. */
	| { name: "issues"; repository: string }
	/** A repository's Orchestration board (issue 1093), by path, opened from its row on Workspace. */
	| { name: "orchestration"; repository: string }
	/** Dispatch issues in a repository (issue 1094), by path, opened from its Orchestration board, where it goes back to. */
	| { name: "dispatch"; repository: string }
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
	const phone = usePhoneState(platform, build);
	const { load, reload, connect, readPulls, readArenas, fetchNow } = useConnection(phone, platform);
	const openLink = useLink(phone);
	const startDemo = useDemo(phone);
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

/** Where the person left off, kept through the platform (src/phone/places.ts), and written at once when the page goes out of sight. It is the saved desktop's, so it goes when another desktop takes its place or it is forgotten. */
function usePlaces(platform: PhonePlatform, desktop: CurrentDesktop): SavedPlaces {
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
	useKept(desktop, { forget: () => places.clear(), replaced: () => places.clear() });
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
 * The page's state: the screen, the current desktop (src/phone/current-desktop.ts) and the workspace read from it,
 * whether it waits, the waiting order, and what the phone keeps for the desktop, each registering the exits that
 * clear it. Every hook that keeps something is called here, before `useOpening` connects for the first time.
 */
function usePhoneState(platform: PhonePlatform, build: string) {
	const [screen, setScreen] = useState<Screen>({ name: "welcome", reason: null });
	const { log, cameBack } = useConnectionState(platform);
	const [workspace, setWorkspace] = useState<Workspace>(EMPTY);
	const { desktop, reads } = useCurrentDesktop({ platform, build, log, cameBack, setScreen, setWorkspace, shown: workspace.repositories });
	const { held, connection, startingDemo, notKept } = useSyncExternalStore(desktop.subscribe, desktop.snapshot, desktop.snapshot);
	const demoActive = held === "demo";
	const [busy, setBusy] = useState(false);
	const kept = useKeptForDesktop(platform, desktop, demoActive, workspace.sessions, notKept);
	/** Disconnect is running, so a second tap does nothing. */
	const disconnecting = useRef(false);
	const screenName = useRef(screen.name);
	screenName.current = screen.name;
	const reloadTick = useReloadTick(workspace.repositories);
	return { log, cameBack, screen, setScreen, desktop, reads, connection, workspace, setWorkspace, busy, setBusy, ...kept, reloadTick, startingDemo, demoActive, disconnecting, screenName };
}

/** What the phone keeps for the current desktop, each registering the exits that clear it. */
function useKeptForDesktop(platform: PhonePlatform, desktop: CurrentDesktop, demoActive: boolean, sessions: Workspace["sessions"], notKept: boolean) {
	const { keepNotice, setKeepNotice } = useKeepNotice(desktop);
	const { waitingOrder, setWaitingOrder } = useWaitingOrder(desktop, sessions);
	const { notice, setupWaits, reveal, setReveal } = useSetupWaits(desktop, notKept);
	const places = usePlaces(platform, desktop);
	const { folded, foldsNow, keepFolds } = useFolds(platform, desktop, demoActive);
	const recentFiles = useRecentFiles(platform, desktop, demoActive);
	const fileDrafts = useFileDrafts(platform, desktop, demoActive);
	const issueBoards = useIssueBoards(desktop);
	const orchestration = useOrchestrationKept(platform, desktop, demoActive);
	usePlatformKept(platform, desktop);
	return { keepNotice, setKeepNotice, waitingOrder, setWaitingOrder, notice, setupWaits, reveal, setReveal, places, folded, foldsNow, keepFolds, recentFiles, fileDrafts, issueBoards, orchestration };
}

interface CurrentDesktopParts {
	platform: PhonePlatform;
	build: string;
	log: ConnectionLog;
	cameBack: { current: number };
	setScreen: (screen: Screen) => void;
	setWorkspace: Dispatch<SetStateAction<Workspace>>;
	/** The repositories the page shows now. */
	shown: Workspace["repositories"];
}

/**
 * The current desktop, made once, and the workspace's reads (src/phone/workspace-reads.ts) over its engine. The
 * reads ask the desktop for its engine, and the desktop wires its engine's events to the reads, so the reads are got
 * lazily. The workspace is the desktop's view: it is emptied whenever the desktop drops.
 */
function useCurrentDesktop({ platform, build, log, cameBack, setScreen, setWorkspace, shown }: CurrentDesktopParts) {
	const shownNow = useRef(shown);
	shownNow.current = shown;
	const [made] = useState(() => {
		let reads: WorkspaceReads<PhoneEngine> | null = null;
		const desktop = createCurrentDesktop({
			platform,
			createSocketEngine: saved => createSocketEngine({
				origin: saved.origin,
				...engineKeys(saved),
				deviceId: saved.deviceId,
				token: saved.deviceToken,
				name: phoneName(navigator.userAgent, { apple: platform.homeScreen.apple(), ownApp: platform.homeScreen.ownApp() }),
				build,
				onSeen: session => void closeNotice(platform.push, session),
			}),
			createDemoEngine: () => createDemoEngine(() => readSwitch(platform.answers.get())),
			reads: () => reads!,
			terminalChanged: change => setWorkspace(before => ({ ...before, sessions: withTerminalChange(before.sessions, change) })),
			log,
			facts: () => ({ online: navigator.onLine, visible: inFront(document.visibilityState === "visible", cameBack.current, Date.now()) }),
			reload: () => location.reload(),
			storage: () => sessionStorage,
			onForgotten: reason => setScreen({ name: "welcome", reason }),
		});
		reads = createWorkspaceReads<PhoneEngine>({ engine: desktop.engine, update: setWorkspace, shown: () => shownNow.current });
		return { desktop, reads };
	});
	useKept(made.desktop, { drop: () => setWorkspace(EMPTY) });
	return made;
}

/** What the last Keep came to, when its arena left the list and the screen went to Workspace (issue 920). It stays until dismissed, and goes with the desktop's view. */
function useKeepNotice(desktop: CurrentDesktop) {
	const [keepNotice, setKeepNotice] = useState<KeepOutcome | null>(null);
	useKept(desktop, { drop: () => setKeepNotice(null) });
	return { keepNotice, setKeepNotice };
}

/** A repository's issues board, and what is typed for its issues (issue 1166). */
interface KeptIssues {
	board: PhoneIssueBoard;
	writes: IssueWrites;
}

/** The issues boards opened over the desktop or the demo (issue 919), by repository path. They go with its view, and when a pairing starts, since another desktop may hold another repository at the same path. */
function useIssueBoards(desktop: CurrentDesktop) {
	const issueBoards = useRef(new Map<string, KeptIssues>());
	useKept(desktop, { drop: () => issueBoards.current.clear(), pairing: () => issueBoards.current.clear() });
	return issueBoards;
}

/**
 * This phone's Orchestration switch and the boards that were opened (issue 1093). The switch is the saved desktop's, so
 * a phone paired anew has it off; the demo has its own, never saved. The boards go with the desktop's view.
 */
function useOrchestrationKept(platform: PhonePlatform, desktop: CurrentDesktop, demoActive: boolean) {
	const [on, setOn] = useState(() => ({ saved: readOrchestrationChoice(platform.orchestration.get()), demo: false }));
	const boards = useRef(new Map<string, PhoneOrchestration>());
	const clear = () => {
		platform.orchestration.clear();
		setOn(before => ({ ...before, saved: false }));
	};
	const dropBoards = () => boards.current.clear();
	useKept(desktop, { forget: clear, replaced: clear, leaveDemo: () => setOn(before => ({ ...before, demo: false })), drop: dropBoards, pairing: dropBoards });
	const change = (next: boolean) => {
		if (!demoActive) platform.orchestration.set(writeOrchestrationChoice(next));
		setOn(before => ({ ...before, [demoActive ? "demo" : "saved"]: next }));
	};
	return { on: demoActive ? on.demo : on.saved, change, boards };
}

/** What the platform keeps for the saved desktop: the number on the icon, and this phone's notifications. */
function usePlatformKept(platform: PhonePlatform, desktop: CurrentDesktop) {
	useKept(desktop, {
		forget(reason) {
			// A removed phone's subscription is the desktop's to forget already; this phone drops its own too.
			if (reason === REMOVED_REASON) void platform.push.disable().catch(() => undefined);
			// The number on the icon is this desktop's: it goes, and the worker's kept time with it, since another desktop has another clock (issue 828).
			platform.badge.forget();
		},
	});
}

/** The sessions that need you, the one that has waited longest first. It outlives a refresh, and goes with the desktop's view. */
function useWaitingOrder(desktop: CurrentDesktop, sessions: Workspace["sessions"]) {
	const [waitingOrder, setWaitingOrder] = useState<readonly string[]>([]);
	useEffect(() => setWaitingOrder(order => withWaitingOrder(order, sessions)), [sessions]);
	useKept(desktop, { drop: () => setWaitingOrder([]) });
	return { waitingOrder, setWaitingOrder };
}

/**
 * The repositories folded in the Workspace list: the saved ones, and the demo's own, which are never saved (issue
 * 861). The saved ones are the saved desktop's repositories', so they go with it; the demo's go when it is left.
 */
function useFolds(platform: PhonePlatform, desktop: CurrentDesktop, demoActive: boolean) {
	const [folds, setFolds] = useState<Folds>(() => ({ saved: readFolded(platform.folded.get()), demo: [] }));
	/** The folds at this moment, not as last drawn: Create worktree can end after the desktop was forgotten and before the page draws again. */
	const foldsNow = useRef(folds);
	const keepFolds = (change: Partial<Folds>) => {
		foldsNow.current = { ...foldsNow.current, ...change };
		setFolds(foldsNow.current);
	};
	useKept(desktop, {
		forget() {
			platform.folded.clear();
			keepFolds({ saved: [] });
		},
		leaveDemo: () => keepFolds({ demo: [] }),
	});
	return { folded: demoActive ? folds.demo : folds.saved, foldsNow, keepFolds };
}

/**
 * What did not start after the last New worktree, shown on Workspace until the person acts, and the agents still
 * waiting for setup (src/phone/setup-waits.ts), which end with the engine they wait on. Also the path of the worktree
 * just made, for Workspace to scroll its row into view. `notKept`: the browser did not keep the pairing this page
 * made, which Workspace says first.
 */
function useSetupWaits(desktop: CurrentDesktop, notKept: boolean) {
	const [notice, setNotice] = useState<string[]>([]);
	const [setupWaits] = useState(() => createSetupWaits(setNotice));
	const [reveal, setReveal] = useState<string | null>(null);
	useKept(desktop, { ended: () => setupWaits.dropAll() });
	return { notice: notKept ? [NOT_KEPT_NOTE, ...notice] : notice, setupWaits, reveal, setReveal };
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
const engineOf = ({ desktop }: PhoneState): PhoneEngine | null => desktop.engine();

/** The demo runs now, as the current desktop holds it at this moment, not as last drawn. */
const inDemo = ({ desktop }: PhoneState): boolean => desktop.snapshot().held === "demo";

/** Reading the workspace, and connecting to the saved desktop. */
function useConnection(phone: PhoneState, platform: PhonePlatform) {
	const { reads, desktop, setBusy } = phone;
	const { load, reload, readPulls, readArenas, fetchNow } = reads;

	const connect: Connect = useCallback(async (saved, pairing) => {
		setBusy(true);
		const outcome = await desktop.connect(saved, pairing !== null);
		setBusy(false);
		if (outcome.outcome === "connected") {
			phone.setScreen(before => connectedScreen(before, pairing !== null));
			return load();
		}
		showOutcome(phone, platform, outcome, pairing);
	}, [load, platform]);

	return { load, reload, connect, readPulls, readArenas, fetchNow };
}

/** The screen for how a connect that did not connect ended. */
function showOutcome(phone: PhoneState, platform: PhonePlatform, outcome: Exclude<Outcome, { outcome: "connected" }>, pairing: Offered | null) {
	if (outcome.outcome === "gone") return;
	if (outcome.outcome === "failed" || (outcome.outcome === "refused" && !outcome.dropped)) return sayFailure(phone, pairing, outcome.reason);
	if (outcome.outcome !== "refused") return phone.setScreen({ name: "welcome", reason: outcome.reason });
	phone.setScreen({ name: "welcome", reason: refusedWhy({ asked: pairing !== null, reason: outcome.reason, left: platform.left.get(), ownApp: platform.homeScreen.ownApp(), used: USED_REASON }) });
}

/** The connection log, and when the page last came to the front in milliseconds: 0 while it has been there since it loaded. */
function useConnectionState(platform: PhonePlatform) {
	const [log] = useState(() => createConnectionLog(platform.connectionLog));
	const cameBack = useRef(0);
	useEffect(() => {
		const changed = () => {
			if (document.visibilityState === "visible") cameBack.current = Date.now();
		};
		document.addEventListener("visibilitychange", changed);
		return () => document.removeEventListener("visibilitychange", changed);
	}, []);
	return { log, cameBack };
}

/** Fold or open repositories: the demo's folds stay in memory, the others are saved on this phone (and nowhere else). */
function changeFolds(phone: PhoneState, platform: PhonePlatform, change: (paths: readonly string[]) => readonly string[]) {
	const changed = changedFolds(phone.foldsNow.current, inDemo(phone), change);
	if (changed === null) return;
	phone.keepFolds(changed.folds);
	if (changed.save !== null) platform.folded.set(changed.save);
}

/** Try the demo: the mock engine in place of the desktop's, loaded when asked. A link, a Disconnect, or a later start since wins. */
function useDemo(phone: PhoneState) {
	const { desktop, reads, setScreen } = phone;
	return useCallback(async () => {
		const outcome = await desktop.startDemo();
		if (outcome.outcome === "gone") return;
		if (outcome.outcome === "failed") return setScreen({ name: "welcome", reason: outcome.reason });
		setScreen({ name: "workspace" });
		await reads.load();
	}, [desktop, reads]);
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
	phone.desktop.leaveDemo();
	if ("reason" in step) return phone.setScreen({ name: "welcome", reason: step.reason });
	phone.setScreen({ name: "confirm", reason: null, ...step });
}

/** Reads the offer on offer from this page's desktop, and shows Confirm for `code`, or says why it cannot. */
async function openCode(phone: PhoneState, code: string) {
	phone.desktop.leaveDemo();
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
	phone.desktop.leaveDemo();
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
function useComeBack({ log, desktop, screenName }: PhoneState, platform: PhonePlatform, connect: Connect, load: () => Promise<void>) {
	useEffect(() => {
		const reread = async (current: SocketEngine, saved: SavedDesktop) => {
			const alive = await answersWithin(current, PROBE_MS);
			const outcome = probeOutcome(alive, desktop.socket() === current);
			if (outcome === "alive") return void load();
			if (outcome !== "dead") return;
			// A socket that closed meanwhile has its own line already; one that only looks open says nothing when it is dropped.
			if (current.connection().state === "connected") log.add({ reason: "noProbe" });
			void connect(saved, null);
		};
		const visible = async () => {
			if (document.visibilityState !== "visible") return;
			const current = desktop.socket();
			const saved = heldDesktop(platform);
			const step = comeBackStep(saved, current?.connection().state, screenName.current === "confirm");
			if (step === "probe") return reread(current!, saved!);
			if (step === "connect") void connect(saved!, null);
		};
		// The demo has no desktop to come back to.
		const onVisible = () => void (desktop.snapshot().held !== "demo" && visible());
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
function useReconnect({ desktop, screenName, connection, screen, demoActive }: PhoneState, platform: PhonePlatform, connect: Connect) {
	const latest = useRef(connect);
	latest.current = connect;
	const [reconnector] = useState(() => createReconnector({
		wish: () => reconnectWish({
			hasSaved: heldDesktop(platform) !== null,
			connection: desktop.socket()?.connection() ?? { state: "lost", replaced: false },
			visible: document.visibilityState === "visible",
			screenName: screenName.current,
			demo: desktop.snapshot().held === "demo",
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
	const started = phone.desktop.socket();
	setRead(() => ({ id, done: false }));
	void load().finally(() => {
		const held = socketHeld(started, phone.desktop.socket(), () => started?.connection().state === "connected") || inDemo(phone);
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
	return boardScreen(view, screen) ?? listlessScreen(view, screen) ?? openedScreen(view, screen);
}

/** One of a repository's own boards, or null for another screen. */
function boardScreen(view: ScreenView, screen: Screen) {
	if (screen.name === "issues") return issuesScreen(view, screen);
	if (screen.name === "dispatch") return dispatchScreen(view, screen);
	return screen.name === "orchestration" ? orchestrationScreen(view, screen) : null;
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
			orchestration={{ on: phone.orchestration.on, desktop: phone.workspace.orchestration, change: phone.orchestration.change }}
			colors={colors.colors}
			onChangeColors={colors.change}
			terminals={platform}
			dictation={platform.dictation}
			keyRow={platform.keyRow}
			turning={turnHelp(platform.homeScreen)}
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
	const origin = originOfWorktree(screen);
	return <WorktreeScreen key={found.key} engine={engine} place={phone.demoActive ? undefined : phone.places.worktree(found.worktree.id)} restored={found.restored} openSession={found.session} initialTab={found.tab} recentFiles={phone.recentFiles} drafts={phone.fileDrafts} pullRequests={workspace.pullRequests[found.repository.path]} reloadTick={reloadTick} repository={found.repository} worktree={found.worktree} sessions={workspace.sessions} status={statusOf(phone)} appearance={appearance.appearance} device={platform} onBack={() => setScreen(originScreen(origin))} leaveFromSession={isBoard(origin)} onReload={() => void reload(engine, found.repository.path)} onRemoved={() => leaveRemoved(phone, found.worktree.id, () => void reload(engine, found.repository.path))} onSession={session => applySession(phone, session)} onWaiting={waiting => setupWaits.run(engine, () => engineOf(phone), { notes: [], waiting })} onNewWorktree={workflow => setScreen({ name: "new-worktree", repository: found.repository.path, workflow, from: found.worktree.id, origin })} onNewBranch={session => setScreen({ name: "new-worktree", repository: found.repository.path, from: found.worktree.id, base: startBaseOf(found.worktree), session, origin })} onOpenElsewhere={session => setScreen({ name: "worktree", id: session.worktree, session: session.id })} />;
}

/** Done removed a worktree (issue 458): its screen goes to Workspace, and its repository is read again. */
function leaveRemoved({ setScreen }: PhoneState, id: string, readAgain: () => void): void {
	setScreen(screen => afterRemoval(screen, id));
	readAgain();
}

/** What a worktree's screen was opened from, where Back goes, or undefined for one opened from anywhere else than an arena or a board. */
const originOfWorktree = (screen: Screen): Origin | undefined => (screen.name === "worktree" ? screen.from : undefined);

/** Whether it is an Orchestration board, which opens a worker's terminal at once, so Back from that terminal is Back to the board. */
const isBoard = (origin: Origin | undefined): boolean => origin !== undefined && origin.arena === undefined;

/** The screen of what a worktree was opened from: its arena, its board, or Workspace. */
function originScreen(origin: Origin | undefined): Screen {
	if (origin === undefined) return { name: "workspace" };
	return origin.arena === undefined ? { name: "orchestration", repository: origin.repository } : { name: "arena", repository: origin.repository, arena: origin.arena };
}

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
			arenas={workspace.arenas[repository.path]} sessions={workspace.sessions} sleeping={workspace.sleeping} drafts={phone.fileDrafts} status={statusOf(phone)}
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
	if (screen.from !== undefined) return { name: "worktree", id: screen.from, from: screen.origin, ...(screen.base === undefined ? { tab: "workflows" } : { session: screen.session }) };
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

/** The issues screen, with making and changing issues only while the desktop allows it (issue 1166). */
function AllowedIssuesScreen({ engine, writes, ...props }: Omit<IssuesScreenProps, "engine"> & { engine: PhoneEngine | null }) {
	const permissions = usePermissions(engine, props.status !== "not-connected");
	return <IssuesScreen {...props} engine={engine} writes={permissions?.issues === true ? writes : null} />;
}

/**
 * The issues of the repository the screen names, or null when the list no longer has it. Its board is kept until the
 * desktop changes, so Back from New worktree shows the same issue.
 */
function issuesScreen({ phone }: ScreenView, screen: Extract<Screen, { name: "issues" }>) {
	const repository = phone.workspace.repositories?.find(each => each.path === screen.repository);
	if (repository === undefined) return null;
	const { setScreen } = phone;
	const { board, writes } = issuesOf(phone, repository.path);
	return (
		<AllowedIssuesScreen
			key={repository.path}
			repository={repository}
			issues={board}
			writes={writes}
			engine={engineOf(phone)}
			status={statusOf(phone)}
			onBack={() => setScreen({ name: "workspace" })}
			onStart={issue => setScreen({ name: "new-worktree", repository: repository.path, issue })}
			onOpenWorktree={id => setScreen({ name: "worktree", id })}
		/>
	);
}

/** The repository of an Orchestration screen, or undefined while the list has it not or Orchestration is off on this phone or at the desktop: Workspace shows then. */
function orchestratedRepository({ workspace, orchestration }: PhoneState, path: string) {
	return orchestrationOn(orchestration.on, workspace.orchestration) ? workspace.repositories?.find(each => each.path === path && each.available) : undefined;
}

/** Dispatch issues (issue 1094). It goes back to the repository's board, which says how a dispatch with no answer went. */
function dispatchScreen({ phone }: ScreenView, { repository: path }: Extract<Screen, { name: "dispatch" }>) {
	const repository = orchestratedRepository(phone, path);
	const engine = engineOf(phone);
	if (repository === undefined || engine === null) return null;
	const back = () => phone.setScreen({ name: "orchestration", repository: path });
	return <DispatchScreen key={path} engine={engine} repository={repository} board={orchestrationBoardOf(phone, path)} pullRequests={phone.workspace.pullRequests[path]} status={statusOf(phone)} onBack={back} onDone={back} />;
}

/** A repository's Orchestration board (issue 1093), or null. A worker opened from it comes back to it. */
function orchestrationScreen({ phone }: ScreenView, screen: Extract<Screen, { name: "orchestration" }>) {
	const { workspace, setScreen } = phone;
	const repository = orchestratedRepository(phone, screen.repository);
	if (repository === undefined) return null;
	const { path } = repository;
	return (
		<OrchestrationScreen
			key={path}
			engine={engineOf(phone)}
			repository={repository}
			board={orchestrationBoardOf(phone, path)}
			workspace={{ arenas: workspace.arenas[path], pullRequests: workspace.pullRequests[path], sessions: workspace.sessions, sleeping: workspace.sleeping, questions: workspace.crewQuestions }}
			status={statusOf(phone)}
			onBack={() => setScreen({ name: "workspace" })}
			onOpen={(id, to) => setScreen({ name: "worktree", id, ...to, from: { repository: path } })}
			onDispatch={() => setScreen({ name: "dispatch", repository: path })}
		/>
	);
}

/** What a repository's Orchestration board reads, made the first time it is opened. */
function orchestrationBoardOf(phone: PhoneState, repository: string): PhoneOrchestration {
	const boards = phone.orchestration.boards.current;
	const kept = boards.get(repository) ?? createPhoneOrchestration(repository);
	boards.set(repository, kept);
	return kept;
}

/** The board of a repository's issues and what is typed for them, made the first time it is opened. */
function issuesOf(phone: PhoneState, repository: string): KeptIssues {
	const boards = phone.issueBoards.current;
	const kept = boards.get(repository);
	if (kept !== undefined) return kept;
	const board = createPhoneIssueBoard(repository, () => engineOf(phone));
	const made = { board, writes: createIssueWrites(repository, board, () => engineOf(phone)) };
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
	const { desktop, setBusy, setScreen } = phone;
	desktop.cancelPairing();
	setBusy(false);
	const saved = savedDesktop(platform);
	if (saved === null) return setScreen({ name: "welcome", reason: null });
	// Back to where the person was before the link (issue 911), else Workspace.
	setScreen(openingScreen(phone.places.open()));
	void connect(saved, null);
}

/** Disconnect: the demo has nothing saved to forget, so it leaves the demo and keeps any saved desktop as it is. */
function disconnect(phone: PhoneState, platform: PhonePlatform) {
	if (!inDemo(phone)) {
		// A second tap while the first runs would stop and forget twice.
		if (phone.disconnecting.current) return;
		phone.disconnecting.current = true;
		// Best effort, so the desktop stops notifying this phone, then the saved desktop goes as before.
		const connected = phone.connection.state === "connected" ? phone.desktop.socket() : null;
		void stopPush(connected, platform.push, STOP_PUSH_MS).then(() => {
			phone.disconnecting.current = false;
			phone.desktop.forget(null);
			phone.setScreen({ name: "welcome", reason: null });
			// This page's manifest may still hold a code that pairs an app, and Safari reads it once: load the page without it.
			if (platform.homeScreen.separateApp()) location.reload();
		});
		return;
	}
	phone.desktop.leaveDemo();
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
			mergedName={workspace.mergedName}
			pullRequests={workspace.pullRequests}
			drafts={phone.fileDrafts}
			fetches={workspace.fetches}
			arenas={workspace.arenas}
			dispatches={workspace.dispatches}
			sleeping={workspace.sleeping}
			crewQuestions={workspace.crewQuestions}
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
				phone.issueBoards.current.get(path)?.board.closeIssue();
				setScreen({ name: "issues", repository: path });
			}}
			onOrchestration={orchestrationOn(phone.orchestration.on, workspace.orchestration) ? path => {
				phone.setupWaits.seen();
				setReveal(null);
				// From the row the board starts at its start. Only Back from a worker returns to where it was.
				orchestrationBoardOf(phone, path).place.current = null;
				setScreen({ name: "orchestration", repository: path });
			} : undefined}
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
			// A Push moved the branch and its remote-tracking ref, and Clean up merged took worktrees away: the repository and its pull requests are read again, as the window does after a sync action.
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
