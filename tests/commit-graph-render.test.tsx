import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { BRANCH_GRAPH } from "../src/mainview/store/state";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { StoreProvider } from "../src/mainview/store/react";
import { type GraphContext, refColorFor } from "../src/mainview/commit-graph-format";
import { NO_PAGES, pagesAfter } from "../src/mainview/commit-graph-pages";
import { GraphList, graphNote, type Opened, type RowParts } from "../src/mainview/components/CommitGraph";
import { type Read, sectionBody } from "../src/mainview/components/TrialSections";
import { CommitDiffLines } from "../src/mainview/components/CommitDiffTab";
import { TRIAL_SECTIONS } from "../src/shared/trial-sections";
import { emptySidebarTags } from "../src/shared/worktree-tags";

/**
 * The commit graph's parts drawn once, without a window (issue 836): the
 * rows with an opened commit, the trial sections' bodies, and a commit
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

function parts(count: number): RowParts {
	return { context, now: Date.now(), drawn: 2, count, tabStop: 0, rows: new Map(), setFocused: () => {}, focus: () => {}, onOpen: () => {} };
}

async function rowsWith(store: Store, opened: (hash: string) => Opened) {
	const page = await store.readHistory(FEATURE.id, BRANCH_GRAPH, null, 0);
	if (page.outcome !== "read") throw new Error(`No history: ${page.outcome}`);
	const pages = pagesAfter(NO_PAGES, page, refColorFor(context));
	const hash = page.commits[0]!.hash;
	const markup = renderToStaticMarkup(
		<StoreProvider store={store}>
			<GraphList store={store} worktree={FEATURE} pages={pages} opened={opened(hash)} parts={parts(pages.commits.length)} />
		</StoreProvider>,
	);
	return { markup, page };
}

describe("the commit graph's rows, drawn", () => {
	test("each commit has a row, and only the opened one shows its files", async () => {
		const store = await started();
		const files = await store.readCommitFiles(FEATURE.id, (await store.readHistory(FEATURE.id, BRANCH_GRAPH, null, 0) as { commits: { hash: string }[] }).commits[0]!.hash);
		const { markup, page } = await rowsWith(store, hash => ({ hash, files }));
		expect(markup.match(/class="graph-row[" ]/g)).toHaveLength(page.commits.length);
		expect(markup.match(/class="graph-item opened"/g)).toHaveLength(1);
		expect(markup).toContain('class="graph-opened"');
		expect(markup.match(/graph-file/g)?.length).toBeGreaterThan(1);
	});

	test("an opened commit says when it is reading, when it changed nothing, when its list is cut, and why it failed", async () => {
		const store = await started();
		expect((await rowsWith(store, hash => ({ hash, files: null }))).markup).toContain("Reading");
		expect((await rowsWith(store, hash => ({ hash, files: { outcome: "read", message: "Empty\n\nNo change at all", files: [], more: false } }))).markup).toContain("No files changed.");
		const cut = await rowsWith(store, hash => ({ hash, files: { outcome: "read", message: "Big", files: [{ kind: "modified", path: "src/a.ts", previousPath: null, added: 1, removed: 0 }, { kind: "renamed", path: "b.ts", previousPath: "old/b.ts", added: null, removed: null }], more: true } }));
		expect(cut.markup).toContain("Only the first 2 files are listed.");
		expect(cut.markup).toContain("old/b.ts → b.ts");
		expect((await rowsWith(store, hash => ({ hash, files: { outcome: "failed", message: "Git stopped" } }))).markup).toContain("Git stopped");
		expect((await rowsWith(store, () => null)).markup).not.toContain('class="graph-opened"');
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

describe("the trial sections' bodies, drawn", () => {
	let store: Store;
	const draw = (node: ReturnType<typeof sectionBody>) => renderToStaticMarkup(<StoreProvider store={store}>{node}</StoreProvider>);

	test("every section draws its rows from the mock repository's answer", async () => {
		store = await started();
		const read: Read = await store.readTrialSections(FEATURE.id);
		expect(read.sections.outcome).toBe("read");
		for (const section of TRIAL_SECTIONS) expect(draw(sectionBody(section, read, REPOSITORY, FEATURE))).not.toBe("");
		expect(draw(sectionBody("remotes", read, REPOSITORY, FEATURE))).toContain(read.remotes[0]?.name ?? "No remotes.");
	});

	test("while reading each says so; after a failure each but Remotes says why", async () => {
		store = await started();
		for (const section of TRIAL_SECTIONS) expect(draw(sectionBody(section, null, REPOSITORY, FEATURE))).toContain("Reading");
		const failed: Read = { sections: { outcome: "failed", message: "Git is missing" }, remotes: [] };
		for (const section of TRIAL_SECTIONS.filter(section => section !== "remotes")) expect(draw(sectionBody(section, failed, REPOSITORY, FEATURE))).toContain("Git is missing");
		expect(draw(sectionBody("remotes", failed, REPOSITORY, FEATURE))).toContain("No remotes.");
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
