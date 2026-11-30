import { describe, expect, test } from "bun:test";
import { describeWorkspacePull, isClosableTab, pullMarkerClass } from "../src/mainview/components/workspace-parts";
import type { PullRequest, PullRequestList } from "../src/shared/pull-requests";

const PATH = "/work/timber-feature";
const pull = { number: 42, url: "https://github.com/example/timber/pull/42", title: "Feature", state: "merged", baseBranch: "main" } as PullRequest;

describe("the workspace header's pull request", () => {
	test("with no list yet there is nothing to show and nothing to open", () => {
		expect(describeWorkspacePull(undefined, PATH)).toEqual({ markers: [], url: null, openTitle: null, problem: null });
	});

	test("a found pull request is the link that opens it, named for its host", () => {
		const list: PullRequestList = { ok: true, host: "github", worktrees: [{ path: PATH, branch: "feature", outcome: "found", pullRequest: pull }] };
		const shown = describeWorkspacePull(list, PATH);
		expect(shown.url).toBe(pull.url);
		expect(shown.openTitle).toBe("Open pull request #42 on GitHub in the browser");
		expect(shown.markers.map(marker => marker.kind)).toContain("pull-request");
		expect(shown.problem).toBeNull();
	});

	test("a worktree with no pull request has no link", () => {
		const list: PullRequestList = { ok: true, worktrees: [{ path: PATH, branch: "feature", outcome: "none" }] };
		expect(describeWorkspacePull(list, PATH)).toEqual({ markers: [], url: null, openTitle: null, problem: null });
	});

	test("a list that could not be read is a problem, with no link", () => {
		const shown = describeWorkspacePull({ ok: false, message: "No network" }, PATH);
		expect(shown.url).toBeNull();
		expect(shown.openTitle).toBeNull();
		expect(shown.problem).not.toBeNull();
	});
});

describe("the workspace tabs", () => {
	test("only the diff and File tabs have a Close beside them", () => {
		expect(isClosableTab("diff")).toBe(true);
		expect(isClosableTab("file")).toBe(true);
		expect(isClosableTab("workspace")).toBe(false);
		expect(isClosableTab("pull-request")).toBe(false);
	});

	test("failing checks and requested changes stand out among the markers", () => {
		expect(pullMarkerClass("checks-failing")).toBe("pull-marker failing");
		expect(pullMarkerClass("review-changes")).toBe("pull-marker failing");
		expect(pullMarkerClass("checks-passing")).toBe("pull-marker");
	});
});
