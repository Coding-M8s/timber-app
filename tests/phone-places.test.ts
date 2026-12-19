import { describe, expect, test } from "bun:test";
import { insteadOfRestored } from "../src/phone/app-parts";
import { foldersRead } from "../src/phone/files-tree";
import { MAX_WORKTREES, type WorktreePlace, blankPlace, createPlaces, openedPart, readPlaces, spotKeeper, worktreeStart, topRef, topsOf, unkeptPlace } from "../src/phone/places";
import { listOf, listReady, openedOf } from "../src/phone/use-files";
import { idleText } from "../src/phone/text-search-state";
import { unreadList } from "../src/phone/files-format";
import type { Repository } from "../src/shared/model";

/** The places over a store in memory, with a clock the test runs by hand. */
function rig(text: string | null = null) {
	const state = { text, desktop: true, hidden: false, writes: 0, waiting: null as (() => void) | null };
	const make = () => createPlaces({
		store: {
			get: () => state.text,
			set: value => {
				state.text = value;
				state.writes += 1;
			},
			clear: () => void (state.text = null),
		},
		hasDesktop: () => state.desktop,
		hidden: () => state.hidden,
		later: write => {
			state.waiting = write;
			return () => void (state.waiting = null);
		},
	});
	return { state, make, places: make() };
}

const DIFF = { area: "unstaged", path: "src/a.ts", previousPath: null } as const;
const place = (part: Partial<WorktreePlace>): WorktreePlace => ({ ...blankPlace(), ...part });
const all = () => true;

describe("what is saved", () => {
	test("nothing saved, broken JSON, and the wrong shapes read as nothing remembered", () => {
		for (const text of [null, "", "{", "null", "7", "[]", "{\"open\":3,\"workspace\":{\"top\":-1},\"worktrees\":{}}", "{\"worktrees\":[3,[],[null,{}]]}"]) {
			expect(readPlaces(text)).toEqual({ open: null, workspace: null, worktrees: new Map() });
		}
	});

	test("a part of a wrong shape is left out and the rest stays", () => {
		const text = JSON.stringify({ open: "w", worktrees: [["w", { tab: "gone", showing: "x", session: 4, file: "a.ts", diff: { area: "no", path: "a" }, compare: "x", folders: ["src", 3], search: 1, folded: ["checks", "x"], spots: { files: { top: 40, row: "src" }, diff: { top: "x" }, x: { top: 1 } } }]] });
		expect(readPlaces(text).worktrees.get("w")).toEqual(place({ file: "a.ts", folders: ["src"], folded: ["checks"], spots: { files: { top: 40 } } }));
	});

	test("what is written reads back, in one write for a burst, and the next page starts from it", () => {
		const { state, places, make } = rig();
		const keeper = places.worktree("w");
		const kept = place({ tab: "changes", showing: "diff", diff: DIFF, compare: "base", folders: ["src"], search: "a", find: { finding: true, mode: "text", wholeWord: true }, folded: ["issue"], spots: { diff: { top: 10, row: "0\u00005", offset: -3 }, session: { top: 4, line: 12 }, "file-text": { top: 30 } } });
		places.setOpen("w");
		places.workspace.set({ top: 90 });
		keeper.change(kept);
		expect(state.writes).toBe(0);
		state.waiting!();
		expect(state.writes).toBe(1);
		const next = make();
		expect(next.open()).toBe("w");
		expect(next.workspace.get()).toEqual({ top: 90 });
		expect(next.worktree("w").now()).toEqual(kept);
		expect(next.worktree("other").now()).toEqual(blankPlace());
	});

	test("a change while the page is out of sight is written at once", () => {
		const { state, places } = rig();
		state.hidden = true;
		places.setOpen("w");
		expect(readPlaces(state.text).open).toBe("w");
		expect(state.waiting).toBeNull();
	});

	test("only the worktrees used last are kept", () => {
		const { state, places } = rig();
		for (let index = 0; index <= MAX_WORKTREES; index += 1) places.worktree(`w${index}`).change({ tab: "files" });
		places.worktree("w1").change({ tab: "changes" });
		places.worktree("new").change({ tab: "files" });
		places.flush();
		const kept = [...readPlaces(state.text).worktrees.keys()];
		expect(kept).toHaveLength(MAX_WORKTREES);
		expect(kept.slice(-2)).toEqual(["w1", "new"]);
		expect(kept).not.toContain("w0");
		expect(kept).not.toContain("w2");
	});

	test("after Disconnect nothing is left, and a screen that goes after it writes nothing back, even with another desktop paired", () => {
		const { state, places } = rig();
		const keeper = places.worktree("w");
		keeper.change({ tab: "files" });
		places.flush();
		expect(state.text).not.toBeNull();
		keeper.change({ tab: "changes" });
		state.desktop = false;
		places.clear();
		expect([state.text, state.waiting]).toEqual([null, null]);
		places.setOpen("w");
		places.flush();
		expect(state.text).toBeNull();
		state.desktop = true;
		keeper.change({ tab: "files" });
		places.setOpen("x");
		places.flush();
		expect(readPlaces(state.text)).toEqual({ open: "x", workspace: null, worktrees: new Map() });
	});
});

test("every tab and view reads back as itself, Chops, Bots, and Workflows too, and a search left open as it was", () => {
	for (const tab of ["sessions", "changes", "files", "chops", "bots", "workflows", "pull-request"] as const) {
		expect(readPlaces(JSON.stringify({ worktrees: [["w", { tab }]] })).worktrees.get("w")?.tab).toBe(tab);
	}
	const find = (value: unknown) => readPlaces(JSON.stringify({ worktrees: [["w", { find: value }]] })).worktrees.get("w")?.find;
	expect(find({ finding: true, mode: "text", wholeWord: true })).toEqual({ finding: true, mode: "text", wholeWord: true });
	expect(find({ finding: "yes", mode: "regex", wholeWord: 1 })).toEqual({ finding: false, mode: "names", wholeWord: false });
	expect(find(undefined)).toEqual(blankPlace().find);
});

describe("a scroll place", () => {
	test("a late write of the file before is dropped, and opening one by a tap starts it without a place", () => {
		const keeper = unkeptPlace();
		const of = (path: string) => spotKeeper(keeper, "file", () => keeper.now().file === path);
		keeper.change(openedPart(keeper.now(), { file: "a" }));
		of("a").set({ top: 50 });
		expect(of("a").get()).toEqual({ top: 50 });
		keeper.change(openedPart(keeper.now(), { file: "b" }));
		expect(of("b").get()).toBeNull();
		of("a").set({ top: 70 });
		expect(of("b").get()).toBeNull();
		of("b").set({ top: 5 });
		of("b").set(null);
		expect(keeper.now().spots).toEqual({});
	});
});

describe("a scroll place kept in the shape of a ref, as the File screen and the Files tab keep theirs", () => {
	test("the File screen's place: null is none, 0 is the top kept, and opening another file starts it without one", () => {
		const keeper = unkeptPlace();
		const top = topRef(spotKeeper(keeper, "file"));
		expect(top.current).toBeNull();
		top.current = 0;
		expect(top.current).toBe(0);
		top.current = 120;
		expect(keeper.now().spots.file).toEqual({ top: 120 });
		keeper.change(openedPart(keeper.now(), { file: "b" }));
		expect(top.current).toBeNull();
		top.current = null;
		expect(keeper.now().spots).toEqual({});
	});

	test("each list of the Files tab has its own, and the top is none kept", () => {
		const keeper = unkeptPlace();
		const tops = topsOf(keeper, { tree: "files", names: "file-names", text: "file-text" });
		expect({ ...tops }).toEqual({ tree: 0, names: 0, text: 0 });
		tops.tree = 300;
		tops.text = 40;
		expect(keeper.now().spots).toEqual({ files: { top: 300 }, "file-text": { top: 40 } });
		tops.text = 0;
		expect(keeper.now().spots).toEqual({ files: { top: 300 } });
		expect(topsOf(keeper, { tree: "files" }).tree).toBe(300);
	});
});

describe("what a worktree's screen starts with", () => {
	test("the app coming back shows exactly what it showed", () => {
		const nothing = { session: null, file: null, diff: null };
		const left = { session: "s", file: "a.ts", diff: DIFF };
		expect(worktreeStart(place({ ...left, tab: "files", showing: "file" }), { restored: true }, all)).toEqual({ ...nothing, tab: "files", file: "a.ts" });
		expect(worktreeStart(place({ ...left, tab: "changes", showing: "diff" }), { restored: true }, all)).toEqual({ ...nothing, tab: "changes", diff: DIFF });
		// A session started from the Branch sheet is over another tab.
		expect(worktreeStart(place({ ...left, tab: "changes", showing: "session" }), { restored: true }, all)).toEqual({ ...nothing, tab: "changes", session: "s" });
		for (const tab of ["sessions", "changes", "files", "chops", "bots", "workflows", "pull-request"] as const) expect(worktreeStart(place({ ...left, tab }), { restored: true }, all)).toEqual({ ...nothing, tab });
	});

	test("going into a worktree again shows its last tab with what was last open there", () => {
		const left = { session: "s", file: "a.ts", diff: DIFF };
		const start = (tab: WorktreePlace["tab"]) => worktreeStart(place({ ...left, tab }), {}, all);
		expect(start("sessions")).toEqual({ tab: "sessions", session: "s", file: null, diff: null });
		expect(start("files")).toEqual({ tab: "files", session: null, file: "a.ts", diff: null });
		expect(start("changes")).toEqual({ tab: "changes", session: null, file: null, diff: DIFF });
		expect(start("pull-request")).toEqual({ tab: "pull-request", session: null, file: null, diff: null });
		expect(start("chops")).toEqual({ tab: "chops", session: null, file: null, diff: null });
		expect(start("bots")).toEqual({ tab: "bots", session: null, file: null, diff: null });
		expect(start("workflows")).toEqual({ tab: "workflows", session: null, file: null, diff: null });
		expect(worktreeStart(blankPlace(), {}, all)).toEqual({ tab: "sessions", session: null, file: null, diff: null });
	});

	test("a remembered session that is gone leaves its tab", () => {
		for (const restored of [true, false]) expect(worktreeStart(place({ session: "s", showing: "session" }), { restored }, () => false)).toEqual({ tab: "sessions", session: null, file: null, diff: null });
	});

	test("a session or a tab asked for by name wins over the place", () => {
		const left = place({ tab: "files", showing: "file", file: "a.ts", session: "s" });
		expect(worktreeStart(left, { session: "other" }, all)).toEqual({ tab: "sessions", session: "other", file: null, diff: null });
		expect(worktreeStart(left, { tab: "pull-request" }, all)).toEqual({ tab: "pull-request", session: null, file: null, diff: null });
		expect(worktreeStart(left, { tab: "sessions" }, all)).toEqual({ tab: "sessions", session: null, file: null, diff: null });
	});
});

describe("the screen the app came back to", () => {
	const repositories = [{ path: "/r", worktrees: [{ id: "w" }] }] as unknown as Repository[];
	const restored = { name: "worktree", id: "w", restored: true };

	test("waits for the list, then stays, or is Workspace when the worktree is gone", () => {
		expect(insteadOfRestored(restored, null, false)).toBeNull();
		expect(insteadOfRestored(restored, repositories, false)).toBeNull();
		expect(insteadOfRestored(restored, [], false)).toEqual({ name: "workspace" });
	});

	test("a tapped notification takes its place while the list is not read; a screen the person opened is left alone", () => {
		expect(insteadOfRestored(restored, null, true)).toEqual({ name: "workspace" });
		expect(insteadOfRestored(restored, repositories, true)).toBeNull();
		expect(insteadOfRestored({ name: "worktree", id: "gone" }, repositories, true)).toBeNull();
		expect(insteadOfRestored({ name: "settings" }, [], false)).toBeNull();
	});
});

test("the Files tree counts as read once every open folder answered, a folder that is gone too", () => {
	const listing = { entries: [], more: 0, reading: false, failure: null };
	const tree = { repository: "/r", worktree: "/w", expanded: ["src"], listings: { "": listing } };
	expect(foldersRead({ ...tree, listings: {} })).toBe(false);
	expect(foldersRead(tree)).toBe(false);
	expect(foldersRead({ ...tree, listings: { "": listing, src: { ...listing, entries: null, failure: "No such folder." } } })).toBe(true);
});

test("the list the Files tab shows counts as read by its own answer: the tree, the files by name, or the text search", () => {
	const tree = { repository: "/r", worktree: "/w", expanded: [], listings: { "": { entries: [], more: 0, reading: false, failure: null } } };
	expect(listOf({ finding: false, mode: "text" })).toBe("tree");
	expect(listOf({ finding: true, mode: "names" })).toBe("names");
	expect(listOf({ finding: true, mode: "text" })).toBe("text");
	expect(listReady("tree", tree, unreadList(), idleText())).toBe(true);
	expect(listReady("names", tree, unreadList(), idleText())).toBe(false);
	expect(listReady("names", tree, { ...unreadList(), files: [] }, idleText())).toBe(true);
	expect(listReady("names", tree, { ...unreadList(), problem: "No." }, idleText())).toBe(true);
	expect(listReady("text", tree, unreadList(), idleText())).toBe(false);
	expect(listReady("text", tree, unreadList(), { ...idleText(), problem: "No." })).toBe(true);
	expect(listReady("text", tree, unreadList(), { ...idleText(), found: { query: "a", wholeWord: false, matches: [], cut: null } })).toBe(true);
});

test("the file open over the Files tab is forgotten on its own only while it is one the app came back to", () => {
	const forget = () => undefined;
	const file = { path: "a.ts", line: null, order: [] };
	expect(openedOf(null, forget)).toEqual({ opened: null, onGone: undefined });
	expect(openedOf({ file, restored: false }, forget)).toEqual({ opened: file, onGone: undefined });
	expect(openedOf({ file, restored: true }, forget)).toEqual({ opened: file, onGone: forget });
});
