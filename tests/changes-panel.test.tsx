import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import {
	changesWanted, diffTabLabel, diffTabTitle, isChangesPanelShortcut, reviewButtonLabel, takesChangesPanelKey,
} from "../src/mainview/changes-panel-format";
import { settleTabs } from "../src/mainview/file-view-format";
import { diffShows, diffTabOf } from "./support/doc-tabs";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { type MockFileChange, samplePatch } from "../src/mainview/engine/mock-file-changes";
import { paletteEntries } from "../src/mainview/palette";
import { railButtonId } from "../src/mainview/side-panel-format";
import { runPaletteEntry } from "../src/mainview/palette-run";
import { canToggleSidePanel, changesPanelShown, initialState, offeredSidePanelViews, sidePanelShown, sidePanelView } from "../src/mainview/store/state";
import { onScreen } from "../src/mainview/on-screen";
import { createAppStore } from "../src/mainview/store/store";
import type { FileChange } from "../src/shared/file-changes";
import { notedLines } from "../src/shared/review";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const PRIMARY = sampleRepositories[0]!.worktrees[0]!;
const FEATURE = sampleRepositories[0]!.worktrees[1]!;

const file = (path: string): FileChange => ({ area: "unstaged", kind: "modified", path, previousPath: null, added: null, removed: null, version: "" });
const mock = (change: FileChange): MockFileChange => ({ change, patch: samplePatch(change.path) });
const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const tabIds = (markup: string) => [...markup.matchAll(/role="tab" id="tab-([a-z-]+)"/g)].map(match => match[1]);

/** FEATURE selected, comparing Uncommitted as it does by default, with two changed files on it and none on PRIMARY. */
async function startedStore() {
	const engine = createMockEngine();
	engine.setFileChanges(FEATURE.path, [mock(file("src/a.ts")), mock(file("src/deep/b.ts"))]);
	engine.setFileChanges(PRIMARY.path, [mock(file("README.md"))]);
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	return { engine, store };
}

describe("the side panel's Changes view", () => {
	test("Changes shows, switches to, and hides the panel, and is remembered", async () => {
		const { engine, store } = await startedStore();
		expect(store.toggleSidePanel("changes")).toBe(true);
		expect(changesPanelShown(store.getState())).toBe(true);
		expect(store.toggleSidePanel("files")).toBe(true);
		expect(sidePanelView(store.getState())).toBe("files");
		expect(store.toggleSidePanel("changes")).toBe(true);
		expect(store.toggleSidePanel("changes")).toBe(true);
		expect(sidePanelShown(store.getState())).toBe(false);
		expect(store.toggleSidePanel("changes")).toBe(true);
		await settle();
		expect(await engine.loadLayout()).toMatchObject({ chopsOpen: true, sidePanel: "changes" });
		// Shown from elsewhere, such as the arena's Open changes, it never hides.
		expect(store.showSidePanel("changes")).toBe(true);
		expect(changesPanelShown(store.getState())).toBe(true);
	});

	test("the rail offers Files, Changes, Chops, Bots, Workflows, and Containers, or the same without Chops with chops off, which keeps Changes", async () => {
		const { store } = await startedStore();
		store.toggleSidePanel("changes");
		await settle();
		const views = (markup: string) => [...markup.matchAll(/data-rail-view="([a-z]+)"[^>]* aria-pressed="(true|false)"/g)].map(match => `${match[1]}${match[2] === "true" ? "*" : ""}`);
		expect(views(render(store))).toEqual(["files", "changes*", "chops", "bots", "workflows", "containers"]);
		expect(offeredSidePanelViews(store.getState())).toEqual(["files", "changes", "chops", "bots", "workflows", "containers"]);
		await store.savePreferences({ useChops: false });
		expect(offeredSidePanelViews(store.getState())).toEqual(["files", "changes", "bots", "workflows", "containers"]);
		expect(changesPanelShown(store.getState())).toBe(true);
		expect(canToggleSidePanel(store.getState(), "changes")).toBe(true);
		expect(canToggleSidePanel(store.getState(), "chops")).toBe(false);
		expect(views(render(store))).toEqual(["files", "changes*", "bots", "workflows", "containers"]);
	});

	test("drawn, it holds Refresh and ⋯ in its header, Compare with in its toolbar, the base, the counts, the files, and Review and the commit box at its foot", async () => {
		const { store } = await startedStore();
		store.toggleSidePanel("changes");
		expect(changesWanted(store.getState(), onScreen(store.getState()))).toBe(true);
		await store.readChanges(TIMBER, FEATURE.id);
		const markup = render(store);
		expect(markup).toContain('data-view="changes"');
		expect(markup).not.toContain("changes-compare-label");
		expect(markup).toContain('<div class="changes-compare-switch"><div class="mode-switch" role="radiogroup" aria-label="Compare with"');
		expect(markup).toContain(">Change base…</button>");
		expect(markup).toContain('<span class="changes-count" role="status" title="2 unstaged">2 unstaged<span class="visually-hidden">, 4 lines added, 2 removed</span></span>');
		const order = ['class="side-panel-refresh"', 'aria-label="More changes actions"', "chops-panel-close", 'class="side-panel-toolbar"', "Compare with", 'class="side-panel-pinned"', 'class="commit-box', 'class="changes-count"', 'aria-label="src/deep/b.ts, Modified, Unstaged, 2 lines added, 1 removed"', 'class="side-panel-footer"', '<section class="review-panel" aria-label="Review">'].map(part => markup.indexOf(part.replace('class="side-panel-refresh"', "side-panel-refresh")));
		expect(order.every(at => at >= 0)).toBe(true);
		expect([...order].sort((a, b) => a - b)).toEqual(order);
		expect(markup).toContain('aria-label="Changes panel width"');
		expect(markup).toMatch(new RegExp(`id="${railButtonId("changes")}"[^>]* aria-pressed="true"`));
	});

	test("each file shows its icon before its name, by its own (new) name, in every group, and the row's label is unchanged", async () => {
		const { engine, store } = await startedStore();
		const change = (area: FileChange["area"], kind: FileChange["kind"], path: string, previousPath: string | null = null): FileChange => ({ ...file(path), area, kind, previousPath });
		engine.setFileChanges(FEATURE.path, [
			mock(change("conflicted", "modified", "package.json")),
			mock(change("staged", "renamed", "docs/notes.md", "docs/notes.txt")),
			mock(change("unstaged", "deleted", "src/old.test.ts")),
			mock(change("untracked", "untracked", "scratch/data.unknownext")),
			mock(change("unstaged", "modified", "Dockerfile")),
		]);
		store.toggleSidePanel("changes");
		await store.readChanges(TIMBER, FEATURE.id);
		const markup = render(store);
		const icon = (name: string) => `<img class="change-file-icon" src="/assets/material-icons/${name}.svg" alt="" aria-hidden="true" width="16" height="16" loading="lazy" decoding="async" draggable="false"/>`;
		expect(markup).toContain(`${icon("nodejs")}<span class="change-file-name">package.json</span>`);
		expect(markup).toContain(`${icon("markdown")}<span class="change-file-name">notes.md</span>`);
		expect(markup).toContain(`${icon("test-ts")}<span class="change-file-name">old.test.ts</span>`);
		expect(markup).toContain(`${icon("file")}<span class="change-file-name">data.unknownext</span>`);
		expect(markup).toContain(`${icon("docker")}<span class="change-file-name">Dockerfile</span>`);
		// One icon in every file's button, first, and the label says nothing of it.
		const buttons = markup.match(/<button[^>]*class="change-file[ "][^>]*>.*?<\/button>/g) ?? [];
		expect(buttons).toHaveLength(5);
		for (const button of buttons) {
			expect(button.match(/<img /g)).toHaveLength(1);
			expect(button).toMatch(/^<button[^>]*><img class="change-file-icon"/);
		}
		expect(markup).toContain('aria-label="docs/notes.md, Renamed from docs/notes.txt, Staged, 2 lines added, 1 removed"');
	});

	test("comparing with the base, each file in Changed shows its icon too", async () => {
		const { engine, store } = await startedStore();
		const base = sampleRepositories[0]!.worktrees.find(worktree => worktree.base?.kind === "assigned" || worktree.base?.kind === "commit")!;
		engine.setFileChanges(base.path, [mock({ ...file("src/report.ts"), area: "base" })]);
		store.select(base.id);
		store.showSidePanel("changes");
		await store.readChanges(TIMBER, base.id);
		await store.compareChanges("base");
		const markup = render(store);
		expect(markup).toContain(">Changed<");
		expect(markup).toContain('<img class="change-file-icon" src="/assets/material-icons/typescript.svg" alt="" aria-hidden="true" width="16" height="16" loading="lazy" decoding="async" draggable="false"/><span class="change-file-name">report.ts</span>');
	});

	test("with no worktree selected, it says to pick one", async () => {
		const store = createAppStore(createMockEngine([]), () => () => {});
		store.start();
		await settle();
		store.toggleSidePanel("changes");
		expect(render(store)).toContain("<h3>No worktree selected</h3><p>Pick a worktree in the sidebar to see its changes.</p>");
	});
});

describe("the diff tab", () => {
	test("opens as a tab in the Workspace panes, not the top row, and closes to the chip (issue 746)", async () => {
		const { store } = await startedStore();
		store.toggleSidePanel("changes");
		store.showTab("pull-request");
		await store.readChanges(TIMBER, FEATURE.id);
		await store.selectChangedFile(file("src/deep/b.ts"));
		expect(store.getState().tab).toBe("workspace");
		const opened = diffTabOf(store.getState(), FEATURE.id)!;
		expect(opened).toMatchObject({ worktree: FEATURE.id, file: { area: "unstaged", path: "src/deep/b.ts", previousPath: null }, preview: true });
		expect(store.getState().shownDocs[FEATURE.id]).toBe(opened.id);
		expect(tabIds(render(store))).toEqual(["workspace", "pull-request"]);

		// A single click replaces the preview tab.
		await store.selectChangedFile(file("src/a.ts"));
		expect(Object.keys(store.getState().diffs)).toEqual([opened.id]);
		expect(diffTabOf(store.getState(), FEATURE.id)?.file.path).toBe("src/a.ts");
		expect(store.getState().changes?.selected?.path).toBe("src/a.ts");

		store.closeDiff(opened.id);
		expect(store.getState().tab).toBe("workspace");
		expect(store.getState().diffs).toEqual({});
		expect(store.getState().shownDocs).toEqual({});
		expect(store.getState().changes).toMatchObject({ selected: null, diff: null });
	});

	test("a double click opens a tab of its own, which a single click does not replace", async () => {
		const { store } = await startedStore();
		await store.readChanges(TIMBER, FEATURE.id);
		await store.selectChangedFile(file("src/a.ts"), true);
		const kept = diffTabOf(store.getState(), FEATURE.id)!;
		expect(kept.preview).toBe(false);
		await store.selectChangedFile(file("src/deep/b.ts"));
		expect(Object.values(store.getState().diffs).map(tab => [tab.file.path, tab.preview])).toEqual([["src/a.ts", false], ["src/deep/b.ts", true]]);
		// Opening one that is open already shows its tab.
		await store.selectChangedFile(file("src/a.ts"));
		expect(store.getState().shownDocs[FEATURE.id]).toBe(kept.id);
		expect(Object.keys(store.getState().diffs)).toHaveLength(2);
		// Double-clicking the preview keeps it.
		const preview = Object.values(store.getState().diffs).find(tab => tab.preview)!;
		store.keepTab(preview.id);
		expect(store.getState().diffs[preview.id]?.preview).toBe(false);
	});

	test("belongs to its worktree: another worktree has none, and coming back reads its diff again", async () => {
		const { store } = await startedStore();
		await store.readChanges(TIMBER, FEATURE.id);
		await store.selectChangedFile(file("src/deep/b.ts"));
		store.select(PRIMARY.id);
		expect(store.getState().tab).toBe("workspace");
		expect(render(store)).not.toContain("Diff of src/deep/b.ts");
		await store.readChanges(TIMBER, PRIMARY.id);
		expect(store.getState().changes).toMatchObject({ worktree: PRIMARY.id, selected: null });

		store.select(FEATURE.id);
		// With the side panel hidden, the diff tab that shows alone asks for the changes.
		expect(sidePanelShown(store.getState())).toBe(false);
		expect(changesWanted(store.getState(), onScreen(store.getState()))).toBe(true);
		expect(render(store)).toContain("Reading the diff");
		await store.readChanges(TIMBER, FEATURE.id);
		expect(store.getState().changes?.selected?.path).toBe("src/deep/b.ts");
		const markup = render(store);
		expect(markup).toContain('aria-label="Diff of src/deep/b.ts"');
		expect(markup).toContain('<span class="tab-kind" aria-hidden="true">diff</span>');
		expect(markup).toContain(">Close</button>");
		// Unified | Split is in the diff tab's own header.
		expect(markup).toContain("diff-layout");
	});

	test("a diff tab of a worktree that left the list goes, and its worktree shows its chip", () => {
		const diffs = { "doc-1": { id: "doc-1", worktree: FEATURE.id, file: file("a.ts"), preview: false } };
		const state = { ...initialState, selection: { repository: TIMBER, worktree: FEATURE.id }, repositories: [], diffs, shownDocs: { [FEATURE.id]: "doc-1" } };
		expect(settleTabs(state)).toEqual({ diffs: {}, shownDocs: {} });
		expect(settleTabs({ ...state, repositories: sampleRepositories })).toBeNull();
	});

	test("choosing a note's reference opens its file's diff and marks its lines", async () => {
		const { engine, store } = await startedStore();
		// The file on disk is not the diff's, so its lines are drawn read-only, in the markup.
		engine.setFileChanges(FEATURE.path, [{ ...mock(file("src/a.ts")), text: "saved meanwhile\n" }]);
		store.toggleSidePanel("changes");
		await store.readChanges(TIMBER, FEATURE.id);
		await store.selectChangedFile(file("src/a.ts"));
		const view = store.getState().changes!;
		const diff = view.diff?.outcome === "read" && view.diff.diff.kind === "text" ? view.diff.diff : null;
		const lines = notedLines(diff!.sections[0]!.hunks[0]!.lines, 2, 4)!;
		expect(store.addReviewNote(FEATURE.id, { comparison: view.compared!, file: view.selected!, lines, text: "Why?" })).toBeNull();
		store.closeDiff(diffTabOf(store.getState(), FEATURE.id)!.id);

		const [note] = store.getState().reviews[FEATURE.id]!;
		expect(await store.showReviewNote(FEATURE.id, note!.id)).toBeNull();
		expect(diffShows(store.getState(), FEATURE.id)).toBe(true);
		expect(diffTabOf(store.getState(), FEATURE.id)?.file.path).toBe("src/a.ts");
		expect(render(store).match(/class="diff-line [a-z]+ notable shown"/g)).toHaveLength(3);
	});

	test("choosing the reference of a note made on Base switches from Uncommitted to Base and marks its lines", async () => {
		const { engine, store } = await startedStore();
		engine.setFileChanges(FEATURE.path, [mock({ ...file("src/a.ts"), area: "base" })]);
		store.toggleSidePanel("changes");
		await store.readChanges(TIMBER, FEATURE.id);
		await store.compareChanges("base");
		await store.selectChangedFile({ ...file("src/a.ts"), area: "base" });
		const view = store.getState().changes!;
		const diff = view.diff?.outcome === "read" && view.diff.diff.kind === "text" ? view.diff.diff : null;
		const lines = notedLines(diff!.sections[0]!.hunks[0]!.lines, 2, 4)!;
		expect(store.addReviewNote(FEATURE.id, { comparison: "base", file: view.selected!, lines, text: "Why?" })).toBeNull();
		await store.compareChanges("uncommitted");

		const [note] = store.getState().reviews[FEATURE.id]!;
		expect(await store.showReviewNote(FEATURE.id, note!.id)).toBeNull();
		expect(store.getState().changes?.compared).toBe("base");
		expect(diffTabOf(store.getState(), FEATURE.id)?.file).toMatchObject({ area: "base", path: "src/a.ts" });
		expect(render(store).match(/class="diff-line [a-z]+ notable shown"/g)).toHaveLength(3);
	});
});

describe("the Changes shortcut and palette entry", () => {
	const chord = { type: "keydown", key: "G", ctrlKey: true, shiftKey: true, metaKey: false, altKey: false };

	test("Ctrl+Shift+G or Cmd+Shift+G, and nothing else, is the shortcut", () => {
		expect(isChangesPanelShortcut(chord, false)).toBe(true);
		expect(isChangesPanelShortcut({ ...chord, ctrlKey: false, metaKey: true, key: "g" }, false)).toBe(true);
		expect(isChangesPanelShortcut({ ...chord, shiftKey: false }, false)).toBe(false);
		expect(isChangesPanelShortcut({ ...chord, altKey: true }, false)).toBe(false);
		expect(isChangesPanelShortcut({ ...chord, type: "keyup" }, false)).toBe(false);
		expect(isChangesPanelShortcut({ ...chord, key: "E" }, false)).toBe(false);
	});

	test("is taken only while the Changes view can be shown or hidden, with chops off too", async () => {
		const { store } = await startedStore();
		expect(takesChangesPanelKey(chord, store.getState(), false)).toBe(true);
		await store.savePreferences({ useChops: false });
		expect(takesChangesPanelKey(chord, store.getState(), false)).toBe(true);
		store.openPalette();
		expect(takesChangesPanelKey(chord, store.getState(), false)).toBe(false);
	});

	test("the palette's entry shows the Changes view, and then hides it", async () => {
		const { store } = await startedStore();
		const entry = () => paletteEntries(store.getState()).find(candidate => candidate.id === "action:changes")!;
		expect(entry()).toMatchObject({ label: "Show changes", section: "app", disabledReason: null, action: { kind: "side-panel", view: "changes" } });
		const size = () => ({ cols: 80, rows: 24 });
		store.openPalette();
		// No page here to give the keyboard to: the store's half of the toggle is what counts.
		Object.assign(globalThis, { document: { getElementById: () => null, activeElement: null }, HTMLElement: class {} });
		try {
			runPaletteEntry(store, entry(), size);
			expect(store.getState().dialog).toBeNull();
			expect(changesPanelShown(store.getState())).toBe(true);
			expect(entry().label).toBe("Hide changes");
			runPaletteEntry(store, entry(), size);
			expect(sidePanelShown(store.getState())).toBe(false);
		} finally {
			Reflect.deleteProperty(globalThis, "document");
			Reflect.deleteProperty(globalThis, "HTMLElement");
		}
	});
});

describe("words of the Changes view and the diff tab", () => {
	test("name the tab after the file, with its path and any rename in the tooltip", () => {
		expect(diffTabLabel(file("src/deep/b.ts"))).toBe("b.ts");
		expect(diffTabLabel(file("README.md"))).toBe("README.md");
		expect(diffTabTitle(file("src/a.ts"))).toBe("Diff of src/a.ts");
		expect(diffTabTitle({ path: "src/new.ts", previousPath: "src/old.ts" })).toBe("Diff of src/new.ts, renamed from src/old.ts");
	});

	test("say what the Review button does", () => {
		expect(reviewButtonLabel(1)).toBe("Review, 1 review note. Show the Changes view");
	});
});
