import { describe, expect, test } from "bun:test";
import { agentWorktreeCount, nestAgentWorktrees, topLevelPaths } from "../src/shared/agent-worktrees";

/** Which rows of a repository sit under which, from the parents the transcripts name (issue 503). */

const rows = (...paths: string[]) => paths.map(path => ({ path }));
const pathsOf = (list: readonly { path: string }[] | undefined) => list?.map(row => row.path);
const childrenOf = (nested: ReturnType<typeof nestAgentWorktrees<{ path: string }>>) =>
	Object.fromEntries([...nested.children].map(([parent, list]) => [parent, pathsOf(list)]));

describe("nesting agent worktrees", () => {
	test("with no parents every row is at the top, in order", () => {
		const nested = nestAgentWorktrees(rows("/main", "/a", "/b"), undefined);
		expect(pathsOf(nested.top)).toEqual(["/main", "/a", "/b"]);
		expect(nested.children.size).toBe(0);
		expect(pathsOf(nestAgentWorktrees(rows("/main"), {}).top)).toEqual(["/main"]);
	});

	test("a row whose parent is listed sits under it, and the children keep the list's order", () => {
		const nested = nestAgentWorktrees(rows("/main", "/agent-2", "/feature", "/agent-1"), { "/agent-1": "/feature", "/agent-2": "/feature" });
		expect(pathsOf(nested.top)).toEqual(["/main", "/feature"]);
		expect(childrenOf(nested)).toEqual({ "/feature": ["/agent-2", "/agent-1"] });
	});

	test("the primary checkout can be a parent", () => {
		expect(childrenOf(nestAgentWorktrees(rows("/main", "/agent-1"), { "/agent-1": "/main" }))).toEqual({ "/main": ["/agent-1"] });
	});

	test("a parent that is not listed, as one gone or in another repository, leaves the row at the top", () => {
		const nested = nestAgentWorktrees(rows("/main", "/agent-1"), { "/agent-1": "/other-repository/feature" });
		expect(pathsOf(nested.top)).toEqual(["/main", "/agent-1"]);
		expect(nested.children.size).toBe(0);
	});

	test("a row named as its own parent stays at the top", () => {
		expect(pathsOf(nestAgentWorktrees(rows("/a"), { "/a": "/a" }).top)).toEqual(["/a"]);
	});

	test("an agent worktree's own agent worktrees sit under the top-level one, one level deep", () => {
		const nested = nestAgentWorktrees(rows("/main", "/agent-1", "/agent-1-1"), { "/agent-1": "/main", "/agent-1-1": "/agent-1" });
		expect(pathsOf(nested.top)).toEqual(["/main"]);
		expect(childrenOf(nested)).toEqual({ "/main": ["/agent-1", "/agent-1-1"] });
	});

	test("a chain that loops leaves its rows at the top", () => {
		const nested = nestAgentWorktrees(rows("/a", "/b", "/c"), { "/a": "/b", "/b": "/a", "/c": "/a" });
		expect(pathsOf(nested.top)).toEqual(["/a", "/b", "/c"]);
		expect(nested.children.size).toBe(0);
	});

	test("only the top-level rows move", () => {
		expect(topLevelPaths(rows("/main", "/agent-1", "/feature"), { "/agent-1": "/main" })).toEqual(["/main", "/feature"]);
	});

	test("the toggle line names the count", () => {
		expect(agentWorktreeCount(1)).toBe("1 agent worktree");
		expect(agentWorktreeCount(8)).toBe("8 agent worktrees");
	});
});
