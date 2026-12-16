import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { BrowserDriver } from "./support/browser";
import { EVALUATE_SCRIPT, findWebKit, startWebKit } from "./support/webkit-driver";

/**
 * The WebKit driver of the browser tests (issue 930) against a stand-in for
 * WebKitWebDriver (fixtures/webkit-driver/fake-webdriver.ts), which records
 * every call: what each of the driver's steps asks WebDriver for. The real
 * WebKit runs in `bun run test:webkit` and the webkit job in CI.
 */

interface Call { method: string; path: string; body: Record<string, unknown>; at: number }

const folder = mkdtempSync(join(tmpdir(), "timber-fake-webdriver-"));
const log = join(folder, "calls.jsonl");
const driverPath = join(folder, "WebKitWebDriver");
const fixture = resolve(import.meta.dir, "fixtures/webkit-driver/fake-webdriver.ts");
let driver: BrowserDriver;

const calls = (): Call[] => readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line) as Call);
const callsAfter = (count: number) => calls().slice(count);
const profiles = () => new Set(readdirSync(tmpdir()).filter(name => name.startsWith("timber-app-webkit-")));

// The stand-in is a shell script, which Windows cannot start.
describe.skipIf(process.platform === "win32")("the WebKit driver against a stand-in WebKitWebDriver", () => {
	beforeAll(async () => {
		writeFileSync(driverPath, `#!/bin/sh\nexec "${process.execPath}" "${fixture}" "$@"\n`);
		chmodSync(driverPath, 0o755);
		process.env.FAKE_WEBDRIVER_LOG = log;
		driver = await startWebKit(driverPath, "/usr/lib/fake/MiniBrowser");
	});

	afterAll(async () => {
		await driver?.close();
		rmSync(folder, { recursive: true, force: true });
	});

	test("WebKit is found by the variables that name it, else on PATH and in MiniBrowser's places, and is missing without both", () => {
		expect(findWebKit({ WEBKIT_WEBDRIVER_BIN: "/opt/driver", MINIBROWSER_BIN: "/opt/mini" }, [])).toEqual({ driver: "/opt/driver", miniBrowser: "/opt/mini" });
		expect(findWebKit({ PATH: folder }, [log, driverPath])).toEqual({ driver: driverPath, miniBrowser: log });
		expect(findWebKit({ PATH: folder }, [join(folder, "none")])).toBeNull();
		expect(findWebKit({ PATH: "", MINIBROWSER_BIN: "/opt/mini" }, [])).toBeNull();
	});

	test("a session starts MiniBrowser in automation mode, and the page is made Chrome's 1300 by 900 by taking off the window's frame", () => {
		const session = calls().find(call => call.path === "/session")!;
		expect(session.body).toEqual({ capabilities: { alwaysMatch: { browserName: "MiniBrowser", timeouts: { script: null }, "webkitgtk:browserOptions": { binary: "/usr/lib/fake/MiniBrowser", args: ["--automation"] } } } });
		const sized = calls().filter(call => call.method === "POST" && call.path.endsWith("/window/rect"));
		expect(sized.map(call => call.body)).toEqual([{ width: 1300, height: 938 }]);
	});

	test("the evaluating script is JavaScript the page can run, and answers an error with its message first", async () => {
		const run = new Function(EVALUATE_SCRIPT) as (expression: string, done: (answer: unknown) => void) => void;
		const answer = await new Promise(done => run("null.missing", done));
		expect((answer as { error: string }).error).toStartWith("TypeError: ");
		expect(await new Promise(done => run("void 0", done))).toEqual({ value: null });
	});

	test("an expression is evaluated by the page's global eval, its value answered and its error thrown", async () => {
		const before = calls().length;
		expect(await driver.evaluate<string>("document.title")).toBe("evaluated document.title");
		const [call] = callsAfter(before);
		expect(call!.body).toEqual({ script: EVALUATE_SCRIPT, args: ["document.title"] });
		await expect(driver.evaluate("throw new Error()")).rejects.toThrow("Error: thrown in the page");
		// An answer for a page that is navigating is told apart from any other error.
		const navigating = await driver.evaluate("navigating").catch((error: unknown) => error);
		expect(driver.navigationError(navigating)).toContain("no such window");
		expect(driver.navigationError(new Error("a real failure"))).toBeNull();
	});

	test("an accessible name is the element's computed label; nothing matching throws", async () => {
		expect(await driver.accessibleName("button.close")).toBe("Close the dialog");
		await expect(driver.accessibleName("#missing")).rejects.toThrow("Nothing matches #missing");
	});

	test("each turn of the wheel has its own wheel source, moved there first and waited for two frames", async () => {
		const before = calls().length;
		await driver.wheel({ x: 10.4, y: 20.6 }, 100, 0);
		await driver.wheel({ x: 10.4, y: 20.6 }, 100, -30);
		const turns = callsAfter(before).filter(call => call.path.endsWith("/actions")).map(call => call.body.actions as { type: string; id: string; actions: unknown[] }[]);
		expect(turns).toHaveLength(2);
		const wheels = turns.map(sources => sources.find(source => source.type === "wheel")!);
		expect(wheels[0]!.id).not.toBe(wheels[1]!.id);
		expect(wheels[0]!.actions).toEqual([{ type: "pause" }, { type: "scroll", x: 10, y: 21, deltaX: 0, deltaY: 100, origin: "viewport" }]);
		expect(wheels[1]!.actions.at(-1)).toMatchObject({ deltaX: -30, deltaY: 100 });
		const frames = callsAfter(before).filter(call => call.path.endsWith("/execute/async"));
		expect(frames.map(call => (call.body.args as string[])[0])).toEqual([expect.stringContaining("requestAnimationFrame"), expect.stringContaining("requestAnimationFrame")]);
	});

	test("a single click right after another at the same place waits out the double-click time; a double click does not", async () => {
		const at = { x: 40, y: 40 };
		const click = [{ move: at }, { down: at, clickCount: 1 }, { up: at, clickCount: 1 }];
		const before = calls().length;
		await driver.pointer(click);
		await driver.pointer(click);
		await driver.pointer([{ down: at, clickCount: 2 }, { up: at, clickCount: 2 }]);
		const [first, second, double] = callsAfter(before).filter(call => call.path.endsWith("/actions"));
		expect(second!.at - first!.at).toBeGreaterThanOrEqual(450);
		expect(double!.at - second!.at).toBeLessThan(450);
	});

	test("keys and text: a key press and typed text go as key actions", async () => {
		const before = calls().length;
		await driver.key("Escape");
		await driver.type("a\n");
		const [press, text] = callsAfter(before);
		expect(press!.body).toEqual({ actions: [{ type: "key", id: "keyboard", actions: [{ type: "keyDown", value: "\uE00C" }, { type: "keyUp", value: "\uE00C" }] }] });
		expect(text!.body).toEqual({ actions: [{ type: "key", id: "keyboard", actions: [{ type: "keyDown", value: "a" }, { type: "keyUp", value: "a" }, { type: "keyDown", value: "\uE007" }, { type: "keyUp", value: "\uE007" }] }] });
	});

	test("a screenshot is the PNG's bytes, and navigating opens the address and waits until the page is ready", async () => {
		expect(new TextDecoder().decode(await driver.screenshot())).toBe("PNG");
		const before = calls().length;
		await driver.navigate("http://127.0.0.1:1/page.html", "window.ready", "the page loaded");
		const [open, ready] = callsAfter(before);
		expect(open!.body).toEqual({ url: "http://127.0.0.1:1/page.html" });
		expect((ready!.body.args as string[])[0]).toBe("Boolean(window.ready)");
	});

	test("closing ends the session and removes the profile", async () => {
		const before = profiles();
		const other = await startWebKit(driverPath, "/usr/lib/fake/MiniBrowser");
		const made = [...profiles()].filter(name => !before.has(name));
		expect(made).toHaveLength(1);
		const count = calls().length;
		await other.close();
		expect(callsAfter(count).map(call => `${call.method} ${call.path}`)).toContain("DELETE /session/fake");
		expect(existsSync(join(tmpdir(), made[0]!))).toBe(false);
	});

	test("a WebKitWebDriver that ends at once fails the start with what it said, and leaves no profile", async () => {
		const broken = join(folder, "broken");
		writeFileSync(broken, "#!/bin/sh\necho 'cannot open display' >&2\nexit 1\n");
		chmodSync(broken, 0o755);
		const before = profiles();
		await expect(startWebKit(broken, "/usr/lib/fake/MiniBrowser")).rejects.toThrow("cannot open display");
		expect([...profiles()].filter(name => !before.has(name))).toEqual([]);
	});
});
