import { beforeEach, describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { type MockSessionStorage, memorySessionStorage } from "../src/mainview/engine/mock-session-storage";
import { PANE_REPORT_MILLISECONDS } from "../src/mainview/store/pane-saves";
import { chipId, chipsOf, sessionsOf } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { type Layout, leaf, leaves, single } from "../src/mainview/tiling/layout";
import { layoutOfSaved, savedPanesOf } from "../src/mainview/tiling/layout-saves";
import { forgetLayout, getLayout, host, isExpanded, layoutFollowing, moveLayout, pinnedOf, renameTabs, restoreLayout, setLayout, splitTab, toggleExpand, togglePin } from "../src/mainview/tiling/layout-state";
import { parseSavedSessions } from "../src/shared/saved-sessions";

const settle = async (rounds = 8) => {
	for (let round = 0; round < rounds; round += 1) await Bun.sleep(0);
};
async function until(check: () => boolean, milliseconds = 1000): Promise<void> {
	const end = Date.now() + milliseconds;
	while (!check() && Date.now() < end) await Bun.sleep(1);
	if (!check()) throw new Error("did not happen in time");
}

const counter = (() => {
	let n = 0;
	return { next: () => `t${++n}` };
})();
const tabsOf = (layout: Layout | undefined) => (layout ? leaves(layout.tree).map(pane => pane.tabs) : []);

beforeEach(() => {
	for (const worktree of ["w", "x", ...sampleRepositories.flatMap(repository => repository.worktrees.map(worktree => worktree.id))]) forgetLayout(worktree);
	host.worktree = null;
});

describe("a layout as it is saved and read back", () => {
	const twoPanes: Layout = { tree: { kind: "split", id: "s", axis: "row", sizes: [0.5, 0.5], children: [leaf("a", ["one", "file:readme"], "file:readme"), leaf("b", ["two"])] }, focus: "b" };

	test("a file or diff tab is left out, and the pane it showed in shows a session", () => {
		const refOf = (tab: string) => (tab.startsWith("file:") ? null : { session: tab });
		expect(savedPanesOf(twoPanes, ["two"], true, refOf)).toEqual({ tree: { axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [{ session: "one" }], active: { session: "one" } }, { tabs: [{ session: "two" }], active: { session: "two" } }] }, pinned: [{ session: "two" }], expanded: true });
	});

	test("a saved session with no chip leaves its pane, and an empty pane closes", () => {
		const restored = layoutOfSaved({ tree: { axis: "column", sizes: [0.5, 0.5], children: [{ tabs: [0], active: 0 }, { tabs: [1, 2], active: 2 }] }, pinned: [1], expanded: true }, index => (index === 0 ? null : `saved-${index}`), counter);
		expect(tabsOf(restored?.layout)).toEqual([["saved-1", "saved-2"]]);
		expect(restored?.pinned).toEqual(["saved-1"]);
		// One pane left: nothing to expand.
		expect(restored?.expanded).toBe(false);
	});
});

describe("a saved layout put back", () => {
	const saved = layoutOfSaved({ tree: { axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [0, 1], active: 1 }, { tabs: [2], active: 2 }] }, pinned: [1], expanded: true }, index => `saved-${index}`, counter)!;

	test("its panes, tab order, pins, and expanded pane come back, following the chips there are", () => {
		restoreLayout("w", saved, ["saved-0", "saved-1", "saved-2", "new"], "saved-2");
		const layout = getLayout("w")!;
		// The pinned tab shows first; a chip the layout did not know joins the focused pane, the shown chip's.
		expect(tabsOf(layout)).toEqual([["saved-1", "saved-0"], ["saved-2", "new"]]);
		expect(leaves(layout.tree).find(pane => pane.id === layout.focus)?.active).toBe("saved-2");
		expect(pinnedOf("w")).toEqual(["saved-1"]);
		host.worktree = "w";
		expect(isExpanded()).toBe(true);
	});

	test("a chip that did not come back leaves its pane, and its empty pane closes", () => {
		restoreLayout("w", saved, ["saved-0", "saved-1"], "saved-0");
		expect(tabsOf(getLayout("w"))).toEqual([["saved-1", "saved-0"]]);
		host.worktree = "w";
		expect(isExpanded()).toBe(false);
	});

	test("a worktree split in this run already keeps its own panes", () => {
		const own: Layout = { tree: { kind: "split", id: "own", axis: "column", sizes: [0.5, 0.5], children: [leaf("p", ["saved-0"]), leaf("q", ["saved-1", "saved-2"])] }, focus: "p" };
		setLayout("w", own);
		restoreLayout("w", saved, ["saved-0", "saved-1", "saved-2"], "saved-0");
		expect(getLayout("w")).toBe(own);
	});

	test("a pinned tab that wakes under a session's id keeps its pin and its place", () => {
		restoreLayout("w", saved, ["saved-0", "saved-1", "saved-2"], "saved-2");
		renameTabs("w", new Map([["saved-1", "session-9"], ["saved-2", "session-8"]]));
		expect(tabsOf(getLayout("w"))).toEqual([["session-9", "saved-0"], ["session-8"]]);
		expect(pinnedOf("w")).toEqual(["session-9"]);
		host.worktree = "w";
		expect(isExpanded()).toBe(true);
	});

	test("a session that sleeps under the id of a stale tab takes that tab's place once, not twice", () => {
		// "saved-1" was closed while its worktree was not shown, so its tab stayed; a session slept since takes its id again.
		setLayout("w", { tree: { kind: "split", id: "s", axis: "row", sizes: [0.5, 0.5], children: [leaf("a", ["saved-1", "x"]), leaf("b", ["live"])] }, focus: "b" });
		renameTabs("w", new Map([["live", "saved-1"]]));
		expect(tabsOf(getLayout("w"))).toEqual([["x"], ["saved-1"]]);
	});

	test("a forgotten worktree starts again in one pane, and a moved one takes its layout along", () => {
		restoreLayout("w", saved, ["saved-0", "saved-1", "saved-2"], "saved-2");
		moveLayout("w", "x");
		expect(getLayout("w")).toBeUndefined();
		expect(tabsOf(getLayout("x"))).toEqual([["saved-1", "saved-0"], ["saved-2"]]);
		expect(pinnedOf("x")).toEqual(["saved-1"]);
		forgetLayout("x");
		expect(getLayout("x")).toBeUndefined();
		expect(pinnedOf("x")).toEqual([]);
		expect(tabsOf(layoutFollowing(getLayout("x"), ["saved-0", "saved-1"], "saved-0"))).toEqual([["saved-0", "saved-1"]]);
	});
});

describe("the layout across a restart", () => {
	const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
	const featureId = sampleRepositories[0]!.worktrees.find(worktree => worktree.path === FEATURE)!.id;

	/** A store whose pane reports run only when `flush` asks, and whose other timers never run. */
	function run(storage: MockSessionStorage) {
		const engine = createMockEngine(sampleRepositories, undefined, { savedSessions: storage });
		const reports: (() => void)[] = [];
		const store = createAppStore(engine, (task, milliseconds) => {
			if (milliseconds === PANE_REPORT_MILLISECONDS) reports.push(task);
			return () => void reports.splice(reports.indexOf(task) >>> 0, 1);
		});
		store.start();
		const flush = async () => {
			await settle();
			for (const task of reports.splice(0)) task();
			await settle();
		};
		return { engine, store, flush };
	}
	const chipIdsOf = (store: ReturnType<typeof run>["store"]) => chipsOf(store.getState(), featureId).map(chipId);

	/** The first run: three shells, the third split out to the right, the first pinned, the right pane expanded; then quit. */
	async function firstRun(storage: MockSessionStorage) {
		const { engine, store, flush } = run(storage);
		await settle();
		store.select(featureId);
		for (let n = 0; n < 3; n += 1) await store.openTerminal({ repository: "/work/timber", worktree: FEATURE, cols: 80, rows: 24 });
		await settle();
		const [one, two, three] = sessionsOf(store.getState(), featureId).map(session => session.id);
		// What the mounted Workspace does with these sessions.
		setLayout(featureId, single("first", [one!, two!, three!], three!));
		host.worktree = featureId;
		splitTab(three!, "right");
		togglePin(one!);
		toggleExpand();
		await flush();
		if (!engine.requestQuit()) await store.confirmQuit();
		host.worktree = null;
		return { one: one!, two: two!, three: three! };
	}

	test("panes, tab order, pins, and the expanded pane are saved, and come back on the next launch", async () => {
		const storage = memorySessionStorage();
		await firstRun(storage);
		const read = parseSavedSessions(storage.read()!);
		expect(read.ok && read.saved.worktrees[featureId]!.panes).toEqual({ tree: { axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [0, 1], active: 1 }, { tabs: [2], active: 2 }] }, pinned: [0], expanded: true });
		// A new window: nothing of the last one's layouts is in memory.
		forgetLayout(featureId);
		const { store } = run(storage);
		await until(() => chipIdsOf(store).length === 3);
		await settle();
		const chips = chipIdsOf(store);
		const layout = getLayout(featureId)!;
		const [left] = leaves(layout.tree);
		expect(tabsOf(layout)).toEqual([[chips[0]!, chips[1]!], [chips[2]!]]);
		expect(left!.tabs[0]).toBe(chips[0]);
		expect(pinnedOf(featureId)).toEqual([chips[0]!]);
		host.worktree = featureId;
		expect(isExpanded()).toBe(true);
	});

	test("a chip that wakes keeps its place and its pin, and the next save writes them again", async () => {
		const storage = memorySessionStorage();
		await firstRun(storage);
		forgetLayout(featureId);
		const { engine, store, flush } = run(storage);
		await until(() => chipIdsOf(store).length === 3);
		await settle();
		const pinned = chipIdsOf(store)[0]!;
		store.showSession(pinned);
		await until(() => sessionsOf(store.getState(), featureId).length >= 1 && !chipIdsOf(store).includes(pinned));
		await settle();
		const woke = sessionsOf(store.getState(), featureId).find(session => session.restored?.index === 0)!.id;
		expect(tabsOf(getLayout(featureId))[0]![0]).toBe(woke);
		expect(pinnedOf(featureId)).toEqual([woke]);
		await flush();
		if (!engine.requestQuit()) await store.confirmQuit();
		const read = parseSavedSessions(storage.read()!);
		expect(read.ok && read.saved.worktrees[featureId]!.panes?.tree).toEqual({ axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [0, 1], active: 1 }, { tabs: [2], active: 2 }] });
		expect(read.ok && read.saved.worktrees[featureId]!.panes?.pinned).toEqual([0]);
	});

	test("snoozing a worktree puts each tab's sleeping chip in its place, so both panes stay", async () => {
		const storage = memorySessionStorage();
		await firstRun(storage);
		forgetLayout(featureId);
		const { store } = run(storage);
		await until(() => chipIdsOf(store).length === 3);
		await store.wakeWorktree(featureId);
		await until(() => sessionsOf(store.getState(), featureId).length === 3);
		await settle();
		const running = sessionsOf(store.getState(), featureId).map(session => session.id);
		expect(tabsOf(getLayout(featureId)).flat().sort()).toEqual([...running].sort());
		await store.snoozeWorktree(featureId);
		await until(() => sessionsOf(store.getState(), featureId).length === 0);
		await settle();
		const chips = chipIdsOf(store);
		expect(chips.length).toBe(3);
		expect(tabsOf(getLayout(featureId))).toEqual([[chips[0]!, chips[1]!], [chips[2]!]]);
		expect(pinnedOf(featureId)).toEqual([chips[0]!]);
	});

	test("with no saved layout the sessions come back in one pane, with no word of it", async () => {
		const storage = memorySessionStorage();
		await firstRun(storage);
		const text = storage.read()!.replace(/,\n\t\t\t"panes": .*\n/, "\n");
		storage.write(text);
		forgetLayout(featureId);
		const { store } = run(storage);
		await until(() => chipIdsOf(store).length === 3);
		await settle();
		expect(getLayout(featureId)).toBeUndefined();
		expect(store.getState().toasts ?? []).toEqual([]);
	});
});
