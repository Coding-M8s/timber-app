import { describe, expect, test } from "bun:test";
import type { FileChangeTarget } from "../../../src/shared/file-changes";
import { indexCommand } from "../../../src/shared/index-writes";
import { type EngineFactory, onScene } from "../engines";
import { fileChangesPart } from "../projections";
import { sceneFingerprint } from "../scene";

/** The Changes view's reads and its index writes: `readFileChanges`, `stageFiles`, and `unstageFiles`. */
export function changesSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: changes`, () => {
		const { scene, engine, readOnly } = onScene(factory);

		const read = async (worktree: string, repository = scene().primary) =>
			fileChangesPart(await readOnly(() => engine().readFileChanges({ repository, worktree, compare: "uncommitted" })));
		const readAnswer = (files: string[]) => ({ outcome: "read" as const, files, more: false, compared: "uncommitted" as const, hasCommit: true, operation: null, detached: false });
		const untracked: FileChangeTarget = { area: "untracked", path: "new.txt", previousPath: null };

		test("readFileChanges lists a modified file as unstaged and a new one as untracked", async () => {
			expect(await read(scene().linked)).toEqual(readAnswer(["unstaged modified tracked.txt", "untracked untracked new.txt"]));
		});

		test("readFileChanges of a clean worktree lists nothing", async () => {
			expect(await read(scene().primary)).toEqual(readAnswer([]));
		});

		test("readFileChanges of a repository not in the list is not-listed", async () => {
			expect(await read(scene().unlisted, scene().unlisted)).toEqual({ outcome: "not-listed" });
		});

		test("stageFiles stages an untracked file as added, and unstageFiles makes it untracked again", async () => {
			const { primary, linked } = scene();
			const staged = await engine().stageFiles({ repository: primary, worktree: linked, files: [untracked], shown: indexCommand("stage", [untracked], true).args });
			expect(staged.outcome).toBe("written");
			expect(await read(linked)).toEqual(readAnswer(["staged added new.txt", "unstaged modified tracked.txt"]));

			const added: FileChangeTarget = { area: "staged", path: "new.txt", previousPath: null };
			const unstaged = await engine().unstageFiles({ repository: primary, worktree: linked, files: [added], shown: indexCommand("unstage", [added], true).args });
			expect(unstaged.outcome).toBe("written");
			expect(await read(linked)).toEqual(readAnswer(["unstaged modified tracked.txt", "untracked untracked new.txt"]));
		});

		test("stageFiles refuses a command other than the one shown, and writes nothing", async () => {
			const before = sceneFingerprint(scene());
			const result = await engine().stageFiles({ repository: scene().primary, worktree: scene().linked, files: [untracked], shown: ["add", "--", "other.txt"] });
			expect(result.outcome).toBe("refused");
			expect(sceneFingerprint(scene())).toBe(before);
			expect(await read(scene().linked)).toEqual(readAnswer(["unstaged modified tracked.txt", "untracked untracked new.txt"]));
		});
	});
}
