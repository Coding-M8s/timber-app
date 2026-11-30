import { describe, expect, test } from "bun:test";
import { foundPullRequestNotes } from "../src/mainview/components/pull-request-panel-parts";

const failures = { number: 42, lines: ["Timber could not request bob: not a collaborator"] };

describe("what the last pr run says above the pull request shown", () => {
	test("nothing before any run", () => {
		expect(foundPullRequestNotes(undefined, 42)).toEqual({ existed: null, reviewerFailures: null });
		expect(foundPullRequestNotes({ reported: null, reviewerFailures: null }, 42)).toEqual({ existed: null, reviewerFailures: null });
	});

	test("says a pull request was already open, only for that one", () => {
		const form = { reported: { outcome: "exists" as const, number: 42, url: "https://github.com/example/timber/pull/42", note: "It was already open." }, reviewerFailures: null };
		expect(foundPullRequestNotes(form, 42).existed).toBe("It was already open.");
		expect(foundPullRequestNotes(form, 7).existed).toBeNull();
	});

	test("a pull request it created needs no such note", () => {
		const form = { reported: { outcome: "created" as const, number: 42, url: "https://github.com/example/timber/pull/42", note: "Opened." }, reviewerFailures: null };
		expect(foundPullRequestNotes(form, 42).existed).toBeNull();
	});

	test("lists the reviewers not requested, only for that pull request", () => {
		expect(foundPullRequestNotes({ reported: null, reviewerFailures: failures }, 42).reviewerFailures).toBe(failures);
		expect(foundPullRequestNotes({ reported: null, reviewerFailures: failures }, 7).reviewerFailures).toBeNull();
	});
});
