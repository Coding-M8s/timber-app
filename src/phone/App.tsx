import { useCallback, useEffect, useRef, useState } from "react";
import { fingerprint } from "../shared/phone/fingerprint";
import type { OfferData } from "../shared/phone/offer";
import { withWaitingOrder } from "../mainview/waiting";
import type { PhonePlatform } from "./platform";
import { phoneName } from "./phone-format";
import { engineKeys, newSavedDesktop, parseSavedDesktop, serializeSavedDesktop, type SavedDesktop } from "./saved-desktop";
import { type Connection, type SocketEngine, createSocketEngine } from "./socket-engine";
import { TAKEN_OVER_REASON, answersWithin, comeBackStep, connectedScreen, findWorktree, forgetReload, keptProblem, linkStep, probeOutcome, reloadsOnce, settleStep, workspaceProblem } from "./app-parts";
import { EMPTY, type Workspace, createWorkspaceReads, withTerminalChange } from "./workspace-reads";
import { ConfirmScreen } from "./screens/ConfirmScreen";
import { PairScreen } from "./screens/PairScreen";
import { WorkspaceScreen } from "./screens/WorkspaceScreen";
import { WorktreeScreen } from "./screens/WorktreeScreen";

/**
 * The phone page: Pair until a desktop is saved, then Workspace and Worktree
 * over the desktop's Engine (see docs/phone.md). The QR link opens the page
 * with the desktop's offer after #, which goes to Confirm without any network
 * and is cleared from the address bar. Pair on Confirm saves the desktop, then
 * connects.
 *
 * The workspace stays live (issue 452): the desktop passes on every terminal
 * change, which the page applies at once, and every repository change, which
 * the page reads again with `loadRepository` (src/phone/workspace-reads.ts).
 */

export const USED_REASON = "This code was used or is too old. Press New code in Settings, Phone on the desktop and scan again.";
export const REMOVED_REASON = "This phone was removed on the desktop.";
export const UNKNOWN_REASON = "This desktop no longer knows this phone. Press New code in Settings, Phone on the desktop and scan again.";
export const STALE_REASON = "This page is older than Timber on your desktop. Close this tab and open the link again.";
export const BUSY_REASON = "Timber is busy with other connections. Try again in a moment.";
/** How long a phone back at the front waits for an answer before it takes the socket for dead. */
const PROBE_MS = 3000;
const unreachableReason = (origin: string) =>
	`Could not reach Timber at ${new URL(origin).host}. Check that Let phones connect is on in Settings, Phone and that this phone is on the same Wi-Fi.`;
/** What the page says for a connection that did not open and proves nothing about the pairing. */
function failureReason(result: Connection, origin: string): string {
	if (result.state === "busy") return BUSY_REASON;
	if (result.state === "lost" && result.replaced) return TAKEN_OVER_REASON;
	return unreachableReason(origin);
}
/** Why the page forgets the saved desktop, for each answer that makes it. */
const FORGET_REASONS = { removed: REMOVED_REASON, used: USED_REASON, unknown: UNKNOWN_REASON, stale: STALE_REASON };

interface Offered {
	origin: string;
	offer: OfferData & { endpoint: string };
}

type Screen =
	| { name: "pair"; reason: string | null }
	| ({ name: "confirm"; reason: string | null } & Offered)
	| { name: "workspace" }
	| { name: "worktree"; id: string };

export interface AppProps {
	platform: PhonePlatform;
	build: string;
}

export function App({ platform, build }: AppProps) {
	const phone = usePhoneState();
	const { load, connect } = useConnection(phone, platform, build);
	const openLink = useLink(phone);
	useOpening(phone, platform, connect, openLink);
	useComeBack(phone, platform, connect, load);
	return screenOf({ phone, platform, load, connect, openLink });
}

/** The page's state: the screen, the connection, the workspace, whether it waits, the waiting order, and the engine. */
function usePhoneState() {
	const [screen, setScreen] = useState<Screen>({ name: "pair", reason: null });
	const [connection, setConnection] = useState<Connection>({ state: "lost", replaced: false });
	const [workspace, setWorkspace] = useState<Workspace>(EMPTY);
	const [busy, setBusy] = useState(false);
	/** The sessions that need you, the one that has waited longest first. It outlives a refresh, and goes with the desktop. */
	const [waitingOrder, setWaitingOrder] = useState<readonly string[]>([]);
	const engine = useRef<SocketEngine | null>(null);
	const screenName = useRef(screen.name);
	screenName.current = screen.name;
	useEffect(() => setWaitingOrder(order => withWaitingOrder(order, workspace.sessions)), [workspace.sessions]);
	/** Goes up each time the workspace's repositories are read again, by a pull or live, so an open worktree reads its changes again. */
	const [reloadTick, setReloadTick] = useState(0);
	useEffect(() => setReloadTick(tick => tick + 1), [workspace.repositories]);
	return { screen, setScreen, connection, setConnection, workspace, setWorkspace, busy, setBusy, waitingOrder, setWaitingOrder, reloadTick, engine, screenName };
}

type PhoneState = ReturnType<typeof usePhoneState>;
/** Connect to a saved desktop; `pairing` is the Confirm screen it came from, if any. */
type Connect = (saved: SavedDesktop, pairing: Offered | null) => Promise<void>;

/** The saved desktop, or null. */
const savedDesktop = (platform: PhonePlatform): SavedDesktop | null => parseSavedDesktop(platform.secret.get());

/** The workspace's reads (src/phone/workspace-reads.ts), made once, over this page's engine and state. */
function useWorkspaceReads({ setWorkspace, workspace, engine }: PhoneState) {
	const shown = useRef(workspace.repositories);
	shown.current = workspace.repositories;
	const [reads] = useState(() => createWorkspaceReads({ engine: () => engine.current, update: setWorkspace, shown: () => shown.current }));
	return reads;
}

/** Reading the workspace, and connecting to the saved desktop. */
function useConnection(phone: PhoneState, platform: PhonePlatform, build: string) {
	const { setScreen, setBusy, engine } = phone;
	const { load, reload } = useWorkspaceReads(phone);

	/** What to do with how a connection went. Answers whether it is connected. */
	const settle = useCallback((result: Connection, saved: SavedDesktop, pairing: Offered | null): boolean => {
		const step = settleStep(result, pairing !== null);
		if (result.state === "stale") reloadOrSayStale(phone, result.build);
		else if (step === "failed") sayFailure(phone, pairing, failureReason(result, saved.origin));
		else if (step !== "connected") forgetDesktop(phone, platform, FORGET_REASONS[step]);
		return step === "connected";
	}, [platform]);

	const connect: Connect = useCallback(async (saved, pairing) => {
		engine.current?.close();
		const next = createSocketEngine({
			origin: saved.origin,
			...engineKeys(saved),
			deviceId: saved.deviceId,
			token: saved.deviceToken,
			name: phoneName(navigator.userAgent),
			build,
		});
		engine.current = next;
		watchConnection(phone, platform, next);
		next.onTerminalChanged(change => {
			if (engine.current === next) phone.setWorkspace(before => ({ ...before, sessions: withTerminalChange(before.sessions, change) }));
		});
		next.onRepositoryChanged(path => {
			if (engine.current === next) void reload(next, path);
		});
		setBusy(true);
		const result = await next.connect();
		setBusy(false);
		if (engine.current !== next || !settle(result, saved, pairing)) return;
		forgetReload(() => sessionStorage);
		setScreen(before => connectedScreen(before, pairing !== null));
		await load();
	}, [build, load, platform, settle]);

	return { load, connect };
}

/** Follows the engine's connection, and forgets the desktop when it says in an encrypted frame that this phone was removed. */
function watchConnection(phone: PhoneState, platform: PhonePlatform, next: SocketEngine) {
	next.onChange(change => {
		if (phone.engine.current !== next) return;
		phone.setConnection(change);
		if (change.state === "revoked") forgetDesktop(phone, platform, REMOVED_REASON);
	});
}

/** Closes the engine and empties the page's view of the desktop. */
function dropEngine({ engine, setConnection, setWorkspace, setWaitingOrder }: PhoneState) {
	engine.current?.close();
	engine.current = null;
	setConnection({ state: "lost", replaced: false });
	setWorkspace(EMPTY);
	setWaitingOrder([]);
}

/** Forget the saved desktop and go to Pair, saying why. */
function forgetDesktop(phone: PhoneState, platform: PhonePlatform, reason: string | null) {
	platform.secret.clear();
	dropEngine(phone);
	phone.setScreen({ name: "pair", reason });
}

/**
 * A stale page reloads once for the desktop's build; still stale after that, Pair says so. The saved desktop
 * stays: a close with no answer proves nothing, and a stale page is not a refusal.
 */
function reloadOrSayStale(phone: PhoneState, build: string) {
	if (reloadsOnce(() => sessionStorage, build)) return location.reload();
	dropEngine(phone);
	phone.setScreen({ name: "pair", reason: STALE_REASON });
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
 * A link, from the address bar or pasted: show Confirm for it, with no network, since a connection would spend
 * the one-time offer. A link to another desktop opens that desktop's own page, which does the same.
 */
function useLink({ setScreen }: PhoneState) {
	return useCallback((text: string, fromAddress: boolean) => {
		const step = linkStep(text, location.origin);
		if ("elsewhere" in step) return location.assign(step.elsewhere);
		if (fromAddress) history.replaceState(null, "", `${location.pathname}${location.search}`);
		if ("reason" in step) return setScreen({ name: "pair", reason: step.reason });
		setScreen({ name: "confirm", reason: null, ...step });
	}, []);
}

/** On open: a link goes to Confirm; else a saved desktop connects; else Pair. A link opened while the page is open too. */
function useOpening({ setScreen }: PhoneState, platform: PhonePlatform, connect: Connect, openLink: OpenLink) {
	/** A link in the address bar goes to Confirm. Answers whether there was one. */
	const pairFromAddress = useCallback((): boolean => {
		if (location.hash.length <= 1) return false;
		openLink(location.href, true);
		return true;
	}, [openLink]);

	useEffect(() => {
		if (!pairFromAddress()) {
			const keep = savedDesktop(platform);
			if (keep !== null) {
				setScreen({ name: "workspace" });
				void connect(keep, null);
			}
		}
		const opened = () => void pairFromAddress();
		window.addEventListener("hashchange", opened);
		return () => window.removeEventListener("hashchange", opened);
	}, [connect, pairFromAddress, platform]);
}

type OpenLink = (text: string, fromAddress: boolean) => void;

/*
 * Phones close sockets when the screen locks, so the page connects again when it comes back to the front. A
 * socket that still looks open may be dead after a lock: one quick read finds out, and rereads the list.
 */
function useComeBack({ engine, screenName }: PhoneState, platform: PhonePlatform, connect: Connect, load: () => Promise<void>) {
	useEffect(() => {
		const reread = async (current: SocketEngine, saved: SavedDesktop) => {
			const alive = await answersWithin(current, PROBE_MS);
			const outcome = probeOutcome(alive, engine.current === current);
			if (outcome === "alive") return void load();
			if (outcome === "dead") void connect(saved, null);
		};
		const visible = async () => {
			if (document.visibilityState !== "visible") return;
			const current = engine.current;
			const saved = savedDesktop(platform);
			const step = comeBackStep(saved, current?.connection().state, screenName.current === "confirm");
			if (step === "probe") return reread(current!, saved!);
			if (step === "connect") void connect(saved!, null);
		};
		const onVisible = () => void visible();
		document.addEventListener("visibilitychange", onVisible);
		return () => document.removeEventListener("visibilitychange", onVisible);
	}, [connect, load, platform]);
}

interface ScreenView {
	phone: PhoneState;
	platform: PhonePlatform;
	load: () => Promise<void>;
	connect: Connect;
	openLink: OpenLink;
}

/** The screen the page shows. */
function screenOf(view: ScreenView) {
	const { screen } = view.phone;
	if (screen.name === "pair") return <PairScreen reason={screen.reason} busy={view.phone.busy} onConnect={link => view.openLink(link, false)} />;
	if (screen.name === "confirm") return confirmScreen(view, screen);
	return worktreeScreen(view, screen) ?? workspaceScreen(view);
}

/** The worktree screen, or null when the page is not on one or its worktree is not in the list. */
function worktreeScreen({ phone }: ScreenView, screen: Screen) {
	const found = screen.name === "worktree" ? findWorktree(phone.workspace.repositories, screen.id) : null;
	const engine = phone.engine.current;
	if (found === null || engine === null) return null;
	const { workspace, connection, setScreen, reloadTick } = phone;
	return <WorktreeScreen key={found.worktree.id} engine={engine} reloadTick={reloadTick} repository={found.repository} worktree={found.worktree} sessions={workspace.sessions} connected={connection.state === "connected"} onBack={() => setScreen({ name: "workspace" })} />;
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
			onPair={() => pairWith(platform, connect, { origin, offer })}
			onCancel={() => cancelPairing(phone, platform, offer)}
		/>
	);
}

/**
 * Saved before the network, so a reload in the middle of pairing still has its keys. Pair again after a failed
 * try keeps the same keys, which the desktop may have taken with the code.
 */
function pairWith(platform: PhonePlatform, connect: Connect, offered: Offered) {
	const kept = savedDesktop(platform);
	const same = kept !== null && kept.deviceId === offered.offer.deviceId && kept.origin === offered.origin;
	const record = same ? kept : newSavedDesktop(offered.origin, offered.offer);
	platform.secret.set(serializeSavedDesktop(record));
	void connect(record, offered);
}

/** Only a record this offer made goes. A paired phone that cancels another link keeps its desktop. */
function cancelPairing({ engine, setBusy, setScreen }: PhoneState, platform: PhonePlatform, offer: OfferData) {
	engine.current?.close();
	engine.current = null;
	if (savedDesktop(platform)?.deviceId === offer.deviceId) platform.secret.clear();
	setBusy(false);
	setScreen({ name: "pair", reason: null });
}

function workspaceScreen({ phone, platform, load, connect }: ScreenView) {
	const { workspace, connection, setScreen } = phone;
	const connected = connection.state === "connected";
	return (
		<WorkspaceScreen
			repositories={workspace.repositories}
			sessions={workspace.sessions}
			tags={workspace.tags}
			sidebarTags={workspace.sidebarTags}
			waitingOrder={phone.waitingOrder}
			problem={workspaceProblem(workspace.problem, connection)}
			connected={connected}
			refreshing={workspace.refreshing}
			onRefresh={() => {
				if (connected) void load();
				else {
					const keep = savedDesktop(platform);
					if (keep !== null) void connect(keep, null);
				}
			}}
			onOpen={id => setScreen({ name: "worktree", id })}
			onDisconnect={() => forgetDesktop(phone, platform, null)}
		/>
	);
}
