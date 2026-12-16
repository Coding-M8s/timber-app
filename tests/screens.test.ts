import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Pixels, decodePng, encodePng } from "./support/png";
import { KEPT_FOLDER, SCREEN_NAMES, type ScreenPlaces, expectScreen } from "./support/screens";

/** The kept images of the screenshot tests (issue 928): one for each listed screen, and none left from a screen renamed or removed. */
describe("the screenshot tests' kept images", () => {
	test("tests/screens holds exactly one PNG for each screen in SCREEN_NAMES", () => {
		expect(readdirSync(KEPT_FOLDER).sort()).toEqual(SCREEN_NAMES.map(name => `${name}.png`).sort());
	});
});

/** An image of one color, as a PNG. */
const image = (red: number, width = 3, height = 2): Uint8Array => {
	const pixels: Pixels = { width, height, data: new Uint8Array(width * height * 4) };
	for (let at = 0; at < pixels.data.length; at += 4) pixels.data.set([red, 10, 20, 255], at);
	return encodePng(pixels);
};

/** A page that shows `shot`, and the scripts it was asked to run. */
const pageShowing = (shot: Uint8Array) => {
	const ran: string[] = [];
	return { ran, page: { evaluate: async <Value>(expression: string) => { ran.push(expression); return undefined as Value; }, screenshot: async () => shot } };
};

describe("comparing a screen with its kept image", () => {
	let folder: string;
	let places: ScreenPlaces;
	const keptFile = () => join(places.kept, "sidebar.png");
	const diffs = () => existsSync(places.diffs) ? readdirSync(places.diffs).sort() : [];

	beforeEach(() => {
		folder = mkdtempSync(join(tmpdir(), "timber-app-screens-"));
		places = { kept: join(folder, "kept"), diffs: join(folder, "diffs"), updating: false };
	});

	afterEach(() => {
		rmSync(folder, { recursive: true, force: true });
	});

	test("a screen like its kept image passes and writes nothing; the masks it laid are taken away", async () => {
		const { page, ran } = pageShowing(image(100));
		await expectScreen(page, "sidebar", { places: { ...places, updating: true } });
		await expectScreen(page, "sidebar", { places, mask: [".xterm"] });
		expect(diffs()).toEqual([]);
		expect(ran.some(script => script.includes(`[".xterm"]`))).toBe(true);
		expect(ran.at(-1)).toBe(`document.getElementById("timber-test-masks")?.remove()`);
	});

	test("a screen within the tolerance passes, and an update leaves its kept image as it was", async () => {
		await expectScreen(pageShowing(image(100)).page, "diff", { places: { ...places, updating: true } });
		const before = readFileSync(join(places.kept, "diff.png"));
		await expectScreen(pageShowing(image(102)).page, "diff", { places });
		await expectScreen(pageShowing(image(102)).page, "diff", { places: { ...places, updating: true } });
		expect(readFileSync(join(places.kept, "diff.png"))).toEqual(before);
	});

	test("a screen that changed fails, naming the pixels, and writes its kept, current, and difference images", async () => {
		await expectScreen(pageShowing(image(100)).page, "changes", { places: { ...places, updating: true } });
		await expect(expectScreen(pageShowing(image(103)).page, "changes", { places })).rejects.toThrow("does not match its kept image: 6 pixels changed, more than the 0 allowed");
		expect(diffs()).toEqual(["changes.diff.png", "changes.kept.png", "changes.now.png"]);
		expect([...decodePng(readFileSync(join(places.diffs, "changes.diff.png"))).data.slice(0, 4)]).toEqual([255, 0, 255, 255]);
		expect(readFileSync(join(places.diffs, "changes.now.png"))).toEqual(Buffer.from(image(103)));
	});

	test("a later pass of the same screen keeps an earlier failure's images for CI", async () => {
		await expectScreen(pageShowing(image(100)).page, "done", { places: { ...places, updating: true } });
		await expectScreen(pageShowing(image(200)).page, "done", { places }).catch(() => {});
		await expectScreen(pageShowing(image(100)).page, "done", { places });
		expect(diffs()).toEqual(["done.diff.png", "done.kept.png", "done.now.png"]);
	});

	test("a screen with no kept image fails and writes its current image; an update writes the kept image", async () => {
		await expect(expectScreen(pageShowing(image(50)).page, "files", { places })).rejects.toThrow("The screen files has no kept image in tests/screens.");
		expect(diffs()).toEqual(["files.now.png"]);
		await expectScreen(pageShowing(image(50)).page, "files", { places: { ...places, updating: true } });
		expect(readFileSync(join(places.kept, "files.png"))).toEqual(Buffer.from(image(50)));
	});

	test("an update replaces a kept image that is not a PNG, and a comparison with one fails", async () => {
		await expectScreen(pageShowing(image(1)).page, "sidebar", { places: { ...places, updating: true } });
		writeFileSync(keptFile(), "<<<<<<< conflict");
		await expect(expectScreen(pageShowing(image(1)).page, "sidebar", { places })).rejects.toThrow("These bytes are not a PNG.");
		await expectScreen(pageShowing(image(1)).page, "sidebar", { places: { ...places, updating: true } });
		expect(readFileSync(keptFile())).toEqual(Buffer.from(image(1)));
	});
});
