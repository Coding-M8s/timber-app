import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { phoneHandlers, withinImageCap, withinListCap } from "../src/bun/phone-handlers";
import { createWorktreeFileList } from "../src/bun/worktree-file-list";
import { createWorktreeFiles } from "../src/bun/worktree-files";
import { createWorktreeFolders } from "../src/bun/worktree-folders";
import { createWorktreeTextSearch } from "../src/bun/worktree-text-search";
import type { Repository } from "../src/shared/model";
import { MAX_PHONE_IMAGE_BYTES, MAX_PHONE_LISTED_FILES } from "../src/shared/phone/files-params";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import type { WorktreeFileResult } from "../src/shared/worktree-files";
import { noSyncSources, noTerminals, noFileChanges } from "./support/phone";
import { windows } from "./support/runtime";
import { fingerprint, git } from "./support/timber";

/*
 * The file browser's reads (issue 822) through the phone's own handler table over the main process's real file,
 * folder, and list readers, on a real temporary repository: a path or link that leads out is refused and its
 * contents never appear, and reading changes no file or ref.
 */
let root: string;
let primary: string;
let linked: string;
let secret: string;
let handlers: ReturnType<typeof phoneHandlers>;

const listed = (): Repository => ({
	path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
	worktrees: [primary, linked].map(path => ({
		id: path, path, canonicalPath: path, branch: "feat/x", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	})),
});

/** What a phone asks through the bridge: the request goes through the call's `params` first, as the bridge does. */
async function asked<Method extends "listWorktreeFolder" | "listWorktreeFiles" | "readWorktreeFile" | "readImageFile" | "searchWorktreeText" | "readFileStamp">(method: Method, request: unknown) {
	const read = PHONE_METHODS[method].params(request);
	if (!read.ok) throw new Error(`refused: ${"reason" in read ? read.reason : ""}`);
	return (handlers[method] as (params: unknown) => Promise<unknown>)(read.value);
}

describe.skipIf(windows)("the phone's file browser on a real repository", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-files-")));
		primary = join(root, "sample");
		linked = join(root, "sample-worktrees", "feat-x");
		secret = join(root, "outside");
		mkdirSync(secret);
		writeFileSync(join(secret, "secret.txt"), "TOP SECRET CONTENTS\n");
		writeFileSync(join(secret, "pixel.png"), "not really a png");
		git(root, "init", "--initial-branch=main", primary);
		mkdirSync(join(primary, "src"));
		writeFileSync(join(primary, ".gitignore"), "node_modules/\n.env\n");
		writeFileSync(join(primary, "src", "app.ts"), "export const answer = 42;\n");
		git(primary, "add", "--all");
		git(primary, "commit", "-m", "Files");
		git(primary, "worktree", "add", "-b", "feat/x", linked);
		writeFileSync(join(linked, ".env"), "KEY=value\n");
		mkdirSync(join(linked, "node_modules", "pkg"), { recursive: true });
		writeFileSync(join(linked, "node_modules", "pkg", "index.js"), "module.exports = 1;\n");
		symlinkSync(join(secret, "secret.txt"), join(linked, "leak.txt"));
		symlinkSync(secret, join(linked, "leakdir"));
		symlinkSync(join(secret, "pixel.png"), join(linked, "leak.png"));
		const findRepository = async (path: string) => path === primary ? listed() : null;
		handlers = phoneHandlers({
			listRepositories: async () => [], listTerminals: () => [], listSidebarTags: async () => ({}) as never, listTags: async () => [],
			includes: async path => path === primary, loadRepository: async () => null,
			fileChanges: noFileChanges, terminals: noTerminals,
			...noSyncSources,
			readShowIgnoredFiles: async () => false,
			files: createWorktreeFiles({ findRepository }),
			find: { known: findRepository, fresh: findRepository },
			folders: createWorktreeFolders({ findRepository }),
			fileList: createWorktreeFileList({ findRepository }),
			textSearch: createWorktreeTextSearch({ findRepository }),
		});
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	const place = () => ({ repository: primary, worktree: linked });

	test("a file's stamp changes with the file, says nothing of where a link out leads, and is for a listed worktree only (issue 823)", async () => {
		const env = { ...place(), path: ".env" };
		const first = await asked("readFileStamp", env);
		expect(await asked("readFileStamp", env)).toBe(first as string);
		writeFileSync(join(linked, ".env"), "KEY=longer value\n");
		expect(await asked("readFileStamp", env)).not.toBe(first as string);
		writeFileSync(join(linked, ".env"), "KEY=value\n");
		expect(await asked("readFileStamp", { ...place(), path: "leak.txt" })).toBe("outside");
		expect(await asked("readFileStamp", { repository: primary, worktree: secret, path: "secret.txt" })).toBe("not-listed");
		expect(await asked("readFileStamp", { repository: secret, worktree: secret, path: "secret.txt" })).toBe("not-listed");
	});

	test("a link to a file outside the worktree is refused as text and as a picture, and its contents are never in the answer", async () => {
		const text = await asked("readWorktreeFile", { ...place(), path: "leak.txt" });
		const picture = await asked("readImageFile", { ...place(), path: "leak.png" });
		for (const answer of [text, picture]) {
			expect(answer).toMatchObject({ outcome: "outside" });
			expect(JSON.stringify(answer)).not.toContain("TOP SECRET");
			expect(JSON.stringify(answer)).not.toContain("not really a png");
		}
	});

	test("a link to a folder outside the worktree is refused, and a file read through it too", async () => {
		const folder = await asked("listWorktreeFolder", { ...place(), folder: "leakdir", ignored: true });
		expect(folder).toMatchObject({ outcome: "outside" });
		expect(JSON.stringify(folder)).not.toContain("secret.txt");
		const through = await asked("readWorktreeFile", { ...place(), path: "leakdir/secret.txt" });
		expect(through).toMatchObject({ outcome: "outside" });
		expect(JSON.stringify(through)).not.toContain("TOP SECRET");
	});

	test("a path that steps out, or has no worktree, never reaches a reader", async () => {
		await expect(asked("readWorktreeFile", { ...place(), path: "../outside/secret.txt" })).rejects.toThrow("refused");
		await expect(asked("readWorktreeFile", { ...place(), path: join(secret, "secret.txt") })).rejects.toThrow("refused");
		await expect(asked("readImageFile", { path: join(secret, "pixel.png") })).rejects.toThrow("refused");
		await expect(asked("listWorktreeFolder", { ...place(), folder: "../outside", ignored: false })).rejects.toThrow("refused");
		await expect(asked("listWorktreeFolder", { ...place(), folder: secret, ignored: false })).rejects.toThrow("refused");
	});

	test("a worktree that Timber does not list is refused for every read", async () => {
		const stranger = { repository: primary, worktree: secret };
		expect(await asked("listWorktreeFolder", { ...stranger, folder: "", ignored: false })).toMatchObject({ outcome: "not-listed" });
		expect(await asked("listWorktreeFiles", { ...stranger, ignored: false })).toMatchObject({ outcome: "not-listed" });
		expect(await asked("readWorktreeFile", { ...stranger, path: "secret.txt" })).toMatchObject({ outcome: "not-listed" });
		expect(await asked("readImageFile", { ...stranger, path: "pixel.png" })).toMatchObject({ outcome: "not-listed" });
		expect(await asked("readWorktreeFile", { repository: join(root, "elsewhere"), worktree: linked, path: "leak.txt" })).toMatchObject({ outcome: "not-listed" });
	});

	test("ignored entries are marked, and left out when they are not asked for", async () => {
		const names = (answer: unknown) => (answer as { entries: { name: string; ignored: boolean }[] }).entries.map(entry => `${entry.name}${entry.ignored ? " (ignored)" : ""}`);
		expect(names(await asked("listWorktreeFolder", { ...place(), folder: "", ignored: false }))).not.toContain(".env (ignored)");
		expect(names(await asked("listWorktreeFolder", { ...place(), folder: "", ignored: true }))).toEqual(expect.arrayContaining([".env (ignored)", "node_modules (ignored)", "src"]));
		const files = (answer: unknown) => (answer as { files: { path: string; ignored: boolean }[] }).files.map(file => `${file.path}${file.ignored ? " (ignored)" : ""}`);
		expect(files(await asked("listWorktreeFiles", { ...place(), ignored: false }))).not.toContain(".env (ignored)");
		const all = files(await asked("listWorktreeFiles", { ...place(), ignored: true }));
		expect(all).toEqual(expect.arrayContaining(["src/app.ts", ".env (ignored)", "node_modules/pkg/index.js (ignored)"]));
		expect(all.indexOf("src/app.ts")).toBeLessThan(all.indexOf(".env (ignored)"));
	});

	test("a file in the worktree is read, and reading changes no file or ref", async () => {
		const before = [fingerprint(primary), fingerprint(linked)];
		const answer = await asked("readWorktreeFile", { ...place(), path: "src/app.ts" });
		expect(answer).toMatchObject({ outcome: "read", content: { kind: "text", text: "export const answer = 42;\n" } });
		await asked("listWorktreeFolder", { ...place(), folder: "src", ignored: true });
		await asked("listWorktreeFiles", { ...place(), ignored: true });
		await asked("readImageFile", { ...place(), path: "src/app.ts" });
		expect([fingerprint(primary), fingerprint(linked)]).toEqual(before);
	});

	describe("the text search (issue 915)", () => {
		const place = () => ({ repository: primary, worktree: linked });
		const paths = (answer: unknown) => (answer as { matches: { path: string }[] }).matches.map(match => match.path);

		test("finds a line of a tracked file, with its line and column", async () => {
			expect(await asked("searchWorktreeText", { ...place(), query: "answer" })).toEqual({
				outcome: "found", cut: null,
				matches: [{ path: "src/app.ts", line: 1, column: 14, text: "export const answer = 42;", cutBefore: false, cutAfter: false }],
			});
			expect(paths(await asked("searchWorktreeText", { ...place(), query: "answer", wholeWord: true }))).toEqual(["src/app.ts"]);
			expect(paths(await asked("searchWorktreeText", { ...place(), query: "answe", wholeWord: true }))).toEqual([]);
		});

		test("the text of an ignored file is not found", async () => {
			expect(await asked("searchWorktreeText", { ...place(), query: "KEY=value" })).toEqual({ outcome: "found", matches: [], cut: null });
			expect(await asked("searchWorktreeText", { ...place(), query: "module.exports" })).toEqual({ outcome: "found", matches: [], cut: null });
		});

		test("a worktree that Timber does not list is refused, and its text never appears", async () => {
			const answer = await asked("searchWorktreeText", { repository: primary, worktree: secret, query: "SECRET" });
			expect(answer).toMatchObject({ outcome: "not-listed" });
			expect(JSON.stringify(answer)).not.toContain("TOP SECRET");
			expect(await asked("searchWorktreeText", { repository: join(root, "elsewhere"), worktree: linked, query: "answer" })).toMatchObject({ outcome: "not-listed" });
		});

		test("a query the search refuses never reaches it", async () => {
			await expect(asked("searchWorktreeText", { ...place(), query: "a\nb" })).rejects.toThrow("refused");
			await expect(asked("searchWorktreeText", { ...place(), query: "x", wholeWord: "yes" })).rejects.toThrow("refused");
		});

		test("searching changes no file or ref", async () => {
			const before = [fingerprint(primary), fingerprint(linked)];
			await asked("searchWorktreeText", { ...place(), query: "answer" });
			await asked("searchWorktreeText", { ...place(), query: "KEY" });
			expect([fingerprint(primary), fingerprint(linked)]).toEqual(before);
		});

		test("a search through the phone's own instance does not stop one running in the window's", async () => {
			// A fake Git that prints a match, says it started, and then waits until the test releases it: no time is in the test.
			const gate = mkdtempSync(join(root, "gate-"));
			const release = join(gate, "release");
			const blocked = join(root, "blocked-git");
			writeFileSync(blocked, `#!/bin/sh\nprintf 'a.txt\\0001\\000hello\\n'\ntouch "${gate}/started.$$"\nwhile [ ! -f "${release}" ]; do sleep 0.02; done\n`);
			chmodSync(blocked, 0o755);
			const started = async (count: number) => {
				while (readdirSync(gate).filter(name => name.startsWith("started.")).length < count) await Bun.sleep(10);
			};
			const findRepository = async (path: string) => path === primary ? listed() : null;
			const windows = createWorktreeTextSearch({ findRepository, git: blocked, timeoutMs: 60_000 });
			const running = windows.search({ ...place(), query: "hello" });
			await started(1);
			// The phone's search, on its own instance with the real Git, answers while the window's is still running.
			expect(await asked("searchWorktreeText", { ...place(), query: "answer" })).toMatchObject({ outcome: "found" });
			// Had the phone shared the window's instance, the window's search would have answered stopped. It is let go, and finds its match.
			writeFileSync(release, "");
			expect(await running).toMatchObject({ outcome: "found" });
			// Control: one instance stops its own earlier search.
			rmSync(release);
			const shared = createWorktreeTextSearch({ findRepository, git: blocked, timeoutMs: 60_000 });
			const first = shared.search({ ...place(), query: "hello" });
			await started(2);
			const second = shared.search({ ...place(), query: "answer" });
			expect(await first).toEqual({ outcome: "stopped" });
			shared.stop();
			expect(await second).toEqual({ outcome: "stopped" });
			writeFileSync(release, "");
		});
	});
});

describe("the phone's size caps", () => {
	const picture = (bytes: number, data: string | null): WorktreeFileResult => ({ outcome: "read", path: "a.png", content: { kind: "image", type: "png", bytes, data } });

	test("a picture over the phone's cap is answered without its bytes, and one at it is whole", () => {
		expect(withinImageCap(picture(MAX_PHONE_IMAGE_BYTES + 1, "AAAA"))).toEqual(picture(MAX_PHONE_IMAGE_BYTES + 1, null));
		const whole = picture(MAX_PHONE_IMAGE_BYTES, "AAAA");
		expect(withinImageCap(whole)).toBe(whole);
		const text: WorktreeFileResult = { outcome: "read", path: "a.txt", content: { kind: "text", text: "x", lines: 1 } };
		expect(withinImageCap(text)).toBe(text);
		expect(withinImageCap({ outcome: "missing", path: "a", message: "gone" })).toEqual({ outcome: "missing", path: "a", message: "gone" });
	});

	test("a list over the cap is cut, keeping the first files, and says it is not complete", () => {
		const files = Array.from({ length: MAX_PHONE_LISTED_FILES + 5 }, (_, index) => ({ path: `f${index}`, ignored: index > MAX_PHONE_LISTED_FILES - 3 }));
		const cut = withinListCap({ outcome: "listed", files, complete: true });
		if (cut.outcome !== "listed") throw new Error("listed");
		expect(cut.files).toHaveLength(MAX_PHONE_LISTED_FILES);
		expect(cut.files[0]!.path).toBe("f0");
		expect(cut.complete).toBe(false);
		const exact = { outcome: "listed" as const, files: files.slice(0, MAX_PHONE_LISTED_FILES), complete: true };
		expect(withinListCap(exact)).toBe(exact);
		expect(withinListCap({ outcome: "failed", message: "no" })).toEqual({ outcome: "failed", message: "no" });
	});
});
