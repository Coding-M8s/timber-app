import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEventHub } from "../src/bun/event-hub";
import { createFileChanges } from "../src/bun/file-changes";
import { type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { type PhoneSwitch, createPhoneSwitch } from "../src/bun/phone-switch";
import { type RecentListings, createRecentListings } from "../src/bun/recent-listings";
import { type RepositoryList, createRepositoryList } from "../src/bun/repository-list";
import { createRepositoryReader } from "../src/bun/repository-reader";
import type { RepositoryUpkeep } from "../src/bun/repository-upkeep";
import { type SettingsHolder, createSettingsHolder } from "../src/bun/settings";
import { type SidebarTagStore, createSidebarTags } from "../src/bun/sidebar-tags";
import { type WorktreeEdits, createWorktreeEdits } from "../src/bun/worktree-edits";
import { createWatching } from "../src/bun/watching";
import type { Attention } from "../src/shared/attention";
import { defaultPreferences } from "../src/shared/preferences";
import { serializeSettings } from "../src/shared/settings";
import { type SidebarState, sameSidebarState, sidebarStateOf } from "../src/shared/sidebar-state";
import type { WatchedWorktree } from "../src/shared/phone/watch-params";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { quietSwitch, quietTable } from "./support/phone-page";
import { pressAndHold } from "./support/phone-press";
import { REAL_TIMBER_TIMEOUT_MS, git, isolatedEnvironment, makeRepository, realTimber } from "./support/timber";
import { phonePageFolder } from "./support/phone-page-build";
import { quietUpkeep } from "./support/upkeep";

/*
 * Issue 867 end to end: the phone page as it ships, the real bridge on 127.0.0.1, the real createWorktreeEdits and
 * createFileChanges on real temporary repositories read by the installed Timber, the repository upkeep the app builds,
 * and the real settings holder with the sidebar teller, wired as src/bun/index.ts wires them, with the window
 * hidden. Nothing on the page is refreshed by hand: every change reaches it as an event. The times from a write to the page showing it are printed, and
 * only that it arrives is asserted.
 */

setDefaultTimeout(Math.max(REAL_TIMBER_TIMEOUT_MS, 120_000));

let root: string;
let pageFolder: string;
let primary: string;
let other: string;
let settings: SettingsHolder;
let listings: RecentListings;
let repositories: RepositoryList;
let sidebarTags: SidebarTagStore;
let edits: WorktreeEdits;
let handlers: PhoneHandlers;
/** The upkeep of this test's desktop, made when first asked for: a stopped one tells nothing again. */
let upkeep: RepositoryUpkeep | null = null;
/** The desktop's on and off switch, over the bridge of this test. */
let desktop: PhoneSwitch | null = null;
let phone: PhonePage | null = null;
let made = 0;

/** What the desktop was asked and told, cleared before each test. */
const seen = {
	/** Each report of an edit that went to the bridge. */
	reports: [] as string[],
	/** The worktree each owner asked to watch, last. */
	wanted: new Map<string, WatchedWorktree | null>(),
	/** The reads of the changes list, and of the whole list of repositories. */
	changeReads: [] as string[],
	listReads: 0,
	/** The states the window's side of the sidebar teller was given. */
	windowStates: [] as SidebarState[],
};

const hiddenWindow: Attention = { visible: false, focused: false, selected: null, session: null };

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-live-changes-")));
	pageFolder = await phonePageFolder();
	if (realTimber === null) return;

	primary = makeRepository(root, "sample", { "tracked.txt": "one\n", ".gitignore": "build/\n" });
	other = makeRepository(root, "other");
	const environment = isolatedEnvironment(root);
	const reader = createRepositoryReader(async () => ({ state: "ready", source: "path", path: realTimber!, version: "0.2.0" }), environment);
	mkdirSync(join(root, "config"));
	const settingsFile = join(root, "config", "settings.json");
	writeFileSync(settingsFile, serializeSettings({ repositories: [{ path: primary, commonDir: join(primary, ".git") }, { path: other, commonDir: join(other, ".git") }] }));
	settings = createSettingsHolder(settingsFile, () => {});
	listings = createRecentListings(reader, { listing: (path, task) => desktopUpkeep().listing(path, task), watching: path => desktopUpkeep().watching(path) });
	repositories = createRepositoryList({ settingsFile, settings, pickFolder: async () => null, reader: listings, environment, warn: () => {} });
	sidebarTags = createSidebarTags(settings, {});
	const fileChanges = createFileChanges({ findRepository: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) } });
	const real = createWorktreeEdits({
		find: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
		// As src/bun/index.ts: the phones that watch the worktree, and the upkeep's own pace.
		onEdited: place => {
			seen.reports.push(place.worktree);
			desktop?.bridge()?.edited(place);
			upkeep?.passOn(place.repository);
		},
		warn: () => {},
	});
	edits = {
		want: async (owner, place) => {
			await real.want(owner, place);
			seen.wanted.set(owner, place);
		},
		stop: () => real.stop(),
		keepRepositories: repositories => real.keepRepositories(repositories),
	};
	// As src/bun/index.ts: what the sidebar draws, told to the window and the phones through the event hub after a save that changed it.
	const events = createEventHub({
		window: (name, wire) => {
			if (name === "sidebarChanged") seen.windowStates.push(wire as SidebarState);
		},
		phones: (name, data) => desktop?.bridge()?.send(name, data),
	});
	settings.onSaved((before, after) => {
		const state = sidebarStateOf(after);
		if (!sameSidebarState(sidebarStateOf(before), state)) events.tell("sidebarChanged", state);
	});
	handlers = quietTable({
		shown: {
			list: () => {
				seen.listReads += 1;
				return desktopUpkeep().list();
			},
			reload: path => desktopUpkeep().load(path),
		},
		repositories: { includes: path => repositories.includes(path), listGroups: () => repositories.listGroups() },
		reads: { listTags: async () => (await settings.current()).preferences?.tags ?? defaultPreferences().tags },
		fileChanges: {
			...fileChanges,
			read: request => {
				seen.changeReads.push(request.worktree);
				return fileChanges.read(request);
			},
		},
		sidebarTags,
	});
});

afterAll(async () => {
	await phone?.close();
	desktop?.stop();
	upkeep?.stop();
	edits?.stop();
	rmSync(root, { recursive: true, force: true });
});

afterEach(async () => {
	await phone?.close();
	phone = null;
	desktop?.stop();
	desktop = null;
	upkeep?.stop();
	upkeep = null;
	edits.stop();
	seen.reports.length = 0;
	seen.wanted.clear();
	seen.changeReads.length = 0;
	seen.windowStates.length = 0;
	seen.listReads = 0;
});

function desktopUpkeep(): RepositoryUpkeep {
	upkeep ??= quietUpkeep({ repositories, listings, sidebarTags, announce: path => desktop?.bridge()?.send("repositoryChanged", { path }) });
	return upkeep;
}

/** The switch and its bridge as src/bun/index.ts makes them for a phone, over the pairing file of this test, on `port` (0 for a free one). */
function makeDesktop(port = 0): PhoneSwitch {
	const folder = join(root, "store");
	mkdirSync(folder, { recursive: true });
	const current = desktopUpkeep();
	const watching = createWatching({ attend: next => current.attend(next), setVisible: () => {} });
	watching.window(hiddenWindow);
	const pairing = createPhonePairing({ file: join(folder, "phone.json"), desktopName: "Test desktop" });
	const desk: PhoneSwitch = createPhoneSwitch({
		pairing,
		host: () => ({ ok: true, host: "127.0.0.1" }),
		start: host => startPhoneBridge({
			host,
			port,
			pageFolder,
			handlers,
			log: () => {},
			pairing,
			edits,
			onChange: watchPhones,
		}),
		onStop: watchPhones,
		...quietSwitch,
	});
	function watchPhones(): void {
		watching.phone((desk.bridge()?.connectedIds().size ?? 0) > 0);
	}
	desktop = desk;
	return desk;
}

/** The desktop with Let phones connect turned on. */
const startDesktop = () => makeDesktop().set(true);

/** A new linked worktree of `sample` holding these committed files, and the list read again so the phone finds it. */
async function makeWorktree(files: Record<string, string> = {}): Promise<string> {
	made += 1;
	const path = join(root, "sample-worktrees", `live-${made}`);
	git(primary, "worktree", "add", "-q", "-b", `live/${made}`, path);
	for (const [name, text] of Object.entries(files)) {
		mkdirSync(join(path, name, ".."), { recursive: true });
		writeFileSync(join(path, name), text);
	}
	if (Object.keys(files).length > 0) {
		git(path, "add", ".");
		git(path, "commit", "-q", "-m", "files");
	}
	await repositories.list();
	return path;
}

/** Waits until an expression is true in the page, polling quickly; answers how long it took from `since`. */
async function arrives(expression: string, what: string, since = performance.now(), limit = 25_000): Promise<number> {
	for (;;) {
		if (await phone!.evaluate<boolean>(`Boolean(${expression})`)) return performance.now() - since;
		if (performance.now() - since > limit) throw new Error(`Never happened: ${what}`);
		await Bun.sleep(5);
	}
}

const gone = (what: string, expression: string) => arrives(`!(${expression})`, what);
const shown = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const fileRow = (path: string, area?: string) => `[data-panel=changes] [data-file-path=${JSON.stringify(path)}]${area === undefined ? "" : `[data-file-area=${area}]`}`;
const worktreeRow = (path: string) => `button[data-path=${JSON.stringify(path)}]`;

/** Pair the page with the desktop and wait for the Workspace list. */
async function openWorkspace(): Promise<void> {
	phone = await openPhonePage(desktop!.bridge()!.newOffer().link);
	await phone.until(`document.querySelector("[data-screen=confirm]")`, "the Confirm screen showed");
	await phone.tap(".button-main");
	// A tab on an iPhone loads once more after pairing (issue 860), which `until` waits through.
	await phone.until(shown("[data-screen=workspace] button[data-worktree]"), "the Workspace list showed");
}

/** From the Workspace list to the worktree's Changes tab, read, and the desktop watching it. */
async function openChanges(worktree: string): Promise<void> {
	await arrives(shown(worktreeRow(worktree)), "the worktree showed");
	await phone!.tap(worktreeRow(worktree));
	await phone!.until(shown("[data-screen=worktree]"), "the worktree opened");
	await phone!.tap(".tabs .tab:nth-child(2)");
	await arrives(`${shown("[data-panel=changes]")} && !${shown("[data-loading]")}`, "the changes were read");
	await watched(worktree);
}

/** Waits until the desktop is watching `worktree` for the phone. */
async function watched(worktree: string): Promise<void> {
	for (let round = 0; round < 400; round += 1) {
		if ([...seen.wanted.values()].some(place => place?.worktree === worktree)) return;
		await Bun.sleep(25);
	}
	throw new Error("The desktop never watched the worktree.");
}

const connection = () => phone!.evaluate<string>(`document.querySelector("[data-connection]")?.textContent ?? ""`);

describe.skipIf(browserPath === null || realTimber === null)("the phone page hears edits and settings changes as events", () => {
	test("an edited file shows in the open Changes list and in the open diff, and the times are measured", async () => {
		const worktree = await makeWorktree({ "a.txt": "one\ntwo\nthree\n" });
		startDesktop();
		await openWorkspace();
		await openChanges(worktree);
		expect(await phone!.evaluate(`document.querySelector("[data-panel=changes] .empty")?.textContent`)).toBe("No changes");

		const listStart = performance.now();
		writeFileSync(join(worktree, "a.txt"), "one\nTWO\nthree\n");
		const listMs = await arrives(shown(fileRow("a.txt")), "the edited file showed in the list", listStart);
		console.log(`edit to the open Changes list: ${Math.round(listMs)} ms`);

		await phone!.tap(fileRow("a.txt"));
		await arrives(`document.querySelector("[data-screen=diff] .diff-line.added")`, "the diff showed");
		const diffStart = performance.now();
		writeFileSync(join(worktree, "a.txt"), "one\nTWO\nthree\nfour\n");
		const diffMs = await arrives(`[...document.querySelectorAll("[data-screen=diff] .diff-line.added .diff-text")].some(line => line.textContent === "four")`, "the new line showed in the diff", diffStart);
		console.log(`edit to the open diff: ${Math.round(diffMs)} ms`);

		// Nothing was refreshed by hand, and the page still says Live.
		expect(await connection()).toBe("Live");
		expect(await phone!.evaluate(`document.querySelector("[data-screen=diff] [data-loading], [data-screen=diff] .pull-strip") === null`)).toBe(true);
	});

	test("a write in an ignored folder, in a worktree that is not on screen, or while no worktree is open sends nothing", async () => {
		const worktree = await makeWorktree({ "a.txt": "one\n", ".gitignore": "build/\n" });
		const elsewhere = await makeWorktree({ "b.txt": "one\n" });
		startDesktop();
		await openWorkspace();
		// On the Workspace list nothing is watched: an edit tells nobody.
		writeFileSync(join(worktree, "a.txt"), "no one watches\n");
		await Bun.sleep(1500);
		expect(seen.reports).toEqual([]);
		expect(seen.wanted.size).toBe(0);

		await openChanges(worktree);
		await arrives(shown(fileRow("a.txt")), "the earlier edit showed once the tab opened");
		// The list is read twice as the tab opens: at once, and again once the desktop watches, for an edit made before it did.
		const deadline = Date.now() + 25_000;
		while (seen.changeReads.length < 2 && Date.now() < deadline) await Bun.sleep(25);
		expect(seen.changeReads).toEqual([worktree, worktree]);
		const reads = seen.changeReads.length;
		const reported = seen.reports.length;
		// An ignored folder, which is never watched, and an edit of another worktree.
		mkdirSync(join(worktree, "build"));
		writeFileSync(join(worktree, "build", "out.txt"), "output\n");
		writeFileSync(join(elsewhere, "b.txt"), "not on screen\n");
		await Bun.sleep(1800);
		expect(seen.reports.length).toBe(reported);
		expect(seen.reports).not.toContain(elsewhere);
		expect(seen.changeReads.length).toBe(reads);

		// The same watch does hear a real edit, so the silence above says something.
		writeFileSync(join(worktree, "c.txt"), "new\n");
		await arrives(shown(fileRow("c.txt")), "the real edit showed");
		expect(seen.reports.filter(place => place === worktree).length).toBeGreaterThan(reported);
		expect(seen.reports).not.toContain(elsewhere);
	});

	test("a tag, a group, and a removed repository saved through the settings holder show on the Workspace list at once, with no list read", async () => {
		const linked = await makeWorktree();
		const extra = makeRepository(root, "extra");
		await repositories.addFolder(extra);
		startDesktop();
		await openWorkspace();
		await arrives(shown(worktreeRow(extra)), "the added repository showed");
		await arrives(shown(worktreeRow(linked)), "the worktree showed");
		const reads = seen.listReads;

		// A tag set from the phone, as its handler does: it reaches the window's side, and the phone's own row.
		const before = seen.windowStates.length;
		const set = await handlers.setWorktreeTag({ repository: primary, worktree: linked, tag: "review" });
		expect(set.outcome).toBe("saved");
		const tagMs = await arrives(`${shown(worktreeRow(linked))}.dataset.tag === "review"`, "the tag showed");
		console.log(`tag saved to the Workspace row: ${Math.round(tagMs)} ms`);
		expect(seen.windowStates.length).toBe(before + 1);
		expect(seen.windowStates.at(-1)?.sidebarTags.worktrees[primary]?.[linked]).toBe("review");

		// A group made on the desktop.
		await repositories.createGroup("Crew", other);
		await arrives(shown(`section[data-group][aria-label="Group Crew"]`), "the group showed");

		// A repository removed on the desktop leaves the list.
		await desktopUpkeep().remove(extra);
		await gone("the removed repository left", shown(worktreeRow(extra)));
		expect(await phone!.evaluate(`Boolean(${shown(worktreeRow(linked))})`)).toBe(true);
		expect(seen.listReads).toBe(reads);
		expect(await connection()).toBe("Live");
	});

	test("a header color set on the desktop shows on the phone at once, and one picked on the phone is saved and reaches the window, with no list read (issue 912)", async () => {
		startDesktop();
		await openWorkspace();
		const head = `section[data-repository=${JSON.stringify(primary)}] .repository-head`;
		const colorOf = `${shown(head)}.style.getPropertyValue("--tag")`;
		await arrives(shown(head), "the header showed");
		expect(await phone!.evaluate(`${shown(head)}.classList.contains("colored")`)).toBe(false);
		const reads = seen.listReads;

		// Set on the desktop, through the settings holder: the phone's header takes the color.
		expect((await sidebarTags.setHeaderColor({ kind: "repository", path: primary }, 3)).outcome).toBe("saved");
		const heardMs = await arrives(`${colorOf} === "var(--tag-3)" && ${shown(head)}.classList.contains("colored")`, "the color showed");
		console.log(`header color saved to the Workspace header: ${Math.round(heardMs)} ms`);

		// Picked on the phone, by a press and hold: saved by the main process's own store, told to the window, and drawn again from the event.
		const before = seen.windowStates.length;
		await pressAndHold(phone!, `${head} .repository-name`);
		await arrives(shown("[data-sheet=color]"), "the sheet opened");
		await phone!.tap(`[data-sheet=color] [data-choice="color-5"]`);
		await gone("the sheet closed", shown("[data-sheet=color]"));
		await arrives(`${colorOf} === "var(--tag-5)"`, "the picked color showed");
		expect((await sidebarTags.list()).repositories[primary]).toBe(5);
		expect(seen.windowStates.length).toBe(before + 1);
		expect(seen.windowStates.at(-1)?.sidebarTags.repositories[primary]).toBe(5);

		// A color taken away on the desktop leaves the phone's header as it was.
		expect((await sidebarTags.setHeaderColor({ kind: "repository", path: primary }, null)).outcome).toBe("saved");
		await gone("the header lost its color", `${shown(head)}.classList.contains("colored")`);
		expect(seen.listReads).toBe(reads);
		expect(await connection()).toBe("Live");
	});

	test("an edit that adds a row above leaves the top row where it was, and the Commit message and ticks survive", async () => {
		const worktree = await makeWorktree();
		for (let each = 0; each < 70; each += 1) writeFileSync(join(worktree, `u-${String(each).padStart(2, "0")}.txt`), "new\n");
		startDesktop();
		await openWorkspace();
		await openChanges(worktree);
		await arrives(shown(fileRow("u-69.txt")), "the long list showed");

		// Scrolled well down: the first row in view, and how far below the top of the list it sits.
		const topRow = () => phone!.evaluate<{ path: string; offset: number; scrolled: number }>(`(() => {
			const list = document.querySelector("[data-panel=changes]");
			const top = list.getBoundingClientRect().top;
			const row = [...list.querySelectorAll("[data-file-path]")].find(each => each.getBoundingClientRect().bottom > top);
			return { path: row.dataset.filePath, offset: row.getBoundingClientRect().top - top, scrolled: list.scrollTop };
		})()`);
		await phone!.evaluate(`document.querySelector("[data-panel=changes]").scrollTop = 1500`);
		await Bun.sleep(150);
		const before = await topRow();
		expect(before.scrolled).toBeGreaterThan(1000);

		// A tracked file edited adds an Unstaged group above every row in view.
		writeFileSync(join(worktree, "tracked.txt"), "one\nchanged\n");
		await arrives(shown(fileRow("tracked.txt", "unstaged")), "the row above showed");
		await Bun.sleep(200);
		const after = await topRow();
		expect(after.path).toBe(before.path);
		expect(Math.abs(after.offset - before.offset)).toBeLessThan(2);
		expect(after.scrolled).toBeGreaterThan(before.scrolled);

		// The Commit screen: a box ticked and a message typed survive a file added meanwhile.
		await phone!.evaluate(`document.querySelector("[data-panel=changes]").scrollTop = 0`);
		await phone!.tap("[data-action=open-commit]");
		await arrives(shown("[data-screen=commit] [data-commit=files]"), "the Commit screen showed");
		const box = `[data-screen=commit] [data-file-path="u-00.txt"] input`;
		const ticked = await phone!.evaluate<boolean>(`document.querySelector(${JSON.stringify(box)}).checked`);
		await phone!.tap(box);
		await phone!.tap("#commit-message");
		await phone!.type("Half a message");
		writeFileSync(join(worktree, "added.txt"), "late\n");
		await arrives(shown(`[data-screen=commit] [data-file-path="added.txt"]`), "the new file showed on the Commit screen");
		expect(await phone!.evaluate<string>(`document.querySelector("#commit-message").value`)).toBe("Half a message");
		expect(await phone!.evaluate<boolean>(`document.querySelector(${JSON.stringify(box)}).checked`)).toBe(!ticked);
		expect(await phone!.evaluate<string | null>(`document.activeElement?.id ?? null`)).toBe("commit-message");
	});

	test("the bridge stopped and started again on the same port: the page goes back to Live by itself, shows what changed meanwhile, and hears edits again", async () => {
		const worktree = await makeWorktree({ "a.txt": "one\n" });
		startDesktop();
		await openWorkspace();
		await openChanges(worktree);
		writeFileSync(join(worktree, "a.txt"), "two\n");
		await arrives(shown(fileRow("a.txt")), "the first edit showed");
		// Half a commit message on the Commit screen, to see it survive.
		await phone!.tap("[data-action=open-commit]");
		await arrives(shown("#commit-message"), "the Commit screen showed");
		await phone!.tap("#commit-message");
		await phone!.type("Kept through a lost connection");

		// As a quit, and then a launch over the pairing read back from disk.
		const port = desktop!.bridge()!.port;
		desktop!.stop();
		await arrives(`document.querySelector("[data-connection]")?.textContent !== "Live"`, "the page noticed the connection was lost");
		// A change made while the desktop is away.
		writeFileSync(join(worktree, "b.txt"), "meanwhile\n");
		await Bun.sleep(1500);
		seen.wanted.clear();
		makeDesktop(port).startIfOn();
		const started = performance.now();
		await arrives(`document.querySelector("[data-connection]")?.textContent === "Live"`, "the page went back to Live by itself", started, 40_000);
		console.log(`desktop back to the page Live again: ${Math.round(performance.now() - started)} ms`);

		// The screen stayed on Commit, the message stayed, and what changed meanwhile shows.
		expect(await phone!.evaluate<boolean>(`Boolean(document.querySelector("[data-screen=commit]"))`)).toBe(true);
		expect(await phone!.evaluate<string>(`document.querySelector("#commit-message").value`)).toBe("Kept through a lost connection");
		await arrives(shown(`[data-screen=commit] [data-file-path="b.txt"]`), "the change made meanwhile showed");
		// The desktop forgot the watch with the old socket, and the page asked again.
		await watched(worktree);
		writeFileSync(join(worktree, "c.txt"), "after\n");
		await arrives(shown(`[data-screen=commit] [data-file-path="c.txt"]`), "an edit after the reconnect showed");
	});
});
