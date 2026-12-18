import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSavedPreferences } from "../src/bun/preferences";
import { createRepositoryList } from "../src/bun/repository-list";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { type SettingsHolder, createSettingsHolder, writeSettings } from "../src/bun/settings";
import { arenasWithColors, createSidebarTags } from "../src/bun/sidebar-tags";
import { type Arena, type ArenaAttempt, type ArenaList, type NewArenaResult, arenaSight } from "../src/shared/arenas";
import type { Repository } from "../src/shared/model";
import { parseSettings } from "../src/shared/settings";
import { type SidebarTags, WORK_TAG_ID, worktreeTagId } from "../src/shared/worktree-tags";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, isolatedEnvironment, makeRepository, ready, realTimber } from "./support/timber";

let root: string;
let primary: string;
let other: string;
let settingsFile: string;
let holder: SettingsHolder;
let cases = 0;

beforeAll(() => {
	// Git reports real paths, so resolve the temporary folder once (it is a link on macOS).
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-tags-")));
	primary = makeRepository(root, "shop");
	other = makeRepository(root, "notes");
	git(primary, "worktree", "add", "-b", "feat/a", join(root, "shop-worktrees", "feat-a"));
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

beforeEach(async () => {
	settingsFile = join(root, `config-${cases++}`, "timber-app", "settings.json");
	await writeSettings(settingsFile, {
		repositories: [primary, other].map(path => ({ path, commonDir: join(path, ".git") })),
		groups: [{ id: "g-1", name: "Clients" }],
	});
	holder = createSettingsHolder(settingsFile, () => {});
});

const saved = () => parseSettings(readFileSync(settingsFile, "utf8"))!;
const treeA = () => join(root, "shop-worktrees", "feat-a");
/** A listing of the primary checkout that worked, naming these worktrees. */
const listing = (path: string, worktrees: string[], failure: string | null = null): Repository => ({
	path, name: "shop", available: true, failure, setup: "repository", fallbackBase: null,
	worktrees: worktrees.map(worktree => ({ path: worktree }) as Repository["worktrees"][number]),
});

describe("worktree tags in the settings file", () => {
	test("start empty: every worktree is Work and no header has a color", async () => {
		const tags = await createSidebarTags(holder, {}).list();
		expect(tags).toEqual({ worktrees: {}, repositories: {}, groups: {}, arenas: {} });
		expect(worktreeTagId(tags, primary, treeA())).toBe(WORK_TAG_ID);
	});

	test("a tag is saved beside its repository, and Work takes it away, with nothing in the repository touched", async () => {
		const before = fingerprint(primary);
		const store = createSidebarTags(holder, {});
		const set = await store.setWorktreeTag({ repository: primary, worktree: treeA(), tag: "review" });
		expect(set).toEqual({ outcome: "saved", tags: { worktrees: { [primary]: { [treeA()]: "review" } }, repositories: {}, groups: {}, arenas: {} } });
		expect(saved().repositories[0]!.worktreeTags).toEqual({ [treeA()]: "review" });
		// Read again from the file, as after a restart.
		expect(await createSidebarTags(createSettingsHolder(settingsFile, () => {}), {}).list()).toEqual((set as { tags: SidebarTags }).tags);
		expect((await store.setWorktreeTag({ repository: primary, worktree: treeA(), tag: WORK_TAG_ID })).outcome).toBe("saved");
		expect(saved().repositories[0]!.worktreeTags).toBeUndefined();
		expect(fingerprint(primary)).toBe(before);
	});

	test("a tag that is not saved, or a repository not in the list, saves nothing", async () => {
		const store = createSidebarTags(holder, {});
		expect(await store.setWorktreeTag({ repository: primary, worktree: treeA(), tag: "tag-9" })).toEqual({ outcome: "unknown" });
		expect(await store.setWorktreeTag({ repository: join(root, "elsewhere"), worktree: treeA(), tag: "review" })).toEqual({ outcome: "unknown" });
		expect((await store.setWorktreeTag({ repository: primary, worktree: "relative/path", tag: "review" })).outcome).toBe("failed");
		expect(saved().repositories.every(entry => entry.worktreeTags === undefined)).toBe(true);
	});

	test("a header's color is saved beside its repository or group, and null takes it away", async () => {
		const store = createSidebarTags(holder, {});
		expect(await store.setHeaderColor({ kind: "repository", path: other }, 4)).toEqual({ outcome: "saved", tags: { worktrees: {}, repositories: { [other]: 4 }, groups: {}, arenas: {} } });
		expect((await store.setHeaderColor({ kind: "group", id: "g-1" }, 2)).outcome).toBe("saved");
		expect(saved().repositories[1]!.color).toBe(4);
		expect(saved().groups).toEqual([{ id: "g-1", name: "Clients", color: 2 }]);
		expect((await store.setHeaderColor({ kind: "group", id: "g-1" }, null)).outcome).toBe("saved");
		expect(saved().groups).toEqual([{ id: "g-1", name: "Clients" }]);
		expect(await store.setHeaderColor({ kind: "group", id: "g-9" }, 1)).toEqual({ outcome: "unknown" });
		expect((await store.setHeaderColor({ kind: "group", id: "g-1" }, 6 as 1)).outcome).toBe("failed");
		expect((await store.setHeaderColor({ kind: "group", id: "g-1" }, "#ZZZZZZ")).outcome).toBe("failed");
		// A custom color is kept as it was picked, and read back the same after a restart.
		expect(await store.setHeaderColor({ kind: "repository", path: other }, "#00ee55")).toMatchObject({ outcome: "saved", tags: { repositories: { [other]: "#00ee55" } } });
		expect(saved().repositories[1]!.color).toBe("#00ee55");
		const restarted = createSidebarTags(createSettingsHolder(settingsFile, () => {}), {});
		expect((await restarted.list()).repositories).toEqual({ [other]: "#00ee55" });
	});

	test("a tag in a custom color is saved by the main process and read back the same after a restart (issue 531)", async () => {
		const tags = [{ id: "work", name: "Work", color: "#ff8800" as const }, { id: "review", name: "Review", color: 2 as const }];
		expect((await createSavedPreferences(holder, {}).save({ tags })).outcome).toBe("saved");
		const restarted = createSavedPreferences(createSettingsHolder(settingsFile, () => {}), {});
		expect((await restarted.load()).tags).toEqual(tags);
		// A color the picker cannot give is refused, and what was saved stays.
		expect((await restarted.save({ tags: [{ id: "work", name: "Work", color: "#FF8800" as "#ff8800" }] })).outcome).toBe("failed");
		expect((await createSavedPreferences(createSettingsHolder(settingsFile, () => {}), {}).load()).tags).toEqual(tags);
	});

	test("removing a tag in Settings moves its worktrees back to Work in the same save", async () => {
		const store = createSidebarTags(holder, {});
		const preferences = createSavedPreferences(holder, {});
		expect((await preferences.save({ tags: [{ id: "work", name: "Work", color: 1 }, { id: "review", name: "Review", color: 2 }, { id: "tag-1", name: "Bots", color: 5 }] })).outcome).toBe("saved");
		await store.setWorktreeTag({ repository: primary, worktree: treeA(), tag: "tag-1" });
		await store.setWorktreeTag({ repository: primary, worktree: join(root, "shop-worktrees", "feat-b"), tag: "review" });
		expect((await preferences.save({ tags: [{ id: "work", name: "Work", color: 1 }, { id: "review", name: "Reviews", color: 3 }] })).outcome).toBe("saved");
		expect(saved().repositories[0]!.worktreeTags).toEqual({ [join(root, "shop-worktrees", "feat-b")]: "review" });
	});

	test("a listing that no longer names a worktree drops its tag, but only a listing that worked, and never a tag set while it ran", async () => {
		const store = createSidebarTags(holder, {});
		const gone = join(root, "shop-worktrees", "gone");
		await store.setWorktreeTag({ repository: primary, worktree: treeA(), tag: "review" });
		await store.setWorktreeTag({ repository: primary, worktree: gone, tag: "review" });
		// A failed listing names nothing, and drops nothing.
		await store.forgetRemoved([listing(primary, [], "Timber could not list")], store.mark());
		expect(Object.keys(saved().repositories[0]!.worktreeTags!)).toHaveLength(2);
		// A listing that started before a new worktree was tagged keeps that tag.
		const mark = store.mark();
		const fresh = join(root, "shop-worktrees", "fresh");
		await store.setWorktreeTag({ repository: primary, worktree: fresh, tag: "review" });
		await store.forgetRemoved([listing(primary, [primary, treeA()])], mark);
		expect(saved().repositories[0]!.worktreeTags).toEqual({ [treeA()]: "review", [fresh]: "review" });
		// The next listing does not name it either: it is gone.
		await store.forgetRemoved([listing(primary, [primary, treeA()])], store.mark());
		expect(saved().repositories[0]!.worktreeTags).toEqual({ [treeA()]: "review" });
	});

	test("nothing is listed or saved while the development override is set", async () => {
		const store = createSidebarTags(holder, { TIMBER_APP_REPOS: primary });
		expect(await store.setWorktreeTag({ repository: primary, worktree: treeA(), tag: "review" })).toEqual({ outcome: "overridden" });
		expect(await store.setHeaderColor({ kind: "repository", path: primary }, 1)).toEqual({ outcome: "overridden" });
		expect(await store.list()).toEqual({ worktrees: {}, repositories: {}, groups: {}, arenas: {} });
	});
});

/** An attempt of an arena, as Timber lists it; Git still has it under its own branch unless told otherwise. */
const attempt = (arena: string, label: string, git: ArenaAttempt["git"] = "ok", branch = `${arena}-${label}`): ArenaAttempt => ({
	label, tool: "codex", preset: "codex", model: null, effort: null, branch, path: join(root, `${arena}-${label}`), state: "launched", stage: "launched", git, archive: null,
});
const arena = (name: string, attempts: ArenaAttempt[], winner: string | null = null): Arena => ({
	name, outcome: "read", base: { ref: "refs/heads/main", commit: "1".repeat(40) }, createdAt: null, ticket: null, active: false, winner, attempts,
});
const listed = (...arenas: Arena[]): ArenaList => ({ state: "listed", arenas });

describe("which arenas a listing shows and keeps (issue 891)", () => {
	test("an arena shows while Git has an attempt under its own name; one Timber could not read has no header but keeps its color", () => {
		const sight = arenaSight(listed(
			arena("login", [attempt("login", "codex-1"), attempt("login", "codex-2", "missing")]),
			{ name: "broken", outcome: "failed", diagnostic: "unreadable" },
			arena("kept", [attempt("kept", "codex-1", "ok", "kept")], "codex-1"),
			arena("picked", [attempt("picked", "codex-1"), attempt("picked", "codex-2", "missing")], "codex-1"),
			arena("removed", [attempt("removed", "codex-1", "missing")]),
			arena("unsure", [attempt("unsure", "codex-1", "unknown")]),
		))!;
		expect([...sight.shown].sort()).toEqual(["login", "picked"]);
		// Git could not be asked about unsure's attempt: its color stays, though it has no header now.
		expect([...sight.kept].sort()).toEqual(["broken", "login", "picked", "unsure"]);
	});

	test("no list says nothing", () => {
		expect(arenaSight(undefined)).toBeNull();
		expect(arenaSight({ state: "unsupported" })).toBeNull();
		expect(arenaSight({ state: "failed", message: "no" })).toBeNull();
	});
});

describe("arena header colors in the settings file (issue 891)", () => {
	const target = (repository: string, name: string) => ({ kind: "arena" as const, repository, name });
	const sees = async (store: ReturnType<typeof createSidebarTags>, repository: string, list: ArenaList) => store.seeArenas(repository, arenaSight(list), store.startArenaListing());

	test("an arena the latest listing shows takes a color beside its repository, read back after a restart; No color takes it away", async () => {
		const store = createSidebarTags(holder, {});
		await sees(store, primary, listed(arena("login", [attempt("login", "codex-1")])));
		const set = await store.setHeaderColor(target(primary, "login"), 3);
		expect(set).toEqual({ outcome: "saved", tags: { worktrees: {}, repositories: {}, groups: {}, arenas: { [primary]: { login: 3 } } } });
		expect(saved().repositories[0]!.arenaColors).toEqual({ login: 3 });
		expect(await createSidebarTags(createSettingsHolder(settingsFile, () => {}), {}).list()).toEqual((set as { tags: SidebarTags }).tags);
		expect((await store.setHeaderColor(target(primary, "login"), "#00ee55")).outcome).toBe("saved");
		expect(saved().repositories[0]!.arenaColors).toEqual({ login: "#00ee55" });
		expect((await store.setHeaderColor(target(primary, "login"), null)).outcome).toBe("saved");
		// Written only while an arena has a color, so the file is as it was before.
		expect(saved().repositories[0]!.arenaColors).toBeUndefined();
		expect(readFileSync(settingsFile, "utf8")).not.toContain("arenaColors");
	});

	test("two arenas of one name in two repositories keep their own colors", async () => {
		const store = createSidebarTags(holder, {});
		await sees(store, primary, listed(arena("login", [attempt("login", "codex-1")])));
		await sees(store, other, listed(arena("login", [attempt("login", "codex-1")])));
		await store.setHeaderColor(target(primary, "login"), 2);
		await store.setHeaderColor(target(other, "login"), 5);
		expect((await store.list()).arenas).toEqual({ [primary]: { login: 2 }, [other]: { login: 5 } });
	});

	test("a repository not in the list, an arena no listing showed, or no listing yet, is unknown, and nothing is saved", async () => {
		const store = createSidebarTags(holder, {});
		expect(await store.setHeaderColor(target(primary, "login"), 1)).toEqual({ outcome: "unknown" });
		await sees(store, primary, listed(arena("login", [attempt("login", "codex-1")]), arena("gone", [attempt("gone", "codex-1", "missing")])));
		expect(await store.setHeaderColor(target(join(root, "elsewhere"), "login"), 1)).toEqual({ outcome: "unknown" });
		expect(await store.setHeaderColor(target(primary, "gone"), 1)).toEqual({ outcome: "unknown" });
		expect(await store.setHeaderColor(target(primary, "never"), 1)).toEqual({ outcome: "unknown" });
		expect(await store.setHeaderColor(target(other, "login"), 1)).toEqual({ outcome: "unknown" });
		// A name that is not an arena's, or a color that is not one, is not a request at all.
		expect((await store.setHeaderColor(target(primary, "--force"), 1)).outcome).toBe("failed");
		expect((await store.setHeaderColor(target(primary, "login"), 9 as never)).outcome).toBe("failed");
		expect(saved().repositories.every(entry => entry.arenaColors === undefined)).toBe(true);
	});

	test("an arena that is gone loses its color, unless Git could not be asked; a failed listing changes nothing", async () => {
		const store = createSidebarTags(holder, {});
		await sees(store, primary, listed(arena("login", [attempt("login", "codex-1")]), arena("took", [attempt("took", "codex-1")]), arena("unsure", [attempt("unsure", "codex-1")]), arena("picked", [attempt("picked", "codex-1")])));
		for (const name of ["login", "took", "unsure", "picked"]) await store.setHeaderColor(target(primary, name), 4);
		await store.seeArenas(primary, null, store.startArenaListing());
		expect(Object.keys(saved().repositories[0]!.arenaColors!).sort()).toEqual(["login", "picked", "took", "unsure"]);
		await sees(store, primary, listed(
			arena("took", [attempt("took", "codex-1", "ok", "took")], "codex-1"),
			arena("unsure", [attempt("unsure", "codex-1", "unknown")]),
			arena("picked", [attempt("picked", "codex-1"), attempt("picked", "codex-2", "missing")], "codex-1"),
		));
		// login's attempts are removed, and took's winner took its name: both are gone. A winner kept under its own name keeps the header.
		expect(saved().repositories[0]!.arenaColors).toEqual({ unsure: 4, picked: 4 });
		expect(await store.setHeaderColor(target(primary, "took"), 1)).toEqual({ outcome: "unknown" });
	});

	test("a color set while a listing ran stays, and a listing that answers after a newer one changes nothing", async () => {
		const store = createSidebarTags(holder, {});
		const older = store.startArenaListing();
		await sees(store, primary, listed(arena("login", [attempt("login", "codex-1")])));
		await store.setHeaderColor(target(primary, "login"), 2);
		// The older listing, started before login was there or colored, answers last.
		await store.seeArenas(primary, arenaSight(listed()), older);
		expect(saved().repositories[0]!.arenaColors).toEqual({ login: 2 });
		expect((await store.setHeaderColor(target(primary, "login"), 3)).outcome).toBe("saved");
		// One started before the color was set, but newer than the last seen, keeps the color and drops nothing it should not.
		const during = store.startArenaListing();
		await store.setHeaderColor(target(primary, "login"), 5);
		await store.seeArenas(primary, arenaSight(listed()), during);
		expect(saved().repositories[0]!.arenaColors).toEqual({ login: 5 });
	});

	test("listing and creating through the main process: a listing drops a gone arena's color, and a new arena of the same name starts with none", async () => {
		const store = createSidebarTags(holder, {});
		let list = listed(arena("login", [attempt("login", "codex-1")]));
		let created: NewArenaResult = { outcome: "created", arena: { name: "login", base: { ref: "refs/heads/main", commit: "1".repeat(40) }, failure: null, attempts: [] } };
		const arenas = arenasWithColors(store, { list: async () => list, create: async () => created });
		expect(await arenas.list(primary)).toBe(list);
		await store.setHeaderColor(target(primary, "login"), 3);
		// Removed and made again between two listings: the new one starts with no color.
		expect(await arenas.create({ repository: primary, name: "login", task: "", groups: [], base: null } as never)).toBe(created);
		expect(saved().repositories[0]!.arenaColors).toBeUndefined();
		await store.setHeaderColor(target(primary, "login"), 3);
		list = listed();
		await arenas.list(primary);
		expect(saved().repositories[0]!.arenaColors).toBeUndefined();
		// A create that failed before reserving anything leaves colors alone.
		await sees(store, primary, listed(arena("login", [attempt("login", "codex-1")])));
		await store.setHeaderColor(target(primary, "login"), 3);
		created = { outcome: "failed", ran: false, arena: null, failure: { message: "no" } as never };
		await arenas.create({ repository: primary, name: "login", task: "", groups: [], base: null } as never);
		expect(saved().repositories[0]!.arenaColors).toEqual({ login: 3 });
	});

	test("an unreadable arena color costs only itself", () => {
		const withColors = (arenaColors: unknown) => {
			const file = JSON.parse(readFileSync(settingsFile, "utf8"));
			file.repositories[0].arenaColors = arenaColors;
			return parseSettings(JSON.stringify(file))!.repositories[0]!;
		};
		expect(withColors({ login: 2, "Bad Name": 3, other: 9, custom: "#00ee55" }).arenaColors).toEqual({ login: 2, custom: "#00ee55" });
		const none = withColors("red");
		expect(none.arenaColors).toBeUndefined();
		expect(none.path).toBe(primary);
	});

	test("nothing is listed, remembered, or saved while the development override is set", async () => {
		const store = createSidebarTags(holder, { TIMBER_APP_REPOS: primary });
		await sees(store, primary, listed(arena("login", [attempt("login", "codex-1")])));
		expect(await store.setHeaderColor(target(primary, "login"), 1)).toEqual({ outcome: "overridden" });
		await store.forgetArena(primary, "login");
		expect(saved().repositories[0]!.arenaColors).toBeUndefined();
	});
});

describe.skipIf(realTimber === null)("with the installed Timber, on a real repository", () => {
	test("a worktree made with timber new outside the app is Work; removed and made again at its path, it is Work again; Timber's metadata is never written", async () => {
		const work = realpathSync(mkdtempSync(join(root, "timber-")));
		const repository = makeRepository(work, "app");
		const environment = isolatedEnvironment(work);
		const timberNew = () => {
			const ran = Bun.spawnSync([realTimber!, "new", "--no-editor", "--no-agent", "--no-setup", "--base", "main", "--", "feat/x"], { cwd: repository, env: environment, stdout: "pipe", stderr: "pipe" });
			expect(ran.exitCode).toBe(0);
		};
		const file = join(work, "config", "timber-app", "settings.json");
		await writeSettings(file, { repositories: [{ path: repository, commonDir: join(repository, ".git") }] });
		const shared = createSettingsHolder(file, () => {});
		const list = createRepositoryList({ settingsFile: file, settings: shared, pickFolder: async () => null, reader: createRepositoryReader(async () => ready(realTimber!), environment), environment: {}, warn: () => {} });
		const store = createSidebarTags(shared, {});
		const read = async () => {
			const mark = store.mark();
			const listed = await list.list();
			await store.forgetRemoved(listed, mark);
			return listed[0]!;
		};

		timberNew();
		const made = (await read()).worktrees.find(worktree => !worktree.primary)!;
		expect(worktreeTagId(await store.list(), repository, made.path)).toBe(WORK_TAG_ID);
		const metadata = fingerprint(join(repository, ".git", "worktrees"));
		await store.setWorktreeTag({ repository, worktree: made.path, tag: "review" });
		await read();
		expect(worktreeTagId(await store.list(), repository, made.path)).toBe("review");
		expect(fingerprint(join(repository, ".git", "worktrees"))).toBe(metadata);

		// Removed outside the app, then made again at the same path.
		git(repository, "worktree", "remove", made.path);
		git(repository, "branch", "-D", "feat/x");
		await read();
		timberNew();
		const again = (await read()).worktrees.find(worktree => !worktree.primary)!;
		expect(again.path).toBe(made.path);
		expect(worktreeTagId(await store.list(), repository, again.path)).toBe(WORK_TAG_ID);
	}, REAL_TIMBER_TIMEOUT_MS * 2);
});
