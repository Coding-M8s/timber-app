import { afterAll, beforeAll, beforeEach } from "bun:test";
import { spawn, type ChildProcess, type ChildProcessByStdio } from "node:child_process";
import { mkdtemp, readlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, normalize, resolve } from "node:path";
import type { Readable } from "node:stream";
import { note } from "../../scripts/record/journal";
import { endPage, pageRecorder, recordingFlags, type Message } from "../../scripts/record/page";
import { KEYS, MODIFIERS, type Key, type Modifier, type Point, type PointerStep } from "./browser-input";
import { openBrowsers } from "./open-browsers";
import { fetchedChrome, screensProblem } from "./pinned-chrome";
import { STILL_FLAGS, holdStill } from "./still";
import { testPages } from "./test-pages";
import { findWebKit, startWebKit } from "./webkit-driver";

/**
 * A real browser for the tests that need one: focus, typing, pointer drags,
 * and the wheel, which a test without a window cannot act out. Two browsers
 * can run them, chosen by TIMBER_APP_TEST_BROWSER (docs/decisions/0003-webkit-browser-tests.md):
 *
 * - `chrome`, the default: the Chrome or Chromium that is installed, over its
 *   debugging protocol, so the project needs no browser package. A page held
 *   still for a screenshot runs on the pinned Chrome instead
 *   (./pinned-chrome.ts), whatever is installed or CHROME_BIN names.
 * - `webkit`: WebKitGTK, the engine the desktop app draws with on Linux,
 *   through WebKitWebDriver (./webkit-driver.ts). `bun run test:webkit` runs
 *   the files listed in ./webkit-tests.ts this way.
 *
 * Every test of the sample page works through one `BrowserDriver`, whichever
 * browser it is. The phone page's tests run on Chrome only: they emulate a
 * phone's screen and touch through Chrome's debugging protocol.
 */
export const TEST_BROWSER_VARIABLE = "TIMBER_APP_TEST_BROWSER";

export const testBrowser: "chrome" | "webkit" = (() => {
	const named = process.env[TEST_BROWSER_VARIABLE] || "chrome";
	if (named !== "chrome" && named !== "webkit") throw new Error(`${TEST_BROWSER_VARIABLE} is ${named}; it may be chrome or webkit.`);
	return named;
})();

/** The Chrome or Chromium that is installed, or null. CHROME_BIN names one. */
const chromePath: string | null = (() => {
	const named = process.env.CHROME_BIN;
	if (named) return named;
	for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"]) {
		const found = Bun.which(name);
		if (found) return found;
	}
	return null;
})();

/** The pinned Chrome the screenshot tests run on, or null where it has not been fetched. */
export const stillChromePath: string | null = fetchedChrome();

/**
 * WebKitWebDriver and its MiniBrowser, when WebKit is chosen. Chosen but not
 * installed is an error, not a skip, so a broken WebKit run never passes as
 * skipped.
 */
const webKit = testBrowser === "webkit" ? (() => {
	const found = findWebKit();
	if (found === null) throw new Error(`${TEST_BROWSER_VARIABLE} is webkit, but WebKitWebDriver or WebKitGTK's MiniBrowser is not installed (the webkit2gtk-driver package).`);
	return found;
})() : null;

/**
 * The browser the tests run on, or null where there is none: then the tests
 * that need it are skipped, as the tests on real repositories are without
 * Timber. Under WebKit, the WebKitWebDriver it is driven through; the phone
 * page still opens in Chrome.
 */
export const browserPath: string | null = webKit?.driver ?? chromePath;

/**
 * What a test asks of the browser it runs on, in the same words for Chrome
 * and for WebKit. Everything else a test of the sample page does, waiting,
 * clicking, dragging, is built on this in `openSidebarPage`.
 */
export interface BrowserDriver {
	/**
	 * Run an expression in the page's global scope and answer its value. A promise is waited for. WebKit answers
	 * null for undefined.
	 */
	evaluate<Value>(expression: string): Promise<Value>;
	/** The name assistive technology hears for the first element that matches, as the browser works it out. */
	accessibleName(selector: string): Promise<string>;
	/** Open `url` and wait until `ready` is true in it. */
	navigate(url: string, ready: string, what: string): Promise<void>;
	/** Move, press, and let go of the mouse, with `modifier` held through every step. */
	pointer(steps: PointerStep[], modifier?: Modifier): Promise<void>;
	/** Turn the wheel at a point, the pointer moved there first. */
	wheel(at: Point, deltaY: number, deltaX: number): Promise<void>;
	/** Press and release a key, as the keyboard would. */
	key(key: Key, modifier?: Modifier): Promise<void>;
	/**
	 * Type text into whatever has the keyboard. Chrome puts it in with no key events, as an input method does;
	 * WebKit types it key by key (see `webDriverText` in ./browser-input.ts).
	 */
	type(text: string): Promise<void>;
	/** What the page looks like now, as PNG bytes. */
	screenshot(): Promise<Uint8Array>;
	/** Lay the page out at this size, as a window resized to it would be. Chrome alone can draw it with `scale` pixels to each CSS pixel, 1 unless given. */
	resize(width: number, height: number, scale?: number): Promise<void>;
	/** The browser's message when `error` is what it answers for a page that is navigating, else null. */
	navigationError(error: unknown): string | null;
	close(): Promise<void>;
}

export interface BrowserPage {
	/** Load the test page again, with the app as it starts. */
	reload(): Promise<void>;
	/** Run an expression in the page and answer its value. A promise is waited for. */
	evaluate<Value>(expression: string): Promise<Value>;
	/** The name assistive technology hears for the first element that matches, as the browser works it out. */
	accessibleName(selector: string): Promise<string>;
	/** Wait until an expression is true in the page; a promise is waited for, and what it resolves to is tested. Throws with `what` when it never is, after about 5 seconds; with `patient` it never gives up, and the test's own time limit ends it, as it ends a wait on a promise that never settles. */
	until(expression: string, what: string, patient?: boolean): Promise<void>;
	/** The middle of the first element that matches, scrolled into view first. */
	middle(selector: string): Promise<{ x: number; y: number; top: number; bottom: number }>;
	/** A real click on the first element that matches. */
	click(selector: string): Promise<void>;
	/** Press at one point, move in steps to another, and stop there, still pressed. With `modifier`, the key is held through the drag, as for a Shift+drag. */
	dragTo(from: Point, to: Point, modifier?: Modifier): Promise<void>;
	/** Move the pointer in steps to another point, pressed if it was left pressed (after `dragTo`). */
	moveTo(to: Point): Promise<void>;
	/** Let go of the pointer where it is, with `modifier` still held when given. */
	release(modifier?: Modifier): Promise<void>;
	/** Press and release a key, as the keyboard would. */
	press(key: Key, modifier?: Modifier): Promise<void>;
	/** Type text into whatever has the keyboard. */
	type(text: string): Promise<void>;
	/** Move the pointer over the first element that matches, without pressing. */
	hover(selector: string): Promise<void>;
	/** Move the pointer to a point of the page, without pressing. */
	pointAt(at: Point): Promise<void>;
	/** Turn the mouse wheel at a point of the page, the pointer moved there first: a positive `deltaY` scrolls down, and a positive `deltaX` scrolls right. */
	wheelAt(at: Point, deltaY: number, deltaX?: number): Promise<void>;
	/** A real click at a point of the page, the pointer moved there first. `count` 2 is a double click and 3 a triple click, each press counted as the browser counts them. With `modifier`, the key is held, as for Ctrl+click. */
	clickAt(at: Point, count?: number, modifier?: Modifier): Promise<void>;
	/** What the page looks like now, as PNG bytes, for looking at a layout by eye. */
	screenshot(): Promise<Uint8Array>;
	/** Lay the page out at this window size, as a window resized to it would be, and wait until the app has heard of it. For `scale`, see `BrowserDriver`. */
	resize(width: number, height: number, scale?: number): Promise<void>;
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
 * Whether the fonts the page declares have loaded, asking for each. Until a font is there the page is laid out with
 * another one, and its rows and controls move when it comes: a click measured before then lands somewhere else.
 */
const FONTS_LOADED = `[...document.fonts].every(face => { face.load().catch(() => {}); return face.status === "loaded"; })`;

/**
 * Two frames of the page. What a change of its size or a scroll owes the page, the event and then the observers of
 * the sizes, comes with the next frame, so after two of them the app has answered it.
 */
const FRAMES = "new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))";

/** The chosen browser, started with one blank page; `still` holds it still for a screenshot (./still.ts), on Chrome only. */
async function startDriver(still: boolean): Promise<BrowserDriver> {
	if (webKit !== null) {
		if (still) throw new Error("The screenshot tests run on Chrome only: their kept images are Chrome's.");
		return startWebKit(webKit.driver, webKit.miniBrowser);
	}
	const chrome = await startBrowser([], still);
	try {
		await chrome.send("Page.enable");
		await chrome.send("Runtime.enable");
		if (still) await holdStill(chrome.send);
	} catch (error) {
		await chrome.close();
		throw error;
	}
	return chromeDriver(chrome);
}

/** Six even steps from one point to another, as a hand moves the mouse. */
function stepsBetween(from: Point, to: Point): PointerStep[] {
	return Array.from({ length: 6 }, (_, index) => ({ move: { x: from.x + (to.x - from.x) * (index + 1) / 6, y: from.y + (to.y - from.y) * (index + 1) / 6 } }));
}

/** Presses and releases at one point, counted 1, 2, 3 for a double or triple click. */
function clicksAt(at: Point, count: number): PointerStep[] {
	return Array.from({ length: count }, (_, index) => [{ down: at, clickCount: index + 1 }, { up: at, clickCount: index + 1 }]).flat();
}

/**
 * Wait until an expression is true in the page. A page that loads itself
 * again, as the phone page does for another build, answers a check in flight
 * with a navigation error: that check is not yet true. The last such error is
 * named if it never is, since a tab that closed or crashed answers the same.
 * A promise is waited for before it is tested, since the promise itself is
 * always true (issue 1365). It gives up after about 5 seconds, or never with
 * `patient`.
 */
export async function untilTrue(driver: Pick<BrowserDriver, "evaluate" | "navigationError">, expression: string, what: string, patient = false): Promise<void> {
	let navigation: string | null = null;
	// `patient` waits for as long as the test itself may run, which is what ends it, not about 5 seconds.
	for (let round = 0; patient || round < 200; round += 1) {
		const answer = await driver.evaluate<boolean>(`Promise.resolve(${expression}).then(Boolean)`).catch((error: unknown) => {
			navigation = driver.navigationError(error);
			if (navigation === null) throw error;
			return false;
		});
		if (answer === true) return;
		await Bun.sleep(25);
	}
	throw new Error(`Never happened: ${what}${navigation === null ? "" : ` (last, the browser said: ${navigation})`}`);
}

/**
 * Start the page server and the browser, and open the test page, built once
 * for the run (./test-pages.ts): by default
 * the app over the mock engine's usual sample (./sidebar-page.tsx), or
 * another page in this folder, with `routes` for it to call.
 */
export async function openSidebarPage(page = "sidebar-page.tsx", routes: TestPageRoutes = {}, options: { still?: boolean } = {}): Promise<BrowserPage> {
	const server = await servePage(page, routes);
	const url = `http://127.0.0.1:${server.port}/timber-test.html`;

	const driver = await startDriver(options.still === true).catch(async (error: unknown) => {
		await server.stop(true);
		throw error;
	});

	async function load(): Promise<void> {
		await driver.navigate(url, `document.querySelector(".group-header") && window.timberTestStore && window.timberTestStore.getState().loaded && ${FONTS_LOADED}`, "the sidebar showed its repositories, in its own fonts");
	}

	let pointer: Point = { x: 0, y: 0 };
	async function steps(taken: PointerStep[], modifier?: Modifier): Promise<void> {
		await driver.pointer(taken, modifier);
		const last = taken.at(-1)!;
		pointer = "move" in last ? last.move : "down" in last ? last.down : last.up;
	}

	async function middle(selector: string) {
		// A scroll puts an open menu away, so its event, which comes with the next frame, is handled before anything is opened.
		const box = await driver.evaluate<{ x: number; y: number; top: number; bottom: number } | null>(`(async () => {
			const scrolled = document.querySelector(${JSON.stringify(selector)});
			if (!scrolled) return null;
			scrolled.scrollIntoView({ block: "nearest" });
			await ${FRAMES};
			const element = document.querySelector(${JSON.stringify(selector)});
			if (!element) return null;
			const box = element.getBoundingClientRect();
			return { x: box.left + Math.min(box.width / 2, 60), y: box.top + box.height / 2, top: box.top, bottom: box.bottom };
		})()`);
		if (!box) throw new Error(`Nothing matches ${selector}`);
		return box;
	}

	try {
		await load();
	} catch (error) {
		await driver.close();
		await server.stop(true);
		throw error;
	}

	return {
		reload: load,
		evaluate: expression => driver.evaluate(expression),
		accessibleName: selector => driver.accessibleName(selector),
		until: (expression, what, patient) => untilTrue(driver, expression, what, patient),
		middle,
		async click(selector) {
			const at = await middle(selector);
			await steps([{ move: at }, ...clicksAt(at, 1)]);
		},
		async hover(selector) {
			await steps([{ move: await middle(selector) }]);
		},
		async pointAt(at) {
			await steps([{ move: at }]);
		},
		async wheelAt(at, deltaY, deltaX = 0) {
			await driver.wheel(at, deltaY, deltaX);
			pointer = at;
		},
		async clickAt(at, count = 1, modifier) {
			await steps([{ move: at }, ...clicksAt(at, count)], modifier);
		},
		screenshot: () => driver.screenshot(),
		async resize(width, height, scale) {
			await driver.resize(width, height, scale);
			await untilTrue(driver, `window.innerWidth === ${width} && window.innerHeight === ${height}`, `the page was laid out at ${width} by ${height}`);
			// The page has the size before the app hears of it.
			await driver.evaluate(FRAMES);
		},
		async dragTo(from, to, modifier) {
			await steps([{ move: from }, { down: from, clickCount: 1 }, ...stepsBetween(from, to)], modifier);
		},
		async moveTo(to) {
			await steps(stepsBetween(pointer, to));
		},
		async release(modifier) {
			await steps([{ up: pointer, clickCount: 1 }], modifier);
		},
		press: (key, modifier) => driver.key(key, modifier),
		type: text => driver.type(text),
		async close() {
			await driver.close();
			await server.stop(true);
		},
	};
}

/** Put text into what has the keyboard, with no key events, as an input method does. */
async function chromeType(send: Send, text: string): Promise<void> {
	await send("Input.insertText", { text });
}

/** Press a key and let it go. */
async function chromeKey(send: Send, key: Key, modifier?: Modifier): Promise<void> {
	const { code, keyCode, text } = KEYS[key] as { code: string; keyCode: number; text?: string };
	const modifiers = modifier ? MODIFIERS[modifier] : 0;
	const typed = modifiers === 0 ? text : undefined;
	await send("Input.dispatchKeyEvent", { type: typed === undefined ? "rawKeyDown" : "keyDown", key, code, windowsVirtualKeyCode: keyCode, modifiers, ...(typed === undefined ? {} : { text: typed }) });
	await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode, modifiers });
}

/** What the page looks like now, as PNG bytes. */
async function chromeScreenshot(send: Send): Promise<Uint8Array> {
	const { data } = await send<{ data: string }>("Page.captureScreenshot", { format: "png" });
	return Uint8Array.from(atob(data), character => character.charCodeAt(0));
}

/**
 * The Chrome debugging protocol's side of `BrowserDriver`. It keeps whether
 * the button is down, which Chrome is told with every move.
 */
function chromeDriver(chrome: StartedBrowser): BrowserDriver {
	const { send } = chrome;
	let pressed = false;
	const mouse = (type: string, at: Point, options: { clickCount?: number; modifier?: Modifier | undefined } = {}) =>
		send("Input.dispatchMouseEvent", {
			type, x: at.x, y: at.y, button: type === "mouseMoved" && !pressed ? "none" : "left", buttons: pressed ? 1 : 0,
			clickCount: type === "mouseMoved" ? 0 : options.clickCount ?? 1, modifiers: options.modifier ? MODIFIERS[options.modifier] : 0, pointerType: "mouse",
		});
	return {
		evaluate: chrome.evaluate,
		accessibleName: chrome.accessibleName,
		navigate: chrome.navigate,
		async pointer(steps, modifier) {
			for (const step of steps) {
				if ("move" in step) await mouse("mouseMoved", step.move, { modifier });
				else {
					pressed = "down" in step;
					await mouse(pressed ? "mousePressed" : "mouseReleased", "down" in step ? step.down : step.up, { clickCount: step.clickCount, modifier });
				}
			}
		},
		async wheel(at, deltaY, deltaX) {
			await mouse("mouseMoved", at);
			await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x, y: at.y, deltaX, deltaY, pointerType: "mouse" });
		},
		key: (key, modifier) => chromeKey(send, key, modifier),
		type: text => chromeType(send, text),
		screenshot: () => chromeScreenshot(send),
		resize: async (width, height, scale = 1) => void await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false }),
		navigationError: chromeNavigationError,
		close: chrome.close,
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

/**
 * A built script is kept by the browser, so a test's reload does not fetch and compile the app's scripts again.
 * It cannot go stale: the build's folder is named by a hash of its sources, and each server has a port of its
 * own. Only scripts: with every built file kept, Chrome sometimes did not update what was under the pointer
 * after rows moved, and the commit graph's hover card stayed open (7 of 20 CI runs, issue 1508).
 */
const KEPT = { "cache-control": "max-age=31536000, immutable" };

/** A file of the build, or 404: for no such file, a path that does not decode, and one an encoded ".." would take out of the build. */
async function builtFile(folder: string, pathname: string): Promise<Response> {
	let path: string;
	try {
		path = join(folder, normalize(decodeURIComponent(pathname)));
	} catch {
		return new Response(null, { status: 404 });
	}
	const file = Bun.file(path);
	return path.startsWith(folder) && await file.exists() ? new Response(file, path.endsWith(".js") ? { headers: KEPT } : {}) : new Response(null, { status: 404 });
}

type Send = <Result = unknown>(method: string, params?: Record<string, unknown>) => Promise<Result>;

/**
 * What Chrome answers a call to a page that is navigating, such as one that
 * reloads itself while a check is on its way: the document asked is gone.
 */
const NAVIGATION_ERROR = /Inspected target navigated or closed|Execution context was destroyed|Cannot find context with specified id/;

/** Chrome's message when `error` is its answer for a page that is navigating, else null. */
function chromeNavigationError(error: unknown): string | null {
	return error instanceof Error && NAVIGATION_ERROR.test(error.message) ? error.message : null;
}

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

interface Tab extends Pick<Protocol, "send" | "disconnect"> {
	/** Say what the page used to a recording, before the tab is left (scripts/record/page.ts). */
	recorded(): Promise<void>;
	evaluate<Value>(expression: string): Promise<Value>;
	accessibleName(selector: string): Promise<string>;
	until(expression: string, what: string, patient?: boolean): Promise<void>;
	/** Open `url` in the tab and wait until `ready` is true in it, navigating again when the network change dropped part of the load. */
	navigate(url: string, ready: string, what: string): Promise<void>;
}

/** A tab and how to be done with it, and with the browser when that is its own. */
interface StartedBrowser extends Tab {
	close(): Promise<void>;
}

/** How long a browser gets to say where it listens. On a new CI runner a step starts Chrome once before the tests, so this need not cover a cold disk. */
const BROWSER_START_WAIT = 20_000;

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

/** A Chrome that was started: its process, where its debugging protocol listens, and how to end it. */
interface LaunchedBrowser {
	process: ChildProcess;
	debugUrl: string;
	/** End it and remove its folders (see `stopBrowser`). Every call answers the same one ending. */
	stop(): Promise<void>;
}

/**
 * A headless Chrome, started and listening. It is ended and its folders
 * removed when starting it fails. `still` starts the pinned Chrome with the
 * flags of a page held still.
 */
async function launchBrowser(flags: string[], still: boolean): Promise<LaunchedBrowser> {
	const executable = still ? stillChromePath : chromePath;
	if (executable === null) throw new Error(still ? screensProblem("missing", false)! : "Chrome is not installed.");
	// The temporary folder it was started with: a test may have named another by the time it is ended.
	const temporary = resolve(tmpdir());
	const profile = await mkdtemp(join(temporary, "timber-app-browser-"));
	// A recording follows this browser's pages (scripts/record/page.ts).
	note("browser", profile);
	const browser = spawn(executable, [
		"--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1300,900",
		"--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-component-update",
		"--disable-sync", "--disable-extensions", "--no-sandbox", ...recordingFlags([...still ? STILL_FLAGS : [], ...flags]), "about:blank",
	], { stdio: ["ignore", "ignore", "pipe"] });
	let stopped: Promise<void> | undefined;
	const stop = () => stopped ??= stopBrowser(browser, profile, temporary);
	try {
		return { process: browser, debugUrl: await listening(browser), stop };
	} catch (error) {
		await stop();
		throw error;
	}
}

/** Where the started browser says its debugging protocol listens. */
function listening(browser: ChildProcessByStdio<null, null, Readable>): Promise<string> {
	return new Promise<string>((found, failed) => {
		let seen = "";
		const timer = setTimeout(() => failed(new Error(`The browser did not start in ${BROWSER_START_WAIT / 1000} seconds: ${seen.slice(-600)}`)), BROWSER_START_WAIT);
		const read = (chunk: Buffer) => {
			seen += chunk.toString();
			const match = /DevTools listening on (ws:\/\/\S+)/.exec(seen);
			if (!match) return;
			clearTimeout(timer);
			// The rest is read and dropped: a browser a whole test file shares says a lot.
			browser.stderr.off("data", read);
			browser.stderr.resume();
			found(match[1]!);
		};
		browser.stderr.on("data", read);
		browser.once("exit", () => failed(new Error(`The browser ended early: ${seen.slice(-600)}`)));
	});
}

/** One connection to Chrome's debugging protocol: to the browser itself, or to one tab. */
interface Protocol {
	send: Send;
	/**
	 * Close it from this side. A call still waiting is then left as it is,
	 * never answered: a test may have one nothing awaits. When the other side
	 * closes it, as when Chrome crashes, each call waiting and each one made
	 * after fails.
	 */
	disconnect(): void;
}

/** Open a connection; `heard` gets every event, and `lost` is told when the other side closes it. */
async function openProtocol(url: string, heard: (message: Message) => void, lost: () => void = () => {}): Promise<Protocol> {
	const socket = new WebSocket(url);
	await new Promise<void>((opened, failed) => {
		socket.addEventListener("open", () => opened(), { once: true });
		socket.addEventListener("error", () => failed(new Error("Could not reach the browser.")), { once: true });
	});

	let lastId = 0;
	let disconnected = false;
	let gone: Error | null = null;
	const waiting = new Map<number, { done: (value: unknown) => void; failed: (error: Error) => void }>();
	socket.addEventListener("close", () => {
		if (disconnected) return;
		gone = new Error("The browser closed its connection.");
		for (const entry of waiting.values()) entry.failed(gone);
		waiting.clear();
		lost();
	});
	socket.addEventListener("message", event => {
		const message = JSON.parse(String(event.data)) as Message & { id?: number; result?: unknown; error?: { message: string } };
		if (message.id === undefined) return heard(message);
		const entry = waiting.get(message.id);
		if (!entry) return;
		waiting.delete(message.id);
		// Once the socket is done with these bytes, never inside its callback: a test that went on in there and waited with
		// `expect(...).rejects`, which runs the event loop inside itself, had the next bytes read in the middle of a message,
		// and an answer was lost or cut (issue 1130).
		setImmediate(() => {
			if (message.error) entry.failed(new Error(message.error.message));
			else entry.done(message.result);
		});
	});
	return {
		send: <Result = unknown>(method: string, params: Record<string, unknown> = {}) => new Promise<Result>((done, failed) => {
			if (gone !== null) return failed(gone);
			lastId += 1;
			waiting.set(lastId, { done: done as (value: unknown) => void, failed });
			socket.send(JSON.stringify({ id: lastId, method, params }));
		}),
		disconnect() {
			disconnected = true;
			socket.close();
		},
	};
}

/** One tab, driven over its own connection. */
async function openTab(url: string): Promise<Tab> {
	/**
	 * Requests Chrome gave up with ERR_NETWORK_CHANGED. Chrome drops every
	 * request in flight, even to 127.0.0.1, when the machine's network
	 * interfaces change (a VPN, Docker, a new IPv6 address). Every browser of a
	 * test run sees the same change, so several test files failed at once,
	 * each with a page whose script never ran.
	 */
	let droppedByNetworkChange = 0;
	const recorder = pageRecorder();
	const { send, disconnect } = await openProtocol(url, message => {
		if (message.method === "Network.loadingFailed" && message.params?.errorText === "net::ERR_NETWORK_CHANGED") droppedByNetworkChange += 1;
		recorder?.heard(message);
	});
	await recorder?.start(send);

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

	/** See `untilTrue`: a navigation error answered while the page loads itself again is a check not yet true. */
	async function until(expression: string, what: string, patient = false): Promise<void> {
		await untilTrue({ evaluate, navigationError: chromeNavigationError }, expression, what, patient);
	}

	// A network change can come in a burst, so a dropped load is tried again after a pause, for as long as PAGE_LOAD_WAIT lasts.
	async function navigate(url: string, ready: string, what: string): Promise<void> {
		const deadline = performance.now() + PAGE_LOAD_WAIT;
		await send("Network.enable");
		await recorder?.leave();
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

	return { send, evaluate, accessibleName, until, navigate, disconnect, recorded: () => endPage(recorder) };
}

/** A headless browser of the caller's own with one blank tab; `close` ends it. */
async function startBrowser(flags: string[], still: boolean): Promise<StartedBrowser> {
	const chrome = await launchBrowser(flags, still);
	try {
		const port = new URL(chrome.debugUrl).port;
		const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json() as { webSocketDebuggerUrl: string };
		const tab = await openTab(target.webSocketDebuggerUrl);
		const close = async () => {
			openBrowsers.delete(close);
			await tab.recorded();
			tab.disconnect();
			await chrome.stop();
		};
		openBrowsers.add(close);
		return { ...tab, close };
	} catch (error) {
		await chrome.stop();
		throw error;
	}
}

/**
 * The one Chrome that a test file's phone pages share (issue 1421), from its
 * launch until it is closed or ends. It is among `openBrowsers` for that
 * long, so it is closed after the file.
 */
interface SharedBrowser {
	/** Its own connection, for browser contexts, and the port its tabs are reached on. */
	ready: Promise<{ control: Protocol; port: string }>;
	close(): Promise<void>;
	/** The file's kept page (issue 1480): whether one holds it now, and its context while none does. */
	leased: boolean;
	idle: TabContext | null;
}

/** A browser context of the shared Chrome with its one tab. */
interface TabContext {
	id: string;
	/** Where the tab's debugging protocol listens. */
	address: string;
	dispose(): Promise<void>;
}

let sharedBrowser: SharedBrowser | null = null;

function shareBrowser(): SharedBrowser {
	const launched = launchBrowser([], false);
	const close = async () => {
		// Before anything is waited for: the next page starts a new one, and a late word from this one leaves that alone.
		if (sharedBrowser === browser) sharedBrowser = null;
		const chrome = await launched.catch(() => null);
		await chrome?.stop();
		openBrowsers.delete(close);
	};
	const ready = launched.then(async chrome => {
		chrome.process.once("exit", () => void close());
		const control = await openProtocol(chrome.debugUrl, () => {}, () => void close());
		return { control, port: new URL(chrome.debugUrl).port };
	});
	ready.catch(() => void close());
	const browser: SharedBrowser = { ready, close, leased: false, idle: null };
	openBrowsers.add(close);
	return browser;
}

/** How long a page that is closing gets to hang up: one that is frozen or showing a dialog answers nothing. */
export const HANG_UP_WAIT = 1000;

/**
 * The page's side of `hangUp`, run before any of the page's own script: keeps
 * every WebSocket the page makes in `window.timberTestSockets`. A Proxy, so
 * `WebSocket` keeps its prototype and constants, and a script can still
 * subclass it or patch `send`.
 */
const KEEP_SOCKETS = `window.timberTestSockets = [];
	window.WebSocket = new Proxy(window.WebSocket, {
		construct(target, args, newTarget) {
			const socket = Reflect.construct(target, args, newTarget);
			window.timberTestSockets.push(socket);
			return socket;
		},
	});`;

/**
 * Close the page's WebSockets and wait until the other side has answered, so a
 * server in the test has heard of it when the page's `close` returns, as it had
 * when closing a page ended its Chrome. A context dropped with a socket open is
 * heard of some milliseconds later, after the test has gone on. These are the
 * sockets of the document the tab shows now: leaving one for another, as a
 * reload does, closes its sockets.
 */
async function hangUp(evaluate: Tab["evaluate"]): Promise<void> {
	// A blank tab, or one whose page did not load, has kept none.
	await evaluate(`Promise.all((window.timberTestSockets ?? []).filter(socket => socket.readyState !== socket.CLOSED).map(socket => new Promise(done => {
		socket.addEventListener("close", () => done());
		socket.close();
	})))`);
}

/** A new browser context of the shared Chrome, with a blank tab. */
async function openContext(control: Protocol, port: string): Promise<TabContext> {
	const { browserContextId } = await control.send<{ browserContextId: string }>("Target.createBrowserContext");
	// Fails only when Chrome is gone, and the context with it.
	const dispose = () => control.send("Target.disposeBrowserContext", { browserContextId }).then(() => {}, () => {});
	try {
		const { targetId } = await control.send<{ targetId: string }>("Target.createTarget", { url: "about:blank", browserContextId });
		return { id: browserContextId, address: `ws://127.0.0.1:${port}/devtools/page/${targetId}`, dispose };
	} catch (error) {
		await dispose();
		throw error;
	}
}

/** Whether `work` was done, without failing, in `milliseconds`. */
function doneWithin(milliseconds: number, work: Promise<unknown>): Promise<boolean> {
	return Promise.race([work.then(() => true, () => false), Bun.sleep(milliseconds).then(() => false)]);
}

/** How long the kept tab gets to be put back before its context is dropped instead. */
const PUT_BACK_WAIT = 5000;

/**
 * What a page can keep for its origin, cleared from the kept tab; cookies are
 * cleared apart. "all" takes some 80 milliseconds longer, on what no page here
 * writes. Storage buckets, which no page here makes, are not cleared either.
 */
const KEPT_STORAGE = "local_storage,indexeddb,cache_storage,service_workers,file_systems";

/**
 * Make the kept tab as a new one for the file's next page (issue 1480), over a
 * connection of its own: what the last page's connection emulated, and the
 * scripts it added, went when it disconnected, and a call a test left waiting
 * there stays unanswered instead of failing as the tab navigates. Throws when
 * the tab cannot be made clean: the page opened another tab, or was on more
 * than one origin, whose session storage cannot be reached from one. Session
 * storage written as the page is left (`pagehide`) is not cleared, and an origin
 * left with `location.replace` is in no history entry, so it goes unnoticed.
 * The HTTP cache is kept.
 */
async function putBack(control: Protocol, { id, address }: TabContext): Promise<void> {
	const { targetInfos } = await control.send<{ targetInfos: { type: string; browserContextId?: string }[] }>("Target.getTargets");
	if (targetInfos.filter(target => target.type === "page" && target.browserContextId === id).length !== 1) throw new Error("The page opened another tab.");
	const tab = await openTab(address);
	try {
		await tab.send("Page.enable");
		const { entries } = await tab.send<{ entries: { url: string }[] }>("Page.getNavigationHistory");
		const origins = [...new Set(entries.map(entry => new URL(entry.url).origin).filter(origin => origin !== "null"))];
		if (origins.length > 1) throw new Error("The page was on more than one origin.");
		await tab.evaluate(`sessionStorage.clear(), window.name = ""`);
		await tab.navigate("about:blank", `location.href === "about:blank"`, "the page was left");
		// Here, not after the next page loads: its history is then a new tab's.
		await tab.send("Page.resetNavigationHistory");
		for (const origin of origins) await tab.send("Storage.clearDataForOrigin", { origin, storageTypes: KEPT_STORAGE });
		// Cookies are kept by host, not by origin, so the next server on 127.0.0.1 would get them.
		await control.send("Storage.clearCookies", { browserContextId: id });
	} finally {
		await tab.recorded();
		tab.disconnect();
	}
}

/**
 * Close a tab of the shared Chrome: hang up, then drop its context, or, for the
 * kept tab, which comes with the browser's `control`, put it back.
 */
async function endTab(browser: SharedBrowser, tab: Tab, context: TabContext, control: Protocol | null): Promise<void> {
	// Fails when Chrome is gone, and its sockets with it.
	const hungUp = await doneWithin(HANG_UP_WAIT, hangUp(tab.evaluate));
	await tab.recorded();
	tab.disconnect();
	if (control !== null && hungUp && await doneWithin(PUT_BACK_WAIT, putBack(control, context))) browser.idle = context;
	else await context.dispose();
	if (control !== null) browser.leased = false;
}

/** The tab of `context`, closed by `endTab`. The context is dropped when it cannot be opened. */
async function openIn(browser: SharedBrowser, context: TabContext, control: Protocol | null): Promise<StartedBrowser> {
	try {
		const tab = await openTab(context.address);
		let closed: Promise<void> | undefined;
		return { ...tab, close: () => closed ??= endTab(browser, tab, context, control) };
	} catch (error) {
		await context.dispose();
		throw error;
	}
}

/**
 * A blank tab of the shared Chrome in a browser context of its own, so it
 * starts with no storage, caches, or service workers, and `close` drops the
 * context with all its tabs. Chrome gives each context a window of its own,
 * so two pages open at once are both in front. A shared Chrome that ended
 * before that was heard of is replaced, once.
 *
 * With `keep`, it is the tab the test file keeps (issue 1480): `close` puts it
 * back for the next one instead (`putBack`). One asked for while another holds
 * it is a tab like any other.
 */
async function openSharedTab(keep = false, again = true): Promise<StartedBrowser> {
	const browser = sharedBrowser ??= shareBrowser();
	// Claimed before anything is waited for, so two asked for at once do not both get it.
	const kept = keep && !browser.leased;
	if (kept) browser.leased = true;
	const { control, port } = await browser.ready;
	try {
		const context = (kept ? browser.idle : null) ?? await openContext(control, port);
		if (kept) browser.idle = null;
		return await openIn(browser, context, kept ? control : null);
	} catch (error) {
		if (kept) browser.leased = false;
		const answers = await control.send("Browser.getVersion").then(() => true, () => false);
		if (answers || !again) throw error;
		await browser.close();
		return openSharedTab(keep, false);
	}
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
	/** Wait until an expression is true in the page; a promise is waited for, and what it resolves to is tested. Throws with `what` when it never is, after about 5 seconds; with `patient` it never gives up, and the test's own time limit ends it, as it ends a wait on a promise that never settles. */
	until(expression: string, what: string, patient?: boolean): Promise<void>;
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
	/** A press of a mouse's left button at `at`, drawn to `to` when given, and let go. */
	mouse(at: { x: number; y: number }, to?: { x: number; y: number }): Promise<void>;
	/** Two fingers side by side around `at`, put down one after the other, drawn from `from` to `to` pixels apart in steps, and held there: a pinch, as the browser itself hears it. `finger.up` lifts them. */
	pinch(at: { x: number; y: number }, from: number, to: number): Promise<void>;
	/** Come back to the page from a tab it opened, which Chrome shows instead: a page behind another draws nothing and takes no touch. */
	comeBack(): Promise<void>;
	/** Type text into whatever has the keyboard. */
	type(text: string): Promise<void>;
	/** Press a key and let it go, as a keyboard with keys does, and as an iPhone's does for Backspace and Return. */
	press(key: Key, modifier?: Modifier): Promise<void>;
	/** The word an Android keyboard is composing, as it stands now. `type` ends it with its last text. */
	compose(text: string): Promise<void>;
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
	/** Lay the page out at a phone this wide, 844 high unless `height` says otherwise, as a phone of that size would. */
	resize(width: number, height?: number): Promise<void>;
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
	/** More command line flags for Chrome. A page with any has a Chrome of its own. */
	flags?: string[];
	/** The phone's pixels to a CSS pixel: 3, as an iPhone has, unless given. */
	scale?: number;
	/** Hold the page still for a screenshot (./still.ts), in a Chrome of its own. */
	still?: boolean;
	/** Run after the browser is closed, such as stopping the server that served the page. */
	onClose?: () => Promise<void>;
	/** Use the tab the test file keeps: see `openKeptPhonePage`. */
	keep?: boolean;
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
 * `openPhonePage` in the one tab the test file keeps (issue 1480): `close`
 * puts it back for the next call instead of ending it, so the next one costs a
 * page load and no new tab. It starts as a new page does, but for the HTTP
 * cache. A test whose subject is how a page first loads or pairs takes a page
 * of its own with `openPhonePage`.
 */
export async function openKeptPhonePage(url: string, options: Pick<PhoneOptions, "before"> = {}): Promise<PhonePage> {
	return openPhonePage(url, { ...options, keep: true });
}

/**
 * Open `url` as a phone would, in a browser context of the test file's shared
 * Chrome, or with `flags` or `still` in a Chrome of its own (`flags` are more command line flags for Chrome,
 * such as `--ignore-certificate-errors` for a test's own certificate): 390 by 844, mobile, touch, a phone's user
 * agent, and with `crypto.subtle` and `crypto.randomUUID` taken off
 * Crypto.prototype before any script of the page runs, as on a phone's plain
 * http page. (A test's 127.0.0.1 counts as secure, so they are there otherwise.)
 */
export async function openPhonePage(url: string, options: PhoneOptions = {}): Promise<PhonePage> {
	const flags = options.flags ?? [];
	const own = flags.length > 0 || options.still === true;
	const { send, evaluate, until, navigate, close: closeBrowser } = own ? await startBrowser(flags, options.still === true) : await openSharedTab(options.keep === true);
	const close = async () => {
		await closeBrowser();
		await options.onClose?.();
	};
	const scale = options.scale ?? 3;

	/**
	 * Lay the page out at this size, its orientation to match. Always named: the one named last stays with the tab,
	 * also for the next page of the kept one (`openKeptPhonePage`).
	 */
	const layOut = (width: number, height: number) => send("Emulation.setDeviceMetricsOverride", {
		width, height, deviceScaleFactor: scale, mobile: true,
		screenOrientation: height >= width ? { type: "portraitPrimary", angle: 0 } : { type: "landscapePrimary", angle: 90 },
	});

	/** Make the blank tab a phone's, before it opens anything. */
	async function emulatePhone(): Promise<void> {
		await send("Page.enable");
		await send("Runtime.enable");
		if (options.still) await holdStill(send);
		await layOut(390, 844);
		await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
		await send("Emulation.setUserAgentOverride", { userAgent: PHONE_USER_AGENT, platform: "iPhone" });
		await send("Page.addScriptToEvaluateOnNewDocument", {
			// Also keeps every text frame the page sends on a WebSocket, in window.sentFrames, for tests of what crosses the wire.
			source: `delete Crypto.prototype.subtle; delete Crypto.prototype.randomUUID;
				window.sentFrames = [];
				const realSend = WebSocket.prototype.send;
				WebSocket.prototype.send = function (data) { window.sentFrames.push(String(data)); return realSend.call(this, data); };
				${KEEP_SOCKETS}
				${TAP_GUARD}`,
		});
		// Script that runs before the page's own, when a test needs to watch what the page does (a WebSocket, say).
		if (options.before !== undefined) await send("Page.addScriptToEvaluateOnNewDocument", { source: options.before });
	}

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
		await emulatePhone();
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
			await layOut(width, height);
			await send("Emulation.setSafeAreaInsetsOverride", { insets: small ? { top: 0, left: 0, right: 0, bottom: 0 } : notched });
			await until(`innerWidth === ${width} && innerHeight === ${height}`, `the page was ${width} by ${height}`);
			await evaluate(FRAMES);
		},
		async keyboard(pixels) {
			await evaluate(`(() => {
				const viewport = window.visualViewport;
				if (window.timberTestKeyboard === undefined) {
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
		async mouse(at, to = at) {
			const mouse = (type: string, point: { x: number; y: number }) => send("Input.dispatchMouseEvent", { type, x: point.x, y: point.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
			await mouse("mousePressed", at);
			if (to !== at) await mouse("mouseMoved", to);
			await mouse("mouseReleased", to);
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
		async pinch(at, from, to) {
			const fingers = (apart: number) => [{ x: at.x - apart / 2, y: at.y, id: 1 }, { x: at.x + apart / 2, y: at.y, id: 2 }];
			await touch("touchStart", fingers(from).slice(0, 1));
			await touch("touchStart", fingers(from));
			for (let step = 1; step <= 10; step += 1) await touch("touchMove", fingers(from + (to - from) * step / 10));
		},
		async comeBack() {
			await send("Page.bringToFront");
			await until(`document.visibilityState === "visible"`, "the page was in front again");
		},
		type: text => chromeType(send, text),
		press: (key, modifier) => chromeKey(send, key, modifier),
		compose: async text => void await send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length }),
		screenshot: () => chromeScreenshot(send),
		async colorScheme(scheme) {
			await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
		},
		async resize(width, height = 844) {
			await layOut(width, height);
		},
		close,
	};
}
