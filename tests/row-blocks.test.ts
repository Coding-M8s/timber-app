import { describe, expect, test } from "bun:test";
import { blockOf, inBlocks, moveInBlock, stepInBlock, tagRank } from "../src/shared/row-blocks";
import { DEFAULT_TAGS, type SidebarTags, type Tag, emptySidebarTags } from "../src/shared/worktree-tags";
import { sidebarRank } from "../src/mainview/sidebar-pins";

const REPOSITORY = "/r";
const RELEASE: Tag = { id: "tag-1", name: "Release", color: 3 };
const tags: readonly Tag[] = [...DEFAULT_TAGS, RELEASE];
const rows = ["/review-1", "/work-1", "/release-1", "/review-2", "/work-2"].map(path => ({ path }));
const sidebarTags: SidebarTags = { ...emptySidebarTags(), worktrees: { [REPOSITORY]: { "/review-1": "review", "/review-2": "review", "/release-1": "tag-1" } } };
const pathsOf = (list: readonly { path: string }[]) => list.map(row => row.path);

describe("rows grouped by tag (issue 1526)", () => {
	test("one tag after another in the order of Settings, each group in its saved order", () => {
		expect(pathsOf(inBlocks(rows, tagRank(tags, sidebarTags, REPOSITORY)))).toEqual(["/work-1", "/work-2", "/review-1", "/review-2", "/release-1"]);
		const swapped = [tags[0]!, RELEASE, tags[1]!];
		expect(pathsOf(inBlocks(rows, tagRank(swapped, sidebarTags, REPOSITORY)))).toEqual(["/work-1", "/work-2", "/release-1", "/review-1", "/review-2"]);
	});

	test("a row whose tag was removed is among Work's, in the saved order", () => {
		expect(pathsOf(inBlocks(rows, tagRank([DEFAULT_TAGS[0]!, RELEASE], sidebarTags, REPOSITORY)))).toEqual(["/review-1", "/work-1", "/review-2", "/work-2", "/release-1"]);
	});

	test("another repository's tags do not count", () => {
		expect(pathsOf(inBlocks(rows, tagRank(tags, sidebarTags, "/other")))).toEqual(pathsOf(rows));
	});

	test("pinned rows come first, grouped by tag among themselves", () => {
		const rank = sidebarRank({ layout: { pinnedWorktrees: { [REPOSITORY]: ["/release-1", "/review-2", "/work-2", "/gone"] } }, preferences: { tags: [...tags], groupByTag: true }, sidebarTags }, REPOSITORY);
		expect(pathsOf(inBlocks(rows, rank))).toEqual(["/work-2", "/review-2", "/release-1", "/work-1", "/review-1"]);
		// Pinned and not pinned are apart, also with the same tag.
		expect(blockOf(["/work-2", "/work-1"], rank, "/work-1")).toEqual(["/work-1"]);
	});
});

describe("moving inside a block", () => {
	const rank = tagRank(tags, sidebarTags, REPOSITORY);
	const order = pathsOf(inBlocks(rows, rank));

	test("a row's block is the rows of its tag, and a row not listed has none", () => {
		expect(blockOf(order, rank, "/review-2")).toEqual(["/review-1", "/review-2"]);
		expect(blockOf(order, rank, "/work-9")).toEqual([]);
	});

	test("a move gives the whole order, with only the block's rows in new places, also to the end of a middle block", () => {
		expect(moveInBlock(order, rank, "/review-1", null)).toEqual(["/work-1", "/work-2", "/review-2", "/review-1", "/release-1"]);
		expect(moveInBlock(order, rank, "/work-2", "/work-1")).toEqual(["/work-2", "/work-1", "/review-1", "/review-2", "/release-1"]);
	});

	test("a place in another block, a row not listed, and a move that changes nothing are null", () => {
		expect(moveInBlock(order, rank, "/work-1", "/review-1")).toBeNull();
		expect(moveInBlock(order, rank, "/review-1", "/work-1")).toBeNull();
		expect(moveInBlock(order, rank, "/gone", null)).toBeNull();
		expect(moveInBlock(order, rank, "/work-1", "/gone")).toBeNull();
		expect(moveInBlock(order, rank, "/work-1", "/work-1")).toBeNull();
		expect(moveInBlock(order, rank, "/work-1", "/work-2")).toBeNull();
		expect(moveInBlock(order, rank, "/work-2", null)).toBeNull();
	});

	test("Alt+Up and Alt+Down stop at the block's edges", () => {
		expect(stepInBlock(order, rank, "/review-1", -1)).toBeNull();
		expect(stepInBlock(order, rank, "/review-2", 1)).toBeNull();
		expect(stepInBlock(order, rank, "/release-1", 1)).toBeNull();
		expect(stepInBlock(order, rank, "/release-1", -1)).toBeNull();
		expect(stepInBlock(order, rank, "/review-1", 1)).toEqual(["/work-1", "/work-2", "/review-2", "/review-1", "/release-1"]);
		expect(stepInBlock(order, rank, "/work-2", -1)).toEqual(["/work-2", "/work-1", "/review-1", "/review-2", "/release-1"]);
	});
});
