import { useCallback, useEffect, useRef, useState } from "react";
import type { Repository } from "../shared/model";
import { readPairingLink } from "../shared/phone/pairing-link";
import type { TerminalSession } from "../shared/terminal";
import { messageOf } from "../shared/error-message";
import type { PhonePlatform } from "./platform";
import { type Connection, type SocketEngine, createSocketEngine } from "./socket-engine";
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
/** Set before the one reload a stale page does, so a page that is still stale after it does not reload again. */
const RELOADED_KEY = "timber-phone-reloaded-for";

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
	const [screen, setScreen] = useState<Screen>({ name: "pair", reason: null });
	const [connection, setConnection] = useState<Connection>({ state: "lost", replaced: false });
	const [workspace, setWorkspace] = useState<Workspace>(EMPTY);
	const [busy, setBusy] = useState(false);
	const engine = useRef<SocketEngine | null>(null);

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
		switch (result.state) {
			case "connected":
				return true;
			case "refused":
				platform.secret.clear();
				engine.current?.close();
				engine.current = null;
				setWorkspace(EMPTY);
				setScreen({ name: "pair", reason: REFUSED_REASON });
				return false;
			case "stale": {
				let reloaded: string | null = null;
				try {
					reloaded = sessionStorage.getItem(RELOADED_KEY);
					if (reloaded !== result.build) sessionStorage.setItem(RELOADED_KEY, result.build);
				} catch {
					// Without sessionStorage the page could reload for ever, so it says so instead.
					reloaded = result.build;
				}
				if (reloaded !== result.build) location.reload();
				else setScreen({ name: "pair", reason: STALE_REASON });
				return false;
			}
			default: {
				const reason = result.state === "busy" ? BUSY_REASON : unreachableReason(origin);
				if (fromPaste) setScreen({ name: "pair", reason });
				else setWorkspace(before => ({ ...before, problem: before.repositories === null ? reason : before.problem }));
				return false;
			}
		}
	}, [platform]);

	const connect = useCallback(async (origin: string, token: string, fromPaste: boolean) => {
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
		try {
			sessionStorage.removeItem(RELOADED_KEY);
		} catch {
			// Nothing to forget.
		}
		platform.secret.set(token);
		setScreen(before => before.name === "pair" ? { name: "workspace" } : before);
		await load();
	}, [build, load, platform, settle]);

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

	// On open: a link pairs; else a saved token connects; else Pair. A link opened while the page is open pairs too.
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

	/**
	 * A link to another desktop: check that it is there, then open that desktop's own page, which pairs from the
	 * link. Nothing is saved under this page's address, and a build of that desktop that differs from this page's
	 * does not matter, since its own page is opened.
	 */
	const pairElsewhere = useCallback(async (origin: string, token: string) => {
		const probe = createSocketEngine({ origin, token, build });
		setBusy(true);
		const result = await probe.connect();
		probe.close();
		setBusy(false);
		if (result.state === "connected" || result.state === "stale") location.assign(`${origin}/#${token}`);
		else if (result.state === "refused") setScreen({ name: "pair", reason: REFUSED_REASON });
		else setScreen({ name: "pair", reason: result.state === "busy" ? BUSY_REASON : unreachableReason(origin) });
	}, [build]);

	/*
	 * Phones close sockets when the screen locks, so the page connects again when it comes back to the front. A
	 * socket that still looks open may be dead after a lock: one quick read finds out, and rereads the list.
	 */
	useEffect(() => {
		const visible = async () => {
			if (document.visibilityState !== "visible") return;
			const current = engine.current;
			const state = current?.connection().state;
			const saved = platform.secret.get();
			if (saved === null || state === "connecting") return;
			if (current && state === "connected") {
				const alive = await Promise.race([
					current.listTerminals().then(() => true, () => false),
					new Promise<boolean>(answer => setTimeout(() => answer(false), PROBE_MS)),
				]);
				if (engine.current !== current) return;
				if (alive) return void load();
			}
			void connect(location.origin, saved, false);
		};
		const onVisible = () => void visible();
		document.addEventListener("visibilitychange", onVisible);
		return () => document.removeEventListener("visibilitychange", onVisible);
	}, [connect, load, platform]);

	const connected = connection.state === "connected";

	if (screen.name === "pair") {
		return (
			<PairScreen
				reason={screen.reason}
				busy={busy}
				onConnect={link => {
					const read = readPairingLink(link);
					if (!read.ok) setScreen({ name: "pair", reason: read.reason });
					else if (read.origin !== location.origin) void pairElsewhere(read.origin, read.token);
					else void connect(read.origin, read.token, true);
				}}
			/>
		);
	}

	const disconnect = () => {
		engine.current?.close();
		engine.current = null;
		platform.secret.clear();
		setConnection({ state: "lost", replaced: false });
		setWorkspace(EMPTY);
		setScreen({ name: "pair", reason: null });
	};

	if (screen.name === "worktree") {
		for (const repository of workspace.repositories ?? []) {
			const worktree = repository.worktrees.find(each => each.id === screen.id);
			if (worktree) {
				return <WorktreeScreen repository={repository} worktree={worktree} sessions={workspace.sessions} connected={connected} onBack={() => setScreen({ name: "workspace" })} />;
			}
		}
	}

	return (
		<WorkspaceScreen
			repositories={workspace.repositories}
			problem={workspace.problem ?? (connection.state === "lost" && connection.replaced ? "Another phone paired with Timber. Come back to this tab to take over again." : null)}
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
