import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { FolderEntry } from "../src/shared/worktree-folders";
import type { WorktreeFileResult } from "../src/shared/worktree-files";
import type { PhoneEngine } from "../src/shared/phone/methods";
import { createMockEngine } from "../src/mainview/engine/mock";
import type { FolderListing } from "../src/mainview/file-tree";
import { unreadList } from "../src/phone/files-format";
import type { Files } from "../src/phone/use-files";
import { FilePreview } from "../src/phone/screens/FilePreview";
import { FileScreen } from "../src/phone/screens/FileScreen";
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
const panel = (files: Partial<Files>) => renderToStaticMarkup(
	<FilesPanel files={{ tree: { repository: "/r", worktree: "/w", expanded: [], listings: {} }, refreshing: false, search: "", list: unreadList(), opened: null, scrollTop: { current: 0 }, toggle: ignore, setSearch: ignore, setOpened: ignore, refresh: ignore, ...files }} />,
);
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
		const markup = panel({ search: "app", list });
		expect(markup).not.toContain('data-list="tree"');
		expect(markup.match(/data-file-path="[^"]+"/g)?.sort()).toEqual(['data-file-path="app.log"', 'data-file-path="src/app.ts"']);
		expect(markup).toContain('<span class="file-folder">src</span>');
		expect(markup).toContain('<span class="ignored-mark">ignored</span>');
		expect(markup).toContain("Some files are not listed");
	});

	test("a search with no match, and one whose list could not be read, say so", () => {
		expect(panel({ search: "zzz", list: { ...unreadList(), files: [] } })).toContain("No files match");
		expect(panel({ search: "a", list: { ...unreadList(), problem: "Git failed" } })).toContain('<p class="repository-problem" role="alert">Git failed</p>');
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
	const markup = renderToStaticMarkup(<FileScreen engine={createMockEngine() as unknown as PhoneEngine} repository="/r" worktree="/w" path="src/a.ts" onBack={ignore} status="connected" reloadTick={0} />);
	expect(markup).toContain('data-screen="file"');
	expect(markup).toContain("src/a.ts");
	expect(markup).toContain("Read-only");
	expect(markup).toContain("Reading file…");
});
