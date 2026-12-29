import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLandingSetUp } from "../src/bun/landing-setup";
import type { TimberStatus } from "../src/shared/model";
import { windows } from "./support/runtime";
import { standInTimber } from "./support/timber";

const root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-landing-setup-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** The set up of a landing worktree (issue 1537), with a stand-in Timber that ends with `exitCode`. */
function setUp(name: string, output: string, exitCode: number) {
	const timber = standInTimber(root, name, output, exitCode);
	const status = { state: "ready", path: timber.path } as TimberStatus;
	return { folder: timber.folder, run: createLandingSetUp({ timber: async () => status }) };
}

describe.skipIf(windows)("the setup scripts of a landing worktree", () => {
	test("Timber's setup runs in the worktree, and a success answers nothing", async () => {
		const { folder, run } = setUp("works", "done\n", 0);
		expect(await run(root, root, new AbortController().signal)).toBeNull();
		expect(readFileSync(join(folder, "arguments"), "utf8").trim()).toBe(`open --setup --no-editor --no-agent -- ${root}`);
		expect(realpathSync(readFileSync(join(folder, "cwd"), "utf8").trim())).toBe(root);
	});

	test("a failure answers what it printed", async () => {
		const { run } = setUp("fails", "no such package\n", 3);
		expect(await run(root, root, new AbortController().signal)).toBe("Setup failed with exit code 3. no such package");
	});

	test("a stop that came first runs nothing", async () => {
		const { run } = setUp("stopped", "", 0);
		expect(await run(root, root, AbortSignal.abort())).toBe("Setup was stopped before it ran.");
	});
});
