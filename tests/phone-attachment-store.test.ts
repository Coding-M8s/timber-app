import { describe, expect, test } from "bun:test";
import { type AttachmentPage, createAttachmentStore } from "../src/phone/attachment-store";
import { BLOCKED_BY_FAILURE, BLOCKED_BY_UPLOAD, PICTURE_UNKNOWN } from "../src/phone/attachments";
import { NOT_CONNECTED } from "../src/phone/socket-engine";
import { type PhoneUploads, UPLOAD_PART_BYTES } from "../src/shared/phone/uploads";
import type { PasteResult } from "../src/shared/terminal";

/** The files of a message on the phone (issue 866), with a stand-in desktop and browser: what starts, stops, and is let go, and when. */

const file = (name: string, size = 10, type = "text/plain") => new File([new Uint8Array(size)], name, { type });
const settled = async () => {
	for (let round = 0; round < 60; round += 1) await Promise.resolve();
	await Bun.sleep(5);
};

/** A desktop that keeps what it was asked. `hold` makes parts wait until it is let go, `fail` makes them throw. */
function desktop(name = "d") {
	const calls: string[] = [];
	const state = { fail: null as string | null, hold: null as Promise<void> | null, answer: { outcome: "pasted" } as PasteResult | Promise<PasteResult> };
	let last = 0;
	const engine: PhoneUploads = {
		async startUpload(request) {
			calls.push(`start ${request.name}`);
			return { id: `${name}${last += 1}` };
		},
		async uploadPart({ id, offset }) {
			calls.push(`part ${id} ${offset}`);
			await state.hold;
			if (state.fail !== null) throw new Error(state.fail);
		},
		async dropUpload(id) {
			calls.push(`drop ${id}`);
		},
		async sendUploads({ session, text, ids, enter }) {
			calls.push(`${enter === false ? "insert" : "send"} ${session} ${text} ${ids.join(",")}`);
			return state.answer;
		},
	};
	return { engine, calls, state };
}

function browser() {
	const held = new Set<string>();
	let last = 0;
	const page: AttachmentPage = {
		prepared: async given => {
			if (given.name.endsWith(".bad")) throw new Error("cannot open");
			return given.name.endsWith(".heic") ? file(given.name.replace(".heic", ".jpg"), 7, "image/jpeg") : given;
		},
		address: () => {
			const address = `blob:${last += 1}`;
			held.add(address);
			return address;
		},
		release: address => void held.delete(address),
	};
	return { page, held };
}

const states = (store: ReturnType<typeof createAttachmentStore>) => store.view().items.map(item => `${item.name} ${item.state}`);

describe("the files of a message", () => {
	test("go one at a time, wait for the connection, and one Enter sends them in order", async () => {
		const { engine, calls } = desktop();
		const { page, held } = browser();
		const store = createAttachmentStore(page, engine, false);
		store.add([file("a.png", 10, "image/png"), file("b.heic", 10, "image/heic")]);
		await settled();
		expect(states(store)).toEqual(["a.png waiting", "b.heic waiting"]);
		expect(calls).toEqual([]);
		// A HEIC has no thumbnail until it is a JPEG.
		expect(store.view().items.map(item => item.preview)).toEqual(["blob:1", null]);

		store.connect(engine, true);
		await settled();
		expect(states(store)).toEqual(["a.png ready", "b.jpg ready"]);
		expect(calls).toEqual(["start a.png", "part d1 0", "start b.jpg", "part d2 0"]);
		expect(store.view().items.map(item => [item.preview, item.size])).toEqual([["blob:1", 10], ["blob:2", 7]]);

		expect(await store.send("s", "look")).toEqual({ sent: true });
		expect(calls.at(-1)).toBe("send s look d1,d2");
		expect(store.view()).toEqual({ items: [], note: null, sending: false, live: true });
		expect(held.size).toBe(0);
	});

	test("Enter waits for an upload and a failure is kept, and its reason goes when it no longer holds", async () => {
		const { engine, calls, state } = desktop();
		let go = () => {};
		state.hold = new Promise(done => { go = done; });
		const store = createAttachmentStore(browser().page, engine, true);
		store.add([file("a.txt")]);
		await settled();
		expect(await store.send("s", "x")).toEqual({ sent: false, message: BLOCKED_BY_UPLOAD });
		expect(store.view().note).toBe(BLOCKED_BY_UPLOAD);
		go();
		await settled();
		expect(store.view().note).toBeNull();
		store.add([file("c.bad")]);
		await settled();
		expect(store.view().items[1]).toMatchObject({ state: "failed", problem: "cannot open" });
		expect(await store.send("s", "x")).toEqual({ sent: false, message: BLOCKED_BY_FAILURE });
		expect(calls.some(call => call.startsWith("send"))).toBe(false);
		store.remove(2);
		expect(store.view().note).toBeNull();
		expect(await store.send("s", "x")).toEqual({ sent: true });
	});

	test("two presses send once, and a file picked meanwhile stays", async () => {
		const { engine, calls, state } = desktop();
		const store = createAttachmentStore(browser().page, engine, true);
		store.add([file("a.txt")]);
		await settled();
		let answer: (result: PasteResult) => void = () => {};
		state.answer = new Promise(done => { answer = done; });
		const first = store.send("s", "x");
		expect(store.view().sending).toBe(true);
		expect(await store.send("s", "x")).toMatchObject({ sent: false });
		store.add([file("late.txt")]);
		answer({ outcome: "pasted" });
		expect(await first).toEqual({ sent: true });
		expect(calls.filter(call => call.startsWith("send"))).toHaveLength(1);
		expect(store.view().items.map(item => item.name)).toEqual(["late.txt"]);
	});

	test("an answer that is not pasted keeps the files and says why", async () => {
		const { engine, state } = desktop();
		state.answer = { outcome: "not-ready", message: "Still starting." };
		const store = createAttachmentStore(browser().page, engine, true);
		store.add([file("a.txt")]);
		await settled();
		expect(await store.send("s", "")).toEqual({ sent: false, message: "Still starting." });
		expect(store.view()).toMatchObject({ note: "Still starting.", sending: false });
		expect(states(store)).toEqual(["a.txt ready"]);
	});

	test("a lost connection starts a file over once, on the new engine, and a second loss waits for Retry", async () => {
		const [second, third] = [desktop("b"), desktop("c")];
		// The socket goes: the part fails, and the page says it is not connected.
		const cut = desktop("cut");
		cut.state.fail = NOT_CONNECTED;
		const store = createAttachmentStore(browser().page, cut.engine, true);
		let lose = () => {};
		cut.state.hold = new Promise(done => { lose = done; });
		store.add([file("a.txt")]);
		await settled();
		store.connect(cut.engine, false);
		lose();
		await settled();
		expect(states(store)).toEqual(["a.txt waiting"]);
		second.state.fail = NOT_CONNECTED;
		store.connect(second.engine, true);
		await settled();
		expect(store.view().items[0]).toMatchObject({ state: "failed", problem: "The connection was lost. Retry when Timber is connected." });
		store.connect(third.engine, true);
		store.retry(1);
		await settled();
		expect(states(store)).toEqual(["a.txt ready"]);
		expect(third.calls).toEqual(["start a.txt", "part c1 0"]);
	});

	test("a loss heard before the screen knows waits for the next engine, and does not use up the restart on the lost one", async () => {
		const [gone, next] = [desktop("gone"), desktop("next")];
		gone.state.fail = NOT_CONNECTED;
		const store = createAttachmentStore(browser().page, gone.engine, true);
		store.add([file("a.txt")]);
		await settled();
		// Still told it is connected, as a page coming back from a lock is.
		expect(gone.calls.filter(call => call.startsWith("start"))).toHaveLength(1);
		expect(states(store)).toEqual(["a.txt waiting"]);
		store.connect(next.engine, true);
		await settled();
		expect(states(store)).toEqual(["a.txt ready"]);
	});

	test("a file that fails on its own keeps its own reason while the connection is gone", async () => {
		const store = createAttachmentStore(browser().page, desktop().engine, true);
		store.add([file("c.bad")]);
		store.connect(desktop().engine, false);
		await settled();
		expect(store.view().items[0]).toMatchObject({ state: "failed", problem: "cannot open" });
	});

	test("Remove cancels a file on its way, drops a whole one, and leaving drops the rest", async () => {
		const { engine, calls, state } = desktop();
		const { page, held } = browser();
		const store = createAttachmentStore(page, engine, true);
		store.add([file("a.png", 10, "image/png")]);
		await settled();
		let go = () => {};
		state.hold = new Promise(done => { go = done; });
		store.add([file("big.txt", UPLOAD_PART_BYTES * 5), file("next.txt")]);
		await settled();
		expect(states(store)).toEqual(["a.png ready", "big.txt uploading", "next.txt waiting"]);
		// At most two parts wait for an answer.
		expect(calls.filter(call => call.startsWith("part d2"))).toHaveLength(2);
		store.remove(2);
		go();
		await settled();
		expect(calls).toContain("drop d2");
		expect(calls.filter(call => call.startsWith("part d2"))).toHaveLength(2);
		expect(states(store)).toEqual(["a.png ready", "next.txt ready"]);
		store.remove(1);
		expect(calls).toContain("drop d1");
		store.remove(99);
		store.leave();
		expect(calls).toContain("drop d3");
		expect(held.size).toBe(0);
	});

	test("a file that cannot be sent is refused, before and after it is prepared", async () => {
		const { engine, calls } = desktop();
		const { page } = browser();
		const store = createAttachmentStore({ ...page, prepared: async given => given.name === "x.heic" ? file("x.jpg", 0) : given }, engine, true);
		store.add([file("empty.txt", 0), file("x.heic")]);
		await settled();
		expect(store.view().items.map(item => [item.state, item.problem])).toEqual([["refused", "This file is empty."], ["refused", "This file is empty."]]);
		expect(calls).toEqual([]);
	});

	test("puts the files that are ready into the prompt without Enter (issue 949), and the others go on", async () => {
		const { engine, calls, state } = desktop();
		const store = createAttachmentStore(browser().page, engine, true);
		store.add([file("a.txt")]);
		await settled();
		let go = () => {};
		state.hold = new Promise(done => void (go = done));
		store.add([file("b.txt")]);
		await settled();
		expect(await store.insert("s1")).toEqual({ sent: true });
		expect(calls).toContain("insert s1  d1");
		expect(store.view().items.map(item => item.name)).toEqual(["b.txt"]);
		go();
		await settled();
		expect(store.view().items[0]!.state).toBe("ready");
	});

	test("a file that may or may not have gone in leaves the tray, says so, and is not tried again; a refused one stays", async () => {
		const { engine, calls, state } = desktop();
		const store = createAttachmentStore(browser().page, engine, true);
		store.add([file("a.txt")]);
		await settled();
		state.answer = { outcome: "not-ready", message: "Not now." };
		expect(await store.insert("s1")).toMatchObject({ sent: false });
		expect(store.view()).toMatchObject({ note: "Not now.", items: [{ state: "ready" }] });
		state.answer = Promise.reject(new Error("Lost. It may still have run on the desktop."));
		await store.insert("s1");
		expect(store.view()).toMatchObject({ note: PICTURE_UNKNOWN, items: [] });
		expect(calls.at(-1)).toBe("drop d1");
	});

	test("hears its changes until told to stop", () => {
		const store = createAttachmentStore(browser().page, desktop().engine, false);
		let heard = 0;
		const stop = store.onChange(() => { heard += 1; });
		store.add([file("a.txt")]);
		expect(heard).toBe(1);
		stop();
		store.remove(1);
		expect(heard).toBe(1);
	});
});
