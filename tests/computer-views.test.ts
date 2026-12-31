import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ComputerWebview, UPDATE_OTHER_TIMBER, createComputerViews, handoverScript, removeStorageFolders, storageBases } from "../src/bun/computer-views";
import { openComputerView } from "../src/mainview/computer-view";
import { HOSTED_MESSAGE, type Handshake, type KeptComputer } from "../src/shared/computers";
import type { SavedDesktop } from "../src/shared/phone/saved-desktop";

/**
 * The web views of my computers (issue 1649): what the main process gives a page, to which view, and after what; and
 * the element the window makes for one.
 */

const ORIGIN = "http://192.168.1.30:7420";
const PAIRING: SavedDesktop = { origin: ORIGIN, desktopKey: "key", desktopName: "tower", deviceId: "device", deviceToken: "token", phoneSecretKey: "secret" };
const LAPTOP: KeptComputer = { id: "one", name: "Laptop", addresses: ["http://10.0.0.2:7420", ORIGIN], pairing: PAIRING };

function make(options: { answers?: Handshake[] } = {}) {
	const computers = [LAPTOP];
	const asked: { origin: string; stop: string }[] = [];
	const answers = options.answers ?? [];
	let zoom = 1.25;
	let gate: Promise<void> | null = null;
	const views = createComputerViews({
		read: () => ({ computers }),
		async handshake(origin, _pairing, stop) {
			asked.push({ origin, stop });
			await gate;
			return answers.shift() ?? "ok";
		},
		zoom: () => zoom,
	});
	function view(partition: string | null = "persist:computer-one", url: string | null = `${ORIGIN}/`) {
		const ran: string[] = [];
		const zooms: number[] = [];
		let ready = () => {};
		const made: ComputerWebview = {
			partition,
			url,
			on: (_name, handler) => void (ready = handler),
			executeJavascript: script => void ran.push(script),
			setPageZoom: next => void zooms.push(next),
		};
		views.created(made);
		return { made, ran, zooms, load: async () => {
			ready();
			await new Promise(resolve => setTimeout(resolve, 0));
		} };
	}
	/** Hold the next answers until the returned function is called. */
	function hold() {
		let release = () => {};
		gate = new Promise(resolve => void (release = resolve));
		return async () => {
			release();
			gate = null;
			await new Promise(resolve => setTimeout(resolve, 0));
		};
	}
	return { views, view, asked, computers, hold, zoom: (next: number) => void (zoom = next) };
}

describe("giving a computer's page its pairing", () => {
	test("once the computer proved its key at the view's own address, and on each load", async () => {
		const { view, asked } = make();
		const page = view();
		await page.load();
		await page.load();
		expect(asked).toEqual([{ origin: ORIGIN, stop: "welcome" }, { origin: ORIGIN, stop: "welcome" }]);
		expect(page.ran).toEqual([handoverScript(ORIGIN, PAIRING), handoverScript(ORIGIN, PAIRING)]);
	});

	test("a handover that throws is warned about, without a key, and tried again on the next load", async () => {
		const { view } = make();
		const page = view();
		const run = page.made.executeJavascript;
		page.made.executeJavascript = script => {
			throw new Error(script);
		};
		const warn = console.warn;
		const warned: unknown[][] = [];
		console.warn = (...line: unknown[]) => void warned.push(line);
		try {
			await page.load();
		} finally {
			console.warn = warn;
		}
		expect(warned).toEqual([["A computer's page was not given its pairing: Error"]]);
		page.made.executeJavascript = run;
		await page.load();
		expect(page.ran).toHaveLength(1);
	});

	for (const answer of ["refused", "unreachable"] as const) {
		test(`nothing when it is ${answer}`, async () => {
			const { view } = make({ answers: [answer] });
			const page = view();
			await page.load();
			expect(page.ran).toEqual([]);
		});
	}

	test("nothing to a view of another address, another computer, or no computer", async () => {
		const { view, asked } = make();
		for (const page of [view("persist:computer-one", "http://192.168.1.99:7420/"), view("persist:computer-two"), view("persist:default"), view(null)]) {
			await page.load();
			expect(page.ran).toEqual([]);
		}
		expect(asked).toEqual([]);
	});

	test("nothing when the view closed, or the computer was removed, while it answered", async () => {
		const { view, hold, computers } = make();
		const closed = view();
		let release = hold();
		await closed.load();
		closed.made.isRemoved = true;
		await release();
		expect(closed.ran).toEqual([]);

		const forgotten = view();
		release = hold();
		await forgotten.load();
		computers.length = 0;
		await release();
		expect(forgotten.ran).toEqual([]);
	});

	test("one view is not asked about twice at once", async () => {
		const { view, hold, asked } = make();
		const page = view();
		const release = hold();
		await page.load();
		await page.load();
		await release();
		expect(asked).toHaveLength(1);
		expect(page.ran).toHaveLength(1);
	});

	test("a computer's view follows the interface zoom, and no other view does", () => {
		const { views, view, zoom } = make();
		const page = view();
		const other = view("persist:default");
		zoom(1.5);
		views.zoomed(1.5);
		expect(page.zooms).toEqual([1.25, 1.5]);
		expect(other.zooms).toEqual([]);
	});
});

describe("removing a computer", () => {
	test("looks under the app's folders, and under the home folder's when XDG moved them", () => {
		const usual = { home: join("/home/x"), userData: join("/home/x", ".local", "share", "app", "dev"), userCache: join("/home/x", ".cache", "app", "dev") };
		expect(storageBases(usual)).toEqual([usual.userData, usual.userCache]);
		const moved = { ...usual, userData: join("/data", "app", "dev"), userCache: join("/cache", "app", "dev") };
		expect(storageBases(moved)).toEqual([moved.userData, moved.userCache, usual.userData, usual.userCache]);
	});
	test("deletes its view's folders and no other, and takes no id that leads elsewhere", () => {
		const root = mkdtempSync(join(tmpdir(), "timber-app-computer-storage-"));
		try {
			const bases = [join(root, "data"), join(root, "cache")];
			const folder = (base: string, name: string) => join(base, "WebKit", "Partitions", name);
			for (const base of bases) for (const name of ["computer-one", "computer-two", "default"]) mkdirSync(folder(base, name), { recursive: true });
			removeStorageFolders(bases, "one/../../default");
			removeStorageFolders([...bases, join(root, "absent")], "one");
			for (const base of bases) expect(["computer-one", "computer-two", "default"].map(name => existsSync(folder(base, name)))).toEqual([false, true, true]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

/** Run the script as a page at `href` would. */
function runScript(script: string, href: string, timberHost?: (record: unknown) => void) {
	const sent: unknown[] = [];
	const window = { timberHost, __electrobunSendToHost: (message: unknown) => void sent.push(message) };
	const document = { body: { textContent: "", style: { cssText: "" } } };
	new Function("window", "document", "location", script)(window, document, new URL(href));
	return { sent, text: document.body.textContent };
}

describe("the script a page gets", () => {
	const script = handoverScript(ORIGIN, { ...PAIRING, origin: "http://10.0.0.2:7420" });

	test("hands over the pairing with this address, then asks to be shown", () => {
		const taken: unknown[] = [];
		const ran = runScript(script, `${ORIGIN}/#settings`, record => taken.push(record));
		expect(taken).toEqual([PAIRING]);
		expect(ran.sent).toEqual([HOSTED_MESSAGE]);
	});

	test("does nothing on a page of another origin", () => {
		const taken: unknown[] = [];
		const ran = runScript(script, "http://192.168.1.30:7421/", record => taken.push(record));
		expect([taken, ran.sent, ran.text]).toEqual([[], [], ""]);
	});

	test("says to update a Timber whose page cannot take it", () => {
		const ran = runScript(script, `${ORIGIN}/`);
		expect(ran.text).toBe(UPDATE_OTHER_TIMBER);
		expect(ran.sent).toEqual([HOSTED_MESSAGE]);
	});
});

/** A stand-in for Electrobun's element, whose native view is made when `make` is called. */
function fakeElement() {
	const log: string[] = [];
	const frames: { frame: unknown; masks: unknown }[] = [];
	const listeners: Record<string, (event: { detail: unknown }) => void> = {};
	const attributes: Record<string, string> = {};
	const tag = {
		style: { visibility: "" },
		className: "",
		setAttribute: (name: string, value: string) => void (attributes[name] = value),
		on: (name: string, listener: (event: { detail: unknown }) => void) => void (listeners[name] = listener),
		toggleHidden: (hidden: boolean) => void log.push(hidden ? "hide" : "show"),
		remove: () => void log.push("remove"),
		setupObservers: (_frame: unknown) => void (tag._sync = { options: { onSync: (frame: unknown, masks: string) => void frames.push({ frame, masks: JSON.parse(masks) }) } }),
		_sync: undefined as undefined | { options: { onSync(frame: unknown, masks: string): void } },
	};
	const view = () => tag.setupObservers({});
	return { tag, log, frames, listeners, attributes, view };
}

function openFake(zoom = 1) {
	const fake = fakeElement();
	const events: string[] = [];
	const before = globalThis.document;
	globalThis.document = { createElement: () => fake.tag } as unknown as Document;
	try {
		const page = openComputerView({ append: () => {} } as unknown as HTMLElement, { id: "one", name: "Laptop", origin: ORIGIN, zoom: () => zoom }, { hosted: () => events.push("hosted"), loading: () => events.push("loading") });
		return { ...fake, events, page };
	} finally {
		globalThis.document = before;
	}
}

describe("the window's element for a computer", () => {
	test("is sandboxed, with its own partition, kept to the computer's origin", () => {
		const { attributes } = openFake();
		expect(attributes).toMatchObject({ sandbox: "", partition: "persist:computer-one", src: `${ORIGIN}/`, "navigation-rules": JSON.stringify(["^*", `${ORIGIN}/*`]) });
	});

	test("is hidden until asked to show, also once its native view is made", () => {
		const made = openFake();
		expect(made.tag.style.visibility).toBe("hidden");
		made.view();
		expect(made.log).toEqual(["hide"]);
		made.page.setHidden(false);
		expect(made.log).toEqual(["hide", "show"]);
		expect(made.tag.style.visibility).toBe("");
	});

	test("closed before its native view is made, it stays in the document until then", () => {
		const made = openFake();
		made.page.dispose();
		expect(made.log).toEqual([]);
		made.view();
		expect(made.log).toEqual(["hide", "remove"]);
	});

	test("closed after, it goes at once, and is heard no more", () => {
		const made = openFake();
		made.view();
		made.page.dispose();
		expect(made.log.at(-1)).toBe("remove");
		made.listeners["dom-ready"]!({ detail: "" });
		made.listeners["host-message"]!({ detail: HOSTED_MESSAGE });
		expect(made.events).toEqual([]);
	});

	test("only the one message asks anything of the window", () => {
		const made = openFake();
		for (const detail of ["quit", { kind: HOSTED_MESSAGE }, HOSTED_MESSAGE]) made.listeners["host-message"]!({ detail });
		expect(made.events).toEqual(["hosted"]);
	});

	test("its place and masks are sent as large as the zoom draws them", () => {
		const made = openFake(1.5);
		made.view();
		made.tag._sync!.options.onSync({ x: 0, y: 44, width: 800, height: 600 }, JSON.stringify([{ x: 2, y: 4, width: 6, height: 8 }]));
		expect(made.frames).toEqual([{ frame: { x: 0, y: 66, width: 1200, height: 900 }, masks: [{ x: 3, y: 6, width: 9, height: 12 }] }]);
	});
});
