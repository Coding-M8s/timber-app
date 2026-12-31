import { describe, expect, test } from "bun:test";
import { createFileDrafts, memoryDrafts } from "../src/phone/file-drafts";
import { renderToStaticMarkup } from "react-dom/server";
import { browserSampleTags, sampleRepositories } from "../src/mainview/engine/mock";
import { colorSheet, headerTarget, saveOutcome, saveProblem, tagSheet } from "../src/phone/color-sheet";
import { appearanceTheme } from "../src/phone/appearance";
import { NO_DRAG } from "../src/phone/move-held";
import type { PressedPart } from "../src/phone/press";
import { ColorSheet, ColorSheetHost } from "../src/phone/screens/ColorSheet";
import { SettingsScreen } from "../src/phone/screens/SettingsScreen";
import { WorkspaceList, type WorkspaceListProps } from "../src/phone/screens/WorkspaceRows";
import { DEFAULT_ROW_ARRANGEMENT } from "../src/shared/row-sort";
import { type RepositoryGroups } from "../src/shared/repository-groups";
import { type SidebarTags, emptySidebarTags } from "../src/shared/worktree-tags";
import { noRemovals } from "./support/phone-removals";

/*
 * The Workspace list's colors and the sheet that picks them (issue 912), as markup and as data, with no page: what a
 * row and a header are drawn with, what is read out, and what the sheet offers and says.
 */

const ignore = () => undefined;
const [timber, apiServer] = sampleRepositories;
const worktreeOf = (name: string) => timber!.worktrees.find(worktree => worktree.path.endsWith(name))!;
const experiment = worktreeOf("fix-macos-portability");
const groups: RepositoryGroups = { groups: [{ id: "group-1", name: "Clients", color: 2 }], membership: { [apiServer!.path]: "group-1" } };
const theme = appearanceTheme("light", false);

const listProps = (over: Partial<WorkspaceListProps> = {}): WorkspaceListProps => ({
	repositories: sampleRepositories, sessions: [], tags: browserSampleTags.tags, sidebarTags: browserSampleTags.sidebarTags, rowArrangement: DEFAULT_ROW_ARRANGEMENT, pullRequests: {}, fetches: {}, arenas: {}, dispatches: {}, groups,
	fetchAsked: new Set(), fetchNotes: {}, connected: true, now: Date.now(), onOpen: ignore, onOpenArena: ignore, onOpenPullRequest: ignore, onOpenReview: ignore, onPush: ignore, onFetch: ignore, onNewWorktree: ignore, onIssues: ignore, removals: [], permissions: null, cleanUpAsked: null, onCleanUp: ignore,
	folded: [], onToggleFold: ignore, theme, look: NO_DRAG, onPress: ignore, ...over,
});

/** One element of the markup, from its opening tag to the next element of the same kind: enough to read its attributes. */
const tagOf = (markup: string, marker: string) => {
	const at = markup.indexOf(marker);
	expect(at).toBeGreaterThan(-1);
	return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
};

describe("a row and a header of the Workspace list, drawn in color (issue 912)", () => {
	const markup = renderToStaticMarkup(<WorkspaceList {...listProps()} />);

	test("a tagged row has its tag's color as --tag from the desktop's own style, a name read out, and the parts a press is found by", () => {
		const row = tagOf(markup, `data-worktree-path="${experiment.path}"`);
		expect(row).toContain('style="--tag:var(--tag-3)"');
		expect(row).toContain('data-press="worktree"');
		expect(row).toContain(`data-press-repository="${timber!.path}"`);
		expect(row).toContain(`data-press-worktree="${experiment.path}"`);
		const button = tagOf(markup, `data-path="${experiment.path}"`);
		expect(button).toContain('aria-label="fix/macos-portability Worktree, Tag: Experiment"');
		// The stripe has no color of its own: the style of its row gives it one.
		expect(tagOf(markup, '<span class="stripe"')).not.toContain("style=");
		// A row with no tag of its own is Work, with Work's color and its name.
		const work = tagOf(markup, `data-path="${timber!.worktrees.find(worktree => worktree.primary)!.path}"`);
		expect(work).toContain("Tag: Work");
	});

	test("a header with a color has --tag, its class, and its press attributes, and one with none is as it was", () => {
		expect(markup).toContain(`<div class="repository-head colored" style="--tag:var(--tag-3)" data-press="repository" data-press-repository="${timber!.path}">`);
		expect(markup).toContain('<div class="repository-group-header colored" style="--tag:var(--tag-2)" data-press="group" data-press-group="group-1">');
		const uncolored = renderToStaticMarkup(<WorkspaceList {...listProps({ sidebarTags: emptySidebarTags() })} />);
		expect(uncolored).not.toContain("colored");
		expect(uncolored).not.toContain("--tag:var(--tag-3)");
		expect(uncolored).toContain(`<div class="repository-head" data-press="repository" data-press-repository="${timber!.path}">`);
	});

	test("a repository's name says its header's color in words, and nothing when it has none", () => {
		const button = tagOf(markup, `data-fold="${timber!.path}"`);
		const id = /aria-describedby="([^" ]*)"/.exec(button)![1]!;
		expect(markup).toContain(`<span id="${id}" hidden="">Color: Color 3.</span>`);
		const none = renderToStaticMarkup(<WorkspaceList {...listProps({ sidebarTags: emptySidebarTags() })} />);
		expect(tagOf(none, `data-fold="${timber!.path}"`)).not.toContain("aria-describedby");
	});

	test("a group's name is a button that says its color in words and tells the list when it is pressed", () => {
		const button = tagOf(markup, 'class="repository-group-name"');
		expect(button).toContain("<button");
		expect(button).toContain('aria-label="Clients, Color 2. Press to change it."');
		const none = renderToStaticMarkup(<WorkspaceList {...listProps({ sidebarTags: emptySidebarTags() })} />);
		expect(tagOf(none, 'class="repository-group-name"')).toContain('aria-label="Clients, no color. Press to change it."');
	});

	test("a custom color has its own tint, from the theme that shows, as the desktop's tagStyle gives it", () => {
		const custom: SidebarTags = { ...emptySidebarTags(), repositories: { [timber!.path]: "#ff7a00" } };
		const light = renderToStaticMarkup(<WorkspaceList {...listProps({ sidebarTags: custom, theme: appearanceTheme("light", false) })} />);
		const dark = renderToStaticMarkup(<WorkspaceList {...listProps({ sidebarTags: custom, theme: appearanceTheme("dark", false) })} />);
		const head = (page: string) => /<div class="repository-head colored" style="([^"]*)"/.exec(page)![1]!;
		expect(head(light)).toMatch(/^--tag:#ff7a00;--tag-tint:\d+%$/);
		expect(head(dark)).toMatch(/^--tag:#ff7a00;--tag-tint:\d+%$/);
	});
});

describe("the sheet of a worktree and of a header (issue 912)", () => {
	const part = { kind: "worktree", repository: timber!, worktree: experiment } satisfies PressedPart;
	const header = { kind: "repository", repository: timber! } satisfies PressedPart;

	test("a worktree's sheet has every saved tag with its color and the tag it has pressed, in the desktop's menu items", () => {
		const sheet = tagSheet(browserSampleTags.tags, browserSampleTags.sidebarTags, part);
		expect(sheet.title).toBe("Tag of fix/macos-portability");
		expect(sheet.note).toBe("Tag: Experiment now.");
		expect(sheet.choices.map(choice => [choice.label, choice.choice, choice.checked])).toEqual([
			["Work", "work", false], ["Review", "review", false], ["Experiment", "tag-1", true], ["Docs", "tag-2", false], ["Release", "tag-3", false],
		]);
		expect(sheet.choices.map(choice => choice.swatch)).toEqual(browserSampleTags.tags.map(tag => tag.color));
	});

	test("a header's sheet has the five colors, Custom..., and No color, with the color it has pressed and said in words", () => {
		const sheet = colorSheet(browserSampleTags.sidebarTags, header);
		expect(sheet.title).toBe("Color of timber");
		expect(sheet.note).toBe("Color: Color 3 now.");
		expect(sheet.choices.map(choice => [choice.label, choice.checked])).toEqual([["Color 1", false], ["Color 2", false], ["Color 3", true], ["Color 4", false], ["Color 5", false], ["Custom...", false], ["No color", false]]);
		expect(sheet.choices.map(choice => choice.choice)).toEqual([
			{ kind: "color", color: 1 }, { kind: "color", color: 2 }, { kind: "color", color: 3 }, { kind: "color", color: 4 }, { kind: "color", color: 5 }, { kind: "custom" }, { kind: "color", color: null },
		]);
		const none = colorSheet(emptySidebarTags(), header);
		expect(none.note).toBe("Color: none now.");
		expect(none.choices.at(-1)).toMatchObject({ label: "No color", swatch: "none", checked: true });
		const own = colorSheet({ ...emptySidebarTags(), repositories: { [timber!.path]: "#12ab34" } }, header);
		expect(own.note).toBe("Color: Custom color #12ab34 now.");
		expect(own.choices.find(choice => choice.id === "color-custom")).toMatchObject({ checked: true, swatch: "#12ab34" });
		// A group is named by its own name and set by its id.
		const group = { kind: "group", group: groups.groups[0]! } satisfies PressedPart;
		expect(colorSheet(browserSampleTags.sidebarTags, group).title).toBe("Color of Clients");
		expect(headerTarget(group)).toEqual({ kind: "group", id: "group-1" });
		expect(headerTarget(header)).toEqual({ kind: "repository", path: timber!.path });
	});

	test("says a refusal in the desktop's words, and a failure to hear back in the error's", () => {
		expect(saveProblem("the color", { outcome: "unknown" })).toBe("Could not set the color: the repository, group, arena, or tag is no longer there.");
		expect(saveProblem("the tag", { outcome: "overridden" })).toContain("TIMBER_APP_REPOS");
		expect(saveProblem("the tag", { outcome: "failed", message: "Disk full." })).toBe("Could not set the tag: Disk full.");
		expect(saveProblem("the color", new Error("Timber did not answer in time."))).toBe("Could not set the color: Timber did not answer in time.");
		expect(saveProblem("the color", { outcome: "saved", tags: emptySidebarTags() })).toBe("");
	});

	test("a save ends with nothing to say when the desktop saved it, and in the same words when it refused or did not answer", async () => {
		expect(await saveOutcome("the tag", async () => ({ outcome: "saved", tags: emptySidebarTags() }))).toBeNull();
		expect(await saveOutcome("the color", async () => ({ outcome: "unknown" }))).toBe(saveProblem("the color", { outcome: "unknown" }));
		expect(await saveOutcome("the color", async () => {
			throw new Error("Timber did not answer in time.");
		})).toBe("Could not set the color: Timber did not answer in time.");
		expect(await saveOutcome("the tag", () => Promise.reject("gone"))).toBe("Could not set the tag: gone");
	});

	test("the sheet draws each choice as a pressable chip with its words, and while the phone is not connected the choices are off and it says why", () => {
		const props = { part, tags: browserSampleTags.tags, sidebarTags: browserSampleTags.sidebarTags, engine: null, pullRequests: undefined, onCleanUp: ignore, onRemove: ignore, onClose: ignore, move: { list: { repositories: sampleRepositories, tags: browserSampleTags.tags, sidebarTags: browserSampleTags.sidebarTags, rowArrangement: DEFAULT_ROW_ARRANGEMENT, groups, folded: [] }, running: false, problem: null, onMove: ignore, onDismiss: ignore } };
		const off = renderToStaticMarkup(<ColorSheet {...props} connected={false} />);
		expect(off).toContain('data-sheet="color"');
		expect(off).toContain("Not connected to Timber, so nothing can be changed.");
		expect(off.match(/<button[^>]*class="chip"[^>]*disabled/g)).toHaveLength(5);
		expect(off).toContain('data-choice="tag:tag-1" aria-pressed="true"');
		expect(off).toContain("Tag: Experiment now.");
		const on = renderToStaticMarkup(<ColorSheet {...props} connected engine={{} as never} />);
		expect(on).not.toContain("Not connected");
		expect(on).not.toMatch(/<button[^>]*class="chip"[^>]*disabled/);
		const colors = renderToStaticMarkup(<ColorSheet {...props} part={header} connected engine={{} as never} />);
		expect(colors).toContain('data-choice="color-3" aria-pressed="true"');
		expect(colors).toContain('data-choice="color-custom"');
		expect(colors).toContain('data-choice="color-none"');
		// The host draws the sheet only while something is pressed.
		const moves = { running: false, problem: null, said: "", run: async () => {}, step: async () => {}, note: ignore, dismiss: ignore };
		const host = (pressed: PressedPart | null, problem: string | null = null) => renderToStaticMarkup(
			<ColorSheetHost tags={props.tags} sidebarTags={props.sidebarTags} engine={null} connected sessions={[]} pullRequests={{}} drafts={createFileDrafts(memoryDrafts())} removals={noRemovals} onReadAgain={ignore} press={{ list: props.move.list, look: NO_DRAG, moves: { ...moves, problem }, part: pressed, open: ignore, close: ignore }} />,
		);
		expect(host(null)).not.toContain("data-sheet");
		expect(host(part)).toContain('data-sheet="color"');
		// Why a move did not happen is said once: in the sheet while it is open, and under the list while it is not.
		for (const pressed of [null, part]) expect(host(pressed, "Not saved.").match(/data-problem="move"/g)).toHaveLength(1);
	});
});

describe("the Settings row for Worktree colors (issue 912)", () => {
	test("is a two option switch with the choice checked, the note, and nothing sent to the desktop", () => {
		for (const colors of ["full", "edge"] as const) {
			const markup = renderToStaticMarkup(<SettingsScreen orchestration={{ on: false, desktop: null, change: () => undefined }} status="connected" push={null} colors={colors} onChangeColors={ignore} onBack={ignore} onDisconnect={ignore} />);
			expect(markup).toContain('data-colors-row="settings"');
			expect(markup).toContain("Worktree colors");
			expect(markup).toContain("Full color");
			expect(markup).toContain("Left edge only");
			expect(markup).toContain("Tap More (⋯) on a worktree or a header in the list to pick its tag or color, or press and hold it. This choice stays on this phone.");
			const checked = [...markup.matchAll(/<input class="mode-radio" type="radio"[^>]*?(checked="")?[^>]*>/g)].map(found => found[0]!.includes("checked"));
			expect(checked).toEqual(colors === "full" ? [true, false] : [false, true]);
		}
		// The row sits after Notify this phone's place and before Disconnect.
		const markup = renderToStaticMarkup(<SettingsScreen orchestration={{ on: false, desktop: null, change: () => undefined }} status="demo" push={null} colors="full" onChangeColors={ignore} onBack={ignore} onDisconnect={ignore} />);
		expect(markup.indexOf("Worktree colors")).toBeLessThan(markup.indexOf("Leave the demo"));
	});
});
