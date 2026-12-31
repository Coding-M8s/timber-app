import { SETTINGS_SECTIONS, type WorkspaceTab } from "../src/mainview/store/state";
import { describe, expect, test } from "bun:test";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { Sidebar } from "../src/mainview/components/Sidebar";
import { createMockEngine, sampleRepositories, sampleStatesRepository, sampleTimberStatuses, sampleUnavailableRepository } from "../src/mainview/engine/mock";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";
import { takeTerminalFocus } from "../src/mainview/terminal-focus";
import { defaultThemeChoice, findTheme } from "../src/shared/theme";

const settle = () => Bun.sleep(0);
const TIMBER = "/work/timber";
const API_SERVER = "/work/api-server";
const FEATURE_ID = sampleRepositories[0]!.worktrees[1]!.id;
const API_MAIN_ID = sampleRepositories[1]!.worktrees[0]!.id;

async function startedStore(engine = createMockEngine()) {
	const store = createAppStore(engine);
	store.start();
	await settle();
	return { store, engine };
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);

/** The opening tag of the first element with this class name. */
function tagOf(markup: string, className: string): string {
	const match = new RegExp(`<[a-z0-9]+ [^>]*class="${className}"[^>]*>`).exec(markup);
	if (!match) throw new Error(`No element with class "${className}"`);
	return match[0];
}

/** The markup of the sidebar group of one repository. */
function groupOf(markup: string, name: string): string {
	const match = new RegExp(`<section class="group" aria-label="${name}" data-repository="[^"]*">.*?</section>`).exec(markup);
	if (!match) throw new Error(`No group for ${name}`);
	return match[0];
}

const rowsIn = (markup: string) => markup.match(/class="row( selected)?"/g)?.length ?? 0;

describe("title bar", () => {
	test("has the logo, the breadcrumb of the selection, and the palette button", async () => {
		const { store } = await startedStore();
		const markup = render(store);
		expect(markup).toMatch(/<img class="titlebar-logo"[^>]*alt="Timber"/);
		expect(markup).toMatch(/class="titlebar-repo" title="timber">timber</);
		expect(markup).toMatch(/class="titlebar-branch" title="main">main</);
	});

	test("the palette button is enabled and names its shortcut", async () => {
		const { store } = await startedStore();
		const button = tagOf(render(store), "icon-button titlebar-palette");
		expect(button).not.toContain("disabled");
		expect(button).toMatch(/title="Command palette \((Ctrl|Cmd)\+Shift\+P\)"/);
		expect(button).toMatch(/aria-label="Command palette \((Ctrl|Cmd)\+Shift\+P\)"/);
	});

	test("the breadcrumb follows the selection into another repository", async () => {
		const { store } = await startedStore();
		store.select(API_MAIN_ID);
		const markup = render(store);
		expect(markup).toMatch(/class="titlebar-repo" title="api-server">api-server</);
		expect(markup).toMatch(/class="titlebar-branch" title="main">main</);
		expect(markup).toMatch(/class="path">\/work\/api-server</);
	});
});

describe("sidebar", () => {
	test("groups worktrees under a header per repository, with Add repository after the list and Settings at the bottom", async () => {
		const { store } = await startedStore();
		const markup = render(store);
		expect(rowsIn(groupOf(markup, "timber"))).toBe(4);
		expect(rowsIn(groupOf(markup, "api-server"))).toBe(3);
		const lastGroup = markup.lastIndexOf('<section class="group"');
		const add = markup.indexOf('class="add-repository"');
		const settings = markup.indexOf('class="icon-button sidebar-settings"');
		expect(lastGroup).toBeLessThan(add);
		expect(add).toBeLessThan(settings);
		expect(settings).toBeLessThan(markup.indexOf("</aside>"));
	});

	test("the Settings cog works and is named Settings", async () => {
		const { store } = await startedStore();
		const button = tagOf(render(store), "icon-button sidebar-settings");
		expect(button).not.toContain("disabled");
		expect(button).toContain('aria-label="Settings"');
		expect(button).toContain('aria-haspopup="dialog"');
	});

	test("a collapsed group hides its rows, says so, and is still collapsed after a restart", async () => {
		const { store, engine } = await startedStore();
		expect(groupOf(render(store), "api-server")).toContain('aria-expanded="true"');

		store.toggleGroup(API_SERVER);
		await settle();
		let markup = render(store);
		expect(groupOf(markup, "api-server")).toContain('aria-expanded="false"');
		expect(rowsIn(groupOf(markup, "api-server"))).toBe(0);
		expect(rowsIn(groupOf(markup, "timber"))).toBe(4);

		// A new store on the same engine is what the window has after a restart.
		const restarted = (await startedStore(engine)).store;
		markup = render(restarted);
		expect(groupOf(markup, "api-server")).toContain('aria-expanded="false"');
		expect(rowsIn(markup)).toBe(4);

		restarted.toggleGroup(API_SERVER);
		await settle();
		markup = render((await startedStore(engine)).store);
		expect(groupOf(markup, "api-server")).toContain('aria-expanded="true"');
		expect(rowsIn(markup)).toBe(7);
	});

	test("the sidebar takes the saved width, and its handle is a focusable separator that says where it stands", async () => {
		const { store, engine } = await startedStore();
		expect(tagOf(render(store), "body")).toContain('style="--sidebar-width:272px"');
		store.resizeSidebar(360);
		await store.saveLayout();

		const markup = render((await startedStore(engine)).store);
		expect(tagOf(markup, "body")).toContain('style="--sidebar-width:360px"');
		const handle = tagOf(markup, "resizer");
		for (const part of ['role="separator"', 'aria-orientation="vertical"', 'aria-label="Sidebar width"', 'aria-controls="sidebar"', 'aria-valuemin="200"', 'aria-valuemax="480"', 'aria-valuenow="360"', 'tabindex="0"']) {
			expect(handle).toContain(part);
		}
		expect(markup).toContain('<aside id="sidebar"');
	});

	test("a layout that could not be saved is noted in the sidebar until dismissed, without a toast", async () => {
		const { store, engine } = await startedStore();
		engine.failLayoutSaves("Could not save settings to /cfg/settings.json: disk full");
		store.toggleGroup(TIMBER);
		await settle();
		let markup = render(store);
		expect(markup).toContain("Could not save the layout");
		expect(markup).toContain("Could not save settings to /cfg/settings.json: disk full");
		expect(markup).not.toContain('class="toast"');
		// The change itself stays on screen.
		expect(groupOf(markup, "timber")).toContain('aria-expanded="false"');

		store.dismissLayoutProblem();
		markup = render(store);
		expect(markup).not.toContain("Could not save the layout");
	});

	test("every available repository has a + for a new worktree, and an unavailable one has none", async () => {
		const { store } = await startedStore(createMockEngine([...sampleRepositories, sampleUnavailableRepository]));
		const markup = render(store);
		// Only the selected worktree's repository's names the key, which opens New worktree for it.
		for (const [name, title] of [["timber", "New worktree in timber (Ctrl+N)"], ["api-server", "New worktree in api-server"]] as const) {
			const button = tagOf(groupOf(markup, name), "icon-button group-new");
			expect(button).toContain(`aria-label="New in ${name}"`);
			expect(button).toContain(`title="${title}"`);
			expect(button).toContain(`aria-haspopup="dialog"`);
		}
		expect(groupOf(markup, "old-prototype")).not.toContain("group-new");
	});
});

/** Every element in a rendered tree, in order. */
function elementsIn(node: ReactNode): ReactElement<Record<string, unknown>>[] {
	if (Array.isArray(node)) return node.flatMap(elementsIn);
	if (typeof node !== "object" || node === null || !("props" in node)) return [];
	const element = node as ReactElement<Record<string, unknown>>;
	return [element, ...elementsIn(element.props.children as ReactNode)];
}

describe("the + on a repository header", () => {
	test("opens the New worktree dialog of that repository with no menu, which is drawn until it is closed", async () => {
		const { store } = await startedStore();
		expect(store.getState().dialog).toBeNull();

		// Render the sidebar once to reach the button, then press it.
		let plus: ReactElement<Record<string, unknown>> | undefined;
		function Probe() {
			plus = elementsIn(Sidebar()).find(element => element.props["aria-label"] === "New in api-server");
			return null;
		}
		renderToStaticMarkup(<StoreProvider store={store}><Probe /></StoreProvider>);
		expect(plus?.props.className).toBe("icon-button group-new");
		expect(plus?.props["aria-haspopup"]).toBe("dialog");
		(plus?.props.onClick as () => void)();

		expect(store.getState().dialog).toEqual({ kind: "new-worktree", repository: API_SERVER });
		// The request is held in the store, and the New dialog is drawn for it.
		expect(render(store)).toContain("<dialog");
		store.closeDialog();
		expect(store.getState().dialog).toBeNull();
		expect(render(store)).not.toContain("<dialog");
	});
});

describe("workspace", () => {
	test("follows the selection: header, path, and breadcrumb all change together", async () => {
		const { store } = await startedStore();
		let markup = render(store);
		expect(markup).toMatch(/class="workspace-title" title="main">main</);
		expect(markup).toMatch(/class="path">\/work\/timber</);

		store.select(FEATURE_ID);
		markup = render(store);
		expect(markup).toMatch(/class="workspace-title" title="feat\/github-issue-lookup">feat\/github-issue-lookup</);
		expect(markup).toMatch(/class="titlebar-branch" title="feat\/github-issue-lookup">/);
		expect(markup).toMatch(/class="path">\/work\/timber-worktrees\/feat-github-issue-lookup</);
		expect(markup).toContain("3 modified, 1 untracked");
		// The header names the base Timber saved for the worktree, and how far the worktree is from it.
		expect(markup).toContain('<span title="Timber rebases this worktree onto origin/main, the base saved for it. 4 commits ahead of origin/main and 1 behind, as of the last fetch.">Base origin/main · 4 ahead, 1 behind</span>');
	});

	test("the header says no saved base, warns about metadata Timber cannot use, and shows nothing on a Timber that reports none", async () => {
		const { store } = await startedStore(createMockEngine([...sampleRepositories, sampleStatesRepository]));
		const headerOf = (branch: string) => {
			store.select(sampleStatesRepository.worktrees.find(worktree => worktree.branch === branch || worktree.path.endsWith(`/${branch}`))!.id);
			const markup = render(store);
			return markup.slice(markup.indexOf('<div class="workspace-meta">'), markup.indexOf('<div class="workspace-done">'));
		};
		expect(headerOf("main")).toContain('<span title="Timber has no base saved for this worktree.">No saved base</span>');
		// A commit base is counted too, and counts Git could not read are said, never shown as level.
		expect(headerOf("hotfix/from-release")).toContain('<span title="Timber rebases this worktree onto commit 9f8e7d6, the base saved for it. 2 commits ahead of commit 9f8e7d6 and 5 behind.">Base 9f8e7d6 · 2 ahead, 5 behind</span>');
		expect(headerOf("feat/tax-rules")).toContain('<span title="Timber rebases this worktree onto origin/main, the base saved for it. The app could not count the commits between this worktree and its base, as when the base no longer exists.">Base origin/main</span>');
		// Level with its base: the base alone.
		expect(headerOf("review-build")).toContain('<span title="Timber rebases this worktree onto origin/main, the base saved for it.">Base origin/main</span>');
		expect(headerOf("feat/invoices")).toMatch(/<span class="saved-base-warning" title="Timber found a saved base for this worktree but cannot use it: [^"]+">Base unknown<\/span>/);
		const older = headerOf("release/2.4");
		expect(older).toContain("/work/billing-worktrees/release-2.4");
		expect(older.toLowerCase()).not.toContain("base");
	});

	test("has a tab list with Workspace showing, and only that tab is a tab stop", async () => {
		const { store } = await startedStore();
		const markup = render(store);
		expect(markup).toMatch(/<div class="tabs" role="tablist" aria-label="[^"]+">/);
		expect(markup).toMatch(/<button type="button" role="tab" id="tab-workspace" class="tab selected" aria-selected="true" aria-controls="workspace-panel" tabindex="0">Workspace</);
		expect(markup).not.toContain('id="tab-changes"');
		expect(markup).toMatch(/<button type="button" role="tab" id="tab-pull-request" class="tab" aria-selected="false" aria-controls="workspace-panel" tabindex="-1">Pull request</);
		const panel = tagOf(markup, "tabpanel workspace-panel");
		expect(panel).toContain('role="tabpanel"');
		expect(panel).toContain('id="workspace-panel"');
		expect(panel).toContain('aria-labelledby="tab-workspace"');
		// It holds the button that starts a terminal, so it needs no tab stop of its own.
		expect(panel).not.toContain("tabindex");
		expect(markup).toContain("No session here yet");
		expect(markup).toContain(">Open terminal</button>");
	});

	test("the Pull request tab shows its own panel, and the tab stop moves with it", async () => {
		const { store } = await startedStore();
		store.showTab("pull-request");
		const markup = render(store);
		expect(markup).toMatch(/id="tab-pull-request" class="tab selected" aria-selected="true" aria-controls="workspace-panel" tabindex="0"/);
		expect(markup).toMatch(/id="tab-workspace" class="tab" aria-selected="false" aria-controls="workspace-panel" tabindex="-1"/);
		expect(tagOf(markup, "tabpanel workspace-panel")).toContain('aria-labelledby="tab-pull-request"');
		expect(markup).not.toContain("No session here yet");
		// The changes are not a tab any more: they are in the side panel.
		expect(markup).not.toContain('id="tab-changes"');
	});

	test("an arrow key on the tab list shows the next tab", async () => {
		const { store } = await startedStore();
		// The tab list's own key handler, called as the browser would on ArrowRight.
		const { Workspace } = await import("../src/mainview/components/Workspace");
		let tabs: ReactElement<Record<string, unknown>> | undefined;
		function Probe() {
			tabs = elementsIn(Workspace()).find(element => element.props.role === "tablist");
			return null;
		}
		const press = (key: string) => {
			renderToStaticMarkup(<StoreProvider store={store}><Probe /></StoreProvider>);
			let prevented = false;
			(tabs!.props.onKeyDown as (event: unknown) => void)({ key, preventDefault: () => { prevented = true; } });
			return prevented;
		};
		// The handler also moves focus, which needs a document. This run has none worth the name.
		Object.assign(globalThis, { document: { getElementById: () => null } });
		try {
			expect(press("ArrowRight")).toBe(true);
			expect(store.getState().tab).toBe("pull-request");
			expect(press("ArrowRight")).toBe(true);
			expect(store.getState().tab).toBe("workspace");
			expect(press("End")).toBe(true);
			expect(store.getState().tab).toBe("pull-request");
			expect(press("Tab")).toBe(false);
			expect(store.getState().tab).toBe("pull-request");
		} finally {
			Reflect.deleteProperty(globalThis, "document");
		}
	});

	test("a click on the Workspace tab asks for the keyboard in the shown terminal, and the arrows do not", async () => {
		const { store } = await startedStore();
		const worktree = store.getState().selection!.worktree;
		const listed = sampleRepositories[0]!;
		await store.openTerminal({ repository: listed.path, worktree: listed.worktrees.find(candidate => candidate.id === worktree)!.path, cols: 80, rows: 24 });
		await settle();
		const { Workspace } = await import("../src/mainview/components/Workspace");
		let elements: ReactElement<Record<string, unknown>>[] = [];
		function Probe() {
			elements = elementsIn(Workspace());
			return null;
		}
		const draw = () => renderToStaticMarkup(<StoreProvider store={store}><Probe /></StoreProvider>);
		const workspaceTab = () => (draw(), elements.find(element => element.props.id === "tab-workspace")!);
		// The wish is the window's one: forget any an earlier test left, and let the timer that asks for it run.
		takeTerminalFocus(worktree);
		const asked = async () => {
			await Bun.sleep(5);
			return takeTerminalFocus(worktree);
		};

		// From the Pull request tab, and again while the Workspace tab shows.
		store.showTab("pull-request");
		(workspaceTab().props.onClick as () => void)();
		expect(store.getState().tab).toBe("workspace");
		expect(await asked()).toBe(true);
		(workspaceTab().props.onClick as () => void)();
		expect(await asked()).toBe(true);

		// The arrows, Home, and End show the tab they reach, onto the Workspace tab too, and leave the keyboard on the tabs.
		Object.assign(globalThis, { document: { getElementById: () => null } });
		try {
			const presses: [WorkspaceTab, string, WorkspaceTab][] = [["pull-request", "ArrowLeft", "workspace"], ["pull-request", "Home", "workspace"], ["workspace", "End", "pull-request"]];
			for (const [from, key, to] of presses) {
				store.showTab(from);
				draw();
				const tablist = elements.find(element => element.props.role === "tablist")!;
				(tablist.props.onKeyDown as (event: unknown) => void)({ key, preventDefault: () => {} });
				expect(store.getState().tab).toBe(to);
				expect(await asked()).toBe(false);
			}
		} finally {
			Reflect.deleteProperty(globalThis, "document");
		}
	});

	test("a click on the Workspace tab of a worktree with no session asks for nothing, and does not throw", async () => {
		const { store } = await startedStore();
		const empty = sampleRepositories[1]!.worktrees[1]!.id;
		store.select(empty);
		expect(store.getState().terminals.some(session => session.worktree === empty)).toBe(false);
		const { Workspace } = await import("../src/mainview/components/Workspace");
		let tab: ReactElement<Record<string, unknown>> | undefined;
		function Probe() {
			tab = elementsIn(Workspace()).find(element => element.props.id === "tab-workspace");
			return null;
		}
		renderToStaticMarkup(<StoreProvider store={store}><Probe /></StoreProvider>);
		takeTerminalFocus(empty);
		expect(() => (tab!.props.onClick as () => void)()).not.toThrow();
		await Bun.sleep(5);
		expect(takeTerminalFocus(empty)).toBe(false);
	});

	test("with nothing selected there are no tabs, only the offer to add a repository", async () => {
		const { store } = await startedStore(createMockEngine([]));
		const markup = render(store);
		expect(markup).toContain("No repository yet");
		expect(markup).not.toContain('role="tablist"');
		expect(markup).toMatch(/class="titlebar-repo">Timber</);
	});
});

describe("very long names", () => {
	const longRepository = "platform-services-monorepo-with-an-unreasonably-long-repository-folder-name";
	const longBranch = "feat/PROJ-12345-rework-the-entire-authentication-flow-so-that-refresh-tokens-rotate-on-every-request";

	test("carry the whole name as a tooltip in the breadcrumb, the group header, and the workspace header", async () => {
		const changed = structuredClone(sampleRepositories);
		changed[0]!.name = longRepository;
		changed[0]!.worktrees[0]!.branch = longBranch;
		const { store } = await startedStore(createMockEngine(changed));
		const markup = render(store);
		expect(markup).toContain(`class="titlebar-repo" title="${longRepository}">${longRepository}<`);
		expect(markup).toContain(`class="titlebar-branch" title="${longBranch}">${longBranch}<`);
		expect(markup).toContain(`class="workspace-title" title="${longBranch}">${longBranch}<`);
		expect(tagOf(markup, "group-header")).toContain(`title="${longRepository} (${TIMBER}). Drag to reorder, or press Alt+Up or Alt+Down."`);
	});
});

/** Where in the markup each part of the body starts, so their order can be compared. */
function bodyOrder(markup: string) {
	return {
		sidebar: markup.indexOf('<aside id="sidebar"'),
		resizer: markup.indexOf('class="resizer"'),
		workspace: markup.indexOf('<main class="workspace"'),
	};
}

describe("sidebar side", () => {
	test("the sidebar is on the left at first: sidebar, edge, workspace", async () => {
		const { store } = await startedStore();
		const markup = render(store);
		const order = bodyOrder(markup);
		expect(markup).toContain('<div class="body" ');
		expect(markup).not.toContain("sidebar-right");
		expect(order.sidebar).toBeGreaterThan(-1);
		expect(order.sidebar).toBeLessThan(order.resizer);
		expect(order.resizer).toBeLessThan(order.workspace);
	});

	test("saved on the right, the parts come in the order they are seen, so the keyboard reaches them that way too", async () => {
		const { store } = await startedStore();
		await store.savePreferences({ sidebarSide: "right" });
		const markup = render(store);
		const order = bodyOrder(markup);
		expect(markup).toContain('<div class="body sidebar-right" ');
		expect(order.workspace).toBeGreaterThan(-1);
		expect(order.workspace).toBeLessThan(order.resizer);
		expect(order.resizer).toBeLessThan(order.sidebar);
		// The edge still says what it controls and how wide it is.
		expect(tagOf(markup, "resizer")).toContain('aria-controls="sidebar"');
		expect(tagOf(markup, "resizer")).toContain('aria-valuenow="272"');
	});

	test("a restarted app puts the sidebar where it was saved", async () => {
		const engine = createMockEngine();
		await (await startedStore(engine)).store.savePreferences({ sidebarSide: "right" });
		const { store } = await startedStore(engine);
		expect(render(store)).toContain('<div class="body sidebar-right" ');
	});

	test("the main window has no control for the side, only Settings has", async () => {
		const { store } = await startedStore();
		const markup = render(store);
		expect(markup).not.toContain("Sidebar side");
		expect(markup).not.toContain('name="sidebar-side"');
		store.openDialog({ kind: "settings" });
		expect(render(store)).toContain("Sidebar side");
	});
});

describe("settings dialog", () => {
	test("opens at Layout, with the sections down the side and the saved side chosen", async () => {
		const { store } = await startedStore();
		store.openDialog({ kind: "settings" });
		const markup = render(store);
		expect(markup).toMatch(/<dialog class="dialog settings-dialog" aria-labelledby="[^"]+">/);
		expect(markup).toMatch(/<h2 [^>]*class="dialog-title">Settings<\/h2>/);
		expect(markup).toContain('<nav class="settings-nav" aria-label="Settings sections">');
		expect(markup).toMatch(/class="settings-nav-item selected" aria-current="page"[^>]*><svg class="settings-nav-icon"[^]*?<\/svg>Layout</);
		expect(markup).toContain('<input type="radio" name="sidebar-side" checked="" value="left"/>');
		expect(markup).toContain('<input type="radio" name="sidebar-side" value="right"/>');
	});

	test("Layout, Window has Agent status, Top right by default, and shows the saved place (issues 783 and 887)", async () => {
		const { store } = await startedStore();
		store.openDialog({ kind: "settings" });
		const radios = () => [...render(store).matchAll(/<input type="radio" name="agent-chips-place"[^>]*\/><span class="check-text">([^<]+)(?=<)/g)].map(match => match[0]);
		expect(render(store)).toMatch(/<fieldset class="settings-choice" aria-describedby="[^"]+"><legend class="field-label">Agent status<\/legend>/);
		expect(radios()).toEqual([
			'<input type="radio" name="agent-chips-place" value="after-name"/><span class="check-text">After the name',
			'<input type="radio" name="agent-chips-place" checked="" value="right"/><span class="check-text">Top right',
		]);
		expect(render(store)).toContain("right after the repository and branch, or at the right of the title bar.");
		await store.savePreferences({ agentChipsPlace: "after-name" });
		expect(radios()).toEqual([
			'<input type="radio" name="agent-chips-place" checked="" value="after-name"/><span class="check-text">After the name',
			'<input type="radio" name="agent-chips-place" value="right"/><span class="check-text">Top right',
		]);
	});

	test("Layout has Show ignored files, on by default, and shows it off once that is saved", async () => {
		const { store } = await startedStore();
		store.openDialog({ kind: "settings" });
		const checkbox = () => /<label class="check"><input type="checkbox"[^>]*\/><span class="check-text">Show ignored files<span class="check-hint">/.exec(render(store))?.[0] ?? null;
		expect(checkbox()).not.toBeNull();
		expect(checkbox()).toContain('checked=""');
		expect(render(store)).toContain("dimmed and labeled Ignored");
		await store.savePreferences({ showIgnoredFiles: false });
		expect(checkbox()).not.toContain('checked=""');
	});

	test("Theme offers every built-in theme with a picture of it, the saved one chosen", async () => {
		const { store } = await startedStore();
		store.openDialog({ kind: "settings", section: "theme" });
		const markup = render(store);
		expect(markup).toContain(">Theme</button>");
		expect(markup).toContain("One theme");
		expect(markup).toContain("Follow the system&#x27;s light or dark setting");
		for (const name of ["Timber Dark", "Timber Light", "Nord", "Gruvbox Dark", "Catppuccin Mocha", "Solarized Dark", "Solarized Light"]) {
			expect(markup).toContain(`<span class="theme-card-name">${name}</span>`);
		}
		expect(markup.match(/class="theme-preview"/g)).toHaveLength(7);
		// Each picture is drawn in its own theme's colors.
		expect(markup).toMatch(/class="theme-preview" style="--bg-app:#2a2f3a;/);
		expect(markup).toMatch(/<label class="theme-card chosen"><input class="theme-card-input" type="radio" name="[^"]+" checked="" value="timber-dark"\/>/);

		await store.savePreferences({ theme: { mode: "system", light: "solarized-light", dark: "nord" } });
		const following = render(store);
		expect(following).toContain("When the system is light");
		expect(following).toContain("When the system is dark");
		expect(following).toMatch(/checked="" value="solarized-light"/);
		expect(following).toMatch(/checked="" value="nord"/);
		expect(following.match(/class="theme-preview"/g)).toHaveLength(14);
	});

	test("Theme lists your own themes after the built-in ones, with Edit, Export, and Delete for each", async () => {
		const { store } = await startedStore();
		store.openDialog({ kind: "settings", section: "theme" });
		expect(render(store)).toContain("None yet. Make one from any theme, or import a theme file someone shared.");
		const mine = { ...findTheme("nord"), id: "custom-mine", name: "Mine" };
		await store.savePreferences({ customThemes: [mine], theme: { mode: "fixed", theme: "custom-mine" } });
		const markup = render(store);
		expect(markup.match(/class="theme-preview"/g)).toHaveLength(8);
		expect(markup).toMatch(/<span class="theme-card-name">Mine<\/span>/);
		expect(markup).toMatch(/checked="" value="custom-mine"/);
		expect(markup).toContain('<span class="custom-theme-name">Mine<span class="custom-theme-tag">In use</span></span>');
		for (const action of ["Edit Mine", "Export Mine", "Delete Mine"]) expect(markup).toContain(`aria-label="${action}"`);
		expect(markup).toContain(">New theme</button>");
		expect(markup).toContain(">Import a theme file</button>");
		// The theme to start from is the one in use.
		expect(markup).toMatch(/<option value="custom-mine" selected="">Mine<\/option>/);
	});

	test("Theme shows Appearance and Your themes as labelled groups, with a card per theme of your own and New theme above them (issue 591)", async () => {
		const { store } = await startedStore();
		store.openDialog({ kind: "settings", section: "theme" });
		const empty = render(store);
		const themeSection = (markup: string) => markup.slice(markup.indexOf(">Theme</h3>"), markup.indexOf("</form>", markup.indexOf(">Theme</h3>")));
		// With none of your own there is the hint and no list.
		expect(themeSection(empty)).not.toContain("custom-theme-cards");
		const description = themeSection(empty).match(/<p class="settings-section-text">([^<]*)<\/p>/)![1]!;
		expect(description.split(". ").length).toBeLessThanOrEqual(2);
		const mine = { ...findTheme("nord"), id: "custom-mine", name: "Mine" };
		const other = { ...findTheme("nord"), id: "custom-other", name: "Other" };
		await store.savePreferences({ customThemes: [mine, other] });
		const section = themeSection(render(store));
		expect([...section.matchAll(/<h4 id="[^"]+" class="settings-group-title">([^<]+)<\/h4>/g)].map(match => match[1])).toEqual(["Appearance", "Your themes"]);
		expect(section.match(/<div role="group" class="settings-group" aria-labelledby="[^"]+" aria-describedby="[^"]+">/g)).toHaveLength(2);
		// Use and the theme cards are rows of the Appearance group's panel.
		const appearance = section.slice(section.indexOf(">Appearance</h4>"), section.indexOf(">Your themes</h4>"));
		expect(appearance).toMatch(/<div class="settings-rows"><fieldset class="settings-choice"><legend class="field-label">Use<\/legend>/);
		expect(appearance).toContain('<fieldset class="theme-grid"><legend class="field-label">Theme</legend>');
		// Your themes: Start from, New theme, and Import above a card for each theme, and no "Export this one".
		const yours = section.slice(section.indexOf(">Your themes</h4>"));
		expect(yours.indexOf(">New theme</button>")).toBeLessThan(yours.indexOf('<ul class="settings-cards custom-theme-cards" aria-label="Your themes">'));
		expect(yours.indexOf(">Import a theme file</button>")).toBeLessThan(yours.indexOf("settings-cards"));
		expect(yours.match(/<li class="settings-card"><div class="settings-card-fields"><div class="custom-theme">/g)).toHaveLength(2);
		for (const action of ["Export Mine", "Export Other"]) expect(yours).toContain(`aria-label="${action}"`);
		expect(section).not.toContain("Export this one");
	});

	test("Layout offers the zoom, with the saved one chosen", async () => {
		const { store } = await startedStore();
		store.openDialog({ kind: "settings" });
		const markup = render(store);
		expect(markup).toMatch(/<label class="field-label" for="[^"]+">Zoom<\/label>/);
		expect(markup).toMatch(/<option value="1" selected="">100%<\/option>/);
		expect(markup).toContain('<option value="1.6">160%</option>');
		await store.savePreferences({ zoom: 1.6, theme: defaultThemeChoice(), customThemes: [] });
		// The zoom's list alone: the Review text size list after it has its own 100% (issue 663).
		const zoomList = render(store).split(">Zoom</label>")[1]!.split(">Review text size</label>")[0]!;
		expect(zoomList).toMatch(/<option value="1.6" selected="">160%<\/option>/);
		expect(zoomList).not.toMatch(/<option value="1" selected="">/);
	});

	test("Layout has one sentence, then Window, Worktree rows, Plan limits, Files, Changes, Issues board, Workspace, and Dialogs as labelled groups, with the fields in that order", async () => {
		const { store } = await startedStore();
		store.openDialog({ kind: "settings", section: "layout" });
		const markup = render(store);
		const start = markup.indexOf('class="settings-section-title">Layout</h3>');
		const section = markup.slice(start, markup.indexOf("</form>", start));
		const description = /<p class="settings-section-text">([^<]*)<\/p>/.exec(section)?.[1] ?? "";
		expect(description.match(/\.(\s|$)/g)).toHaveLength(1);
		expect(description.endsWith(".")).toBe(true);
		const groups = [...section.matchAll(/<div role="group" class="settings-group" aria-labelledby="([^"]+)"[^>]*><div class="settings-group-head"><h4 id="\1" class="settings-group-title">([^<]+)<\/h4>/g)].map(match => match[2]);
		expect(groups).toEqual(["Window", "Worktree rows", "Plan limits", "Files", "Changes", "Issues board", "Workspace", "Dialogs"]);
		expect(section).toContain("Where each agent&#x27;s 5-hour plan limit shows. Turn an agent&#x27;s limits on or off in Agents.");
		expect(section).toContain('<legend class="field-label">Where the limits show</legend>');
		// Each group's fields sit in a panel of its own.
		expect(section.match(/class="settings-rows"/g)).toHaveLength(8);
		// The keyboard reaches the fields in the order they are drawn: no CSS moves them.
		const at = (pattern: string) => section.indexOf(pattern);
		const order = [
			at(">Window</h4>"),
			at('name="sidebar-side"'),
			at('<legend class="field-label">Agent status</legend>'),
			at(">After the name<"),
			at(">Top right<"),
			at(">Zoom</label>"),
			at(">Worktree rows</h4>"),
			at(">Group worktrees by tag<"),
			at('name="worktree-sort"'),
			at(">Plan limits</h4>"),
			at('name="plan-limits-place"'),
			at(">Files</h4>"),
			at(">Show ignored files<"),
			at(">Changes</h4>"),
			at(">Show commit details on hover<"),
			at(">Issues board</h4>"),
			at(">Show the new worktree after Start work<"),
			at(">Workspace</h4>"),
			at(">Copy text when it is selected<"),
			at(">Copy text when it is selected in file tabs<"),
			at(">Dialogs</h4>"),
			at(">Remember each dialog&#x27;s size and place<"),
			at('type="submit"'),
		];
		expect(order.every(index => index > -1)).toBe(true);
		expect(order).toEqual([...order].sort((one, other) => one - other));
	});

	test("Rendering has one sentence, then a Renderer group with the DMA-BUF renderer's choices and its status under them, then a Compositing group", async () => {
		const { store } = await startedStore();
		store.openDialog({ kind: "settings", section: "rendering" });
		const markup = render(store);
		const start = markup.indexOf('class="settings-section-title">Rendering</h3>');
		const section = markup.slice(start, markup.indexOf("</form>", start));
		const description = /<p class="settings-section-text">([^<]*)<\/p>/.exec(section)?.[1] ?? "";
		expect(description.match(/\.(\s|$)/g)).toHaveLength(1);
		const groups = [...section.matchAll(/<div role="group" class="settings-group" aria-labelledby="([^"]+)" aria-describedby="([^"]+)"><div class="settings-group-head"><h4 id="\1" class="settings-group-title">([^<]+)<\/h4><p id="\2" class="settings-group-text">([^<]+)<\/p>/g)];
		expect(groups.map(match => match[3])).toEqual(["Renderer", "Compositing"]);
		expect(groups[0]![4]).toBe("Try another choice when scrolling or typing feels choppy.");
		expect(section.match(/class="settings-rows"/g)).toHaveLength(2);
		// GPU compositing (issue 902): a switch, on by default, with what this run uses under it.
		expect(section).toMatch(/<input type="checkbox" aria-describedby="([^"]+)" name="compositing" checked=""\/><span class="check-text">Composite with the graphics card<span class="check-hint">[^<]+<\/span><\/span><\/label><span id="\1" class="field-hint">Now: on, as chosen\. A change takes effect the next time the app starts\.<\/span>/);
		// The label shows once, as the choice's legend, and the choice is the radio chips other sections use.
		expect(section.match(/DMA-BUF renderer/g)).toHaveLength(1);
		expect(section).toContain('<legend class="field-label">DMA-BUF renderer</legend>');
		const fieldset = /<fieldset class="settings-choice" aria-describedby="([^"]+)">/.exec(section);
		expect(fieldset).not.toBeNull();
		expect([...section.matchAll(/<input type="radio" name="dmabuf"( checked="")? value="([^"]+)"\/><span class="check-text">([^<]+)<\/span>/g)].map(match => [match[2], match[1] !== undefined, match[3]])).toEqual([
			["auto", true, "Auto"],
			["on", false, "On"],
			["off", false, "Off"],
		]);
		// The status, what this run uses and why, describes the choice and sits after it.
		expect(section).toContain(`</fieldset><span id="${fieldset![1]}" class="field-hint">Now: on, Auto kept WebKitGTK&#x27;s default. A change takes effect the next time the app starts.</span>`);
		expect(section).not.toContain('class="settings-row"');
		expect(section).not.toContain("mode-switch");
	});

	test("Rendering shows the saved choice, and its status asks for a restart once it differs from what the app started with", async () => {
		const { store } = await startedStore();
		await store.savePreferences({ dmabuf: "off" });
		store.openDialog({ kind: "settings", section: "rendering" });
		const markup = render(store);
		const start = markup.indexOf('class="settings-section-title">Rendering</h3>');
		const section = markup.slice(start, markup.indexOf("</form>", start));
		expect(section).toContain('<input type="radio" name="dmabuf" checked="" value="off"/>');
		expect(section).not.toContain('checked="" value="auto"');
		expect(section).toContain("Now: on, Auto kept WebKitGTK&#x27;s default. Restart the app to use the saved choice.");
	});

	test("Save is marked unavailable while nothing differs from what is saved, and stays focusable", async () => {
		const { store } = await startedStore();
		store.openDialog({ kind: "settings", section: "layout" });
		expect(render(store)).toContain('<button type="submit" class="button primary" data-reserve="Saving" aria-disabled="true">Save</button>');
	});

	test("each section is a panel named by its entry in the list, and only the chosen one shows", async () => {
		const { store } = await startedStore();
		store.openDialog({ kind: "settings" });
		const markup = render(store);
		const nav = /<button type="button" id="([^"]+)" class="settings-nav-item selected" aria-current="page" aria-controls="([^"]+)"/.exec(markup);
		expect(nav).not.toBeNull();
		expect(markup).toContain(`<div class="settings-panel" id="${nav![2]}" aria-labelledby="${nav![1]}">`);
		// Every other section stays mounted, hidden, so what was typed in it survives a switch.
		expect(markup.match(/class="settings-panel"[^>]*hidden=""/g)?.length).toBe(SETTINGS_SECTIONS.length - 1);
		for (const section of ["terminal", "editor", "agents", "fetch", "about", "executable", "machine", "repository"]) {
			expect(markup).toMatch(new RegExp(`class="settings-panel" id="[^"]*-panel-${section}"[^>]*hidden=""`));
		}
	});

	test("says when the saved settings could not be read", async () => {
		const engine = createMockEngine();
		engine.loadPreferences = async () => {
			throw new Error("permission denied");
		};
		const { store } = await startedStore(engine);
		store.openDialog({ kind: "settings" });
		const markup = render(store);
		expect(markup).toContain("Could not read the saved settings");
		expect(markup).toContain("permission denied");
	});

	test("shows what is saved, and unlike every other dialog opens without a usable Timber, so another can be chosen", async () => {
		const { store } = await startedStore();
		await store.savePreferences({ sidebarSide: "right" });
		store.openDialog({ kind: "settings" });
		expect(render(store)).toContain('<input type="radio" name="sidebar-side" checked="" value="right"/>');

		const { store: waiting } = await startedStore(createMockEngine(sampleRepositories, sampleTimberStatuses["not-found"]));
		waiting.openDialog({ kind: "rebase-worktree", repository: "/work/timber", worktree: "/work/timber" });
		expect(render(waiting)).not.toContain("<dialog");
		waiting.openDialog({ kind: "settings", section: "executable" });
		const markup = render(waiting);
		expect(markup).toContain("settings-dialog");
		expect(markup).toContain("The Timber that comes with the app");
		expect(markup).toContain("Not usable: there is no timber on PATH.");
	});
});
