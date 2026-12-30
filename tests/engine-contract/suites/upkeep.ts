import { describe, expect, test } from "bun:test";
import { pullsInsteadOfRebase } from "../../../src/shared/fallback-base";
import type { Repository } from "../../../src/shared/model";
import { type EngineFactory, onScene } from "../engines";

/**
 * What a listing marks and forgets, and what a removal leaves (the repository
 * upkeep, src/bun/repository-upkeep.ts). It writes to its scene, so each case
 * builds on the one before, and the removal comes last.
 */
export function upkeepSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: repository upkeep`, () => {
		const { scene, engine, forcePush, removeWorktree } = onScene(factory);

		const forcePushedOn = (repository: Repository | null | undefined) => {
			const sync = repository?.worktrees.find(worktree => worktree.path === scene().linked)?.sync;
			return sync?.kind === "tracking" ? sync.forcePushed : undefined;
		};
		const tagOfLinked = async () => (await engine().listSidebarTags()).worktrees[scene().primary]?.[scene().linked];

		test("a branch whose upstream a fetch found rewritten is marked force-pushed, on the list and read alone", async () => {
			expect(forcePushedOn((await engine().listRepositories())[0])).toBeUndefined();
			await forcePush();
			expect(forcePushedOn((await engine().listRepositories())[0])).toBeDefined();
			expect(forcePushedOn(await engine().loadRepository(scene().primary))).toBeDefined();
		});

		test("the tag of a worktree that is gone is forgotten once the repository is listed again", async () => {
			expect((await engine().setWorktreeTag({ repository: scene().primary, worktree: scene().linked, tag: "review" })).outcome).toBe("saved");
			expect(await tagOfLinked()).toBe("review");
			await removeWorktree();
			await engine().listRepositories();
			expect(await tagOfLinked()).toBeUndefined();
		});

		test("a removed repository leaves the list and is not read again", async () => {
			expect((await engine().removeRepository(scene().primary)).outcome).toBe("removed");
			expect(await engine().listRepositories()).toEqual([]);
			expect(await engine().loadRepository(scene().primary)).toBeNull();
		});
	});

	describe(`${engineName}: Force push with no cached default branch`, () => {
		const { scene, engine, divergeMainWithNoPointer } = onScene(factory);

		const offeredOnMain = async () => {
			const sync = (await engine().listRepositories())[0]!.worktrees.find(worktree => worktree.path === scene().primary)?.sync;
			return sync?.kind === "tracking" && sync.forcePushable === true;
		};

		test("main waits for a fetch, which asks the remote what its default branch is", async () => {
			await divergeMainWithNoPointer("develop");
			expect(await offeredOnMain()).toBe(false);
			expect((await engine().fetchNow(scene().primary)).outcome).toBe("fetched");
			expect(await offeredOnMain()).toBe(true);
			const repository = (await engine().listRepositories())[0]!;
			expect(repository.fallbackBase).toBe("refs/remotes/origin/develop");
			expect(pullsInsteadOfRebase(repository, repository.worktrees.find(worktree => worktree.path === scene().primary)!)).toBe(false);
		});
	});

	describe(`${engineName}: Pull in Rebase's place with no cached default branch`, () => {
		const { scene, engine, divergeMainWithNoPointer } = onScene(factory);

		const onMain = async () => {
			const repository = (await engine().listRepositories())[0]!;
			const primary = repository.worktrees.find(worktree => worktree.path === scene().primary)!;
			return { fallbackBase: repository.fallbackBase, pulls: pullsInsteadOfRebase(repository, primary) };
		};

		test("Rebase stays until a fetch has asked the remote, and then its answer offers Pull", async () => {
			await divergeMainWithNoPointer("main");
			expect(await onMain()).toEqual({ fallbackBase: null, pulls: false });
			expect((await engine().fetchNow(scene().primary)).outcome).toBe("fetched");
			expect(await onMain()).toEqual({ fallbackBase: "refs/remotes/origin/main", pulls: true });
		});
	});
}
