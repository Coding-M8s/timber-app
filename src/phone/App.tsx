import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import type { Repository } from "../shared/model";
import { readPairingLink } from "../shared/phone/pairing-link";
import type { TerminalSession } from "../shared/terminal";
import { messageOf } from "../shared/error-message";
import type { PhonePlatform } from "./platform";
import { type Connection, type SocketEngine, createSocketEngine } from "./socket-engine";
import { answersWithin, comeBackStep, findWorktree, forgetReload, keptProblem, pastPairing, probeOutcome, reloadsOnce, settleStep, workspaceProblem } from "./app-parts";
import { PairScreen } from "./screens/PairScreen";
import { WorkspaceScreen } from "./screens/WorkspaceScreen";
import { WorktreeScreen } from "./screens/WorktreeScreen";

/**
 * The phone page: Pair until a token is saved, then Workspace and Worktree
 * over the desktop's Engine (see docs/phone.md). The QR link opens the page
 * with the token after #, which pairs at once and is cleared from the
 * address bar.
 */

export const REFUSED_REASON = "This link is no longer valid. Scan the new code Timber printed.";
export const STALE_REASON = "This page is older than Timber on your desktop. Close this tab and open the link again.";
export const BUSY_REASON = "Timber is busy with other connections. Try again in a moment.";
/** How long a phone back at the front waits for an answer before it takes the socket for dead. */
const PROBE_MS = 3000;
const unreachableReason = (origin: string) =>
	`Could not reach Timber at ${new URL(origin).host}. Check that the phone bridge is on and that this phone is on the same Wi-Fi.`;
/** Why a connection failed, as the Pair screen or the workspace says it. */
const failureReason = (state: Connection["state"], origin: string) =>
	state === "refused" ? REFUSED_REASON : state === "busy" ? BUSY_REASON : unreachableReason(origin);

type Screen = { name: "pair"; reason: string | null } | { name: "workspace" } | { name: "worktree"; id: string };

interface Workspace {
	repositories: Repository[] | null;
	sessions: TerminalSession[];
	problem: string | null;
	refreshing: boolean;
}

const EMPTY: Workspace = { repositories: null, sessions: [], problem: null, refreshing: false };

export interface AppProps {
	platform: PhonePlatform;
	build: string;
}

export function App({ platform, build }: AppProps) {
	const phone = usePhoneState();
	const { load, connect } = useConnection(phone, platform, build);
	useOpening(phone, platform, connect);
	const pairElsewhere = usePairElsewhere(phone, build);
	useComeBack(phone, platform, connect, load);
	return screenOf({ phone, platform, load, connect, pairElsewhere });
}

/** The page's state: the screen, the connection, the workspace, whether it waits, and the engine. */
function usePhoneState() {
	const [screen, setScreen] = useState<Screen>({ name: "pair", reason: null });
	const [connection, setConnection] = useState<Connection>({ state: "lost", replaced: false });
	const [workspace, setWorkspace] = useState<Workspace>(EMPTY);
	const [busy, setBusy] = useState(false);
	const engine = useRef<SocketEngine | null>(null);
	return { screen, setScreen, connection, setConnection, workspace, setWorkspace, busy, setBusy, engine };
}

type PhoneState = ReturnType<typeof usePhoneState>;
type Connect = (origin: string, token: string, fromPaste: boolean) => Promise<void>;

/** Reading the workspace, and connecting to the desktop with a token. */
function useConnection(phone: PhoneState, platform: PhonePlatform, build: string) {
	const { setScreen, setConnection, setWorkspace, setBusy, engine } = phone;

	const load = useCallback(async () => {
		const current = engine.current;
		if (current === null) return;
		setWorkspace(before => ({ ...before, refreshing: before.repositories !== null }));
		try {
			const [repositories, sessions] = await Promise.all([current.listRepositories(), current.listTerminals()]);
			setWorkspace({ repositories, sessions, problem: null, refreshing: false });
		} catch (error) {
			setWorkspace(before => ({ ...before, problem: messageOf(error), refreshing: false }));
		}
	}, []);

	/** What to do with how a connection went. Answers whether it is connected. */
	const settle = useCallback((result: Connection, origin: string, fromPaste: boolean): boolean => {
		const step = settleStep(result, fromPaste);
		if (step === "refused") forgetRefused(phone, platform);
		else if (result.state === "stale") reloadOrSayStale(setScreen, result.build);
		else if (step !== "connected") sayFailure(phone, step === "pair", failureReason(result.state, origin));
		return step === "connected";
	}, [platform]);

	const connect: Connect = useCallback(async (origin: string, token: string, fromPaste: boolean) => {
		engine.current?.close();
		const next = createSocketEngine({ origin, token, build });
		engine.current = next;
		next.onChange(change => {
			if (engine.current === next) setConnection(change);
		});
		setBusy(true);
		const result = await next.connect();
		setBusy(false);
		if (engine.current !== next || !settle(result, origin, fromPaste)) return;
		forgetReload(() => sessionStorage);
		platform.secret.set(token);
		setScreen(pastPairing);
		await load();
	}, [build, load, platform, settle]);

	return { load, connect };
}

/** A refused token is forgotten, with the engine and the workspace, and Pair says why. */
function forgetRefused({ setScreen, setWorkspace, engine }: PhoneState, platform: PhonePlatform) {
	platform.secret.clear();
	engine.current?.close();
	engine.current = null;
	setWorkspace(EMPTY);
	setScreen({ name: "pair", reason: REFUSED_REASON });
}

/** A stale page reloads once for the desktop's build; still stale after that, Pair says so. */
function reloadOrSayStale(setScreen: Dispatch<SetStateAction<Screen>>, build: string) {
	if (reloadsOnce(() => sessionStorage, build)) location.reload();
	else setScreen({ name: "pair", reason: STALE_REASON });
}

/** Why a connection failed: on Pair after a pasted link, else as the workspace's problem. */
function sayFailure({ setScreen, setWorkspace }: PhoneState, onPair: boolean, reason: string) {
	if (onPair) setScreen({ name: "pair", reason });
	else setWorkspace(before => keptProblem(before, reason));
}

/** On open: a link pairs; else a saved token connects; else Pair. A link opened while the page is open pairs too. */
function useOpening({ setScreen }: PhoneState, platform: PhonePlatform, connect: Connect) {
	/** A token in the address bar pairs at once, and is cleared from it. Answers whether there was one. */
	const pairFromAddress = useCallback((): boolean => {
		if (location.hash.length <= 1) return false;
		const read = readPairingLink(location.href);
		history.replaceState(null, "", `${location.pathname}${location.search}`);
		if (!read.ok) {
			setScreen({ name: "pair", reason: read.reason });
			return true;
		}
		platform.secret.set(read.token);
		setScreen({ name: "workspace" });
		void connect(location.origin, read.token, false);
		return true;
	}, [connect, platform]);

	useEffect(() => {
		if (!pairFromAddress()) {
			const saved = platform.secret.get();
			if (saved !== null) {
				setScreen({ name: "workspace" });
				void connect(location.origin, saved, false);
			}
		}
		const opened = () => void pairFromAddress();
		window.addEventListener("hashchange", opened);
		return () => window.removeEventListener("hashchange", opened);
	}, [connect, pairFromAddress, platform]);
}

/**
 * A link to another desktop: check that it is there, then open that desktop's own page, which pairs from the
 * link. Nothing is saved under this page's address, and a build of that desktop that differs from this page's
 * does not matter, since its own page is opened.
 */
function usePairElsewhere({ setScreen, setBusy }: PhoneState, build: string) {
	return useCallback(async (origin: string, token: string) => {
		const probe = createSocketEngine({ origin, token, build });
		setBusy(true);
		const result = await probe.connect();
		probe.close();
		setBusy(false);
		if (result.state === "connected" || result.state === "stale") location.assign(`${origin}/#${token}`);
		else setScreen({ name: "pair", reason: failureReason(result.state, origin) });
	}, [build]);
}

/*
 * Phones close sockets when the screen locks, so the page connects again when it comes back to the front. A
 * socket that still looks open may be dead after a lock: one quick read finds out, and rereads the list.
 */
function useComeBack({ engine }: PhoneState, platform: PhonePlatform, connect: Connect, load: () => Promise<void>) {
	useEffect(() => {
		const reread = async (current: SocketEngine, saved: string) => {
			const alive = await answersWithin(current, PROBE_MS);
			const outcome = probeOutcome(alive, engine.current === current);
			if (outcome === "alive") return void load();
			if (outcome === "dead") void connect(location.origin, saved, false);
		};
		const visible = async () => {
			if (document.visibilityState !== "visible") return;
			const current = engine.current;
			const state = current?.connection().state;
			const saved = platform.secret.get();
			const step = comeBackStep(saved, state);
			if (step === "probe") return reread(current!, saved!);
			if (step === "connect") void connect(location.origin, saved!, false);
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
	pairElsewhere: (origin: string, token: string) => Promise<void>;
}

/** The screen the page shows. */
function screenOf(view: ScreenView) {
	const { screen, workspace, connection, setScreen } = view.phone;
	if (screen.name === "pair") return pairScreen(view, screen.reason);
	const found = screen.name === "worktree" ? findWorktree(workspace.repositories, screen.id) : null;
	if (found) {
		return <WorktreeScreen repository={found.repository} worktree={found.worktree} sessions={workspace.sessions} connected={connection.state === "connected"} onBack={() => setScreen({ name: "workspace" })} />;
	}
	return workspaceScreen(view);
}

function pairScreen({ phone, connect, pairElsewhere }: ScreenView, reason: string | null) {
	return (
		<PairScreen
			reason={reason}
			busy={phone.busy}
			onConnect={link => {
				const read = readPairingLink(link);
				if (!read.ok) phone.setScreen({ name: "pair", reason: read.reason });
				else if (read.origin !== location.origin) void pairElsewhere(read.origin, read.token);
				else void connect(read.origin, read.token, true);
			}}
		/>
	);
}

function workspaceScreen({ phone, platform, load, connect }: ScreenView) {
	const { workspace, connection, setScreen } = phone;
	const connected = connection.state === "connected";
	const disconnect = () => {
		phone.engine.current?.close();
		phone.engine.current = null;
		platform.secret.clear();
		phone.setConnection({ state: "lost", replaced: false });
		phone.setWorkspace(EMPTY);
		setScreen({ name: "pair", reason: null });
	};
	return (
		<WorkspaceScreen
			repositories={workspace.repositories}
			problem={workspaceProblem(workspace.problem, connection)}
			connected={connected}
			refreshing={workspace.refreshing}
			onRefresh={() => {
				if (connected) void load();
				else {
					const saved = platform.secret.get();
					if (saved !== null) void connect(location.origin, saved, false);
				}
			}}
			onOpen={id => setScreen({ name: "worktree", id })}
			onDisconnect={disconnect}
		/>
	);
}
