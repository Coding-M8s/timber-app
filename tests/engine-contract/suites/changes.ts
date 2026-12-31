import { describe, expect, test } from "bun:test";
import type { FileChangeTarget } from "../../../src/shared/file-changes";
import { indexCommand } from "../../../src/shared/index-writes";
import { type StashAction, type StashRef, shownStashCommands } from "../../../src/shared/stash-actions";
import { LAST_COMMIT, planStash, stashLine } from "../../../src/shared/stash-files";
import { type EngineFactory, onScene } from "../engines";
import { fileChangesPart } from "../projections";
import { sceneFingerprint } from "../scene";

/** The Changes view's reads and its index writes: `readFileChanges`, `stageFiles`, and `unstageFiles`. */
export function changesSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: changes`, () => {
		const { scene, engine, readOnly, edit } = onScene(factory);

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

		test("readFileDiff with withUnstaged puts a staged file's unstaged edits in its diff, and marks them, and without it shows what is staged", async () => {
			const { primary, linked } = scene();
			const file: FileChangeTarget = { area: "unstaged", path: "tracked.txt", previousPath: null };
			const staged: FileChangeTarget = { ...file, area: "staged" };
			const diff = async (withUnstaged?: boolean) => {
				const answer = await readOnly(() => engine().readFileDiff({ repository: primary, worktree: linked, compare: "uncommitted", file: staged, ...(withUnstaged === undefined ? {} : { withUnstaged }) }));
				if (answer.outcome !== "read" || answer.diff.kind !== "text") throw new Error(JSON.stringify(answer));
				return { lines: answer.diff.sections.flatMap(section => section.hunks.flatMap(hunk => hunk.lines.map(line => `${line.kind} ${line.text}`))), notStaged: answer.notStaged };
			};
			await engine().stageFiles({ repository: primary, worktree: linked, files: [file], shown: indexCommand("stage", [file], true).args });
			expect(await diff(true)).toEqual({ lines: ["removed one", "added two"], notStaged: undefined });
			await edit(linked, "tracked.txt", "two\nthree\n");
			expect(await diff(true)).toEqual({ lines: ["removed one", "added two", "added three"], notStaged: [2] });
			expect(await diff()).toEqual({ lines: ["removed one", "added two"], notStaged: undefined });
			// As it was for the tests after this one.
			await edit(linked, "tracked.txt", "two\n");
			await engine().unstageFiles({ repository: primary, worktree: linked, files: [staged], shown: indexCommand("unstage", [staged], true).args });
		});

		test("readFileImage answers a picture's bytes by what it holds, and only its outcome for a side that is none", async () => {
			const { primary, linked } = scene();
			const tracked: FileChangeTarget = { area: "unstaged", path: "tracked.txt", previousPath: null };
			const read = (file: FileChangeTarget, side: "before" | "after") => readOnly(() => engine().readFileImage({ repository: primary, worktree: linked, compare: "uncommitted", file, side }));
			// A GIF is one by its opening letters, so a text edit writes one.
			await edit(linked, "new.txt", "GIF89a");
			expect(await read(untracked, "before")).toEqual({ outcome: "absent" });
			expect(await read(untracked, "after")).toEqual({ outcome: "image", type: "gif", bytes: 6, data: btoa("GIF89a") });
			expect(await read(tracked, "before")).toEqual({ outcome: "not-image" });
			expect(await read(tracked, "after")).toEqual({ outcome: "not-image" });
			await edit(linked, "new.txt", "new\n");
		});

		test("stageFiles refuses a command other than the one shown, and writes nothing", async () => {
			const before = sceneFingerprint(scene());
			const result = await engine().stageFiles({ repository: scene().primary, worktree: scene().linked, files: [untracked], shown: ["add", "--", "other.txt"] });
			expect(result.outcome).toBe("refused");
			expect(sceneFingerprint(scene())).toBe(before);
			expect(await read(scene().linked)).toEqual(readAnswer(["unstaged modified tracked.txt", "untracked untracked new.txt"]));
		});

		// Near the end: these take the scene's two changes away and put them back.
		test("stashFiles refuses other commands than the ones shown, then stashes a modified and a new file, which leave the list", async () => {
			const { primary, linked } = scene();
			const before = await readOnly(() => engine().readFileChanges({ repository: primary, worktree: linked, compare: "uncommitted" }));
			if (before.outcome !== "read") throw new Error(before.message);
			const decided = planStash(before.files, stashLine("contract", "feat/x", LAST_COMMIT));
			if (!decided.ok) throw new Error(decided.message);
			const request = { repository: primary, worktree: linked, files: before.files.map(({ area, path, previousPath }) => ({ area, path, previousPath })), message: "contract" };
			expect((await engine().stashFiles({ ...request, shown: [["stash", "store"]] })).outcome).toBe("refused");
			expect((await engine().stashFiles({ ...request, shown: decided.plan.commands.map(command => command.args) })).outcome).toBe("written");
			expect(await read(linked)).toEqual(readAnswer([]));
			const stashes = await engine().readStashes({ repository: primary, worktree: linked });
			expect(stashes.outcome === "read" && stashes.stashes[0]?.message).toBe("On feat/x: contract");
		});

		// The stash the test above made: its tracked change, and its untracked file in a commit of its own (issue 1609).
		test("readStashes names the commit of a stash's untracked files, which readCommitFiles and readCommitFileDiff read", async () => {
			const { primary, linked } = scene();
			const stashes = await engine().readStashes({ repository: primary, worktree: linked });
			if (stashes.outcome !== "read") throw new Error(stashes.message);
			const { hash, untracked } = stashes.stashes[0]!;
			const files = async (commit: string) => {
				const read = await readOnly(() => engine().readCommitFiles({ repository: primary, worktree: linked, commit }));
				return read.outcome === "read" ? read.files.map(file => `${file.kind} ${file.path}`) : read.message;
			};
			expect(await files(hash)).toEqual(["modified tracked.txt"]);
			expect(await files(untracked!)).toEqual(["added new.txt"]);
			const diff = await readOnly(() => engine().readCommitFileDiff({ repository: primary, worktree: linked, commit: untracked!, file: { kind: "added", path: "new.txt", previousPath: null } }));
			expect(diff).toMatchObject({ outcome: "read", diff: { kind: "text" } });
		});

		test("stashAction refuses a stash that is not where it was, applies, pops, and drops", async () => {
			const { primary, linked } = scene();
			const list = async () => {
				const read = await engine().readStashes({ repository: primary, worktree: linked });
				if (read.outcome !== "read") throw new Error(read.message);
				return read.stashes;
			};
			const act = (action: StashAction, stash: StashRef, shown = shownStashCommands(action, stash)) =>
				engine().stashAction({ repository: primary, worktree: linked, action, stash: { index: stash.index, hash: stash.hash }, shown });
			const changed = ["unstaged modified tracked.txt", "untracked untracked new.txt"];
			const first = (await list())[0]!;

			expect((await act("pop", { index: 0, hash: "f".repeat(40) })).outcome).toBe("refused");
			expect((await act("pop", first, [["stash", "pop"]])).outcome).toBe("refused");
			expect(await act("apply", first)).toMatchObject({ outcome: "done", note: null });
			expect(await read(linked)).toEqual(readAnswer(changed));
			expect((await act("apply", first)).outcome).toBe("refused");
			expect((await act("drop", first)).outcome).toBe("done");
			expect(await list()).toEqual([]);

			const before = await engine().readFileChanges({ repository: primary, worktree: linked, compare: "uncommitted" });
			if (before.outcome !== "read") throw new Error(before.message);
			const decided = planStash(before.files, stashLine("again", "feat/x", LAST_COMMIT));
			if (!decided.ok) throw new Error(decided.message);
			await engine().stashFiles({ repository: primary, worktree: linked, files: before.files.map(({ area, path, previousPath }) => ({ area, path, previousPath })), message: "again", shown: decided.plan.commands.map(command => command.args) });
			expect(await act("pop", (await list())[0]!)).toMatchObject({ outcome: "done", note: null });
			expect(await read(linked)).toEqual(readAnswer(changed));
			expect(await list()).toEqual([]);
		});
	});
}
