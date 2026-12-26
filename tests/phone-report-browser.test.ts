import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPhoneReports } from "../src/bun/phone-reports";
import { type PhoneUploadStore, createPhoneUploads } from "../src/bun/phone-uploads";
import { browserPath } from "./support/browser";
import { EMPTY, onScreen, openSettings, pairWith, phone, setUpPhonePage, startBridge } from "./support/phone-page";

/*
 * "Report a problem" on the phone page as it ships (issue 1188), over the real bridge in headless Chrome: made from
 * Settings and from the button on every screen, shown before it is sent, saved by the real store, and kept while the
 * desktop is away.
 */

setUpPhonePage();

const folders: string[] = [];
const uploadStores: PhoneUploadStore[] = [];

afterEach(() => {
	for (const store of uploadStores.splice(0)) store.stopped();
	for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** The stores the desktop saves reports with, in a folder of their own. */
function desktopStores() {
	const folder = mkdtempSync(join(tmpdir(), "timber-app-phone-report-"));
	folders.push(folder);
	const uploads = createPhoneUploads({ folder: join(folder, "uploads"), deliver: () => ({ outcome: "pasted" }) });
	uploadStores.push(uploads);
	return { uploads, reports: createPhoneReports({ folder: join(folder, "reports"), version: "9.8.7" }) };
}

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** Puts a picture in the report's input, as the phone's photo picker would. */
const pickScreenshot = () => phone!.evaluate(`(() => {
	const input = document.querySelector("[data-screen=report] input[type=file]");
	const data = new DataTransfer();
	data.items.add(new File([Uint8Array.from(atob("${PNG}"), letter => letter.charCodeAt(0))], "shot.png", { type: "image/png" }));
	input.files = data.files;
	input.dispatchEvent(new Event("change", { bubbles: true }));
})()`);

const note = async (text: string) => {
	await phone!.tap("#report-note");
	await phone!.type(text);
};
const preview = () => phone!.evaluate<string>(`document.querySelector(".report-preview").textContent`);
const sentWords = () => phone!.evaluate<string>(`document.querySelector("[data-screen=report] [role=status]").textContent`);
const reportGone = () => phone!.until(`!document.querySelector("[data-screen=report]")`, "the report closed");
const sent = () => phone!.until(`document.querySelector("[data-action=close-report]") && document.querySelector("[data-screen=report] [role=status]").textContent.startsWith("Sent.")`, "the report was sent");

describe.skipIf(browserPath === null)("the phone's problem report", () => {
	test("from Settings shows what it will send, with a turn's sizes before and after, and the desktop saves it with the screenshot", async () => {
		const stores = desktopStores();
		const { link } = startBridge({ handlers: EMPTY, ...stores });
		await pairWith(link());
		await onScreen("workspace");
		await phone!.turn("upright");
		await openSettings();
		await phone!.turn("sideways");
		await phone!.turn("upright");
		await phone!.tap(".push-row [data-action=report-problem]");
		await onScreen("report");
		const shown = await preview();
		expect(shown).toStartWith("What went wrong: (not said)\n\nTaken: ");
		expect(shown).toContain("\nScreen: settings\n");
		expect(shown).toContain("orientationchange");
		expect(shown).toMatch(/before this turn: inner 390x844[^\n]*portrait/);
		expect(shown).toContain("inner 844x390");
		expect(shown).toContain("safe 47/0/34/0");
		// The screen scrolls inside itself, and the page never does.
		expect(await phone!.evaluate(`document.documentElement.scrollHeight === window.innerHeight`)).toBe(true);

		await note("The list stayed wide");
		await pickScreenshot();
		await phone!.until(`document.querySelector(".report-shot img")?.naturalWidth === 1`, "the screenshot showed");
		expect(await preview()).toStartWith("What went wrong: The list stayed wide\n");
		const promised = await preview();
		await phone!.tap("[data-action=send-report]");
		await sent();
		const [saved] = stores.reports.list();
		expect(saved).toMatchObject({ note: "The list stayed wide", screenshot: true });
		const file = readFileSync(saved!.path, "utf8");
		// What was shown is what was saved, after the desktop's own lines.
		expect(file).toEndWith(`\n\n${promised}\n`);
		expect([...readFileSync(saved!.path.replace("report.md", "screenshot.jpg")).subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
		await phone!.tap("[data-action=close-report]");
		await reportGone();
		await onScreen("settings");
		expect(await phone!.evaluate(`localStorage.getItem("timber-phone-reports")`)).toBeNull();
	});

	test("the switch puts the button on every screen; Back closes the report and nothing under it", async () => {
		const stores = desktopStores();
		const { link } = startBridge({ handlers: EMPTY, ...stores });
		await pairWith(link());
		await onScreen("workspace");
		expect(await phone!.evaluate(`document.querySelector(".report-button")`)).toBeNull();
		await openSettings();
		await phone!.tap("[data-report-button] [role=switch]");
		await phone!.until(`document.querySelector(".report-button")`, "the button showed");
		await phone!.tap("[data-screen=settings] .back");
		await onScreen("workspace");
		await phone!.tap("[data-connection]");
		await onScreen("connection-log");
		await Bun.sleep(100);
		// Over the connection log, which is over the workspace.
		await phone!.tap(".report-button");
		await onScreen("report");
		await Bun.sleep(100);
		await phone!.evaluate(`history.back()`);
		await reportGone();
		expect(await phone!.evaluate(`document.querySelector("[data-screen=connection-log]") !== null`)).toBe(true);
		await phone!.evaluate(`history.back()`);
		await phone!.until(`!document.querySelector("[data-screen=connection-log]")`, "the log closed");
		await onScreen("workspace");
		const size = await phone!.evaluate<number[]>(`(() => { const box = document.querySelector(".report-button").getBoundingClientRect(); return [box.width, box.height, Math.round(innerWidth - box.right)]; })()`);
		expect(size).toEqual([44, 44, 4]);
	});

	test("made with the connection lost it is kept, and sent when the desktop is back", async () => {
		const stores = desktopStores();
		const first = startBridge({ handlers: EMPTY, ...stores });
		await pairWith(first.link());
		await onScreen("workspace");
		await openSettings();
		first.bridge.stop();
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Not connected"`, "the page lost the desktop");
		await phone!.tap(".push-row [data-action=report-problem]");
		await onScreen("report");
		await note("No desktop");
		await phone!.tap("[data-action=send-report]");
		await phone!.until(`document.querySelector("[data-action=close-report]")`, "Send said what came of it");
		expect(await sentWords()).toStartWith("Kept on this phone.");
		expect(await phone!.evaluate(`document.querySelectorAll(".report-waiting li").length`)).toBe(1);
		expect(stores.reports.list()).toEqual([]);

		// Kept in the phone's storage, so a page loaded again still has it (tests/phone-report-queue.test.ts).
		expect(await phone!.evaluate(`localStorage.getItem("timber-phone-reports")`)).toContain("No desktop");
		startBridge({ handlers: EMPTY, pairing: first.pairing, port: first.port, ...stores });
		await phone!.until(`localStorage.getItem("timber-phone-reports") === null`, "the report was sent", true);
		expect(stores.reports.list().map(report => report.note)).toEqual(["No desktop"]);
	});
});
