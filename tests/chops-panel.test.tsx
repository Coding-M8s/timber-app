import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import {
	CHOPS_DEFINITION, CHOPS_PANEL_SHORTCUT, CHOPS_PANEL_SHORTCUT_MAC, chopCardLines, chopListed, chopRowMenuItems, chopsPanelModel, describeChopsPanelEmpty,
	isChopsPanelShortcut, runAgainItem, takesChopsPanelKey,
} from "../src/mainview/chops-panel-format";
import { BEING_REMOVED_REASON } from "../src/mainview/done-format";
import { worktreeLabel } from "../src/mainview/format";
import { FOLDER_MISSING_FOR_SESSION } from "../src/mainview/folder-actions-format";
import { NO_WORKTREE_SELECTED, STARTING_SESSION, chopBlockedReason, isPaletteShortcut, paletteEntries } from "../src/mainview/palette";
import { runChopIn } from "../src/mainview/palette-run";
import { takeTerminalFocus } from "../src/mainview/terminal-focus";
import { chopsWidthAfterDrag, chopsWidthAfterKey, SIDEBAR_KEY_STEP } from "../src/mainview/shell";
import { createMockEngine, sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import { canToggleChopsPanel, chopsEnabled, chopsPanelShown } from "../src/mainview/store/state";
import { boardShown, onScreen } from "../src/mainview/on-screen";
import { createAppStore } from "../src/mainview/store/store";
import { isWaitingShortcut } from "../src/mainview/waiting";
import { DEFAULT_CHOPS_WIDTH, MAX_CHOPS_WIDTH, MIN_CHOPS_WIDTH } from "../src/shared/layout";
import { pastEnter } from "./support/enter";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};

async function startedStore(engine = createMockEngine()) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { engine, store };
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const key = (key: string, modifiers: Partial<Record<"ctrlKey" | "shiftKey" | "metaKey" | "altKey", boolean>> = {}) =>
	({ type: "keydown", key, ctrlKey: false, shiftKey: false, metaKey: false, altKey: false, ...modifiers });
const chop = { name: "Test", kind: "command" as const, text: "bun test", description: "", agent: null, repository: null, sound: null };

describe("the chops panel shortcut", () => {
	test("is Ctrl+Shift+K, or Cmd+Shift+K on macOS, read by the character", () => {
		expect(isChopsPanelShortcut(key("K", { ctrlKey: true, shiftKey: true }), false)).toBe(true);
		expect(isChopsPanelShortcut(key("k", { metaKey: true, shiftKey: true }), false)).toBe(true);
		expect(CHOPS_PANEL_SHORTCUT).toBe("Ctrl+Shift+K");
		expect(CHOPS_PANEL_SHORTCUT_MAC).toBe("Cmd+Shift+K");
	});

	test("is not Ctrl+K, Ctrl+Alt+K (AltGr on Windows), the mock's Ctrl+Alt+C, or a key let go", () => {
		expect(isChopsPanelShortcut(key("k", { ctrlKey: true }), false)).toBe(false);
		expect(isChopsPanelShortcut(key("K", { ctrlKey: true, shiftKey: true, altKey: true }), false)).toBe(false);
		expect(isChopsPanelShortcut(key("c", { ctrlKey: true, altKey: true }), false)).toBe(false);
		expect(isChopsPanelShortcut(key("K", { shiftKey: true }), false)).toBe(false);
		expect(isChopsPanelShortcut({ ...key("K", { ctrlKey: true, shiftKey: true }), type: "keyup" }, false)).toBe(false);
	});

	test("does not clash with the app's other shortcuts", () => {
		const chord = key("K", { ctrlKey: true, shiftKey: true });
		expect(isPaletteShortcut(chord, false)).toBe(false);
		expect(isWaitingShortcut(chord, false)).toBe(false);
		for (const other of ["P", "J", "S", "C", "V"]) expect(isChopsPanelShortcut(key(other, { ctrlKey: true, shiftKey: true }), false)).toBe(false);
	});
});

describe("the chops panel's width from its edge", () => {
	test("the arrow toward the workspace widens it, the other narrows it, within its limits", () => {
		expect(chopsWidthAfterKey(320, "ArrowLeft")).toBe(320 + SIDEBAR_KEY_STEP);
		expect(chopsWidthAfterKey(320, "ArrowRight")).toBe(320 - SIDEBAR_KEY_STEP);
		expect(chopsWidthAfterKey(320, "Home")).toBe(MIN_CHOPS_WIDTH);
		expect(chopsWidthAfterKey(320, "End")).toBe(MAX_CHOPS_WIDTH);
		expect(chopsWidthAfterKey(MAX_CHOPS_WIDTH, "ArrowLeft")).toBe(MAX_CHOPS_WIDTH);
		expect(chopsWidthAfterKey(320, "Enter")).toBeNull();
	});

	test("a drag to the left widens it", () => {
		expect(chopsWidthAfterDrag(320, -40)).toBe(360);
		expect(chopsWidthAfterDrag(320, 40)).toBe(280);
		expect(chopsWidthAfterDrag(320, 4000)).toBe(MIN_CHOPS_WIDTH);
	});
});

describe("the chops panel in the store", () => {
	test("toggling shows and hides it, and a new store on the same engine remembers it, as a restart does", async () => {
		const { engine, store } = await startedStore();
		expect(chopsPanelShown(store.getState())).toBe(false);
		expect(store.toggleChopsPanel()).toBe(true);
		store.resizeChopsPanel(400);
		await store.saveLayout();
		await settle();
		expect(chopsPanelShown(store.getState())).toBe(true);
		expect(await engine.loadLayout()).toMatchObject({ chopsOpen: true, chopsWidth: 400 });
		const restarted = (await startedStore(engine)).store;
		expect(restarted.getState().layout).toMatchObject({ chopsOpen: true, chopsWidth: 400 });
		restarted.hideChopsPanel();
		await settle();
		expect(await engine.loadLayout()).toMatchObject({ chopsOpen: false, chopsWidth: 400 });
	});

	test("a width out of bounds is clamped", async () => {
		const { store } = await startedStore();
		store.resizeChopsPanel(5);
		expect(store.getState().layout.chopsWidth).toBe(MIN_CHOPS_WIDTH);
	});

	test("does nothing while a dialog is open", async () => {
		const { store } = await startedStore();
		store.openPalette();
		expect(canToggleChopsPanel(store.getState())).toBe(false);
		expect(store.toggleChopsPanel()).toBe(false);
		expect(store.getState().layout.chopsOpen).toBe(false);
		expect(takesChopsPanelKey(key("K", { ctrlKey: true, shiftKey: true }), store.getState(), false)).toBe(false);
	});

	test("does nothing while Timber is not ready", async () => {
		const { store } = await startedStore(createMockEngine(undefined, sampleTimberStatuses["not-found"]));
		expect(chopsEnabled(store.getState())).toBe(false);
		expect(store.toggleChopsPanel()).toBe(false);
	});

	test("with Use chops off: no toggle, the key is not the app's, the panel does not show, and the saved chops stay", async () => {
		const { engine, store } = await startedStore();
		await store.savePreferences({ chops: [chop] });
		store.toggleChopsPanel();
		await store.savePreferences({ useChops: false });
		expect(chopsEnabled(store.getState())).toBe(false);
		expect(chopsPanelShown(store.getState())).toBe(false);
		expect(store.toggleChopsPanel()).toBe(false);
		expect(takesChopsPanelKey(key("K", { ctrlKey: true, shiftKey: true }), store.getState(), false)).toBe(false);
		expect((await engine.loadPreferences()).chops).toEqual([chop]);
		// On again, the chops and the panel come back as they were.
		await store.savePreferences({ useChops: true });
		expect(store.getState().preferences.chops).toEqual([chop]);
		expect(chopsPanelShown(store.getState())).toBe(true);
		expect(takesChopsPanelKey(key("K", { ctrlKey: true, shiftKey: true }), store.getState(), false)).toBe(true);
	});
});

describe("the chops panel as drawn", () => {
	test("the rail has a Chops button, not pressed, that names its key, and no panel shows by default", async () => {
		const { store } = await startedStore();
		const markup = render(store);
		expect(markup).toMatch(/<button id="side-panel-rail-chops" type="button" class="side-panel-rail-button" data-rail-view="chops" tabindex="-1" aria-label="Chops" aria-description="Show chops \((Ctrl|Cmd)\+Shift\+K\)" aria-keyshortcuts="(Control|Meta)\+Shift\+K" aria-pressed="false">/);
		expect(markup).not.toContain('id="chops-panel"');
		expect(markup).not.toContain("Chops panel width");
	});

	test("shown, the panel sits on the workspace's right with its edge, and the button is pressed", async () => {
		const { store } = await startedStore();
		store.toggleChopsPanel();
		const markup = render(store);
		expect(markup).toMatch(/aria-pressed="true" aria-controls="chops-panel"/);
		expect(markup).toContain(`--chops-width:${DEFAULT_CHOPS_WIDTH}px`);
		const workspace = markup.indexOf('class="workspace');
		const edge = markup.indexOf('aria-label="Chops panel width"');
		const panel = markup.indexOf('id="chops-panel"');
		const sidebar = markup.indexOf('class="sidebar"');
		expect(sidebar).toBeLessThan(workspace);
		expect(workspace).toBeLessThan(edge);
		expect(edge).toBeLessThan(panel);
		expect(markup).toContain('aria-label="Hide the chops panel"');
	});

	test("the rail keeps its buttons in every view, with only the shown view's pressed, and the panel's title names the view", async () => {
		const { store } = await startedStore();
		const railButtons = (markup: string) => [...markup.matchAll(/<button id="side-panel-rail-([a-z]+)"[^>]* aria-pressed="(true|false)"/g)].map(match => `${match[1]}${match[2] === "true" ? "*" : ""}`);
		store.toggleChopsPanel();
		expect(railButtons(render(store))).toEqual(["files", "changes", "chops*", "bots", "workflows", "containers"]);
		expect(render(store)).toMatch(/<h2 id="[^"]+" class="chops-panel-title">Chops<\/h2>/);
		store.toggleSidePanel("files");
		expect(railButtons(render(store))).toEqual(["files*", "changes", "chops", "bots", "workflows", "containers"]);
		store.toggleSidePanel("bots");
		expect(railButtons(render(store))).toEqual(["files", "changes", "chops", "bots*", "workflows", "containers"]);
	});

	test("with the sidebar on the right too, the panel sits between the sidebar and the rail at the window's edge", async () => {
		const { store } = await startedStore();
		await store.savePreferences({ sidebarSide: "right" });
		store.toggleChopsPanel();
		const markup = render(store);
		const workspace = markup.indexOf('class="workspace');
		const panel = markup.indexOf('id="chops-panel"');
		const sidebar = markup.indexOf('class="sidebar"');
		const sidebarEdge = markup.indexOf('aria-label="Sidebar width"');
		const rail = markup.indexOf('class="side-panel-rail ');
		expect(workspace).toBeLessThan(sidebarEdge);
		expect(sidebarEdge).toBeLessThan(sidebar);
		expect(sidebar).toBeLessThan(panel);
		expect(panel).toBeLessThan(rail);
	});

	test("lists the chops of the selected worktree's repository", async () => {
		const { store } = await startedStore();
		await store.savePreferences({ chops: [chop] });
		// ChopsKeeper reads them in a window; a page drawn once runs no effects.
		await store.readChops("/work/timber");
		store.toggleChopsPanel();
		const markup = render(store);
		const panel = markup.slice(markup.indexOf('id="chops-panel"'));
		expect(panel).toMatch(/<span class="chop-row-name">Test<\/span><\/span><span id="[^"]+" hidden="">bun test<\/span>/);
		// Commands and prompts share the list. With three chops there is no search box, and New chop ends it.
		expect(panel).toContain('<span class="chop-row-name">Review the diff</span>');
		expect(panel).not.toContain('type="search"');
		expect(panel).toMatch(/class="chops-panel-new-row"[^>]*><svg.*?<\/svg>New chop<\/button>/);
		// The list is one tab stop, and its first chop takes the keyboard from the panel's shortcut.
		expect(panel.match(/data-chop-main="[^"]+" data-side-panel-focus="" tabindex="0"/g)).toHaveLength(1);
		expect(panel.match(/data-chop-main="[^"]+" tabindex="-1"/g)).toHaveLength(2);
	});

	test("with Use chops off there is no button, panel, or edge, even when the panel was left open", async () => {
		const { store } = await startedStore();
		store.toggleChopsPanel();
		await store.savePreferences({ useChops: false });
		const markup = render(store);
		expect(markup).not.toContain("side-panel-rail-chops");
		expect(markup).not.toContain('id="chops-panel"');
		expect(markup).not.toContain("Chops panel width");
	});

	test("says what it is waiting for when there is nothing to list", () => {
		expect(describeChopsPanelEmpty(false, null)).toBe("Select a worktree to see the chops of its repository.");
		expect(describeChopsPanelEmpty(true, null)).toBe("Reading the chops");
		expect(describeChopsPanelEmpty(true, 0)).toStartWith(`${CHOPS_DEFINITION} None yet.`);
		expect(describeChopsPanelEmpty(true, 2)).toBeNull();
	});
});

describe("the chops panel's list and filter", () => {
	const sample = [
		{ name: "Typecheck", kind: "command" as const, text: "bun run typecheck", description: "", agent: null, source: "personal-repository" as const },
		{ name: "Deploy", kind: "command" as const, text: "bun run deploy --preview", description: "", agent: null, source: "repository-file" as const },
	];

	const matches = (chop: Parameters<typeof chopListed>[0], query: string) => chopListed(chop, { kind: null, query });

	test("the filter matches names, text, and descriptions, ignoring case and spaces around it", () => {
		expect(sample.filter(chop => matches(chop, "")).map(chop => chop.name)).toEqual(["Typecheck", "Deploy"]);
		expect(sample.filter(chop => matches(chop, " typeCHECK ")).map(chop => chop.name)).toEqual(["Typecheck"]);
		expect(sample.filter(chop => matches(chop, "--preview")).map(chop => chop.name)).toEqual(["Deploy"]);
		expect(matches({ ...sample[0]!, description: "Finds type errors" }, "ERRORS")).toBe(true);
		expect(matches(sample[0]!, "errors")).toBe(false);
	});

});

describe("the chops panel's model (mock engine)", () => {
	const TIMBER = "/work/timber";
	const FEATURE = sampleRepositories[0]!.worktrees[1]!;
	const label = worktreeLabel(FEATURE);

	async function panelStore() {
		const started = await startedStore();
		await started.store.savePreferences({ chops: [chop] });
		started.store.select(FEATURE.id);
		await started.store.readChops(TIMBER);
		return started;
	}

	const many = (count: number) => Array.from({ length: count }, (_, index) => ({ ...chop, name: `Mine ${index + 1}`, text: `echo ${index + 1}` }));
	/** The line of a chop's card that says where it goes, as "term: text". */
	const goes = (state: Parameters<typeof chopsPanelModel>[0], name: string) => {
		const model = chopsPanelModel(state, null, "");
		const line = chopCardLines(state, model.rows.find(row => row.chop.name === name)!, model.list, "timber")[0]!;
		return `${line.term}: ${line.text}`;
	};

	test("lists commands and prompts together, counts each kind, and says where the next one runs", async () => {
		const { store } = await panelStore();
		const model = chopsPanelModel(store.getState(), null, "");
		expect(model.repository).toBe(TIMBER);
		// The sample file shares Test, Dev server, and a prompt; the personal Test takes the file's place.
		expect(model).toMatchObject({ counts: { command: 2, prompt: 1 }, total: 3, searches: false, kinds: false, noMatch: null });
		expect(model.rows.map(row => [row.chop.name, row.word, row.label, row.blocked])).toEqual([
			["Test", "Run", "Run Test", null],
			["Dev server", "Run", "Run Dev server", null],
			["Review the diff", "Send", "Send Review the diff", null],
		]);
		expect(model.footer).toBe(`Runs in ${label}`);
	});

	test("with up to seven chops there is no search box, and nothing left in it hides a chop", async () => {
		const { store } = await panelStore();
		await store.savePreferences({ chops: many(4) });
		await store.readChops(TIMBER);
		const seven = chopsPanelModel(store.getState(), "prompt", "nothing like it");
		expect(seven).toMatchObject({ total: 7, searches: false, kind: null, query: "", noMatch: null });
		expect(seven.rows).toHaveLength(7);
		await store.savePreferences({ chops: many(5) });
		await store.readChops(TIMBER);
		expect(chopsPanelModel(store.getState(), null, "")).toMatchObject({ total: 8, searches: true, kinds: true });
	});

	test("the search box finds by name or text, and its buttons hold the list to a kind, with the counts as they were", async () => {
		const { store } = await panelStore();
		await store.savePreferences({ chops: many(6) });
		await store.readChops(TIMBER);
		expect(chopsPanelModel(store.getState(), null, "dev:web").rows.map(row => row.chop.name)).toEqual(["Dev server"]);
		const prompts = chopsPanelModel(store.getState(), "prompt", "");
		expect(prompts.rows.map(row => row.chop.name)).toEqual(["Review the diff"]);
		expect(prompts.counts).toEqual({ command: 8, prompt: 1 });
		expect(chopsPanelModel(store.getState(), "command", "nothing like it").noMatch).toBe("No command matches");
	});

	test("while searching, the rows are in the order they match, a favorite first only among equals", async () => {
		const { store } = await panelStore();
		await store.savePreferences({
			chops: [...many(6), { ...chop, name: "Logs", text: "ssh dev@staging" }, { ...chop, name: "My dev box" }, { ...chop, name: "Dev tools" }],
			chopOrder: { [TIMBER]: { favorites: ["Logs", "Dev tools"], rest: [] } },
		});
		await store.readChops(TIMBER);
		const found = chopsPanelModel(store.getState(), null, "dev");
		expect(found.searching).toBe(true);
		expect(found.rows.map(row => [row.chop.name, row.favorite, row.match?.tier])).toEqual([
			["Dev tools", true, "name-start"], ["Dev server", false, "name-start"], ["My dev box", false, "word-start"], ["Logs", true, "text"],
		]);
		expect(chopsPanelModel(store.getState(), null, " ")).toMatchObject({ searching: false, noMatch: null });
	});

	test("with chops of one kind only, there is no button for a kind, and one chosen before hides nothing", async () => {
		const { engine, store } = await panelStore();
		engine.setChopsFile(TIMBER, null);
		await store.savePreferences({ chops: many(8) });
		await store.readChops(TIMBER);
		const model = chopsPanelModel(store.getState(), "prompt", "");
		expect(model).toMatchObject({ searches: true, kinds: false, kind: null });
		expect(model.rows).toHaveLength(8);
	});

	test("with no worktree selected, the chops last read stay listed and none can run, with the reason", async () => {
		const { store } = await panelStore();
		const state = { ...store.getState(), selection: null };
		const model = chopsPanelModel(state, null, "");
		expect(model.rows.map(row => [row.chop.name, row.blocked])).toEqual(["Test", "Dev server", "Review the diff"].map(name => [name, NO_WORKTREE_SELECTED]));
		expect(model.footer).toBe(NO_WORKTREE_SELECTED);
		expect(goes(state, "Test")).toBe(`Runs in: ${NO_WORKTREE_SELECTED}`);
	});

	test("blocked for the palette's reasons: a missing folder, a session starting, the worktree being removed", async () => {
		const { store } = await panelStore();
		const state = store.getState();
		const starting = { ...state, operations: [...state.operations, { kind: "open-terminal" as const, worktree: FEATURE.id, agent: null }] };
		// A prompt waits for no session to start.
		expect(chopsPanelModel(starting, null, "").rows.map(row => row.blocked)).toEqual([STARTING_SESSION, STARTING_SESSION, null]);
		expect(chopsPanelModel(starting, null, "").footer).toBe(STARTING_SESSION);
		expect(goes(starting, "Test")).toBe(`Runs in: ${STARTING_SESSION}`);
		const removing = { ...state, removals: [{ repository: TIMBER, worktree: FEATURE, toast: "", status: { kind: "running" as const } }] };
		expect(chopsPanelModel(removing, null, "").footer).toBe(BEING_REMOVED_REASON);
		// The palette gives the same reason for the same chop.
		expect(paletteEntries(removing).find(entry => entry.label === "Run chop: Test")?.disabledReason).toBe(BEING_REMOVED_REASON);
		expect(chopBlockedReason("run", { pathExists: false, starting: true, removing: true })).toBe(FOLDER_MISSING_FOR_SESSION);
		expect(chopBlockedReason("copy", { pathExists: false, starting: true, removing: true })).toBeNull();
		expect(chopBlockedReason("copy", null)).toBe(NO_WORKTREE_SELECTED);
	});

	test("the card says where a chop comes from, and that it asks until its first run is approved", async () => {
		const { store } = await panelStore();
		const from = (name: string) => {
			const model = chopsPanelModel(store.getState(), null, "");
			return chopCardLines(store.getState(), model.rows.find(row => row.chop.name === name)!, model.list, "timber")[1];
		};
		expect(from("Test")).toEqual({ term: "From", text: "Yours, for every repository", note: null });
		expect(from("Dev server")).toEqual({ term: "From", text: "Shared in .timber/chops.json", note: "Asks before its first run" });
		await store.runChop(TIMBER, FEATURE.id, "Dev server", { cols: 80, rows: 24 }, { approve: "bun run dev:web" });
		await settle();
		// Told by the engine, the list was read again.
		expect(from("Dev server")).toEqual({ term: "From", text: "Shared in .timber/chops.json", note: null });
	});

	test("the card says where a prompt goes: a new agent, the only one running, the one picked, or the clipboard and why", async () => {
		const { engine, store } = await panelStore();
		// One that names no agent, so the default agent takes it.
		await store.savePreferences({ chops: [{ ...chop, name: "Ask", kind: "prompt", text: "Explain it." }] });
		await store.readChops(TIMBER);
		const first = store.getState().preferences.agents[0]!.name;
		expect(goes(store.getState(), "Test")).toBe(`Runs in: a new terminal, in ${label}`);
		expect(goes(store.getState(), "Ask")).toBe(`Goes to: a new ${first}, in ${label}`);
		await store.openTerminal({ repository: TIMBER, worktree: FEATURE.path, cols: 80, rows: 24, agent: first });
		await settle();
		expect(goes(store.getState(), "Ask")).toBe(`Goes to: ${first}, in ${label}`);
		await store.openTerminal({ repository: TIMBER, worktree: FEATURE.path, cols: 80, rows: 24, agent: first });
		await settle();
		expect(goes(store.getState(), "Ask")).toBe(`Goes to: the agent you pick, in ${label}`);
		for (const session of store.getState().terminals) await store.closeTerminal(session.id);
		await settle();
		engine.missingExecutables(["claude"]);
		await store.locateAgents();
		expect(goes(store.getState(), "Ask")).toBe(`Goes to: a new Codex, in ${label}`);
		engine.missingExecutables(["claude", "codex"]);
		await store.locateAgents();
		expect(goes(store.getState(), "Ask")).toBe("Goes to: the clipboard: no agent was found");
		await store.savePreferences({ agents: [] });
		expect(goes(store.getState(), "Ask")).toBe("Goes to: the clipboard: no agent is saved");
		expect(chopsPanelModel(store.getState(), null, "").rows.find(row => row.chop.name === "Ask")).toMatchObject({ word: "Copy", label: "Copy Ask" });
	});
});

describe("running a chop from the panel (mock engine)", () => {
	const TIMBER = "/work/timber";
	const FEATURE = sampleRepositories[0]!.worktrees[1]!;
	const size = () => ({ cols: 80, rows: 24 });

	async function panelStore() {
		const started = await startedStore();
		await started.store.savePreferences({ chops: [chop, { name: "Hello", kind: "command", text: "pwd", description: "", agent: null, repository: null, sound: null }] });
		started.store.select(FEATURE.id);
		await started.store.readChops(TIMBER);
		return started;
	}

	test("a personal command runs in a new terminal in the selected worktree, and the Workspace tab shows it", async () => {
		const { engine, store } = await panelStore();
		store.showTab("pull-request");
		runChopIn(store, TIMBER, FEATURE.id, "Hello", size);
		await settle();
		const session = store.getState().terminals.find(candidate => candidate.name === "Hello")!;
		expect(session).toMatchObject({ kind: "terminal", worktree: FEATURE.id, state: { kind: "running" } });
		expect(store.getState().tab).toBe("workspace");
		expect(engine.typedInto(session.id)).toBe("pwd\r");
	});

	test("the palette's run asks for the keyboard in the worktree's terminal, and the panel's keeps it where it is", async () => {
		for (const keepKeyboard of [false, true]) {
			const { store } = await panelStore();
			// A session already shows there, so the wish, when asked for, is never dropped for want of a terminal.
			await store.openTerminal({ repository: TIMBER, worktree: FEATURE.path, ...size() });
			await Bun.sleep(20);
			// Starting and opening can ask for the keyboard themselves; only the run's own wish counts here.
			takeTerminalFocus(FEATURE.id);
			runChopIn(store, TIMBER, FEATURE.id, "Hello", size, { keepKeyboard });
			await Bun.sleep(20);
			expect(store.getState().terminals.filter(session => session.name === "Hello")).toHaveLength(1);
			expect(takeTerminalFocus(FEATURE.id)).toBe(!keepKeyboard);
		}
	});

	test("a chop from .timber/chops.json still asks before its first run, and runs nothing until approved", async () => {
		const { store } = await panelStore();
		runChopIn(store, TIMBER, FEATURE.id, "Dev server", size);
		await settle();
		expect(store.getState().terminals).toEqual([]);
		expect(store.getState().dialog).toMatchObject({ kind: "approve-chop", chop: { name: "Dev server", text: "bun run dev:web" } });
	});

	test("Run puts the issues board away, as choosing the worktree does", async () => {
		const { store } = await panelStore();
		store.openBoard(TIMBER);
		expect(boardShown(onScreen(store.getState()))).toBe(TIMBER);
		runChopIn(store, TIMBER, FEATURE.id, "Hello", size);
		await settle();
		expect(boardShown(onScreen(store.getState()))).toBeNull();
	});

	test("Copy with no agent saved leaves the view as it is", async () => {
		const { engine, store } = await panelStore();
		await store.savePreferences({ agents: [] });
		store.showTab("pull-request");
		runChopIn(store, TIMBER, FEATURE.id, "Review the diff", size, { showSession: false });
		await settle();
		expect(store.getState().tab).toBe("pull-request");
		expect(await engine.readClipboard()).toContain("Review the changes on this branch");
	});

	test("a prompt goes to the only agent running, as from the palette", async () => {
		const { engine, store } = await panelStore();
		const agent = store.getState().preferences.agents[0]!.name;
		await store.openTerminal({ repository: TIMBER, worktree: FEATURE.path, ...size(), agent });
		await settle();
		const running = store.getState().terminals[0]!;
		// The sample file's prompt asks first; approved, it goes to the running agent and no agent starts.
		runChopIn(store, TIMBER, FEATURE.id, "Review the diff", size);
		await settle();
		expect(store.getState().dialog).toMatchObject({ kind: "approve-chop", chop: { name: "Review the diff" }, session: running.id });
		store.closeDialog();
		await store.runChop(TIMBER, FEATURE.id, "Review the diff", size(), { approve: "Review the changes on this branch against main.\nList risks and missing tests, most serious first.", target: { session: running.id } });
		await settle();
		await pastEnter();
		expect(store.getState().terminals).toHaveLength(1);
		expect(engine.promptsSentTo(running.id)).toHaveLength(1);
	});

	test("with Use chops off nothing runs", async () => {
		const { store } = await panelStore();
		await store.savePreferences({ useChops: false });
		runChopIn(store, TIMBER, FEATURE.id, "Hello", size);
		await settle();
		expect(store.getState().terminals).toEqual([]);
	});
});

describe("the chops panel as drawn, with runs", () => {
	test("with enough chops a search box with a button for each kind and its count, then the rows and the footer", async () => {
		const { store } = await startedStore();
		await store.savePreferences({ chops: Array.from({ length: 8 }, (_, index) => ({ ...chop, name: `Mine ${index + 1}` })) });
		store.select(sampleRepositories[0]!.worktrees[1]!.id);
		await store.readChops("/work/timber");
		store.toggleChopsPanel();
		const panel = render(store).split('id="chops-panel"')[1]!;
		expect(panel).toContain('placeholder="Search 11 chops" aria-label="Search chops"');
		expect(panel).toContain('aria-label="Only commands (10)" aria-pressed="false" title="Only commands (10)"');
		expect(panel).toContain('aria-label="Only prompts (1)" aria-pressed="false" title="Only prompts (1)"');
		expect(panel).toMatch(/aria-label="Run Dev server" aria-disabled="false"/);
		expect(panel).toMatch(/class="chops-panel-footer" title="Runs in [^"]+">Runs in /);
		// No row to make another, and the shortcut's keyboard goes to the search box, not to a row.
		expect(panel).not.toContain("chops-panel-new-row");
		expect(panel.match(/data-side-panel-focus/g)).toHaveLength(1);
	});

	test("with no worktree selected, Run is disabled with the reason, and stays focusable", async () => {
		const { store } = await startedStore();
		await store.savePreferences({ chops: [chop] });
		await store.readChops("/work/timber");
		store.toggleChopsPanel();
		const state = store.getState();
		(state as { selection: unknown }).selection = null;
		const panel = render(store).split('id="chops-panel"')[1]!;
		expect(panel).toMatch(new RegExp(`aria-label="Run Test" aria-disabled="true" aria-describedby="[^"]+-text-0 [^"]+-footer" title="${NO_WORKTREE_SELECTED}"`));
		expect(panel).not.toMatch(/chop-row-run"[^>]* disabled=""/);
		expect(panel).toContain(`class="chops-panel-footer" title="${NO_WORKTREE_SELECTED}">${NO_WORKTREE_SELECTED}</p>`);
	});
});

describe("a chop that runs (issue 1455)", () => {
	const ask = { ...chop, name: "Ask", kind: "prompt" as const, text: "What changed?" };

	async function shown(...chops: object[]) {
		const { engine, store } = await startedStore();
		await store.savePreferences({ chops: chops as never });
		const { path: repository, worktrees } = store.getState().repositories.find(each => each.path === "/work/timber")!;
		store.select(worktrees[1]!.id);
		store.toggleChopsPanel();
		await store.readChops(repository);
		await settle();
		const row = (name: string) => chopsPanelModel(store.getState(), null, "").rows.find(each => each.chop.name === name)!;
		return { engine, store, row, repository, worktrees };
	}

	test("its button is Show, never blocked, and its menu runs it again; both are Run again once the command ended", async () => {
		const { engine, store, row, repository, worktrees } = await shown(chop, ask);
		expect(row("Test")).toMatchObject({ word: "Run", running: null });
		expect(runAgainItem(row("Test"))).toBeNull();
		const ran = await engine.runChop({ repository, worktree: worktrees[1]!.path, chop: "Test", cols: 80, rows: 24 });
		if (ran.outcome !== "opened") throw new Error(JSON.stringify(ran));
		await settle();
		expect(row("Test")).toMatchObject({ word: "Show", label: "Show Test", blocked: null, running: { id: ran.session.id, name: "Test" } });
		expect(runAgainItem(row("Test"))).toMatchObject({ id: "again", label: "Run again", disabled: false });
		expect(runAgainItem({ ...row("Test"), runBlocked: "The worktree is being removed." })).toMatchObject({ disabled: true, description: "The worktree is being removed." });
		expect(chopRowMenuItems({ ...row("Test"), again: runAgainItem(row("Test")) }, null)[0]?.label).toBe("Run again");
		expect(row("Ask").running).toBeNull();
		const html = render(store);
		expect(html).toContain('aria-label="Test, command, running"');
		expect(html).toContain('aria-label="Show Test"');
		// The dot is on its row and on the chip of its session, which a screen reader hears too.
		expect(html.split('class="chop-running-dot"')).toHaveLength(3);
		expect(html).toContain(", its chop is running</span>");
		// Another worktree does not run it.
		store.select(worktrees[0]!.id);
		await settle();
		expect(row("Test")).toMatchObject({ word: "Run", running: null });
		store.select(worktrees[1]!.id);
		await settle();
		engine.endChop(ran.session.id);
		await settle();
		expect(row("Test")).toMatchObject({ word: "Run", running: null });
		expect(render(store)).not.toContain('class="chop-running-dot"');
	});

	test("a prompt that could be sent says Send again", async () => {
		const { row } = await shown(chop, ask);
		expect(runAgainItem({ ...row("Ask"), action: "send", running: { id: "s1", name: "Codex" }, runBlocked: null })?.label).toBe("Send again");
		expect(runAgainItem({ ...row("Ask"), action: "copy", running: { id: "s1", name: "Codex" } })).toBeNull();
	});

	test("its card says which session it is in", async () => {
		const { engine, store, row, repository, worktrees } = await shown(chop);
		await engine.runChop({ repository, worktree: worktrees[1]!.path, chop: "Test", cols: 80, rows: 24 });
		await settle();
		expect(chopCardLines(store.getState(), row("Test"), null, "timber")[0]?.text).toStartWith("Test, in ");
	});
});
