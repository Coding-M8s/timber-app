import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import type { PseudoTerminal, StartPseudoTerminal } from "../src/bun/pseudo-terminal";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import type { Repository, Worktree } from "../src/shared/model";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { quietTable } from "./support/phone-page";
import { phonePageFolder } from "./support/phone-page-build";

/*
 * Issue 812 end to end: tapping links in the phone's terminal, with real touches in headless Chrome, over the real
 * bridge and the main process's terminal sessions with a stand-in pseudo terminal. A page opened in a new tab is seen
 * by a small server it asks for, so a tab the browser blocked fails the test.
 */

setDefaultTimeout(90_000);

let root: string;
let pageFolder: string;
let repository: Repository;
let terminals: TerminalSessions;
let agentId: string;
let print: (text: string) => void = () => {};
const typed: string[] = [];

const standInTerminal: StartPseudoTerminal = options => {
	let ended: { exitCode: number | null; signal: string | null } | null = null;
	let finish = () => {};
	const exited = new Promise<void>(done => {
		finish = done;
	});
	print = text => options.data(text);
	const end = () => {
		ended ??= { exitCode: 0, signal: null };
		finish();
	};
	const terminal: PseudoTerminal = {
		pid: 0, ended: () => ended, exited, drained: exited,
		write: data => void typed.push(data),
		resize: () => {},
		close: end, kill: end,
	};
	return terminal;
};

let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-links-")));
	pageFolder = await phonePageFolder();
	const primary = join(root, "sample");
	const linked = join(root, "sample-worktrees", "feat-x");
	mkdirSync(primary, { recursive: true });
	mkdirSync(linked, { recursive: true });
	const worktree = (path: string, branch: string, primary: boolean): Worktree => ({
		id: `id:${path}`, path, canonicalPath: path, branch, head: "abc", primary, detached: false, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	});
	repository = { path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [worktree(primary, "main", true), worktree(linked, "feat/x", false)] };
	terminals = createTerminalSessions({
		findRepository: async path => path === primary ? repository : null,
		agents: async () => [{ name: "Prober", command: "bun" }],
		onOutput: () => {},
		onPart: part => bridge?.output(part),
		onChange: change => bridge?.send("terminalChanged", change),
		environment: { ...process.env },
		startTerminal: standInTerminal,
		closeMilliseconds: 100,
		undrawnLimit: 1,
		flushMilliseconds: 5,
	});
	const opened = await terminals.open({ repository: primary, worktree: linked, cols: 100, rows: 30, agent: "Prober" });
	if (opened.outcome !== "opened") throw new Error(`The agent did not open: ${opened.outcome}`);
	agentId = opened.session.id;
});

/** The addresses new tabs asked for. */
const visits: string[] = [];
let site: Bun.Server<undefined>;

beforeAll(() => {
	site = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch(request) {
			const { pathname, search } = new URL(request.url);
			if (pathname !== "/favicon.ico") visits.push(`${request.headers.get("host")}${pathname}${search}`);
			return new Response("<title>opened</title>", { headers: { "content-type": "text/html" } });
		},
	});
});

afterAll(() => {
	site?.stop(true);
	terminals?.killAll();
	rmSync(root, { recursive: true, force: true });
});

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
});

let stores = 0;
function startBridge() {
	mkdirSync(join(root, `store-${stores += 1}`));
	const pairing = createPhonePairing({ file: join(root, `store-${stores}`, "phone.json"), desktopName: "Test desktop" });
	bridge = startPhoneBridge({
		host: "127.0.0.1",
		port: 0,
		pageFolder,
		handlers: quietTable({
			shown: { list: async () => [repository], reload: async () => repository },
			repositories: { includes: async path => path === repository.path },
			// The sessions' own list, reads, typing, opening, and closing; what starts an agent stays the quiet one.
			terminals: { list: () => terminals.list(), read: id => terminals.read(id), write: (id, data) => terminals.write(id, data), open: request => terminals.open(request), close: id => terminals.close(id) },
		}),
		terminals: {
			redraw: id => terminals.redraw(id), snapshot: id => terminals.read(id), size: id => terminals.size(id), unsupported: terminals.unsupported(),
		},
		log: () => {},
		pairing,
	});
	return { port: bridge.port, link: bridge.newOffer().link };
}

const onScreen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const showing = (text: string) => phone!.until(`(document.querySelector(".xterm-rows")?.textContent ?? "").includes(${JSON.stringify(text)})`, `the terminal showed ${text}`);

/** Open the terminal of the agent: pair from the link (named, over plain http), the worktree, the session. */
async function openTerminal(options: { before?: string; flags?: string[] } = {}, named?: string): Promise<void> {
	let { link } = startBridge();
	if (named !== undefined) {
		const payload = JSON.parse(Buffer.from(link.split("#")[1]!, "base64url").toString("utf8"));
		const host = `${named}:${bridge!.port}`;
		link = `http://${host}/#${Buffer.from(JSON.stringify({ ...payload, endpoint: host })).toString("base64url")}`;
	}
	phone = await openPhonePage(link, { ...(options.before === undefined ? {} : { before: options.before }), ...(options.flags === undefined ? {} : { flags: options.flags }) });
	await onScreen("confirm");
	await phone.tap(".button-main");
	await onScreen("workspace");
	const row = `button[data-path="${repository.worktrees[1]!.path}"]`;
	await phone.until(`document.querySelector(${JSON.stringify(row)})`, "the worktrees showed");
	await phone.tap(row);
	await onScreen("worktree");
	await phone.until(`document.querySelector("[data-session]")`, "the sessions showed");
	await phone.tap(`[data-session="${agentId}"]`);
	await onScreen("terminal");
	await phone.until(`!document.querySelector(".stop").disabled`, "the keys turned on once the session was followed");
}

interface Point { x: number; y: number }

/** The middle of the character `offset` into the last row of xterm's screen that holds `word`, in the page's pixels. */
async function charAt(word: string, offset = 0): Promise<Point> {
	const point = await phone!.evaluate<Point | null>(`(() => {
		const rows = [...document.querySelectorAll(".xterm-rows > div")].filter(row => (row.textContent ?? "").includes(${JSON.stringify(word)}));
		const row = rows[rows.length - 1];
		if (!row) return null;
		const index = (row.textContent ?? "").indexOf(${JSON.stringify(word)}) + ${offset};
		const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
		let seen = 0;
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const length = node.textContent.length;
			if (index < seen + length) {
				const range = document.createRange();
				range.setStart(node, index - seen);
				range.setEnd(node, index - seen + 1);
				const box = range.getBoundingClientRect();
				return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
			}
			seen += length;
		}
		return null;
	})()`);
	if (point === null) throw new Error(`${word} is not on the screen`);
	return point;
}

const handlesShown = () => phone!.until(`document.querySelectorAll(".select-handle:not([hidden])").length === 2`, "the two handles showed");
const noSelection = () => phone!.until(`!document.querySelector(".selection-bar") && document.querySelectorAll(".select-handle:not([hidden])").length === 0`, "the selection ended");

/** A long press on a point, held until the handles show. The finger stays down. */
async function holdOn(point: Point): Promise<void> {
	await phone!.finger.down(point);
	await handlesShown();
}

const lines = (...text: string[]) => `\x1bc${text.join("\r\n")}\r\n`;
const address = (path: string, host = "127.0.0.1") => `http://${host}:${site.port}/${path}`;

async function tapAt(point: Point): Promise<void> {
	await phone!.finger.down(point);
	await phone!.finger.up();
}

/** Wait until new tabs asked for exactly these, and a moment more for a second one that must not come. */
async function opened(...wanted: string[]): Promise<void> {
	const deadline = performance.now() + 5000;
	while (visits.length < wanted.length && performance.now() < deadline) await Bun.sleep(20);
	await Bun.sleep(400);
	expect(visits.splice(0)).toEqual(wanted.map(path => `127.0.0.1:${site.port}/${path}`));
	await phone!.comeBack();
}

describe.skipIf(browserPath === null)("tapping links in the phone's terminal", () => {
	test("a web address opens once in a new tab, again on a second tap, types nothing, and leaves the page where it was", async () => {
		print(lines(`see ${address("plain?a=1")}, then`, "", "", "words only"));
		await openTerminal();
		await showing("plain?a=1");
		const sent = typed.length;
		await phone!.evaluate(`document.querySelector("#terminal-typing").focus()`);
		const at = await charAt("plain?a=1", 2);
		await tapAt(at);
		await opened("plain?a=1");
		await tapAt(at);
		await opened("plain?a=1");
		expect(await phone!.evaluate(`document.activeElement.id`)).toBe("terminal-typing");
		await tapAt(await charAt("words only", 2));
		await opened();
		await onScreen("terminal");
		expect(typed.length).toBe(sent);
	});

	// The page as another computer's window shows it is used with a mouse (issue 1649).
	test("a mouse click opens a link, or gives the typing field the keyboard, and a drag does neither", async () => {
		print(lines(`see ${address("mouse")}, then`, "", "", "words only"));
		await openTerminal();
		await showing("/mouse");
		const sent = typed.length;
		await phone!.mouse(await charAt("/mouse", 2));
		await opened("mouse");
		await phone!.evaluate(`document.activeElement?.blur()`);
		const words = await charAt("words only", 2);
		await phone!.mouse(words, { x: words.x + 60, y: words.y });
		expect(await phone!.evaluate(`document.activeElement?.id ?? ""`)).not.toBe("terminal-typing");
		await phone!.mouse(words);
		await phone!.until(`document.activeElement?.id === "terminal-typing"`, "the click gave the field the keyboard");
		await phone!.type("hello");
		const deadline = performance.now() + 5000;
		while (!typed.slice(sent).join("").includes("hello") && performance.now() < deadline) await Bun.sleep(20);
		expect(typed.slice(sent).join("")).toBe("hello");
	});

	test("an address over wrapped rows opens whole from its second row, and a link a program marks shows its own address first", async () => {
		const long = `long/${"a".repeat(90)}/end`;
		print(lines(address(long), "", "", `go \x1b]8;;${address("marked")}\x1b\\the-report\x1b]8;;\x1b\\ now`));
		await openTerminal();
		await showing("the-report");
		await tapAt(await charAt("/end", 2));
		await opened(long);
		await phone!.evaluate(`document.querySelector("#terminal-typing").focus()`);
		await tapAt(await charAt("the-report", 3));
		await phone!.until(`document.querySelector("[data-sheet=link] [data-address=own]")?.textContent === ${JSON.stringify(address("marked"))}`, "the sheet showed the address");
		// The keyboard goes, or it would lie over the buttons.
		expect(await phone!.evaluate(`document.activeElement === document.body`)).toBe(true);
		await opened();
		await phone!.tap(`[data-sheet="link"] [data-action="open"]`);
		await opened("marked");
		// Marked text that is the address itself hides nothing.
		print(`\x1b]8;;${address("itself")}\x1b\\${address("itself")}\x1b]8;;\x1b\\\r\n`);
		await showing("itself");
		await tapAt(await charAt("itself", 2));
		await opened("itself");
	});

	test("a row drawn again between two taps opens what it says now, and what the finger went down on wins over output that moves it", async () => {
		print(lines(address("before")));
		await openTerminal();
		await showing("before");
		const at = await charAt("before", 2);
		await tapAt(at);
		await opened("before");
		print(`\x1b[1;1H\x1b[2K${address("nownow")}`);
		await showing("nownow");
		await phone!.finger.down(at);
		print(`\x1b[1;1H\x1b[2K${address("toolate")}`);
		await showing("toolate");
		await phone!.finger.up();
		await opened("nownow");
	});

	test("a swipe, a finger that drifts, a long press, and a tap that ends a selection open nothing", async () => {
		print(lines(`see ${address("still")}`, "", "", "", "", "alpha bravo"));
		await openTerminal();
		await showing("still");
		const at = await charAt("still", 2);
		await phone!.finger.down(at);
		await phone!.finger.move({ x: at.x, y: at.y + 60 });
		await phone!.finger.up();
		await phone!.finger.down(at);
		await phone!.finger.move({ x: at.x + 30, y: at.y });
		await phone!.finger.move(at);
		// It rests before it lifts, or the pane would glide on (issue 1160).
		await Bun.sleep(200);
		await phone!.finger.up();
		await opened();
		// The gestures scrolled the pane: back to its left edge, and past the moment in which a tap only stops a glide.
		await phone!.evaluate(`document.querySelector(".terminal-pane").scrollLeft = 0`);
		await Bun.sleep(300);
		await holdOn(await charAt("still", 2));
		await phone!.finger.up();
		await handlesShown();
		await phone!.tap(`.selection-bar [data-action="cancel"]`);
		await noSelection();
		await holdOn(await charAt("bravo", 2));
		await phone!.finger.up();
		await tapAt(await charAt("still", 2));
		await noSelection();
		await opened();
		// And with the selection gone the same tap opens it.
		await tapAt(await charAt("still", 2));
		await opened("still");
	});

	test("a tap just beside an address opens it, and one on the next row's middle does not, also sideways and at another text size", async () => {
		print(lines(address("beside"), "words under it"));
		await openTerminal();
		await showing("beside");
		const near = async () => {
			const at = await charAt("beside", 2);
			const row = (await charAt("words under", 2)).y - at.y;
			await tapAt({ x: at.x, y: at.y + row / 2 + 3 });
			await opened("beside");
			await tapAt({ x: at.x, y: at.y + row });
			await opened();
		};
		await near();
		await phone!.tap(".text-size-open");
		for (let press = 0; press < 4; press += 1) await phone!.tap(`[data-text-size="bigger"]`);
		await phone!.tap(".text-size-open");
		await Bun.sleep(300);
		await near();
		await phone!.turn("sideways");
		await Bun.sleep(500);
		await near();
	});

	test("a link opens while output streams and the terminal follows it", async () => {
		print(lines(...Array.from({ length: 60 }, (_, index) => `line ${index}`)));
		await openTerminal();
		await showing("line 59");
		const stream = setInterval(() => print(`${address("stream")}\r\n`), 60);
		try {
			await showing("stream");
			await Bun.sleep(2500);
			await tapAt(await charAt("stream", 2));
		} finally {
			clearInterval(stream);
		}
		await opened("stream");
	});

	test("a tap on a pane the person has just scrolled opens nothing", async () => {
		// A table's row, which is not wrapped, gives the pane something to the side (issue 1220).
		print(lines(`\u2502 ${"wide ".repeat(18)}\u2502`, ...Array.from({ length: 60 }, () => address("glide"))));
		await openTerminal();
		await showing("glide");
		const at = await charAt("glide", 2);
		// The glide itself, which headless Chrome does not do: scrolls that go on until the finger comes down.
		await phone!.evaluate(`window.gliding = setInterval(() => { const pane = document.querySelector(".terminal-pane"); pane.scrollLeft = pane.scrollLeft > 0 ? 0 : 1; }, 16)`);
		await Bun.sleep(300);
		await phone!.finger.down(at);
		await phone!.evaluate(`clearInterval(window.gliding)`);
		await phone!.finger.up();
		await opened();
		await Bun.sleep(200);
		await tapAt(at);
		await opened("glide");
	});

	test("a file path is not a link, and neither is an address that is not a web one", async () => {
		print(lines("open src/app.ts:12 now", "", "", "go \x1b]8;;javascript:alert(1)\x1b\\marked-script\x1b]8;;\x1b\\ now"));
		await openTerminal({ before: `window.opens = []; window.open = (...args) => { window.opens.push(args); return null; };` });
		await showing("marked-script");
		await tapAt(await charAt("src/app.ts", 4));
		await tapAt(await charAt("marked-script", 4));
		await Bun.sleep(300);
		expect(await phone!.evaluate(`window.opens`)).toEqual([]);
		expect(await phone!.evaluate(`!!document.querySelector("[data-sheet]")`)).toBe(false);
	});

	test("on a phone, a localhost address waits in a sheet that offers the desktop's own name, and Open opens that", async () => {
		print(lines(address("dev", "localhost"), "", "", "", "http://app.localhost:3000/x"));
		await openTerminal({ flags: ["--host-resolver-rules=MAP timber.test 127.0.0.1"] }, "timber.test");
		await showing("app.localhost");
		const sheet = () => phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-sheet=link] [data-address]")].map(shown => shown.textContent)`);
		const sheetShown = () => phone!.until(`document.querySelector("[data-sheet=link]")`, "the sheet showed");
		const sheetGone = () => phone!.until(`!document.querySelector("[data-sheet=link]")`, "the sheet closed");
		await tapAt(await charAt("/dev", 2));
		await sheetShown();
		expect(await sheet()).toEqual([address("dev", "localhost"), address("dev", "timber.test")]);
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-sheet=link] button")].every(button => button.getBoundingClientRect().height >= 44)`)).toBe(true);
		await phone!.tap(`[data-sheet="link"] [data-action="cancel"]`);
		await sheetGone();
		await opened();
		await tapAt(await charAt("/dev", 2));
		await sheetShown();
		await phone!.tap(`[data-sheet="link"] [data-action="open"]`);
		await sheetGone();
		const deadline = performance.now() + 5000;
		while (visits.length === 0 && performance.now() < deadline) await Bun.sleep(20);
		expect(visits.splice(0)).toEqual([`timber.test:${site.port}/dev`]);
		await phone!.comeBack();
		// A name under localhost has no other address to offer.
		await tapAt(await charAt("app.localhost", 2));
		await sheetShown();
		expect(await sheet()).toEqual(["http://app.localhost:3000/x"]);
		expect(await phone!.evaluate(`!!document.querySelector("[data-sheet=link] [data-action=open]")`)).toBe(false);
	});
});
