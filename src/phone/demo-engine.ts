import type { Engine } from "../shared/engine";
import type { PhoneEngine, PhonePush, PhoneTerminals } from "../shared/phone/methods";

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
	return Object.assign(engine, demoTerminals(engine), demoPush());
}

/**
 * Following a terminal in the demo, as the bridge answers it: the snapshot from `readTerminal` with the size the
 * session was given, then every part the mock engine prints. Nothing in the demo changes a size.
 */
export function demoTerminals(engine: Pick<Engine, "readTerminal"> & { terminalSize(id: string): { cols: number; rows: number } | null }): PhoneTerminals {
	return {
		async subscribeTerminal(id) {
			const snapshot = await engine.readTerminal(id);
			const size = engine.terminalSize(id);
			if (snapshot === null || size === null) return { outcome: "gone" };
			return { outcome: "subscribed", data: snapshot.data, seq: snapshot.seq, cols: size.cols, rows: size.rows };
		},
		unsubscribeTerminal: () => undefined,
		onTerminalSize: () => () => undefined,
	};
}

/** The demo sends no notifications: the desktop's switch reads off, and turning one on says why not. */
export function demoPush(): PhonePush {
	return {
		readPush: async () => ({ key: "", enabled: false, subscribed: false }),
		setPush: () => Promise.reject(new Error("The demo sends no notifications.")),
	};
}
