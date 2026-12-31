import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { CHANGES_SECTIONS, changesSectionEntries, changesSectionShown, shownChangesSections } from "../src/mainview/changes-sections-format";
import { reviewButtonLabel } from "../src/mainview/changes-panel-format";
import { sectionMenuEntries, sectionPanelItems } from "../src/mainview/components/ChangesSectionMenu";
import { PanelMenuEntry } from "../src/mainview/components/SidePanelStates";
import { WorktreeMenuView } from "../src/mainview/components/WorktreeMenu";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { settingsSearch } from "../src/mainview/settings-search-format";
import { createAppStore } from "../src/mainview/store/store";
import { CHANGES_SECTION_ORDER, OWN_SECTION_ORDER } from "../src/shared/changes-sections";
import { readLayout, sectionFolded } from "../src/shared/layout";
import { reorderShown } from "../src/shared/own-order";
import { defaultPreferences, readPreferences } from "../src/shared/preferences";

/**
 * Showing and hiding the five sections at the foot of the Changes view
 * (issues 1110 and 1215), without a window: the list both menus draw, the
 * choice in the store, and what the view and the menus draw for each choice.
 * The mouse, the keyboard, and the room the files take are in
 * ./changes-sections-browser.test.ts, and a restart in ./preferences.test.ts.
 */

const FEATURE = sampleRepositories[0]!.worktrees[1]!;

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};

async function started() {
	const engine = createMockEngine();
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	store.showSidePanel("changes");
	return { engine, store };
}

type Store = Awaited<ReturnType<typeof started>>["store"];

const draw = (store: Store) => renderToStaticMarkup(<App store={store} />);
/** The headings at the foot, top to bottom. */
const heads = (markup: string) => [...markup.matchAll(/data-section-head="(\w+)"/g)].map(match => match[1]);
/** The sections whose heading says they are open. */
const opened = (markup: string) => [...markup.matchAll(/data-section-head="(\w+)"><h3[^>]*><button[^>]* aria-expanded="true"/g)].map(match => match[1]);
const ALL_HIDDEN = { changesGraph: false, changesBranches: false, changesStashes: false, changesRemotes: false, changesReview: false };

const saved = (change: Partial<ReturnType<typeof defaultPreferences>> = {}) => {
	const preferences = { ...defaultPreferences(), ...change };
	return { preferences, preferencesAtStart: preferences, shownFirst: {} };
};

describe("the list of sections", () => {
	test("all five are checked by default, in the view's order, and a hidden one is not", () => {
		const entries = changesSectionEntries(saved(), 0);
		expect(entries.map(entry => entry.label)).toEqual(["Graph", "Branches", "Stashes", "Remotes", "Review"]);
		expect(entries.map(entry => entry.id)).toEqual([...CHANGES_SECTION_ORDER]);
		expect(entries.every(entry => entry.checked)).toBe(true);
		for (const id of CHANGES_SECTION_ORDER) {
			const hidden = changesSectionEntries(saved({ [CHANGES_SECTIONS[id].preference]: false }), 0).filter(entry => !entry.checked);
			expect(hidden.map(entry => entry.id)).toEqual([id]);
		}
	});

	test("only a hidden Review with notes says how many there are", () => {
		const counts = (change: Parameters<typeof saved>[0], notes: number) => changesSectionEntries(saved(change), notes).filter(entry => entry.count !== undefined);
		expect(counts({}, 2)).toEqual([]);
		expect(counts({ changesReview: false }, 0)).toEqual([]);
		expect(counts(ALL_HIDDEN, 2)).toEqual([{ id: "review", label: "Review", checked: false, count: { count: 2, spoken: "2 review notes" } }]);
	});

	test("nothing shows until the saved choice was read, so a hidden graph never reads as the app starts", () => {
		expect(changesSectionShown({ ...saved(), preferencesAtStart: null }, "graph")).toBe(false);
		expect(changesSectionShown(saved(), "graph")).toBe(true);
	});
});

describe("the person's own order (issue 1216)", () => {
	const MOVED = ["review", "graph", "branches", "stashes", "remotes"] as const;

	test("a saved order leaves out what the app does not know and repeats, and what it does not name goes at the end", () => {
		expect(OWN_SECTION_ORDER.salvage(["later", "review", "graph", "review", null])).toEqual(["review", "graph"]);
		expect(OWN_SECTION_ORDER.full(["review", "graph"])).toEqual([...MOVED]);
		expect(OWN_SECTION_ORDER.full([])).toEqual([...CHANGES_SECTION_ORDER]);
		expect(OWN_SECTION_ORDER.read(["review", "later"])).toBeUndefined();
	});

	test("what was saved for the Repository section, since removed, still loads, and the others keep their places (issue 1622)", () => {
		const preferences = readPreferences({ changesSectionOrder: ["review", "repository", "remotes", "graph"], changesRepository: false, changesStashes: false });
		expect(preferences.changesSectionOrder).toEqual(["review", "remotes", "graph"]);
		expect(preferences).toEqual({ ...defaultPreferences(), changesSectionOrder: ["review", "remotes", "graph"], changesStashes: false });
		expect(readLayout({ foldedSections: { repository: false, branches: false } }).foldedSections).toEqual({ branches: false });
	});

	test("a hidden section keeps its place while the others move around it", () => {
		expect(reorderShown(CHANGES_SECTION_ORDER, ["review", "graph", "stashes", "remotes"])).toEqual(["review", "branches", "graph", "stashes", "remotes"]);
	});

	test("the view and the menus follow it, a hidden section stays in the menus at its place, and it comes back there", async () => {
		const { store } = await started();
		await store.arrangeChangesSections(MOVED);
		await store.setChangesSectionShown("branches", false);
		const labels = () => sectionPanelItems(store, 0, () => {}).map(item => item.label);
		expect(heads(draw(store))).toEqual(MOVED.filter(section => section !== "branches"));
		expect(labels()).toEqual(["Review", "Graph", "Branches", "Stashes", "Remotes", "Reset order"]);
		await store.arrangeChangesSections(["graph", "review", "stashes", "remotes"]);
		await store.setChangesSectionShown("branches", true);
		expect(heads(draw(store))).toEqual(["graph", "review", "branches", "stashes", "remotes"]);
	});

	test("shows at once in every worktree, is saved, and a restarted app has it", async () => {
		const { engine, store } = await started();
		const saving = store.arrangeChangesSections(MOVED);
		expect(shownChangesSections(store.getState())).toEqual([...MOVED]);
		await saving;
		expect(store.getState().shownFirst.changesSectionOrder).toBeUndefined();
		store.select(sampleRepositories[0]!.worktrees[0]!.id);
		expect(heads(draw(store))).toEqual([...MOVED]);
		const restarted = createAppStore(engine, () => () => {});
		restarted.start();
		await settle();
		expect(shownChangesSections(restarted.getState())).toEqual([...MOVED]);
	});

	test("moves made before the first was saved add up", async () => {
		const { store } = await started();
		await Promise.all([store.arrangeChangesSections(MOVED), store.arrangeChangesSections(["graph", ...MOVED.filter(section => section !== "graph")])]);
		expect(store.getState().preferences.changesSectionOrder).toEqual(["graph", "review", "branches", "stashes", "remotes"]);
	});

	test("Reset order can act only when there is one, comes after a line, and brings the default back", async () => {
		const { store } = await started();
		const items = () => sectionPanelItems(store, 0, () => void store.resetChangesSectionOrder());
		expect(items().at(-1)).toMatchObject({ label: "Reset order", unavailable: "The sections are in their default order." });
		await store.arrangeChangesSections(MOVED);
		expect(items().filter(item => item.separatorAfter).map(item => item.label)).toEqual(["Remotes"]);
		expect(items().at(-1)!.unavailable).toBeNull();
		items().at(-1)!.onSelect();
		await settle();
		expect(store.getState().preferences.changesSectionOrder).toEqual([]);
		expect(heads(draw(store))).toEqual([...CHANGES_SECTION_ORDER]);
	});

	test("an order that was not saved goes back, and a toast says why", async () => {
		const { engine, store } = await started();
		engine.failPreferenceSaves("The disk is full.");
		await store.arrangeChangesSections(MOVED);
		expect(shownChangesSections(store.getState())).toEqual([...CHANGES_SECTION_ORDER]);
		expect(store.getState().toasts.at(-1)?.text).toBe("Could not save the order of the sections. The disk is full.");
	});
});

describe("the choice in the store", () => {
	test("each section is saved by itself, and two chosen one after the other both hold", async () => {
		const { engine, store } = await started();
		await Promise.all([store.setChangesSectionShown("graph", false), store.setChangesSectionShown("review", false)]);
		expect(store.getState().preferences).toMatchObject({ changesGraph: false, changesReview: false });
		expect(await engine.loadPreferences()).toMatchObject({ changesGraph: false, changesReview: false });
	});

	test("a choice that was not saved changes nothing and says so", async () => {
		const { engine, store } = await started();
		engine.failPreferenceSaves("The disk is full.");
		await store.setChangesSectionShown("review", false);
		expect(store.getState().preferences.changesReview).toBe(true);
		expect(store.getState().toasts.at(-1)?.text).toBe("Could not hide Review. The disk is full.");
	});

	test("the ⋯ menu's entries follow the choice as it is when chosen, there and back", async () => {
		const { store } = await started();
		for (const checked of [true, false, true]) {
			const [graph] = sectionPanelItems(store, 0, () => {});
			expect(graph).toMatchObject({ label: "Graph", checked });
			graph!.onSelect();
			await settle();
		}
		expect(store.getState().preferences.changesGraph).toBe(false);
	});

	test("a branch of Branches unfolds the graph and keeps it open, and shows a hidden one again, also on the branch it read last", async () => {
		const { engine, store } = await started();
		store.setSectionFolded("graph", true);
		store.showBranchInGraph(FEATURE.id, "spare");
		await settle();
		expect(store.getState().graphChoices[FEATURE.id]).toEqual({ scope: "ref", ref: "spare" });
		expect(sectionFolded(store.getState().layout, "graph")).toBe(false);
		expect((await engine.loadLayout()).foldedSections).toEqual({ graph: false });
		store.setSectionFolded("graph", true);
		await store.setChangesSectionShown("graph", false);
		store.showBranchInGraph(FEATURE.id, "spare");
		await settle();
		expect(store.getState().preferences.changesGraph).toBe(true);
		expect(sectionFolded(store.getState().layout, "graph")).toBe(false);
	});

	test("hiding the graph leaves its fold as it was, for when it shows again", async () => {
		const { engine, store } = await started();
		store.setSectionFolded("graph", true);
		await store.setChangesSectionShown("graph", false);
		await store.setChangesSectionShown("graph", true);
		expect(sectionFolded(store.getState().layout, "graph")).toBe(true);
		expect((await engine.loadLayout()).foldedSections).toEqual({ graph: true });
	});
});

describe("the Changes view, drawn", () => {
	test("on a first start all five show, Graph and Review open and the three between them folded, and those read nothing", async () => {
		const { engine, store } = await started();
		const markup = draw(store);
		expect(heads(markup)).toEqual([...CHANGES_SECTION_ORDER]);
		expect(opened(markup)).toEqual(["graph", "review"]);
		expect(engine.factsRequests()).toEqual([]);
	});

	test("its foot holds what is not hidden, each by its own choice, and goes with the last of it", async () => {
		const { store } = await started();
		await store.savePreferences(ALL_HIDDEN);
		expect(draw(store)).not.toContain('class="side-panel-footer"');
		for (const section of CHANGES_SECTION_ORDER) {
			await store.setChangesSectionShown(section, true);
			expect(heads(draw(store))).toEqual([section]);
			await store.setChangesSectionShown(section, false);
		}
	});

	test("the menu entries are checkboxes that say whether they are on, and how many notes a hidden Review holds", () => {
		const entries = changesSectionEntries(saved({ changesReview: false }), 3);
		const panel = renderToStaticMarkup(<>{entries.map(entry => <PanelMenuEntry key={entry.id} item={{ ...entry, onSelect: () => {} }} close={() => {}} />)}</>);
		const heading = renderToStaticMarkup(<WorktreeMenuView label="Sections" items={sectionMenuEntries(entries, ["Move up", "Move down"])} at={{ left: 0, top: 0 }} idBase="m" />);
		expect(heading).toMatch(/Move up<.*Move down<.*role="separator".*>Graph</);
		for (const markup of [panel, heading]) {
			expect(markup.match(/role="menuitemcheckbox"[^>]* aria-checked="(true|false)"|aria-checked="(true|false)"/g)).toHaveLength(5);
			expect(markup).toContain('<span class="session-menu-label">Graph</span><span class="worktree-menu-check" aria-hidden="true">✓</span>');
			expect(markup).toContain('<span class="session-menu-label">Review</span><span class="worktree-menu-count" aria-hidden="true">3</span><span class="visually-hidden">3 review notes</span></button>');
		}
	});

	test("an entry of the ⋯ menu that is not on or off stays a plain one, with why it cannot act", () => {
		const entry = (unavailable: string | null) => renderToStaticMarkup(<PanelMenuEntry item={{ label: "Discard all…", unavailable, onSelect: () => {} }} close={() => {}} />);
		expect(entry(null)).toBe('<button type="button" role="menuitem" class="session-menu-item" tabindex="-1">Discard all…</button>');
		expect(entry("Nothing to discard.")).toContain('aria-disabled="true" title="Nothing to discard."');
	});

	test("the diff's Review button says what it shows", () => {
		expect(reviewButtonLabel(1)).toBe("Review, 1 review note. Show the Changes view");
		expect(reviewButtonLabel(2, true)).toBe("Review, 2 review notes. Show the Review section");
	});
});

describe("Settings", () => {
	test("its search no longer lists a section's switch; the ⋯ menu is the only place to choose", () => {
		const labels = ["graph", "review", "show", "branches", "stashes", "trial"].flatMap(text => settingsSearch(text) ?? []).map(result => result.label);
		for (const label of ["Show Graph", "Show Review", "Show trial sections under the graph"]) expect(labels).not.toContain(label);
	});
});
