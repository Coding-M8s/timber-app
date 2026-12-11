import { describe, expect, test } from "bun:test";
import { describeDiscardDialog, discardFileLabel, unsavedDiscardPath } from "../src/mainview/components/discard-files-dialog-parts";
import type { FileView } from "../src/mainview/store/state";
import type { FileChange } from "../src/shared/file-changes";
import { countLines } from "../src/shared/worktree-files";

const change = (area: FileChange["area"], kind: FileChange["kind"], path: string, previousPath: string | null = null): FileChange =>
	({ area, kind, path, previousPath, added: null, removed: null, version: "" });
const fileView = (path: string, draft: string | null): FileView => ({
	id: `doc-${path}`, worktree: "feature", preview: false, repository: "/work/timber", worktreePath: "/work/timber-feature", path, outside: false,
	result: { outcome: "read", path, content: { kind: "text", text: "one\n", lines: countLines("one\n") } },
	mode: "edit", draft, saving: false, saveProblem: null, diskChange: null, goTo: null,
});

const STAGED = change("staged", "modified", "src/rules.ts");
const UNSTAGED = change("unstaged", "modified", "src/rules.ts");
const LISTED = [STAGED, UNSTAGED, change("unstaged", "modified", "src/total.ts")];
const listing = (files: readonly FileChange[] | null, compared: "uncommitted" | "base" = "uncommitted") =>
	({ worktree: "feature", compared, files, hasCommit: true });

describe("what the Discard dialog shows", () => {
	test("files still listed can be discarded, with the command and a note about unstaged changes lost too", () => {
		const look = describeDiscardDialog({ worktree: "feature", files: [STAGED] }, { changes: listing(LISTED), files: {} }, false);
		expect(look.area).toBe("staged");
		expect(look.blocked).toBe(false);
		expect(look.planned.ok).toBe(true);
		expect(look.command).not.toBe("");
		expect(look.also).toBe("src/rules.ts also has unstaged changes. They are lost too.");
		expect(look.unsaved).toBeNull();
	});

	test("files no longer listed, or a list of another worktree or comparison, block the discard", () => {
		const files = [change("unstaged", "modified", "src/gone.ts")];
		expect(describeDiscardDialog({ worktree: "feature", files }, { changes: listing(LISTED), files: {} }, false).blocked).toBe(true);
		expect(describeDiscardDialog({ worktree: "other", files: [UNSTAGED] }, { changes: listing(LISTED), files: {} }, false).blocked).toBe(true);
		const base = describeDiscardDialog({ worktree: "feature", files: [UNSTAGED] }, { changes: listing(LISTED, "base"), files: {} }, false);
		expect(base.blocked).toBe(true);
		expect(base.also).toBeNull();
		expect(describeDiscardDialog({ worktree: "feature", files: [UNSTAGED] }, { changes: null, files: {} }, false).blocked).toBe(true);
	});

	test("a running discard is never blocked, even once the list changed", () => {
		expect(describeDiscardDialog({ worktree: "feature", files: [UNSTAGED] }, { changes: listing([]), files: {} }, true).blocked).toBe(false);
	});

	test("files of different groups have no command and say why", () => {
		const look = describeDiscardDialog({ worktree: "feature", files: [STAGED, UNSTAGED] }, { changes: listing(LISTED), files: {} }, false);
		expect(look.blocked).toBe(true);
		expect(look.command).toBe("");
		expect(look.planned).toEqual({ ok: false, message: "Files of different groups are discarded apart." });
	});

	test("no files at all are treated as unstaged and have no command", () => {
		const look = describeDiscardDialog({ worktree: "feature", files: [] }, { changes: listing(LISTED), files: {} }, false);
		expect(look.area).toBe("unstaged");
		expect(look.planned.ok).toBe(false);
	});

	test("names an open file tab only when it holds unsaved edits the discard touches", () => {
		expect(unsavedDiscardPath([], [UNSTAGED])).toBeNull();
		expect(unsavedDiscardPath([fileView("src/rules.ts", null)], [UNSTAGED])).toBeNull();
		expect(unsavedDiscardPath([fileView("src/rules.ts", "one\n")], [UNSTAGED])).toBeNull();
		expect(unsavedDiscardPath([fileView("src/other.ts", "two\n")], [UNSTAGED])).toBeNull();
		expect(unsavedDiscardPath([fileView("src/other.ts", "two\n"), fileView("src/rules.ts", "two\n")], [UNSTAGED])).toBe("src/rules.ts");
		const rules = fileView("src/rules.ts", "two\n");
		const look = describeDiscardDialog({ worktree: "feature", files: [UNSTAGED] }, { changes: listing(LISTED), files: { [rules.id]: rules } }, false);
		expect(look.unsaved).toBe("src/rules.ts");
	});

	test("a renamed file shows where it came from", () => {
		expect(discardFileLabel(change("staged", "renamed", "src/brackets.ts", "src/bands.ts"))).toBe("src/bands.ts → src/brackets.ts");
		expect(discardFileLabel(UNSTAGED)).toBe("src/rules.ts");
	});
});
