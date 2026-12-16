import { afterAll, beforeAll, beforeEach } from "bun:test";
import { spawn, type ChildProcess, type ChildProcessByStdio } from "node:child_process";
import { mkdtemp, readlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, normalize, resolve } from "node:path";
import type { Readable } from "node:stream";
import { openBrowsers } from "./open-browsers";
import { STILL_FLAGS, holdStill } from "./still";
import { testPages } from "./test-pages";

/**
 * A real browser for the few tests that need one: focus, typing, and pointer
 * drags, which a test without a window cannot act out. It uses the Chrome or
 * Chromium that is installed, over its debugging protocol, so the project
 * needs no browser package. Where there is none, `browserPath` is null and
 * those tests are skipped, as the tests on real repositories are without Timber.
 */
export const browserPath: string | null = (() => {
	const named = process.env.CHROME_BIN;
	if (named) return named;
	for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"]) {
		const found = Bun.which(name);
		if (found) return found;
	}
	return null;
})();

const KEYS: Record<string, { code: string; keyCode: number; text?: string }> = {
	Enter: { code: "Enter", keyCode: 13, text: "\r" },
	Escape: { code: "Escape", keyCode: 27 },
	F3: { code: "F3", keyCode: 114 },
	" ": { code: "Space", keyCode: 32, text: " " },
	ArrowUp: { code: "ArrowUp", keyCode: 38 },
	ArrowDown: { code: "ArrowDown", keyCode: 40 },
	ArrowLeft: { code: "ArrowLeft", keyCode: 37 },
	ArrowRight: { code: "ArrowRight", keyCode: 39 },
	Tab: { code: "Tab", keyCode: 9 },
	Delete: { code: "Delete", keyCode: 46 },
	Backspace: { code: "Backspace", keyCode: 8 },
	C: { code: "KeyC", keyCode: 67 },
	K: { code: "KeyK", keyCode: 75 },
	E: { code: "KeyE", keyCode: 69 },
	F: { code: "KeyF", keyCode: 70 },
	G: { code: "KeyG", keyCode: 71 },
	O: { code: "KeyO", keyCode: 79 },
	P: { code: "KeyP", keyCode: 80 },
	S: { code: "KeyS", keyCode: 83 },
	T: { code: "KeyT", keyCode: 84 },
	Y: { code: "KeyY", keyCode: 89 },
	Z: { code: "KeyZ", keyCode: 90 },
	A: { code: "KeyA", keyCode: 65 },
	B: { code: "KeyB", keyCode: 66 },
	D: { code: "KeyD", keyCode: 68 },
	H: { code: "KeyH", keyCode: 72 },
	I: { code: "KeyI", keyCode: 73 },
	J: { code: "KeyJ", keyCode: 74 },
	L: { code: "KeyL", keyCode: 76 },
	M: { code: "KeyM", keyCode: 77 },
	N: { code: "KeyN", keyCode: 78 },
	Q: { code: "KeyQ", keyCode: 81 },
	R: { code: "KeyR", keyCode: 82 },
	U: { code: "KeyU", keyCode: 85 },
	V: { code: "KeyV", keyCode: 86 },
	W: { code: "KeyW", keyCode: 87 },
	X: { code: "KeyX", keyCode: 88 },
	"0": { code: "Digit0", keyCode: 48 },
	"1": { code: "Digit1", keyCode: 49 },
	"2": { code: "Digit2", keyCode: 50 },
	"3": { code: "Digit3", keyCode: 51 },
	"4": { code: "Digit4", keyCode: 52 },
	"5": { code: "Digit5", keyCode: 53 },
	"6": { code: "Digit6", keyCode: 54 },
	"7": { code: "Digit7", keyCode: 55 },
	"8": { code: "Digit8", keyCode: 56 },
	"9": { code: "Digit9", keyCode: 57 },
	"/": { code: "Slash", keyCode: 191, text: "/" },
	"=": { code: "Equal", keyCode: 187, text: "=" },
	",": { code: "Comma", keyCode: 188, text: "," },
	Home: { code: "Home", keyCode: 36 },
	End: { code: "End", keyCode: 35 },
	F10: { code: "F10", keyCode: 121 },
	F12: { code: "F12", keyCode: 123 },
};

const MODIFIERS = { alt: 1, ctrl: 2, shift: 8, ctrlShift: 10 } as const;

export interface BrowserPage {
	/** Load the test page again, with the app as it starts. */
	reload(): Promise<void>;
	/** Run an expression in the page and answer its value. A promise is waited for. */
	evaluate<Value>(expression: string): Promise<Value>;
	/** The name assistive technology hears for the first element that matches, as the browser works it out. */
	accessibleName(selector: string): Promise<string>;
	/** Wait until an expression is true in the page. Throws with `what` when it never is. */
	until(expression: string, what: string): Promise<void>;
	/** The middle of the first element that matches, scrolled into view first. */
	middle(selector: string): Promise<{ x: number; y: number; top: number; bottom: number }>;
	/** A real click on the first element that matches. */
	click(selector: string): Promise<void>;
	/** Press at one point, move in steps to another, and stop there, still pressed. With `modifier`, the key is held through the drag, as for a Shift+drag. */
	dragTo(from: { x: number; y: number }, to: { x: number; y: number }, modifier?: keyof typeof MODIFIERS): Promise<void>;
	/** Move the pointer, still pressed, in steps to another point. */
	moveTo(to: { x: number; y: number }): Promise<void>;
	/** Let go of the pointer where it is, with `modifier` still held when given. */
	release(modifier?: keyof typeof MODIFIERS): Promise<void>;
	/** Press and release a key, as the keyboard would. */
	press(key: keyof typeof KEYS, modifier?: keyof typeof MODIFIERS): Promise<void>;
	/** Type text into whatever has the keyboard. */
	type(text: string): Promise<void>;
	/** Move the pointer over the first element that matches, without pressing. */
	hover(selector: string): Promise<void>;
	/** Move the pointer to a point of the page, without pressing. */
	pointAt(at: { x: number; y: number }): Promise<void>;
	/** Turn the mouse wheel at a point of the page, the pointer moved there first: a positive `deltaY` scrolls down, and a positive `deltaX` scrolls right. */
	wheelAt(at: { x: number; y: number }, deltaY: number, deltaX?: number): Promise<void>;
	/** A real click at a point of the page, the pointer moved there first. `count` 2 is a double click and 3 a triple click, each press counted as the browser counts them. With `modifier`, the key is held, as for Ctrl+click. */
	clickAt(at: { x: number; y: number }, count?: number, modifier?: keyof typeof MODIFIERS): Promise<void>;
	/** What the page looks like now, as PNG bytes, for looking at a layout by eye. */
	screenshot(): Promise<Uint8Array>;
	/** Lay the page out at this window size, as a window resized to it would be. */
	resize(width: number, height: number): Promise<void>;
	close(): Promise<void>;
}

/**
 * Calls a test page can make to the test itself, by name, answered in the
 * test's process: `fetch("/timber-test-api/<name>", { method: "POST", body:
 * JSON })` answers the JSON the route gives. Same origin as the page, so a
 * page can reach the main process's own code, such as Timber's settings, in
 * a test of the app against a real repository.
 */
export type TestPageRoutes = Record<string, (body: unknown) => Promise<unknown>>;

/**
 * Start the page server and the browser, and open the test page, built once
 * for the run (./test-pages.ts): by default
 * the app over the mock engine's usual sample (./sidebar-page.tsx), or
 * another page in this folder, with `routes` for it to call.
 */
export async function openSidebarPage(page = "sidebar-page.tsx", routes: TestPageRoutes = {}, options: { still?: boolean } = {}): Promise<BrowserPage> {
	if (browserPath === null) throw new Error("No browser is installed.");
	const server = await servePage(page, routes);
	const url = `http://127.0.0.1:${server.port}/timber-test.html`;

	const { send, evaluate, accessibleName, until, navigate, close: closeBrowser } = await startBrowser(options.still ? STILL_FLAGS : []).catch(async (error: unknown) => {
		await server.stop(true);
		throw error;
	});

	async function load(): Promise<void> {
		await navigate(url, `document.querySelector(".group-header") && window.timberTestStore && window.timberTestStore.getState().loaded`, "the sidebar showed its repositories");
	}

	const mouse = (type: string, at: { x: number; y: number }, pressed: boolean, options: { clickCount?: number; modifier?: keyof typeof MODIFIERS | undefined } = {}) =>
		send("Input.dispatchMouseEvent", {
			type, x: at.x, y: at.y, button: type === "mouseMoved" && !pressed ? "none" : "left", buttons: pressed ? 1 : 0,
			clickCount: type === "mouseMoved" ? 0 : options.clickCount ?? 1, modifiers: options.modifier ? MODIFIERS[options.modifier] : 0, pointerType: "mouse",
		});
	let pointer = { x: 0, y: 0 };

	async function middle(selector: string) {
		const box = await evaluate<{ x: number; y: number; top: number; bottom: number } | null>(`(() => {
			const element = document.querySelector(${JSON.stringify(selector)});
			if (!element) return null;
			element.scrollIntoView({ block: "nearest" });
			const box = element.getBoundingClientRect();
			return { x: box.left + Math.min(box.width / 2, 60), y: box.top + box.height / 2, top: box.top, bottom: box.bottom };
		})()`);
		if (!box) throw new Error(`Nothing matches ${selector}`);
		// A scroll puts an open menu away, so let its event be handled before anything is opened.
		await Bun.sleep(30);
		return box;
	}

	try {
		await send("Page.enable");
		await send("Runtime.enable");
		if (options.still) await holdStill(send);
		await load();
	} catch (error) {
		await closeBrowser();
		await server.stop(true);
		throw error;
	}

	return {
		reload: load,
		evaluate,
		accessibleName,
		until,
		middle,
		async click(selector) {
			const at = await middle(selector);
			await mouse("mouseMoved", at, false);
			await mouse("mousePressed", at, true);
			await mouse("mouseReleased", at, false);
			pointer = at;
		},
		async hover(selector) {
			const at = await middle(selector);
			await mouse("mouseMoved", at, false);
			pointer = at;
		},
		async pointAt(at) {
			await mouse("mouseMoved", at, false);
			pointer = at;
		},
		async wheelAt(at, deltaY, deltaX = 0) {
			await mouse("mouseMoved", at, false);
			await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x, y: at.y, deltaX, deltaY, pointerType: "mouse" });
			pointer = at;
		},
		async clickAt(at, count = 1, modifier) {
			await mouse("mouseMoved", at, false);
			for (let clickCount = 1; clickCount <= count; clickCount += 1) {
				await mouse("mousePressed", at, true, { clickCount, modifier });
				await mouse("mouseReleased", at, false, { clickCount, modifier });
			}
			pointer = at;
		},
		async screenshot() {
			const { data } = await send("Page.captureScreenshot", { format: "png" }) as { data: string };
			return Uint8Array.from(atob(data), character => character.charCodeAt(0));
		},
		async resize(width, height) {
			await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
			await until(`window.innerWidth === ${width} && window.innerHeight === ${height}`, `the page was laid out at ${width} by ${height}`);
		},
		async dragTo(from, to, modifier) {
			await mouse("mouseMoved", from, false, { modifier });
			await mouse("mousePressed", from, true, { modifier });
			for (let step = 1; step <= 6; step += 1) {
				await mouse("mouseMoved", { x: from.x + (to.x - from.x) * step / 6, y: from.y + (to.y - from.y) * step / 6 }, true, { modifier });
			}
			pointer = to;
		},
		async moveTo(to) {
			const from = pointer;
			for (let step = 1; step <= 6; step += 1) {
				await mouse("mouseMoved", { x: from.x + (to.x - from.x) * step / 6, y: from.y + (to.y - from.y) * step / 6 }, true);
			}
			pointer = to;
		},
		async release(modifier) {
			await mouse("mouseReleased", pointer, false, { modifier });
		},
		async press(key, modifier) {
			const { code, keyCode, text } = KEYS[key]!;
			const modifiers = modifier ? MODIFIERS[modifier] : 0;
			const typed = modifiers === 0 ? text : undefined;
			await send("Input.dispatchKeyEvent", { type: typed === undefined ? "rawKeyDown" : "keyDown", key, code, windowsVirtualKeyCode: keyCode, modifiers, ...(typed === undefined ? {} : { text: typed }) });
			await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode, modifiers });
		},
		async type(text) {
			await send("Input.insertText", { text });
		},
		async close() {
			await closeBrowser();
			await server.stop(true);
		},
	};
}

/**
 * A server for one test file: the page, built once for the whole run (see
 * ./test-pages.ts), its scripts and stylesheets, and the file's `routes`.
 */
async function servePage(page: string, routes: TestPageRoutes): Promise<Bun.Server<undefined>> {
	const { folder, assets } = await testPages();
	const files = assets[page];
	if (!files) throw new Error(`No test page is named ${page}.`);
	// The viewport line is the phone page's own (src/phone/index.html): without it, a phone lays the page out 980 pixels wide. A desktop browser ignores it.
	const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Timber test</title>${
		files.styles.map(style => `<link rel="stylesheet" href="${style}">`).join("")
	}</head><body><div id="root"></div><script type="module" src="${files.script}"></script></body></html>`;
	return Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		async fetch(request) {
			const { pathname } = new URL(request.url);
			if (pathname === "/timber-test.html") return new Response(html, { headers: { "content-type": "text/html" } });
			if (pathname.startsWith("/timber-test-api/")) return answerRoute(routes[pathname.slice("/timber-test-api/".length)], request);
			return builtFile(folder, pathname);
		},
	});
}

/** A test page's call to the test: the route's answer as JSON, 404 for no such route, and 500 with the error when it throws. */
async function answerRoute(route: TestPageRoutes[string] | undefined, request: Request): Promise<Response> {
	if (!route) return new Response(null, { status: 404 });
	const body = await request.text();
	try {
		return Response.json(await route(body === "" ? null : JSON.parse(body)) ?? null);
	} catch (error) {
		return new Response(String(error), { status: 500 });
	}
}

/** A file of the build, or 404: for no such file, a path that does not decode, and one an encoded ".." would take out of the build. */
async function builtFile(folder: string, pathname: string): Promise<Response> {
	let path: string;
	try {
		path = join(folder, normalize(decodeURIComponent(pathname)));
	} catch {
		return new Response(null, { status: 404 });
	}
	const file = Bun.file(path);
	return path.startsWith(folder) && await file.exists() ? new Response(file) : new Response(null, { status: 404 });
}

type Send = <Result = unknown>(method: string, params?: Record<string, unknown>) => Promise<Result>;

/**
 * What Chrome answers a call to a page that is navigating, such as one that
 * reloads itself while a check is on its way: the document asked is gone.
 */
const NAVIGATION_ERROR = /Inspected target navigated or closed|Execution context was destroyed|Cannot find context with specified id/;

/** A catch handler that answers `value` for a navigation error and throws anything else again. */
function notWhileNavigating<Value>(value: Value): (error: unknown) => Value {
	return error => {
		if (error instanceof Error && NAVIGATION_ERROR.test(error.message)) return value;
		throw error;
	};
}

/**
 * How long a page load may take. The pages are built once per run (see
 * ./test-pages.ts), and the first file to open one waits for that build,
 * about 2 seconds, while four files at once, each with a browser, compete
 * for the processor.
 */
const PAGE_LOAD_WAIT = 20_000;

interface StartedBrowser {
	send: Send;
	evaluate<Value>(expression: string): Promise<Value>;
	accessibleName(selector: string): Promise<string>;
	until(expression: string, what: string): Promise<void>;
	/** Open `url` in the tab and wait until `ready` is true in it, navigating again when the network change dropped part of the load. */
	navigate(url: string, ready: string, what: string): Promise<void>;
	close(): Promise<void>;
}

/** A headless browser with one blank tab, over its debugging protocol. It is ended and its folders removed when starting it fails. */
async function startBrowser(flags: string[] = []): Promise<StartedBrowser> {
	if (browserPath === null) throw new Error("No browser is installed.");
	const profile = await mkdtemp(join(tmpdir(), "timber-app-browser-"));
	const browser = spawn(browserPath, [
		"--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1300,900",
		"--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-component-update",
		"--disable-sync", "--disable-extensions", "--no-sandbox", ...flags, "about:blank",
	], { stdio: ["ignore", "ignore", "pipe"] });
	const stop = () => stopBrowser(browser, profile, resolve(tmpdir()));
	try {
		return await connect(browser, stop);
	} catch (error) {
		await stop();
		throw error;
	}
}

/** How long a browser gets to end after SIGTERM before it is killed. */
const BROWSER_STOP_WAIT = 5000;

/**
 * End the browser and remove its profile and the folder Chrome made for
 * itself in the temporary folder. The profile is removed only once every
 * process of the browser has ended: Chrome and its helpers (renderers, GPU,
 * network) write to it while they shut down, so removing it sooner left it
 * behind. Chrome's own folder is the one the profile's SingletonSocket link
 * points into, when that is a folder directly in `temporary`, the temporary
 * folder Chrome was started with (named org.chromium.Chromium.* by Chromium
 * and com.google.Chrome.* by Google Chrome).
 */
async function stopBrowser(browser: ChildProcess, profile: string, temporary: string): Promise<void> {
	const own = await readlink(join(profile, "SingletonSocket")).then(dirname, () => null);
	if (browser.exitCode === null && browser.signalCode === null) {
		const ended = new Promise(done => browser.once("exit", done));
		browser.kill();
		const timer = setTimeout(() => browser.kill("SIGKILL"), BROWSER_STOP_WAIT);
		await ended;
		clearTimeout(timer);
	}
	await helpersEnded(profile);
	await rm(profile, { recursive: true, force: true }).catch(() => {});
	if (own !== null && dirname(own) === temporary) await rm(own, { recursive: true, force: true }).catch(() => {});
}

/**
 * Wait until no process names `profile`, which every helper of the browser
 * has in its arguments, and kill those still there after BROWSER_STOP_WAIT.
 * The profile is a new temporary folder, so no other process names it.
 * Not on Windows, which has no pgrep.
 */
async function helpersEnded(profile: string): Promise<void> {
	if (process.platform === "win32") return;
	const left = () => Bun.spawnSync(["pgrep", "-f", profile], { stdout: "pipe", stderr: "ignore" }).exitCode === 0;
	const deadline = performance.now() + BROWSER_STOP_WAIT;
	let killed = false;
	while (left()) {
		if (!killed && performance.now() > deadline) {
			Bun.spawnSync(["pkill", "-KILL", "-f", profile], { stdout: "ignore", stderr: "ignore" });
			killed = true;
		}
		await Bun.sleep(25);
	}
}

/** Reach the started browser over its debugging protocol, with one blank tab. `stop` ends it. */
async function connect(browser: ChildProcessByStdio<null, null, Readable>, stop: () => Promise<void>): Promise<StartedBrowser> {
	const debugUrl = await new Promise<string>((found, failed) => {
		let seen = "";
		const timer = setTimeout(() => failed(new Error(`The browser did not start: ${seen.slice(0, 300)}`)), 20_000);
		browser.stderr.on("data", (chunk: Buffer) => {
			seen += chunk.toString();
			const match = /DevTools listening on (ws:\/\/\S+)/.exec(seen);
			if (!match) return;
			clearTimeout(timer);
			found(match[1]!);
		});
		browser.once("exit", () => failed(new Error(`The browser ended early: ${seen.slice(0, 300)}`)));
	});
	const port = new URL(debugUrl).port;
	const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json() as { webSocketDebuggerUrl: string };
	const socket = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise<void>((opened, failed) => {
		socket.addEventListener("open", () => opened(), { once: true });
		socket.addEventListener("error", () => failed(new Error("Could not reach the browser.")), { once: true });
	});

	let lastId = 0;
	/**
	 * Requests Chrome gave up with ERR_NETWORK_CHANGED. Chrome drops every
	 * request in flight, even to 127.0.0.1, when the machine's network
	 * interfaces change (a VPN, Docker, a new IPv6 address). Every browser of a
	 * test run sees the same change, so several test files failed at once,
	 * each with a page whose script never ran.
	 */
	let droppedByNetworkChange = 0;
	const waiting = new Map<number, { done: (value: unknown) => void; failed: (error: Error) => void }>();
	socket.addEventListener("message", event => {
		const message = JSON.parse(String(event.data)) as { id?: number; method?: string; params?: { errorText?: string }; result?: unknown; error?: { message: string } };
		if (message.method === "Network.loadingFailed" && message.params?.errorText === "net::ERR_NETWORK_CHANGED") droppedByNetworkChange += 1;
		if (message.id === undefined) return;
		const entry = waiting.get(message.id);
		if (!entry) return;
		waiting.delete(message.id);
		if (message.error) entry.failed(new Error(message.error.message));
		else entry.done(message.result);
	});
	const send = <Result = unknown>(method: string, params: Record<string, unknown> = {}) => new Promise<Result>((done, failed) => {
		lastId += 1;
		waiting.set(lastId, { done: done as (value: unknown) => void, failed });
		socket.send(JSON.stringify({ id: lastId, method, params }));
	});

	async function evaluate<Value>(expression: string): Promise<Value> {
		const answer = await send<{ result: { value: Value }; exceptionDetails?: { text: string; exception?: { description?: string } } }>(
			"Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true },
		);
		if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
		return answer.result.value;
	}

	async function accessibleName(selector: string): Promise<string> {
		const { result } = await send<{ result: { objectId?: string } }>("Runtime.evaluate", { expression: `document.querySelector(${JSON.stringify(selector)})` });
		if (result.objectId === undefined) throw new Error(`Nothing matches ${selector}`);
		const { nodes } = await send<{ nodes: { name?: { value: string } }[] }>("Accessibility.getPartialAXTree", { objectId: result.objectId, fetchRelatives: false });
		return nodes[0]?.name?.value ?? "";
	}

	/**
	 * A page that loads itself again, as the phone page does for another build, answers a check in flight with a
	 * navigation error: that check is not yet true. The last such error is named if it never is, since a tab that
	 * closed or crashed answers the same.
	 */
	async function until(expression: string, what: string): Promise<void> {
		let navigation: string | null = null;
		for (let round = 0; round < 200; round += 1) {
			const answer = await evaluate<boolean>(`Boolean(${expression})`).catch((error: unknown) => {
				const navigating = notWhileNavigating(null)(error);
				navigation = (error as Error).message;
				return navigating;
			});
			if (answer === true) return;
			await Bun.sleep(25);
		}
		throw new Error(`Never happened: ${what}${navigation === null ? "" : ` (last, Chrome said: ${navigation})`}`);
	}

	// A network change can come in a burst, so a dropped load is tried again after a pause, for as long as PAGE_LOAD_WAIT lasts.
	async function navigate(url: string, ready: string, what: string): Promise<void> {
		const deadline = performance.now() + PAGE_LOAD_WAIT;
		await send("Network.enable");
		while (performance.now() < deadline) {
			const dropped = droppedByNetworkChange;
			await send("Page.navigate", { url });
			while (performance.now() < deadline && droppedByNetworkChange === dropped) {
				if (await evaluate<boolean>(`Boolean(${ready})`)) return;
				await Bun.sleep(25);
			}
			await Bun.sleep(250);
		}
		throw new Error(`Never happened: ${what}`);
	}

	async function close(): Promise<void> {
		openBrowsers.delete(close);
		socket.close();
		await stop();
	}
	openBrowsers.add(close);
	return { send, evaluate, accessibleName, until, navigate, close };
}

/**
 * Open the sample page once for the describe that calls this, hand it to
 * `use`, close it after, and run `each` on it before each test.
 */
export function openSidebarPageForEach(use: (page: BrowserPage) => void, each: (page: BrowserPage) => Promise<void>): void {
	let page: BrowserPage | undefined;

	beforeAll(async () => {
		page = await openSidebarPage();
		use(page);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await each(page!);
	}, 30_000);
}

/** A phone's browser, as the phone page's tests see it. */
export interface PhonePage {
	/** Run an expression in the page and answer its value. A promise is waited for. */
	evaluate<Value>(expression: string): Promise<Value>;
	/** Wait until an expression is true in the page. Throws with `what` when it never is. */
	until(expression: string, what: string): Promise<void>;
	/** Open another address in the same tab. */
	open(url: string): Promise<void>;
	/**
	 * A real tap with a finger on the middle of the first element that matches. When the page moved it between
	 * measuring and touching, the click is stopped and the tap is made again where it is now (see TAP_GUARD).
	 */
	tap(selector: string): Promise<void>;
	/** A finger put down on the first element that matches and drawn down by `distance` pixels, then lifted. */
	pullDown(selector: string, distance: number): Promise<void>;
	/** One finger, left where each call puts it, so a test can hold it still: down on a point of the page, moved to another, and lifted. */
	finger: { down(at: { x: number; y: number }): Promise<void>; move(to: { x: number; y: number }): Promise<void>; up(): Promise<void> };
	/** Come back to the page from a tab it opened, which Chrome shows instead: a page behind another draws nothing and takes no touch. */
	comeBack(): Promise<void>;
	/** Type text into whatever has the keyboard. */
	type(text: string): Promise<void>;
	/** What the page looks like now, as PNG bytes. */
	screenshot(): Promise<Uint8Array>;
	/** The phone's light or dark setting, as `prefers-color-scheme` reads it, changed while the page is open. */
	colorScheme(scheme: "light" | "dark"): Promise<void>;
	/**
	 * Turn the phone (issue 862): 844 by 390 or 390 by 844, with the screen's orientation, and a notch's and a home
	 * bar's safe area (sideways 47 left and right and 21 below, upright 47 above and 34 below). Waits until the page
	 * has the new size. Until it is called, the page has no safe area at all. `small` is the smallest iPhone, 568 by
	 * 320, with no notch and no home bar.
	 */
	turn(way: "sideways" | "upright", small?: boolean): Promise<void>;
	/**
	 * A stand-in for the phone's keyboard: `window.visualViewport` reports `pixels` less height, and says so with
	 * its resize event. 0 closes it.
	 */
	keyboard(pixels: number): Promise<void>;
	/** Lay the page out at a phone this wide (the height stays 844), as a narrower phone would. */
	resize(width: number): Promise<void>;
	close(): Promise<void>;
}

/**
 * The page's side of `PhonePage.tap` (issue 697). A tap measures an element
 * and then touches that point, in two calls, so a page that moves its content
 * between them, as the Workspace list does when a late answer adds a note above
 * the rows, takes the click somewhere else: a tap meant for one worktree
 * opened the one above it. Before touching, the tap names its element in
 * `window.timberTestTap`. This listener, which runs before any of the page's
 * own, judges the first click after that once, at once (the click often
 * removes its own target): inside the element is a hit; anywhere else is a
 * miss, and the page never hears that click, so the tap can be made again.
 * The element under the finger still had its touch and pointer events.
 * Unarmed, or once judged, it lets every click through untouched.
 */
const TAP_GUARD = `window.timberTestTap = null;
	addEventListener("click", event => {
		const tap = window.timberTestTap;
		if (!tap || tap.verdict !== null) return;
		const wanted = document.querySelector(tap.selector);
		if (wanted !== null && event.target instanceof Node && wanted.contains(event.target)) {
			tap.verdict = "hit";
			return;
		}
		tap.verdict = event.target instanceof Element ? event.target.outerHTML.slice(0, 160) : String(event.target);
		event.stopImmediatePropagation();
		event.preventDefault();
	}, true);`;

/** How many times a tap is made before a tap that keeps landing elsewhere fails. */
const TAP_ATTEMPTS = 5;

/**
 * How long a tap waits for its click. A disabled control gets none, so the
 * tap then gives up its claim on the next click and returns; every other tap
 * returns as soon as its click is judged. Generous, so that a click that comes
 * late under load is still judged against its own tap and not the next one.
 */
const TAP_CLICK_WAIT = 1000;

/** A phone's user agent: Safari on an iPhone. */
export const PHONE_USER_AGENT = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

interface PhoneOptions {
	/** Script run before the page's own. */
	before?: string;
	/** More command line flags for Chrome. */
	flags?: string[];
	/** The phone's pixels to a CSS pixel: 3, as an iPhone has, unless given. */
	scale?: number;
	/** Hold the page still for a screenshot (./still.ts). */
	still?: boolean;
	/** Run after the browser is closed, such as stopping the server that served the page. */
	onClose?: () => Promise<void>;
}

/**
 * One of the test pages in this folder, built once for the run (./test-pages.ts), opened as a phone would
 * open it (see `openPhonePage`), and its server stopped when it is closed: the phone page's demo
 * (./phone-demo-page.tsx), for tests that need the phone's screens on sample data and no desktop.
 */
export async function openPhoneTestPage(page: string, options: Omit<PhoneOptions, "onClose"> = {}): Promise<PhonePage> {
	const server = await servePage(page, {});
	const stop = async () => {
		await server.stop(true);
	};
	return openPhonePage(`http://127.0.0.1:${server.port}/timber-test.html`, { ...options, onClose: stop }).catch(async (error: unknown) => {
		await stop();
		throw error;
	});
}

/**
 * Open `url` as a phone would (`flags` are more command line flags for Chrome,
 * such as `--ignore-certificate-errors` for a test's own certificate): 390 by 844, mobile, touch, a phone's user
 * agent, and with `crypto.subtle` and `crypto.randomUUID` taken off
 * Crypto.prototype before any script of the page runs, as on a phone's plain
 * http page. (A test's 127.0.0.1 counts as secure, so they are there otherwise.)
 */
export async function openPhonePage(url: string, options: PhoneOptions = {}): Promise<PhonePage> {
	const { send, evaluate, until, navigate, close: closeBrowser } = await startBrowser([...options.flags ?? [], ...options.still ? STILL_FLAGS : []]);
	const close = async () => {
		await closeBrowser();
		await options.onClose?.();
	};
	const scale = options.scale ?? 3;
	await send("Page.enable");
	await send("Runtime.enable");
	if (options.still) await holdStill(send);
	await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: scale, mobile: true });
	await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
	await send("Emulation.setUserAgentOverride", { userAgent: PHONE_USER_AGENT, platform: "iPhone" });
	await send("Page.addScriptToEvaluateOnNewDocument", {
		// Also keeps every text frame the page sends on a WebSocket, in window.sentFrames, for tests of what crosses the wire.
		source: `delete Crypto.prototype.subtle; delete Crypto.prototype.randomUUID;
			window.sentFrames = [];
			const realSend = WebSocket.prototype.send;
			WebSocket.prototype.send = function (data) { window.sentFrames.push(String(data)); return realSend.call(this, data); };
			${TAP_GUARD}`,
	});
	// Script that runs before the page's own, when a test needs to watch what the page does (a WebSocket, say).
	if (options.before !== undefined) await send("Page.addScriptToEvaluateOnNewDocument", { source: options.before });

	async function open(address: string): Promise<void> {
		await navigate(address, `document.readyState === "complete"`, `${address} loaded`);
	}

	async function middle(selector: string): Promise<{ x: number; y: number }> {
		const box = await evaluate<{ x: number; y: number } | null>(`(() => {
			const element = document.querySelector(${JSON.stringify(selector)});
			if (!element) return null;
			element.scrollIntoView({ block: "nearest" });
			const box = element.getBoundingClientRect();
			return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
		})()`);
		if (!box) throw new Error(`Nothing matches ${selector}`);
		return box;
	}

	const touch = (type: string, points: { x: number; y: number }[]) => send("Input.dispatchTouchEvent", { type, touchPoints: points });

	/**
	 * What the last tap's click landed on instead of its element, or null when it landed on it, or when there was
	 * none: no click within TAP_CLICK_WAIT, or a new document, as when the click made the page load itself again.
	 */
	async function clickMissed(): Promise<string | null> {
		const deadline = performance.now() + TAP_CLICK_WAIT;
		while (performance.now() < deadline) {
			const verdict = await evaluate<string | null>(`window.timberTestTap === null ? "gone" : window.timberTestTap.verdict`).catch(notWhileNavigating(null));
			if (verdict === "hit" || verdict === "gone") return null;
			if (verdict !== null) return verdict;
			await Bun.sleep(10);
		}
		// No click came: the next click is no longer this tap's to judge.
		await evaluate(`window.timberTestTap = null`).catch(notWhileNavigating(null));
		return null;
	}

	try {
		await open(url);
	} catch (error) {
		await close();
		throw error;
	}
	return {
		evaluate,
		until,
		open,
		async turn(way, small = false) {
			const sideways = way === "sideways";
			const [long, short] = small ? [568, 320] : [844, 390];
			const [width, height] = sideways ? [long, short] : [short, long];
			const notched = sideways ? { top: 0, left: 47, right: 47, bottom: 21 } : { top: 47, left: 0, right: 0, bottom: 34 };
			await send("Emulation.setDeviceMetricsOverride", {
				width, height, deviceScaleFactor: scale, mobile: true,
				screenOrientation: sideways ? { type: "landscapePrimary", angle: 90 } : { type: "portraitPrimary", angle: 0 },
			});
			await send("Emulation.setSafeAreaInsetsOverride", { insets: small ? { top: 0, left: 0, right: 0, bottom: 0 } : notched });
			await until(`innerWidth === ${width} && innerHeight === ${height}`, `the page was ${width} by ${height}`);
		},
		async keyboard(pixels) {
			await evaluate(`(() => {
				const viewport = window.visualViewport;
				if (!window.timberTestKeyboard) {
					window.timberTestKeyboard = 0;
					const real = Object.getOwnPropertyDescriptor(VisualViewport.prototype, "height").get;
					Object.defineProperty(VisualViewport.prototype, "height", { configurable: true, get() { return real.call(this) - window.timberTestKeyboard; } });
				}
				window.timberTestKeyboard = ${pixels};
				viewport.dispatchEvent(new Event("resize"));
			})()`);
		},
		async tap(selector) {
			for (let attempt = 1; attempt <= TAP_ATTEMPTS; attempt += 1) {
				await evaluate(`window.timberTestTap = { selector: ${JSON.stringify(selector)}, verdict: null }, true`);
				const at = await middle(selector);
				await touch("touchStart", [at]);
				await touch("touchEnd", []);
				const missed = await clickMissed();
				if (missed === null) return;
				if (attempt === TAP_ATTEMPTS) throw new Error(`A tap on ${selector} landed elsewhere ${TAP_ATTEMPTS} times, last on ${missed}`);
			}
		},
		async pullDown(selector, distance) {
			const from = await middle(selector);
			await touch("touchStart", [from]);
			for (let step = 1; step <= 8; step += 1) await touch("touchMove", [{ x: from.x, y: from.y + distance * step / 8 }]);
			await touch("touchEnd", []);
		},
		finger: {
			async down(at) {
				await touch("touchStart", [at]);
			},
			async move(to) {
				await touch("touchMove", [to]);
			},
			async up() {
				await touch("touchEnd", []);
			},
		},
		async comeBack() {
			await send("Page.bringToFront");
			await until(`document.visibilityState === "visible"`, "the page was in front again");
		},
		async type(text) {
			await send("Input.insertText", { text });
		},
		async screenshot() {
			const { data } = await send<{ data: string }>("Page.captureScreenshot", { format: "png" });
			return Uint8Array.from(atob(data), character => character.charCodeAt(0));
		},
		async colorScheme(scheme) {
			await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
		},
		async resize(width) {
			await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: scale, mobile: true });
		},
		close,
	};
}
