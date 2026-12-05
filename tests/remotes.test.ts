import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listRemotes } from "../src/bun/remotes";
import { fingerprint, git, makeRepository } from "./support/timber";

/** `listRemotes` (issue 676) in real repositories: what Copy link and a review link read. */

let root: string;

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-remotes-")));
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

const listed = (...paths: string[]) => async (path: string) => paths.includes(path);

describe("listRemotes in a real repository", () => {
	test("lists each remote with its fetch URL, credentials taken out, and leaves files and refs as they were", async () => {
		const folder = makeRepository(root, "remotes");
		git(folder, "remote", "add", "origin", "https://bob:ghp_secret@github.com/coding-m8s/timber.git");
		git(folder, "remote", "add", "upstream", "git@github.com:acme/timber.git");
		git(folder, "remote", "set-url", "--push", "upstream", "git@github.com:acme/push-only.git");
		const before = fingerprint(folder);
		const remotes = await listRemotes(folder, listed(folder));
		expect(remotes).toEqual([
			{ name: "origin", url: "https://github.com/coding-m8s/timber.git" },
			{ name: "upstream", url: "git@github.com:acme/timber.git" },
		]);
		expect(JSON.stringify(remotes)).not.toContain("ghp_secret");
		expect(fingerprint(folder)).toBe(before);
	});

	test("an insteadOf rewrite is applied, as Git fetches with it", async () => {
		const folder = makeRepository(root, "rewrite");
		git(folder, "config", "url.git@github.com:.insteadOf", "gh:");
		git(folder, "remote", "add", "origin", "gh:acme/app.git");
		expect(await listRemotes(folder, listed(folder))).toEqual([{ name: "origin", url: "git@github.com:acme/app.git" }]);
	});

	test("is empty for a repository with no remote, one not in the list, and a folder Git cannot read", async () => {
		const folder = makeRepository(root, "none");
		expect(await listRemotes(folder, listed(folder))).toEqual([]);
		const other = makeRepository(root, "unlisted");
		git(other, "remote", "add", "origin", "https://github.com/a/b.git");
		expect(await listRemotes(other, listed(folder))).toEqual([]);
		const missing = join(root, "missing");
		expect(await listRemotes(missing, listed(missing))).toEqual([]);
	});
});
