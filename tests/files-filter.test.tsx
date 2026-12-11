import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type FileFilter, FilteredFiles } from "../src/mainview/components/FilesFilter";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { MAX_FILTERED_FILES } from "../src/mainview/files-panel-format";
import { filteredListKey, menuKey } from "../src/mainview/side-panel-format";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";
import { currentAppearance } from "../src/mainview/theme-apply";
import type { WorktreeFilesResult } from "../src/shared/worktree-file-list";

const FEATURE = sampleRepositories[0]!.worktrees[1]!;

function draw(listing: WorktreeFilesResult | null, text: string, openPath: string | null = null): string {
	const store = createAppStore(createMockEngine(), () => () => {});
	const filter: FileFilter = { text, setText: () => {}, listing, retry: () => {} };
	return renderToStaticMarkup(
		<StoreProvider store={store}>
			<FilteredFiles filter={filter} worktree={FEATURE} openPath={openPath} appearance={currentAppearance()} />
		</StoreProvider>,
	);
}

const FILES: WorktreeFilesResult = {
	outcome: "listed",
	complete: true,
	files: [
		{ path: "README.md", ignored: false },
		{ path: "src/app/App.tsx", ignored: false },
		{ path: "node_modules/a/app.js", ignored: true },
	],
};

describe("the filtered files as drawn (issue 757)", () => {
	test("while the list is read, the view says it reads", () => {
		expect(draw(null, "app")).toContain('role="status" aria-label="Reading the files"');
	});

	test("a list that could not be read shows why, with Retry", () => {
		const markup = draw({ outcome: "failed", message: "git ls-files exited 128" }, "app");
		expect(markup).toContain("Could not list the files");
		expect(markup).toContain("git ls-files exited 128");
		expect(markup).toContain(">Retry</button>");
	});

	test("no match says so, with the text that was looked for", () => {
		const markup = draw(FILES, "zebra");
		expect(markup).toContain("No files match");
		expect(markup).toContain("zebra");
	});

	test("the matches sit under their folders; only the first file is a Tab stop, and the open one is marked current", () => {
		const markup = draw(FILES, "app", "src/app/App.tsx");
		expect(markup).toContain('aria-label="Files of feat/github-issue-lookup that match"');
		expect(markup).toMatch(/<li data-filtered-row="src" data-folder="true" tabindex="-1" class="files-tree-row"/);
		expect(markup).toMatch(/<li data-filtered-row="node_modules\/a\/app.js" tabindex="0" class="files-tree-row ignored"/);
		expect(markup).toMatch(/<li data-filtered-row="src\/app\/App.tsx" tabindex="-1" class="files-tree-row current"[^>]* aria-current="true"/);
		expect(markup).not.toContain("Type more to narrow it.");
	});

	test(`past ${MAX_FILTERED_FILES} matches it says only the first show`, () => {
		const many: WorktreeFilesResult = { outcome: "listed", complete: true, files: Array.from({ length: MAX_FILTERED_FILES + 1 }, (_, at) => ({ path: `app-${at}.ts`, ignored: false })) };
		expect(draw(many, "app")).toContain(`The first ${MAX_FILTERED_FILES} files that match. Type more to narrow it.`);
	});
});

describe("keys in the side panel's lists and menus (issue 757)", () => {
	test("in the filtered files Enter opens a file, never a folder or nothing; the arrows, Home, and End move and go round", () => {
		expect(filteredListKey("Enter", 2, 4, false)).toEqual({ kind: "open" });
		expect(filteredListKey("Enter", 2, 4, true)).toBeNull();
		expect(filteredListKey("Enter", -1, 4, false)).toBeNull();
		expect(filteredListKey("ArrowDown", 3, 4, false)).toEqual({ kind: "move", to: 0 });
		expect(filteredListKey("ArrowUp", -1, 4, false)).toEqual({ kind: "move", to: 3 });
		expect(filteredListKey("End", 0, 4, false)).toEqual({ kind: "move", to: 3 });
		expect(filteredListKey("a", 0, 4, false)).toBeNull();
		expect(filteredListKey("ArrowDown", -1, 0, false)).toBeNull();
	});

	test("in a menu Escape closes it with the keyboard back on its button; Tab gives it back only in the rail's menu", () => {
		expect(menuKey("Escape", 1, 3, false)).toEqual({ kind: "close", focusBack: true });
		expect(menuKey("Tab", 1, 3, false)).toEqual({ kind: "close", focusBack: false });
		expect(menuKey("Tab", 1, 3, true)).toEqual({ kind: "close", focusBack: true });
		expect(menuKey("ArrowDown", 2, 3, false)).toEqual({ kind: "move", to: 0 });
		expect(menuKey("ArrowUp", 0, 3, false)).toEqual({ kind: "move", to: 2 });
		expect(menuKey("Home", 2, 3, true)).toEqual({ kind: "move", to: 0 });
		expect(menuKey("Enter", 0, 3, false)).toBeNull();
	});
});
