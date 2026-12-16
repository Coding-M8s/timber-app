// A stand-in for WebKitWebDriver in tests/webkit-driver.test.ts: answers the W3C WebDriver calls
// tests/support/webkit-driver.ts makes, on the --port it is given, and writes each call as a JSON line to
// FAKE_WEBDRIVER_LOG. Its page is a window 800 by 500 whose page is 38 pixels shorter, as MiniBrowser's is.
import { appendFileSync } from "node:fs";

const port = Number(process.argv.find(argument => argument.startsWith("--port="))?.slice("--port=".length));
const log = process.env.FAKE_WEBDRIVER_LOG!;
const FRAME = 38;
const ELEMENT_KEY = "element-6066-11e4-a52e-4f735466cecf";
let window = { width: 800, height: 500 };

const ok = (value: unknown) => Response.json({ value });
const failed = (status: number, error: string) => Response.json({ value: { error, message: `${error} (fake)` } }, { status });

/** The page's answer to each kind of expression the tests send, by the first match; anything else is echoed. */
const ANSWERS: [(expression: string) => boolean, () => Response][] = [
	[expression => expression === "[innerWidth, innerHeight]", () => ok({ value: [window.width, window.height - FRAME] })],
	[expression => expression.includes("throw"), () => ok({ error: "Error: thrown in the page" })],
	[expression => expression.includes("navigating"), () => failed(404, "no such window")],
	[expression => expression.startsWith("Boolean("), () => ok({ value: true })],
	[expression => expression.includes("requestAnimationFrame"), () => ok({ value: null })],
];

function evaluate(expression: string): Response {
	const answer = ANSWERS.find(([matches]) => matches(expression));
	return answer ? answer[1]() : ok({ value: `evaluated ${expression}` });
}

const routes: Record<string, (body: Record<string, unknown>) => Response> = {
	"GET /status": () => ok({ ready: true }),
	"POST /session": () => ok({ sessionId: "fake", capabilities: {} }),
	"DELETE /session/fake": () => ok(null),
	"POST /session/fake/url": () => ok(null),
	"POST /session/fake/actions": () => ok(null),
	"POST /session/fake/execute/async": body => evaluate((body.args as string[])[0]!),
	"GET /session/fake/window/rect": () => ok({ x: 0, y: 0, ...window }),
	"POST /session/fake/window/rect": body => {
		window = { width: body.width as number, height: body.height as number };
		return ok({ x: 0, y: 0, ...window });
	},
	"POST /session/fake/element": body => body.value === "#missing" ? failed(404, "no such element") : ok({ [ELEMENT_KEY]: "found" }),
	"GET /session/fake/element/found/computedlabel": () => ok("Close the dialog"),
	"GET /session/fake/screenshot": () => ok(btoa("PNG")),
};

Bun.serve({
	port,
	hostname: "127.0.0.1",
	async fetch(request) {
		const { pathname } = new URL(request.url);
		const text = await request.text();
		const body = text === "" ? {} : JSON.parse(text) as Record<string, unknown>;
		appendFileSync(log, `${JSON.stringify({ method: request.method, path: pathname, body, at: Date.now() })}\n`);
		const route = routes[`${request.method} ${pathname}`];
		return route ? route(body) : failed(404, "unknown command");
	},
});
