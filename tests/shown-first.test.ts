import { describe, expect, test } from "bun:test";
import { savePanelChops } from "../src/mainview/chop-saves";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import type { PersonalChop } from "../src/shared/chops";
import type { Engine } from "../src/shared/engine";
import { type Preferences, defaultPreferences } from "../src/shared/preferences";

/**
 * The one rule for preferences shown before they are saved (issue 1575), in
 * the store, for each of the six: chop order, recent chops, side panel order,
 * Changes section order, dialog frames, and zoom. What each one shows is in
 * its own tests.
 */

const TIMBER = "/work/timber";
const WORKTREE = sampleRepositories[0]!.worktrees[1]!.path;
const KEYS = ["chopOrder", "recentChops", "sidePanelOrder", "changesSectionOrder", "dialogFrames", "zoom"] as const;
const FRAME = { left: 40, top: 30, width: 900, height: 600 };
const ORDER = { [TIMBER]: { favorites: ["Lint"], rest: [] } };
const UNREADABLE = "The saved settings could not be read. Open Settings to see why.";

const chop = (name: string): PersonalChop => ({ name, kind: "command", text: "true", description: "", agent: null, repository: null, sound: null });

const settle = async () => {
	for (let round = 0; round < 10; round += 1) await Bun.sleep(0);
};

/** A started store over a mock engine with `parts` in place of its own, with every save the store asked for. */
async function started(parts: Partial<Engine> = {}) {
	const mock = createMockEngine();
	await mock.savePreferences({ chops: [chop("Lint")] });
	const saves: Partial<Preferences>[] = [];
	const engine: Engine = { ...mock, ...parts };
	const store = createAppStore({ ...engine, savePreferences: (change, agents) => {
		saves.push(change);
		return engine.savePreferences(change, agents);
	} }, () => () => {});
	store.start();
	await settle();
	/** Which of the six were saved, in the order asked. */
	const saved = () => saves.flatMap(change => KEYS.filter(key => key in change));
	const toasts = () => store.getState().toasts.map(toast => toast.text);
	return { mock, store, saves, saved, toasts };
}

/** Choose each of the six once, as the window does. */
async function chooseEach({ mock, store }: Awaited<ReturnType<typeof started>>) {
	const chopOrder = await store.saveChopOrder(ORDER);
	await mock.runChop({ repository: TIMBER, worktree: WORKTREE, chop: "Lint", cols: 80, rows: 24 });
	await store.arrangeSidePanel(["bots", "files", "changes", "chops", "workflows"]);
	await store.arrangeChangesSections(["review", "graph", "branches", "stashes", "remotes", "repository"]);
	await store.keepDialogFrame("settings", FRAME);
	await store.changeZoom("in");
	await settle();
	return chopOrder;
}

describe("before the preferences are read", () => {
	test("none of the six saves or says anything, and each saves once they are", async () => {
		let answer!: (preferences: Preferences) => void;
		const run = await started({ loadPreferences: () => new Promise(resolve => { answer = resolve; }) });
		expect((await chooseEach(run)).outcome).toBe("failed");
		await run.store.resetSidePanelOrder();
		await run.store.resetChangesSectionOrder();
		await run.store.changeZoom("reset");
		expect(run.saved()).toEqual([]);
		expect(run.toasts()).toEqual([]);
		answer(defaultPreferences());
		await settle();
		expect((await chooseEach(run)).outcome).toBe("saved");
		expect(run.saved()).toEqual([...KEYS]);
	});

	test("none of the six saves over preferences that could not be read, and each says so once", async () => {
		const run = await started({ loadPreferences: async () => { throw new Error("No answer."); } });
		expect(await chooseEach(run)).toEqual({ outcome: "failed", message: UNREADABLE });
		expect(run.saved()).toEqual([]);
		expect(run.toasts()).toEqual([
			`Could not remember the recent chop. ${UNREADABLE}`,
			`Could not save the order of the side panel's buttons. ${UNREADABLE}`,
			`Could not save the order of the sections. ${UNREADABLE}`,
			`Could not remember the dialog's size and place. ${UNREADABLE}`,
			`Could not save the zoom. ${UNREADABLE}`,
		]);
	});
});

describe("a save that fails", () => {
	test("is told once for each, and the chop order's is left to whoever asked", async () => {
		const run = await started();
		run.mock.failPreferenceSaves("The disk is full.");
		expect(await chooseEach(run)).toEqual({ outcome: "failed", message: "The disk is full." });
		expect(run.saved()).toEqual([...KEYS]);
		expect(run.toasts()).toEqual([
			"Could not remember the recent chop. The disk is full.",
			"Could not save the order of the side panel's buttons. The disk is full.",
			"Could not save the order of the sections. The disk is full.",
			"Could not remember the dialog's size and place. The disk is full.",
			"Could not save the zoom. The disk is full.",
		]);
		expect(run.store.getState().shownFirst).toEqual({});
	});

	test("is told once when saves overlap", async () => {
		const run = await started();
		run.mock.failPreferenceSaves("The disk is full.");
		await Promise.all([run.store.changeZoom("in"), run.store.changeZoom("in")]);
		expect(run.toasts()).toEqual(["Could not save the zoom. The disk is full."]);
	});

	test("is not told when a later one saved the value", async () => {
		let failing = true;
		const mock = createMockEngine();
		const run = await started({ savePreferences: async (change, agents) => {
			if (!failing) return mock.savePreferences(change, agents);
			failing = false;
			return { outcome: "failed", message: "The disk is full." };
		} });
		await Promise.all([run.store.changeZoom("in"), run.store.changeZoom("in")]);
		expect(run.store.getState().preferences.zoom).toBe(1.25);
		expect(run.toasts()).toEqual(["Zoom 125%"]);
	});
});

describe("the zoom", () => {
	test("shows only once saved, also at an end", async () => {
		const run = await started();
		await run.store.savePreferences({ zoom: 2.5 });
		const first = run.store.changeZoom("in");
		const second = run.store.changeZoom("in");
		expect(run.store.getState().preferences.zoom).toBe(2.5);
		expect(run.toasts()).toEqual([]);
		await Promise.all([first, second]);
		expect(run.toasts()).toEqual(["Zoom 300%"]);
	});
});

test("a renamed chop saves with its order in one write", async () => {
	const run = await started();
	await savePanelChops(run.store, [chop("Check")], { [TIMBER]: { favorites: ["Check"], rest: [] } }, [{ repository: TIMBER, from: "Lint", to: "Check" }]);
	expect(run.saves.map(change => Object.keys(change).sort())).toEqual([["chopOrder", "chops", "recentChops"]]);
});
