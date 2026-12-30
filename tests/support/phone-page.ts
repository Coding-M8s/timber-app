import { createPhoneFileSaves } from "../../src/bun/phone-file-saves";
import type { PhoneReportStore } from "../../src/bun/phone-reports";
import type { PhoneUploadStore } from "../../src/bun/phone-uploads";
import type { WorktreeFileRequest } from "../../src/shared/worktree-files";
import { afterAll, afterEach, beforeAll, expect, setDefaultTimeout } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type FileChanges, createFileChanges } from "../../src/bun/file-changes";
import { createCommitHistory } from "../../src/bun/commit-history";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../../src/bun/phone-bridge";
import { type PhonePairing, createPhonePairing } from "../../src/bun/phone-pairing";
import type { PhoneSwitchOptions } from "../../src/bun/phone-switch";
import { noFileChanges, noSyncSources, noTerminals, otherReads } from "./phone";
import type { EngineCoreParts } from "../../src/bun/engine-core";
import { type PartsOverrides, phoneTable } from "./engine-parts";
import { defaultPreferences } from "../../src/shared/preferences";
import { emptyGroups } from "../../src/shared/repository-groups";
import { DEFAULT_TAGS, emptySidebarTags } from "../../src/shared/worktree-tags";
import type { PseudoTerminal, StartPseudoTerminal } from "../../src/bun/pseudo-terminal";
import { createRecentListings } from "../../src/bun/recent-listings";
import { type RepositoryList, createRepositoryList } from "../../src/bun/repository-list";
import { createWorktreeFileList } from "../../src/bun/worktree-file-list";
import { createWorktreeFiles } from "../../src/bun/worktree-files";
import { createWorktreeFolders } from "../../src/bun/worktree-folders";
import { createWorktreeTextSearch } from "../../src/bun/worktree-text-search";
import { createRepositoryReader } from "../../src/bun/repository-reader";
import { type TerminalSessions, createTerminalSessions } from "../../src/bun/terminals";
import { serializeSettings } from "../../src/shared/settings";
import { type PhonePage, openPhonePage } from "./browser";
import { REAL_TIMBER_TIMEOUT_MS, git, isolatedEnvironment, makeRepository, realTimber } from "./timber";
import type { PhoneAsks } from "../../src/shared/phone/settings";
import { phonePageFolder } from "./phone-page-build";

/*
 * What the phone page tests share: the phone page built as it ships, served by the real bridge on 127.0.0.1, over
 * the main process's own chain (the installed Timber reading a real temporary repository through the repository
 * list, and the terminal sessions with a stand-in pseudo terminal), opened in headless Chrome at a phone's size. The
 * tests are four files so no one file holds a CI shard up on its own (issue 584); the Goal of issues 449 and 451 is
 * described in ../phone-page-browser.test.ts.
 */

export let root: string;
let pageFolder: string;
export let primary: string;
export let linked: string;
export let detached: string;
export let repositories: RepositoryList;
export let terminals: TerminalSessions;
export let fileChanges: FileChanges;
let worktreeFiles: ReturnType<typeof createWorktreeFiles>;
let worktreeFolders: ReturnType<typeof createWorktreeFolders>;
let worktreeFileList: ReturnType<typeof createWorktreeFileList>;
let worktreeTextSearch: ReturnType<typeof createWorktreeTextSearch>;
/** What the desktop's Show ignored files setting is for the phone's file browser; a test sets it. */
export const showIgnoredFiles = { value: false };

/** A pseudo terminal that runs nothing and ends when it is closed or killed. */
const standInTerminal: StartPseudoTerminal = () => {
	let ended: { exitCode: number | null; signal: string | null } | null = null;
	let end = () => {};
	const exited = new Promise<void>(done => {
		end = () => {
			ended ??= { exitCode: 0, signal: null };
			done();
		};
	});
	const terminal: PseudoTerminal = { pid: 0, ended: () => ended, exited, drained: exited, write: () => {}, resize: () => {}, close: () => end(), kill: () => end() };
	return terminal;
};

/**
 * The phone page built as it ships (./phone-page-build.ts), a real temporary repository the installed Timber
 * reads, and terminal sessions with a stand-in pseudo terminal, made once for the test file that calls this; each
 * test's phone and bridges are closed after it. Each phone page test file calls this once, at its top.
 */
export function setUpPhonePage(): void {
	setDefaultTimeout(Math.max(REAL_TIMBER_TIMEOUT_MS, 60_000));

	beforeAll(async () => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-")));
		pageFolder = await phonePageFolder();
		if (realTimber === null) return;

		// sample: main tracks origin/main; feat/x is 2 ahead of and 1 behind origin/feat/x; and a detached worktree.
		const remote = join(root, "remote.git");
		git(root, "init", "-q", "--bare", "--initial-branch=main", remote);
		primary = makeRepository(root, "sample");
		git(primary, "remote", "add", "origin", remote);
		git(primary, "push", "-q", "-u", "origin", "main");
		linked = join(root, "sample-worktrees", "feat-x");
		detached = join(root, "sample-worktrees", "look");
		git(primary, "worktree", "add", "-q", "-b", "feat/x", linked);
		git(linked, "push", "-q", "-u", "origin", "feat/x");
		const other = join(root, "other-clone");
		git(root, "clone", "-q", "--branch", "feat/x", remote, other);
		writeFileSync(join(other, "theirs.txt"), "theirs\n");
		git(other, "add", "theirs.txt");
		git(other, "commit", "-q", "-m", "theirs");
		git(other, "push", "-q");
		for (const name of ["one", "two"]) {
			writeFileSync(join(linked, `${name}.txt`), `${name}\n`);
			git(linked, "add", `${name}.txt`);
			git(linked, "commit", "-q", "-m", name);
		}
		git(linked, "fetch", "-q");
		git(primary, "worktree", "add", "-q", "--detach", detached, "HEAD");

		const environment = isolatedEnvironment(root);
		const reader = createRepositoryReader(async () => ({ state: "ready", source: "path", path: realTimber!, version: "0.2.0" }), environment);
		const settingsFile = join(root, "config", "settings.json");
		mkdirSync(join(root, "config"));
		writeFileSync(settingsFile, serializeSettings({ repositories: [{ path: primary, commonDir: join(primary, ".git") }] }));
		repositories = createRepositoryList({ settingsFile, pickFolder: async () => null, reader: createRecentListings(reader), environment, warn: () => {} });
		fileChanges = createFileChanges({ findRepository: path => repositories.findRecent(path) });
		worktreeFiles = createWorktreeFiles({ findRepository: path => repositories.findRecent(path) });
		worktreeFolders = createWorktreeFolders({ findRepository: path => repositories.findRecent(path) });
		worktreeFileList = createWorktreeFileList({ findRepository: path => repositories.findRecent(path) });
		worktreeTextSearch = createWorktreeTextSearch({ findRepository: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) } });
		terminals = createTerminalSessions({
			findRepository: path => repositories.find(path),
			findKnownRepository: path => repositories.findKnown(path),
			agents: async () => [{ name: "Prober", command: "bun" }],
			onOutput: () => {},
			onChange: () => {},
			environment: { ...process.env },
			startTerminal: standInTerminal,
			closeMilliseconds: 100,
		});
		const where = (worktree: string) => ({ repository: primary, worktree, cols: 80, rows: 24 });
		for (const request of [{ ...where(linked), agent: "Prober" }, where(linked), where(primary)]) {
			expect((await terminals.open(request)).outcome).toBe("opened");
		}
	});

	afterAll(() => {
		terminals?.killAll();
		rmSync(root, { recursive: true, force: true });
	});

	afterEach(async () => {
		await phone?.close();
		phone = null;
		for (const bridge of bridges.splice(0)) bridge.stop();
	});
}

const bridges: PhoneBridge[] = [];
export let phone: PhonePage | null = null;

/** Makes this page the one the helpers look at and the one closed after the test. */
export function usePhone<Page extends PhonePage | null>(page: Page): Page {
	phone = page;
	return page;
}
export let stores = 0;

/** A stand-in that answers as `otherReads` does, whatever it is asked. */
const asOther = <Name extends keyof typeof otherReads>(name: Name) => () => (otherReads[name] as (params?: unknown) => ReturnType<(typeof otherReads)[Name]>)();

/**
 * Stand-ins for every part a phone page test does not look at, answering as the quiet reads of ./phone.ts do: an empty
 * list, no terminals, the default tags and preferences, and reads and writes that fail as "not used". A test gives the
 * parts it looks at to `quietTable`, over these.
 */
export function quietParts(): PartsOverrides {
	return {
		repositories: {
			includes: async () => false,
			agentOf: async () => null,
			listGroups: async () => emptyGroups(),
			reorder: asOther("reorderRepositories"),
			reorderWorktrees: asOther("reorderWorktrees"),
			place: asOther("placeRepository"),
			moveGroup: asOther("moveRepositoryGroup"),
		},
		shown: { list: async () => [], reload: async () => null },
		readBranches: async () => null,
		preferences: { load: async () => defaultPreferences(), save: async () => ({ outcome: "failed", message: "not used" }) },
		fileChanges: noFileChanges,
		terminals: { ...noTerminals, list: () => [], rename: () => null, sessionStarts: async () => ({ agents: [], multiplexers: [] }), locateAgents: async () => [] },
		phone: { commitHistory: noSyncSources.commitHistory, textSearch: noSyncSources.textSearch },
		botOverviews: { share: () => Promise.resolve(), read: asOther("readBotOverview") },
		botSwitch: { byWindow: async () => ({ ok: false, message: "not used" }), byPhone: async () => ({ ok: false, message: "not used" }) },
		sidebarTags: { list: async () => emptySidebarTags(), ...noSyncSources.sidebarTags },
		worktrees: noSyncSources.worktrees,
		createPullRequest: asOther("createPullRequest"),
		planLimits: { accounts: () => null },
		usage: { useReset: async () => "failed" },
		readLimitsAgain: async () => {},
		runSyncAction: asOther("runSyncAction"),
		files: noSyncSources.files,
		find: noSyncSources.find,
		folders: noSyncSources.folders,
		fileList: noSyncSources.fileList,
		listArenas: async () => ({ state: "failed", message: "not used" }),
		arenas: { inspect: asOther("inspectArena"), pick: asOther("pickArena") },
		windowPick: { pick: asOther("pickArena"), whyNot: () => () => null },
		addRepositoryFolder: asOther("addRepositoryFolder"),
		removeRepository: asOther("removeRepository"),
		done: noSyncSources.done,
		unsavedOnDesktop: () => 0,
		unsavedWorktrees: noSyncSources.unsavedWorktrees,
		changed: noSyncSources.changed,
		chops: { run: asOther("runChop") },
		reads: {
			listTags: async () => [...DEFAULT_TAGS],
			readPullSetting: noSyncSources.readPullSetting,
			readShowIgnoredFiles: noSyncSources.readShowIgnoredFiles,
			listStartableAgents: noSyncSources.listStartableAgents,
			readSetupWait: noSyncSources.readSetupWait,
			listWorkflows: asOther("listWorkflows"),
			readIssueTrackers: asOther("readIssueTrackers"),
			listIssues: asOther("listIssues"),
			searchIssues: asOther("searchIssues"),
			readMoveSupport: asOther("readMoveSupport"),
			readIssueStatuses: asOther("readIssueStatuses"),
			updateIssue: asOther("updateIssue"),
			createIssue: asOther("createIssue"),
			listIssuePeople: asOther("listIssuePeople"),
			readIssue: asOther("readIssue"),
			readIssueDetails: asOther("readIssueDetails"),
			readPullRequests: asOther("readPullRequests"),
			readPullRequestComments: asOther("readPullRequestComments"),
			fetchStatuses: async () => [],
			fetchNow: asOther("fetchNow"),
			listHostFolders: asOther("listHostFolders"),
			listSleepingAgents: async () => [],
			listChops: asOther("listChops"),
		},
	};
}

/** The parts a test gives `quietTable`: `repositories`, `terminals`, `sidebarTags`, `reads`, and `phone` member by member, every other part whole. */
export type QuietOverrides = Omit<PartsOverrides, "repositories" | "terminals" | "sidebarTags"> & {
	repositories?: Partial<EngineCoreParts["repositories"]>;
	terminals?: PartsOverrides["terminals"];
	sidebarTags?: Partial<EngineCoreParts["sidebarTags"]>;
};

/** The bridge's handler table over the quiet parts, with the parts given in place of theirs. */
export function quietTable(given: QuietOverrides = {}): PhoneHandlers {
	const quiet = quietParts();
	return phoneTable({
		...quiet,
		...given,
		repositories: { ...quiet.repositories!, ...given.repositories },
		terminals: { ...quiet.terminals!, ...given.terminals },
		sidebarTags: { ...quiet.sidebarTags!, ...given.sidebarTags },
		reads: { ...quiet.reads, ...given.reads },
		phone: { ...quiet.phone, ...given.phone },
	});
}

/** The handler table the main process builds, over the real repository list, sessions, and Changes reads. */
export const realHandlers = () => quietTable({
	shown: { list: () => repositories.list(), reload: async () => null },
	repositories: { includes: path => repositories.includes(path) },
	terminals: { list: () => terminals.list(), read: id => terminals.read(id), write: (id, data) => terminals.write(id, data), close: id => terminals.close(id) },
	fileChanges,
	// The main process's own commit history reads, over the same repository list (issue 818).
	phone: {
		commitHistory: createCommitHistory({ findRepository: path => repositories.findRecent(path) }),
		textSearch: worktreeTextSearch,
	},
	// The main process's own file readers, over the same repository list (issue 822).
	reads: { readShowIgnoredFiles: async () => showIgnoredFiles.value },
	files: worktreeFiles,
	find: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
	folders: worktreeFolders,
	fileList: worktreeFileList,
});

export const EMPTY: PhoneHandlers = { listRepositories: async () => [], listTerminals: async () => [], ...otherReads };

/** The bridge as the main process starts it, on 127.0.0.1 as TIMBER_PHONE_HOST=127.0.0.1 makes it, over a real pairing store of its own. */
export function startBridge(options: { handlers?: PhoneHandlers; build?: string; port?: number; pairing?: PhonePairing; edit?: boolean; onSaved?: (file: WorktreeFileRequest) => void; uploads?: PhoneUploadStore; reports?: PhoneReportStore; onAsks?: (asks: PhoneAsks) => void } = {}) {
	const logged: string[] = [];
	const pairing = options.pairing ?? createPhonePairing({ file: join(root, `store-${stores += 1}`, "phone.json"), desktopName: "Test desktop" });
	if (options.pairing === undefined) mkdirSync(join(root, `store-${stores}`));
	// The saves, allowed by the `edit` phone permission as the main process builds them (issue 823).
	pairing.setPermission("edit", options.edit ?? false);
	const fileSaves = createPhoneFileSaves({ allowed: () => pairing.permissions().edit, files: worktreeFiles, onSaved: options.onSaved ?? (() => {}) });
	const bridge = startPhoneBridge({
		fileSaves,
		...(options.uploads === undefined ? {} : { uploads: options.uploads }),
		...(options.reports === undefined ? {} : { reports: options.reports }),
		...(options.onAsks === undefined ? {} : { onAsks: options.onAsks }),
		host: "127.0.0.1",
		port: options.port ?? 0,
		pageFolder,
		handlers: options.handlers ?? realHandlers(),
		log: text => logged.push(text),
		pairing,
		...(options.build === undefined ? {} : { build: options.build }),
	});
	bridges.push(bridge);
	// The bridge writes one line and no link, token, or key.
	expect(logged).toEqual([`Phone bridge on at 127.0.0.1:${bridge.port}.`]);
	const origin = `http://127.0.0.1:${bridge.port}`;
	/** A new offer's link, which the Settings section would show as a QR code. */
	const link = () => bridge.newOffer().link;
	return { bridge, pairing, origin, port: bridge.port, link };
}

/** A worktree's item as the Workspace list draws it (issue 464): its name and tag, the ahead count, in the Push box or beside the name when the branch is also behind, the behind marker's, and the kind or pull request leading its second line. */
export interface ShownRow { id: string; name: string; tag: string; ahead: string; behind: string; lead: string }

export const shownRows = () => phone!.evaluate<ShownRow[]>(`[...document.querySelectorAll("[data-screen=workspace] button[data-worktree]")].map(row => {
	const item = row.closest(".worktree-item");
	return {
		id: row.dataset.worktree,
		name: row.querySelector(".row-name").textContent,
		tag: row.dataset.tag,
		ahead: item.querySelector(".sync.ahead")?.textContent ?? "",
		behind: item.querySelector(".sync.behind")?.textContent ?? "",
		lead: item.querySelector(".row-sub").textContent,
	};
})`);

export const onScreen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
/** Open the Settings screen from Workspace's header. */
export async function openSettings(): Promise<void> {
	await phone!.tap("[data-open=settings]");
	await onScreen("settings");
}

/** Open Settings and press Disconnect. */
export async function disconnectFromSettings({ demo = false } = {}): Promise<void> {
	await openSettings();
	await phone!.evaluate(`window.beforeDisconnect = true`);
	await phone!.tap("[data-action=disconnect]");
	// A paired iPhone tab loads the page again (issue 860), and the old page may show Welcome first: what is read there
	// can land on the new page before it drew anything. Leaving the demo loads nothing again.
	const loaded = demo ? "" : "window.beforeDisconnect === undefined && ";
	await phone!.until(`${loaded}document.querySelector("[data-screen=welcome]")`, demo ? "Welcome showed" : "the page loaded again, on Welcome");
}

export const connectionShown = () => phone!.evaluate<string>(`document.querySelector("[data-connection]").textContent`);
export const reasonShown = () => phone!.evaluate<string | null>(`document.querySelector("#pairing-reason")?.textContent ?? null`);
export const savedDesktop = () => phone!.evaluate<string | null>(`localStorage.getItem("timber-phone-desktop")`);
export const confirmField = (field: string) => phone!.evaluate<string>(`document.querySelector("[data-field=${field}]").textContent`);

/** Open an offer link and press Pair on Confirm. */
export async function pairWith(link: string): Promise<void> {
	phone = await openPhonePage(link);
	await onScreen("confirm");
	await phone.tap(".button-main");
}

/** What a live test gives the phone switch beside its own bridge: no Tailscale, and nothing more of the app's to tell. */
export const quietSwitch: Pick<PhoneSwitchOptions, "tailscale" | "warn" | "onSwitch" | "onOff" | "onCheck"> = {
	tailscale: { status: async () => ({ problem: null }), certificate: async () => ({ ok: false, problem: "Tests have no Tailscale." }), away: async () => ({ installed: false, signedIn: false, certificates: false, phoneOnline: false }) },
	warn: () => {},
	onSwitch: () => {},
	onOff: () => {},
	onCheck: () => {},
};
