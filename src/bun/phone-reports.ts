import { chmodSync, closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { messageOf } from "../shared/error-message";
import { MAX_SCREENSHOT_BYTES, type ProblemReport, type SavedPhoneReport, reportBody } from "../shared/phone/reports";
import type { PhoneUploadStore } from "./phone-uploads";

/**
 * The problem reports paired phones send (issue 1188, see docs/phone.md). Each
 * is a folder `phone-reports/<id>/` beside the settings file, holding
 * `report.md`, which is what an agent is given, `meta.json` for the list, and
 * `screenshot.jpg` when one came. Folders are 0700 and files 0600. A report is
 * written in a folder of its own and renamed into place, so it is there whole
 * or not at all. The newest `KEPT_REPORTS` stay.
 */

export const KEPT_REPORTS = 20;
const TEMPORARY = ".new-";
const REPORT_FILE = "report.md";
const META_FILE = "meta.json";
const SCREENSHOT_FILE = "screenshot.jpg";
/** The first bytes of every JPEG. */
const JPEG = [0xff, 0xd8, 0xff];

/** `phone-reports/` beside the settings file. */
export function phoneReportsFolder(settingsFile: string): string {
	return join(dirname(settingsFile), "phone-reports");
}

export interface PhoneReportsOptions {
	/** The folder `phoneReportsFolder` names. */
	folder: string;
	/** The desktop app's version, written into each report. */
	version: string;
	now?: () => number;
	warn?: (text: string) => void;
	/** Heard after a report was saved, with the list as it is then. */
	changed?: (reports: SavedPhoneReport[]) => void;
}

/** Who sends: the paired phone, and the store its screenshot came to. */
export interface ReportSender {
	deviceId: string;
	name: string;
	uploads?: Pick<PhoneUploadStore, "take" | "drop">;
}

export interface PhoneReportStore {
	/** Save a report, once for its id. Throws with a reason in words, and then nothing of it is kept. */
	save(sender: ReportSender, report: ProblemReport): void;
	/** The saved reports, the newest first. */
	list(): SavedPhoneReport[];
}

function isJpeg(path: string): boolean {
	const first = Buffer.alloc(JPEG.length);
	const file = openSync(path, "r");
	try {
		readSync(file, first, 0, first.length, 0);
	} finally {
		closeSync(file);
	}
	return JPEG.every((byte, at) => first[at] === byte);
}

export function createPhoneReports(options: PhoneReportsOptions): PhoneReportStore {
	const { folder, version, now = Date.now, warn = () => undefined, changed } = options;

	/** The folder, 0700 whatever the umask. Throws when it is a link, which would lead the removals elsewhere. */
	function ensureFolder(): void {
		mkdirSync(folder, { recursive: true, mode: 0o700 });
		if (!lstatSync(folder).isDirectory()) throw new Error(`${folder} is a link, not a folder.`);
		chmodSync(folder, 0o700);
	}

	function entries(): string[] {
		try {
			return readdirSync(folder);
		} catch {
			return [];
		}
	}

	/** A saved report's line in the list, or null for a folder that is not one. */
	function read(id: string): SavedPhoneReport | null {
		try {
			const { at, phone, note, screenshot } = JSON.parse(readFileSync(join(folder, id, META_FILE), "utf8")) as Record<string, unknown>;
			if (typeof at !== "number" || typeof phone !== "string" || typeof note !== "string") return null;
			return { id, at, phone, note, path: join(folder, id, REPORT_FILE), screenshot: screenshot === true };
		} catch {
			return null;
		}
	}

	const list = (): SavedPhoneReport[] => entries()
		.filter(id => !id.startsWith(TEMPORARY))
		.map(read)
		.filter(report => report !== null)
		.sort((a, b) => b.at - a.at);

	function remove(name: string): void {
		try {
			rmSync(join(folder, name), { recursive: true, force: true });
		} catch (error) {
			warn(`Timber could not remove an old problem report: ${messageOf(error)}`);
		}
	}

	/** Move the screenshot of `upload` into `directory` and check it. */
	function takeScreenshot({ deviceId, uploads }: ReportSender, upload: string, directory: string): void {
		if (uploads === undefined) throw new Error("This desktop cannot take a screenshot.");
		const path = join(directory, SCREENSHOT_FILE);
		uploads.take(deviceId, upload, path);
		if (statSync(path).size > MAX_SCREENSHOT_BYTES) throw new Error("The screenshot is too large.");
		if (!isJpeg(path)) throw new Error("The screenshot is not a JPEG.");
		chmodSync(path, 0o600);
	}

	function write(sender: ReportSender, { id, note, text, shot }: ProblemReport, directory: string): void {
		if (shot !== undefined) takeScreenshot(sender, shot, directory);
		const at = now();
		const screenshot = shot === undefined ? "none" : join(folder, id, SCREENSHOT_FILE);
		const header = ["# Timber phone problem report", "", `Received: ${new Date(at).toISOString()}`, `Phone: ${sender.name}`, `Desktop Timber: ${version}`, `Screenshot: ${screenshot}`];
		writeFileSync(join(directory, REPORT_FILE), `${header.join("\n")}\n\n${reportBody(note, text)}\n`, { mode: 0o600, flag: "wx" });
		writeFileSync(join(directory, META_FILE), JSON.stringify({ at, phone: sender.name, note: note.trim(), screenshot: shot !== undefined }), { mode: 0o600, flag: "wx" });
	}

	// What a stop in the middle of a save left.
	for (const name of entries().filter(name => name.startsWith(TEMPORARY))) remove(name);

	return {
		list,
		save(sender, report) {
			// Sent again after an answer that was lost: the screenshot that came with it goes.
			if (read(report.id) !== null) {
				if (report.shot !== undefined) sender.uploads?.drop(sender.deviceId, report.shot);
				return;
			}
			ensureFolder();
			const directory = mkdtempSync(join(folder, TEMPORARY));
			try {
				write(sender, report, directory);
				renameSync(directory, join(folder, report.id));
			} catch (error) {
				rmSync(directory, { recursive: true, force: true });
				throw new Error(`Timber could not save this report: ${messageOf(error)}`);
			}
			const saved = list();
			for (const old of saved.slice(KEPT_REPORTS)) remove(old.id);
			changed?.(saved.slice(0, KEPT_REPORTS));
		},
	};
}
