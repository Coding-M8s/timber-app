import { describe, expect, test } from "bun:test";
import { changeFileLabel, changeRowKey, describeChangeRow, describeWorktreeChanges, filesIn } from "../src/mainview/components/changes-list-parts";
import { REFRESHING_CHANGES } from "../src/mainview/changes-format";
import type { ChangesView } from "../src/mainview/store/state";
import type { FileChange } from "../src/shared/file-changes";
import { defaultLayout } from "../src/shared/layout";

const change = (path: string, extra: Partial<FileChange> = {}): FileChange => ({ area: "unstaged", kind: "modified", path, previousPath: null, added: 2, removed: 1, version: "v", ...extra });

const view = (extra: Partial<ChangesView> = {}): ChangesView => ({
	repository: "/work/timber", worktree: "w1", files: [change("src/a.ts")], more: false, compared: "uncommitted", base: null, problem: null, hasCommit: true,
	operation: null, detached: false, writing: false, settledWrites: 0, writeProblem: null, selected: null, diff: null, unchanged: null, ...extra,
});

const place = { writable: true, hasCommit: true, tabStop: null, selected: null, viewed: false };

describe("a group's button", () => {
	test("counts the files it acts on, and names the group", () => {
		expect(filesIn(1, "staged")).toBe("1 file in Staged");
		expect(filesIn(3, "untracked")).toBe("3 files in Untracked");
	});
});

describe("a changed file's row", () => {
	test("its label says the path, kind, origin, group when the kind does not, counts, and viewed", () => {
		expect(changeFileLabel(change("src/a.ts"), false)).toBe("src/a.ts, Modified, Unstaged, 2 lines added, 1 removed");
		expect(changeFileLabel(change("src/b.ts", { kind: "renamed", previousPath: "src/old.ts", added: null, removed: null }), true)).toBe("src/b.ts, Renamed from src/old.ts, Unstaged, viewed");
		expect(changeFileLabel(change("new.txt", { area: "untracked", kind: "untracked", added: null, removed: null }), false)).toBe("new.txt, Untracked");
	});

	test("with Uncommitted it can be staged and discarded, with their keys", () => {
		const row = describeChangeRow(change("src/a.ts"), place);
		expect(row.own?.label).toBe("Stage");
		expect(row.discards).toBe(true);
		expect(row.rowClass).toBe("change-row writable");
		expect(row.keyShortcuts).toBe("Space Delete Shift+F10 ContextMenu");
		expect(row.name).toBe("a.ts");
		expect(row.folder).toBe("src");
	});

	test("with Base it can do neither", () => {
		const row = describeChangeRow(change("src/a.ts", { area: "base" }), { ...place, writable: false });
		expect(row.own).toBeNull();
		expect(row.discards).toBe(false);
		expect(row.rowClass).toBe("change-row");
		expect(row.keyShortcuts).toBeUndefined();
	});

	test("the open file is marked, and only the tab stop takes the keyboard", () => {
		const file = change("src/a.ts");
		const other = change("src/b.ts");
		const open = describeChangeRow(file, { ...place, tabStop: file, selected: file, viewed: true });
		expect(open.fileClass).toBe("change-file selected viewed");
		expect(open.current).toBe("true");
		expect(open.tabIndex).toBe(0);
		const closed = describeChangeRow(file, { ...place, tabStop: other, selected: other });
		expect(closed.fileClass).toBe("change-file");
		expect(closed.current).toBeUndefined();
		expect(closed.tabIndex).toBe(-1);
	});

	test("a renamed file's tooltip says where it came from", () => {
		expect(describeChangeRow(change("src/b.ts", { kind: "renamed", previousPath: "src/old.ts" }), place).title).toBe("src/old.ts → src/b.ts");
		expect(describeChangeRow(change("src/a.ts"), place).title).toBe("src/a.ts");
	});
});

describe("a key on a file", () => {
	const key = (name: string, extra: Partial<Record<"altKey" | "ctrlKey" | "metaKey" | "shiftKey", boolean>> = {}) => ({ key: name, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...extra });
	const both = { own: { action: "stage" as const, label: "Stage" }, discards: true };

	test("Delete asks to discard, and Space stages or unstages", () => {
		expect(changeRowKey(key("Delete"), both)).toBe("discard");
		expect(changeRowKey(key(" "), both)).toBe("index");
		expect(changeRowKey(key("Enter"), both)).toBeNull();
	});

	test("nothing for a file that cannot, or with a modifier held", () => {
		expect(changeRowKey(key("Delete"), { own: null, discards: false })).toBeNull();
		expect(changeRowKey(key(" "), { own: null, discards: true })).toBeNull();
		for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const) expect(changeRowKey(key(" ", { [modifier]: true }), both)).toBeNull();
	});
});

describe("the Changes view of a worktree", () => {
	const state = (changes: ChangesView | null, filter = "") => ({ changes, layout: defaultLayout(), changeFilters: (filter === "" ? {} : { w1: filter }) as Record<string, string> });

	test("before the first read it is reading, with nothing listed", () => {
		const look = describeWorktreeChanges(state(null), { id: "w1" }, false);
		expect(look.view).toBeNull();
		expect(look.files).toBeNull();
		expect(look.countText).toBe("Reading changes");
		expect(look.listing).toBeNull();
		expect(look.totals).toBeNull();
		expect(look.comparedShows).toBe(false);
		expect(look.commitShows).toBe(false);
	});

	test("another worktree's changes are not this one's", () => {
		expect(describeWorktreeChanges(state(view({ worktree: "w2" })), { id: "w1" }, false).view).toBeNull();
	});

	test("the files, their counts, and the commit box", () => {
		const look = describeWorktreeChanges(state(view()), { id: "w1" }, false);
		expect(look.listing).toBe("files");
		expect(look.totals).toEqual({ added: 2, removed: 1 });
		expect(look.countText).toBe("1 unstaged");
		expect(look.comparedShows).toBe(true);
		expect(look.commitShows).toBe(true);
		expect(look.dimmed).toBe("");
		expect(look.refreshNote).toBe("");
		expect(look.more).toBe(false);
	});

	test("a clean worktree, and a filter that matches nothing", () => {
		const clean = describeWorktreeChanges(state(view({ files: [] })), { id: "w1" }, false);
		expect(clean.listing).toBe("clean");
		expect(clean.totals).toBeNull();
		const none = describeWorktreeChanges(state(view(), "zzz"), { id: "w1" }, false);
		expect(none.listing).toBe("no-match");
		expect(none.shownFiles).toEqual([]);
		expect(none.filterResult).toBe('No changed file matches "zzz".');
	});

	test("a refresh over the list dims it and says so, and more files are noted", () => {
		const look = describeWorktreeChanges(state(view({ more: true })), { id: "w1" }, true);
		expect(look.dimmed).toBe(" refreshing");
		expect(look.refreshNote).toBe(REFRESHING_CHANGES);
		expect(look.more).toBe(true);
		expect(look.countText).toBe("1 unstaged, and more");
	});
});
