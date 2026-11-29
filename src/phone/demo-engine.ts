import type { PhoneEngine } from "../shared/phone/methods";

/**
 * The phone page's demo: the mock engine of `bun run dev:web`, on its sample
 * repositories, with a few sample sessions open. It is held in memory only,
 * so no socket is opened and nothing is saved (see docs/phone.md). It is
 * imported when the demo starts, so the page a phone loads from a desktop does
 * not carry it until then.
 *
 * It answers as the whole mock engine, typed as the phone's `PhoneEngine`, so
 * a later phone issue that adds a call to PHONE_METHODS needs no change here:
 * its sample data goes into the mock engine, where the desktop's window uses
 * it too.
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
	return engine;
}
