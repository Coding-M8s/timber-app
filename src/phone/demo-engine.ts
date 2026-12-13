import type { Engine } from "../shared/engine";
import type { PhoneEngine, PhonePush, PhoneTerminalSize, PhoneTerminals } from "../shared/phone/methods";

/**
 * The phone page's demo: the mock engine of `bun run dev:web`, on its sample
 * repositories, with a few sample sessions open. It is held in memory only,
 * so no socket is opened and nothing is saved (see docs/phone.md). It is
 * imported when the demo starts, so the page a phone loads from a desktop does
 * not carry it until then.
 *
 * It answers as the whole mock engine, typed as the phone's `PhoneEngine`, so
 * a later phone issue that adds an Engine call to PHONE_METHODS needs no
 * change here: its sample data goes into the mock engine, where the desktop's
 * window uses it too. The calls the bridge answers itself, following a
 * terminal (issue 450), are not the Engine's: `demoTerminals` answers them
 * from the mock engine's own read, output, and sizes.
 */
export async function createDemoEngine(): Promise<PhoneEngine> {
	const { createMockEngine, sampleRepositories } = await import("../mainview/engine/mock");
	const engine = createMockEngine(sampleRepositories);
	const timber = sampleRepositories.find(repository => repository.name === "timber");
	const worktree = timber?.worktrees.find(each => !each.primary);
	if (!timber || !worktree) throw new Error("The sample repositories have no linked worktree of timber to open sessions in.");
	const where = (path: string) => ({ repository: timber.path, worktree: path, cols: 80, rows: 24 });
	const agent = await engine.openTerminal({ ...where(worktree.path), agent: "Claude Code" });
	const shell = await engine.openTerminal(where(worktree.path));
	if (agent.outcome !== "opened" || shell.outcome !== "opened") throw new Error("The demo could not open its sample sessions.");
	await engine.renameTerminal(shell.session.id, "zsh");
	// The mock's own calls, taken before the demo's `widenTerminal` replaces the mock's on the same object.
	const { readTerminal, terminalSize, widenTerminal } = engine;
	return Object.assign(engine, demoTerminals({ readTerminal, terminalSize, widenTerminal }), demoPush());
}

/**
 * Following a terminal in the demo, as the bridge answers it: the snapshot from `readTerminal` with the size the
 * session has, then every part the mock engine prints. A phone turned sideways lends columns with `widenTerminal`,
 * and the listeners of `onTerminalSize` hear the size that gives.
 */
export function demoTerminals(
	engine: Pick<Engine, "readTerminal"> & {
		terminalSize(id: string): { cols: number; rows: number } | null;
		widenTerminal(id: string, cols: number | null): void;
	},
): PhoneTerminals {
	const listeners = new Set<(size: PhoneTerminalSize) => void>();
	return {
		async subscribeTerminal(id) {
			const snapshot = await engine.readTerminal(id);
			const size = engine.terminalSize(id);
			if (snapshot === null || size === null) return { outcome: "gone" };
			return { outcome: "subscribed", data: snapshot.data, seq: snapshot.seq, cols: size.cols, rows: size.rows };
		},
		unsubscribeTerminal: () => undefined,
		seeTerminal: () => undefined,
		widenTerminal(id, cols) {
			const before = engine.terminalSize(id);
			engine.widenTerminal(id, cols);
			const after = engine.terminalSize(id);
			if (after === null || (before !== null && before.cols === after.cols && before.rows === after.rows)) return;
			for (const listener of [...listeners]) listener({ id, ...after });
		},
		onTerminalSize(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		onShownAsked: () => () => undefined,
		answerShown: () => undefined,
	};
}

/** The demo sends no notifications: the desktop's switch reads off, and turning one on says why not. */
export function demoPush(): PhonePush {
	return {
		readPush: async () => ({ key: "", enabled: false, subscribed: false, held: null }),
		setPush: () => Promise.reject(new Error("The demo sends no notifications.")),
		onNoticeCleared: () => () => undefined,
	};
}
