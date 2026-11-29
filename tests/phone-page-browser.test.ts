import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { type PhonePairing, createPhonePairing } from "../src/bun/phone-pairing";
import { otherReads } from "./support/phone";
import type { PseudoTerminal, StartPseudoTerminal } from "../src/bun/pseudo-terminal";
import { createRecentListings } from "../src/bun/recent-listings";
import { type RepositoryList, createRepositoryList } from "../src/bun/repository-list";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import type { Repository } from "../src/shared/model";
import { serializeSettings } from "../src/shared/settings";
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
let stores = 0;
afterEach(async () => {
	await phone?.close();
	phone = null;
	for (const bridge of bridges.splice(0)) bridge.stop();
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
		handlers: options.handlers ?? { listRepositories: () => repositories.list(), listTerminals: async () => terminals.list(), ...otherReads },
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

interface ShownRow { id: string; name: string; tag: string; branch: string; ahead: string; behind: string }

const shownRows = () => phone!.evaluate<ShownRow[]>(`[...document.querySelectorAll("[data-screen=workspace] button[data-worktree]")].map(row => ({
	id: row.dataset.worktree,
	name: row.querySelector(".row-name").textContent,
	tag: row.querySelector(".tag-name").textContent,
	branch: row.querySelector(".branch").textContent,
	ahead: row.querySelector(".ahead")?.textContent ?? "",
	behind: row.querySelector(".behind")?.textContent ?? "",
}))`);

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

		// Cancel goes back to Pair, saves nothing, and the offer is still good.
		await phone.tap(".button-second");
		await onScreen("pair");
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
		expect(Object.keys(byName).sort()).toEqual(["feat-x", "look", "sample"]);
		expect(byName.sample).toMatchObject({ tag: "Work", branch: "main", ahead: "", behind: "" });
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
			// An agent that reported nothing is Running, as on the desktop; a plain shell has no status and says Shell.
			id: session.id, name: session.name, kind: session.kind === "agent" ? "Running" : "Shell",
		})));
		expect(shownSessions.map(session => session.kind).sort()).toEqual(["Running", "Shell"]);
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

		// Reloading the page connects again from the saved desktop, with no link.
		await phone.open(`${origin}/`);
		await phone.until(`document.querySelector("[data-screen=workspace] button[data-worktree]")`, "the worktrees showed after a reload");
		expect(await connectionShown()).toBe("Live");
		expect(pairing.list()).toHaveLength(1);

		// Disconnect forgets the desktop and goes back to Pair.
		await phone.tap(`.footer button`);
		await onScreen("pair");
		expect(await savedDesktop()).toBeNull();
		expect(await connectionShown()).toBe("Not connected");
		expect(await phone.evaluate(`document.querySelector(".status").textContent`)).toBe("Not connected");
	});

	test("a phone removed on the desktop is told at once and forgets the desktop", async () => {
		const { bridge, pairing, link } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		await phone!.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the workspace showed");
		const [id] = [...bridge.connectedIds()];
		expect(id).toBeDefined();
		expect(bridge.revoke(id!)).toBe(true);
		await onScreen("pair");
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
			await second.until(`document.querySelector("[data-screen=pair]")`, "the Pair screen showed");
			expect(await reasonShown()).toBe(USED_REASON);
			expect(await second.evaluate(`localStorage.getItem("timber-phone-desktop")`)).toBeNull();
			expect(bridge.connectedIds().size).toBe(1);
		} finally {
			phone = first;
			await second.close();
		}
	});

	test("with no saved desktop it shows Pair, and a bad link, an unreachable desktop, and a refusal each say why", async () => {
		const { origin, link } = startBridge({ handlers: EMPTY });
		phone = await openPhonePage(`${origin}/`);
		await onScreen("pair");
		expect(await phone.evaluate(`[document.querySelector("h1").textContent, document.querySelector(".pair-title p").textContent, document.querySelector("input").placeholder]`))
			.toEqual(["Pair with Timber", "Same Wi-Fi as your desktop", "http://…:7420/#…"]);
		expect(await phone.evaluate(`document.querySelector(".pair-hint").textContent`)).toBe("Scan the code in Settings, Phone on the desktop with your phone's camera.");
		expect(await connectionShown()).toBe("Not connected");

		// A link cut short.
		await phone.open(`${origin}/#short`);
		await onScreen("pair");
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
		await onScreen("pair");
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
		await onScreen("pair");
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
		await onScreen("pair");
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
		await onScreen("pair");
		await phone.tap("input");
		await phone.type(there.link());
		await phone.tap("button[type=submit]");
		await phone.until(`location.origin === ${JSON.stringify(there.origin)} && document.querySelector("[data-screen=confirm]")`, "the other desktop's page showed Confirm");
		expect(await confirmField("address")).toBe(`127.0.0.1:${there.port}`);
		await phone.tap(".button-main");
		await onScreen("workspace");
		await phone.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the other desktop paired");
		await phone.open(`${here.origin}/`);
		await onScreen("pair");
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
});
