import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PhoneEngine } from "../src/shared/phone/methods";
import type { Repository, Worktree } from "../src/shared/model";
import { createMockEngine } from "../src/mainview/engine/mock";
import { CommitFilesScreen } from "../src/phone/screens/CommitFilesScreen";
import { CommitHistory } from "../src/phone/screens/CommitHistory";
import { CommitsScreen } from "../src/phone/screens/CommitsScreen";
import { ChangesPanel } from "../src/phone/screens/ChangesPanel";
import { memorySpot } from "../src/phone/places";
import { createFileDrafts, memoryDrafts } from "../src/phone/file-drafts";
import { HISTORY_LIMIT } from "../src/shared/commit-history";

/**
 * The commit history screens as they first draw, in Bun, so the functions the browser test runs in Chrome are
 * measured too. What a tap or a scroll does is in phone-history-browser.test.ts.
 */

const ignore = () => {};
const engine = createMockEngine() as unknown as PhoneEngine;
const commit = { hash: "a".repeat(40), parents: [], author: "Ada", at: 0, subject: "Fix the thing", refs: [] };
const tips = [commit.hash];
/** The history as its hook gives it, with no read running. */
const idle = { spot: memorySpot(), read: { result: null, problem: null, reading: false }, message: null, next: { reading: false, problem: null }, load: ignore, loadMore: ignore, retry: ignore };
const worktree = { id: "w", path: "/r/feature", branch: "feature" } as unknown as Worktree;
const repository = { path: "/r", name: "r" } as unknown as Repository;

describe("the Changes tab's way into the history", () => {
	test("a Commit history row of at least a finger's height sits under Compare with", () => {
		const markup = renderToStaticMarkup(<ChangesPanel read={{ result: null, problem: null, reading: true }} onRefresh={ignore} onOpen={ignore} onCommit={ignore} onHistory={ignore} note={null} spot={memorySpot()} compare={{ shown: "base", unavailable: null, onChoose: ignore }} conflicts={{ allowed: false, note: null, onSide: ignore, onFinish: ignore }} discard={{ engine, place: { repository: "/r", worktree: "/r/feature" }, drafts: createFileDrafts(memoryDrafts()), allowed: false, onDiscarded: ignore }} />);
		expect(markup).toContain('data-action="open-history"');
		expect(markup).toContain("Commit history");
		expect(markup.indexOf("data-compare")).toBeLessThan(markup.indexOf('data-action="open-history"'));
	});
});

describe("the commit list as it first draws", () => {
	test("the title, the worktree under it, the way back, and that the commits are being read", () => {
		const markup = renderToStaticMarkup(<CommitHistory engine={engine} repository={repository} worktree={worktree} status="connected" reloadTick={0} onBack={ignore} />);
		expect(markup).toContain('data-screen="commits"');
		expect(markup).toContain("Commit history");
		expect(markup).toContain("feature");
		expect(markup).toContain('aria-label="Back to Changes"');
		expect(markup).toContain("Reading commits…");
		expect(markup).not.toContain("data-sentinel");
	});

	test("the screen takes its list from the history it is given", () => {
		const history = { ...idle, list: { commits: [commit, { ...commit, hash: "b".repeat(40), subject: "", author: "" }], tips, more: true } };
		const markup = renderToStaticMarkup(<CommitsScreen worktree={worktree} history={history} status="connected" onBack={ignore} onOpen={ignore} />);
		expect(markup.match(/data-commit="/g)).toHaveLength(2);
		expect(markup).toContain("Fix the thing");
		expect(markup).toContain("(no message)");
		expect(markup).toContain("Unknown author");
		expect(markup).toContain("aaaaaaa");
		expect(markup).toContain("data-sentinel");
	});

	test("a page that failed shows its reason and Try again, with no sentinel", () => {
		const history = { ...idle, list: { commits: [commit], tips, more: true }, next: { reading: false, problem: "Git took too long" } };
		const markup = renderToStaticMarkup(<CommitsScreen worktree={worktree} history={history} status="connected" onBack={ignore} onOpen={ignore} />);
		expect(markup).toContain("Git took too long");
		expect(markup).toContain("Try again");
		expect(markup).not.toContain("data-sentinel");
	});

	test("a list at the desktop's limit says where older commits are, and asks for no page", () => {
		const commits = Array.from({ length: HISTORY_LIMIT }, (_, at) => ({ ...commit, hash: at.toString(16).padStart(40, "0") }));
		const draw = (more: boolean) => renderToStaticMarkup(<CommitsScreen worktree={worktree} history={{ ...idle, list: { commits, tips, more } }} status="connected" onBack={ignore} onOpen={ignore} />);
		expect(draw(true)).toContain(`The list shows the newest ${HISTORY_LIMIT} commits.`);
		expect(draw(true)).not.toContain("data-sentinel");
		expect(draw(false)).not.toContain("The list shows the newest");
	});

	test("a list with no commits says so", () => {
		const history = { ...idle, list: { commits: [], tips: null, more: false } };
		const markup = renderToStaticMarkup(<CommitsScreen worktree={worktree} history={history} status="connected" onBack={ignore} onOpen={ignore} />);
		expect(markup).toContain("No commits yet");
	});
});

describe("the commit screen as it first draws", () => {
	test("what the list knew of the commit, while its files are read, and never the base's words", () => {
		const markup = renderToStaticMarkup(<CommitFilesScreen engine={engine} repository="/r" worktree="/r/feature" commit={commit} status="connected" reloadTick={0} onBack={ignore} />);
		expect(markup).toContain('data-screen="commit-files"');
		expect(markup).toContain("Fix the thing");
		expect(markup).toContain("Ada");
		expect(markup).toContain("aaaaaaa");
		expect(markup).toContain('aria-label="Back to Commit history"');
		expect(markup).toContain("Reading files…");
		expect(markup).not.toContain("Since the base");
	});
});
