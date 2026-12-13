import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { phoneHandlers } from "../src/bun/phone-handlers";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { type RecentListings, createRecentListings } from "../src/bun/recent-listings";
import { type RepositoryList, createRepositoryList } from "../src/bun/repository-list";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { createSettingsHolder } from "../src/bun/settings";
import { createSidebarTags } from "../src/bun/sidebar-tags";
import { createWorktreeCommands } from "../src/bun/worktree-commands";
import { serializeSettings } from "../src/shared/settings";
import { DEFAULT_TAGS } from "../src/shared/worktree-tags";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { noFileChanges, noSyncSources, noTerminals } from "./support/phone";
import { REAL_TIMBER_TIMEOUT_MS, git, isolatedEnvironment, listedWorktrees, makeRepository, ready, realTimber } from "./support/timber";

/*
 * The + on a repository header (issue 806) end to end: the phone page as it ships, the real bridge on 127.0.0.1, and
 * the installed Timber, on real temporary repositories. The first repository has so many worktrees that the list
 * overflows the phone, the second is the one the + makes a worktree in, below the fold. The new row must be in the
 * list, in view, and the page itself must not have scrolled.
 */

setDefaultTimeout(Math.max(REAL_TIMBER_TIMEOUT_MS, 90_000));

const projectRoot = resolve(import.meta.dirname, "..");
let root: string;
let pageFolder: string;
let first: string;
let second: string;
let listings: RecentListings;
let repositories: RepositoryList;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;
const WORKTREES = 12;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-new-worktree-")));
	pageFolder = join(root, "page");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
	if (realTimber === null) return;

	first = makeRepository(root, "first");
	for (let index = 0; index < WORKTREES; index++) git(first, "worktree", "add", "-q", "-b", `side-${index}`, join(root, "first-worktrees", `side-${index}`));
	second = makeRepository(root, "second");
	const environment = isolatedEnvironment(root);
	const reader = createRepositoryReader(async () => ready(realTimber!), environment);
	mkdirSync(join(root, "config"));
	const settingsFile = join(root, "config", "settings.json");
	writeFileSync(settingsFile, serializeSettings({ repositories: [{ path: first, commonDir: join(first, ".git") }, { path: second, commonDir: join(second, ".git") }] }));
	listings = createRecentListings(reader);
	repositories = createRepositoryList({ settingsFile, pickFolder: async () => null, reader: listings, environment, warn: () => {} });
	const holder = createSettingsHolder(settingsFile, () => {});
	const scratch = join(root, "temporary");
	mkdirSync(scratch);
	const worktrees = createWorktreeCommands({
		timber: async () => ready(realTimber!),
		findRepository: async () => null,
		isListed: async path => path === first || path === second,
		environment,
		temporaryRoot: scratch,
	});
	const handlers = phoneHandlers({
		listRepositories: () => repositories.list(),
		listTerminals: async () => [],
		listSidebarTags: async () => createSidebarTags(holder, {}).list(),
		listTags: async () => [...DEFAULT_TAGS],
		includes: path => repositories.includes(path),
		// As src/bun/index.ts: a listing read before the change is not reused.
		loadRepository: path => {
			listings.forget(path);
			return repositories.reload(path);
		},
		fileChanges: noFileChanges,
		terminals: noTerminals,
		...noSyncSources,
		worktrees,
		sidebarTags: createSidebarTags(holder, {}),
	});
	mkdirSync(join(root, "store"));
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
});

afterAll(async () => {
	await phone?.close();
	bridge?.stop();
	rmSync(root, { recursive: true, force: true });
});

const inSecond = () => `section[data-repository=${JSON.stringify(second)}]`;
const rowsOfSecond = () => phone!.evaluate<number>(`document.querySelectorAll(${JSON.stringify(`${inSecond()} [data-worktree-path]`)}).length`);

describe.skipIf(browserPath === null || realTimber === null)("the + on a repository header, with the installed Timber", () => {
	test("makes a worktree in that repository, returns to Workspace, and shows the new row in view", async () => {
		const firstBefore = listedWorktrees(first);
		phone = await openPhonePage(bridge!.newOffer().link);
		await phone.until(`document.querySelector("[data-screen=confirm]")`, "the Confirm screen showed");
		await phone.tap(".button-main");
		await phone.until(`document.querySelector(${JSON.stringify(inSecond())})`, "the second repository showed");
		await phone.until(`document.querySelectorAll("[data-worktree-path]").length > ${WORKTREES}`, "the rows showed");
		const before = await rowsOfSecond();
		expect(before).toBe(1);
		// The list is longer than the screen: the + of the second repository is below the fold until it is scrolled to.
		const plus = `[data-new-worktree=${JSON.stringify(second)}]`;
		await phone.evaluate(`document.querySelector(${JSON.stringify(plus)}).scrollIntoView({ block: "center" })`);
		// Folded first (issue 861): the new worktree opens its repository, and the phone saves that.
		await phone.tap(`${inSecond()} .repository-fold`);
		await phone.until(`localStorage.getItem("timber-phone-folded") === ${JSON.stringify(JSON.stringify([second]))}`, "the folded repository was saved");
		expect(await rowsOfSecond()).toBe(0);
		await phone.evaluate(`document.querySelector(${JSON.stringify(plus)}).scrollIntoView({ block: "center" })`);
		await phone.tap(plus);
		await phone.until(`document.querySelector("[data-screen=new-worktree]")`, "the New worktree screen showed");
		await phone.tap("[data-field=name] input");
		await phone.type("from the plus");
		await phone.tap("[data-switch=setup] input");
		await phone.tap("[data-start=none]");
		await phone.tap("[data-action=create]");
		await phone.until(`document.querySelector("[data-screen=workspace]")`, "Workspace showed again");
		await phone.until(`document.querySelectorAll(${JSON.stringify(`${inSecond()} [data-worktree-path]`)}).length === ${before + 1}`, "the new row showed under its repository");

		expect(await phone.evaluate(`localStorage.getItem("timber-phone-folded")`)).toBe("[]");

		const added = listedWorktrees(second).filter(path => path !== second);
		expect(added).toHaveLength(1);
		expect(listedWorktrees(first)).toEqual(firstBefore);
		const rowSelector = `${inSecond()} [data-worktree-path=${JSON.stringify(added[0])}]`;
		await phone.until(`(() => { const row = document.querySelector(${JSON.stringify(rowSelector)}); const scroller = document.querySelector(".scroller"); if (row === null || scroller.scrollTop <= 0) return false; const box = row.getBoundingClientRect(); const view = scroller.getBoundingClientRect(); return box.top >= view.top - 1 && box.bottom <= view.bottom + 1; })()`, "the new row was scrolled into view, within a pixel of the list's edge for the browser's rounding");
		expect(await phone.evaluate<number>(`window.scrollY`)).toBe(0);
	});
});
