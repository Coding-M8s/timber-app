import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEditorLauncher } from "../src/bun/editor";
import { createFileManagerOpener } from "../src/bun/file-manager";
import { openWebLink } from "../src/bun/open-link";
import { searchPath } from "../src/bun/timber";
import type { Repository } from "../src/shared/model";
import { defaultPreferences } from "../src/shared/preferences";
import { windows } from "./support/runtime";

/*
 * In the process Electrobun starts on Windows the search path is named only
 * `Path`, and `process.env` is case-sensitive there. A terminal names it
 * `PATH`, so a missed spelling shows only in the installed app.
 */
describe("programs are found when the environment names its search path only Path", () => {
	const platform = windows ? "win32" : "linux";
	let root: string;
	let bin: string;
	let worktree: string;

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-path-spelling-")));
		bin = join(root, "bin");
		worktree = join(root, "worktree");
		mkdirSync(bin);
		mkdirSync(worktree);
		// Stand-ins, so that no browser, file manager, or editor opens.
		for (const name of windows ? ["rundll32.exe", "explorer.exe", "fake-editor.exe"] : ["xdg-open", "fake-editor"]) {
			const file = join(bin, name);
			if (windows) copyFileSync(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "whoami.exe"), file);
			else writeFileSync(file, "#!/bin/sh\nexit 0\n");
			chmodSync(file, 0o755);
		}
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	});

	/** Run with a plain, case-sensitive `process.env`, as the installed app has. */
	async function withEnvironment<T>(environment: Record<string, string>, run: () => T | Promise<T>): Promise<T> {
		const saved = process.env;
		process.env = environment as typeof process.env;
		try {
			return await run();
		} finally {
			process.env = saved;
		}
	}

	const listed = (): Repository => ({
		path: root, name: "repo", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [{
			id: worktree, path: worktree, canonicalPath: worktree, branch: "feat/x", head: null, primary: false, detached: false, locked: false, prunable: false,
			pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		}],
	});
	const lookups = { findRepository: async () => listed(), findKnownRepository: async () => null };

	test("the search path is read under either name, PATH first", () => {
		expect(searchPath({ Path: "a" })).toBe("a");
		expect(searchPath({ PATH: "a", Path: "b" })).toBe("a");
		expect(searchPath({})).toBe("");
	});

	test("a web link opens", async () => {
		expect(await withEnvironment({ Path: bin }, () => openWebLink("https://example.com/", platform))).toBe(true);
		expect(await withEnvironment({}, () => openWebLink("https://example.com/", platform))).toBe(false);
	});

	test("a folder shows in the file manager", async () => {
		const result = await withEnvironment({ Path: bin }, () => createFileManagerOpener({ ...lookups, platform }).show({ repository: root, worktree }));
		expect(result).toEqual({ outcome: "shown" });
	});

	test("the editor is found", async () => {
		const launcher = createEditorLauncher({
			...lookups,
			preferences: async () => ({ ...defaultPreferences(), editor: { command: "fake-editor", terminal: false } }),
			environment: { Path: bin },
		});
		expect(await launcher.open({ repository: root, worktree })).not.toMatchObject({ outcome: "not-found" });
	});
});
