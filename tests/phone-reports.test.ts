import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KEPT_REPORTS, createPhoneReports, phoneReportsFolder } from "../src/bun/phone-reports";
import { type PhoneUploadStore, createPhoneUploads } from "../src/bun/phone-uploads";
import { MAX_NOTE_LENGTH, MAX_REPORT_TEXT_BYTES, type SavedPhoneReport, readProblemReportParams } from "../src/shared/phone/reports";

/* The problem reports phones send (issue 1188), saved in a real temporary folder, with the screenshot taken from a real upload store. */

let root: string;
let folder: string;
let uploads: PhoneUploadStore;
let clock: number;
let told: SavedPhoneReport[][];

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "timber-app-phone-reports-"));
	folder = phoneReportsFolder(join(root, "settings.json"));
	uploads = createPhoneUploads({ folder: join(root, "phone-uploads"), deliver: () => ({ outcome: "pasted" }) });
	clock = Date.UTC(2026, 0, 10);
	told = [];
});

afterEach(() => {
	uploads.stopped();
	rmSync(root, { recursive: true, force: true });
});

const store = () => createPhoneReports({ folder, version: "9.8.7", now: () => clock, changed: reports => told.push(reports) });
const id = (letter: string) => letter.repeat(22);
const report = (letter: string, shot?: string) => ({ id: id(letter), note: "The screen did not turn", text: "Screen: workspace", ...(shot === undefined ? {} : { shot }) });
const sender = (deviceId = "device-one") => ({ deviceId, name: "Aphone", uploads });
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

function upload(bytes: Uint8Array, deviceId = "device-one", whole = true): string {
	const socket = {};
	const { id: made } = uploads.start(deviceId, socket, { name: "screenshot.jpg", size: whole ? bytes.length : bytes.length + 1 });
	for (let offset = 0; offset < bytes.length; offset += 32_000) uploads.part(deviceId, socket, { id: made, offset, bytes: bytes.slice(offset, offset + 32_000) });
	return made;
}

/** What the folder holds, hidden names too. */
const held = () => (existsSync(folder) ? readdirSync(folder).sort() : []);

describe("saving a problem report", () => {
	test("writes what an agent reads, lists it, and tells the window", () => {
		const reports = store();
		reports.save(sender(), report("a", upload(JPEG)));
		const path = join(folder, id("a"), "report.md");
		const shot = join(folder, id("a"), "screenshot.jpg");
		expect(readFileSync(path, "utf8")).toBe([
			"# Timber phone problem report", "", "Received: 2026-01-10T00:00:00.000Z", "Phone: Aphone", "Desktop Timber: 9.8.7", `Screenshot: ${shot}`, "",
			"What went wrong: The screen did not turn", "", "Screen: workspace", "",
		].join("\n"));
		expect([...readFileSync(shot)]).toEqual([...JPEG]);
		expect(reports.list()).toEqual([{ id: id("a"), at: clock, phone: "Aphone", note: "The screen did not turn", path, screenshot: true }]);
		expect(told).toEqual([reports.list()]);
		if (process.platform !== "win32") {
			for (const each of [folder, join(folder, id("a"))]) expect(statSync(each).mode & 0o777).toBe(0o700);
			for (const each of [path, shot, join(folder, id("a"), "meta.json")]) expect(statSync(each).mode & 0o777).toBe(0o600);
		}
		// The list is read from the folder, so it is there after a restart.
		expect(store().list()).toEqual(reports.list());
	});

	test("says so where nothing went wrong was said and no screenshot came", () => {
		store().save(sender(), { id: id("a"), note: "  ", text: "Screen: settings" });
		const text = readFileSync(join(folder, id("a"), "report.md"), "utf8");
		expect(text).toContain("Screenshot: none\n\nWhat went wrong: (not said)\n\nScreen: settings\n");
	});

	test("sent again with the same id it is kept once, and the screenshot sent with it goes", () => {
		const reports = store();
		reports.save(sender(), report("a", upload(JPEG)));
		const again = upload(JPEG, "device-two");
		reports.save(sender("device-two"), report("a", again));
		expect(held()).toEqual([id("a")]);
		expect(told).toHaveLength(1);
		// The second upload is dropped, not left to the sweep.
		expect(() => uploads.take("device-two", again, join(root, "taken"))).toThrow();
	});

	test("takes only this phone's whole JPEG upload, and keeps nothing of a report it refuses", () => {
		const reports = store();
		const theirs = upload(JPEG, "device-two");
		expect(() => reports.save(sender(), report("a", theirs))).toThrow("Timber could not save this report");
		// Theirs is still theirs to send.
		uploads.take("device-two", theirs, join(root, "still-there"));
		expect(() => reports.save(sender(), report("a", upload(JPEG, "device-one", false)))).toThrow("Timber could not save this report");
		expect(() => reports.save(sender(), report("a", upload(new TextEncoder().encode("#!/bin/sh"))))).toThrow("not a JPEG");
		expect(() => reports.save(sender(), report("a", upload(new Uint8Array([...JPEG, ...new Uint8Array(2 * 1024 * 1024)]))))).toThrow("too large");
		expect(() => reports.save({ deviceId: "device-one", name: "Aphone" }, report("a", "u1"))).toThrow("cannot take a screenshot");
		expect(held()).toEqual([]);
		expect(told).toEqual([]);
	});

	test(`keeps the newest ${KEPT_REPORTS}, and clears what a stop left half written`, () => {
		const reports = store();
		for (let at = 0; at < KEPT_REPORTS + 2; at++) {
			clock += 1000;
			reports.save(sender(), { id: `report-${String(at).padStart(15, "0")}`, note: String(at), text: "x" });
		}
		expect(held()).toHaveLength(KEPT_REPORTS);
		expect(reports.list().map(each => each.note)[0]).toBe(String(KEPT_REPORTS + 1));
		expect(reports.list().map(each => each.note).at(-1)).toBe("2");
		expect(told.at(-1)).toEqual(reports.list());
		mkdirSync(join(folder, ".new-left"));
		expect(store().list()).toHaveLength(KEPT_REPORTS);
		expect(held()).not.toContain(".new-left");
	});

	test.skipIf(process.platform === "win32")("refuses a folder that is a link, and makes an open folder private again", () => {
		const elsewhere = join(root, "elsewhere");
		mkdirSync(elsewhere);
		symlinkSync(elsewhere, folder);
		expect(() => store().save(sender(), report("a"))).toThrow("is a link");
		expect(readdirSync(elsewhere)).toEqual([]);
		rmSync(folder);
		mkdirSync(folder);
		chmodSync(folder, 0o755);
		store().save(sender(), report("a"));
		expect(statSync(folder).mode & 0o777).toBe(0o700);
	});
});

describe("reading a report's request", () => {
	test("takes a whole report", () => {
		expect(readProblemReportParams(report("a", "u1"))).toEqual(report("a", "u1"));
		expect(readProblemReportParams({ ...report("a"), note: "", extra: true })).toEqual({ ...report("a"), note: "" });
	});

	test("takes no id that could leave its folder, and no part that is not as said", () => {
		for (const bad of ["../../../../tmp/x-aaaaa", "a".repeat(21), "a".repeat(23), "aaaaaaaaaaaaaaaaaaaaa/", "aaaaaaaaaaaaaaaaaaaa..", 7, undefined]) {
			expect(() => readProblemReportParams({ ...report("a"), id: bad })).toThrow("The request needs");
		}
		for (const bad of [null, "report", { ...report("a"), note: 1 }, { ...report("a"), text: null }, { ...report("a"), shot: "" }, { ...report("a"), shot: 3 }]) {
			expect(() => readProblemReportParams(bad)).toThrow("The request needs");
		}
	});

	test("takes the longest note and text a phone writes, and nothing longer", () => {
		// The most bytes a note can be: an emoji is two of its length, and four bytes.
		const full = { ...report("a", "u1"), note: "🙂".repeat(MAX_NOTE_LENGTH / 2), text: "x".repeat(MAX_REPORT_TEXT_BYTES - 2) };
		expect(readProblemReportParams(full)).toEqual(full);
		expect(readProblemReportParams({ ...full, note: "\u0001".repeat(MAX_NOTE_LENGTH) }).note).toHaveLength(MAX_NOTE_LENGTH);
		expect(() => readProblemReportParams({ ...full, note: `${full.note}x` })).toThrow("too large");
		expect(() => readProblemReportParams({ ...full, text: `${full.text}x` })).toThrow("too large");
		expect(() => readProblemReportParams({ ...full, extra: "x".repeat(40_000) })).toThrow("too large");
	});
});
