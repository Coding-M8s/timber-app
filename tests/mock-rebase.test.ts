import { describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import { rebaseBaseOf } from "../src/mainview/engine/mock-rebase";

describe("rebaseBaseOf", () => {
	test("the saved base is the local main branch", () => {
		expect(rebaseBaseOf(null)).toBe("refs/heads/main");
	});

	test("a full commit hash stays a hash, in lowercase", () => {
		expect(rebaseBaseOf("ABCDEF0123456789ABCDEF0123456789ABCDEF01")).toBe("abcdef0123456789abcdef0123456789abcdef01");
	});

	test("a ref stays as it is", () => {
		expect(rebaseBaseOf("refs/heads/develop")).toBe("refs/heads/develop");
	});

	test("a branch with a remote is named under refs/remotes", () => {
		expect(rebaseBaseOf("fork/main")).toBe("refs/remotes/fork/main");
	});

	test("a branch without a remote is named under origin", () => {
		expect(rebaseBaseOf("main")).toBe("refs/remotes/origin/main");
	});
});

describe("the mock engine acting out timber rebase --resolve (issue 718)", () => {
	const TIMBER = "/work/timber";
	const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";

	async function paused() {
		const samples = structuredClone(sampleRepositories);
		for (const worktree of samples[0]!.worktrees) if (worktree.path === FEATURE) worktree.changes = { kind: "known", modified: [], untracked: [] };
		const engine = createMockEngine(samples, sampleTimberStatuses.ready);
		engine.endRebaseResults("conflicts");
		expect(await engine.rebaseWorktree({ repository: TIMBER, worktree: FEATURE, onto: null })).toMatchObject({ outcome: "conflicts" });
		return engine;
	}

	test("opens a Timber session in the worktree, and Timber's recovery backup of it is listed after", async () => {
		const engine = await paused();
		const before = await engine.readBackups(TIMBER);
		const result = await engine.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, timberRebaseResolve: { note: "keep both" } });
		expect(result).toMatchObject({ outcome: "opened", session: { kind: "timber", name: "Resolve", command: `${sampleTimberStatuses.ready.path} rebase --resolve '--resolve-note=keep both' -- ${FEATURE}` } });
		const after = await engine.readBackups(TIMBER);
		if (before.state !== "listed" || after.state !== "listed") throw new Error("expected listed backups");
		expect(after.backups.length).toBe(before.backups.length + 1);
		expect(after.backups.at(-1)).toMatchObject({ worktreePath: FEATURE, branch: "feat/github-issue-lookup", protection: { protected: true } });
	});

	test("starts nothing where no rebase is paused, as Timber would start a new one there", async () => {
		const engine = await paused();
		engine.endRebaseResults("rebased");
		await engine.rebaseWorktree({ repository: TIMBER, worktree: FEATURE, onto: null });
		expect(await engine.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, timberRebaseResolve: {} })).toMatchObject({ outcome: "failed" });
	});
});
