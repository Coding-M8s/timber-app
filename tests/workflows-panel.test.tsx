import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { paletteEntries } from "../src/mainview/palette";
import { settingsSearch } from "../src/mainview/settings-search-format";
import { SIDE_PANEL_SHORTCUTS, SIDE_PANEL_VIEW_LABELS, sidePanelButtonHint } from "../src/mainview/side-panel-format";
import { offeredSidePanelViews, workflowsPanelShown } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { terminalLeavesToApp } from "../src/mainview/terminal-app-keys";
import { workflowScopeOf } from "../src/mainview/workflows-panel-format";
import { SIDE_PANEL_RAIL_ORDER, SIDE_PANEL_VIEWS, readLayout } from "../src/shared/layout";
import { SHORTCUT_LABELS, shortcutGroups } from "../src/shared/shortcuts";

/**
 * The side panel's Workflows view (issue 831) over the mock engine, drawn
 * without a window: its rows, its empty and failed states, the rail and its
 * key, and the mock's answers it is drawn from. The same in a real browser,
 * with New worktree, Edit, and Add a workflow, is in workflows-browser.test.ts.
 */

const settle = async () => {
	for (let round = 0; round < 8; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const BILLING = "/work/billing";
const FEATURE = sampleRepositories[0]!.worktrees[1]!;

async function shown(engine = createMockEngine()) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	store.toggleSidePanel("workflows");
	await store.readWorkflowList(TIMBER);
	return { engine, store };
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const rows = (markup: string) => [...markup.matchAll(/data-workflow="([^"]+)"/g)].map(match => match[1]);

describe("the Workflows view", () => {
	test("lists the repository's workflows in Timber's order, each with its name, description, and agent", async () => {
		const { store } = await shown();
		expect(workflowsPanelShown(store.getState())).toBe(true);
		const markup = render(store);
		expect(markup).toContain('data-view="workflows"');
		expect(rows(markup)).toEqual(["review", "triage", "explore"]);
		expect(markup).toContain("Check out a pull request to review");
		expect(markup).toContain("Starts claude");
		expect(markup).toContain("No agent");
		expect(markup).toMatch(/Starts [^<]*the default agent/);
		// The arguments can hold tokens: only the program is named.
		expect(markup).not.toContain("--permission-mode");
		expect(markup).toContain('aria-label="New worktree with review"');
		expect(markup).toContain('aria-label="Edit review"');
		expect(markup).toContain(">Add a workflow</button>");
	});

	test("no workflows: says why, and offers Add a workflow", async () => {
		const engine = createMockEngine();
		engine.setWorkflows(TIMBER, { ok: true, workflows: [] });
		const { store } = await shown(engine);
		const markup = render(store);
		expect(rows(markup)).toEqual([]);
		expect(markup).toContain("No workflows in this repository");
		expect(markup).toContain("None in this repository&#x27;s .timber.toml or in the machine&#x27;s defaults.");
		expect(markup).toContain(">Add a workflow</button>");
	});

	test("a list Timber cannot give: its reason as given, Retry, and Add a workflow", async () => {
		const engine = createMockEngine();
		engine.setWorkflows(TIMBER, { ok: false, message: "timber __app-config read --scope repository exited with code 1: Invalid TOML in /work/timber/.timber.toml" });
		const { store } = await shown(engine);
		const markup = render(store);
		expect(markup).toContain("Could not list the workflows");
		expect(markup).toContain("Invalid TOML in /work/timber/.timber.toml");
		expect(markup).toContain(">Retry</button>");
		expect(markup).toContain(">Add a workflow</button>");
	});

	test("a workflow saved since shows once the list is read again, and the latest read wins", async () => {
		const { engine, store } = await shown();
		engine.setWorkflows(TIMBER, { ok: true, workflows: [{ name: "ship", description: "Release", agent: { kind: "none" } }] });
		const first = store.readWorkflowList(TIMBER);
		engine.setWorkflows(TIMBER, { ok: false, message: "Later answer" });
		await Promise.all([first, store.readWorkflowList(TIMBER)]);
		expect(store.getState().workflowLists[TIMBER]).toEqual({ ok: false, message: "Later answer" });
		engine.setWorkflows(TIMBER, null);
		await store.readWorkflowList(TIMBER);
		expect(rows(render(store))).toEqual(["review", "triage", "explore"]);
	});

	test("with no worktree selected, says to pick one", async () => {
		const store = createAppStore(createMockEngine([]), () => () => {});
		store.start();
		await settle();
		store.toggleSidePanel("workflows");
		expect(render(store)).toContain("Pick a worktree in the sidebar to see its repository&#x27;s workflows.");
	});
});

describe("Edit goes to the scope that sets the workflow", () => {
	test("the repository for one in its .timber.toml, the machine for one it takes from the machine", async () => {
		const engine = createMockEngine();
		const read = await engine.readTimberSettings({ scope: "repository", repository: TIMBER });
		expect(workflowScopeOf(read, "review")).toBe("repository");
		expect(workflowScopeOf(read, "ship")).toBe("machine");
		// A file Timber cannot read: its section, which says why.
		expect(workflowScopeOf(await engine.readTimberSettings({ scope: "repository", repository: BILLING }), "review")).toBe("repository");
	});
});

describe("the rail, the key, the palette, and the saved layout", () => {
	test("Workflows comes before Containers on the rail, in the one ordered list of views, with or without chops", async () => {
		const { store } = await shown();
		expect(SIDE_PANEL_RAIL_ORDER).toEqual(["files", "search", "changes", "chops", "bots", "workflows", "containers"]);
		// Search shows only with Find and replace on.
		expect(offeredSidePanelViews(store.getState())).toEqual(["files", "changes", "chops", "bots", "workflows", "containers"]);
		await store.savePreferences({ useChops: false });
		expect(offeredSidePanelViews(store.getState())).toEqual(["files", "changes", "bots", "workflows", "containers"]);
		expect(render(store)).toContain(`aria-description="${sidePanelButtonHint("workflows", true, false, "Ctrl+Shift+O")}"`);
	});

	test("its key is Ctrl+Shift+O, set in Settings, Shortcuts, under Panels, and a terminal leaves it to the app", async () => {
		const { store } = await shown();
		expect(SIDE_PANEL_VIEW_LABELS.workflows).toBe("Workflows");
		expect(SIDE_PANEL_SHORTCUTS.workflows).toBe("workflows-panel");
		expect(SHORTCUT_LABELS["workflows-panel"]).toBe("Show or hide the workflows");
		expect(shortcutGroups(true).find(group => group.title === "Panels")!.ids).toContain("workflows-panel");
		expect(settingsSearch("hide the workflows")!.map(result => [result.section, result.group, result.label])).toContainEqual(["shortcuts", "Panels", "Show or hide the workflows"]);
		const press = { type: "keydown", key: "O", code: "KeyO", ctrlKey: true, shiftKey: true, metaKey: false, altKey: false };
		expect(terminalLeavesToApp(press, store.getState(), false)).toBe(true);
		expect(await store.savePreferences({ shortcuts: { "workflows-panel": "Ctrl+Shift+8" } })).toMatchObject({ outcome: "saved" });
		expect(terminalLeavesToApp(press, store.getState(), false)).toBe(false);
		expect(render(store)).toContain(`aria-description="${sidePanelButtonHint("workflows", true, false, "Ctrl+Shift+8")}"`);
	});

	test("the palette shows or hides it, with its key", async () => {
		const { store } = await shown();
		const entry = () => paletteEntries(store.getState()).find(candidate => candidate.id === "action:workflows")!;
		expect(entry().label).toBe("Hide workflows");
		expect(entry().shortcut).toBe("Ctrl+Shift+O");
		store.toggleSidePanel("workflows");
		expect(entry().label).toBe("Show workflows");
	});

	test("a saved layout keeps the view", () => {
		expect(SIDE_PANEL_VIEWS).toContain("workflows");
		expect(readLayout({ sidePanel: "workflows" }).sidePanel).toBe("workflows");
	});
});
