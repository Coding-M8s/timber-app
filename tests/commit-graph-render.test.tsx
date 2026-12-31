import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { BRANCH_GRAPH } from "../src/mainview/store/state";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { StoreProvider } from "../src/mainview/store/react";
import { type GraphContext, refColorFor } from "../src/mainview/commit-graph-format";
import { NO_PAGES, pagesAfter } from "../src/mainview/commit-graph-pages";
import type { OpenedRow } from "../src/mainview/components/CommitFileList";
import { GraphList, graphNote, type RowParts } from "../src/mainview/components/CommitGraph";
import { type FactsAnswer, factsBody, readFacts } from "../src/mainview/components/FactsSection";
import { CommitDiffLines } from "../src/mainview/components/CommitDiffTab";
import { emptySidebarTags } from "../src/shared/worktree-tags";

/**
 * The commit graph's parts drawn once, without a window (issue 836): the
 * rows with an opened commit, the bodies of the sections under it, and a commit
 * diff's lines. The browser test clicks through them; this one checks what
 * each draws for every answer it can be given.
 */

const REPOSITORY = sampleRepositories[0]!;
const FEATURE = REPOSITORY.worktrees[1]!;

async function started() {
	const store = createAppStore(createMockEngine(), () => () => {});
	store.start();
	await Bun.sleep(0);
	store.select(FEATURE.id);
	return store;
}

type Store = Awaited<ReturnType<typeof started>>;

const context: GraphContext = { worktree: FEATURE, worktrees: REPOSITORY.worktrees, pullRequests: undefined, tags: [], sidebarTags: emptySidebarTags(), repository: REPOSITORY.path };

function parts(count: number, card: RowParts["card"] = null): RowParts {
	return { context, now: Date.now(), drawn: 2, count, tabStop: 0, rows: new Map(), setFocused: () => {}, focus: () => {}, onOpen: () => {}, card };
}

async function rowsWith(store: Store, opened: (hash: string) => OpenedRow, card: RowParts["card"] = null) {
	const page = await store.readHistory(FEATURE.id, BRANCH_GRAPH, null, 0);
	if (page.outcome !== "read") throw new Error(`No history: ${page.outcome}`);
	const pages = pagesAfter(NO_PAGES, page, refColorFor(context));
	const hash = page.commits[0]!.hash;
	const markup = renderToStaticMarkup(
		<StoreProvider store={store}>
			<GraphList store={store} worktree={FEATURE} pages={pages} opened={opened(hash)} parts={parts(pages.commits.length, card)} />
		</StoreProvider>,
	);
	return { markup, page };
}

describe("the commit graph's rows, drawn", () => {
	test("each commit has a row, and only the opened one shows its files", async () => {
		const store = await started();
		const files = await store.readCommitFiles(FEATURE.id, (await store.readHistory(FEATURE.id, BRANCH_GRAPH, null, 0) as { commits: { hash: string }[] }).commits[0]!.hash);
		const { markup, page } = await rowsWith(store, hash => ({ key: hash, files }));
		expect(markup.match(/class="graph-row[" ]/g)).toHaveLength(page.commits.length);
		expect(markup.match(/class="graph-item opened"/g)).toHaveLength(1);
		expect(markup).toContain('class="graph-opened"');
		expect(markup.match(/graph-file/g)?.length).toBeGreaterThan(1);
	});

	test("an opened commit says when it is reading, when it changed nothing, when its list is cut, and why it failed", async () => {
		const store = await started();
		expect((await rowsWith(store, hash => ({ key: hash, files: null }))).markup).toContain("Reading");
		expect((await rowsWith(store, hash => ({ key: hash, files: { outcome: "read", message: "Empty\n\nNo change at all", files: [], more: false } }))).markup).toContain("No files changed.");
		const cut = await rowsWith(store, hash => ({ key: hash, files: { outcome: "read", message: "Big", files: [{ kind: "modified", path: "src/a.ts", previousPath: null, added: 1, removed: 0 }, { kind: "renamed", path: "b.ts", previousPath: "old/b.ts", added: null, removed: null }], more: true } }));
		expect(cut.markup).toContain("Only the first 2 files are listed.");
		expect(cut.markup).toContain("old/b.ts → b.ts");
		expect((await rowsWith(store, hash => ({ key: hash, files: { outcome: "failed", message: "Git stopped" } }))).markup).toContain("Git stopped");
		expect((await rowsWith(store, () => null)).markup).not.toContain('class="graph-opened"');
	});
});

/** The card's parts as the rows see them while the setting is on, showing `shown`. */
const cardOn = (shown: string | null): RowParts["card"] => ({
	shown,
	by: "pointer",
	describedBy: "commit-message",
	rest: () => {},
	open: () => {},
	focusQuietly: () => {},
	row: () => ({ onPointerMove: () => {}, onPointerLeave: () => {}, onFocus: () => {}, onBlur: () => {} }),
	card: { onPointerEnter: () => {}, onPointerLeave: () => {}, onFocus: () => {}, onBlur: () => {} },
	close: () => {},
});

describe("the commit graph's rows with Show commit details on hover (issue 1214)", () => {
	const files: NonNullable<OpenedRow> = { key: "", files: { outcome: "read", message: "Subject\n\nThe body of it", files: [{ kind: "modified", path: "src/a.ts", previousPath: null, added: 1, removed: 0 }], more: false } };

	test("off, a row has its tooltip and an opened commit its details and message above the files", async () => {
		const { markup } = await rowsWith(await started(), hash => ({ ...files, key: hash }));
		expect(markup).toMatch(/class="graph-row"[^>]* title="/);
		expect(markup).toContain('class="graph-opened-head"');
		expect(markup).toContain("The body of it");
		expect(markup).not.toContain('class="commit-card"');
	});

	test("on, a row and its badges have no tooltip, and an opened commit shows only its files and notes", async () => {
		const { markup } = await rowsWith(await started(), hash => ({ ...files, key: hash }), cardOn(null));
		expect(markup).not.toMatch(/class="graph-row"[^>]* title="/);
		expect(markup).not.toMatch(/class="graph-badge[^>]* title="/);
		expect(markup).toContain("graph-file");
		expect(markup).not.toContain('class="graph-opened-head"');
		expect(markup).not.toContain("The body of it");
	});

	test("on, the shown card follows its row, says it reads the message, and describes the row", async () => {
		const store = await started();
		const page = await store.readHistory(FEATURE.id, BRANCH_GRAPH, null, 0) as { commits: { hash: string; subject: string }[] };
		const { markup } = await rowsWith(store, () => null, cardOn(page.commits[0]!.hash));
		expect(markup).toMatch(/aria-describedby="commit-message"[^>]*>.*?<\/button><div class="commit-card" popover="manual" role="group"/);
		expect(markup).toContain('id="commit-message"');
		expect(markup).toContain("Reading the message");
		expect(markup).toContain("checked out here");
		expect(markup.match(/class="commit-card"/g)).toHaveLength(1);
	});
});

describe("the commit graph's note, drawn", () => {
	const note = (pages: typeof NO_PAGES) => renderToStaticMarkup(<>{graphNote(pages, () => {})}</>);

	test("it says when the first page is read, why it failed with Try again, or that there is nothing to show; rows need no note", () => {
		expect(note(NO_PAGES)).toContain("Reading the history");
		expect(note({ ...NO_PAGES, reading: false, problem: "Git stopped" })).toContain("Try again");
		expect(note({ ...NO_PAGES, reading: false, empty: true })).toContain("No commits to show.");
		expect(note({ ...NO_PAGES, reading: false })).toBe("");
		const page = pagesAfter(NO_PAGES, { outcome: "read", commits: [{ hash: "a", parents: [], author: "Ada", at: 0, subject: "a", refs: [] }], more: false, tips: ["a"] }, () => null);
		expect(note({ ...page, problem: "later page failed" })).toBe("");
	});
});

describe("the bodies of the sections under it, drawn", () => {
	const SECTIONS = ["branches", "stashes", "remotes", "repository"] as const;
	const draw = (store: Store, answer: FactsAnswer | null) => renderToStaticMarkup(<StoreProvider store={store}>{factsBody(answer, { repository: REPOSITORY, worktree: FEATURE })}</StoreProvider>);

	test("every section draws its rows from the mock repository's answer", async () => {
		const store = await started();
		const drawn = await Promise.all(SECTIONS.map(async section => draw(store, await readFacts(store, section, FEATURE.id))));
		expect(drawn[0]).toContain('aria-label="Branches without a worktree"');
		expect(drawn[1]).toContain('aria-label="Stashes"');
		expect(drawn[2]).toMatch(/aria-label="Remotes"|No remotes\./);
		expect(drawn[3]).toContain("<dt>Local branches</dt>");
	});

	test("while reading a section says so, and after a failure why", async () => {
		const store = await started();
		expect(draw(store, null)).toContain("Reading");
		for (const section of SECTIONS) {
			const answer = await readFacts(store, section, "gone");
			expect(answer).toHaveProperty("problem");
			expect(draw(store, answer)).toContain('role="alert"');
		}
	});
});

describe("a commit diff's lines, drawn", () => {
	test("each line has its numbers and marker, and the section its header", async () => {
		const store = await started();
		const page = await store.readHistory(FEATURE.id, BRANCH_GRAPH, null, 0);
		if (page.outcome !== "read") throw new Error("No history");
		const commit = page.commits[0]!;
		const files = await store.readCommitFiles(FEATURE.id, commit.hash);
		if (files.outcome !== "read") throw new Error("No files");
		store.openCommitFile(FEATURE.id, commit, files.files, files.files[0]!, true);
		const until = Date.now() + 2000;
		while (Object.values(store.getState().commitDiffs).every(tab => tab.diff === null) && Date.now() < until) await Bun.sleep(5);
		const tab = Object.values(store.getState().commitDiffs)[0]!;
		if (tab.diff?.outcome !== "read" || tab.diff.diff.kind !== "text") throw new Error("No diff");
		const markup = renderToStaticMarkup(<CommitDiffLines path={tab.file.path} sections={tab.diff.diff.sections} />);
		expect(markup).toContain('class="diff-section"');
		expect(markup).toMatch(/class="diff-line (added|removed|context)"/);
		expect(markup).toContain('class="diff-number"');
	});
});
