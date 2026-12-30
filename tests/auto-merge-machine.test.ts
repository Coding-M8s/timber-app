import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { NO_GH, createMergeMachine } from "../src/bun/auto-merge";
import { readRebaseOrigin, readRebasingBranch } from "../src/bun/git-engine";
import { mergeArguments } from "../src/shared/auto-merge";
import type { SyncActionRequest, SyncActionResult } from "../src/shared/sync-actions";
import { git } from "./support/timber";

/* The main process's part of merging by itself (issue 1554, ../src/bun/auto-merge.ts), with a stand-in `gh` and a real repository. */

const HEAD = "a".repeat(40);
const URL = "https://github.com/example/app/pull/7";
const windows = process.platform === "win32";

let work: string;
let repository: string;
let written: string[];
let synced: SyncActionRequest[];
let syncResult: SyncActionResult;

beforeEach(() => {
	work = realpathSync(mkdtempSync(join(tmpdir(), "timber-merge-")));
	repository = join(work, "repo");
	mkdirSync(repository);
	mkdirSync(join(work, "bin"));
	written = [];
	synced = [];
	syncResult = { outcome: "done" } as SyncActionResult;
});

afterEach(() => rmSync(work, { recursive: true, force: true }));

/** A `gh` that keeps what it was run with, prints `out`, says `err`, and ends with `code`. */
function standIn({ out = "", err = "", code = 0 } = {}): void {
	writeFileSync(join(work, "out"), out);
	writeFileSync(join(work, "err"), err);
	const gh = join(work, "bin", "gh");
	writeFileSync(gh, `#!/bin/sh\nprintf '%s\\n' "$@" > '${work}/ran'\nprintf 'prompt=%s\\n' "$GH_PROMPT_DISABLED" >> '${work}/env'\ncat '${work}/out'\ncat '${work}/err' >&2\nexit ${code}\n`);
	chmodSync(gh, 0o755);
}

const machine = (path = `${join(work, "bin")}${delimiter}/usr/bin${delimiter}/bin`) => createMergeMachine({
	environment: { ...process.env, PATH: path },
	rebase: async () => ({ outcome: "rebased", base: null, baseCommit: null, originalTip: null, baseSaved: false }),
	finishOperation: async ({ repository: path }) => {
		git(path === repository ? repository : path, "rebase", "--abort");
		return { outcome: "finished" } as never;
	},
	sync: async request => {
		synced.push(request);
		return syncResult;
	},
	log: text => void written.push(`${existsSync(join(work, "ran")) ? "after" : "before"}: ${text}`),
});

const ran = () => readFileSync(join(work, "ran"), "utf8").trimEnd().split("\n");

test("without gh it says to install it", async () => {
	const none = machine(join(work, "bin"));
	expect(await none.unavailable()).toBe(NO_GH);
	expect(await none.read(repository, { url: URL, head: HEAD, last: null })).toEqual({ ok: false, message: NO_GH });
});

describe.skipIf(windows)("with gh", () => {
	test("a read that fails says why, with no secret", async () => {
		standIn({ err: `HTTP 401: Bad credentials (token ghp_${"A".repeat(36)})`, code: 1 });
		const answer = await machine().read(repository, { url: URL, head: HEAD, last: null });
		const message = (answer as { message: string }).message;
		expect(answer.ok).toBe(false);
		expect(message).toContain("GitHub could not be read: HTTP 401");
		expect(message).not.toContain("ghp_A");
	});

	test("an answer that is not one says so", async () => {
		standIn({ out: "not json" });
		expect(await machine().read(repository, { url: URL, head: HEAD, last: null })).toEqual({ ok: false, message: "GitHub's answer about the pull request could not be read." });
	});

	test("the merge logs its command before it runs, names the exact commit, and asks for nothing", async () => {
		standIn();
		expect(await machine().merge(repository, { url: URL, method: "squash", head: HEAD } as never)).toEqual({ ok: true });
		expect(written).toEqual([`before: Merging when ready: gh pr merge ${URL} --squash --match-head-commit ${HEAD}`]);
		expect(ran()).toEqual(mergeArguments({ url: URL, method: "squash", head: HEAD }));
		expect(readFileSync(join(work, "env"), "utf8")).toContain("prompt=1");
	});

	test("a refused merge gives GitHub's words", async () => {
		standIn({ err: "Protected branch update failed.\n", code: 1 });
		expect(await machine().merge(repository, { url: URL, method: "merge", head: HEAD } as never)).toEqual({ ok: false, message: "Protected branch update failed." });
	});
});

test("the push is Timber's lease push of exactly the saved commit over the one it rebased", async () => {
	const push = { from: HEAD, to: "b".repeat(40), branch: "GH-7", target: { remote: "origin", upstreamRef: "refs/remotes/origin/GH-7" } };
	expect(await machine().push(repository, "/w", push as never)).toEqual({ ok: true });
	expect(synced).toEqual([{ action: "force-push", repository, worktree: "/w", target: { ...push.target, branch: "GH-7", commit: push.to, lease: HEAD } } as never]);
	syncResult = { outcome: "failed", failure: { diagnostic: "stale info" } } as never;
	expect(await machine().push(repository, "/w", push as never)).toEqual({ ok: false, message: "stale info" });
});

describe("abort", () => {
	const commit = (file: string, text: string) => {
		writeFileSync(join(repository, file), text);
		git(repository, "add", file);
		git(repository, "commit", "-m", `${file} ${text}`);
		return git(repository, "rev-parse", "HEAD").trim();
	};

	/** The branch `work`, its rebase onto main stopped on a conflict. */
	function stopped(): string {
		git(repository, "init", "-b", "main");
		commit("port", "80\n");
		git(repository, "switch", "-c", "work");
		const head = commit("port", "8080\n");
		git(repository, "switch", "main");
		commit("port", "9090\n");
		git(repository, "switch", "work");
		expect(() => git(repository, "rebase", "main")).toThrow();
		return head;
	}

	test("undoes only the rebase of the branch and commit it was asked about", async () => {
		const head = stopped();
		expect(await readRebaseOrigin(repository)).toBe(head);
		const one = machine();
		expect(await one.abort(repository, repository, { branch: "work", head: HEAD })).toBe(false);
		expect(await one.abort(repository, repository, { branch: "other", head })).toBe(false);
		expect(await readRebasingBranch(repository)).toBe("work");
		expect(written).toEqual([]);
		expect(await one.abort(repository, repository, { branch: "work", head })).toBe(true);
		expect(await readRebasingBranch(repository)).toBeNull();
		expect(await readRebaseOrigin(repository)).toBeNull();
		expect(git(repository, "rev-parse", "HEAD").trim()).toBe(head);
	});
});
