import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { SENT_KEEP_MS, UNSENT_KEEP_MS, MAX_UNSENT, type PhoneUploadStore, createPhoneUploads, phoneUploadsFolder, savedName } from "../src/bun/phone-uploads";
import { readUploadStartParams } from "../src/shared/phone/uploads";
import type { PasteResult } from "../src/shared/terminal";

/*
 * The store of the files phones attach, on a real temporary folder. Typing into a session is injected, so no terminal
 * runs here.
 */

let root: string;
let folder: string;
let clock: number;
let delivered: { session: string; paths: string[]; text: string }[];
let entered: boolean[];
let outcome: PasteResult;
let warnings: string[];
const stores: PhoneUploadStore[] = [];

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "timber-app-phone-uploads-"));
	folder = join(root, "phone-uploads");
	clock = Date.UTC(2026, 0, 10);
	delivered = [];
	entered = [];
	outcome = { outcome: "pasted" };
	warnings = [];
});

afterEach(() => {
	for (const store of stores.splice(0)) store.stopped();
	rmSync(root, { recursive: true, force: true });
});

function make(): PhoneUploadStore {
	const store = createPhoneUploads({
		folder,
		deliver: (session, paths, text, enter) => {
			delivered.push({ session, paths, text });
			entered.push(enter);
			return outcome;
		},
		now: () => clock,
		warn: text => warnings.push(text),
	});
	stores.push(store);
	return store;
}

const phone = "device-one";
const other = "device-two";
const socket = {};

const bytes = (length: number, seed = 0) => Uint8Array.from({ length }, (_, index) => (index * 7 + seed) % 256);

/** Sends a whole file in parts of `part` bytes. Answers its id. */
function upload(store: PhoneUploadStore, name: string, content: Uint8Array, owner: object = socket, device = phone, part = 1000): string {
	const { id } = store.start(device, owner, { name, size: content.length });
	for (let offset = 0; offset < content.length; offset += part) store.part(device, owner, { id, offset, bytes: content.slice(offset, offset + part) });
	return id;
}

const send = (store: PhoneUploadStore, ids: string[], device = phone, text = "look") => store.send(device, { session: "s1", text, ids });
const names = (path: string) => (existsSync(path) ? readdirSync(path) : []);
/** Expects who may read a file or folder. Windows has no such modes: there the person's own profile folder keeps others out. */
const expectMode = (path: string, wanted: number) => {
	if (process.platform !== "win32") expect(lstatSync(path).mode & 0o777).toBe(wanted);
};

describe("saved names", () => {
	test("keep the last extension and a plain stem, and never a leading dot or dash", () => {
		expect(savedName("photo.jpg")).toBe("photo.jpg");
		expect(savedName("IMG_0001.HEIC")).toBe("IMG_0001.HEIC");
		expect(savedName("archive.tar.gz")).toBe("archive.tar.gz");
		expect(savedName("照片.jpg")).toBe("file.jpg");
		expect(savedName(".hidden")).toBe("hidden");
		expect(savedName("...x.png")).toBe("x.png");
		expect(savedName("--rf.txt")).toBe("rf.txt");
		expect(savedName("-")).toBe("file");
		expect(savedName("a b$c`d.png")).toBe("abcd.png");
		expect(savedName("no extension")).toBe("noextension");
		expect(savedName("name.not-an-ext")).toBe("name.not-an-ext");
		expect(savedName("name.longerthanten1")).toBe("name.longerthanten1");
		expect(savedName("名前.日本語")).toBe("file");
		expect(savedName("x.".padEnd(300, "y"))).toBe(`x.${"y".repeat(78)}`);
		expect(savedName(`${"a".repeat(200)}.jpg`)).toBe(`${"a".repeat(80)}.jpg`);
	});
});

describe("a file sent in parts", () => {
	test("is byte for byte on disk, 0600, in a 0700 folder under pending/, then sent/ after sending", () => {
		const store = make();
		const content = bytes(2500, 3);
		const id = upload(store, "photo.jpg", content);
		const [pending] = names(join(folder, "pending"));
		expect(pending).toBeDefined();
		const before = join(folder, "pending", pending!, "photo.jpg");
		expect(Buffer.from(readFileSync(before)).equals(Buffer.from(content))).toBe(true);
		expectMode(before, 0o600);
		expectMode(join(folder, "pending", pending!), 0o700);
		expectMode(folder, 0o700);
		expect(send(store, [id])).toEqual({ outcome: "pasted" });
		expect(names(join(folder, "pending"))).toEqual([]);
		const after = join(folder, "sent", pending!, "photo.jpg");
		expect(delivered).toEqual([{ session: "s1", paths: [after], text: "look" }]);
		expect(Buffer.from(readFileSync(after)).equals(Buffer.from(content))).toBe(true);
		expectMode(after, 0o600);
		expectMode(join(folder, "sent", pending!), 0o700);
		expect(lstatSync(join(folder, "sent", pending!)).mtimeMs).toBe(clock);
	});

	test("every file gets its own folder, so two of one name never meet", () => {
		const store = make();
		const one = upload(store, "a.jpg", bytes(10, 1));
		const two = upload(store, "a.jpg", bytes(10, 2));
		expect(send(store, [one, two])).toEqual({ outcome: "pasted" });
		const [first, second] = delivered[0]!.paths;
		expect(first).not.toBe(second);
		expect(Buffer.from(readFileSync(first!)).equals(Buffer.from(bytes(10, 1)))).toBe(true);
		expect(Buffer.from(readFileSync(second!)).equals(Buffer.from(bytes(10, 2)))).toBe(true);
	});

	test("is saved under the cleaned name", () => {
		const store = make();
		const id = upload(store, "照片.jpg", bytes(5));
		send(store, [id]);
		expect(basename(delivered[0]!.paths[0]!)).toBe("file.jpg");
	});

	// Which parts follow the last one is the shared ledger's rule, tested in ./phone-upload-ledger.test.ts.
	test("a part that does not follow is refused, writes nothing, and the file goes on", () => {
		const store = make();
		const content = bytes(100);
		const { id } = store.start(phone, socket, { name: "a.bin", size: 100 });
		store.part(phone, socket, { id, offset: 0, bytes: content.slice(0, 40) });
		expect(() => store.part(phone, socket, { id, offset: 0, bytes: content.slice(0, 40) })).toThrow("starts at 0, but 40");
		store.part(phone, socket, { id, offset: 40, bytes: content.slice(40) });
		expect(send(store, [id])).toEqual({ outcome: "pasted" });
		expect(Buffer.from(readFileSync(delivered[0]!.paths[0]!)).equals(Buffer.from(content))).toBe(true);
	});

	test("a part from another connection of the phone is refused", () => {
		const store = make();
		const { id } = store.start(phone, socket, { name: "a.bin", size: 10 });
		expect(() => store.part(phone, {}, { id, offset: 0, bytes: bytes(1) })).toThrow("another connection");
	});
});

describe("what is sent", () => {
	test("another phone's id is refused and nothing is typed or moved", () => {
		const store = make();
		const id = upload(store, "a.jpg", bytes(10));
		expect(send(store, [id], other).outcome).toBe("refused");
		expect(() => store.part(other, socket, { id, offset: 0, bytes: bytes(1) })).toThrow();
		store.drop(other, id);
		expect(delivered).toEqual([]);
		expect(names(join(folder, "pending")).length).toBe(1);
		expect(send(store, [id])).toEqual({ outcome: "pasted" });
	});

	test("an incomplete or unknown id types nothing, and the whole ones with it stay for later", () => {
		const store = make();
		const whole = upload(store, "a.jpg", bytes(10));
		const { id: partial } = store.start(phone, socket, { name: "b.jpg", size: 10 });
		store.part(phone, socket, { id: partial, offset: 0, bytes: bytes(4) });
		expect(send(store, [whole, partial]).outcome).toBe("refused");
		expect(send(store, [whole, "unknown"]).outcome).toBe("refused");
		expect(delivered).toEqual([]);
		expect(names(join(folder, "sent"))).toEqual([]);
		expect(send(store, [whole])).toEqual({ outcome: "pasted" });
	});

	test("a repeat send is refused, since the files went", () => {
		const store = make();
		const id = upload(store, "a.jpg", bytes(10));
		expect(send(store, [id])).toEqual({ outcome: "pasted" });
		expect(send(store, [id]).outcome).toBe("refused");
		expect(delivered.length).toBe(1);
	});

	test("the Enter goes unless the phone said not to (issue 949)", () => {
		const store = make();
		const [first, second] = [upload(store, "a.jpg", bytes(10)), upload(store, "b.jpg", bytes(10))];
		send(store, [first]);
		store.send(phone, { session: "s1", text: "", ids: [second], enter: false });
		expect(entered).toEqual([true, false]);
	});

	test("an outcome that is not pasted keeps the files for another Enter", () => {
		const store = make();
		const id = upload(store, "a.jpg", bytes(10));
		outcome = { outcome: "not-ready", message: "later" };
		expect(send(store, [id])).toEqual({ outcome: "not-ready", message: "later" });
		expect(names(join(folder, "sent"))).toEqual([]);
		expect(names(join(folder, "pending")).length).toBe(1);
		outcome = { outcome: "pasted" };
		expect(send(store, [id])).toEqual({ outcome: "pasted" });
		expect(names(join(folder, "pending"))).toEqual([]);
		expect(existsSync(delivered[1]!.paths[0]!)).toBe(true);
	});

	test("a session that is gone, or refuses the text, keeps the files too", () => {
		const store = make();
		const id = upload(store, "a.jpg", bytes(10));
		for (const result of [{ outcome: "gone", message: "ended" }, { outcome: "refused", message: "bad" }] as const) {
			outcome = result;
			expect(send(store, [id])).toEqual(result);
		}
		outcome = { outcome: "pasted" };
		expect(send(store, [id])).toEqual({ outcome: "pasted" });
	});
});

describe("dropping", () => {
	test("a drop cancels one coming, removes one waiting, and closes it", () => {
		const store = make();
		const { id } = store.start(phone, socket, { name: "a.bin", size: 10 });
		store.part(phone, socket, { id, offset: 0, bytes: bytes(3) });
		store.drop(phone, id);
		expect(names(join(folder, "pending"))).toEqual([]);
		expect(() => store.part(phone, socket, { id, offset: 3, bytes: bytes(3) })).toThrow();
		const whole = upload(store, "b.jpg", bytes(10));
		store.drop(phone, whole);
		expect(names(join(folder, "pending"))).toEqual([]);
		expect(send(store, [whole]).outcome).toBe("refused");
	});

	test("closing a socket drops only its own incomplete files; a replacing socket's live on, and finished ones survive", () => {
		const store = make();
		const old = {};
		const fresh = {};
		const finished = upload(store, "done.jpg", bytes(10), old);
		const { id: oldPartial } = store.start(phone, old, { name: "old.bin", size: 10 });
		store.part(phone, old, { id: oldPartial, offset: 0, bytes: bytes(2) });
		const { id: freshPartial } = store.start(phone, fresh, { name: "new.bin", size: 10 });
		store.part(phone, fresh, { id: freshPartial, offset: 0, bytes: bytes(2) });
		store.closed(old);
		expect(names(join(folder, "pending")).length).toBe(2);
		expect(() => store.part(phone, old, { id: oldPartial, offset: 2, bytes: bytes(2) })).toThrow();
		store.part(phone, fresh, { id: freshPartial, offset: 2, bytes: bytes(8) });
		expect(send(store, [finished, freshPartial])).toEqual({ outcome: "pasted" });
	});

	test("forgetting a phone drops everything of it not sent, whole or not, and nothing of another", () => {
		const store = make();
		const mine = upload(store, "a.jpg", bytes(10));
		store.start(phone, socket, { name: "b.bin", size: 10 });
		const theirs = upload(store, "c.jpg", bytes(10), socket, other);
		const sentOne = upload(store, "d.jpg", bytes(10));
		send(store, [sentOne]);
		store.forget(phone);
		expect(send(store, [mine]).outcome).toBe("refused");
		expect(names(join(folder, "pending")).length).toBe(1);
		expect(names(join(folder, "sent")).length).toBe(1);
		expect(send(store, [theirs], other)).toEqual({ outcome: "pasted" });
	});

	test("stopping drops every incomplete file and keeps finished ones", () => {
		const store = make();
		const finished = upload(store, "a.jpg", bytes(10));
		store.start(phone, socket, { name: "b.bin", size: 10 });
		store.stopped();
		expect(names(join(folder, "pending")).length).toBe(1);
		expect(send(store, [finished])).toEqual({ outcome: "pasted" });
	});

	test("at most 20 unsent files a phone, the oldest going first, and another phone's are not counted", () => {
		const store = make();
		const ids = Array.from({ length: MAX_UNSENT }, (_, index) => upload(store, `f${index}.jpg`, bytes(3)));
		const outsider = upload(store, "x.jpg", bytes(3), socket, other);
		const newest = upload(store, "new.jpg", bytes(3));
		expect(send(store, [ids[0]!]).outcome).toBe("refused");
		expect(send(store, [ids[1]!])).toEqual({ outcome: "pasted" });
		expect(send(store, [newest])).toEqual({ outcome: "pasted" });
		expect(send(store, [outsider], other)).toEqual({ outcome: "pasted" });
	});
});

describe("what may not be attached", () => {
	test("unsafe names, empty files, and oversize files never start", () => {
		const store = make();
		for (const name of ["../x", "a/b", "a\\b", "a\u0000b", "a\nb", "a\u007fb", "a\u0085b", ".", "..", "", "n".repeat(256)]) {
			expect(() => readStart(store, name, 10)).toThrow();
		}
		expect(() => readStart(store, "a.jpg", 0)).toThrow("empty");
		expect(() => readStart(store, "a.jpg", 25 * 1024 * 1024 + 1)).toThrow("larger than 25 MB");
		expect(readStart(store, "a.jpg", 25 * 1024 * 1024)).toBeDefined();
		expect(readStart(store, "n".repeat(255), 1)).toBeDefined();
	});
});

/** The way a request reaches the store: through its reader, as the bridge's allowlist does. */
function readStart(store: PhoneUploadStore, name: string, size: number) {
	return store.start(phone, socket, readUploadStartParams({ name, size }));
}

describe("the folder", () => {
	test("starting wipes what was pending, and keeps sent files", () => {
		const first = make();
		upload(first, "a.jpg", bytes(10));
		const sentId = upload(first, "b.jpg", bytes(10));
		send(first, [sentId]);
		expect(names(join(folder, "pending")).length).toBe(1);
		make();
		expect(names(join(folder, "pending"))).toEqual([]);
		expect(names(join(folder, "sent")).length).toBe(1);
		expectMode(join(folder, "pending"), 0o700);
	});

	test("the sweep removes only sent folders past 7 days, and sets by when they were sent", () => {
		const store = make();
		const old = upload(store, "old.jpg", bytes(10));
		send(store, [old]);
		clock += SENT_KEEP_MS - 1000;
		const young = upload(store, "young.jpg", bytes(10));
		send(store, [young]);
		const waiting = upload(store, "waiting.jpg", bytes(10));
		clock += 2000;
		store.sweep();
		expect(names(join(folder, "sent")).length).toBe(1);
		expect(dirname(dirname(delivered[1]!.paths[0]!))).toBe(join(folder, "sent"));
		expect(existsSync(delivered[1]!.paths[0]!)).toBe(true);
		expect(existsSync(delivered[0]!.paths[0]!)).toBe(false);
		expect(names(join(folder, "pending")).length).toBe(1);
		expect(send(store, [waiting])).toEqual({ outcome: "pasted" });
	});

	test("a sent folder is kept 7 days from when it was sent, not from when it was saved", () => {
		const store = make();
		const id = upload(store, "a.jpg", bytes(10));
		clock += SENT_KEEP_MS * 2;
		expect(send(store, [id])).toEqual({ outcome: "pasted" });
		store.sweep();
		expect(existsSync(delivered[0]!.paths[0]!)).toBe(true);
	});

	test("a link in the folder is not followed, and what is outside is never touched", () => {
		const outside = join(root, "outside");
		mkdirSync(outside);
		writeFileSync(join(outside, "keep.txt"), "kept");
		const store = make();
		const sent = join(folder, "sent");
		const old = new Date(clock - SENT_KEEP_MS * 3);
		// An old folder holding a link to a folder outside, a link as an entry itself, and a plain file as an entry.
		mkdirSync(join(sent, "u-old"));
		symlinkSync(outside, join(sent, "u-old", "link"), "junction");
		symlinkSync(outside, join(sent, "u-link"), "junction");
		writeFileSync(join(sent, "stray.txt"), "x");
		utimesSync(join(sent, "u-old"), old, old);
		utimesSync(join(sent, "stray.txt"), old, old);
		store.sweep();
		expect(existsSync(join(sent, "u-old"))).toBe(false);
		expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe("kept");
		expect(lstatSync(join(sent, "u-link")).isSymbolicLink()).toBe(true);
		expect(existsSync(join(sent, "stray.txt"))).toBe(true);
		// Starting again with pending as a link wipes the link only.
		rmSync(join(folder, "pending"), { recursive: true });
		symlinkSync(outside, join(folder, "pending"), "junction");
		make();
		expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe("kept");
		expect(lstatSync(join(folder, "pending")).isDirectory()).toBe(true);
		expect(warnings).toEqual([]);
	});

	test("sent/ as a link is left alone: nothing in it is swept, and no file starts", () => {
		const outside = join(root, "elsewhere");
		mkdirSync(join(outside, "theirs"), { recursive: true });
		const old = new Date(clock - SENT_KEEP_MS * 3);
		utimesSync(join(outside, "theirs"), old, old);
		const store = make();
		rmSync(join(folder, "sent"), { recursive: true });
		symlinkSync(outside, join(folder, "sent"), "junction");
		store.sweep();
		expect(existsSync(join(outside, "theirs"))).toBe(true);
		expect(warnings.join()).toContain("is a link");
		expect(() => readStart(store, "a.txt", 1)).toThrow("is a link");
	});

	test("the sweep drops a whole file not sent for a day, as a page that was closed leaves", () => {
		const store = make();
		const left = upload(store, "left.jpg", bytes(10));
		clock += UNSENT_KEEP_MS - 1000;
		const fresh = upload(store, "fresh.jpg", bytes(10));
		store.sweep();
		expect(names(join(folder, "pending"))).toHaveLength(2);
		clock += 2000;
		store.sweep();
		expect(names(join(folder, "pending"))).toHaveLength(1);
		expect(send(store, [left]).outcome).toBe("refused");
		expect(send(store, [fresh])).toEqual({ outcome: "pasted" });
	});

	test("the folder is beside the settings file", () => {
		expect(phoneUploadsFolder(join(root, "settings.json"))).toBe(folder);
	});
});
