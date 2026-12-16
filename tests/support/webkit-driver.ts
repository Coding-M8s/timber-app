import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserDriver } from "./browser";
import { webDriverKeyPress, webDriverPointer, webDriverText, type PointerStep, type WebDriverSources } from "./browser-input";
import { openBrowsers } from "./open-browsers";

/**
 * The browser tests on WebKitGTK, the engine the desktop app draws with on
 * Linux (docs/decisions/0003-webkit-browser-tests.md). WebKitWebDriver, from the
 * webkit2gtk-driver package, starts WebKitGTK's MiniBrowser in automation
 * mode and drives it over W3C WebDriver: script, the pointer, the wheel, and
 * keys, each sent into the web view as a GTK event.
 */

/** The MiniBrowser of WebKitGTK 4.1, where Debian, Ubuntu, Fedora, and Arch put it, unless MINIBROWSER_BIN names one. */
const MINIBROWSER_PLACES = [
	"/usr/lib/webkit2gtk-4.1/MiniBrowser",
	"/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser",
	"/usr/lib/aarch64-linux-gnu/webkit2gtk-4.1/MiniBrowser",
	"/usr/libexec/webkit2gtk-4.1/MiniBrowser",
];

/**
 * WebKitWebDriver and the MiniBrowser it starts, or null when either is missing: named by WEBKIT_WEBDRIVER_BIN and
 * MINIBROWSER_BIN in `environment`, else found on PATH and in `places`.
 */
export function findWebKit(environment: Record<string, string | undefined> = process.env, places = MINIBROWSER_PLACES): { driver: string; miniBrowser: string } | null {
	const driver = environment.WEBKIT_WEBDRIVER_BIN || Bun.which("WebKitWebDriver", { PATH: environment.PATH ?? "" });
	const miniBrowser = environment.MINIBROWSER_BIN || places.find(place => Bun.file(place).size > 0);
	return driver && miniBrowser ? { driver, miniBrowser } : null;
}

/** How long WebKitWebDriver gets to answer its status, and a page to load. */
const START_WAIT = 20_000;

/** A press this soon after another at the same place, within GTK's double-click distance, would count as a double click. */
const DOUBLE_CLICK_WAIT = 500;
const DOUBLE_CLICK_DISTANCE = 5;

/** Two of the page's frames, so a scroll WebKit made away from the page's thread shows in it. */
const FRAMES_SCRIPT = "new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(null))))";

/** WebDriver's key for an element in an answer. */
const ELEMENT_KEY = "element-6066-11e4-a52e-4f735466cecf";

/** A free port on 127.0.0.1 for WebKitWebDriver, which cannot pick its own. */
function freePort(): number {
	const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
	const { port } = listener;
	listener.stop(true);
	return port;
}

/**
 * The script for WebDriver's Execute Async Script that evaluates an expression
 * in the page's global scope, as Chrome's Runtime.evaluate does, and answers
 * its value or the error it threw. A promise is waited for. JavaScriptCore's
 * `stack` lists only the frames, so the error itself comes first. Unlike
 * Runtime.evaluate, `undefined` answers null, and `let` and `const` last for
 * one call.
 */
export const EVALUATE_SCRIPT = `const expression = arguments[0];
const done = arguments[arguments.length - 1];
Promise.resolve().then(() => (0, eval)(expression)).then(
	value => done({ value: value === undefined ? null : value }),
	error => done({ error: error && error.stack ? String(error) + "\\n" + error.stack : String(error) }),
);`;

/** Start WebKitWebDriver and a MiniBrowser through it, with one blank page the size of Chrome's test window. */
export async function startWebKit(driver: string, miniBrowser: string): Promise<BrowserDriver> {
	const profile = await mkdtemp(join(tmpdir(), "timber-app-webkit-"));
	const port = freePort();
	// The MiniBrowser keeps its caches and data in the XDG folders, here in the profile, removed after.
	const process_ = spawn(driver, [`--port=${port}`], {
		stdio: ["ignore", "ignore", "pipe"],
		env: { ...process.env, XDG_CACHE_HOME: join(profile, "cache"), XDG_DATA_HOME: join(profile, "data"), XDG_CONFIG_HOME: join(profile, "config") },
	});
	let errors = "";
	process_.stderr.on("data", (chunk: Buffer) => (errors += chunk.toString()));
	const base = `http://127.0.0.1:${port}`;
	let session = "";
	const stop = () => stopWebKit(base, session, process_, profile);
	try {
		await waitForDriver(base, process_, () => errors);
		session = await newSession(base, miniBrowser);
	} catch (error) {
		await stop();
		throw error;
	}
	const webkit = webKitDriver(`${base}/session/${session}`, async () => {
		openBrowsers.delete(webkit.close);
		await stop();
	});
	openBrowsers.add(webkit.close);
	try {
		await webkit.resize(1300, 900);
	} catch (error) {
		await webkit.close();
		throw error;
	}
	return webkit;
}

async function waitForDriver(base: string, driver: ChildProcess, errors: () => string): Promise<void> {
	const deadline = performance.now() + START_WAIT;
	while (performance.now() < deadline) {
		if (driver.exitCode !== null || driver.signalCode !== null) throw new Error(`WebKitWebDriver ended early: ${errors().slice(0, 300)}`);
		const ready = await fetch(`${base}/status`).then(response => response.ok, () => false);
		if (ready) return;
		await Bun.sleep(50);
	}
	throw new Error(`WebKitWebDriver did not start: ${errors().slice(0, 300)}`);
}

async function newSession(base: string, miniBrowser: string): Promise<string> {
	const answer = await webDriver<{ sessionId: string }>(base, "POST", "/session", {
		// No time limit on a script, as Chrome's Runtime.evaluate has none: the test's own limit applies.
		capabilities: { alwaysMatch: { browserName: "MiniBrowser", timeouts: { script: null }, "webkitgtk:browserOptions": { binary: miniBrowser, args: ["--automation"] } } },
	});
	return answer.sessionId;
}

/** One WebDriver call: its value, or an error with WebDriver's own message. */
async function webDriver<Value>(base: string, method: "GET" | "POST" | "DELETE", path: string, body?: unknown, timeout?: number): Promise<Value> {
	const response = await fetch(`${base}${path}`, {
		method,
		...(timeout === undefined ? {} : { signal: AbortSignal.timeout(timeout) }),
		...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
	});
	const answer = await response.json() as { value: Value & { error?: string; message?: string } };
	if (!response.ok) throw new Error(`WebDriver ${method} ${path}: ${answer.value.error}: ${answer.value.message}`);
	return answer.value;
}

/** How long ending the session, and then WebKitWebDriver, may take before it is killed. */
const STOP_WAIT = 5000;

/** End the session, which closes the MiniBrowser, then WebKitWebDriver, and remove the profile. */
async function stopWebKit(base: string, session: string, driver: ChildProcess, profile: string): Promise<void> {
	if (session !== "") await webDriver(base, "DELETE", `/session/${session}`, undefined, STOP_WAIT).catch(() => {});
	if (driver.exitCode === null && driver.signalCode === null) {
		const ended = new Promise(done => driver.once("exit", done));
		driver.kill();
		const timer = setTimeout(() => driver.kill("SIGKILL"), STOP_WAIT);
		await ended;
		clearTimeout(timer);
	}
	await rm(profile, { recursive: true, force: true }).catch(() => {});
}

/**
 * What WebKitWebDriver answers a script sent to a page that is loading or
 * gone, as when the page loads itself again while a check is on its way.
 */
const NAVIGATION_ERROR = /^WebDriver POST \S+: (no such window|no such frame):/;

/** The driver for one session at `session` (its URL), closed by `close`. */
function webKitDriver(session: string, close: () => Promise<void>): BrowserDriver {
	const call = <Value = unknown>(method: "GET" | "POST", path: string, body?: unknown) => webDriver<Value>(session, method, path, body);
	const perform = (sources: WebDriverSources) => call("POST", "/actions", { actions: sources });
	let lastPress = { x: Number.NaN, y: Number.NaN, at: 0 };
	/**
	 * Each wheel turn has a wheel source of its own: WebKitWebDriver 2.52 sends a source's last delta back
	 * negated before its next one, so a second turn of 100 down scrolled 100 up and then 100 down.
	 */
	let wheels = 0;

	async function evaluate<Value>(expression: string): Promise<Value> {
		const answer = await call<{ value?: Value; error?: string }>("POST", "/execute/async", { script: EVALUATE_SCRIPT, args: [expression] });
		if (answer.error !== undefined) throw new Error(answer.error);
		return answer.value as Value;
	}

	/** Wait out WebKit's double-click time when a single press would come too soon after the last at the same place. */
	async function apartFromLastPress(steps: PointerStep[]): Promise<void> {
		const press = steps.find(step => "down" in step);
		if (!press) return;
		const near = Math.hypot(press.down.x - lastPress.x, press.down.y - lastPress.y) <= DOUBLE_CLICK_DISTANCE;
		const wait = lastPress.at + DOUBLE_CLICK_WAIT - performance.now();
		if (press.clickCount === 1 && near && wait > 0) await Bun.sleep(wait);
	}

	/** Remember the last press of steps just performed, and when they ended. */
	function pressed(steps: PointerStep[]): void {
		const press = steps.findLast(step => "down" in step);
		if (press) lastPress = { x: press.down.x, y: press.down.y, at: performance.now() };
	}

	const driver: BrowserDriver = {
		evaluate,
		async accessibleName(selector) {
			const element = await call<Record<string, string>>("POST", "/element", { using: "css selector", value: selector }).catch((error: unknown) => {
				if (error instanceof Error && error.message.includes(": no such element:")) return null;
				throw error;
			});
			if (element === null) throw new Error(`Nothing matches ${selector}`);
			return call<string>("GET", `/element/${element[ELEMENT_KEY]}/computedlabel`);
		},
		async navigate(url, ready, what) {
			await call("POST", "/url", { url });
			const deadline = performance.now() + START_WAIT;
			while (performance.now() < deadline) {
				if (await evaluate<boolean>(`Boolean(${ready})`)) return;
				await Bun.sleep(25);
			}
			throw new Error(`Never happened: ${what}`);
		},
		async pointer(steps, modifier) {
			await apartFromLastPress(steps);
			await perform(webDriverPointer(steps, modifier));
			pressed(steps);
		},
		async wheel(at, deltaY, deltaX) {
			const x = Math.round(at.x);
			const y = Math.round(at.y);
			await perform([
				...webDriverPointer([{ move: { x, y } }]),
				{ type: "wheel", id: `wheel-${++wheels}`, actions: [{ type: "pause" }, { type: "scroll", x, y, deltaX: Math.round(deltaX), deltaY: Math.round(deltaY), origin: "viewport" }] },
			]);
			// WebKit scrolls on its own thread and shows the new position a frame or two later; Chrome has it when the call returns.
			await evaluate(FRAMES_SCRIPT);
		},
		key: (key, modifier) => perform(webDriverKeyPress(key, modifier)).then(() => {}),
		type: text => perform(webDriverText(text)).then(() => {}),
		navigationError: error => error instanceof Error && NAVIGATION_ERROR.test(error.message) ? error.message : null,
		async screenshot() {
			const data = await call<string>("GET", "/screenshot");
			return Uint8Array.from(atob(data), character => character.charCodeAt(0));
		},
		/** WebDriver sizes the window, so the page is made the size asked by taking off what the window's frame adds. */
		async resize(width, height) {
			for (let attempt = 0; attempt <= 5; attempt += 1) {
				const [innerWidth, innerHeight] = await evaluate<[number, number]>("[innerWidth, innerHeight]");
				if (innerWidth === width && innerHeight === height) return;
				if (attempt === 5) break;
				const window = await call<{ width: number; height: number }>("GET", "/window/rect");
				await call("POST", "/window/rect", { width: window.width + width - innerWidth, height: window.height + height - innerHeight });
				await Bun.sleep(50);
			}
			throw new Error(`The page was never ${width} by ${height}; the screen may be too small.`);
		},
		close,
	};
	return driver;
}
