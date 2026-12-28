import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readlinkSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { HANG_UP_WAIT, type PhonePage, browserPath, openKeptPhonePage, openPhonePage, stillChromePath } from "./support/browser";
import { closeOpenBrowsers } from "./support/open-browsers";
import { windows } from "./support/runtime";

/**
 * The phone pages of a test file share one Chrome (issue 1421), each in a
 * browser context of its own, so nothing is kept from one page to the next
 * and two open at once leave each other alone. The file's kept page
 * (issue 1480) is one tab used again and again, made as new in between.
 */

const PAGE = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<button id="tap" style="display: block; width: 200px; height: 60px" onclick="window.taps = (window.taps || 0) + 1">Tap</button>
<a id="open" href="/" target="_blank" style="display: block; width: 200px; height: 60px">Open</a>`;

let server: Bun.Server<undefined>;
let url: string;
/** How many of the pages' WebSockets the server has heard close. */
let hungUp = 0;
/** How many times /cached was asked of the server: a tab that is kept asks once. */
let fetched = 0;
beforeAll(() => {
	server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch(request, self) {
			const { pathname } = new URL(request.url);
			if (pathname === "/socket") return self.upgrade(request, { data: undefined }) ? undefined : new Response(null, { status: 400 });
			if (pathname === "/cached") {
				fetched += 1;
				return new Response("yes", { headers: { "cache-control": "max-age=60" } });
			}
			if (pathname === "/worker.js") return new Response("", { headers: { "content-type": "text/javascript" } });
			return new Response(PAGE, { headers: { "content-type": "text/html" } });
		},
		websocket: {
			message() {},
			close() {
				hungUp += 1;
			},
		},
	});
	url = `http://127.0.0.1:${server.port}/`;
});
afterAll(async () => {
	await server.stop(true);
});

/** The test's temporary folder, named short: Chrome's socket in it must stay within 108 characters. */
let base: string;
let before: string | undefined;
beforeEach(async () => {
	// A Chrome another test started would not be counted here.
	await closeOpenBrowsers();
	before = process.env.TMPDIR;
	base = realpathSync(mkdtempSync(join(tmpdir(), "ts-")));
	process.env.TMPDIR = base;
});
afterEach(async () => {
	await closeOpenBrowsers();
	if (before === undefined) delete process.env.TMPDIR;
	else process.env.TMPDIR = before;
	rmSync(base, { recursive: true, force: true });
});

/** The profiles of the Chromes started in the test's folder and not ended yet, one to each. */
const profiles = () => readdirSync(base).filter(name => name.startsWith("timber-app-browser-"));

/**
 * Each Chrome's profile, and the folder it made for itself in the temporary folder, where its profile's socket link
 * points. `except` leaves out a profile that may be on its way to being removed.
 */
const folders = (...except: string[]) => profiles().filter(name => !except.includes(name))
	.flatMap(name => [join(base, name), dirname(readlinkSync(join(base, name, "SingletonSocket")))]);

/** Kill every process of the Chromes started in the test's folder. Nothing else runs while it does. */
const crash = () => Bun.spawnSync(["pkill", "-KILL", "-f", base]);

/** Put something in each place a site can keep it. */
const KEEP = `(async () => {
	localStorage.setItem("kept", "yes");
	document.cookie = "kept=yes";
	await (await caches.open("kept")).put("/kept", new Response("yes"));
	await new Promise((done, failed) => {
		const request = indexedDB.open("kept");
		request.onsuccess = () => { request.result.close(); done(); };
		request.onerror = () => failed(request.error);
	});
	await navigator.serviceWorker.register("/worker.js");
	await navigator.serviceWorker.ready;
})()`;

const KEPT = `(async () => ({
	storage: localStorage.getItem("kept"),
	cookie: document.cookie,
	caches: await caches.keys(),
	databases: (await indexedDB.databases()).map(each => each.name),
	workers: (await navigator.serviceWorker.getRegistrations()).length,
}))()`;

const NOTHING_KEPT = { storage: null, cookie: "", caches: [], databases: [], workers: 0 };

/** Count what a page behind another would hear. */
const LISTEN = `window.heard = [];
	addEventListener("blur", () => window.heard.push("blur"));
	document.addEventListener("visibilitychange", () => window.heard.push(document.visibilityState));`;

/** Open a WebSocket from the page to the test's server, and wait until it is open. */
const connect = (page: PhonePage) => page.evaluate(`new Promise(done => new WebSocket(location.origin.replace("http", "ws") + "/socket").onopen = () => done(true))`);

const inFront = (page: PhonePage) => page.evaluate<[string, boolean]>(`[document.visibilityState, document.hasFocus()]`);

async function tapped(page: PhonePage): Promise<void> {
	const taps = await page.evaluate<number>(`window.taps || 0`);
	await page.tap("#tap");
	expect(await page.evaluate<number>(`window.taps`)).toBe(taps + 1);
}

describe.skipIf(browserPath === null || windows)("phone pages in a shared Chrome", () => {
	test("one Chrome for the pages, two asked for at once too, and another for one with flags", async () => {
		const [first, second] = await Promise.all([openPhonePage(url), openPhonePage(url)]);
		expect(profiles()).toHaveLength(1);
		await first.close();
		await second.close();
		await openPhonePage(url);
		expect(profiles()).toHaveLength(1);
		const own = await openPhonePage(url, { flags: ["--mute-audio"] });
		expect(profiles()).toHaveLength(2);
		await own.close();
		expect(profiles()).toHaveLength(1);
	});

	test.skipIf(stillChromePath === null)("a Chrome of its own for a page held still", async () => {
		await openPhonePage(url);
		const still = await openPhonePage(url, { still: true });
		expect(profiles()).toHaveLength(2);
		await still.close();
		expect(profiles()).toHaveLength(1);
	});

	test("storage, caches, and service workers do not carry over to the next page", async () => {
		const first = await openPhonePage(url);
		await first.evaluate(KEEP);
		expect(await first.evaluate(KEPT)).toEqual({ storage: "yes", cookie: "kept=yes", caches: ["kept"], databases: ["kept"], workers: 1 });
		await first.close();
		const next = await openPhonePage(url);
		expect(await next.evaluate(KEPT)).toEqual(NOTHING_KEPT);
		expect(profiles()).toHaveLength(1);
	});

	test("the server has heard a page hang up by the time it is closed, and closing it again is nothing", async () => {
		const page = await openPhonePage(url);
		await connect(page);
		const heard = hungUp;
		await page.close();
		expect(hungUp).toBe(heard + 1);
		await page.close();
	});

	test("after a reload too, the server has heard the page hang up by the time it is closed", async () => {
		const page = await openPhonePage(url);
		const heard = hungUp;
		await connect(page);
		await page.open(url);
		await connect(page);
		await page.close();
		expect(hungUp).toBe(heard + 2);
	});

	test("a frozen page is closed once it has had its time to hang up", async () => {
		const page = await openPhonePage(url);
		await connect(page);
		await page.evaluate(`setTimeout(() => { for (;;); }), true`);
		// Until the loop has begun, the page still answers.
		await Bun.sleep(100);
		const from = performance.now();
		await page.close();
		const took = performance.now() - from;
		// A timer may end a moment early. The rest is room for a loaded machine.
		expect(took).toBeGreaterThan(HANG_UP_WAIT - 50);
		expect(took).toBeLessThan(HANG_UP_WAIT + 3000);
	});

	test("two pages open at once leave each other alone, both in front", async () => {
		const first = await openPhonePage(url);
		await first.evaluate(LISTEN);
		const second = await openPhonePage(url);
		await second.evaluate(`localStorage.setItem("kept", "second")`);
		expect(await first.evaluate(`localStorage.getItem("kept")`)).toBeNull();
		expect(await inFront(first)).toEqual(["visible", true]);
		expect(await inFront(second)).toEqual(["visible", true]);
		await tapped(first);
		await tapped(second);

		// A tab one opens covers that one only, and it comes back from it.
		await second.tap("#open");
		await second.until(`document.visibilityState === "hidden"`, "the new tab was in front");
		expect(await inFront(first)).toEqual(["visible", true]);
		await tapped(first);
		await second.comeBack();
		await tapped(second);

		await second.close();
		expect(await inFront(first)).toEqual(["visible", true]);
		expect(await first.evaluate(`window.heard`)).toEqual([]);
		await tapped(first);
	});

	test("after the shared Chrome crashes, a waiting call fails and the next page starts a new one", async () => {
		const first = await openPhonePage(url);
		const [crashed] = profiles();
		const made = folders();
		const waiting = first.evaluate(`new Promise(() => {})`).then(() => "answered", () => "failed");
		crash();
		expect(await waiting).toBe("failed");
		await expect(first.evaluate(`1`)).rejects.toThrow();
		await first.close();
		const next = await openPhonePage(url);
		expect(await next.evaluate<number>(`1`)).toBe(1);
		// The crashed one's profile may still be on its way out.
		expect(profiles().filter(name => name !== crashed)).toHaveLength(1);
		// The crashed one's folders are gone with the new one's. Not the whole temporary folder: a killed Chrome can leave
		// files of its own there that nothing names.
		made.push(...folders(crashed!));
		expect(made).toHaveLength(4);
		await closeOpenBrowsers();
		expect(made.filter(folder => existsSync(folder))).toEqual([]);
	});

	test("a page asked for before the crash is heard of gets a new Chrome", async () => {
		await openPhonePage(url);
		const made = folders();
		// The test's process hears nothing of it until it waits for something, which is in the next call.
		crash();
		const next = await openPhonePage(url);
		expect(await next.evaluate<number>(`1`)).toBe(1);
		made.push(...folders());
		expect(made).toHaveLength(4);
		await closeOpenBrowsers();
		expect(made.filter(folder => existsSync(folder))).toEqual([]);
	});
});

/** What a page finds of the one before it, beyond what a site keeps (`KEPT`). */
const LEFT = `(() => {
	const probe = document.body.appendChild(document.createElement("div"));
	probe.style.paddingLeft = "env(safe-area-inset-left)";
	const safeArea = getComputedStyle(probe).paddingLeft;
	probe.remove();
	return {
		session: sessionStorage.getItem("kept"),
		name: window.name,
		history: history.length,
		size: [innerWidth, innerHeight, visualViewport.height, screen.orientation.type],
		safeArea,
		dark: matchMedia("(prefers-color-scheme: dark)").matches,
		script: window.fromBefore ?? null,
	};
})()`;

/** Ask for /cached, which the browser then holds: the server hears of it again only from another context. */
const askCached = (page: PhonePage) => page.evaluate(`fetch("/cached").then(response => response.text())`);

describe.skipIf(browserPath === null || windows)("the phone page a test file keeps", () => {
	test("is one tab, and each page in it starts as a new one does", async () => {
		const first = await openKeptPhonePage(url, { before: `window.fromBefore = "first";` });
		const fresh = await first.evaluate<{ dark: boolean; history: number }>(LEFT);
		const from = fetched;
		await askCached(first);
		await first.evaluate(KEEP);
		await first.evaluate(`sessionStorage.setItem("kept", "yes"); window.name = "kept"; history.pushState(null, "", "#further")`);
		await first.turn("sideways");
		await first.keyboard(300);
		// The scheme the machine does not have, so keeping it would show.
		await first.colorScheme(fresh.dark ? "light" : "dark");
		await first.finger.down({ x: 100, y: 30 });
		// A call never answered must not fail the test as the tab is put back.
		void first.evaluate(`new Promise(() => {})`);
		await first.close();

		const next = await openKeptPhonePage(url);
		await askCached(next);
		expect(fetched).toBe(from + 1);
		expect(await next.evaluate(KEPT)).toEqual(NOTHING_KEPT);
		expect(await next.evaluate(LEFT)).toEqual({
			session: null, name: "", history: fresh.history, size: [390, 844, 844, "portrait-primary"], safeArea: "0px", dark: fresh.dark, script: null,
		});
		await tapped(next);
		// A resize names the orientation of its size, as a phone of that size has.
		const orientation = () => next.evaluate<string>(`screen.orientation.type`);
		await next.resize(320, 568);
		await next.until(`innerWidth === 320`, "the page was narrow");
		expect(await orientation()).toBe("portrait-primary");
		await next.resize(568, 320);
		await next.until(`innerWidth === 568`, "the page was wide");
		expect(await orientation()).toBe("landscape-primary");
		// What a test left running of the page before goes nowhere.
		void first.evaluate(`window.fromBefore = "late"`);
		await Bun.sleep(100);
		expect(await next.evaluate(`window.fromBefore ?? null`)).toBeNull();
		expect(profiles()).toHaveLength(1);
	});

	test("has hung up by the time it is closed", async () => {
		const page = await openKeptPhonePage(url);
		await connect(page);
		const heard = hungUp;
		await page.close();
		expect(hungUp).toBe(heard + 1);
		await page.close();
	});

	test("asked for while one is open, a second one is separate", async () => {
		const first = await openKeptPhonePage(url);
		await first.evaluate(`localStorage.setItem("kept", "first")`);
		// As after a test that timed out before it could close its page.
		const second = await openKeptPhonePage(url);
		expect(await second.evaluate(`localStorage.getItem("kept")`)).toBeNull();
		await tapped(first);
		await tapped(second);
		await second.close();
		expect(await first.evaluate(`localStorage.getItem("kept")`)).toBe("first");
		await tapped(first);
	});

	test("two asked for at once are separate too", async () => {
		const [first, second] = await Promise.all([openKeptPhonePage(url), openKeptPhonePage(url)]);
		await first.evaluate(`localStorage.setItem("kept", "first")`);
		expect(await second.evaluate(`localStorage.getItem("kept")`)).toBeNull();
	});

	/** Uses the kept page as `dirty` does, and checks that the next one is clean and in another context. */
	async function dropped(dirty: (page: PhonePage) => Promise<unknown>): Promise<PhonePage> {
		const first = await openKeptPhonePage(url);
		const from = fetched;
		await askCached(first);
		await first.evaluate(KEEP);
		await dirty(first);
		await first.close();
		const next = await openKeptPhonePage(url);
		await askCached(next);
		expect(fetched).toBe(from + 2);
		expect(await next.evaluate(KEPT)).toEqual(NOTHING_KEPT);
		await tapped(next);
		return next;
	}

	test("is dropped when its page opened another tab", async () => {
		await dropped(async page => {
			await page.tap("#open");
			await page.until(`document.visibilityState === "hidden"`, "the new tab was in front");
		});
	});

	test("is dropped when its page was on two origins, and both are clean after", async () => {
		const other = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response(PAGE, { headers: { "content-type": "text/html" } }) });
		try {
			const elsewhere = `http://127.0.0.1:${other.port}/`;
			const next = await dropped(async page => {
				await page.open(elsewhere);
				await page.evaluate(`localStorage.setItem("kept", "there")`);
			});
			await next.open(elsewhere);
			expect(await next.evaluate(`localStorage.getItem("kept")`)).toBeNull();
		} finally {
			await other.stop(true);
		}
	});

	test("is dropped when its page is frozen", async () => {
		await dropped(async page => {
			await page.evaluate(`setTimeout(() => { for (;;); }), true`);
			// Until the loop has begun, the page still answers.
			await Bun.sleep(100);
		});
	});

	test("is made anew after Chrome crashed, under an open page or between two", async () => {
		const first = await openKeptPhonePage(url);
		crash();
		await first.close();
		const next = await openKeptPhonePage(url);
		await tapped(next);
		await next.close();
		crash();
		await tapped(await openKeptPhonePage(url));
	});
});
