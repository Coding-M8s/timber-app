import { describe, expect, test } from "bun:test";
import { fromB64 } from "../src/shared/phone/secure-channel";
import { MAX_ATTACHMENTS, MAX_UPLOAD_BYTES, type PhoneUploads, UPLOAD_PART_BYTES } from "../src/shared/phone/uploads";
import {
	type Attachment, BLOCKED_BY_FAILURE, BLOCKED_BY_UPLOAD, PARTS_IN_FLIGHT, UploadCancelled, afterFailure, canRetry, currentNote, isCut, newAttachment, nextToStart, percent, retried, roomFor, sendBlock, sendFiles, stateWords, uploadFile, working,
} from "../src/phone/attachments";
import { NOT_CONNECTED } from "../src/phone/socket-engine";

/** Files attached on the phone (issue 866): the tray's states and words, and how one file crosses in parts. */

const item = (change: Partial<Attachment> = {}): Attachment => ({ ...newAttachment(1, { name: "a.png", size: 1000 }, null), ...change });

describe("a new tray entry", () => {
	test("waits for its turn, or is refused with the desktop's own words for a name or size it would refuse", () => {
		expect(newAttachment(3, { name: "a.png", size: 5 }, "blob:x")).toEqual({ key: 3, name: "a.png", size: 5, state: "waiting", sent: 0, id: null, problem: null, preview: "blob:x", cuts: 0 });
		expect(newAttachment(1, { name: "a/b.png", size: 5 }, null)).toMatchObject({ state: "refused", problem: "This file's name cannot be used. Rename it and try again." });
		expect(newAttachment(1, { name: "a.png", size: 0 }, null)).toMatchObject({ state: "refused", problem: "This file is empty." });
		expect(newAttachment(1, { name: "a.png", size: MAX_UPLOAD_BYTES + 1 }, null).problem).toBe("This file is larger than 25 MB.");
	});

	test("takes files up to the message's limit and says how many were left out", () => {
		expect(roomFor(0, 3)).toEqual({ take: 3, note: null });
		expect(roomFor(MAX_ATTACHMENTS - 2, 5)).toEqual({ take: 2, note: "A message carries at most 10 files, so the first 2 were added." });
		expect(roomFor(MAX_ATTACHMENTS, 1)).toEqual({ take: 0, note: "A message carries at most 10 files, so none were added." });
	});
});

test("a reason Enter did not send goes once it no longer holds, and any other note stays", () => {
	const uploading = item({ state: "uploading" });
	expect(currentNote(BLOCKED_BY_UPLOAD, [uploading])).toBe(BLOCKED_BY_UPLOAD);
	expect(currentNote(BLOCKED_BY_UPLOAD, [item({ state: "ready" })])).toBeNull();
	expect(currentNote(BLOCKED_BY_UPLOAD, [item({ state: "failed" })])).toBe(BLOCKED_BY_FAILURE);
	expect(currentNote(BLOCKED_BY_FAILURE, [])).toBeNull();
	expect(currentNote("The session has ended.", [item({ state: "ready" })])).toBe("The session has ended.");
	expect(currentNote(null, [uploading])).toBeNull();
});

describe("what the tray says", () => {
	test("percent counts what the desktop has, and reaches 100 only when the file is ready", () => {
		expect(percent(item({ state: "uploading", sent: 250 }))).toBe(25);
		expect(percent(item({ state: "uploading", sent: 1000 }))).toBe(99);
		expect(percent(item({ state: "ready", sent: 1000 }))).toBe(100);
		expect(percent(item({ state: "waiting", sent: 0 }))).toBe(0);
	});

	test("each state has its words, a failure its own reason, and only a failure offers Retry", () => {
		expect(stateWords(item(), true)).toBe("Waiting");
		expect(stateWords(item(), false)).toBe("Waiting for the connection");
		expect(stateWords(item({ state: "preparing" }), true)).toBe("Preparing…");
		expect(stateWords(item({ state: "uploading", sent: 500 }), true)).toBe("Uploading 50%");
		expect(stateWords(item({ state: "ready" }), true)).toBe("Ready");
		expect(stateWords(item({ state: "failed", problem: "disk full" }), true)).toBe("disk full");
		expect(canRetry(item({ state: "failed" }))).toBe(true);
		expect(canRetry(item({ state: "refused" }))).toBe(false);
		expect(working(item({ state: "uploading" }))).toBe(true);
		expect(working(item({ state: "ready" }))).toBe(false);
	});
});

describe("whether Enter may send the files", () => {
	test("only when every file is ready; a file still coming, or one that failed, says why not", () => {
		expect(sendBlock([item({ state: "ready" }), item({ key: 2, state: "ready" })])).toBeNull();
		for (const state of ["waiting", "preparing", "uploading"] as const) expect(sendBlock([item({ state: "ready" }), item({ key: 2, state })])).toBe(BLOCKED_BY_UPLOAD);
		for (const state of ["failed", "refused"] as const) expect(sendBlock([item({ state })])).toBe(BLOCKED_BY_FAILURE);
		expect(sendBlock([item({ state: "failed" }), item({ key: 2, state: "uploading" })])).toBe(BLOCKED_BY_UPLOAD);
	});
});

describe("which file goes next", () => {
	test("the first waiting one, while connected and none is on its way", () => {
		const list = [item({ state: "ready" }), item({ key: 2 }), item({ key: 3 })];
		expect(nextToStart(list, true)?.key).toBe(2);
		expect(nextToStart(list, false)).toBeNull();
		expect(nextToStart([item({ state: "uploading" }), item({ key: 2 })], true)).toBeNull();
		expect(nextToStart([item({ state: "preparing" }), item({ key: 2 })], true)).toBeNull();
		expect(nextToStart([item({ state: "failed" })], true)).toBeNull();
	});
});

describe("a lost connection", () => {
	test("starts the file again once by itself, then shows the error with Retry", () => {
		expect(isCut(NOT_CONNECTED)).toBe(true);
		expect(isCut("Timber did not answer in time.")).toBe(false);
		const once = afterFailure(item({ state: "uploading", sent: 400 }), NOT_CONNECTED, true);
		expect(once).toMatchObject({ state: "waiting", sent: 0, cuts: 1, problem: null });
		const twice = afterFailure(once, NOT_CONNECTED, true);
		expect(twice).toMatchObject({ state: "failed", problem: "The connection was lost. Retry when Timber is connected." });
		expect(retried(twice)).toMatchObject({ state: "waiting", cuts: 0, problem: null });
	});

	test("what the desktop said is shown at once, never started over", () => {
		expect(afterFailure(item({ state: "uploading" }), "No room left.", false)).toMatchObject({ state: "failed", problem: "No room left.", cuts: 0 });
	});
});

/** A stand-in desktop: records every call, and answers each part after `delay` milliseconds, longer than reading the next one takes. */
function fakeUploads(options: { failPart?: number; delay?: number } = {}) {
	const calls: string[] = [];
	const received: number[][] = [];
	let flying = 0;
	let mostFlying = 0;
	let parts = 0;
	const uploads: PhoneUploads = {
		startUpload: async request => {
			calls.push(`start ${request.name} ${request.size}`);
			return { id: "u1" };
		},
		uploadPart: async part => {
			parts += 1;
			const mine = parts;
			flying += 1;
			mostFlying = Math.max(mostFlying, flying);
			await Bun.sleep(options.delay ?? 10);
			flying -= 1;
			if (mine === options.failPart) throw new Error("The disk is full.");
			calls.push(`part ${part.offset}`);
			received.push([...fromB64(part.data)!]);
		},
		dropUpload: async id => void calls.push(`drop ${id}`),
		sendUploads: async request => {
			calls.push(`send ${request.session} ${JSON.stringify(request.text)} ${request.ids.join(",")}`);
			return { outcome: "pasted" };
		},
	};
	return { uploads, calls, received, most: () => mostFlying };
}

const bytesOf = (length: number): Uint8Array<ArrayBuffer> => Uint8Array.from({ length }, (_, index) => index % 251);

describe("uploading one file", () => {
	test("sends its parts in order with at most two unanswered, whole and byte for byte, and reports progress", async () => {
		const bytes = bytesOf(UPLOAD_PART_BYTES * 4 + 100);
		const fake = fakeUploads();
		const progress: number[] = [];
		const id = await uploadFile({ engine: fake.uploads, file: new Blob([bytes]), name: "a.bin", signal: new AbortController().signal, onProgress: sent => progress.push(sent) });
		expect(id).toBe("u1");
		expect(PARTS_IN_FLIGHT).toBe(2);
		expect(fake.most()).toBeLessThanOrEqual(2);
		expect(fake.most()).toBe(2);
		expect(fake.calls[0]).toBe(`start a.bin ${bytes.length}`);
		expect(fake.calls.slice(1)).toEqual([0, 1, 2, 3, 4].map(index => `part ${index * UPLOAD_PART_BYTES}`));
		expect(Uint8Array.from(fake.received.flat())).toEqual(bytes);
		expect(progress.at(-1)).toBe(bytes.length);
		expect(progress).toEqual([...progress].sort((a, b) => a - b));
	});

	test("a failed part stops the rest and tells the desktop to drop the file", async () => {
		const fake = fakeUploads({ failPart: 2 });
		const bytes = bytesOf(UPLOAD_PART_BYTES * 6);
		await expect(uploadFile({ engine: fake.uploads, file: new Blob([bytes]), name: "a.bin", signal: new AbortController().signal, onProgress: () => undefined })).rejects.toThrow("The disk is full.");
		expect(fake.calls.at(-1)).toBe("drop u1");
		expect(fake.calls.filter(call => call.startsWith("part")).length).toBeLessThan(6);
	});

	test("a cancel stops sending parts and drops the file", async () => {
		const fake = fakeUploads();
		const controller = new AbortController();
		const file = new Blob([bytesOf(UPLOAD_PART_BYTES * 8)]);
		const running = uploadFile({ engine: fake.uploads, file, name: "a.bin", signal: controller.signal, onProgress: sent => { if (sent >= UPLOAD_PART_BYTES) controller.abort(); } });
		await expect(running).rejects.toBeInstanceOf(UploadCancelled);
		expect(fake.calls.at(-1)).toBe("drop u1");
		expect(fake.calls.filter(call => call.startsWith("part")).length).toBeLessThan(8);
	});

	test("a start the desktop refuses sends nothing and drops nothing", async () => {
		const fake = fakeUploads();
		fake.uploads.startUpload = async () => {
			throw new Error("Too many files.");
		};
		await expect(uploadFile({ engine: fake.uploads, file: new Blob([bytesOf(10)]), name: "a", signal: new AbortController().signal, onProgress: () => undefined })).rejects.toThrow("Too many files.");
		expect(fake.calls).toEqual([]);
	});

	test("a file that is shorter than it said, because it changed, is an error and is dropped", async () => {
		const fake = fakeUploads();
		const lying = { size: UPLOAD_PART_BYTES * 2, slice: () => new Blob([bytesOf(5)]) } as unknown as Blob;
		await expect(uploadFile({ engine: fake.uploads, file: lying, name: "a", signal: new AbortController().signal, onProgress: () => undefined })).rejects.toThrow("changed");
		expect(fake.calls.at(-1)).toBe("drop u1");
	});
});

describe("sending the files with the text", () => {
	const ready = [item({ state: "ready", id: "u1" }), item({ key: 2, state: "ready", id: "u2" })];

	test("sends the session, the text, and the ids in order, and is sent on pasted", async () => {
		const fake = fakeUploads();
		expect(await sendFiles(fake.uploads, "s1", "look", ready)).toEqual({ sent: true });
		expect(fake.calls).toEqual(['send s1 "look" u1,u2']);
	});

	test("sends nothing while a file is coming or failed", async () => {
		const fake = fakeUploads();
		expect(await sendFiles(fake.uploads, "s1", "x", [...ready, item({ key: 3, state: "uploading" })])).toEqual({ sent: false, message: BLOCKED_BY_UPLOAD });
		expect(await sendFiles(fake.uploads, "s1", "x", [item({ state: "failed" })])).toEqual({ sent: false, message: BLOCKED_BY_FAILURE });
		expect(fake.calls).toEqual([]);
	});

	test("any other outcome keeps everything and shows the desktop's words", async () => {
		const fake = fakeUploads();
		fake.uploads.sendUploads = async () => ({ outcome: "not-ready", message: "The agent is still starting." });
		expect(await sendFiles(fake.uploads, "s1", "x", ready)).toEqual({ sent: false, message: "The agent is still starting." });
	});

	test("an error with no answer says the files may have gone and to look first; one never sent says only why", async () => {
		const fake = fakeUploads();
		fake.uploads.sendUploads = async () => {
			throw new Error("Timber did not say how it ended, so it may still have run on the desktop: Timber did not answer in time.");
		};
		const unknown = await sendFiles(fake.uploads, "s1", "x", ready);
		expect(unknown).toMatchObject({ sent: false });
		expect((unknown as { message: string }).message).toContain("may still have run");
		expect((unknown as { message: string }).message).toContain("Look at the terminal before pressing Enter again");
		fake.uploads.sendUploads = async () => {
			throw new Error(NOT_CONNECTED);
		};
		expect(await sendFiles(fake.uploads, "s1", "x", ready)).toEqual({ sent: false, message: NOT_CONNECTED });
	});
});
