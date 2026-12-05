import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type FileChanges, createFileChanges } from "../src/bun/file-changes";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { type PhonePairing, createPhonePairing } from "../src/bun/phone-pairing";
import { noSyncSources, noTerminals, otherReads } from "./support/phone";
import { phoneHandlers } from "../src/bun/phone-handlers";
import type { PseudoTerminal, StartPseudoTerminal } from "../src/bun/pseudo-terminal";
import { createRecentListings } from "../src/bun/recent-listings";
import { type RepositoryList, createRepositoryList } from "../src/bun/repository-list";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import { type ChangeArea, type DiffLineKind, MAX_DIFF_LINES, MAX_LISTED_FILES } from "../src/shared/file-changes";
import type { Repository, Worktree } from "../src/shared/model";
import { AGENTS } from "../src/shared/agent-registry";
import type { TerminalSession } from "../src/shared/terminal";
import { serializeSettings } from "../src/shared/settings";
import { AREA_TITLES, KIND_LETTERS, groupFileChanges } from "../src/mainview/changes-format";
import { MORE_CHANGED_NOTE, changeCounts, changedLabel, areaLabel } from "../src/phone/phone-format";
import { NO_LONGER_CHANGED_MS } from "../src/phone/screens/DiffScreen";
import { NO_OFFER_REASON } from "../src/phone/app-parts";
import { BUSY_REASON, REMOVED_REASON, STALE_REASON, UNKNOWN_REASON, USED_REASON } from "../src/phone/App";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, isolatedEnvironment, makeRepository, realTimber } from "./support/timber";

/*
 * The Goal of issues 449 and 451, end to end: the phone page built as it ships, served by the real bridge on 127.0.0.1, over
 * the main process's own chain (the installed Timber reading a real temporary repository through the repository
 * list, and the terminal sessions with a stand-in pseudo terminal), opened in headless Chrome at a phone's size, with
 * touch, a phone's user agent, and no crypto.subtle or crypto.randomUUID. The page pairs from the offer link a real
 * pairing store makes, over the encrypted protocol. It never skips for want of Chrome: a
 * machine without one fails here. Only a machine without Timber skips it, as every test on a real repository does.
 */

setDefaultTimeout(Math.max(REAL_TIMBER_TIMEOUT_MS, 60_000));

const projectRoot = resolve(import.meta.dirname, "..");
let root: string;
let pageFolder: string;
let primary: string;
let linked: string;
let detached: string;
let repositories: RepositoryList;
let terminals: TerminalSessions;
let fileChanges: FileChanges;

/** The two Changes reads, for a stand-in handler table of a test that never opens the Changes tab. */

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

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-")));
	pageFolder = join(root, "page");
	// The phone page as `bun run build:phone` makes it, into a folder of this test's own.
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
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

const bridges: PhoneBridge[] = [];
let phone: PhonePage | null = null;
let stores = 0;
afterEach(async () => {
	await phone?.close();
	phone = null;
	for (const bridge of bridges.splice(0)) bridge.stop();
});

/** The handler table the main process builds, over the real repository list, sessions, and Changes reads. */
const realHandlers = () => phoneHandlers({
	listRepositories: () => repositories.list(),
	listTerminals: async () => terminals.list(),
	listSidebarTags: () => otherReads.listSidebarTags(undefined),
	listTags: () => otherReads.listTags(undefined),
	includes: async path => (await repositories.list()).some(repository => repository.path === path),
	loadRepository: async () => null,
	fileChanges,
	terminals: { read: id => terminals.read(id), write: (id, data) => terminals.write(id, data), open: noTerminals.open },
	...noSyncSources,
});

const EMPTY: PhoneHandlers = { listRepositories: async () => [], listTerminals: async () => [], ...otherReads };

/** The bridge as the main process starts it, on 127.0.0.1 as TIMBER_PHONE_HOST=127.0.0.1 makes it, over a real pairing store of its own. */
function startBridge(options: { handlers?: PhoneHandlers; build?: string; port?: number; pairing?: PhonePairing } = {}) {
	const logged: string[] = [];
	const pairing = options.pairing ?? createPhonePairing({ file: join(root, `store-${stores += 1}`, "phone.json"), desktopName: "Test desktop" });
	if (options.pairing === undefined) mkdirSync(join(root, `store-${stores}`));
	const bridge = startPhoneBridge({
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
interface ShownRow { id: string; name: string; tag: string; ahead: string; behind: string; lead: string }

const shownRows = () => phone!.evaluate<ShownRow[]>(`[...document.querySelectorAll("[data-screen=workspace] button[data-worktree]")].map(row => {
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

/** A whole worktree: the rows are the desktop's, which read every field of it. */
const sampleWorktree: Worktree = {
	id: "w1", path: "/work/sample", canonicalPath: "/work/sample", branch: "main", head: "abc1234", primary: true, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
};

const onScreen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const connectionShown = () => phone!.evaluate<string>(`document.querySelector("[data-connection]").textContent`);
const reasonShown = () => phone!.evaluate<string | null>(`document.querySelector("#pairing-reason")?.textContent ?? null`);
const savedDesktop = () => phone!.evaluate<string | null>(`localStorage.getItem("timber-phone-desktop")`);
const confirmField = (field: string) => phone!.evaluate<string>(`document.querySelector("[data-field=${field}]").textContent`);

/** Open an offer link and press Pair on Confirm. */
async function pairWith(link: string): Promise<void> {
	phone = await openPhonePage(link);
	await onScreen("confirm");
	await phone.tap(".button-main");
}

/*
 * Where the installed Timber is, as on the Linux runners, the Goal's test must run, not skip: Chrome must be found. The
 * Windows runner has neither, so there the tests that need a browser are skipped, as the other browser tests are.
 */
test.skipIf(realTimber === null)("runs in a browser where Timber is installed: Chrome is found", () => {
	expect(browserPath).not.toBeNull();
});

describe.skipIf(browserPath === null)("the phone page", () => {

	test.skipIf(realTimber === null)("pairs from the offer link at phone size, shows the workspace and a worktree's sessions as the desktop lists them, sends nothing in clear, and reads nothing it changes", async () => {
		const before = fingerprint(primary);
		const { bridge, pairing, origin, link } = startBridge();
		const offer = link();
		expect(offer.startsWith("http://127.0.0.1:")).toBe(true);
		phone = await openPhonePage(offer);

		// A phone, on a plain http page with no crypto.subtle and no crypto.randomUUID.
		expect(await phone.evaluate(`[innerWidth, innerHeight, navigator.maxTouchPoints > 0, navigator.userAgent.includes("iPhone"), location.protocol]`))
			.toEqual([390, 844, true, true, "http:"]);
		expect(await phone.evaluate(`[typeof crypto.subtle, typeof crypto.randomUUID, typeof crypto.getRandomValues]`)).toEqual(["undefined", "undefined", "function"]);

		// The link opens Confirm with no network and leaves the address bar clean: the desktop's name, address, and key.
		await onScreen("confirm");
		expect(await phone.evaluate(`location.href`)).toBe(`${origin}/`);
		expect(await confirmField("desktop")).toBe("Test desktop");
		expect(await confirmField("address")).toBe(`127.0.0.1:${bridge.port}`);
		expect(await confirmField("key")).toBe(pairing.fingerprint());
		expect(await confirmField("key")).toMatch(/^[0-9A-HJKMNP-TV-Z]{4} · [0-9A-HJKMNP-TV-Z]{4} · [0-9A-HJKMNP-TV-Z]{4}$/);
		expect(await phone.evaluate(`window.sentFrames.length`)).toBe(0);
		expect(bridge.connectedIds().size).toBe(0);
		expect(pairing.list()).toEqual([]);
		expect(await savedDesktop()).toBeNull();

		// Cancel goes back to Welcome, saves nothing, and the offer is still good.
		await phone.tap(".button-second");
		await onScreen("welcome");
		expect(await savedDesktop()).toBeNull();
		expect(pairing.list()).toEqual([]);
		await phone.open(offer);
		await onScreen("confirm");

		// Pair goes to Workspace, saved, with the badge Live.
		await phone.tap(".button-main");
		await onScreen("workspace");
		await phone.until(`document.querySelector("button[data-worktree]")`, "the worktrees showed");
		expect(await connectionShown()).toBe("Live");
		const record = JSON.parse((await savedDesktop())!) as { origin: string; deviceToken: string; desktopName: string };
		expect(record).toMatchObject({ origin, desktopName: "Test desktop" });
		expect(pairing.list()).toHaveLength(1);
		expect(pairing.list()[0]!.name).toBe("iPhone");
		expect(bridge.connectedIds().size).toBe(1);

		// Nothing the page sent after the first frame is plain JSON with a method, and the hello holds no token in clear.
		const frames = await phone.evaluate<string[]>(`window.sentFrames`);
		expect(frames.length).toBeGreaterThan(2);
		expect(frames[0]).not.toContain(record.deviceToken);
		expect(Object.keys(JSON.parse(frames[0]!)).sort()).toEqual(["box", "deviceId", "nonce", "phoneKey", "v"]);
		for (const frame of frames.slice(1)) {
			const value = JSON.parse(frame) as Record<string, unknown>;
			expect(Object.keys(value).sort()).toEqual(["b", "n"]);
			expect(frame).not.toContain("method");
			expect(frame).not.toContain("listRepositories");
		}

		// The same repositories and worktrees, in the same order, as listRepositories answers.
		const listed = await repositories.list();
		expect(listed.map(repository => repository.name)).toEqual(["sample"]);
		expect(await phone.evaluate(`[...document.querySelectorAll(".repository-name")].map(label => label.textContent)`)).toEqual(["sample"]);
		const rows = await shownRows();
		expect(rows.map(row => row.id)).toEqual(listed[0]!.worktrees.map(worktree => worktree.id));
		const byName = Object.fromEntries(rows.map(row => [row.name, row]));
		expect(Object.keys(byName).sort()).toEqual(["detached at eda18d9".replace(/eda18d9/, listed[0]!.worktrees[2]!.head!.slice(0, 7)), "feat/x", "main"].sort());
		expect(byName.main).toMatchObject({ tag: "work", lead: "Primary checkout", ahead: "", behind: "" });
		// Ahead and behind at once: Git cannot push it, so the count stays a marker and no Push box shows.
		expect(byName["feat/x"]).toMatchObject({ lead: "Worktree", ahead: "2", behind: "1" });
		expect(await phone.evaluate(`document.querySelectorAll(".row-sync-button").length`)).toBe(0);

		// A worktree's sessions are the ones listTerminals answers for it.
		const sessions = terminals.list();
		const featX = listed[0]!.worktrees.find(worktree => worktree.path === linked)!;
		await phone.tap(`button[data-path="${featX.path}"]`);
		await onScreen("worktree");
		expect(await phone.evaluate(`[document.querySelector("h1").textContent, document.querySelector(".worktree-title .row-detail").textContent]`)).toEqual(["feat-x", "sample · ↑2 ↓1"]);
		const shownSessions = await phone.evaluate<{ id: string; name: string; kind: string }[]>(`[...document.querySelectorAll("[data-session]")].map(row => ({
			id: row.dataset.session, name: row.querySelector(".row-name").textContent, kind: row.querySelector(".row-detail").textContent,
		}))`);
		expect(shownSessions).toEqual(sessions.filter(session => session.worktree === featX.id).map(session => ({
			// An agent that reported nothing is Running, as on the desktop; a plain shell has no status and says Shell.
			id: session.id, name: session.name, kind: session.kind === "agent" ? "Running" : "Shell",
		})));
		expect(shownSessions.map(session => session.kind).sort()).toEqual(["Running", "Shell"]);
		expect(await phone.evaluate(`[...document.querySelectorAll("[role=tab]")].map(tab => [tab.textContent, tab.disabled])`)).toEqual([["Sessions", false], ["Changes", false], ["Actions", false]]);
		// Each session row can be tapped and has a chevron (issue 450); the note that it could not is gone.
		expect(await phone.evaluate(`[...document.querySelectorAll("[data-session]")].every(row => row.tagName === "BUTTON" && row.querySelector(".chevron"))`)).toBe(true);
		expect(await phone.evaluate(`document.querySelector(".note")`)).toBeNull();

		await phone.tap(`button[aria-label="Back to Workspace"]`);
		await onScreen("workspace");
		const main = listed[0]!.worktrees.find(worktree => worktree.primary)!;
		await phone.tap(`button[data-path="${main.path}"]`);
		await onScreen("worktree");
		expect(await phone.evaluate(`document.querySelectorAll("[data-session]").length`)).toBe(1);
		await phone.tap(`button[aria-label="Back to Workspace"]`);
		await onScreen("workspace");

		// Reading leaves the repository's files and refs as they were.
		expect(fingerprint(primary)).toEqual(before);

		// Pull down to read the list again: a worktree made since shows.
		git(primary, "worktree", "add", "-q", "-b", "feat/y", join(root, "sample-worktrees", "feat-y"));
		await phone.pullDown(".scroller", 300);
		await phone.until(`[...document.querySelectorAll(".row-name")].some(name => name.textContent === "feat/y")`, "the new worktree showed after a pull");

		// Reloading the page connects again from the saved desktop, with no link.
		await phone.open(`${origin}/`);
		await phone.until(`document.querySelector("[data-screen=workspace] button[data-worktree]")`, "the worktrees showed after a reload");
		expect(await connectionShown()).toBe("Live");
		expect(pairing.list()).toHaveLength(1);

		// Disconnect forgets the desktop and goes back to Welcome, which shows no connection.
		await phone.tap(`.footer button`);
		await onScreen("welcome");
		expect(await savedDesktop()).toBeNull();
		expect(await phone.evaluate(`document.querySelector("[data-connection]")`)).toBeNull();
	});

	test("a phone removed on the desktop is told at once and forgets the desktop", async () => {
		const { bridge, pairing, link } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		await phone!.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the workspace showed");
		const [id] = [...bridge.connectedIds()];
		expect(id).toBeDefined();
		expect(bridge.revoke(id!)).toBe(true);
		await onScreen("welcome");
		expect(await reasonShown()).toBe(REMOVED_REASON);
		expect(REMOVED_REASON).toBe("This phone was removed on the desktop.");
		expect(await savedDesktop()).toBeNull();
		expect(pairing.list()).toEqual([]);
	});

	test("a link that was used already says so in a fresh browser, and leaves the first phone paired", async () => {
		const { bridge, link } = startBridge({ handlers: EMPTY });
		const used = link();
		await pairWith(used);
		await onScreen("workspace");
		await phone!.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the workspace showed");
		const first = phone!;

		// A second phone, with no storage of the first one's, opens the same link.
		const second = await openPhonePage(used);
		try {
			phone = second;
			await onScreen("confirm");
			await second.tap(".button-main");
			await second.until(`document.querySelector("[data-screen=welcome]")`, "the Welcome screen showed");
			expect(await reasonShown()).toBe(USED_REASON);
			expect(await second.evaluate(`localStorage.getItem("timber-phone-desktop")`)).toBeNull();
			expect(bridge.connectedIds().size).toBe(1);
		} finally {
			phone = first;
			await second.close();
		}
	});

	test("with no saved desktop it shows Welcome, and a bad link, an unreachable desktop, and a refusal each say why", async () => {
		const { origin, link } = startBridge({ handlers: EMPTY });
		phone = await openPhonePage(`${origin}/`);
		await onScreen("welcome");
		expect(await phone.evaluate(`[document.querySelector("h1").textContent, document.querySelector("input").placeholder]`))
			.toEqual(["Your worktrees and agents, on your phone", "XXXX-XXXX or https://…"]);
		expect(await phone.evaluate(`document.querySelector("[data-connection]")`)).toBeNull();

		// A link cut short.
		await phone.open(`${origin}/#short`);
		await onScreen("welcome");
		await phone.until(`document.querySelector("#pairing-reason")`, "the reason showed");
		expect(await reasonShown()).not.toBeNull();
		expect(await phone.evaluate(`location.hash`)).toBe("");

		// Pasted: something that is not a link.
		await phone.tap("input");
		await phone.type("pair me");
		await phone.tap("button[type=submit]");
		await phone.until(`document.querySelector("#pairing-reason")?.textContent.length > 0`, "the bad paste was refused");
		expect(await savedDesktop()).toBeNull();

		// A desktop that is not there: Confirm, then Pair says it cannot reach it, and nothing is forgotten.
		const gone = startBridge({ handlers: EMPTY });
		await phone.open(gone.link());
		await onScreen("confirm");
		gone.bridge.stop();
		await phone.tap(".button-main");
		await phone.until(`document.querySelector(".field-error")?.textContent.startsWith("Could not reach Timber at 127.0.0.1:${gone.port}")`, "the unreachable desktop was named");

		// A pasted good link goes to Confirm, and pairs.
		await phone.tap(".button-second");
		await onScreen("welcome");
		expect(await savedDesktop()).toBeNull();
		await phone.tap("input");
		await phone.type(link());
		await phone.tap("button[type=submit]");
		await onScreen("confirm");
		await phone.tap(".button-main");
		await onScreen("workspace");
		await phone.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the empty workspace showed");
	});

	test("a repository that failed to list shows its reason in its place", async () => {
		const failed: Repository = { path: "/work/broken", name: "broken", available: true, failure: "timber ls failed: not a Timber repository", setup: "unknown", fallbackBase: null, worktrees: [] };
		const missing: Repository = { ...failed, path: "/work/missing", name: "missing", available: false, failure: null };
		const { link } = startBridge({ handlers: { listRepositories: async () => [failed, missing], listTerminals: async () => [], ...otherReads } });
		await pairWith(link());
		await phone!.until(`document.querySelectorAll("section[data-repository] .repository-problem").length === 2`, "both problems showed");
		expect(await phone!.evaluate(`[...document.querySelectorAll("section[data-repository] .repository-problem")].map(problem => problem.textContent)`))
			.toEqual(["timber ls failed: not a Timber repository", "The folder is missing, or Git no longer reads it as a repository."]);
	});

	test("a page of another build reloads itself once, and says so if it is still old", async () => {
		const { link, pairing } = startBridge({ build: "a-newer-desktop", handlers: EMPTY });
		await pairWith(link());
		await phone!.until(`document.querySelector("#pairing-reason")?.textContent === ${JSON.stringify(STALE_REASON)}`, "the page said it is old");
		expect(await phone!.evaluate(`performance.getEntriesByType("navigation")[0].type`)).toBe("reload");
		expect(await phone!.evaluate(`sessionStorage.getItem("timber-phone-reloaded-for")`)).toBe("a-newer-desktop");
		// The offer was not spent, and the saved desktop stays, as a stale page is not a refusal.
		expect(pairing.list()).toEqual([]);
		expect(await savedDesktop()).not.toBeNull();
	});

	test("a paired phone that opens another link and cancels keeps its desktop, and a reload connects to it", async () => {
		const { bridge, link, origin } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		await phone!.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the workspace showed");
		const saved = await savedDesktop();
		expect(saved).not.toBeNull();

		await phone!.open(link());
		await onScreen("confirm");
		await phone!.tap(".button-second");
		await onScreen("welcome");
		expect(await savedDesktop()).toBe(saved);

		await phone!.open(`${origin}/`);
		await onScreen("workspace");
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Live"`, "the first desktop connected again");
		expect(bridge.connectedIds().size).toBe(1);
	});

	test("coming back to the front on Confirm does not connect the saved desktop or end Confirm", async () => {
		const { bridge, link } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		await phone!.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the workspace showed");
		const second = link();
		await phone!.open(second);
		await onScreen("confirm");
		// Close the old desktop's socket, as a lock does, then count the sockets the page opens from now on.
		await phone!.evaluate(`(() => {
			window.socketsOpened = 0;
			const Real = WebSocket;
			window.WebSocket = class extends Real { constructor(...args) { super(...args); window.socketsOpened += 1; } };
		})()`);
		bridge.stop();
		await Bun.sleep(300);
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await Bun.sleep(1000);
		expect(await phone!.evaluate(`document.querySelector("[data-screen]").dataset.screen`)).toBe("confirm");
		expect(await phone!.evaluate(`window.socketsOpened`)).toBe(0);
	});

	test("a desktop that no longer knows this phone says so and the phone forgets it", async () => {
		const first = startBridge({ handlers: EMPTY });
		await pairWith(first.link());
		await onScreen("workspace");
		await phone!.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the workspace showed");
		const file = join(root, `store-${stores}`, "phone.json");
		first.bridge.stop();
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Not connected"`, "the page lost the desktop");

		// The same keys, with no device and no removal on record.
		const stored = JSON.parse(readFileSync(file, "utf8")) as { devices: unknown[]; revoked: unknown[] };
		writeFileSync(file, JSON.stringify({ ...stored, devices: [], revoked: [] }));
		startBridge({ handlers: EMPTY, port: first.port, pairing: createPhonePairing({ file, desktopName: "Test desktop" }) });
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await onScreen("welcome");
		expect(await reasonShown()).toBe(UNKNOWN_REASON);
		expect(await savedDesktop()).toBeNull();
	});

	test("when the desktop goes, every screen says Not connected, and the page connects again when it comes back to the front", async () => {
		let reads = 0;
		const handlers: PhoneHandlers = { listRepositories: async () => (reads += 1, []), listTerminals: async () => [], ...otherReads };
		const first = startBridge({ handlers });
		await pairWith(first.link());
		await phone!.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the workspace showed");
		expect(await connectionShown()).toBe("Live");

		// The socket closes, as when the phone locks.
		first.bridge.stop();
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Not connected"`, "the page said it lost the desktop");
		expect(await phone!.evaluate(`document.querySelector("[data-screen]").dataset.screen`)).toBe("workspace");
		expect(await savedDesktop()).not.toBeNull();

		// The desktop is there again, with the same keys and devices, and the phone comes back to the front.
		startBridge({ handlers, port: first.port, pairing: first.pairing });
		const readsBefore = reads;
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Live"`, "the page connected again");
		for (let round = 0; round < 100 && reads === readsBefore; round += 1) await Bun.sleep(20);
		expect(reads).toBeGreaterThan(readsBefore);
	});

	test("back at the front while it looks connected, one quick read finds a live socket and rereads the list, or a dead one and connects again", async () => {
		let reads = 0;
		let hang = false;
		const handlers: PhoneHandlers = {
			listRepositories: async () => (reads += 1, []),
			// A socket that is dead without having closed, as after a phone was locked: nothing ever answers.
			listTerminals: () => hang ? new Promise(() => {}) : Promise.resolve([]),
			...otherReads,
		};
		const { link } = startBridge({ handlers });
		await pairWith(link());
		await phone!.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the workspace showed");
		// Count the sockets the page opens from now on.
		await phone!.evaluate(`(() => {
			window.socketsOpened = 0;
			const Real = WebSocket;
			window.WebSocket = class extends Real { constructor(...args) { super(...args); window.socketsOpened += 1; } };
		})()`);

		const before = reads;
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		for (let round = 0; round < 100 && reads === before; round += 1) await Bun.sleep(20);
		expect(reads).toBe(before + 1);
		expect(await phone!.evaluate(`window.socketsOpened`)).toBe(0);

		hang = true;
		const stuck = reads;
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await phone!.until(`window.socketsOpened === 1`, "the page connected again after the quick read got no answer");
		for (let round = 0; round < 100 && reads === stuck; round += 1) await Bun.sleep(20);
		expect(reads).toBeGreaterThan(stuck);
	});

	test("a repository change heard while the whole list is read is read again after it, so the older list never hides it", async () => {
		const worktreeAt = (path: string) => ({
			id: `id:${path}`, path, canonicalPath: path, branch: "main", head: "abc", primary: true, detached: false, locked: false, prunable: false, pathExists: true,
			changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		}) as Repository["worktrees"][number];
		const older: Repository = { path: "/work/sample", name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [worktreeAt("/work/sample")] };
		const newer: Repository = { ...older, worktrees: [...older.worktrees, { ...worktreeAt("/work/sample-worktrees/fresh"), primary: false }] };
		let hold: Promise<void> | null = null;
		let release = () => {};
		const handlers: PhoneHandlers = {
			...otherReads,
			listRepositories: async () => {
				const held = hold;
				if (held) await held;
				return [older];
			},
			listTerminals: async () => [],
			loadRepository: async path => path === older.path ? newer : null,
		};
		const { link, bridge } = startBridge({ handlers });
		await pairWith(link());
		await phone!.until(`document.querySelector("button[data-path='/work/sample']")`, "the workspace showed");

		// A pull to refresh whose list takes its time, and the desktop says the repository changed meanwhile.
		hold = new Promise(resolve => release = resolve);
		await phone!.pullDown(".scroller", 300);
		await phone!.until(`document.querySelector(".pull").textContent === "Refreshing…"`, "the refresh started");
		bridge.send("repositoryChanged", { path: older.path });
		await Bun.sleep(200);
		hold = null;
		release();
		await phone!.until(`document.querySelector("button[data-path='/work/sample-worktrees/fresh']")`, "the change heard during the read showed");
	});

	test("a pasted link to another desktop opens that desktop's page, and saves nothing here", async () => {
		const here = startBridge({ handlers: EMPTY });
		const there = startBridge({ handlers: EMPTY });
		phone = await openPhonePage(`${here.origin}/`);
		await onScreen("welcome");
		await phone.tap("input");
		await phone.type(there.link());
		await phone.tap("button[type=submit]");
		await phone.until(`location.origin === ${JSON.stringify(there.origin)} && document.querySelector("[data-screen=confirm]")`, "the other desktop's page showed Confirm");
		expect(await confirmField("address")).toBe(`127.0.0.1:${there.port}`);
		await phone.tap(".button-main");
		await onScreen("workspace");
		await phone.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the other desktop paired");
		await phone.open(`${here.origin}/`);
		await onScreen("welcome");
		expect(await savedDesktop()).toBeNull();
	});

	test("a desktop busy with other sockets says so, not that it cannot be reached", async () => {
		const { link, origin } = startBridge({ handlers: EMPTY });
		const waiting = await Promise.all([1, 2, 3, 4].map(() => new Promise<WebSocket>(opened => {
			const socket = new WebSocket(`${origin.replace("http", "ws")}/ws`);
			socket.addEventListener("open", () => opened(socket), { once: true });
		})));
		try {
			await pairWith(link());
			await phone!.until(`document.querySelector(".field-error")?.textContent === ${JSON.stringify(BUSY_REASON)}`, "the busy desktop was named");
		} finally {
			for (const socket of waiting) socket.close();
		}
	});

	test("the built page links its manifest and icons, which are served with the right types and parse", async () => {
		const { origin } = startBridge({ handlers: EMPTY });
		const html = await (await fetch(`${origin}/`)).text();
		expect(html).toContain('<link rel="manifest" href="./manifest.webmanifest">');
		expect(html).toContain('<link rel="apple-touch-icon" href="./apple-touch-icon.png">');
		expect(html).toContain('<meta name="apple-mobile-web-app-capable" content="yes">');
		const manifestAnswer = await fetch(`${origin}/manifest.webmanifest`);
		expect(manifestAnswer.headers.get("content-type")).toStartWith("application/manifest+json");
		const manifest = await manifestAnswer.json() as { name: string; start_url: string; scope: string; display: string; icons: { src: string; sizes: string; type: string; purpose: string }[] };
		expect(manifest).toMatchObject({ name: "Timber", start_url: "./", scope: "./", display: "standalone" });
		expect(manifest.icons.map(icon => icon.purpose)).toEqual(["any", "any", "maskable"]);
		for (const icon of [...manifest.icons, { src: "apple-touch-icon.png", sizes: "180x180" }]) {
			const answer = await fetch(`${origin}/${icon.src}`);
			expect(answer.headers.get("content-type")).toBe("image/png");
			const bytes = new Uint8Array(await answer.arrayBuffer());
			expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
			// The PNG's width and height sit in its first chunk, big-endian.
			const view = new DataView(bytes.buffer);
			expect(`${view.getUint32(16)}x${view.getUint32(20)}`).toBe(icon.sizes);
		}
	});

	test("Welcome takes the short code under the QR code: Confirm shows the desktop's fingerprint, Pair then pairs, and a wrong code is refused by the desktop", async () => {
		const { bridge, pairing, origin } = startBridge({ handlers: EMPTY });
		const { code } = bridge.newOffer();
		phone = await openPhonePage(`${origin}/`);
		await onScreen("welcome");
		expect(await phone.evaluate(`document.querySelector("#pairing-link").placeholder`)).toBe("XXXX-XXXX or https://…");
		await phone.tap("#pairing-link");
		await phone.type(`${code.slice(0, 4).toLowerCase()} - ${code.slice(4)}`);
		await phone.tap(".button-main");
		await onScreen("confirm");
		expect(await confirmField("key")).toBe(pairing.fingerprint());
		expect(await confirmField("address")).toBe(`127.0.0.1:${bridge.port}`);
		// Confirm first: nothing is paired or saved, and nothing was sent.
		expect(pairing.list()).toEqual([]);
		expect(await savedDesktop()).toBeNull();
		expect(await phone.evaluate(`window.sentFrames.length`)).toBe(0);
		await phone.tap(".button-main");
		await onScreen("workspace");
		expect(pairing.list()).toHaveLength(1);
		expect(await connectionShown()).toBe("Live");
		await phone.evaluate(`localStorage.clear()`);

		// A wrong code reaches Confirm too, and only the desktop's refusal after Pair says it was wrong. The first offer was used, so this is a new one.
		const fresh = bridge.newOffer().code;
		const wrong = fresh.startsWith("0") ? "1234-5678" : "0000-0000";
		await phone.open(`${origin}/`);
		await onScreen("welcome");
		await phone.tap("#pairing-link");
		await phone.type(wrong);
		await phone.tap(".button-main");
		await onScreen("confirm");
		await phone.tap(".button-main");
		await phone.until(`document.querySelector("#pairing-reason")`, "the refusal was named");
		expect(await reasonShown()).toBe(USED_REASON);
	});

	test("typing a code with no code on offer says so", async () => {
		const { origin } = startBridge({ handlers: EMPTY });
		phone = await openPhonePage(`${origin}/`);
		await onScreen("welcome");
		await phone.tap("#pairing-link");
		await phone.type("ABCD-EFGH");
		await phone.tap(".button-main");
		await phone.until(`document.querySelector("#pairing-reason")`, "the reason showed");
		expect(await reasonShown()).toBe(NO_OFFER_REASON);
	});

	test.skipIf(Bun.which("openssl") === null)("over https the page is a secure context and pairs from the https link, and plain http to the same name is not one", async () => {
		const certs = mkdtempSync(join(root, "tls-"));
		const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2", "-subj", "/CN=timber.test", "-addext", "subjectAltName=DNS:timber.test", "-keyout", join(certs, "key.pem"), "-out", join(certs, "cert.pem")]);
		expect(made.status).toBe(0);
		const { bridge, pairing, port } = startBridge({ handlers: EMPTY });
		const secured = bridge.secure({ host: "127.0.0.1", name: "timber.test", port: 0, cert: readFileSync(join(certs, "cert.pem"), "utf8"), key: readFileSync(join(certs, "key.pem"), "utf8") });
		expect(secured).toEqual({ ok: true });
		const secureAddress = bridge.secureAddress!;
		expect(secureAddress).toStartWith("timber.test:");
		const offer = bridge.newOffer();
		expect(offer.link).toStartWith(`https://${secureAddress}/#`);
		const flags = ["--ignore-certificate-errors", "--host-resolver-rules=MAP timber.test 127.0.0.1"];
		phone = await openPhonePage(offer.link, { flags });
		await onScreen("confirm");
		expect(await phone.evaluate(`[isSecureContext, location.protocol]`)).toEqual([true, "https:"]);
		expect(await confirmField("key")).toBe(pairing.fingerprint());
		await phone.tap(".button-main");
		await onScreen("workspace");
		expect(await connectionShown()).toBe("Live");
		expect(pairing.list()).toHaveLength(1);
		expect(JSON.parse((await savedDesktop())!).origin).toBe(`https://${secureAddress}`);

		// The same name over plain http is not a secure context: it is the https that makes it one.
		await phone.open(`http://timber.test:${port}/`);
		expect(await phone.evaluate(`[isSecureContext, location.protocol]`)).toEqual([false, "http:"]);
	});

	test("Welcome looks as the mock does, and the demo shows every screen on sample data without opening a socket or saving a desktop", async () => {
		const { origin, link } = startBridge({ handlers: EMPTY });
		const watchSockets = `window.__sockets = [];
			window.WebSocket = new Proxy(window.WebSocket, { construct(target, args) { window.__sockets.push(String(args[0])); return Reflect.construct(target, args); } });`;
		phone = await openPhonePage(`${origin}/`, { before: watchSockets });
		await onScreen("welcome");

		// The texts, in order, and the sizes the issue gives.
		expect(await phone.evaluate(`[...document.querySelectorAll("[data-screen=welcome] h1, [data-screen=welcome] p, [data-screen=welcome] label, [data-screen=welcome] button")].map(element => element.textContent)`)).toEqual([
			"Your worktrees and agents, on your phone",
			"Pair with Timber on your desktop to watch sessions, answer agents, and ship from anywhere.",
			"To pair, open Settings, Phone on the desktop and scan its code with your phone's camera, or type the short code under it.",
			"Or type the code, or paste the link",
			"Connect",
			"Try the demo",
			"The demo runs on sample repositories. Nothing leaves the phone.",
		]);
		expect(await phone.evaluate(`document.querySelector("[data-connection]")`)).toBeNull();
		const style = (selector: string) => phone!.evaluate<Record<string, string>>(`(() => {
			const computed = getComputedStyle(document.querySelector(${JSON.stringify(selector)}));
			return { width: computed.width, height: computed.height, radius: computed.borderTopLeftRadius, size: computed.fontSize, weight: computed.fontWeight, line: computed.lineHeight, color: computed.color, align: computed.textAlign };
		})()`);
		expect(await style(".welcome-logo")).toMatchObject({ width: "64px", height: "64px", radius: "16px" });
		expect(await style(".welcome-title")).toMatchObject({ size: "26px", weight: "600", line: "31.2px" });
		expect(await style(".welcome-lead")).toMatchObject({ size: "15px" });
		expect(await style(".welcome-note")).toMatchObject({ size: "12px", align: "center" });
		const colors = await phone.evaluate<string[]>(`(() => {
			const probe = document.createElement("span");
			document.body.append(probe);
			const read = name => { probe.style.color = "var(" + name + ")"; return getComputedStyle(probe).color; };
			const answer = [read("--text-2"), read("--text-3")];
			probe.remove();
			return answer;
		})()`);
		expect((await style(".welcome-lead")).color).toBe(colors[0]!);
		expect((await style(".welcome-note")).color).toBe(colors[1]!);

		// Try the demo: Workspace on the sample repositories, an amber Demo badge, the sample footer.
		const { sampleRepositories } = await import("../src/mainview/engine/mock");
		await phone.tap(".button-second");
		await onScreen("workspace");
		await phone.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
		expect(await phone.evaluate(`[...document.querySelectorAll(".repository-name")].map(label => label.textContent)`)).toEqual(sampleRepositories.map(repository => repository.name));
		expect((await shownRows()).map(row => row.id)).toEqual(sampleRepositories.flatMap(repository => repository.worktrees.map(worktree => worktree.id)));
		const rows = Object.fromEntries((await shownRows()).map(row => [row.name, row]));
		expect(rows["feat/github-issue-lookup"]).toMatchObject({ ahead: "2", behind: "" });
		expect(rows["fix/macos-portability"]).toMatchObject({ ahead: "3", behind: "3" });
		expect(await phone.evaluate(`[document.querySelector("[data-connection]").dataset.connection, document.querySelector("[data-connection]").textContent]`)).toEqual(["demo", "Demo"]);
		const behind = await phone.evaluate<string>(`(() => {
			const probe = document.createElement("span");
			document.body.append(probe);
			probe.style.color = "var(--behind)";
			return getComputedStyle(probe).color;
		})()`);
		expect(await phone.evaluate(`getComputedStyle(document.querySelector("[data-connection] .dot")).backgroundColor`)).toBe(behind);
		expect(await phone.evaluate(`document.querySelector(".footer-text").textContent`)).toBe("Sample data · nothing leaves the phone");

		// A worktree with sessions, with the same badge, and back.
		const timber = sampleRepositories[0]!;
		const linkedWorktree = timber.worktrees.find(worktree => !worktree.primary)!;
		await phone.tap(`button[data-path="${linkedWorktree.path}"]`);
		await onScreen("worktree");
		expect(await phone.evaluate(`document.querySelector("[data-connection]").textContent`)).toBe("Demo");
		// The agent's row shows its status (issue 452) where a session with none shows its kind, as the shell does.
		expect(await phone.evaluate(`[...document.querySelectorAll("[data-session] .row-name")].map(name => name.textContent)`)).toEqual(["Claude Code", "zsh"]);
		expect(await phone.evaluate(`document.querySelectorAll("[data-session]")[1].querySelector(".row-detail").textContent`)).toBe("Shell");
		await phone.tap(`button[aria-label="Back to Workspace"]`);
		await onScreen("workspace");

		// Pull to refresh reads the sample list again.
		await phone.pullDown(".scroller", 300);
		await phone.until(`document.querySelectorAll("button[data-worktree]").length === ${sampleRepositories.reduce((sum, repository) => sum + repository.worktrees.length, 0)} && !document.querySelector(".pull").textContent`, "the list was read again");

		// Disconnect leaves the demo for Welcome, with nothing saved and no socket.
		await phone.tap(".footer button");
		await onScreen("welcome");
		expect(await savedDesktop()).toBeNull();
		expect(await phone.evaluate(`document.querySelector("#pairing-reason")`)).toBeNull();
		expect(await phone.evaluate(`window.__sockets.length`)).toBe(0);

		// Positive control: the same page, given a real link and Pair on Confirm, does open one socket, and then it is not the demo.
		await phone.tap("input");
		await phone.type(link());
		await phone.tap("button[type=submit]");
		await onScreen("confirm");
		expect(await phone.evaluate(`window.__sockets.length`)).toBe(0);
		await phone.tap(".button-main");
		await onScreen("workspace");
		await phone.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the paired workspace showed");
		expect(await phone.evaluate(`window.__sockets.length`)).toBe(1);
		expect(await phone.evaluate(`document.querySelector("[data-connection]").textContent`)).toBe("Live");
		expect(await phone.evaluate(`document.querySelector(".footer-text").textContent`)).toBe("Updates as you work");
	});

	test("a link that arrives during the demo leaves it: Confirm, then no sample rows remain, and the desktop's list shows", async () => {
		const { link } = startBridge({ handlers: EMPTY });
		const offer = link();
		phone = await openPhonePage(`${new URL(offer).origin}/`);
		await onScreen("welcome");
		await phone.tap(".button-second");
		await phone.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
		await phone.evaluate(`location.hash = ${JSON.stringify(new URL(offer).hash)}`);
		await onScreen("confirm");
		await phone.tap(".button-main");
		await phone.until(`document.querySelector("[data-connection]")?.textContent === "Live" && document.querySelector(".empty")?.textContent === "No repositories"`, "the link left the demo");
		expect(await phone.evaluate(`document.querySelectorAll("button[data-worktree]").length`)).toBe(0);
		expect(await phone.evaluate(`document.querySelector(".footer-text").textContent`)).toBe("Updates as you work");
		expect(await savedDesktop()).not.toBeNull();
	});

	test("a bad link that arrives while the demo loads does not end in the demo", async () => {
		const { origin } = startBridge({ handlers: EMPTY });
		phone = await openPhonePage(`${origin}/`);
		await onScreen("welcome");
		// The tap and the link in one task: the demo's chunk is still loading when the link arrives.
		await phone.evaluate(`(() => { document.querySelector(".button-second").click(); location.hash = "#short"; })()`);
		await phone.until(`document.querySelector("#pairing-reason")`, "the reason showed");
		const reason = await reasonShown();
		// Give a late demo start time to open over it; it must not.
		await new Promise(done => setTimeout(done, 800));
		expect(await reasonShown()).toBe(reason);
		expect(await phone.evaluate(`document.querySelector("[data-screen=workspace]")`)).toBeNull();
		expect(await phone.evaluate(`document.querySelector("[data-connection]")`)).toBeNull();
		expect(await savedDesktop()).toBeNull();
	});

	test("Disconnect in the demo keeps a saved desktop", async () => {
		const { origin } = startBridge({ handlers: EMPTY });
		phone = await openPhonePage(`${origin}/`);
		await onScreen("welcome");
		await phone.tap(".button-second");
		await phone.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
		await phone.evaluate(`localStorage.setItem("timber-phone-desktop", "saved-desktop-for-the-test")`);
		await phone.tap(".footer button");
		await onScreen("welcome");
		expect(await savedDesktop()).toBe("saved-desktop-for-the-test");
	});
});

/*
 * The Goal of issue 453: the Changes tab and the read-only diffs, against the same chain, in worktrees made for
 * these tests so the workspace the tests above list is as it was.
 */
describe.skipIf(browserPath === null)("the phone page's Changes tab", () => {
	let made = 0;

	/** A new worktree of `sample` holding committed files, listed again so the reads find it. */
	async function makeWorktree(files: Record<string, string> = {}): Promise<string> {
		made += 1;
		const path = join(root, "sample-worktrees", `changes-${made}`);
		git(primary, "worktree", "add", "-q", "-b", `changes/${made}`, path);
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

	/** Opens the phone on the worktree's Changes tab. */
	async function openChanges(worktree: string, options: Parameters<typeof startBridge>[0] = {}) {
		const { link } = startBridge(options);
		await pairWith(link());
		await onScreen("workspace");
		// The list comes from the real Timber, which can take longer than until's few seconds on a busy machine.
		const row = `document.querySelector(${JSON.stringify(`button[data-path=${JSON.stringify(worktree)}]`)})`;
		const deadline = Date.now() + 20_000;
		while (!(await phone!.evaluate<boolean>(`Boolean(${row})`))) {
			if (Date.now() > deadline) throw new Error("Never happened: the worktree showed");
			await Bun.sleep(50);
		}
		await phone!.tap(`button[data-path=${JSON.stringify(worktree)}]`);
		await onScreen("worktree");
		await phone!.tap(".tabs .tab:nth-child(2)");
		await phone!.until(`document.querySelector("[data-panel=changes]") && !document.querySelector("[data-loading]")`, "the changes were read");
	}

	const shownGroups = () => phone!.evaluate<{ area: string; label: string; rows: { path: string; letter: string; added: string | null; removed: string | null; from: string | null }[] }[]>(
		`[...document.querySelectorAll("[data-panel=changes] section[data-area]")].map(section => ({
			area: section.dataset.area,
			label: section.querySelector(".group-name").textContent,
			rows: [...section.querySelectorAll("button[data-file-path]")].map(row => ({
				path: row.dataset.filePath,
				letter: row.querySelector(".file-letter").textContent,
				added: row.querySelector(".count-added")?.textContent ?? null,
				removed: row.querySelector(".count-removed")?.textContent ?? null,
				from: /from (.*)$/.exec(row.querySelector(".file-folder")?.textContent ?? "")?.[1] ?? null,
			})),
		}))`,
	);

	const shownDiff = () => phone!.evaluate<{ kind: string; text: string }[]>(
		`[...document.querySelectorAll("[data-screen=diff] .diff-inner .diff-hunk, [data-screen=diff] .diff-inner .diff-line")].map(line => line.classList.contains("diff-hunk")
			? { kind: "hunk", text: line.textContent }
			: { kind: line.dataset.line, text: line.querySelector(".diff-text").textContent })`,
	);

	/** What git status names, by its own machine-readable format and not by Timber's reader: path and area pairs. */
	function porcelainPairs(worktree: string): string[] {
		const out = Bun.spawnSync(["git", "-C", worktree, "status", "--porcelain=v2", "-z", "--untracked-files=all"], { env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } }).stdout.toString();
		const tokens = out.split("\0").filter(token => token !== "");
		const pairs: string[] = [];
		for (let index = 0; index < tokens.length; index += 1) {
			const token = tokens[index]!;
			pairs.push(...recordPairs(token));
			// A renamed or copied record is followed by its original path.
			if (token.startsWith("2 ")) index += 1;
		}
		return pairs.sort();
	}

	/** The path and area pairs of one porcelain v2 record: an untracked one, or an ordinary or renamed change. */
	function recordPairs(token: string): string[] {
		if (token.startsWith("? ")) return [`untracked ${token.slice(2)}`];
		if (!token.startsWith("1 ") && !token.startsWith("2 ")) return [];
		const fields = token.split(" ");
		const [x, y] = [fields[1]![0]!, fields[1]![1]!];
		const path = fields.slice(token.startsWith("1 ") ? 8 : 9).join(" ");
		return [...(x !== "." ? [`staged ${path}`] : []), ...(y !== "." ? [`unstaged ${path}`] : [])];
	}

	const expectedLines = (diff: Extract<Awaited<ReturnType<FileChanges["diff"]>>, { outcome: "read" }>["diff"]) => {
		if (diff.kind !== "text") throw new Error("a text diff was expected");
		const lines: { kind: DiffLineKind | "hunk"; text: string }[] = [];
		for (const section of diff.sections) {
			for (const header of section.header) lines.push({ kind: "hunk", text: header });
			for (const hunk of section.hunks) {
				lines.push({ kind: "hunk", text: hunk.header });
				for (const line of hunk.lines) lines.push({ kind: line.kind, text: line.text });
			}
		}
		return lines;
	};

	test.skipIf(realTimber === null)("lists the changes as the desktop does, opens each diff as the desktop reads it, and writes nothing", async () => {
		const worktree = await makeWorktree({
			"a.txt": "one\ntwo\nthree\n", "b.txt": "const total = compute(alpha, beta);\n", "gone.txt": "bye\n", "old-name.txt": "keep me\nand me\nand me too\n", "src/keep.txt": "k\n",
		});
		writeFileSync(join(worktree, "a.txt"), "one\nTWO changed\nthree\n");
		git(worktree, "add", "a.txt");
		writeFileSync(join(worktree, "a.txt"), "one\nTWO changed\nthree\nfour\n");
		writeFileSync(join(worktree, "b.txt"), "const total = compute(alpha, gamma);\n");
		rmSync(join(worktree, "gone.txt"));
		mkdirSync(join(worktree, "src"), { recursive: true });
		git(worktree, "mv", "old-name.txt", "src/new-name.txt");
		mkdirSync(join(worktree, "notes"));
		writeFileSync(join(worktree, "notes", "new.txt"), "fresh\nlines\n");
		writeFileSync(join(worktree, "image.bin"), Buffer.from([0, 1, 2, 0, 255, 0, 3]));
		writeFileSync(join(worktree, "empty.txt"), "");
		writeFileSync(join(worktree, "wide.txt"), `${"w".repeat(400)}\n`);
		writeFileSync(join(worktree, "huge.txt"), `${Array.from({ length: MAX_DIFF_LINES + 10 }, (_, line) => `line ${line}`).join("\n")}\n`);

		const before = [fingerprint(primary), fingerprint(worktree)];
		const request = { repository: primary, worktree, compare: "uncommitted" as const };
		const desktop = await fileChanges.read(request);
		if (desktop.outcome !== "read") throw new Error("the desktop did not read");
		await openChanges(worktree);

		// The same groups, in the same order, with the same files, letters and counts as the desktop's list.
		const groups = groupFileChanges(desktop.files);
		expect(await shownGroups()).toEqual(groups.map(group => ({
			area: group.area,
			label: `${AREA_TITLES[group.area]} · ${group.files.length}`,
			rows: group.files.map(file => ({
				path: file.path,
				letter: KIND_LETTERS[file.kind],
				added: changeCounts(file).added,
				removed: changeCounts(file).removed,
				from: file.previousPath,
			})),
		})));
		expect(groups.map(group => group.area)).toEqual(["staged", "unstaged", "untracked"]);
		expect(await phone!.evaluate(`document.querySelector("[data-label=changed]").textContent`)).toBe(changedLabel(desktop.files.length, false));
		// And the same path and area pairs as git status names, which a reader of ours did not make.
		const shown = (await shownGroups()).flatMap(group => group.rows.map(row => `${group.area} ${row.path}`)).sort();
		expect(shown).toEqual(porcelainPairs(worktree));
		expect(shown).toContain("staged a.txt");
		expect(shown).toContain("unstaged a.txt");
		expect(shown).toContain("staged src/new-name.txt");
		expect(shown).toContain("unstaged gone.txt");
		const renamed = (await shownGroups()).flatMap(group => group.rows).find(row => row.path === "src/new-name.txt")!;
		expect(renamed).toMatchObject({ letter: "R", from: "old-name.txt" });
		// Letters in the desktop's colors: removed in error, modified in modified, untracked in untracked.
		expect(await phone!.evaluate(`(() => {
			const probe = name => { const element = document.createElement("i"); element.style.color = "var(" + name + ")"; document.body.append(element); const value = getComputedStyle(element).color; element.remove(); return value; };
			const letter = path => getComputedStyle(document.querySelector("button[data-file-path='" + path + "'] .file-letter")).color;
			return [letter("gone.txt") === probe("--error"), letter("b.txt") === probe("--modified"), letter("notes/new.txt") === probe("--untracked")];
		})()`)).toEqual([true, true, true]);
		// 52px rows.
		expect(await phone!.evaluate(`Math.round(document.querySelector("button[data-file-path='b.txt']").getBoundingClientRect().height)`)).toBeGreaterThanOrEqual(52);

		// Each text diff is the desktop's, line for line, and the header says Read-only with its counts.
		for (const target of [
			{ area: "staged", path: "a.txt", previousPath: null },
			{ area: "unstaged", path: "a.txt", previousPath: null },
			{ area: "unstaged", path: "b.txt", previousPath: null },
			{ area: "unstaged", path: "gone.txt", previousPath: null },
			{ area: "untracked", path: "notes/new.txt", previousPath: null },
			{ area: "staged", path: "src/new-name.txt", previousPath: "old-name.txt" },
		] as { area: ChangeArea; path: string; previousPath: string | null }[]) {
			await phone!.tap(`button[data-file-area=${target.area}][data-file-path=${JSON.stringify(target.path)}]`);
			await onScreen("diff");
			await phone!.until(`!document.querySelector("[data-screen=diff] .empty")`, "the diff was read");
			const answer = await fileChanges.diff({ ...request, file: target });
			if (answer.outcome !== "read") throw new Error("the desktop did not read the diff");
			expect(await shownDiff()).toEqual(expectedLines(answer.diff));
			const counts = changeCounts(answer.file);
			expect(await phone!.evaluate(`[document.querySelector("[data-screen=diff] h1").textContent, document.querySelector("[data-screen=diff] .row-detail").textContent]`)).toEqual([
				target.path,
				`Read-only${counts.added || counts.removed ? ` · ${[counts.added, counts.removed].filter(Boolean).join(" ")}` : ""}`,
			]);
			await phone!.tap(`button[aria-label="Back to Changes"]`);
			await onScreen("worktree");
			await phone!.until(`document.querySelector("[data-panel=changes] button[data-file-path]")`, "the list was back");
		}

		// Added, removed and context lines carry the tints and markers of the mock, and changed words are marked.
		await phone!.tap(`button[data-file-area=unstaged][data-file-path="b.txt"]`);
		await phone!.until(`document.querySelector("[data-screen=diff] .diff-line")`, "the diff showed");
		expect(await phone!.evaluate(`[...document.querySelectorAll(".diff-line")].map(line => [line.dataset.line, line.querySelector(".diff-marker").textContent, line.querySelector(".diff-word")?.textContent ?? null])`))
			.toEqual([["removed", "− ", "beta"], ["added", "+ ", "gamma"]]);
		expect(await phone!.evaluate(`(() => {
			const color = selector => getComputedStyle(document.querySelector(selector)).backgroundColor;
			const probe = name => { const element = document.createElement("i"); element.style.background = "var(" + name + ")"; document.body.append(element); const value = getComputedStyle(element).backgroundColor; element.remove(); return value; };
			return [color(".diff-line.added") === probe("--diff-added"), color(".diff-line.removed") === probe("--diff-removed"), color(".diff-pane") === probe("--bg-pane"), color(".diff-hunk") === probe("--bg-main")];
		})()`)).toEqual([true, true, true, true]);
		await phone!.tap(`button[aria-label="Back to Changes"]`);

		// Binary, empty, too large.
		const notice = async (area: string, path: string) => {
			await phone!.tap(`button[data-file-area=${area}][data-file-path=${JSON.stringify(path)}]`);
			await phone!.until(`document.querySelector("[data-screen=diff] .diff-pane p") && document.querySelector("[data-screen=diff] .diff-pane p").textContent !== "Reading diff…"`, "a line showed in place of the diff");
			const text = await phone!.evaluate<string>(`document.querySelector("[data-screen=diff] .diff-pane p").textContent`);
			await phone!.tap(`button[aria-label="Back to Changes"]`);
			await onScreen("worktree");
			return text;
		};
		expect(await notice("untracked", "image.bin")).toBe("Binary file, not shown");
		expect(await notice("untracked", "empty.txt")).toBe("Empty file");
		expect(await notice("untracked", "huge.txt")).toBe("Too large to show");

		// A long line scrolls sideways.
		await phone!.tap(`button[data-file-area=untracked][data-file-path="wide.txt"]`);
		await phone!.until(`document.querySelector("[data-screen=diff] .diff-line")`, "the wide diff showed");
		expect(await phone!.evaluate(`(() => {
			const pane = document.querySelector(".diff-pane");
			pane.scrollLeft = 60;
			return [pane.scrollWidth > pane.clientWidth, getComputedStyle(pane).overflowX, pane.scrollLeft > 0, getComputedStyle(document.querySelector(".diff-line")).whiteSpace];
		})()`)).toEqual([true, "auto", true, "pre"]);

		// Reading the list and every diff changed no file, index, or ref.
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
	});

	test.skipIf(realTimber === null)("a file that is no longer changed says so, goes back to the list, and a pull reads the list again", async () => {
		const worktree = await makeWorktree({ "x.txt": "x\n", "y.txt": "y\n" });
		writeFileSync(join(worktree, "x.txt"), "x edited\n");
		await openChanges(worktree);
		expect((await shownGroups()).flatMap(group => group.rows.map(row => row.path))).toEqual(["x.txt"]);

		// The file is put back after the list was read, and before it is tapped.
		git(worktree, "checkout", "--", "x.txt");
		const before = [fingerprint(primary), fingerprint(worktree)];
		await phone!.tap(`button[data-file-path="x.txt"]`);
		await phone!.until(`document.querySelector("[data-screen=diff] [role=status]")?.textContent === "No longer changed"`, "the line showed");
		const shownAt = Date.now();
		await phone!.until(`document.querySelector("[data-panel=changes]")`, "the list came back by itself");
		expect(Date.now() - shownAt).toBeLessThan(NO_LONGER_CHANGED_MS + 5000);
		await phone!.until(`document.querySelector("[data-panel=changes] .empty")?.textContent === "No changes"`, "the list was read again without the file");
		expect(await phone!.evaluate(`document.querySelectorAll("button[data-file-path]").length`)).toBe(0);

		// A new change shows after a pull down.
		writeFileSync(join(worktree, "y.txt"), "y edited\n");
		const afterOwnChange = [fingerprint(primary), fingerprint(worktree)];
		await phone!.pullDown("[data-panel=changes]", 300);
		await phone!.until(`document.querySelector("button[data-file-path='y.txt']")`, "the new change showed after a pull");
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(afterOwnChange);
		expect(before).not.toEqual(afterOwnChange);
	});

	test.skipIf(realTimber === null)("a clean worktree says No changes", async () => {
		const worktree = await makeWorktree({ "clean.txt": "c\n" });
		await openChanges(worktree);
		expect(await phone!.evaluate(`document.querySelector("[data-panel=changes] .empty").textContent`)).toBe("No changes");
		expect(await phone!.evaluate(`document.querySelector("[data-label=changed]")`)).toBeNull();
	});

	test.skipIf(realTimber === null)("a failed list, and a failed diff, show the message", async () => {
		const worktree = await makeWorktree({ "f.txt": "f\n" });
		writeFileSync(join(worktree, "f.txt"), "f edited\n");
		const base = realHandlers();
		await openChanges(worktree, { handlers: { ...base, readFileChanges: async () => ({ outcome: "failed", message: "Git could not read this worktree." }) } });
		expect(await phone!.evaluate(`[document.querySelector("[data-panel=changes] [role=alert]").textContent, document.querySelector("[data-panel=changes] .repository-problem") !== null]`))
			.toEqual(["Git could not read this worktree.", true]);
		await phone!.close();

		await openChanges(worktree, { handlers: { ...base, readFileDiff: async () => ({ outcome: "failed", message: "Git stopped answering." }) } });
		await phone!.tap(`button[data-file-path="f.txt"]`);
		await phone!.until(`document.querySelector("[data-screen=diff] [role=alert]")`, "the message showed");
		expect(await phone!.evaluate(`document.querySelector("[data-screen=diff] [role=alert]").textContent`)).toBe("Git stopped answering.");
	});

	test.skipIf(realTimber === null)("a merge conflict shows first, as Merge conflicts with !, and its diff opens", async () => {
		const worktree = await makeWorktree({ "clash.txt": "one\ntwo\nthree\n", "calm.txt": "calm\n" });
		git(worktree, "branch", "other");
		writeFileSync(join(worktree, "clash.txt"), "one\nours\nthree\n");
		git(worktree, "commit", "-q", "-am", "ours");
		git(worktree, "checkout", "-q", "other");
		writeFileSync(join(worktree, "clash.txt"), "one\ntheirs\nthree\n");
		git(worktree, "commit", "-q", "-am", "theirs");
		git(worktree, "checkout", "-q", `changes/${made}`);
		// The merge stops on the conflict, which is how git says it, so its failure is the point.
		expect(() => git(worktree, "merge", "other")).toThrow();
		writeFileSync(join(worktree, "calm.txt"), "calm edited\n");
		const before = [fingerprint(primary), fingerprint(worktree)];
		await openChanges(worktree);
		const groups = await shownGroups();
		expect(groups[0]).toMatchObject({ area: "conflicted", label: areaLabel("Merge conflicts", 1) });
		expect(groups[0]!.rows.map(row => [row.path, row.letter])).toEqual([["clash.txt", "!"]]);
		expect(groups.map(group => group.area)).toEqual(["conflicted", "unstaged"]);

		await phone!.tap(`button[data-file-path="clash.txt"]`);
		await onScreen("diff");
		await phone!.until(`document.querySelector("[data-screen=diff] .diff-line, [data-screen=diff] [role=alert], [data-screen=diff] .diff-pane p:not(.empty)")`, "the conflict's diff showed");
		expect(await phone!.evaluate(`document.querySelector("[data-screen=diff] .diff-pane").textContent`)).toContain("ours");
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
	});

	test.skipIf(realTimber === null)("a failed refresh keeps the list on screen and shows the problem above it", async () => {
		const worktree = await makeWorktree({ "k.txt": "k\n" });
		writeFileSync(join(worktree, "k.txt"), "k edited\n");
		const base = realHandlers();
		let reads = 0;
		await openChanges(worktree, {
			handlers: {
				...base,
				readFileChanges: async request => {
					reads += 1;
					if (reads > 1) throw new Error("Git went away.");
					return base.readFileChanges(request);
				},
			},
		});
		expect(await phone!.evaluate(`document.querySelectorAll("button[data-file-path]").length`)).toBe(1);
		await phone!.pullDown("[data-panel=changes]", 300);
		await phone!.until(`document.querySelector("[data-panel=changes] [role=alert]")`, "the problem showed");
		expect(await phone!.evaluate(`[document.querySelector("[data-panel=changes] [role=alert]").textContent, document.querySelectorAll("button[data-file-path='k.txt']").length]`))
			.toEqual(["Git went away.", 1]);
	});

	test.skipIf(realTimber === null)("a diff read that is rejected shows the error", async () => {
		const worktree = await makeWorktree({ "d.txt": "d\n" });
		writeFileSync(join(worktree, "d.txt"), "d edited\n");
		const base = realHandlers();
		await openChanges(worktree, { handlers: { ...base, readFileDiff: async () => { throw new Error("The diff could not be read."); } } });
		await phone!.tap(`button[data-file-path="d.txt"]`);
		await phone!.until(`document.querySelector("[data-screen=diff] [role=alert]")`, "the error showed");
		expect(await phone!.evaluate(`document.querySelector("[data-screen=diff] [role=alert]").textContent`)).toBe("The diff could not be read.");
	});

	test.skipIf(realTimber === null)("a list cut at the limit says how many are listed, and the note", async () => {
		const worktree = await makeWorktree({ "base.txt": "b\n" });
		for (let folder = 0; folder < 51; folder += 1) {
			mkdirSync(join(worktree, `many${folder}`));
			for (let file = 0; file < 100; file += 1) writeFileSync(join(worktree, `many${folder}`, `f${file}.txt`), "x\n");
		}
		const before = [fingerprint(primary), fingerprint(worktree)];
		await openChanges(worktree);
		expect(await phone!.evaluate(`[document.querySelector("[data-label=changed]").textContent, document.querySelectorAll("button[data-file-path]").length, document.querySelector("[data-panel=changes] .note").textContent]`))
			.toEqual([changedLabel(MAX_LISTED_FILES, true), MAX_LISTED_FILES, MORE_CHANGED_NOTE]);
		expect(changedLabel(MAX_LISTED_FILES, true)).toBe("Changed · 5,000+");
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
	});

	test("Timber Light: System follows the phone as it changes, the sun button steps through System, Light, and Dark, and the choice is remembered", async () => {
		const worktree = { ...sampleWorktree, sync: { kind: "tracking", upstream: "origin/main", remote: "origin", upstreamRef: "refs/remotes/origin/main", ahead: 1, behind: 2 } } as Worktree;
		const sample: Repository = { path: "/work/sample", name: "sample", available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: [worktree] };
		const { link, origin } = startBridge({ handlers: { listRepositories: async () => [sample], listTerminals: async () => [], ...otherReads } });
		await pairWith(link());
		await phone!.colorScheme("light");
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the worktree showed");
		const looks = () => phone!.evaluate<{ app: string; header: string; row: string; meta: string; label: string; scheme: string }>(`(() => {
			const header = document.querySelector(".header");
			return {
				app: getComputedStyle(document.body).backgroundColor,
				header: getComputedStyle(header).backgroundColor,
				row: getComputedStyle(document.querySelector(".row")).backgroundColor,
				meta: document.querySelector("meta[name=theme-color]").content,
				label: document.querySelector("button.appearance").getAttribute("aria-label"),
				scheme: getComputedStyle(document.documentElement).colorScheme,
			};
		})()`);
		const light = { app: "rgb(244, 244, 245)", header: "rgb(255, 255, 255)", row: "rgb(255, 255, 255)", meta: "#ffffff", scheme: "light" };
		const dark = { app: "rgb(14, 14, 16)", header: "rgb(14, 14, 16)", row: "rgb(14, 14, 16)", meta: "#0e0e10", scheme: "dark" };

		// System, the first time: the phone's setting, followed the moment it changes, with no reload.
		await phone!.evaluate(`window.notReloaded = true`);
		await phone!.until(`document.querySelector("meta[name=theme-color]").content === "#ffffff"`, "the page went light");
		expect(await looks()).toEqual({ ...light, label: "Theme: System" });
		await phone!.colorScheme("dark");
		await phone!.until(`document.querySelector("meta[name=theme-color]").content === "#0e0e10"`, "the page followed the phone to dark");
		expect(await looks()).toEqual({ ...dark, label: "Theme: System" });
		expect(await phone!.evaluate(`window.notReloaded`)).toBe(true);

		// The sun button: an 18px sun in a 44px button, in the header beside the connection, which keeps the header's height.
		expect(await phone!.evaluate(`(() => {
			const button = document.querySelector(".header button.appearance").getBoundingClientRect();
			const sun = document.querySelector("button.appearance svg").getBoundingClientRect();
			return [button.width, button.height, sun.width, sun.height, document.querySelector("button.appearance").nextElementSibling.dataset.connection];
		})()`)).toEqual([44, 44, 18, 18, "connected"]);
		const headerHeight = await phone!.evaluate<number>(`document.querySelector(".header").getBoundingClientRect().height`);
		expect(await phone!.evaluate<number>(`(() => {
			const button = document.querySelector("button.appearance");
			button.style.display = "none";
			const height = document.querySelector(".header").getBoundingClientRect().height;
			button.style.display = "";
			return height;
		})()`)).toBe(headerHeight);

		// Light, under a dark phone, and remembered across a reload.
		await phone!.tap("button.appearance");
		await phone!.until(`document.querySelector("button.appearance").getAttribute("aria-label") === "Theme: Light"`, "Light was chosen");
		expect(await looks()).toEqual({ ...light, label: "Theme: Light" });
		expect(await phone!.evaluate(`localStorage.getItem("timber-phone-appearance")`)).toBe("light");
		await phone!.open(`${origin}/`);
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the workspace showed again");
		expect(await looks()).toEqual({ ...light, label: "Theme: Light" });

		// Dark, under a light phone.
		await phone!.colorScheme("light");
		await phone!.tap("button.appearance");
		await phone!.until(`document.querySelector("button.appearance").getAttribute("aria-label") === "Theme: Dark"`, "Dark was chosen");
		expect(await looks()).toEqual({ ...dark, label: "Theme: Dark" });
		await phone!.open(`${origin}/`);
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the workspace showed again");
		expect(await looks()).toEqual({ ...dark, label: "Theme: Dark" });

		// And back to System, which is the phone's light again.
		await phone!.tap("button.appearance");
		await phone!.until(`document.querySelector("button.appearance").getAttribute("aria-label") === "Theme: System"`, "System was chosen");
		expect(await looks()).toEqual({ ...light, label: "Theme: System" });
		expect(await phone!.evaluate(`localStorage.getItem("timber-phone-appearance")`)).toBe("system");

		// The other screens are in the same theme: the Worktree header and tabs on the surface too, and Welcome on bgApp.
		await phone!.tap("button[data-worktree]");
		await onScreen("worktree");
		expect(await phone!.evaluate(`[".header", ".tabs"].map(part => getComputedStyle(document.querySelector(part)).backgroundColor)`)).toEqual([light.header, light.header]);
		await phone!.tap(`button[aria-label="Back to Workspace"]`);
		await onScreen("workspace");
		await phone!.tap(".footer button");
		await onScreen("welcome");
		expect(await phone!.evaluate(`[getComputedStyle(document.querySelector(".welcome")).backgroundColor, getComputedStyle(document.querySelector("input")).backgroundColor, getComputedStyle(document.querySelector(".button-main")).color]`))
			.toEqual([light.app, "rgb(255, 255, 255)", "rgb(255, 255, 255)"]);
		// Welcome has no header, so the status bar takes its bgApp.
		await phone!.until(`document.querySelector("meta[name=theme-color]").content === "#f4f4f5"`, "the status bar took Welcome's color");
		// Confirm, with no header either: the card white over bgApp, and the status bar on bgApp.
		await phone!.open(link());
		await onScreen("confirm");
		expect(await phone!.evaluate(`[".confirm", ".confirm-card"].map(part => getComputedStyle(document.querySelector(part)).backgroundColor)`)).toEqual([light.app, "rgb(255, 255, 255)"]);
		expect(await phone!.evaluate(`document.querySelector("meta[name=theme-color]").content`)).toBe("#f4f4f5");
	});

	test("each agent session shows its agent's mark as the desktop draws it, and shells and unknown agents keep their icons", async () => {
		const worktree = sampleWorktree;
		const sample: Repository = { path: "/work/sample", name: "sample", available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: [worktree] };
		const base = { repository: "/work/sample", worktree: "w1", path: "/work/sample", command: "", state: { kind: "running" }, status: null, children: [] };
		const sessions = [
			...AGENTS.map(agent => ({ ...base, id: agent.id, kind: "agent", name: agent.name, shell: `/usr/local/bin/${agent.executables[0]}` })),
			{ ...base, id: "prober", kind: "agent", name: "Prober", shell: "/usr/bin/bun" },
			{ ...base, id: "zsh", kind: "terminal", name: "zsh", shell: "/usr/bin/zsh" },
		] as TerminalSession[];
		const { link } = startBridge({ handlers: { listRepositories: async () => [sample], listTerminals: async () => sessions, ...otherReads } });
		await pairWith(link());
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the worktree showed");
		await phone!.tap("button[data-worktree]");
		await onScreen("worktree");
		const icons = await phone!.evaluate<Record<string, { className: string; viewBox: string; paths: string[]; size: number[]; color: string }>>(`Object.fromEntries([...document.querySelectorAll("[data-session]")].map(row => {
			const svg = row.querySelector("svg");
			return [row.dataset.session, {
				className: svg.getAttribute("class"),
				viewBox: svg.getAttribute("viewBox") ?? "",
				paths: [...svg.querySelectorAll("path")].map(path => path.getAttribute("d")),
				size: [svg.getBoundingClientRect().width, svg.getBoundingClientRect().height],
				color: getComputedStyle(svg).color,
			}];
		}))`);
		const text = await phone!.evaluate<string>(`getComputedStyle(document.querySelector(".row-name")).color`);
		for (const agent of AGENTS) {
			expect(icons[agent.id]).toEqual({
				className: `agent-icon agent-icon-${agent.id}`, viewBox: agent.mark.viewBox, paths: agent.mark.paths.map(path => path.d), size: [20, 20], color: text,
			});
		}
		expect(icons.prober!.className).toBe("unbranded-agent-icon");
		expect(icons.zsh!.className).toBe("shell-icon");
	});
});
