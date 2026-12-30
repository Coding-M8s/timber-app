import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { describeDiscardDialog, discardFileLabel, runDiscardSteps, unsavedDiscardPath } from "../src/mainview/components/discard-files-dialog-parts";
import { DISCARD_LIST_CHANGED, DISCARD_REST_CHANGED, describePartialDiscard } from "../src/mainview/discard-format";
import { discardBody } from "../src/mainview/components/DiscardFilesDialog";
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
		expect(look.problem).toBeNull();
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

	test("files of different groups have a command each, staged last (issue 1606)", () => {
		const look = describeDiscardDialog({ worktree: "feature", files: [STAGED, UNSTAGED] }, { changes: listing(LISTED), files: {} }, false);
		expect(look.blocked).toBe(false);
		expect(look.area).toBeNull();
		// Its unstaged changes are in the list already.
		expect(look.also).toBeNull();
		expect(look.steps.map(step => step.files)).toEqual([[UNSTAGED], [STAGED]]);
		expect(look.command).toBe("git restore --worktree -- src/rules.ts\ngit restore --staged --worktree --source=HEAD -- src/rules.ts");
	});

	test("a group whose files cannot be discarded blocks the whole discard, with the reason", () => {
		const conflict = change("conflicted", "conflicted", "src/rates.ts");
		const look = describeDiscardDialog({ worktree: "feature", files: [UNSTAGED, conflict] }, { changes: listing([...LISTED, conflict]), files: {} }, false);
		expect(look.blocked).toBe(true);
		expect(look.command).toBe("");
		expect(look.problem).toBe("Only unstaged, staged, and untracked files can be discarded.");
		expect(renderToStaticMarkup(discardBody([UNSTAGED, conflict], look))).toContain("Only unstaged, staged, and untracked files can be discarded.");
	});

	test("the dialog lists each group's files, what happens to them, and once that it cannot be undone", () => {
		const files = [STAGED, UNSTAGED];
		const markup = renderToStaticMarkup(discardBody(files, describeDiscardDialog({ worktree: "feature", files }, { changes: listing(LISTED), files: {} }, false)));
		expect([...markup.matchAll(/<h3[^>]*>(.*?) <span>(\d+)/g)].map(match => `${match[1]} ${match[2]}`)).toEqual(["Unstaged 1", "Staged 1"]);
		expect(markup.split("This cannot be undone.").length).toBe(2);
	});

	test("the steps run in turn, and the first that fails stops the rest", async () => {
		const steps = [{ files: [UNSTAGED] }, { files: [STAGED] }];
		const ran: unknown[] = [];
		expect(await runDiscardSteps(steps, async files => (ran.push(files), { outcome: "written", command: "" }))).toEqual({ discarded: [UNSTAGED, STAGED], failure: null });
		expect(ran).toEqual([[UNSTAGED], [STAGED]]);
		const second = await runDiscardSteps(steps, async files => (files[0] === STAGED ? { outcome: "failed", command: "git restore", message: "fatal: locked" } : { outcome: "written", command: "" }));
		expect(second).toEqual({ discarded: [UNSTAGED], failure: { command: "git restore", diagnostic: "fatal: locked", output: null } });
		const first = await runDiscardSteps(steps, async () => ({ outcome: "refused", message: "Not listed." }));
		expect(first).toEqual({ discarded: [], failure: { command: null, diagnostic: "Not listed.", output: null } });
		expect((await runDiscardSteps(steps, async () => null)).failure?.diagnostic).toBe(DISCARD_LIST_CHANGED);
		expect((await runDiscardSteps(steps, async files => (files[0] === STAGED ? null : { outcome: "written", command: "" }))).failure?.diagnostic).toBe(DISCARD_REST_CHANGED);
	});

	test("a failure says what was and was not discarded, when there was more than one command", () => {
		expect(describePartialDiscard([UNSTAGED], [STAGED])).toBe("Discarded: src/rules.ts (unstaged). Not discarded: src/rules.ts (staged).");
		expect(describePartialDiscard([], [UNSTAGED, STAGED])).toBe("Discarded: nothing. Not discarded: src/rules.ts (unstaged), src/rules.ts (staged).");
		expect(describePartialDiscard([], [UNSTAGED])).toBeNull();
	});

	test("no files at all are treated as unstaged and have no command", () => {
		const look = describeDiscardDialog({ worktree: "feature", files: [] }, { changes: listing(LISTED), files: {} }, false);
		expect(look.area).toBe("unstaged");
		expect(look.blocked).toBe(true);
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
