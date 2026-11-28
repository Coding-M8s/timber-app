import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import type { PseudoTerminal, StartPseudoTerminal } from "../src/bun/pseudo-terminal";
import { createRecentListings } from "../src/bun/recent-listings";
import { type RepositoryList, createRepositoryList } from "../src/bun/repository-list";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import type { Repository } from "../src/shared/model";
import { serializeSettings } from "../src/shared/settings";
import { BUSY_REASON, REFUSED_REASON, STALE_REASON } from "../src/phone/App";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, isolatedEnvironment, makeRepository, realTimber } from "./support/timber";

/*
 * The Goal of issue 449, end to end: the phone page built as it ships, served by the real bridge on 127.0.0.1, over
 * the main process's own chain (the installed Timber reading a real temporary repository through the repository
 * list, and the terminal sessions with a stand-in pseudo terminal), opened in headless Chrome at a phone's size, with
 * touch, a phone's user agent, and no crypto.subtle or crypto.randomUUID. It never skips for want of Chrome: a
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
afterEach(async () => {
	await phone?.close();
	phone = null;
	for (const bridge of bridges.splice(0)) bridge.stop();
});

/** The bridge as the main process starts it, on 127.0.0.1 as TIMBER_PHONE_HOST=127.0.0.1 makes it. Answers the link it printed. */
function startBridge(options: { handlers?: PhoneHandlers; build?: string; port?: number; token?: string } = {}) {
	const logged: string[] = [];
	const bridge = startPhoneBridge({
		host: "127.0.0.1",
		port: options.port ?? 0,
		pageFolder,
		handlers: options.handlers ?? { listRepositories: () => repositories.list(), listTerminals: async () => terminals.list() },
		log: text => logged.push(text),
		...(options.build === undefined ? {} : { build: options.build }),
		...(options.token === undefined ? {} : { token: options.token }),
	});
	bridges.push(bridge);
	expect(logged).toHaveLength(1);
	const link = /http:\/\/\S+/.exec(logged[0]!)![0];
	expect(link).toBe(bridge.url);
	const url = new URL(link);
	return { bridge, link, origin: url.origin, port: Number(url.port), token: url.hash.slice(1) };
}

interface ShownRow { id: string; name: string; branch: string; ahead: string; behind: string }

const shownRows = () => phone!.evaluate<ShownRow[]>(`[...document.querySelectorAll("[data-screen=workspace] button[data-worktree]")].map(row => ({
	id: row.dataset.worktree,
	name: row.querySelector(".row-name").textContent,
	branch: row.querySelector(".row-detail").textContent,
	ahead: row.querySelector(".ahead")?.textContent ?? "",
	behind: row.querySelector(".behind")?.textContent ?? "",
}))`);

const onScreen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const connectionShown = () => phone!.evaluate<string>(`document.querySelector("[data-connection]").textContent`);
const reasonShown = () => phone!.evaluate<string | null>(`document.querySelector("#pairing-reason")?.textContent ?? null`);

/*
 * Where the installed Timber is, as on the Linux runners, the Goal's test must run, not skip: Chrome must be found. The
 * Windows runner has neither, so there the tests that need a browser are skipped, as the other browser tests are.
 */
test.skipIf(realTimber === null)("runs in a browser where Timber is installed: Chrome is found", () => {
	expect(browserPath).not.toBeNull();
});

describe.skipIf(browserPath === null)("the phone page", () => {

	test.skipIf(realTimber === null)("opens the printed link at phone size, shows the workspace and a worktree's sessions as the desktop lists them, and reads nothing it changes", async () => {
		const before = fingerprint(primary);
		const { link, origin } = startBridge();
		expect(link.startsWith("http://127.0.0.1:")).toBe(true);
		phone = await openPhonePage(link);

		// A phone, on a plain http page with no crypto.subtle and no crypto.randomUUID.
		expect(await phone.evaluate(`[innerWidth, innerHeight, navigator.maxTouchPoints > 0, navigator.userAgent.includes("iPhone"), location.protocol]`))
			.toEqual([390, 844, true, true, "http:"]);
		expect(await phone.evaluate(`[typeof crypto.subtle, typeof crypto.randomUUID, typeof crypto.getRandomValues]`)).toEqual(["undefined", "undefined", "function"]);

		// The link pairs at once: Workspace, the token saved and gone from the address bar.
		await onScreen("workspace");
		await phone.until(`document.querySelector("button[data-worktree]")`, "the worktrees showed");
		expect(await phone.evaluate(`location.href`)).toBe(`${origin}/`);
		expect(await phone.evaluate(`localStorage.getItem("timber-phone-token")`)).toBe(new URL(link).hash.slice(1));
		expect(await connectionShown()).toBe("Connected");

		// The same repositories and worktrees, in the same order, as listRepositories answers.
		const listed = await repositories.list();
		expect(listed.map(repository => repository.name)).toEqual(["sample"]);
		expect(await phone.evaluate(`[...document.querySelectorAll(".repository-name")].map(label => label.textContent)`)).toEqual(["sample"]);
		const rows = await shownRows();
		expect(rows.map(row => row.id)).toEqual(listed[0]!.worktrees.map(worktree => worktree.id));
		const byName = Object.fromEntries(rows.map(row => [row.name, row]));
		expect(Object.keys(byName).sort()).toEqual(["feat-x", "look", "sample"]);
		expect(byName.sample).toMatchObject({ branch: "main", ahead: "", behind: "" });
		expect(byName["feat-x"]).toMatchObject({ branch: "feat/x", ahead: "↑2", behind: "↓1" });
		expect(byName.look).toMatchObject({ branch: "detached", ahead: "", behind: "" });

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
			id: session.id, name: session.name, kind: session.kind === "agent" ? "Agent" : "Shell",
		})));
		expect(shownSessions.map(session => session.kind).sort()).toEqual(["Agent", "Shell"]);
		expect(await phone.evaluate(`[...document.querySelectorAll("[role=tab]")].map(tab => [tab.textContent, tab.disabled])`)).toEqual([["Sessions", false], ["Changes", true], ["Actions", true]]);
		expect(await phone.evaluate(`document.querySelector(".note").textContent`)).toBe("Opening a session is not available yet.");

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
		await phone.until(`[...document.querySelectorAll(".row-name")].some(name => name.textContent === "feat-y")`, "the new worktree showed after a pull");

		// Disconnect forgets the token and goes back to Pair.
		await phone.tap(`.footer button`);
		await onScreen("pair");
		expect(await phone.evaluate(`localStorage.getItem("timber-phone-token")`)).toBeNull();
		expect(await phone.evaluate(`document.querySelector(".status").textContent`)).toBe("Not connected");
	});

	test("with no saved token it shows Pair, and a bad link, a refused token, and an unreachable desktop each say why", async () => {
		const { origin, token } = startBridge({ handlers: { listRepositories: async () => [], listTerminals: async () => [] } });
		phone = await openPhonePage(`${origin}/`);
		await onScreen("pair");
		expect(await phone.evaluate(`[document.querySelector("h1").textContent, document.querySelector(".pair-title p").textContent, document.querySelector("input").placeholder]`))
			.toEqual(["Pair with Timber", "Same Wi-Fi as your desktop", "http://…:7420/#…"]);
		expect(await connectionShown()).toBe("Not connected");

		// A link cut short.
		await phone.open(`${origin}/#short`);
		await onScreen("pair");
		await phone.until(`document.querySelector("#pairing-reason")`, "the reason showed");
		expect(await reasonShown()).toBe("This pairing code is cut short or is not one Timber made. Copy the whole link again.");
		expect(await phone.evaluate(`location.hash`)).toBe("");

		// An old link, whose token this desktop refuses.
		await phone.open(`${origin}/#${"A".repeat(43)}`);
		await phone.until(`document.querySelector("#pairing-reason")?.textContent === ${JSON.stringify(REFUSED_REASON)}`, "the refusal showed");
		expect(await phone.evaluate(`localStorage.getItem("timber-phone-token")`)).toBeNull();

		// Pasted: something that is not a link, then a desktop that is not there.
		await phone.tap("input");
		await phone.type("pair me");
		await phone.tap("button[type=submit]");
		await phone.until(`document.querySelector("#pairing-reason")?.textContent.startsWith("Paste the whole link")`, "the bad paste was refused");
		const gone = startBridge({ handlers: { listRepositories: async () => [], listTerminals: async () => [] } });
		gone.bridge.stop();
		await phone.evaluate(`(() => { const input = document.querySelector("input"); input.select(); })()`);
		await phone.type(gone.link);
		await phone.tap("button[type=submit]");
		await phone.until(`document.querySelector("#pairing-reason")?.textContent.startsWith("Could not reach Timber at 127.0.0.1:${gone.port}")`, "the unreachable desktop was named");

		// And a pasted good link pairs.
		await phone.evaluate(`document.querySelector("input").select()`);
		await phone.type(`${origin}/#${token}`);
		await phone.tap("button[type=submit]");
		await onScreen("workspace");
		await phone.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the empty workspace showed");
	});

	test("a repository that failed to list shows its reason in its place", async () => {
		const failed: Repository = { path: "/work/broken", name: "broken", available: true, failure: "timber ls failed: not a Timber repository", setup: "unknown", fallbackBase: null, worktrees: [] };
		const missing: Repository = { ...failed, path: "/work/missing", name: "missing", available: false, failure: null };
		const { link } = startBridge({ handlers: { listRepositories: async () => [failed, missing], listTerminals: async () => [] } });
		phone = await openPhonePage(link);
		await phone.until(`document.querySelectorAll("section[data-repository] .repository-problem").length === 2`, "both problems showed");
		expect(await phone.evaluate(`[...document.querySelectorAll("section[data-repository] .repository-problem")].map(problem => problem.textContent)`))
			.toEqual(["timber ls failed: not a Timber repository", "The folder is missing, or Git no longer reads it as a repository."]);
	});

	test("a page of another build reloads itself once after hello, and says so if it is still old", async () => {
		const { link } = startBridge({ build: "a-newer-desktop", handlers: { listRepositories: async () => [], listTerminals: async () => [] } });
		phone = await openPhonePage(link);
		await phone.until(`document.querySelector("#pairing-reason")?.textContent === ${JSON.stringify(STALE_REASON)}`, "the page said it is old");
		expect(await phone.evaluate(`performance.getEntriesByType("navigation")[0].type`)).toBe("reload");
		expect(await phone.evaluate(`sessionStorage.getItem("timber-phone-reloaded-for")`)).toBe("a-newer-desktop");
	});

	test("when the desktop goes, every screen says Not connected, and the page connects again when it comes back to the front", async () => {
		let reads = 0;
		const handlers: PhoneHandlers = { listRepositories: async () => (reads += 1, []), listTerminals: async () => [] };
		const first = startBridge({ handlers });
		phone = await openPhonePage(first.link);
		await phone.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the workspace showed");
		expect(await connectionShown()).toBe("Connected");

		// The socket closes, as when the phone locks.
		first.bridge.stop();
		await phone.until(`document.querySelector("[data-connection]").textContent === "Not connected"`, "the page said it lost the desktop");
		expect(await phone.evaluate(`document.querySelector("[data-screen]").dataset.screen`)).toBe("workspace");

		// The desktop is there again, and the phone comes back to the front.
		startBridge({ handlers, port: first.port, token: first.token });
		const readsBefore = reads;
		await phone.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await phone.until(`document.querySelector("[data-connection]").textContent === "Connected"`, "the page connected again");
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
		};
		const { link } = startBridge({ handlers });
		phone = await openPhonePage(link);
		await phone.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the workspace showed");
		// Count the sockets the page opens from now on.
		await phone.evaluate(`(() => {
			window.socketsOpened = 0;
			const Real = WebSocket;
			window.WebSocket = class extends Real { constructor(...args) { super(...args); window.socketsOpened += 1; } };
		})()`);

		const before = reads;
		await phone.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		for (let round = 0; round < 100 && reads === before; round += 1) await Bun.sleep(20);
		expect(reads).toBe(before + 1);
		expect(await phone.evaluate(`window.socketsOpened`)).toBe(0);

		hang = true;
		const stuck = reads;
		await phone.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await phone.until(`window.socketsOpened === 1`, "the page connected again after the quick read got no answer");
		for (let round = 0; round < 100 && reads === stuck; round += 1) await Bun.sleep(20);
		expect(reads).toBeGreaterThan(stuck);
	});

	test("a pasted link to another desktop opens that desktop's page, and saves nothing here", async () => {
		const empty: PhoneHandlers = { listRepositories: async () => [], listTerminals: async () => [] };
		const here = startBridge({ handlers: empty });
		const there = startBridge({ handlers: empty });
		phone = await openPhonePage(`${here.origin}/`);
		await onScreen("pair");
		await phone.tap("input");
		await phone.type(there.link);
		await phone.tap("button[type=submit]");
		await phone.until(`location.origin === ${JSON.stringify(there.origin)} && document.querySelector(".empty")?.textContent === "No repositories"`, "the other desktop's page paired");
		expect(await phone.evaluate(`localStorage.getItem("timber-phone-token")`)).toBe(there.token);
		await phone.open(`${here.origin}/`);
		await onScreen("pair");
		expect(await phone.evaluate(`localStorage.getItem("timber-phone-token")`)).toBeNull();
	});

	test("a desktop busy with other sockets says so, not that it cannot be reached", async () => {
		const { link, origin } = startBridge({ handlers: { listRepositories: async () => [], listTerminals: async () => [] } });
		const waiting = await Promise.all([1, 2, 3, 4].map(() => new Promise<WebSocket>(opened => {
			const socket = new WebSocket(`${origin.replace("http", "ws")}/ws`);
			socket.addEventListener("open", () => opened(socket), { once: true });
		})));
		try {
			phone = await openPhonePage(link);
			await phone.until(`document.querySelector(".repository-problem")?.textContent === ${JSON.stringify(BUSY_REASON)}`, "the busy desktop was named");
		} finally {
			for (const socket of waiting) socket.close();
		}
	});
});
