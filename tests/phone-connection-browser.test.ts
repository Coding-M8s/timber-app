import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PhoneHandlers } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { otherReads } from "./support/phone";
import type { Repository } from "../src/shared/model";
import { BUSY_REASON, UNKNOWN_REASON } from "../src/phone/App";
import { browserPath, openPhonePage } from "./support/browser";
import { EMPTY, confirmField, connectionShown, onScreen, pairWith, phone, reasonShown, root, savedDesktop, setUpPhonePage, startBridge, stores, usePhone } from "./support/phone-page";

/*
 * The phone page as it ships, served by the real bridge and opened in headless Chrome at a phone's size, once
 * paired: a desktop that forgets the phone or goes away, coming back to the front, a repository change heard during
 * a read, a link to another desktop, and a busy desktop. Pairing is in ./phone-page-browser.test.ts, which also fails
 * where Timber is installed and Chrome is not (split from it for CI time, issue 584).
 */

setUpPhonePage();

describe.skipIf(browserPath === null)("the paired phone page's connection", () => {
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
		await onScreen("welcome");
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
		usePhone(await openPhonePage(`${here.origin}/`));
		await onScreen("welcome");
		await phone!.tap("input");
		await phone!.type(there.link());
		await phone!.tap("button[type=submit]");
		await phone!.until(`location.origin === ${JSON.stringify(there.origin)} && document.querySelector("[data-screen=confirm]")`, "the other desktop's page showed Confirm");
		expect(await confirmField("address")).toBe(`127.0.0.1:${there.port}`);
		await phone!.tap(".button-main");
		await onScreen("workspace");
		await phone!.until(`document.querySelector(".empty")?.textContent === "No repositories"`, "the other desktop paired");
		await phone!.open(`${here.origin}/`);
		await onScreen("welcome");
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
