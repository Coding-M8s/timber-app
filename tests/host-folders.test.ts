import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHostFolders } from "../src/bun/host-folders";
import { MAX_HOST_FOLDERS } from "../src/shared/host-folders";
import { windows } from "./support/runtime";

/*
 * The folders a phone may browse (issue 914), on real temporary folders. The home folder here is `base/home`, and
 * `base/home-evil` shares its prefix, so a check by prefix alone would let it in.
 */
let base: string;
let home: string;
let evil: string;
let outside: string;
let folders: ReturnType<typeof createHostFolders>;

const OUTSIDE = "That folder is not in your home folder, or it is hidden.";

beforeAll(() => {
	base = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-host-folders-")));
	// Every test here needs links and names Windows cannot make, and is skipped there.
	if (windows) return;
	home = join(base, "home");
	evil = join(base, "home-evil");
	outside = join(base, "elsewhere");
	for (const path of [home, evil, outside]) mkdirSync(path);
	for (const name of ["Zed", "alpha", "Beta", "plain", ".hidden", "with-git-file", "with-git-link", "repo", "has\u0007bell", "turned\u202eround", "with\u200bnothing"]) mkdirSync(join(home, name));
	mkdirSync(join(home, "repo", ".git"));
	mkdirSync(join(home, "plain", "inner"));
	writeFileSync(join(home, "a-file.txt"), "not a folder\n");
	writeFileSync(join(home, "with-git-file", ".git"), "gitdir: /somewhere\n");
	mkdirSync(join(outside, "real-git"));
	symlinkSync(join(outside, "real-git"), join(home, "with-git-link", ".git"));
	mkdirSync(join(home, ".secret", "deep"), { recursive: true });
	mkdirSync(join(outside, "private"));
	writeFileSync(join(outside, "private", "key.txt"), "TOP SECRET\n");
	symlinkSync(outside, join(home, "out-link"));
	symlinkSync(join(home, "plain"), join(home, "in-link"));
	symlinkSync(join(home, ".secret"), join(home, "to-hidden"));
	symlinkSync(join(base, "no-such-place"), join(home, "dangling"));
	folders = createHostFolders({ root: home });
});

afterAll(() => {
	rmSync(base, { recursive: true, force: true });
});

describe.skipIf(windows)("locating a folder", () => {
	test("the home folder and a folder in it answer their real path", async () => {
		expect(await folders.locate(home)).toEqual({ outcome: "located", path: home, home: true });
		expect(await folders.locate(join(home, "plain", "inner"))).toEqual({ outcome: "located", path: join(home, "plain", "inner"), home: false });
	});

	test("a path that is not absolute, has a NUL or a line break, or has a .. segment is outside", async () => {
		for (const bad of ["", "plain", "./plain", "~/plain", `${home}/plain\0`, `${home}/plain\nx`, `${home}/plain\rx`, `${home}/../home/plain`, `${home}/plain/..`, `${home}\\..\\elsewhere`]) {
			expect(await folders.locate(bad)).toEqual({ outcome: "outside", message: OUTSIDE });
		}
	});

	test("a sibling that shares the home folder's prefix is outside", async () => {
		expect(await folders.locate(evil)).toEqual({ outcome: "outside", message: OUTSIDE });
		expect(await folders.locate(`${home}-evil/x`)).toEqual({ outcome: "outside", message: OUTSIDE });
		expect(await folders.locate(base)).toEqual({ outcome: "outside", message: OUTSIDE });
		expect(await folders.locate("/")).toEqual({ outcome: "outside", message: OUTSIDE });
	});

	test("a path outside answers the same whether or not it exists, and missing is only for a path inside", async () => {
		expect(await folders.locate(join(outside, "private"))).toEqual(await folders.locate(join(outside, "no-such")));
		expect(await folders.locate(join(home, "no-such"))).toEqual({ outcome: "missing", message: "There is no such folder." });
		expect(await folders.locate(join(home, "plain", "no", "such"))).toEqual({ outcome: "missing", message: "There is no such folder." });
	});

	test("a file is not a folder", async () => {
		expect(await folders.locate(join(home, "a-file.txt"))).toEqual({ outcome: "missing", message: "There is no such folder." });
	});

	test("a hidden folder, and anything in one, is outside", async () => {
		expect(await folders.locate(join(home, ".hidden"))).toEqual({ outcome: "outside", message: OUTSIDE });
		expect(await folders.locate(join(home, ".secret", "deep"))).toEqual({ outcome: "outside", message: OUTSIDE });
		expect(await folders.locate(join(home, "turned\u202eround"))).toEqual({ outcome: "outside", message: OUTSIDE });
		expect(await folders.locate(join(home, "repo", ".git"))).toEqual({ outcome: "outside", message: OUTSIDE });
	});

	test("a link inside the home folder to a folder inside it answers the real folder, and one that leads out or to a hidden folder is outside without saying where", async () => {
		expect(await folders.locate(join(home, "in-link"))).toEqual({ outcome: "located", path: join(home, "plain"), home: false });
		for (const link of ["out-link", "to-hidden"]) {
			const answer = await folders.locate(join(home, link));
			expect(answer).toEqual({ outcome: "outside", message: OUTSIDE });
			expect(JSON.stringify(answer)).not.toContain(outside);
		}
		expect(await folders.locate(join(home, "out-link", "private"))).toEqual({ outcome: "outside", message: OUTSIDE });
		expect(await folders.locate(join(home, "dangling"))).toEqual({ outcome: "outside", message: OUTSIDE });
	});

	test("what is hidden or behind a link that leads out answers the same whether or not it exists", async () => {
		for (const path of [[".hidden", "no-such"], [".no-such"], ["out-link", "no-such"], ["out-link", "no", "such"], ["to-hidden", "no-such"], ["in-link", ".no-such"]]) {
			expect(await folders.locate(join(home, ...path))).toEqual({ outcome: "outside", message: OUTSIDE });
		}
		expect(await folders.locate(join(home, "in-link", "no-such"))).toEqual({ outcome: "missing", message: "There is no such folder." });
	});

	test("a home folder reached through a link works, and its real path is what is answered", async () => {
		const door = join(base, "door");
		symlinkSync(home, door);
		const through = createHostFolders({ root: door });
		expect(await through.locate(join(door, "plain"))).toEqual({ outcome: "located", path: join(home, "plain"), home: false });
		expect(await through.locate(join(home, "plain"))).toEqual({ outcome: "located", path: join(home, "plain"), home: false });
		expect(await through.locate(evil)).toEqual({ outcome: "outside", message: OUTSIDE });
		const listing = await through.list({ path: null });
		expect(listing).toMatchObject({ outcome: "listed", path: home, parent: null });
		rmSync(door);
	});
});

describe.skipIf(windows)("listing folders", () => {
	test("lists the home folder: folders only, by name ignoring case, with hidden ones and control names left out", async () => {
		const listed = await folders.list({ path: null });
		expect(listed).toEqual({
			outcome: "listed",
			path: home,
			parent: null,
			folders: [
				{ name: "alpha", repository: false },
				{ name: "Beta", repository: false },
				{ name: "in-link", repository: false },
				{ name: "plain", repository: false },
				{ name: "repo", repository: true },
				{ name: "with-git-file", repository: false },
				{ name: "with-git-link", repository: false },
				{ name: "Zed", repository: false },
			],
			more: 0,
		});
	});

	test("a link that leads out, to a hidden folder, or nowhere is not listed, and names carry no path", async () => {
		const text = JSON.stringify(await folders.list({ path: home }));
		for (const name of ["out-link", "to-hidden", "dangling", "a-file.txt", ".hidden", ".secret", "bell"]) expect(text).not.toContain(name);
		expect(text).not.toContain(outside);
		expect(text).not.toContain("TOP SECRET");
	});

	test("a folder lists its folders, and the path answered is real, with its parent", async () => {
		expect(await folders.list({ path: join(home, "plain") })).toEqual({ outcome: "listed", path: join(home, "plain"), parent: home, folders: [{ name: "inner", repository: false }], more: 0 });
		expect(await folders.list({ path: join(home, "in-link") })).toMatchObject({ outcome: "listed", path: join(home, "plain"), parent: home });
	});

	test("a path that cannot be listed answers the reason of locate", async () => {
		expect(await folders.list({ path: outside })).toEqual({ outcome: "outside", message: OUTSIDE });
		expect(await folders.list({ path: join(home, "..") })).toEqual({ outcome: "outside", message: OUTSIDE });
		expect(await folders.list({ path: join(home, "out-link") })).toEqual({ outcome: "outside", message: OUTSIDE });
		expect(await folders.list({ path: join(home, "gone") })).toMatchObject({ outcome: "missing" });
	});

	test("only a real .git folder marks a repository, and listing reads nothing inside it", async () => {
		const listed = await folders.list({ path: null });
		if (listed.outcome !== "listed") throw new Error("not listed");
		const marked = listed.folders.filter(entry => entry.repository).map(entry => entry.name);
		expect(marked).toEqual(["repo"]);
	});

	test.skipIf(process.getuid?.() === 0)("a folder that cannot be read answers failed, in plain words", async () => {
		const locked = join(home, "plain", "inner");
		chmodSync(locked, 0o000);
		try {
			expect(await folders.list({ path: locked })).toEqual({ outcome: "failed", message: "Timber is not allowed to read that folder." });
		} finally {
			chmodSync(locked, 0o755);
		}
	});

	test("a listing is capped, and `more` counts the folders left out", async () => {
		const crowded = join(base, "crowded");
		mkdirSync(crowded);
		for (let at = 0; at < MAX_HOST_FOLDERS + 3; at++) mkdirSync(join(crowded, `f${String(at).padStart(4, "0")}`));
		const listed = await createHostFolders({ root: crowded }).list({ path: null });
		if (listed.outcome !== "listed") throw new Error("not listed");
		expect(listed.folders).toHaveLength(MAX_HOST_FOLDERS);
		expect(listed.more).toBe(3);
		expect(listed.folders[0]!.name).toBe("f0000");
		expect(listed.folders.at(-1)!.name).toBe(`f${String(MAX_HOST_FOLDERS - 1).padStart(4, "0")}`);
	});
});
