import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";

/*
 * The phone tests' tap (issue 697): a tap measures its element and then touches that point, so a page that moves the
 * element between the two took the click somewhere else. These pages move it on purpose, right after it is measured,
 * before the touch can arrive, and the tap must still click only what it names.
 */

/**
 * Two buttons, 40px each, at the top: "top" and "target", and a disabled "off" below. Every click is kept in
 * `window.clicks`. With `?moves=<n>`, the first n measures of "target" put another 40px above both buttons
 * once the measure is done, so the touch lands on "top".
 */
const PAGE = `<!doctype html><html><head><meta name="viewport" content="width=device-width"><style>
	body { margin: 0; } button, div { display: block; width: 100%; height: 40px; margin: 0; border: 0; }
</style></head><body>
<button id="top">top</button><button id="target">target</button><button id="off" disabled>off</button>
<script>
	window.clicks = [];
	for (const button of document.querySelectorAll("button")) button.addEventListener("click", () => window.clicks.push(button.id));
	let moves = Number(new URLSearchParams(location.search).get("moves") ?? 0);
	const target = document.querySelector("#target");
	const measure = target.getBoundingClientRect.bind(target);
	target.getBoundingClientRect = () => {
		const box = measure();
		if (moves > 0) {
			moves -= 1;
			setTimeout(() => document.body.prepend(Object.assign(document.createElement("div"), { className: "spacer" })), 0);
		}
		return box;
	};
</script></body></html>`;

const RELOADING = `<!doctype html><html><body><script>
	sessionStorage.loads = String(Number(sessionStorage.loads ?? 0) + 1);
	if (Number(sessionStorage.loads) < 5) setTimeout(() => location.reload(), 20);
</script></body></html>`;

let server: Bun.Server<undefined>;
let phone: PhonePage | null = null;

beforeAll(() => {
	server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: request => new Response(new URL(request.url).pathname === "/reloading" ? RELOADING : PAGE, { headers: { "content-type": "text/html" } }),
	});
});

afterAll(async () => {
	await server.stop(true);
});

afterEach(async () => {
	await phone?.close();
	phone = null;
});

const open = async (path: string) => (phone = await openPhonePage(`http://127.0.0.1:${server.port}${path}`));
const clicks = () => phone!.evaluate<string[]>(`window.clicks`);

describe.skipIf(browserPath === null)("a tap on the phone page", () => {
	test("whose element moved after it was measured clicks nothing else, and is made again where the element is now", async () => {
		await open("/?moves=1");
		await phone!.tap("#target");
		expect(await clicks()).toEqual(["target"]);
		expect(await phone!.evaluate(`document.querySelectorAll(".spacer").length`)).toBe(1);
	});

	test("that keeps landing elsewhere fails, naming what it landed on, and clicks nothing", async () => {
		await open("/?moves=5");
		await expect(phone!.tap("#target")).rejects.toThrow(/^A tap on #target landed elsewhere 5 times, last on <button id="top">top<\/button>$/);
		expect(await clicks()).toEqual([]);
	});

	test("on a disabled control, which gets no click, returns, and does not judge the next tap's click", async () => {
		await open("/");
		await phone!.tap("#off");
		expect(await phone!.evaluate(`window.timberTestTap`)).toBeNull();
		await phone!.tap("#top");
		expect(await clicks()).toEqual(["top"]);
	});
});

describe.skipIf(browserPath === null)("a check on a page that loads itself again", () => {
	test("waits across the reloads", async () => {
		await open("/reloading");
		await phone!.until(`sessionStorage.loads === "5"`, "the page loaded itself five times");
	});
});
