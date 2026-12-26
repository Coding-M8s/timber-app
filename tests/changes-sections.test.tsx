import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { changesSectionEntries, changesSectionShown } from "../src/mainview/changes-sections-format";
import { reviewButtonLabel } from "../src/mainview/changes-panel-format";
import { sectionMenuEntries, sectionPanelItems } from "../src/mainview/components/ChangesSectionMenu";
import { LayoutSection } from "../src/mainview/components/settings/LayoutSection";
import { PanelMenuEntry } from "../src/mainview/components/SidePanelStates";
import { WorktreeMenuView } from "../src/mainview/components/WorktreeMenu";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { settingsSearch } from "../src/mainview/settings-search-format";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";
import { sectionFolded } from "../src/shared/layout";
import { defaultPreferences } from "../src/shared/preferences";

/**
 * Showing and hiding Graph and Review at the foot of the Changes view (issue
 * 1110), without a window: the list both menus draw, the choice in the
 * store, and what the view, the menus, and Settings draw for each choice.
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
const parts = (markup: string) => ["side-panel-footer", "graph-panel", "trial-sections", "review-panel"].filter(name => markup.includes(`class="${name}"`));

const saved = (change: Partial<ReturnType<typeof defaultPreferences>> = {}) => {
	const preferences = { ...defaultPreferences(), ...change };
	return { preferences, preferencesAtStart: preferences };
};

describe("the list of sections", () => {
	test("both are checked by default, and a hidden one is not", () => {
		expect(changesSectionEntries(saved(), 0)).toEqual([{ id: "graph", label: "Graph", checked: true }, { id: "review", label: "Review", checked: true }]);
		expect(changesSectionEntries(saved({ changesGraph: false }), 0).map(entry => entry.checked)).toEqual([false, true]);
	});

	test("only a hidden Review with notes says how many there are", () => {
		expect(changesSectionEntries(saved(), 2)[1]).not.toHaveProperty("count");
		expect(changesSectionEntries(saved({ changesReview: false }), 0)[1]).not.toHaveProperty("count");
		expect(changesSectionEntries(saved({ changesReview: false, changesGraph: false }), 2)).toEqual([
			{ id: "graph", label: "Graph", checked: false }, { id: "review", label: "Review", checked: false, count: { count: 2, spoken: "2 review notes" } },
		]);
	});

	test("nothing shows until the saved choice was read, so a hidden graph never reads as the app starts", () => {
		expect(changesSectionShown({ ...saved(), preferencesAtStart: null }, "graph")).toBe(false);
		expect(changesSectionShown(saved(), "graph")).toBe(true);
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
			const [graph] = sectionPanelItems(store, 0);
			expect(graph).toMatchObject({ label: "Graph", checked });
			graph!.onSelect();
			await settle();
		}
		expect(store.getState().preferences.changesGraph).toBe(false);
	});

	test("a branch of the trial sections unfolds the graph and keeps it open, and shows a hidden one again, also on the branch it read last", async () => {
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
	test("its foot holds what is not hidden, and goes with the last of it; the trial sections stay by their own setting", async () => {
		const { store } = await started();
		const shows = async (change: Parameters<Store["savePreferences"]>[0]) => {
			await store.savePreferences(change);
			return parts(draw(store));
		};
		expect(parts(draw(store))).toEqual(["side-panel-footer", "graph-panel", "review-panel"]);
		expect(await shows({ changesGraph: false })).toEqual(["side-panel-footer", "review-panel"]);
		expect(await shows({ changesReview: false })).toEqual([]);
		expect(await shows({ changesTrialSections: true })).toEqual(["side-panel-footer", "trial-sections"]);
		expect(await shows({ changesGraph: true })).toEqual(["side-panel-footer", "graph-panel", "trial-sections"]);
	});

	test("the menu entries are checkboxes that say whether they are on, and how many notes a hidden Review holds", () => {
		const entries = changesSectionEntries(saved({ changesReview: false }), 3);
		const panel = renderToStaticMarkup(<>{entries.map(entry => <PanelMenuEntry key={entry.id} item={{ ...entry, onSelect: () => {} }} close={() => {}} />)}</>);
		const heading = renderToStaticMarkup(<WorktreeMenuView label="Sections" items={sectionMenuEntries(entries)} at={{ left: 0, top: 0 }} idBase="m" />);
		for (const markup of [panel, heading]) {
			expect(markup.match(/role="menuitemcheckbox"[^>]* aria-checked="(true|false)"|aria-checked="(true|false)"/g)).toHaveLength(2);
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

describe("Settings, Layout, Changes", () => {
	const switches = (store: Store) => {
		const markup = renderToStaticMarkup(<StoreProvider store={store}><LayoutSection /></StoreProvider>);
		return ["Show Graph", "Show Review"].map(label => new RegExp(`<input type="checkbox"( checked="")?/><span class="check-text">${label}<`).exec(markup)?.[1] !== undefined);
	};

	test("has a switch for each, which follows a choice made in the menu", async () => {
		const { store } = await started();
		expect(switches(store)).toEqual([true, true]);
		sectionPanelItems(store, 0)[1]!.onSelect();
		await settle();
		expect(switches(store)).toEqual([true, false]);
	});

	test("the Settings search finds both, by name and by what they hold", () => {
		const labels = (text: string) => settingsSearch(text)!.map(result => result.label);
		expect(labels("show graph")).toContain("Show Graph");
		expect(labels("history")).toContain("Show Graph");
		expect(labels("review notes")).toContain("Show Review");
	});
});
