import { afterAll, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addConfinedFolder, createHostFolders } from "../src/bun/host-folders";
import { UNSAVED_ON_DESKTOP, phoneHandlers } from "../src/bun/phone-handlers";
import { createRepositoryList } from "../src/bun/repository-list";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { MAX_HOST_FOLDERS } from "../src/shared/host-folders";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { PERMISSION_REFUSED } from "../src/shared/phone/settings";
import type { TerminalSession } from "../src/shared/terminal";
import { noFileChanges, noSyncSources, noTerminals } from "./support/phone";
import { windows } from "./support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, makeRepository, realTimber } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

/*
 * A phone adds and removes repositories (issue 914) through its own handler table, over the real folder listing,
 * the real repository list, and a real temporary repository: a write asks the permission again right before it, only a
 * primary checkout inside the home folder is added, and removing changes no file or ref. That the bridge refuses all
 * three while the permission is off is in ./phone-bridge.test.ts.
 */
let root: string;
let home: string;
let app: string;
let linked: string;
let plain: string;
let settingsFile: string;
let cases = 0;

let allow = true;
let unsaved = 0;
let gone: string | null = null;
/** What each `timber ls` of an add waits for, inside the list's turn. */
let inAdd: (() => Promise<void>) | null = null;
/** Runs once a removal has joined the list's queue. */
let afterQueued: () => void = () => {};
let called: string[] = [];
let sessions: Pick<TerminalSession, "id" | "repository">[] = [];
let closed: string[] = [];
let failingClose: string | null = null;
let afterLocate: (() => void) | null = null;
let afterIncludes: (() => void) | null = null;

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-repositories-")));
	home = join(root, "home");
	mkdirSync(home);
	app = makeRepository(home, "app");
	linked = join(home, "app-worktrees", "feat-x");
	git(app, "worktree", "add", "-b", "feat/x", linked);
	mkdirSync(join(app, "nested", "deep"), { recursive: true });
	plain = join(home, "plain");
	mkdirSync(plain);
	makeRepository(home, "other");
	if (!windows) symlinkSync(root, join(home, "out-link"));
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

const reader = createRepositoryReader(async () => ({ state: "ready", source: "path", path: realTimber!, version: "0.1.1" }));

/** The phone's handlers over a new settings file, with every source counted. */
function build(environment: Record<string, string | undefined> = {}) {
	const gated = { ...reader, find: async (folder: string) => {
		await inAdd?.();
		return reader.find(folder);
	} };
	const list = createRepositoryList({ settingsFile, pickFolder: async () => null, reader: gated, environment, warn: () => {} });
	const hostFolders = createHostFolders({ root: home });
	const watched = { ...hostFolders, locate: async (path: string) => {
		const found = await hostFolders.locate(path);
		afterLocate?.();
		return found;
	} };
	const handlers = phoneHandlers({
		...noSyncSources,
		listRepositories: async () => [],
		listSidebarTags: async () => ({}) as never,
		listTags: async () => [],
		loadRepository: async () => null,
		fileChanges: noFileChanges,
		listTerminals: () => sessions as TerminalSession[],
		terminals: { ...noTerminals, close: async id => {
			if (id === failingClose) throw new Error("did not close");
			closed.push(id);
		} },
		includes: async path => {
			called.push("includes");
			const listed = await list.includes(path);
			afterIncludes?.();
			return listed;
		},
		mayChangeRepositories: () => allow,
		unsavedOnDesktop: () => unsaved,
		listHostFolders: request => (called.push("listHostFolders"), hostFolders.list(request)),
		addRepositoryFolder: ({ folder }, whyNot) => (called.push("addRepositoryFolder"), addConfinedFolder(watched, list, folder, whyNot)),
		removeRepository: (path, whyNot) => {
			called.push("removeRepository");
			const removing = list.remove(path, whyNot);
			afterQueued();
			return removing;
		},
	});
	return { list, handlers };
}

type Asked = "listHostFolders" | "addRepositoryFolder" | "removeRepository";

/** What a phone asks through the bridge: the request goes through the call's `params` first, as the bridge does. */
async function asked(handlers: ReturnType<typeof build>["handlers"], method: Asked, request: unknown): Promise<unknown> {
	const read = PHONE_METHODS[method].params(request);
	if (!read.ok) throw new Error(`refused: ${"reason" in read ? read.reason : ""}`);
	return (handlers[method] as (params: unknown, whyGone: () => string | null) => Promise<unknown>)(read.value, () => gone);
}

beforeEach(() => {
	settingsFile = join(root, `config-${cases++}`, "settings.json");
	allow = true;
	unsaved = 0;
	gone = null;
	inAdd = null;
	afterQueued = () => {};
	called = [];
	sessions = [];
	closed = [];
	failingClose = null;
	afterLocate = null;
	afterIncludes = null;
});

const OFF = { outcome: "failed", message: PERMISSION_REFUSED.repositories };

describe.skipIf(realTimber === null || windows)("a phone adds and removes repositories", () => {
	test("a phone finds a repository, adds it, and removes it", async () => {
		const { list, handlers } = build();
		const found = await asked(handlers, "listHostFolders", { path: null });
		expect(found).toMatchObject({ outcome: "listed", path: home, parent: null });
		expect((found as { folders: unknown[] }).folders).toContainEqual({ name: "app", repository: true });
		expect((found as { folders: unknown[] }).folders).toContainEqual({ name: "plain", repository: false });

		expect(await asked(handlers, "addRepositoryFolder", { folder: app })).toMatchObject({ outcome: "added", repository: { path: app, name: "app" } });
		expect((await list.list()).map(repository => repository.path)).toEqual([app]);
		expect(await asked(handlers, "addRepositoryFolder", { folder: app })).toEqual({ outcome: "already-listed", repository: app });

		expect(await asked(handlers, "removeRepository", app)).toEqual({ outcome: "removed" });
		expect(await list.list()).toEqual([]);
	});

	test("a linked worktree, a folder inside a repository, and a folder that is no repository are refused, and nothing is saved", async () => {
		const { list, handlers } = build();
		for (const folder of [linked, join(app, "nested"), join(app, "nested", "deep"), plain]) {
			expect(await asked(handlers, "addRepositoryFolder", { folder })).toEqual({ outcome: "not-a-repository", folder });
		}
		expect(await list.list()).toEqual([]);
		expect(existsSync(settingsFile)).toBe(false);
	});

	test("a folder whose .git is a folder but no repository is refused, also inside a repository, and nothing is saved", async () => {
		const { list, handlers } = build();
		const hollow = join(app, "hollow");
		mkdirSync(join(hollow, ".git"), { recursive: true });
		try {
			expect(await asked(handlers, "addRepositoryFolder", { folder: hollow })).toEqual({ outcome: "not-a-repository", folder: hollow });
			expect(await list.list()).toEqual([]);
		} finally {
			rmSync(hollow, { recursive: true });
		}
	});

	test("a path outside the home folder, with .., or through a link that leads out is refused, and nothing is saved", async () => {
		const { list, handlers } = build();
		expect(await asked(handlers, "addRepositoryFolder", { folder: root })).toMatchObject({ outcome: "outside" });
		expect(await asked(handlers, "addRepositoryFolder", { folder: join(home, "out-link") })).toMatchObject({ outcome: "outside" });
		expect(await asked(handlers, "addRepositoryFolder", { folder: join(home, "no-such") })).toMatchObject({ outcome: "missing" });
		expect(await asked(handlers, "listHostFolders", { path: root })).toMatchObject({ outcome: "outside" });
		expect(await asked(handlers, "listHostFolders", { path: join(home, "out-link") })).toMatchObject({ outcome: "outside" });
		expect(await list.list()).toEqual([]);
	});

	test("a permission turned off while the add runs saves nothing", async () => {
		const { list, handlers } = build();
		afterLocate = () => {
			allow = false;
		};
		expect(await asked(handlers, "addRepositoryFolder", { folder: app })).toEqual(OFF);
		expect(await list.list()).toEqual([]);
		expect(existsSync(settingsFile)).toBe(false);
	});

	test("a permission turned off while a removal starts removes nothing and closes no session", async () => {
		const { list, handlers } = build();
		await asked(handlers, "addRepositoryFolder", { folder: app });
		sessions = [{ id: "s1", repository: app }];
		afterIncludes = () => {
			allow = false;
		};
		expect(await asked(handlers, "removeRepository", app)).toEqual(OFF);
		expect((await list.list()).map(repository => repository.path)).toEqual([app]);
		expect(closed).toEqual([]);
	});

	test("a removal that waits behind an add is refused when the permission went off, the phone went, or text was typed on the desktop meanwhile, each in its own words", async () => {
		const reasons = [
			[() => void (allow = false), PERMISSION_REFUSED.repositories],
			[() => void (gone = "This phone is not connected. Connect again."), "This phone is not connected. Connect again."],
			[() => void (unsaved = 1), UNSAVED_ON_DESKTOP],
		] as const;
		for (const [change, message] of reasons) {
			settingsFile = join(root, `config-${cases++}`, "settings.json");
			[allow, unsaved, gone, inAdd, sessions] = [true, 0, null, null, [{ id: "s1", repository: app }]];
			const { list, handlers } = build();
			await asked(handlers, "addRepositoryFolder", { folder: app });
			// Another add takes the turn and stays in it until the removal waits behind it.
			const started = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			inAdd = () => (started.resolve(), release.promise);
			const adding = asked(handlers, "addRepositoryFolder", { folder: join(home, "other") });
			await started.promise;
			const queued = Promise.withResolvers<void>();
			afterQueued = queued.resolve;
			const removing = asked(handlers, "removeRepository", app);
			await queued.promise;
			change();
			release.resolve();
			await adding;
			expect(await removing).toEqual({ outcome: "failed", message });
			expect(await list.includes(app)).toBe(true);
			expect(closed).toEqual([]);
		}
	});

	test("while the desktop holds text that is not saved, a phone's removal is refused with why, and goes on once it is saved; an add does not wait for it", async () => {
		const { list, handlers } = build();
		unsaved = 2;
		expect(await asked(handlers, "addRepositoryFolder", { folder: app })).toMatchObject({ outcome: "added" });
		sessions = [{ id: "s1", repository: app }];
		expect(await asked(handlers, "removeRepository", app)).toEqual({ outcome: "failed", message: "The desktop has edits that are not saved. Save or discard them there first." });
		expect(await list.includes(app)).toBe(true);
		expect(closed).toEqual([]);
		// The window's own removal does not ask.
		expect(await list.remove(app)).toEqual({ outcome: "removed" });
		await asked(handlers, "addRepositoryFolder", { folder: app });
		unsaved = 0;
		expect(await asked(handlers, "removeRepository", app)).toEqual({ outcome: "removed" });
		expect(closed).toEqual(["s1"]);
	});

	test("an add whose phone went while it ran saves nothing", async () => {
		const { list, handlers } = build();
		inAdd = async () => void (gone = "This phone is not connected. Connect again.");
		expect(await asked(handlers, "addRepositoryFolder", { folder: app })).toEqual({ outcome: "failed", message: "This phone is not connected. Connect again." });
		expect(await list.list()).toEqual([]);
	});

	test("a folder on the way that is swapped for a link out of the home folder after it was checked adds nothing", async () => {
		const { list, handlers } = build();
		const parent = join(home, "work");
		const outside = join(root, "outside");
		for (const folder of [parent, outside]) mkdirSync(folder);
		const inside = makeRepository(parent, "swapped");
		makeRepository(outside, "swapped");
		try {
			afterLocate = () => {
				renameSync(parent, join(root, "moved"));
				symlinkSync(outside, parent);
			};
			expect(await asked(handlers, "addRepositoryFolder", { folder: inside })).toEqual({ outcome: "not-a-repository", folder: inside });
			expect(await list.list()).toEqual([]);
			expect(existsSync(settingsFile)).toBe(false);
		} finally {
			for (const path of [parent, outside, join(root, "moved")]) rmSync(path, { recursive: true, force: true });
		}
	});

	test("the home folder itself is never added, even when it is a repository", async () => {
		const { list } = build();
		expect(await addConfinedFolder(createHostFolders({ root: app }), list, app)).toEqual({ outcome: "not-a-repository", folder: app });
		expect(existsSync(settingsFile)).toBe(false);
	});

	test("removing changes no file or ref, and a path that is not in the list is removed without asking the source", async () => {
		const { handlers } = build();
		await asked(handlers, "addRepositoryFolder", { folder: app });
		called = [];
		expect(await asked(handlers, "removeRepository", plain)).toEqual({ outcome: "removed" });
		expect(called).toEqual(["includes"]);
		const before = [fingerprint(app), fingerprint(linked)];
		expect(await asked(handlers, "removeRepository", app)).toEqual({ outcome: "removed" });
		expect([fingerprint(app), fingerprint(linked)]).toEqual(before);
		expect(existsSync(join(app, ".git"))).toBe(true);
	});

	test("removing closes the sessions of that repository only, and one close that fails does not stop the others", async () => {
		const { handlers } = build();
		await asked(handlers, "addRepositoryFolder", { folder: app });
		sessions = [{ id: "s1", repository: app }, { id: "s2", repository: join(home, "other") }, { id: "s3", repository: app }, { id: "s4", repository: app }];
		failingClose = "s1";
		expect(await asked(handlers, "removeRepository", app)).toEqual({ outcome: "removed" });
		expect(closed).toEqual(["s3", "s4"]);
	});

	test("no session is closed when the removal did not happen", async () => {
		const { handlers } = build({ TIMBER_APP_REPOS: app });
		sessions = [{ id: "s1", repository: app }];
		expect(await asked(handlers, "removeRepository", app)).toEqual({ outcome: "overridden" });
		expect(closed).toEqual([]);
	});

	test("the development override is not changed by an add", async () => {
		const { handlers } = build({ TIMBER_APP_REPOS: app });
		expect(await asked(handlers, "addRepositoryFolder", { folder: join(home, "other") })).toEqual({ outcome: "overridden" });
		expect(existsSync(settingsFile)).toBe(false);
	});

	test("the listing of a big folder is capped at what the phone may be sent", async () => {
		const crowded = join(home, "crowded");
		mkdirSync(crowded);
		for (let at = 0; at < MAX_HOST_FOLDERS + 1; at++) mkdirSync(join(crowded, `d${at}`));
		const { handlers } = build();
		const listed = await asked(handlers, "listHostFolders", { path: crowded }) as { folders: unknown[]; more: number };
		expect(listed.folders).toHaveLength(MAX_HOST_FOLDERS);
		expect(listed.more).toBe(1);
		rmSync(crowded, { recursive: true });
	});
});

describe("what a phone may ask", () => {
	const take = (method: Asked, params: unknown) => PHONE_METHODS[method].params(params);

	test("the folder list takes a path or null, and nothing else", () => {
		expect(take("listHostFolders", { path: null })).toEqual({ ok: true, value: { path: null } });
		expect(take("listHostFolders", { path: "/home/a/b" })).toEqual({ ok: true, value: { path: "/home/a/b" } });
		const given = { path: "/home/a", extra: 1 };
		for (const bad of [undefined, null, "/home/a", {}, { path: "" }, { path: 3 }, { path: "/home/a/../b" }, { path: "/home/a\\..\\b" }, { path: "/home/a\0" }, { path: "/home/a\nb" }, { path: "/".repeat(4097) }, given]) {
			expect(take("listHostFolders", bad)).toMatchObject({ ok: false });
		}
	});

	test("the add takes one folder, a fresh object, and refuses the same bad paths", () => {
		const given = { folder: "/home/a/app" };
		const read = take("addRepositoryFolder", given);
		expect(read).toEqual({ ok: true, value: { folder: "/home/a/app" } });
		expect(read.ok && read.value).not.toBe(given);
		for (const bad of [undefined, null, "/home/a/app", {}, { folder: "" }, { folder: null }, { folder: "/home/../app" }, { folder: "/home/a\0" }, { folder: "/home/a\nb" }, { folder: "x".repeat(4097) }, { folder: "/a", also: true }]) {
			expect(take("addRepositoryFolder", bad)).toMatchObject({ ok: false });
		}
	});

	test("the removal takes the path as text", () => {
		expect(take("removeRepository", "/home/a/app")).toEqual({ ok: true, value: "/home/a/app" });
		for (const bad of [undefined, null, "", 3, {}, { path: "/home/a" }, ["/home/a"], "/home/../a", "/home/a\0", "/home/a\n", "x".repeat(4097)]) {
			expect(take("removeRepository", bad)).toMatchObject({ ok: false });
		}
	});

	test("all three need the repositories permission, and only the list is a read", () => {
		expect([PHONE_METHODS.listHostFolders.permission, PHONE_METHODS.addRepositoryFolder.permission, PHONE_METHODS.removeRepository.permission]).toEqual(["repositories", "repositories", "repositories"]);
		expect([PHONE_METHODS.listHostFolders.writes, PHONE_METHODS.addRepositoryFolder.writes, PHONE_METHODS.removeRepository.writes]).toEqual([false, true, true]);
	});
});
