import { afterEach, describe, expect, test } from "bun:test";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { createDocTabs, type DocMap, type DocRequest } from "../src/mainview/store/doc-tabs";
import { newFileView } from "../src/mainview/store/open-file";
import { type AppState, type CommitDiffTab, type DiffTab, type FileView, initialState } from "../src/mainview/store/state";
import { host } from "../src/mainview/tiling/layout-state";

/**
 * The one rule for which tab shows a document (issue 1401), for each kind of
 * tab: the one that shows it already, else the one stepped into, else the
 * preview tab, else a new one.
 */

const WORKTREE = sampleRepositories[0]!.worktrees[1]!;
const MAPS: readonly DocMap[] = ["files", "diffs", "commitDiffs"];

/** A tab of each kind that shows the document `name`. */
const TAB: { [Map in DocMap]: (id: string, preview: boolean, name: string) => AppState[Map][string] } = {
	files: (id, preview, name): FileView => newFileView({ id, worktree: WORKTREE.id, preview, repository: sampleRepositories[0]!.path, worktreePath: WORKTREE.path, path: name, wanted: name, outside: false, place: null }),
	diffs: (id, preview, name): DiffTab => ({ id, worktree: WORKTREE.id, preview, file: { area: "unstaged", path: name, previousPath: null } }),
	commitDiffs: (id, preview, name): CommitDiffTab => {
		const file = { kind: "modified" as const, path: name, previousPath: null, added: 1, removed: 0, binary: false };
		return { id, worktree: WORKTREE.id, preview, commit: { hash: "a".repeat(40), subject: "Change" }, files: [file], file, diff: null };
	},
};

const nameOf = (tab: FileView | DiffTab | CommitDiffTab) => ("file" in tab ? tab.file.path : tab.path);

function setup(preferences: Partial<AppState["preferences"]> = {}) {
	let state: AppState = { ...initialState, repositories: sampleRepositories, preferences: { ...initialState.preferences, ...preferences } };
	const docs = createDocTabs(() => state);
	const apply = (patch: Partial<AppState> | null) => {
		if (patch) state = { ...state, ...patch };
	};
	/** Show `name` in a tab of `map`, and answer the tab's id. */
	function open<Map extends DocMap>(map: Map, name: string, { sticky = false, into }: { sticky?: boolean; into?: string } = {}): string {
		const request: DocRequest<Map> = {
			worktree: WORKTREE.id,
			same: tab => nameOf(tab) === name,
			sticky,
			into,
			tab: ({ id, preview }) => TAB[map](id, preview, name),
		};
		const { id, patch } = docs.showing(map, request);
		apply(patch);
		return id;
	}
	/** The tabs of `map` as `name` or `name (preview)`, in the map's order. */
	const tabs = (map: DocMap) => Object.values(state[map]).map(tab => `${nameOf(tab)}${tab.preview ? " (preview)" : ""}`);
	return { docs, open, tabs, apply, state: () => state };
}

afterEach(() => {
	host.keep = null;
	host.worktree = null;
});

describe.each(MAPS)("the tab rule for %s", map => {
	const others = MAPS.filter(other => other !== map);

	test("a single click opens a preview tab, shows it, and the next one replaces it", () => {
		const { open, tabs, state } = setup();
		const id = open(map, "a");
		expect(tabs(map)).toEqual(["a (preview)"]);
		expect(state()).toMatchObject({ tab: "workspace", selection: { worktree: WORKTREE.id }, shownDocs: { [WORKTREE.id]: id } });
		expect(open(map, "b")).toBe(id);
		expect(tabs(map)).toEqual(["b (preview)"]);
	});

	test.each(others)("a preview tab of %s is replaced too, and the id is in one map only", other => {
		const { open, state } = setup();
		const id = open(other, "a");
		expect(open(map, "b")).toBe(id);
		expect(MAPS.filter(candidate => id in state()[candidate])).toEqual([map]);
	});

	test("a double click opens a kept tab, and keeps the preview that shows the document", () => {
		const { open, tabs } = setup();
		open(map, "a", { sticky: true });
		open(map, "b");
		expect(tabs(map)).toEqual(["a", "b (preview)"]);
		open(map, "b", { sticky: true });
		expect(tabs(map)).toEqual(["a", "b"]);
	});

	test("with Always open a new tab, each document keeps a tab", () => {
		const { open, tabs } = setup({ fileOpensIn: "tab" });
		open(map, "a");
		open(map, "b");
		expect(tabs(map)).toEqual(["a", "b"]);
	});

	test("a document open already shows its tab, which stays kept", () => {
		const { open, tabs, state } = setup();
		const first = open(map, "a", { sticky: true });
		open(map, "b");
		expect(open(map, "a")).toBe(first);
		expect(tabs(map)).toEqual(["a", "b (preview)"]);
		expect(state().shownDocs[WORKTREE.id]).toBe(first);
	});

	test("a step moves the tab it names, kept or preview as it was, in its place", () => {
		const { open, tabs, state } = setup({ fileOpensIn: "tab" });
		const first = open(map, "a");
		open(map, "b");
		expect(open(map, "c", { into: first })).toBe(first);
		expect(tabs(map)).toEqual(["c", "b"]);
		expect(Object.keys(state()[map])[0]).toBe(first);
	});

	test("a step into a preview tab leaves it a preview, whatever the setting", () => {
		const { docs, apply, open, tabs } = setup();
		const id = open(map, "a");
		apply({ preferences: { ...initialState.preferences, fileOpensIn: "tab" } });
		expect(open(map, "b", { into: id })).toBe(id);
		expect(tabs(map)).toEqual(["b (preview)"]);
		expect(docs.kept(id)).not.toBeNull();
	});

	test("the tab open on the document wins over the one stepped into", () => {
		const { open, tabs } = setup();
		const first = open(map, "a", { sticky: true });
		const second = open(map, "b", { sticky: true });
		expect(open(map, "a", { into: second })).toBe(first);
		expect(tabs(map)).toEqual(["a", "b"]);
	});

	test("a step into a tab that is gone follows the rule", () => {
		const { open, tabs } = setup();
		const id = open(map, "a");
		expect(open(map, "b", { into: "doc-99" })).toBe(id);
		expect(tabs(map)).toEqual(["b (preview)"]);
	});

	test("a tab built unchanged changes no map", () => {
		const { docs, open } = setup();
		const id = open(map, "a");
		const { patch } = docs.showing(map, { worktree: WORKTREE.id, same: tab => nameOf(tab) === "a", sticky: false, tab: (_place, shown) => shown! });
		expect(Object.keys(patch).filter(key => (MAPS as readonly string[]).includes(key))).toEqual([]);
		expect(patch.shownDocs).toEqual({ [WORKTREE.id]: id });
	});

	test("keeping a preview tab makes it a normal one, once", () => {
		const { docs, apply, open, tabs } = setup();
		const id = open(map, "a");
		apply(docs.kept(id));
		expect(tabs(map)).toEqual(["a"]);
		expect(docs.kept(id)).toBeNull();
	});

	test("closing takes the tab away, and nothing shows when none is left", () => {
		const { docs, apply, open, state } = setup();
		const id = open(map, "a");
		apply(docs.closed(id));
		expect(state()[map]).toEqual({});
		expect(state().shownDocs).toEqual({});
	});
});

test("a preview with unsaved edits is never replaced", () => {
	const { apply, open, tabs, state } = setup();
	const id = open("files", "a");
	apply({ files: { [id]: { ...state().files[id]!, result: { outcome: "read", content: { kind: "text", text: "a\n" } } as FileView["result"], draft: "edited\n" } } });
	expect(open("diffs", "b")).not.toBe(id);
	expect(tabs("files")).toEqual(["a (preview)"]);
});

test("new ids count up, shared by all three kinds", () => {
	const { docs, open } = setup({ fileOpensIn: "tab" });
	expect([open("files", "a"), open("diffs", "b"), docs.newId(), open("commitDiffs", "c")]).toEqual(["doc-1", "doc-2", "doc-3", "doc-4"]);
});
