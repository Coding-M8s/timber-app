import { removalOf } from "../shared/removals";
import { type Dispatch, type ReactNode, type SetStateAction, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { fingerprint } from "../shared/phone/fingerprint";
import type { PhoneEngine } from "../shared/phone/methods";
import { OFFER_PATH } from "../shared/phone/offer";
import { withWaitingOrder } from "../mainview/waiting";
import { THEME_STYLE_ID, type Theme } from "../shared/theme";
import { type PhoneAppearance, appearanceTheme, nextAppearance, phoneThemeStyleSheet, readAppearance, themeColor } from "./appearance";
import { DEFAULT_WORKTREE_COLORS, type WorktreeColors, readWorktreeColors } from "../shared/worktree-colors";
import type { PhonePlatform } from "./platform";
import type { PushView } from "./push-state";
import { type Folds, changedFolds, changedKept, openAround, readFolded, readPlanFolds, toggleFolded } from "./folded";
import { type CollapsedPlans, withPlanCollapsed } from "../shared/collapsed-plans";
import { useFileDrafts } from "./use-file-drafts";
import { useKeptTyping } from "./use-kept-typing";
import { useRecentFiles } from "./use-recent-files";
import { usePhoneReview } from "./use-phone-review";
import { turnHelp } from "./turn-repair";
import { type SavedPlaces, createPlaces } from "./places";
import { phoneName } from "./phone-format";
import { engineKeys, newSavedDesktop, parseSavedDesktop, serializeSavedDesktop, type SavedDesktop } from "./saved-desktop";
import { type ConnectionLog, createConnectionLog, inFront, unopenedReason } from "./connection-log";
import { ConnectionLogContext, useConnectionLog } from "./use-connection-log";
import { type SocketEngine, createSocketEngine } from "./socket-engine";
import { type CurrentDesktop, type Outcome, createCurrentDesktop } from "./current-desktop";
import { useKept } from "./use-kept";
import { REMOVED_REASON, USED_REASON, hasHeader, answersWithin, type OpenedScreen, openedAway, openedEffectPlan, settledRead, shownWorktree, socketHeld, askStep, comeBackStep, isPairingScreen, reconnectWish, keptProblem, linkStep, probeOutcome, unreachableReason, workspaceProblem } from "./app-parts";
import type { TerminalSession } from "../shared/terminal";
import { useBadge } from "./use-badge";
import { type PhoneRemovalsView, useRemovals } from "./use-removals";
import { usePush } from "./use-push";
import { closeNotice, stopPush } from "./push-sync";
import { EMPTY, type FetchAnswer, type Workspace, type WorkspaceReads, createWorkspaceReads, withTerminalChange } from "./workspace-reads";
import { readSwitch, writeSwitch } from "./terminal-switches";
import { useKeptSwitch } from "./screens/SwitchRow";
import { useMedia } from "./use-media";
import { SettingsOpenerContext, useSettingsOver } from "./use-settings-over";
import { PlanLimitsContext } from "./use-plan-limits";
import { hiddenReason, shownAccounts } from "./plan-limits";
import { PlanLimitsSheet } from "./screens/PlanLimitsSheet";
import { createUsageResets } from "./usage-resets";
import { createReconnector } from "./reconnect";
import { CheckScreen } from "./screens/CheckScreen";
import { ConfirmScreen } from "./screens/ConfirmScreen";
import { ConnectionLogScreen } from "./screens/ConnectionLogScreen";
import { ReportButton, ReportScreen } from "./screens/ReportScreen";
import { type Reports, useReports } from "./use-reports";
import { type ShownSwitches, reportSwitches } from "./report-switches";
import type { ReportRecorder } from "./report-watch";
import type { Status } from "./screens/parts";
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
import type { LandingView } from "../shared/preferences";
import { readLandingView } from "./landing";
import { type PhoneLanding, createPhoneLanding } from "./landing-reads";
import { drawLater } from "./screens/LaterScreen";
import { type LaterScreens, useLaterScreens } from "./use-later-screens";
import { withListed } from "./repository-words";
import type { KeepOutcome } from "./arena-view";
import { type ArenaPlace, type Navigation, type NavigationHost, type Screen, type Snapshot, type Target, createNavigation, openingScreen } from "./navigation";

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
 *
 * Which screen shows, and where Back goes, are the navigation's
 * (src/phone/navigation.ts). The page draws its snapshot and reads the data.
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

export interface AppProps {
	platform: PhonePlatform;
	build: string;
	/** Start in the demo when there is no link and no saved desktop: `bun run dev:phone` does. */
	startInDemo?: boolean;
	/** The record of the page a problem report is made from (issue 1188). Absent means no report can be made. */
	recorder?: ReportRecorder;
}

export function App({ platform, build, startInDemo = false, recorder }: AppProps) {
	const phone = usePhoneState(platform, build);
	// Before the first connect, so that what it keeps leaves with its desktop.
	const reports = useProblemReports(phone, platform, build, recorder, () => ({ colors: colors.colors, appearance: appearance.appearance, notify: push?.row }));
	const { load, reload, connect, ask, readPulls, readArenas, fetchNow, removals } = useConnection(phone, platform);
	const openLink = useLink(phone);
	const startDemo = useDemo(phone);
	useOpening(phone, platform, connect, openLink, startInDemo ? startDemo : null);
	useComeBack(phone, platform, connect, load);
	useReconnect(phone, platform, connect);
	const looked = useOpenedPlace(phone, platform, load);
	const push = usePush(platform, () => engineOf(phone), phone.connection.state === "connected", phone.demoActive);
	useBadge(platform, push, phone.workspace.sessions, phone.connection.state === "connected", phone.demoActive);
	const home = useHomeScreen(platform, () => engineOf(phone), desktopConnected(phone));
	const { appearance, colors, everywhere, limitsButton } = usePhoneLooks(platform, hasHeader(phone.screen.name));
	const log = useConnectionLog(phone.log, phone.screen);
	const view = { removals, phone, platform, load, reload, readPulls, readArenas, fetchNow, connect, ask, openLink, startDemo, appearance, colors, push, home, looked, everywhere, limitsButton, reports };
	return (
		<ConnectionLogContext value={log}>
			<ScreenUnderSettings view={view} />
			<Overlays log={log} reports={reports} phone={phone} platform={platform} build={build} />
		</ConnectionLogContext>
	);
}

/** "Report a problem" (issue 1188), told of the phone's switches as they are when one is opened. */
function useProblemReports(phone: PhoneState, platform: PhonePlatform, build: string, recorder: ReportRecorder | undefined, looks: () => Pick<ShownSwitches, "colors" | "appearance" | "notify">) {
	const reports: Reports = useReports({
		platform, build, recorder, desktop: phone.desktop, demo: phone.demoActive, connected: phone.connection.state === "connected",
		switches: () => reportSwitches(platform, { ...looks(), orchestration: phone.orchestration.on, reportButton: reports.button.on }),
	});
	return reports;
}

/** What lies over every screen: the connection log, and the problem report. */
function Overlays({ log, reports, phone, platform, build }: { log: ReturnType<typeof useConnectionLog>; reports: Reports; phone: PhoneState; platform: PhonePlatform; build: string }) {
	return (
		<>
			{log.shown && <ConnectionLogScreen lines={log.lines} build={build} protocol={location.protocol} clipboard={platform.clipboard} onClose={log.close} />}
			<ReportLayer reports={reports} phone={phone} platform={platform} />
		</>
	);
}

/** The report being written, or the button that opens one. */
function ReportLayer({ reports, phone, platform }: { reports: Reports; phone: PhoneState; platform: PhonePlatform }) {
	if (reports.draft !== null) return <ReportScreen reports={reports} draft={reports.draft} desktop={phone.demoActive ? null : savedDesktop(platform)?.desktopName ?? null} />;
	// Welcome and Confirm have no desktop to report to.
	const { name } = phone.screen;
	return reports.button.on && name !== "welcome" && name !== "confirm" ? <ReportButton onOpen={reports.open} /> : null;
}

/**
 * The screen the page shows, held still while Settings (issue 1192) or the plan limits (issue 1193) lie over it. The
 * limits can be opened from Settings too, and then lie over both.
 */
function ScreenUnderSettings({ view: page }: { view: Omit<ScreenView, "later" | "theme"> }) {
	const later = useLaterScreens();
	const settings = useSettingsOver(page.phone.screen);
	const limits = useSettingsOver(page.phone.screen);
	const theme = usePhoneTheme(page.appearance.appearance);
	const view = { ...page, later, theme };
	const shown = view.phone.workspace.planLimits;
	const colors = shown?.colors ?? {};
	const accounts = view.limitsButton.on ? shownAccounts(shown) : null;
	return (
		<SettingsOpenerContext value={{ everywhere: view.everywhere.on, open: settings.open }}>
			<PlanLimitsContext value={{ accounts, colors, theme, open: limits.open }}>
				<div className="under" inert={settings.shown || limits.shown}>{screenOf(view)}</div>
				{settings.shown && <div className="settings-over" role="dialog" aria-modal="true" aria-label="Settings" inert={limits.shown}>{settingsScreen(view, settings.close)}</div>}
				{limits.shown && <PlanLimitsSheet accounts={shownAccounts(shown) ?? []} colors={colors} theme={theme} connected={statusOf(view.phone) !== "not-connected"} resets={view.phone.resets} onClose={limits.close} />}
			</PlanLimitsContext>
		</SettingsOpenerContext>
	);
}

/** The theme the phone shows, which follows its own light or dark setting under System. */
function usePhoneTheme(appearance: PhoneAppearance) {
	return appearanceTheme(appearance, useMedia("(prefers-color-scheme: dark)"));
}

/** "Settings on every screen" (issue 1192), kept on this phone only. */
function useSettingsEverywhere(platform: PhonePlatform) {
	const [on, setOn] = useState(() => readSwitch(platform.settingsEverywhere.get()));
	const change = () => {
		platform.settingsEverywhere.set(writeSwitch(!on));
		setOn(!on);
	};
	return { on, change };
}

/** The theme, the Worktree colors (issue 912), "Settings on every screen" (issue 1192), and "Plan limits on every screen" (issue 1193), all kept on this phone only. */
function usePhoneLooks(platform: PhonePlatform, header: boolean) {
	return { appearance: useAppearance(platform, header), colors: useWorktreeColors(platform), everywhere: useSettingsEverywhere(platform), limitsButton: useKeptSwitch(platform.planLimitsButton, readSwitch, writeSwitch) };
}

/** How the Workspace list draws tags and header colors (issue 912), kept through the platform. It is this phone's own: nothing is sent to the desktop. */
function useWorktreeColors(platform: PhonePlatform) {
	const [colors, setColors] = useState<WorktreeColors>(() => readWorktreeColors(platform.worktreeColors.get()) ?? DEFAULT_WORKTREE_COLORS);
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
function useLeftOff({ screen, navigation, places, demoActive, workspace }: PhoneState, tapped: boolean, looked: boolean) {
	useEffect(() => {
		if (demoActive || !hasHeader(screen.name)) return;
		places.setOpen(screen.name === "worktree" ? screen.id : null);
	}, [screen, demoActive, places]);
	useEffect(() => navigation.settleRestored(workspace.repositories, tapped, looked), [screen, workspace.repositories, tapped, looked]);
}

/**
 * The page's state: the screen and the row to reveal (src/phone/navigation.ts), the current desktop
 * (src/phone/current-desktop.ts) and the workspace read from it, whether it waits, the waiting order, and what the
 * phone keeps for the desktop, each registering the exits that clear it. Every hook that keeps something is called
 * here, before `useOpening` connects for the first time.
 */
function usePhoneState(platform: PhonePlatform, build: string) {
	const { navigation, screen, reveal, leaving } = useNavigation();
	const { log, cameBack } = useConnectionState(platform);
	const [workspace, setWorkspace] = useState<Workspace>(EMPTY);
	const { desktop, reads } = useCurrentDesktop({ platform, build, log, cameBack, navigation, setWorkspace, shown: workspace.repositories });
	const { held, connection, startingDemo, notKept } = useSyncExternalStore(desktop.subscribe, desktop.snapshot, desktop.snapshot);
	const demoActive = held === "demo";
	const [busy, setBusy] = useState(false);
	const kept = useKeptForDesktop(platform, desktop, demoActive, workspace.sessions, notKept);
	/** Disconnect is running, so a second tap does nothing. */
	const disconnecting = useRef(false);
	leaving.current = leavingWorkspace(kept);
	const reloadTick = useReloadTick(workspace.repositories);
	return { log, cameBack, navigation, screen, reveal, desktop, reads, connection, workspace, setWorkspace, busy, setBusy, ...kept, reloadTick, startingDemo, demoActive, disconnecting };
}

/** What the host does as Workspace is left. */
type Leaving = Pick<NavigationHost, "noticeSeen" | "opening">;

/** The navigation, made once, and its snapshot as state. `leaving` is filled in once what it acts on is made. */
function useNavigation() {
	const leaving = useRef<Leaving | null>(null);
	const [navigation] = useState(() => createNavigation({
		changed: next => setShown(next),
		noticeSeen: () => leaving.current?.noticeSeen(),
		opening: screen => leaving.current?.opening(screen),
	}));
	const [shown, setShown] = useState<Snapshot>(navigation.snapshot);
	return { navigation, ...shown, leaving };
}

/** Leaving Workspace marks its setup notice seen, shows a repository's issues as their list, and starts its board at the start. */
function leavingWorkspace({ setupWaits, issueBoards, orchestration }: ReturnType<typeof useKeptForDesktop>): Leaving {
	return {
		noticeSeen: () => setupWaits.seen(),
		opening(screen) {
			// From the Workspace row the list shows, also when an issue was left open by Open worktree or Create. Only Back from New worktree returns to it.
			if (screen.name === "issues") issueBoards.current.get(screen.repository)?.board.closeIssue();
			// From the row the board starts at its start. Only Back from a worker returns to where it was.
			if (screen.name === "orchestration") orchestrationBoardOf(orchestration.boards.current, screen.repository).place.current = null;
		},
	};
}

/** The limit resets used from this phone (issue 1357). Their ids go only with their desktop: a lost connection is when they are needed. */
function useUsageResets(platform: PhonePlatform, desktop: CurrentDesktop, demoActive: boolean) {
	const demo = useRef(demoActive);
	demo.current = demoActive;
	const [resets] = useState(() => createUsageResets({
		send: request => desktop.engine()?.useUsageReset(request) ?? Promise.resolve("failed"),
		read: request => desktop.engine()?.refreshPlanLimits(request) ?? Promise.resolve(),
		kept: platform.resetAttempts,
		demo: () => demo.current,
	}));
	useKept(desktop, { forget: resets.forget, replaced: resets.forget, leaveDemo: resets.leaveDemo });
	return resets;
}

/** What the phone keeps for the current desktop, each registering the exits that clear it. */
function useKeptForDesktop(platform: PhonePlatform, desktop: CurrentDesktop, demoActive: boolean, sessions: Workspace["sessions"], notKept: boolean) {
	const { keepNotice, setKeepNotice } = useKeepNotice(desktop);
	const { waitingOrder, setWaitingOrder } = useWaitingOrder(desktop, sessions);
	const { notice, setupWaits } = useSetupWaits(desktop, notKept);
	const places = usePlaces(platform, desktop);
	const { folded, foldsNow, keepFolds } = useFolds(platform.folded, desktop, demoActive, readFolded, NOTHING_FOLDED);
	const planFolds = usePlanFolds(platform, desktop, demoActive);
	const recentFiles = useRecentFiles(platform, desktop, demoActive);
	const fileDrafts = useFileDrafts(platform, desktop, demoActive);
	const review = usePhoneReview(platform, desktop, demoActive);
	const keptTyping = useKeptTyping(platform, desktop, demoActive, sessions);
	const issueBoards = useIssueBoards(desktop);
	const orchestration = useOrchestrationKept(platform, desktop, demoActive);
	const landing = useLandingKept(platform, desktop, demoActive);
	usePlatformKept(platform, desktop);
	const resets = useUsageResets(platform, desktop, demoActive);
	return { resets, keptTyping, keepNotice, setKeepNotice, waitingOrder, setWaitingOrder, notice, setupWaits, places, folded, foldsNow, keepFolds, planFolds, recentFiles, fileDrafts, review, issueBoards, orchestration, landing };
}

interface CurrentDesktopParts {
	platform: PhonePlatform;
	build: string;
	log: ConnectionLog;
	cameBack: { current: number };
	navigation: Navigation;
	setWorkspace: Dispatch<SetStateAction<Workspace>>;
	/** The repositories the page shows now. */
	shown: Workspace["repositories"];
}

/**
 * The current desktop, made once, and the workspace's reads (src/phone/workspace-reads.ts) over its engine. The
 * reads ask the desktop for its engine, and the desktop wires its engine's events to the reads, so the reads are got
 * lazily. The workspace is the desktop's view: it is emptied whenever the desktop drops.
 */
function useCurrentDesktop({ platform, build, log, cameBack, navigation, setWorkspace, shown }: CurrentDesktopParts) {
	const shownNow = useRef(shown);
	shownNow.current = shown;
	const [made] = useState(() => {
		let reads: WorkspaceReads<PhoneEngine> | null = null;
		const desktop = createCurrentDesktop({
			platform,
			createSocketEngine: (saved, ask) => createSocketEngine({
				origin: saved.origin,
				...engineKeys(saved),
				deviceId: saved.deviceId,
				token: saved.deviceToken,
				name: phoneName(navigator.userAgent, { apple: platform.homeScreen.apple(), ownApp: platform.homeScreen.ownApp() }),
				build,
				onSeen: session => void closeNotice(platform.push, session),
				...(ask && { ask }),
			}),
			createDemoEngine: async () => (await import("./demo-engine")).createDemoEngine(() => readSwitch(platform.answers.get())),
			reads: () => reads!,
			terminalChanged: change => setWorkspace(before => ({ ...before, sessions: withTerminalChange(before.sessions, change) })),
			log,
			facts: () => ({ online: navigator.onLine, visible: inFront(document.visibilityState === "visible", cameBack.current, Date.now()) }),
			reload: () => location.reload(),
			storage: () => sessionStorage,
			onForgotten: reason => navigation.open({ name: "welcome", reason }),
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

/**
 * What Landing reads and keeps (issue 1549), and this phone's choice of List or Cards. The reads and what was ticked
 * and typed go with the desktop's view; the choice is the saved desktop's, and the demo's own is never saved.
 */
function useLandingKept(platform: PhonePlatform, desktop: CurrentDesktop, demoActive: boolean) {
	const [store] = useState<PhoneLanding>(() => createPhoneLanding());
	const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
	const [views, setViews] = useState(() => ({ saved: readLandingView(platform.landingView.get()), demo: readLandingView(null) }));
	const clear = () => {
		platform.landingView.clear();
		setViews(before => ({ ...before, saved: readLandingView(null) }));
	};
	useKept(desktop, { forget: clear, replaced: clear, leaveDemo: () => setViews(before => ({ ...before, demo: readLandingView(null) })), drop: store.clear, pairing: store.clear });
	const changeView = (view: LandingView) => {
		if (!demoActive) platform.landingView.set(view);
		setViews(before => ({ ...before, [demoActive ? "demo" : "saved"]: view }));
	};
	return { store, state, view: demoActive ? views.demo : views.saved, changeView };
}

/** Landing read over each new connection (issue 1549), for its row on Workspace and its screens. */
function useLandingRead(phone: PhoneState) {
	const engine = liveEngineOf(phone);
	const { store } = phone.landing;
	const { repositories } = phone.workspace;
	useEffect(() => engine === null ? undefined : store.open(engine), [store, engine]);
	useEffect(() => {
		if (repositories !== null) store.listed(repositories.filter(each => each.available).map(each => each.path));
	}, [store, repositories, phone.landing.state.shown]);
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

const NOTHING_FOLDED: readonly string[] = [];
const NO_PLAN_FOLDED: CollapsedPlans = {};

/**
 * What the phone has folded: the saved desktop's, and the demo's own, which is never saved (issue 861). The saved one is
 * of the saved desktop's repositories, so it goes with it; the demo's goes when it is left.
 */
function useFolds<T>(store: PhonePlatform["folded"], desktop: CurrentDesktop, demoActive: boolean, read: (text: string | null) => T, none: T) {
	const [folds, setFolds] = useState<Folds<T>>(() => ({ saved: read(store.get()), demo: none }));
	/** The folds at this moment, not as last drawn: Create worktree can end after the desktop was forgotten and before the page draws again. */
	const foldsNow = useRef(folds);
	const keepFolds = (change: Partial<Folds<T>>) => {
		foldsNow.current = { ...foldsNow.current, ...change };
		setFolds(foldsNow.current);
	};
	useKept(desktop, {
		forget() {
			store.clear();
			keepFolds({ saved: none });
		},
		leaveDemo: () => keepFolds({ demo: none }),
	});
	return { folded: demoActive ? folds.demo : folds.saved, foldsNow, keepFolds };
}

/** The approved plans collapsed on this phone (issue 1513), and the press that collapses or opens one. */
function usePlanFolds(platform: PhonePlatform, desktop: CurrentDesktop, demoActive: boolean) {
	const { folded, foldsNow, keepFolds } = useFolds(platform.collapsedPlans, desktop, demoActive, readPlanFolds, NO_PLAN_FOLDED);
	const keep = (repository: string, planId: string, collapsed: boolean) => {
		const changed = changedKept(foldsNow.current, demoActive, plans => withPlanCollapsed(plans, repository, planId, collapsed));
		if (changed === null) return;
		keepFolds(changed.folds);
		if (changed.save !== null) platform.collapsedPlans.set(changed.save);
	};
	return { plans: folded, keep };
}

/**
 * What did not start after the last New worktree, shown on Workspace until the person acts, and the agents still
 * waiting for setup (src/phone/setup-waits.ts), which end with the engine they wait on. `notKept`: the browser did not
 * keep the pairing this page made, which Workspace says first.
 */
function useSetupWaits(desktop: CurrentDesktop, notKept: boolean) {
	const [notice, setNotice] = useState<string[]>([]);
	const [setupWaits] = useState(() => createSetupWaits(setNotice));
	useKept(desktop, { ended: () => setupWaits.dropAll() });
	return { notice: notKept ? [NOT_KEPT_NOTE, ...notice] : notice, setupWaits };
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

/** The engine while it is connected, or the demo's: null otherwise. */
const liveEngineOf = (phone: PhoneState): PhoneEngine | null => statusOf(phone) === "not-connected" ? null : engineOf(phone);

/** The demo runs now, as the current desktop holds it at this moment, not as last drawn. */
const inDemo = ({ desktop }: PhoneState): boolean => desktop.snapshot().held === "demo";

/** Reading the workspace, and connecting to the saved desktop. */
function useConnection(phone: PhoneState, platform: PhonePlatform) {
	useLandingRead(phone);
	const { reads, desktop, setBusy } = phone;
	const { load, reload, readPulls, readArenas, fetchNow } = reads;

	const connect: Connect = useCallback(async (saved, pairing) => {
		setBusy(true);
		const outcome = await desktop.connect(saved, pairing !== null);
		setBusy(false);
		if (outcome.outcome === "connected") {
			phone.navigation.connected(pairing !== null);
			return load();
		}
		showOutcome(phone, platform, outcome, pairing);
	}, [load, platform]);

	// What the desktop removes (issue 1346), followed on every screen, so a held worktree says so wherever it is open.
	const removals = useRemovals(statusOf(phone) === "not-connected" ? null : engineOf(phone), inDemo(phone) ? "demo" : phone.desktop.desktopKey(), phone.workspace.repositories, path => {
		const engine = engineOf(phone);
		if (engine === null) return;
		void reload(engine, path);
		void readPulls(engine, path);
	});

	/** Ask the desktop to allow this phone, on the check screen. */
	const ask = useCallback(async (pairing: SavedDesktop) => {
		let shown: string | null = null;
		phone.navigation.open({ name: "check", check: null, reason: null });
		setBusy(true);
		const outcome = await desktop.ask(pairing, check => {
			shown = check;
			phone.navigation.open({ name: "check", check, reason: null });
		});
		setBusy(false);
		if (outcome.outcome === "connected") {
			phone.navigation.connected(true);
			return load();
		}
		// A no, or no answer, stays on the check screen, which says why and offers Connect again.
		if (outcome.outcome === "failed" || outcome.outcome === "refused") return phone.navigation.open({ name: "check", check: shown, reason: outcome.reason });
		showOutcome(phone, platform, outcome, null);
	}, [load, platform]);

	return { load, reload, connect, ask, readPulls, readArenas, fetchNow, removals };
}

/** The screen for how a connect that did not connect ended. */
function showOutcome(phone: PhoneState, platform: PhonePlatform, outcome: Exclude<Outcome, { outcome: "connected" }>, pairing: Offered | null) {
	if (outcome.outcome === "gone") return;
	if (outcome.outcome === "failed" || (outcome.outcome === "refused" && !outcome.dropped)) return sayFailure(phone, pairing, outcome.reason);
	if (outcome.outcome !== "refused") return phone.navigation.open({ name: "welcome", reason: outcome.reason });
	phone.navigation.open({ name: "welcome", reason: refusedWhy({ asked: pairing !== null, reason: outcome.reason, left: platform.left.get(), ownApp: platform.homeScreen.ownApp(), used: USED_REASON }) });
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
	const { desktop, reads, navigation } = phone;
	return useCallback(async () => {
		const outcome = await desktop.startDemo();
		if (outcome.outcome === "gone") return;
		if (outcome.outcome === "failed") return navigation.open({ name: "welcome", reason: outcome.reason });
		navigation.open({ name: "workspace" });
		await reads.load();
	}, [desktop, reads]);
}

/**
 * Why a connection failed: on Confirm while pairing (the record stays, since the desktop may have taken the code
 * already, and Pair again tries with the same keys), else as the workspace's problem.
 */
function sayFailure({ navigation, setWorkspace }: PhoneState, pairing: Offered | null, reason: string) {
	if (pairing !== null) navigation.open({ name: "confirm", reason, ...pairing });
	else setWorkspace(before => keptProblem(before, reason));
}

/**
 * A link, from the address bar or pasted: show Confirm for it. It needs no network, since a connection would spend
 * the one-time offer. A link to another desktop opens that desktop's own page, which does the same.
 */
function useLink(phone: PhoneState) {
	return useCallback((text: string, fromAddress: boolean) => openLink(phone, text, fromAddress), []);
}

/** Shows Confirm for a pasted or opened link, goes to another desktop's page, or says why the link is no use. */
function openLink(phone: PhoneState, text: string, fromAddress: boolean) {
	const step = linkStep(text, location.origin);
	if ("elsewhere" in step) return location.assign(step.elsewhere);
	if (fromAddress) history.replaceState(null, "", `${location.pathname}${location.search}`);
	// A link wins over the demo, even one still loading.
	phone.desktop.leaveDemo();
	if ("reason" in step) return phone.navigation.open({ name: "welcome", reason: step.reason });
	phone.navigation.open({ name: "confirm", reason: null, ...step });
}

/** A press of Connect: read what this page's desktop says of itself, and ask it, or say why it cannot be asked. */
async function askDesktop(phone: PhoneState, platform: PhonePlatform, ask: (pairing: SavedDesktop) => Promise<void>) {
	phone.desktop.leaveDemo();
	phone.setBusy(true);
	const asking = phone.navigation.snapshot().screen;
	const step = await offerStep(phone, platform);
	phone.setBusy(false);
	// Cancel, or a link opened, while the computer was being read: this press is over, so nothing is asked.
	if (phone.navigation.snapshot().screen !== asking) return;
	if ("reason" in step) phone.navigation.open({ name: "welcome", reason: step.reason });
	else await ask(step.pairing);
}

/** What this page's desktop answers a phone that asks, written in the connection log when it takes none or nothing answered. */
async function offerStep(phone: PhoneState, platform: PhonePlatform): Promise<ReturnType<typeof askStep>> {
	try {
		const answer = await fetch(`${location.origin}${OFFER_PATH}`, { cache: "no-store" });
		// An answer that is not JSON is no offer, not an address that did not answer.
		const offer: unknown = answer.ok ? await answer.json().catch(() => null) : null;
		const step = askStep(location.origin, offer, pendingDesktop(platform));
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
				phone.navigation.open(openingScreen(phone.places.open()));
				void connect(keep, null);
			} else if (startDemo !== null) {
				void startDemo();
			} else {
				phone.navigation.open({ name: "welcome", ...emptyWhy({ readable: platform.secret.readable(), text: platform.secret.get(), ownApp: platform.homeScreen.ownApp(), left: platform.left.get() }) });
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
	if ("reason" in step) return phone.navigation.open({ name: "welcome", reason: step.reason });
	if ("confirm" in step) return phone.navigation.open({ name: "confirm", reason: null, ...step.confirm });
	phone.navigation.open({ name: "workspace" });
	void connect(startPairing(platform, step.pair), null);
}

type OpenLink = (text: string, fromAddress: boolean) => void;

/*
 * Phones close sockets when the screen locks, so the page connects again when it comes back to the front. A
 * socket that still looks open may be dead after a lock: one quick read finds out, and rereads the list.
 */
function useComeBack({ log, desktop, navigation }: PhoneState, platform: PhonePlatform, connect: Connect, load: () => Promise<void>) {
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
			const step = comeBackStep(saved, current?.connection().state, isPairingScreen(navigation.snapshot().screen.name));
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
function useReconnect({ desktop, navigation, connection, screen, demoActive }: PhoneState, platform: PhonePlatform, connect: Connect) {
	const latest = useRef(connect);
	latest.current = connect;
	const [reconnector] = useState(() => createReconnector({
		wish: () => reconnectWish({
			hasSaved: heldDesktop(platform) !== null,
			connection: desktop.socket()?.connection() ?? { state: "lost", replaced: false },
			visible: document.visibilityState === "visible",
			screenName: navigation.snapshot().screen.name,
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
	const { screen, navigation, connection, workspace, demoActive } = phone;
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
			if (typeof id === "string") navigation.tapWaiting();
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
		if (plan.act === "open") finishOpened(plan.screen, setPending, navigation);
	}, [pending, read, connection.state, workspace.repositories, workspace.sessions, screen.name, demoActive]);
	return { tapped: pending !== null, looked };
}

/** The tap is done: forget its id, and go to `screen` unless it was dropped. */
function finishOpened(screen: OpenedScreen | null, setPending: (id: string | null) => void, navigation: Navigation) {
	setPending(null);
	if (screen !== null) navigation.tapped(screen);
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
	/** The theme shown, which follows the phone's light or dark setting under System. */
	theme: Theme;
	/** What the desktop removes (issue 1346). */
	removals: PhoneRemovalsView;
	phone: PhoneState;
	platform: PhonePlatform;
	load: () => Promise<void>;
	reload: (current: PhoneEngine, path: string) => Promise<void>;
	readPulls: (current: PhoneEngine, path: string) => Promise<void>;
	readArenas: (current: PhoneEngine, path: string) => Promise<void>;
	fetchNow: (current: PhoneEngine, path: string) => Promise<FetchAnswer | null>;
	connect: Connect;
	ask: (pairing: SavedDesktop) => Promise<void>;
	openLink: OpenLink;
	startDemo: () => Promise<void>;
	appearance: { appearance: PhoneAppearance; change: () => void };
	colors: { colors: WorktreeColors; change: (colors: WorktreeColors) => void };
	push: PushView | null;
	home: HomeView | null;
	/** "Settings on every screen" (issue 1192). */
	everywhere: { on: boolean; change: () => void };
	/** "Plan limits on every screen" (issue 1193). */
	limitsButton: { on: boolean; change: () => void };
	/** The page has looked for a tapped notification since it opened. */
	looked: boolean;
	reports: Reports;
	/** The screens loaded after the first draw. */
	later: LaterScreens;
}

/** What the screens show for the connection. */
const statusOf = ({ demoActive, connection }: PhoneState): Status =>
	demoActive ? "demo" : connection.state === "connected" ? "connected" : "not-connected";

/** The screen the page shows. */
function screenOf(view: ScreenView) {
	const { screen } = view.phone;
	if (screen.name === "welcome") return welcomeScreen(view, screen);
	if (screen.name === "confirm") return confirmScreen(view, screen);
	if (screen.name === "check") return checkScreen(view, screen);
	return deeperScreen(view, screen) ?? workspaceScreen(view);
}

/** A screen loaded after the first draw, drawn by `draw` once it is here (see `drawLater`). */
function fromLater({ later, phone }: ScreenView, draw: (screens: Exclude<LaterScreens, string>) => ReactNode): ReactNode {
	return drawLater(later, statusOf(phone), () => phone.navigation.back(), draw);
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
	if (screen.name === "landing") return landingScreen(view, screen);
	if (screen.name === "landing-conflict") return landingConflictScreen(view, screen);
	if (screen.name === "plan-start" || screen.name === "plan-review") return planScreen(view, screen);
	return screen.name === "orchestration" ? orchestrationScreen(view, screen) : null;
}

/** What a row or an arena's header of the list opens: an arena, the comparison of its attempts, or a worktree. Null when it is not listed. */
function openedScreen(view: ScreenView, screen: Screen) {
	return "arena" in screen ? anyArenaScreen(view, screen) : worktreeScreen(view, screen);
}

/** A screen that needs no repository of the list, Settings or Add repository, or null for another. */
function listlessScreen(view: ScreenView, screen: Screen) {
	if (screen.name === "settings") return settingsScreen(view, () => view.phone.navigation.back());
	return screen.name === "add-repository" ? addRepositoryScreen(view) : null;
}

/** Add repository, or null while there is no engine. Added goes to Workspace with the repository's row in the list, opened and in view. */
function addRepositoryScreen(view: ScreenView) {
	const { phone, platform } = view;
	const engine = engineOf(phone);
	if (engine === null) return null;
	const { navigation, setWorkspace, workspace } = phone;
	return fromLater(view, ({ AddRepositoryScreen }) => <AddRepositoryScreen engine={engine} repositories={workspace.repositories} status={statusOf(phone)} onBack={() => navigation.back()} onAdded={repository => {
		// The row is there at once; the desktop's own change reads the list again after it.
		setWorkspace(before => ({ ...before, repositories: withListed(before.repositories, repository) }));
		changeFolds(phone, platform, paths => openAround(paths, repository.path, workspace.groups));
		navigation.open({ name: "workspace" }, { reveal: repository.path });
	}} />);
}

/** An arena, or the comparison of its attempts. */
const anyArenaScreen = (view: ScreenView, screen: Extract<Screen, ArenaPlace>) =>
	screen.name === "arena" ? arenaScreen(view, screen) : arenaCompareScreen(view, screen);

/** The phone's Settings screen, from Workspace or over another screen. Disconnect forgets the desktop, or leaves the demo. */
function settingsScreen({ phone, platform, push, colors, everywhere, limitsButton, reports }: ScreenView, onBack: () => void) {
	return (
		<SettingsScreen
			status={statusOf(phone)}
			push={push}
			orchestration={{ on: phone.orchestration.on, desktop: phone.workspace.orchestration, change: phone.orchestration.change }}
			colors={colors.colors}
			onChangeColors={colors.change}
			terminals={platform}
			dropKept={phone.keptTyping.clear}
			dictation={platform.dictation}
			keyRow={platform.keyRow}
			turning={turnHelp(platform.homeScreen)}
			reports={reports}
			everywhere={everywhere}
			planLimits={{ ...limitsButton, hidden: hiddenReason(phone.workspace.planLimits) }}
			onBack={onBack}
			onDisconnect={() => {
				phone.navigation.revealed();
				disconnect(phone, platform);
			}}
		/>
	);
}

/** The worktree screen, or null when the page is not on one, its worktree is not in the list, or a tapped notification may still take its place. */
function worktreeScreen(view: ScreenView, screen: Screen) {
	const { removals, phone, platform, appearance, reload, looked } = view;
	const found = shownWorktree(phone.workspace.repositories, screen, looked);
	const engine = engineOf(phone);
	if (found === null || engine === null) return null;
	const { workspace, navigation, setupWaits, reloadTick } = phone;
	return fromLater(view, ({ WorktreeScreen }) => <WorktreeScreen key={found.key} engine={engine} place={phone.demoActive ? undefined : phone.places.worktree(found.worktree.id)} restored={found.restored} openSession={found.session} initialTab={found.tab} recentFiles={phone.recentFiles} drafts={phone.fileDrafts} review={phone.review} pullRequests={workspace.pullRequests[found.repository.path]} reloadTick={reloadTick} repository={found.repository} worktree={found.worktree} sessions={workspace.sessions} snoozed={workspace.asleep?.[found.worktree.id]?.snoozed === true} removing={removalOf(removals.rows, found.repository.path, found.worktree.path) !== null} status={statusOf(phone)} appearance={appearance.appearance} device={{ ...platform, typing: phone.keptTyping.typing }} onBack={() => navigation.back()} leaveFromSession={fromBoard(screen)} onReload={() => void reload(engine, found.repository.path)} onRemoved={notice => leaveRemoved(phone, found.worktree.id, () => { if (notice !== null) removals.note(notice); void reload(engine, found.repository.path); })} onSession={session => applySession(phone, session)} onWorkflowStarted={run => setupWaits.run(engine, () => engineOf(phone), run)} onNewWorktree={workflow => navigation.open({ name: "new-worktree", repository: found.repository.path, workflow })} onNewBranch={session => navigation.open({ name: "new-worktree", repository: found.repository.path, base: startBaseOf(found.worktree), session })} onOpenElsewhere={session => navigation.open({ name: "worktree", id: session.worktree, session: session.id })} />);
}

/** Done removed a worktree (issue 458): its screen goes to Workspace, and its repository is read again. */
function leaveRemoved({ navigation }: PhoneState, id: string, readAgain: () => void): void {
	navigation.worktreeRemoved(id);
	readAgain();
}

/** Whether the worktree was opened from an Orchestration board, which opens a worker's terminal at once, so Back from that terminal is Back to the board. */
const fromBoard = (screen: Screen): boolean => screen.name === "worktree" && screen.from !== undefined && screen.from.arena === undefined && !("landing" in screen.from);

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
	const { workspace, navigation, setKeepNotice } = phone;
	const { repository, engine } = place;
	return fromLater(view, ({ ArenaScreen }) => (
		<ArenaScreen
			key={`${repository.path}\0${screen.arena}`}
			engine={engine} repository={repository} arena={screen.arena}
			arenas={workspace.arenas[repository.path]} sessions={workspace.sessions} sleeping={workspace.sleeping} drafts={phone.fileDrafts} status={statusOf(phone)}
			onBack={() => navigation.back()}
			onOpen={(id, session) => navigation.open({ name: "worktree", id, session })}
			onCompare={() => navigation.open({ name: "arena-compare", repository: screen.repository, arena: screen.arena })}
			onReadAgain={async () => {
				await reload(engine, repository.path);
				await readArenas(engine, repository.path);
			}}
			onLeft={outcome => {
				setKeepNotice(outcome);
				navigation.open({ name: "workspace" });
			}}
		/>
	));
}

/** Two of an arena's attempts compared (issue 920), or null while its repository is not listed. */
function arenaCompareScreen(view: ScreenView, screen: Extract<Screen, { name: "arena-compare" }>) {
	const place = arenaPlace(view, screen);
	if (place === null) return null;
	const { phone } = view;
	return fromLater(view, ({ ArenaCompareScreen }) => (
		<ArenaCompareScreen
			key={`${place.repository.path}\0${screen.arena}`}
			engine={place.engine} repository={place.repository} arena={screen.arena} arenas={phone.workspace.arenas[place.repository.path]}
			status={statusOf(phone)} reloadTick={phone.reloadTick}
			onBack={() => phone.navigation.back()}
		/>
	));
}

/** A session the page started: put in the list at once, as the desktop's own change will do again. */
function applySession({ setWorkspace }: PhoneState, session: TerminalSession) {
	setWorkspace(before => ({ ...before, sessions: withTerminalChange(before.sessions, { id: session.id, session }) }));
}

/** New worktree for the repository the screen names, or null when the list no longer has it. Done goes to Workspace, with a note for what did not start. */
function newWorktreeScreen(view: ScreenView, screen: Extract<Screen, { name: "new-worktree" }>) {
	const { phone, platform, reload } = view;
	const repository = phone.workspace.repositories?.find(each => each.path === screen.repository);
	const engine = engineOf(phone);
	if (repository === undefined || engine === null) return null;
	const { navigation, setupWaits, workspace } = phone;
	return fromLater(view, ({ NewWorktreeScreen }) => <NewWorktreeScreen key={repository.path} engine={engine} repository={repository} workflow={screen.workflow} tags={workspace.tags} status={statusOf(phone)} startName={screen.issue} startBase={screen.base} onBack={() => navigation.back()} onChanged={() => void reload(engine, repository.path)} onDone={run => {
		// A folded repository, and every group around it, opens for the new row, which is saved like a tap.
		if (run.made !== null) changeFolds(phone, platform, paths => openAround(paths, repository.path, workspace.groups));
		navigation.open({ name: "workspace" }, { reveal: run.made });
		setupWaits.run(engine, () => engineOf(phone), run);
	}} />);
}

/**
 * The issues of the repository the screen names, or null when the list no longer has it. Its board is kept until the
 * desktop changes, so Back from New worktree shows the same issue.
 */
function issuesScreen(view: ScreenView, screen: Extract<Screen, { name: "issues" }>) {
	const { phone } = view;
	const repository = phone.workspace.repositories?.find(each => each.path === screen.repository);
	if (repository === undefined) return null;
	const { navigation } = phone;
	const { board, writes } = issuesOf(phone, repository.path);
	return fromLater(view, ({ AllowedIssuesScreen }) => (
		<AllowedIssuesScreen
			key={repository.path}
			repository={repository}
			issues={board}
			writes={writes}
			engine={engineOf(phone)}
			status={statusOf(phone)}
			onBack={() => navigation.back()}
			onStart={issue => navigation.open({ name: "new-worktree", repository: repository.path, issue })}
			onOpenWorktree={id => navigation.open({ name: "worktree", id })}
		/>
	));
}

/** The repository of an Orchestration screen, or undefined while the list has it not or Orchestration is off on this phone or at the desktop: Workspace shows then. */
function orchestratedRepository({ workspace, orchestration }: PhoneState, path: string) {
	return orchestrationOn(orchestration.on, workspace.orchestration) ? workspace.repositories?.find(each => each.path === path && each.available) : undefined;
}

/** Dispatch issues (issue 1094). It goes back to the repository's board, which says how a dispatch with no answer went. */
function dispatchScreen(view: ScreenView, { repository: path }: Extract<Screen, { name: "dispatch" }>) {
	const { phone } = view;
	const repository = orchestratedRepository(phone, path);
	const engine = engineOf(phone);
	if (repository === undefined || engine === null) return null;
	return fromLater(view, ({ DispatchScreen }) => <DispatchScreen key={path} engine={engine} repository={repository} board={orchestrationBoardOf(phone.orchestration.boards.current, path)} pullRequests={phone.workspace.pullRequests[path]} arenas={phone.workspace.arenas[path]} status={statusOf(phone)} onBack={() => phone.navigation.back()} onDone={() => phone.navigation.open({ name: "orchestration", repository: path })} />);
}

/** The two screens of the orchestrator's plan (issue 1243). Each goes back to the repository's board. */
function planScreen(view: ScreenView, { name, repository: path }: Extract<Screen, { name: "plan-start" | "plan-review" }>) {
	const { phone } = view;
	const repository = orchestratedRepository(phone, path);
	const engine = engineOf(phone);
	if (repository === undefined || engine === null) return null;
	const { workspace, navigation } = phone;
	const board = orchestrationBoardOf(phone.orchestration.boards.current, path);
	const shared = { key: path, engine, repository, board, pullRequests: workspace.pullRequests[path], status: statusOf(phone), onBack: () => navigation.back() };
	return fromLater(view, ({ PlanReviewScreen, PlanStartScreen }) => name === "plan-review"
		? <PlanReviewScreen {...shared} />
		: <PlanStartScreen {...shared} sessions={workspace.sessions} sleeping={workspace.sleeping ?? []} onOpen={(id, session) => navigation.open({ name: "worktree", id, session })} />);
}

/** A repository's Orchestration board (issue 1093), or null. A worker opened from it comes back to it. */
function orchestrationScreen(view: ScreenView, screen: Extract<Screen, { name: "orchestration" }>) {
	const { phone } = view;
	const { workspace, navigation } = phone;
	const repository = orchestratedRepository(phone, screen.repository);
	if (repository === undefined) return null;
	const { path } = repository;
	return fromLater(view, ({ OrchestrationScreen }) => (
		<OrchestrationScreen
			key={path}
			engine={engineOf(phone)}
			repository={repository}
			board={orchestrationBoardOf(phone.orchestration.boards.current, path)}
			workspace={{ arenas: workspace.arenas[path], pullRequests: workspace.pullRequests[path], sessions: workspace.sessions, sleeping: workspace.sleeping, questions: workspace.crewQuestions }}
			status={statusOf(phone)}
			onBack={() => navigation.back()}
			onOpen={(id, to) => navigation.open({ name: "worktree", id, ...to })}
			onOpenArena={arena => navigation.open({ name: "arena", repository: path, arena })}
			onDispatch={() => navigation.open({ name: "dispatch", repository: path })}
			onPlan={() => navigation.open({ name: "plan-start", repository: path })}
			onReview={() => navigation.open({ name: "plan-review", repository: path })}
			planFolds={phone.planFolds}
		/>
	));
}

/** The repository of a Landing screen, or undefined while the list has it not or Landing is off at the desktop: Workspace shows then. */
function landingRepository({ workspace, landing }: PhoneState, path: string) {
	return landing.state.shown === true ? workspace.repositories?.find(each => each.path === path && each.available) : undefined;
}

/** A repository's Landing (issue 1549), or null. A worktree opened from it comes back to it. */
function landingScreen(view: ScreenView, screen: Extract<Screen, { name: "landing" }>) {
	const { phone } = view;
	const { workspace, navigation, landing } = phone;
	const repository = landingRepository(phone, screen.repository);
	if (repository === undefined) return null;
	const { path } = repository;
	return fromLater(view, ({ LandingScreen }) => (
		<LandingScreen
			key={path}
			engine={liveEngineOf(phone)}
			store={landing.store}
			repository={repository}
			sessions={workspace.sessions}
			pullRequests={workspace.pullRequests[path]}
			status={statusOf(phone)}
			view={landing.view}
			theme={view.theme}
			onView={landing.changeView}
			onBack={() => navigation.back()}
			onOpen={id => navigation.open({ name: "worktree", id })}
			onConflict={(id, branch, file) => navigation.open({ name: "landing-conflict", repository: path, id, branch, path: file })}
		/>
	));
}

/** One file a landing's merge decided (issue 1549), or null while its repository is not listed. */
function landingConflictScreen(view: ScreenView, screen: Extract<Screen, { name: "landing-conflict" }>) {
	const { phone } = view;
	const repository = landingRepository(phone, screen.repository);
	if (repository === undefined) return null;
	return fromLater(view, ({ LandingConflictScreen }) => (
		<LandingConflictScreen
			key={`${screen.id}\0${screen.branch}\0${screen.path}`}
			engine={liveEngineOf(phone)}
			repository={repository.path} id={screen.id} branch={screen.branch} path={screen.path}
			landing={phone.landing.store.of(repository.path).landing}
			status={statusOf(phone)}
			onBack={() => phone.navigation.back()}
		/>
	));
}

/** What a repository's Orchestration board reads, made the first time it is opened. */
function orchestrationBoardOf(boards: Map<string, PhoneOrchestration>, repository: string): PhoneOrchestration {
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

/** The check screen (issue 1224): the digits to compare, or why asking did not work. */
function checkScreen({ phone, platform, connect, ask }: ScreenView, screen: Extract<Screen, { name: "check" }>) {
	return (
		<CheckScreen
			check={screen.check}
			reason={screen.reason}
			onAgain={() => {
				// The old digits and reason go at once: they are of the ask before.
				phone.navigation.open({ name: "check", check: null, reason: null });
				void askDesktop(phone, platform, ask);
			}}
			onCancel={() => cancelPairing(phone, platform, connect)}
		/>
	);
}

function welcomeScreen({ phone, platform, openLink, startDemo, ask }: ScreenView, { reason, note = null }: Extract<Screen, { name: "welcome" }>) {
	return (
		<WelcomeScreen
			reason={reason}
			note={note}
			busy={phone.busy}
			startingDemo={phone.startingDemo}
			onDemo={() => void startDemo()}
			onAsk={() => void askDesktop(phone, platform, ask)}
			onLink={link => openLink(link, false)}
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
	const { desktop, setBusy, navigation } = phone;
	desktop.cancelPairing();
	setBusy(false);
	const saved = savedDesktop(platform);
	if (saved === null) return navigation.open({ name: "welcome", reason: null });
	// Back to where the person was before the link (issue 911), else Workspace.
	navigation.open(openingScreen(phone.places.open()));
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
			phone.navigation.open({ name: "welcome", reason: null });
			// This page's manifest may still hold a code that pairs an app, and Safari reads it once: load the page without it.
			if (platform.homeScreen.separateApp()) location.reload();
		});
		return;
	}
	phone.desktop.leaveDemo();
	phone.navigation.open({ name: "welcome", reason: null });
}

function workspaceScreen({ removals, phone, platform, load, reload, readPulls, fetchNow, connect, appearance, colors, home }: ScreenView) {
	const { workspace, connection, navigation, reveal } = phone;
	const status = statusOf(phone);
	const engine = engineOf(phone);
	// Every screen this list opens goes through here, so none is taken as opened from a screen that could not be drawn.
	const leave = (target: Target) => navigation.open(target, { fromWorkspace: true });
	return (
		<WorkspaceScreen
			repositories={workspace.repositories}
			sessions={workspace.sessions}
			tags={workspace.tags}
			sidebarTags={workspace.sidebarTags}
			mergedName={workspace.mergedName}
			pullRequests={workspace.pullRequests}
			drafts={phone.fileDrafts}
			removals={removals}
			fetches={workspace.fetches}
			arenas={workspace.arenas}
			dispatches={workspace.dispatches}
			sleeping={workspace.sleeping}
			asleep={workspace.asleep}
			crewQuestions={workspace.crewQuestions}
			groups={workspace.groups}
			engine={engine}
			waitingOrder={phone.waitingOrder}
			problem={workspaceProblem(workspace.problem, connection)}
			status={status}
			refreshing={workspace.refreshing}
			onRefresh={() => {
				// A list read again by hand is not scrolled under the finger to a row that had not come.
				navigation.revealed();
				if (status !== "not-connected") void load();
				else {
					const keep = heldDesktop(platform);
					if (keep !== null) void connect(keep, null);
				}
			}}
			notice={phone.notice}
			onOpen={(id, session) => leave(session === null ? { name: "worktree", id, tab: "sessions" } : { name: "worktree", id, session })}
			onOpenArena={(repository, arena) => leave({ name: "arena", repository, arena })}
			keepNotice={phone.keepNotice}
			onDismissKeepNotice={() => phone.setKeepNotice(null)}
			onOpenPullRequest={id => leave({ name: "worktree", id, tab: "pull-request" })}
			onOpenReview={id => {
				// The row's mark is for the latest round: an older one picked before is left.
				const latest = phone.review.snapshot().reviewTabs[id]?.record?.round;
				if (latest != null) void phone.review.tabs.showRound(id, latest);
				leave({ name: "worktree", id, tab: "review" });
			}}
			onNewWorktree={path => leave({ name: "new-worktree", repository: path })}
			onIssues={path => leave({ name: "issues", repository: path })}
			onOrchestration={orchestrationOn(phone.orchestration.on, workspace.orchestration) ? path => leave({ name: "orchestration", repository: path }) : undefined}
			onReadAgain={() => void load()}
			landings={phone.landing.state.shown === true ? phone.landing.state.repositories : undefined}
			onLanding={path => leave({ name: "landing", repository: path })}
			vibrate={milliseconds => platform.vibrate(milliseconds)}
			folded={phone.folded}
			onToggleFold={path => {
				navigation.revealed();
				changeFolds(phone, platform, paths => toggleFolded(paths, path));
			}}
			reveal={reveal}
			onRevealed={() => navigation.revealed()}
			onFetch={path => engine === null ? Promise.resolve(null) : fetchNow(engine, path)}
			// A Push moved the branch and its remote-tracking ref, and Clean up merged took worktrees away: the repository and its pull requests are read again, as the window does after a sync action.
			onSynced={path => {
				if (engine === null) return;
				void reload(engine, path);
				void readPulls(engine, path);
			}}
			onAddRepository={() => leave({ name: "add-repository" })}
			onSettings={() => leave({ name: "settings" })}
			spot={phone.demoActive ? undefined : phone.places.workspace}
			appearance={appearance.appearance}
			onChangeAppearance={appearance.change}
			home={home}
			colors={colors.colors}
		/>
	);
}
