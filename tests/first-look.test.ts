import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFirstLook, listingDiffers } from "../src/bun/first-look";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { createShownListings } from "../src/bun/shown-listings";
import { createWorktreeLooks } from "../src/bun/worktree-stamp";
import type { FileChange } from "../src/shared/file-changes";
import type { Repository, WorktreeChanges } from "../src/shared/model";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, makeRepository, ready, realTimber } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const file = (path: string, kind: FileChange["kind"] = "modified", area: FileChange["area"] = "unstaged"): FileChange =>
	({ area, kind, path, previousPath: null, added: null, removed: null, version: "" });
const known = (modified: string[], untracked: string[] = []): WorktreeChanges => ({ kind: "known", modified, untracked });

describe("listingDiffers", () => {
	test("a file modified or added since the listing differs", () => {
		expect(listingDiffers(known([]), [file("r.txt")])).toBe(true);
		expect(listingDiffers(known([]), [file("new.txt", "untracked", "untracked")])).toBe(true);
		expect(listingDiffers(known(["r.txt"]), [])).toBe(true);
	});

	test("the same files do not differ, whatever order or area they come in", () => {
		const files = [file("b.txt", "modified", "staged"), file("b.txt"), file("a.txt", "renamed", "staged"), file("n/u.txt", "untracked", "untracked")];
		expect(listingDiffers(known(["a.txt", "b.txt"], ["n/u.txt"]), files)).toBe(false);
	});

	test("an untracked file is not the same as a modified one", () => {
		expect(listingDiffers(known(["x.txt"]), [file("x.txt", "untracked", "untracked")])).toBe(true);
	});

	test("nothing shown, or files Timber could not read, never differ", () => {
		expect(listingDiffers(null, [file("r.txt")])).toBe(false);
		expect(listingDiffers({ kind: "unknown", reason: "unreadable" }, [file("r.txt")])).toBe(false);
	});
});

describe("createFirstLook", () => {
	const place = { repository: "/work/b", worktree: "/work/b", id: "b" };

	test("is stale once for the same stamp, so a difference no listing mends starts one listing, not one per click", async () => {
		let stamp = "one";
		const look = createFirstLook({
			readLook: async () => ({ stamp, files: [file("r.txt")] }),
			shownChanges: async () => known([]),
		});
		expect(await look(place)).toEqual({ stamp: "one", stale: true });
		expect(await look(place)).toEqual({ stamp: "one", stale: false });
		stamp = "two";
		expect(await look(place)).toEqual({ stamp: "two", stale: true });
	});

	test("is stale again for a stamp it was stale with before, once the listing caught up between", async () => {
		let shown = known([]);
		const look = createFirstLook({ readLook: async () => ({ stamp: "s", files: [file("r.txt")] }), shownChanges: async () => shown });
		expect((await look(place))?.stale).toBe(true);
		shown = known(["r.txt"]);
		expect((await look(place))?.stale).toBe(false);
		shown = known([]);
		expect((await look(place))?.stale).toBe(true);
	});

	test("answers null when the stamp cannot be read", async () => {
		const look = createFirstLook({ readLook: async () => null, shownChanges: async () => known([]) });
		expect(await look(place)).toBeNull();
	});
});

describe("createShownListings", () => {
	const worktree = (path: string, changes: WorktreeChanges) => ({ path, changes }) as Repository["worktrees"][number];
	const repository = (path: string, changes: WorktreeChanges, failure: string | null = null) =>
		({ path, failure, worktrees: failure === null ? [worktree(path, changes)] : [] }) as unknown as Repository;

	test("keeps what the window was given, from a whole list or one repository", async () => {
		const shown = createShownListings();
		await shown.shown(async () => [repository("/a", known([])), repository("/b", known(["x"]))]);
		expect(await shown.changesOf({ repository: "/b", worktree: "/b" })).toEqual(known(["x"]));
		await shown.shown(async () => repository("/b", known([])));
		expect(await shown.changesOf({ repository: "/b", worktree: "/b" })).toEqual(known([]));
		expect(await shown.changesOf({ repository: "/b", worktree: "/elsewhere" })).toBeNull();
		expect(await shown.changesOf({ repository: "/c", worktree: "/c" })).toBeNull();
	});

	test("a failed read keeps the last good listing, as the window does", async () => {
		const shown = createShownListings();
		await shown.shown(async () => repository("/a", known(["x"])));
		await shown.shown(async () => repository("/a", known([]), "Timber failed"));
		expect(await shown.changesOf({ repository: "/a", worktree: "/a" })).toEqual(known(["x"]));
	});

	test("waits for a read under way, and an older read that ends late does not replace a newer one", async () => {
		const shown = createShownListings();
		let finishOld: (answer: Repository) => void = () => {};
		const old = shown.shown(() => new Promise<Repository>(resolve => (finishOld = resolve)));
		await shown.shown(async () => repository("/a", known(["new"])));
		const asked = shown.changesOf({ repository: "/a", worktree: "/a" });
		finishOld(repository("/a", known(["old"])));
		await old;
		expect(await asked).toEqual(known(["new"]));
	});
});

describe.skipIf(realTimber === null)("the first look against Timber's own listing, on a real repository", () => {
	let root: string;
	let primary: string;

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-first-look-")));
		primary = makeRepository(root, "sample", { "a.txt": "a\n", "c.txt": "c\n", "d/e/b.txt": "b\n" });
		// Every kind of change Timber and Git might name apart: a rename, a deletion, a staged add, a nested untracked file, a space.
		writeFileSync(join(primary, "a.txt"), "edited\n");
		git(primary, "mv", "c.txt", "c2.txt");
		unlinkSync(join(primary, "d", "e", "b.txt"));
		writeFileSync(join(primary, "s.txt"), "staged\n");
		git(primary, "add", "s.txt");
		mkdirSync(join(primary, "n", "m"), { recursive: true });
		writeFileSync(join(primary, "n", "m", "u.txt"), "untracked\n");
		writeFileSync(join(primary, "sp ace.txt"), "space\n");
	});

	afterAll(() => rmSync(root, { recursive: true, force: true }));

	test("matches a fresh listing, differs after an edit made since, matches again once listed again, and changes nothing", async () => {
		const reader = createRepositoryReader(async () => ready(realTimber!));
		const shown = createShownListings();
		const look = createFirstLook({
			readLook: createWorktreeLooks({ targets: () => [{ path: primary, commonDir: join(primary, ".git") }] }),
			shownChanges: place => shown.changesOf(place),
		});
		const place = { repository: primary, worktree: primary, id: "sample" };

		await shown.shown(() => reader.reload(primary));
		const before = fingerprint(root);
		expect(await look(place)).toMatchObject({ stale: false });
		expect(fingerprint(root)).toBe(before);

		// Edited while another worktree was selected: no listing saw it.
		writeFileSync(join(primary, "r.txt"), "edited elsewhere\n");
		writeFileSync(join(primary, "c2.txt"), "renamed and edited\n");
		expect(await look(place)).toMatchObject({ stale: true });

		await shown.shown(() => reader.reload(primary));
		const after = fingerprint(root);
		expect(await look(place)).toMatchObject({ stale: false });
		expect(fingerprint(root)).toBe(after);
	});
});
