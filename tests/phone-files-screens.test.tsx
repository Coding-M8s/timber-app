import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { FolderEntry } from "../src/shared/worktree-folders";
import type { WorktreeFileResult } from "../src/shared/worktree-files";
import type { PhoneEngine } from "../src/shared/phone/methods";
import { createMockEngine } from "../src/mainview/engine/mock";
import type { FolderListing } from "../src/mainview/file-tree";
import { unreadList } from "../src/phone/files-format";
import { idleText } from "../src/phone/text-search-state";
import { type IconLookup, NO_ICONS } from "../src/phone/use-file-icons";
import type { Files } from "../src/phone/use-files";
import { FilePreview } from "../src/phone/screens/FilePreview";
import { createFileDrafts, memoryDrafts } from "../src/phone/file-drafts";
import { FileScreen } from "../src/phone/screens/FileScreen";
import { EditNotes, FileEditor } from "../src/phone/screens/FileEditor";
import { baseOf } from "../src/phone/edit-session";
import type { FileEdit } from "../src/phone/use-file-edit";
import { FilesPanel } from "../src/phone/screens/FilesPanel";

/**
 * The Files tab, the preview, and the File screen as they first draw, in Bun,
 * so the functions the browser tests run in Chrome are measured too (see
 * docs/architecture.md, "Test coverage for Fallow"). What a tap does is in
 * phone-files-browser.test.ts.
 */

const ignore = () => {};
const entry = (path: string, kind: FolderEntry["kind"], ignored = false): FolderEntry => ({ name: path.split("/").at(-1)!, path, kind, ignored });
const listing = (entries: FolderEntry[] | null, more: Partial<FolderListing> = {}): FolderListing => ({ entries, more: 0, reading: false, failure: null, ...more });
const none: Files["text"] = { state: idleText(), again: ignore };
const base = (): Files => ({
	tree: { repository: "/r", worktree: "/w", expanded: [], listings: {} }, refreshing: false, search: "", list: unreadList(), finding: false, mode: "names", wholeWord: false, text: none,
	recent: [], lastOpened: null, opened: null, onGone: undefined, ready: true, places: { current: { tree: 0, names: 0, text: 0 } }, fileTop: { current: null },
	toggle: ignore, foldAll: ignore, setSearch: ignore, setFinding: ignore, setMode: ignore, setWholeWord: ignore, open: ignore, step: ignore, close: ignore, refresh: ignore,
});
const panel = (files: Partial<Files>, icons: IconLookup = NO_ICONS) => renderToStaticMarkup(<FilesPanel files={{ ...base(), ...files }} icons={icons} />);
const tree = (listings: Record<string, FolderListing>, expanded: string[] = []): Files["tree"] => ({ repository: "/r", worktree: "/w", expanded, listings });

describe("the Files tab as it first draws", () => {
	test("the tree: an open folder with its file, a closed one, an ignored file, and a link", () => {
		const markup = panel({ tree: tree({ "": listing([entry("src", "folder"), entry("docs", "folder"), entry(".env", "file", true), entry("away", "link")]), src: listing([entry("src/a.ts", "file")]) }, ["src"]) });
		expect(markup).toContain('data-open="true"');
		expect(markup.match(/data-tree-path="[^"]+"/g)).toEqual(['data-tree-path="src"', 'data-tree-path="src/a.ts"', 'data-tree-path="docs"', 'data-tree-path=".env"', 'data-tree-path="away"']);
		expect(markup.match(/aria-expanded="\w+"/g)).toEqual(['aria-expanded="true"', 'aria-expanded="false"']);
		expect(markup.match(/data-ignored="true"/g)).toHaveLength(1);
		expect(markup).toContain('<span class="ignored-mark">link</span>');
	});

	test("a folder that could not be read says why under it, and one still being read says so", () => {
		const markup = panel({ tree: tree({ "": listing([entry("src", "folder"), entry("docs", "folder")]), src: listing(null, { failure: "No permission" }) }, ["src", "docs"]) });
		expect(markup).toContain('role="alert"');
		expect(markup).toContain("No permission");
		expect(markup).toContain("Reading<");
	});

	test("a line stands in for the tree until it is read, or when it could not be", () => {
		expect(panel({})).toContain("Reading files…");
		expect(panel({ tree: tree({ "": listing(null, { failure: "Gone" }) }) })).toContain('<p class="repository-problem" role="alert" data-list="tree">Gone</p>');
	});

	test("matches replace the tree while there is text, with their folder, an ignored one marked, and the note of a cut-off list", () => {
		const list = { ...unreadList(), files: [{ path: "src/app.ts", ignored: false }, { path: "app.log", ignored: true }], complete: false };
		const markup = panel({ search: "app", finding: true, list });
		expect(markup).not.toContain('data-list="tree"');
		expect(markup.match(/data-file-path="[^"]+"/g)?.sort()).toEqual(['data-file-path="app.log"', 'data-file-path="src/app.ts"']);
		expect(markup).toContain('<span class="file-folder">src</span>');
		expect(markup).toContain('<span class="ignored-mark">ignored</span>');
		expect(markup).toContain("Some files are not listed");
	});

	test("a search with no match, and one whose list could not be read, say so", () => {
		expect(panel({ search: "zzz", finding: true, list: { ...unreadList(), files: [] } })).toContain("No files match");
		expect(panel({ search: "a", finding: true, list: { ...unreadList(), problem: "Git failed" } })).toContain('<p class="repository-problem" role="alert">Git failed</p>');
	});
});

describe("the preview as it first draws", () => {
	const preview = (result: WorktreeFileResult) => renderToStaticMarkup(<FilePreview result={result} path="a.ts" />);
	const read = (content: Extract<WorktreeFileResult, { outcome: "read" }>["content"]) => ({ outcome: "read" as const, path: "a.ts", content }) satisfies WorktreeFileResult;

	test("a text's lines with their numbers", () => {
		const markup = preview(read({ kind: "text", text: "one\ntwo", lines: 2 }));
		expect(markup).toContain('data-file="text"');
		expect(markup).toContain('<span class="file-no" aria-hidden="true">2</span><span class="file-code">two</span>');
	});

	test("a picture with its caption", () => {
		const markup = preview(read({ kind: "image", type: "png", data: "AAAA", bytes: 2048 }));
		expect(markup).toContain('data-file="image"');
		expect(markup).toContain("PNG · 2 KB");
	});

	test("one line for a file that is not shown, an alert when something went wrong", () => {
		expect(preview(read({ kind: "binary" }))).toContain('role="status">Binary file, not shown');
		expect(preview({ outcome: "failed", message: "Disk error" })).toContain('role="alert">The file could not be read. Disk error');
	});
});

test("the File screen first draws the path, that it is read-only, and that the file is being read", () => {
	const markup = renderToStaticMarkup(<FileScreen engine={createMockEngine() as unknown as PhoneEngine} repository="/r" worktree="/w" path="src/a.ts" onBack={ignore} status="connected" reloadTick={0} drafts={createFileDrafts(memoryDrafts())} />);
	expect(markup).toContain('data-screen="file"');
	expect(markup).toContain("src/a.ts");
	expect(markup).toContain("Read-only");
	expect(markup).toContain("Reading file…");
});

describe("icons, the bar over the tree, and the search of issue 915", () => {
	const icons: IconLookup = (name, kind, open) => `${kind}-${name}${open ? "-open" : ""}`;
	const open = tree({ "": listing([entry("src", "folder"), entry("a.md", "file"), entry("away", "link")]), src: listing([entry("src/b.ts", "file")]) }, ["src"]);

	test("each row has its icon, a folder open or closed, a link as a file, and a blank box while there is none", () => {
		const markup = panel({ tree: open }, icons);
		expect(markup).toContain("/assets/material-icons/folder-src-open.svg");
		expect(markup).toContain("/assets/material-icons/file-away.svg");
		expect(markup).toContain("/assets/material-icons/file-b.ts.svg");
		expect(panel({ tree: open })).toContain('<span class="row-icon" aria-hidden="true"></span>');
		expect(panel({ tree: open })).not.toContain("<img");
	});

	test("the bar names the worktree, offers Up and Fold all at 44px buttons, and Up is off at the top", () => {
		const markup = panel({ tree: open });
		expect(markup).toContain('data-bar="path"');
		expect(markup).toContain("<bdi dir=\"ltr\">w</bdi>");
		expect(markup).toContain('aria-label="Fold all folders"');
		expect(markup).toMatch(/data-bar="up"[^>]*disabled/);
		expect(markup).not.toMatch(/data-bar="fold"[^>]*disabled/);
		expect(panel({ tree: tree({ "": listing([entry("src", "folder")]) }) })).toMatch(/aria-label="Fold all folders" disabled/);
	});

	test("finding replaces the bar with Names and Text, and Whole word only for Text", () => {
		const names = panel({ finding: true });
		expect(names).toContain('data-mode="names" aria-pressed="true"');
		expect(names).not.toContain("Whole word");
		expect(names).not.toContain('data-bar="up"');
		const text = panel({ finding: true, mode: "text", wholeWord: true });
		expect(text).toContain('data-toggle="whole-word" aria-pressed="true"');
		expect(text).toContain('aria-label="Search the text of every file"');
		expect(names).toContain('aria-label="Search files by name"');
	});

	test("the x says Close the search when the field is empty and Clear the search with text", () => {
		expect(panel({ finding: true })).toContain('aria-label="Close the search"');
		expect(panel({ finding: true, search: "a" })).toContain('aria-label="Clear the search"');
		expect(panel({})).not.toContain("file-search-clear");
	});

	test("nothing typed lists the recent files that are still listed, or says where they will show", () => {
		const list = { ...unreadList(), files: [{ path: "src/a.ts", ignored: false }, { path: "b.md", ignored: false }] };
		const markup = panel({ finding: true, list, recent: ["b.md", "gone.ts"] }, icons);
		expect(markup).toContain("Recently opened");
		expect(markup.match(/data-file-path="[^"]+"/g)).toEqual(['data-file-path="b.md"']);
		expect(panel({ finding: true, list })).toContain("Files you open show here.");
		// Before the list arrives the recent files show as they are.
		expect(panel({ finding: true, recent: ["x/y.ts"] })).toContain('data-file-path="x/y.ts"');
	});

	const match = (path: string, line: number, text: string) => ({ path, line, column: 1, text, cutBefore: false, cutAfter: false });
	const text = (state: Partial<Files["text"]["state"]>, search = "needle") => panel({ finding: true, mode: "text", search, text: { state: { ...idleText(), ...state }, again: ignore } }, icons);
	const found = { query: "needle", wholeWord: false, cut: null, matches: [match("src/a.ts", 3, "  a needle here"), match("src/a.ts", 9, "needle again"), match("b.md", 1, "needle")] };

	test("text results by file: a header with icon, name, folder and count, a row per line with the match marked", () => {
		const markup = text({ found });
		expect(markup).toContain("3 matches in 2 files");
		expect(markup.match(/data-text-file="[^"]+"/g)).toEqual(['data-text-file="src/a.ts"', 'data-text-file="b.md"']);
		expect(markup.match(/data-text-line="\d+"/g)).toEqual(['data-text-line="3"', 'data-text-line="9"', 'data-text-line="1"']);
		expect(markup).toContain("<mark>needle</mark>");
		expect(markup).toContain('<span class="text-count-badge">2</span>');
		expect(markup).toContain("/assets/material-icons/file-a.ts.svg");
	});

	test("the count line says Searching while the old rows stay, and a cut, no match, an interruption, and a failure say so", () => {
		expect(text({ found, searching: true })).toMatch(/Searching…[\s\S]*data-text-file="src\/a.ts"/);
		expect(text({ found: { ...found, cut: "matches" } })).toContain("Only the first 500 matches are shown.");
		expect(text({ found: { ...found, matches: [] } })).toContain("No file holds &quot;needle&quot;.");
		expect(text({ found: { ...found, matches: [], wholeWord: true } })).toContain("No file holds &quot;needle&quot; as a whole word.");
		expect(text({ interrupted: true })).toContain("The search was interrupted. Pull down to search again.");
		expect(text({ problem: "Git went away." })).toContain('role="alert">Git went away.');
		expect(text({}, "")).toContain("Type some text to search for.");
	});
});

describe("the File screen of issue 915", () => {
	const engine = createMockEngine() as unknown as PhoneEngine;
	const screen = (props: Partial<Parameters<typeof FileScreen>[0]> = {}) => renderToStaticMarkup(<FileScreen engine={engine} repository="/r" worktree="/w" path="src/a.ts" onBack={ignore} status="connected" reloadTick={0} drafts={createFileDrafts(memoryDrafts())} {...props} />);

	test("the stepper, Copy path, and Diff are drawn only when they have something to do", () => {
		expect(screen()).not.toContain("diff-nav");
		expect(screen()).not.toContain("Copy path");
		expect(screen()).not.toContain('data-action="diff"');
		const steps = { previous: null, next: { path: "b.ts", line: null }, position: 1, total: 7 };
		const markup = screen({ steps, onStep: ignore, device: { clipboard: { copy: async () => true } }, onDiff: ignore });
		expect(markup).toContain("1 of 7");
		expect(markup).toMatch(/data-step="previous"[^>]*disabled/);
		expect(markup).not.toMatch(/data-step="next"[^>]*disabled/);
		expect(markup).toContain('aria-label="Copy path"');
		expect(markup).toContain('data-action="diff"');
		expect(markup).toContain('role="status"');
	});

	test("a file at a line tints that line, clamped to the last, and a file with no line tints none", () => {
		const read = (text: string) => ({ outcome: "read" as const, path: "a.ts", content: { kind: "text" as const, text, lines: text.split("\n").length } });
		const draw = (line: number | null) => renderToStaticMarkup(<FilePreview result={read("one\ntwo\nthree")} path="a.ts" line={line} />);
		expect(draw(2).match(/data-target-line="true"/g)).toHaveLength(1);
		expect(draw(2)).toMatch(/data-target-line="true"><span class="file-no" aria-hidden="true">2<\/span>/);
		expect(draw(99)).toMatch(/data-target-line="true"><span class="file-no" aria-hidden="true">3<\/span>/);
		expect(draw(null)).not.toContain("data-target-line");
		expect(renderToStaticMarkup(<FilePreview result={read("one")} path="a.ts" />)).not.toContain("data-target-line");
	});
});

describe("the editor of issue 823 as it first draws", () => {
	const engine = createMockEngine() as unknown as PhoneEngine;
	const place = { repository: "/r", worktree: "/w", path: "src/a.ts" };
	const editor = (allowed: boolean | null, status: "connected" | "not-connected" = "connected") => renderToStaticMarkup(
		<FileEditor engine={engine} place={place} start={{ text: "one\n", base: baseOf("one\n") }} line={1} read={null} saves={{ current: 0 }} drafts={createFileDrafts(memoryDrafts())} reread={ignore} status={status} allowed={allowed} onClose={ignore} />,
	);

	test("the header says the editor is opening, Save and the tools are off, and a refused phone says so", () => {
		const markup = editor(null);
		expect(markup).toContain("Opening the editor");
		expect(markup).toMatch(/class="button-small file-save"[^>]*disabled/);
		expect(markup).toContain('aria-label="Editing"');
		expect(markup).not.toContain("edit-note");
		expect(editor(false)).toContain('class="edit-note" role="status"');
		expect(editor(true, "not-connected")).not.toContain("edit-note");
	});

	const edit = (change: Partial<FileEdit>): FileEdit => ({
		host: { current: null }, editor: { current: null }, ready: true, report: { dirty: true, canUndo: false, canRedo: false, lines: 1, found: null },
		saving: false, saved: false, reloaded: false, trouble: null, problem: null, save: ignore, takeDisk: () => true, saveOver: ignore, keep: ignore, ...change,
	});
	const notes = (change: Partial<FileEdit>, canSave = true, allowed: boolean | null = true) =>
		renderToStaticMarkup(<EditNotes edit={edit(change)} path="src/a.ts" allowed={allowed} canSave={canSave} onClose={ignore} />);
	const conflict = { kind: "conflict" as const, disk: "theirs" };

	test("each thing that stands between the edit and a save has its note", () => {
		expect(notes({})).toBe("");
		expect(notes({ trouble: conflict })).toContain('data-label="conflict"');
		expect(notes({ trouble: conflict })).toContain("src/a.ts changed on the desktop");
		expect(notes({ trouble: conflict })).not.toMatch(/disabled=""[^>]*>Save mine over it/);
		expect(notes({ trouble: conflict }, false)).toMatch(/disabled=""[^>]*>Save mine over it/);
		expect(notes({ trouble: conflict, saving: true })).toMatch(/disabled=""[^>]*>Save mine over it/);
		expect(notes({ trouble: { kind: "lost", why: "It is gone." } })).toContain("It is gone. Your edits are kept on this phone.");
		expect(notes({ problem: "No room." })).toContain('class="edit-note edit-problem" role="alert">No room.');
		expect(notes({ reloaded: true })).toContain("This file changed on the desktop and was read again.");
		expect(notes({}, false, false)).toContain('class="edit-note" role="status"');
	});
});
