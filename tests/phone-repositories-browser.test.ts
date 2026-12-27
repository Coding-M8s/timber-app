import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { PERMISSION_REFUSED } from "../src/shared/phone/settings";
import { otherReads } from "./support/phone";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";

/*
 * Issue 914: add and remove a repository from the phone page, in the demo on sample data and in headless Chrome. Add
 * repository browses the pretend disk and adds docs-site; the last row of a repository's sheet removes one. Every new
 * control is at least 44 by 44 pixels, nothing runs past the screen's width, and the page itself never scrolls, upright
 * (at 320 and 390 pixels) and sideways. Paired with a bridge, what shows follows the phone permission. With TIMBER_914_SHOTS set to a folder, Workspace, the Add screen, the
 * repository's sheet, and the confirm sheet are saved there as pictures, upright and sideways.
 */

setDefaultTimeout(90_000);

const projectRoot = resolve(import.meta.dirname, "..");
const shots = process.env.TIMBER_914_SHOTS ?? null;
let root: string;
let pageFolder: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-repositories-")));
	pageFolder = join(root, "page");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
	mkdirSync(join(root, "store"));
	mkdirSync(join(root, "off"));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
});

const handlers: PhoneHandlers = { listRepositories: async () => [], listTerminals: async () => [], ...otherReads };

type Way = "upright" | "narrow" | "sideways";

/** The demo on Workspace, upright at 390 pixels, at 320, or sideways (844 by 390). */
async function openDemo(way: Way): Promise<PhonePage> {
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
	phone = await openPhonePage(`http://127.0.0.1:${bridge.port}/`);
	await phone.turn(way === "sideways" ? "sideways" : "upright");
	if (way === "narrow") await phone.resize(320);
	await screen("welcome");
	await tap(".button-second");
	await screen("workspace");
	await phone.until(`document.querySelector("[data-repository]")`, "the sample repositories showed");
	return phone;
}

const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const sheet = (name: string) => phone!.until(`document.querySelector("[data-sheet=${name}]")`, `the ${name} sheet showed`);
const noSheet = () => phone!.until(`!document.querySelector("[data-sheet]")`, "the sheet closed");
const tap = (selector: string) => phone!.tap(selector);
const count = (selector: string) => phone!.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const folder = (name: string) => `[data-screen=add-repository] [data-folder=${name}]`;

/** The Add screen's folder `path` is shown. */
const listed = (path: string) => phone!.until(`document.querySelector(${JSON.stringify(`[data-host-path="${path}"]`)})`, `${path} was listed`);

/** Remove. A press in the confirm sheet's first moments is ignored (`runTooSoon`), so the page's clock is moved on past them instead of waiting. */
async function tapRemove(): Promise<void> {
	await phone!.evaluate(`(() => {
		const now = performance.now.bind(performance);
		performance.now = () => now() + 1000;
	})()`);
	await tap("[data-sheet=remove-repository] [data-action=remove]");
}

/** Open a repository's sheet with its More button, which is out of sight until it has the focus, as a screen reader does. */
async function openSheet(path: string): Promise<void> {
	await phone!.evaluate(`document.querySelector(${JSON.stringify(`[data-move="repository:${path}"]`)}).click()`);
	await sheet("color");
}

/** Open a repository's sheet and choose Remove repository in it, which the sheet that asks takes the place of. */
async function askToRemove(path: string): Promise<void> {
	await openSheet(path);
	await tap("[data-sheet=color] [data-action=remove-repository]");
	await sheet("remove-repository");
}

async function removeThroughSheets(path: string): Promise<void> {
	await askToRemove(path);
	await tapRemove();
	await noSheet();
}

/** Every new control that is smaller than 44 by 44, as text. */
const SMALL = `(() => [...document.querySelectorAll(".add-repository, .host-up, .host-folder-open, .host-folder-add, .host-added, .host-actions button, [data-sheet] button, [data-screen=add-repository] .back")]
	.filter(element => element.checkVisibility())
	.map(element => ({ element, box: element.getBoundingClientRect() }))
	.filter(({ box }) => box.width < 43.5 || box.height < 43.5)
	.map(({ element, box }) => element.tagName + "." + element.className + " " + Math.round(box.width) + "x" + Math.round(box.height)))()`;

const PAGE = `(() => {
	const page = document.scrollingElement;
	const problems = [];
	if (page.scrollTop !== 0 || page.scrollLeft !== 0) problems.push("the page scrolled");
	if (page.scrollHeight !== innerHeight) problems.push("the page is " + page.scrollHeight + " tall in a window of " + innerHeight);
	if (page.scrollWidth > innerWidth) problems.push("the page is " + page.scrollWidth + " wide in a window of " + innerWidth);
	return problems;
})()`;

const fits = async (what: string) => {
	expect([what, await phone!.evaluate<string[]>(PAGE)]).toEqual([what, []]);
	expect([what, await phone!.evaluate<string[]>(SMALL)]).toEqual([what, []]);
};

async function shot(name: string, way: Way): Promise<void> {
	if (shots === null || way === "narrow") return;
	mkdirSync(shots, { recursive: true });
	writeFileSync(join(shots, `${name}-${way}.png`), await phone!.screenshot());
}

describe.skipIf(browserPath === null)("add and remove a repository on the phone page (issue 914)", () => {
	test("the Add button ends the list, the screen browses and goes up, docs-site is added and shown, and the sheets remove it again", async () => {
		await openDemo("upright");
		const button = await phone!.evaluate<{ height: number; disabled: string | null }>(`(() => {
			const button = document.querySelector("[data-action=add-repository]");
			return { height: button.getBoundingClientRect().height, disabled: button.getAttribute("aria-disabled") };
		})()`);
		expect(button.height).toBeGreaterThanOrEqual(44);
		expect(button.disabled).toBe("false");
		expect(await count("[data-repository=\"/work/docs-site\"]")).toBe(0);

		await tap("[data-action=add-repository]");
		await screen("add-repository");
		await listed("/work");
		expect(await count("[data-screen=add-repository] [data-action=up]")).toBe(0);
		expect(await phone!.evaluate<string>(`document.querySelector(${JSON.stringify(folder("docs-site"))}).textContent`)).toContain("Git repository");
		expect(await count(`${folder("notes")} [data-action=add]`)).toBe(0);

		// Down into a plain folder and its empty folder, then up twice.
		await tap(`${folder("notes")} [data-action=open]`);
		await listed("/work/notes");
		await phone!.until(`document.querySelector("[data-screen=add-repository] [data-folder=ideas]")`, "the folders of notes showed");
		await tap(`${folder("ideas")} [data-action=open]`);
		await listed("/work/notes/ideas");
		await phone!.until(`document.querySelector("[data-empty=folders]")`, "the empty folder said so");
		await tap("[data-screen=add-repository] [data-action=up]");
		await listed("/work/notes");
		await tap("[data-screen=add-repository] [data-action=up]");
		await listed("/work");
		await fits("the Add screen");

		await tap(`${folder("docs-site")} [data-action=add]`);
		await screen("workspace");
		await phone!.until(`document.querySelector("[data-repository=\\"/work/docs-site\\"]")`, "the row of docs-site showed");

		// It is listed now: the Add screen says Added in place of the button.
		await tap("[data-action=add-repository]");
		await screen("add-repository");
		await phone!.until(`document.querySelector("[data-screen=add-repository] [data-folder=docs-site] [data-added]")`, "docs-site was marked Added");
		expect(await count(`${folder("docs-site")} [data-action=add]`)).toBe(0);
		await tap("[data-screen=add-repository] [aria-label=Back]");
		await screen("workspace");

		await removeThroughSheets("/work/docs-site");
		await phone!.until(`!document.querySelector("[data-repository=\\"/work/docs-site\\"]")`, "docs-site left the list");
	});

	test("the sheets of a repository whose sessions run warn, Cancel keeps it, and removing it takes its sessions out of the list", async () => {
		await openDemo("upright");
		const summary = () => phone!.evaluate<string>(`document.querySelector("[data-agents-summary]")?.textContent ?? ""`);
		expect(await summary()).toContain("needs you");
		await askToRemove("/work/timber");
		expect(await count("[data-sheet]")).toBe(1);
		expect(await phone!.evaluate<string>(`document.querySelector("[data-sheet=remove-repository]").textContent`)).toContain("/work/timber");
		expect(await phone!.evaluate<string>(`document.querySelector("[data-warning=sessions]").textContent`)).toMatch(/^\d+ sessions run here\. Removing the repository ends them\.$/);
		expect(await phone!.evaluate(`document.querySelector("[data-warning=sessions]").getAttribute("role")`)).toBe("alert");
		await tap("[data-sheet=remove-repository] [data-action=cancel]");
		await noSheet();
		expect(await count("[data-repository=\"/work/timber\"]")).toBe(1);

		await removeThroughSheets("/work/timber");
		await phone!.until(`!document.querySelector("[data-repository=\\"/work/timber\\"]")`, "timber left the list");
		await phone!.until(`!document.querySelector("[data-agents-summary]")?.textContent.includes("needs you")`, "its sessions left the summary");
		expect(await summary()).not.toContain("working");
	});

	test("while phones may not, the Add screen says only where to allow it and Remove repository is off; both follow the setting at once", async () => {
		const asked: (string | null)[] = [];
		const pairing = createPhonePairing({ file: join(root, "off", "phone.json"), desktopName: "Test desktop" });
		pairing.setEnabled(true);
		pairing.setPermission("repositories", false);
		bridge = startPhoneBridge({
			host: "127.0.0.1", port: 0, pageFolder, log: () => {}, pairing,
			handlers: { ...handlers, listRepositories: async () => [sampleRepositories[0]!], listHostFolders: async ({ path }) => (asked.push(path), { outcome: "listed", path: "/work", parent: null, folders: [{ name: "app", repository: true }], more: 0 }) },
		});
		/** As the main process does when Settings, Phone changes the permission. */
		const allow = (on: boolean) => {
			pairing.setPermission("repositories", on);
			bridge!.send("permissionsChanged", pairing.permissions());
		};
		phone = await openPhonePage(bridge.newOffer().link);
		await screen("confirm");
		await tap(".button-main");
		await screen("workspace");
		await phone.until(`document.querySelector("[data-action=add-repository]")?.getAttribute("aria-disabled") === "false"`, "the list was read");
		await tap("[data-action=add-repository]");
		await phone.until(`document.querySelector("[data-problem=off]")?.textContent === ${JSON.stringify(PERMISSION_REFUSED.repositories)}`, "where to allow it was said");
		expect(await count("[data-host-path], [data-action=try-again]")).toBe(0);
		expect(asked).toEqual([]);
		allow(true);
		await listed("/work");
		expect(asked).toEqual([null]);
		allow(false);
		await phone.until(`document.querySelector("[data-problem=off]") && !document.querySelector("[data-host-path]")`, "the folders went");
		await tap("[data-screen=add-repository] [aria-label=Back]");
		await screen("workspace");

		const row = "[data-sheet=color] [data-action=remove-repository]";
		const rowIs = (off: boolean) => phone!.until(`document.querySelector("${row}")?.getAttribute("aria-disabled") === "${off}"`, `Remove repository was ${off ? "off" : "on"}`);
		await openSheet("/work/timber");
		await rowIs(true);
		expect(await phone.evaluate<string>(`document.querySelector("${row}").textContent`)).toContain(PERMISSION_REFUSED.repositories);
		await tap(row);
		expect(await count("[data-sheet=remove-repository]")).toBe(0);
		allow(true);
		await rowIs(false);
		await tap(row);
		await sheet("remove-repository");
	});

	test.each([["upright", "upright"], ["narrow", "at 320 pixels"], ["sideways", "sideways"]] as const)("%s: every new control is at least 44 pixels, and the page never scrolls (%s)", async (way) => {
		await openDemo(way);
		await shot("workspace-header", way);
		await fits("Workspace");

		await tap("[data-action=add-repository]");
		await screen("add-repository");
		await listed("/work");
		await fits("the Add screen at the home folder");
		await tap(`${folder("notes")} [data-action=open]`);
		await listed("/work/notes");
		await fits("the Add screen in a folder");
		await tap("[data-screen=add-repository] [aria-label=Back]");
		await screen("workspace");
		await tap("[data-action=add-repository]");
		await screen("add-repository");
		await listed("/work");
		await shot("add-screen", way);
		// docs-site's row: its open button and its Add button, each at least 44 tall, side by side.
		const row = await phone!.evaluate<{ open: number; add: number; side: boolean }>(`(() => {
			const row = document.querySelector("[data-screen=add-repository] [data-folder=docs-site]");
			const open = row.querySelector("[data-action=open]").getBoundingClientRect();
			const add = row.querySelector("[data-action=add]").getBoundingClientRect();
			return { open: open.height, add: Math.min(add.width, add.height), side: add.left >= open.right - 0.5 };
		})()`);
		expect(row.open).toBeGreaterThanOrEqual(44);
		expect(row.add).toBeGreaterThanOrEqual(44);
		expect(row.side).toBe(true);
		await tap("[data-screen=add-repository] [aria-label=Back]");
		await screen("workspace");

		await openSheet("/work/timber");
		// The row is the sheet's last, in the error color, and can be reached by scrolling the sheet.
		expect(await phone!.evaluate(`(() => {
			const row = document.querySelector("[data-sheet=color] [data-action=remove-repository]");
			row.scrollIntoView({ block: "nearest" });
			const { top, bottom } = row.getBoundingClientRect();
			const error = document.createElement("i");
			error.style.color = "var(--error)";
			row.append(error);
			const colors = [getComputedStyle(row.querySelector(".row-name")).color, getComputedStyle(error).color];
			error.remove();
			return { last: [...document.querySelectorAll("[data-sheet=color] .action-row")].at(-1) === row, shown: top >= 0 && bottom <= innerHeight, colored: colors[0] === colors[1] };
		})()`)).toEqual({ last: true, shown: true, colored: true });
		await fits("the repository's sheet");
		await shot("repository-sheet", way);
		await tap("[data-sheet=color] [data-action=remove-repository]");
		await sheet("remove-repository");
		await fits("the confirm sheet");
		await shot("confirm-sheet", way);
		await tap("[data-sheet=remove-repository] [data-action=cancel]");
		await noSheet();
		await fits("Workspace after the sheets");
	});
});
