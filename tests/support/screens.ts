import { describe, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { SETTINGS_SECTIONS, type SettingsSection } from "../../src/mainview/store/state";
import { stillChromePath } from "./browser";
import { screensProblem, screensStateFor } from "./pinned-chrome";
import { decodePng, encodePng } from "./png";
import { type CompareTolerance, compareImages } from "./screen-compare";

/**
 * Screenshot tests of the main screens (issue 928; docs/architecture.md,
 * "Screenshot tests"). Each screen is a page held still (./still.ts) in a
 * fixed mock state at a fixed window size, compared with its kept image in
 * tests/screens. A screen that does not match writes its kept, current, and
 * difference images into artifacts/screen-diffs, which CI uploads.
 * `bun run test:screens:update` writes the kept images instead.
 */

const projectRoot = resolve(import.meta.dirname, "../..");
export const KEPT_FOLDER = join(projectRoot, "tests/screens");
export const DIFF_FOLDER = join(projectRoot, "artifacts/screen-diffs");

/** Every screen with a kept image. A kept image whose screen is not listed here fails a test, so a renamed or removed screen takes its image with it. Settings has one for each of its sections. */
export const SCREEN_NAMES: readonly ScreenName[] = [
	"sidebar",
	"workspace-sessions",
	"changes",
	"diff",
	"files",
	"new-worktree",
	"rebase",
	"done",
	"chops",
	"issues-board",
	"phone-workspace",
	"phone-terminal",
	...SETTINGS_SECTIONS.map(section => `settings-${section}` as const),
];
export type ScreenName = "sidebar" | "workspace-sessions" | "changes" | "diff" | "files" | "new-worktree" | "rebase" | "done" | "chops" | "issues-board" | "phone-workspace" | "phone-terminal" | `settings-${SettingsSection}`;

/**
 * How far a screenshot may differ from its kept image: no pixel may change by
 * more than 2 of 255 in any channel, which leaves room for rounding and no
 * more. A move of a hairline or a small change of a color shows. The pinned
 * Chrome draws the screens the same on a developer's Linux machine and on CI's
 * runner; when another version does not, update the kept images with it
 * (docs/architecture.md, "Screenshot tests") rather than loosen this.
 */
export const SCREEN_TOLERANCE: CompareTolerance = { channel: 2, pixels: 0 };

/** Whether `bun run test:screens:update` runs: kept images are written instead of compared. */
export const updatingScreens = process.env.TIMBER_UPDATE_SCREENS === "1";

/**
 * Whether the screenshot tests run here: on Linux x64, with the pinned Chrome
 * fetched (./pinned-chrome.ts). Text is drawn differently on each system, so
 * the kept images, made on Linux as CI runs, would not match elsewhere.
 */
const screensState = screensStateFor(process.platform, process.arch, stillChromePath !== null);

/**
 * A describe of screenshot tests, skipped where they cannot run. It has a
 * failing test instead where the pinned Chrome is not fetched, and where
 * updating the kept images cannot run.
 */
export function describeScreens(name: string, body: () => void): void {
	const problem = screensProblem(screensState, updatingScreens);
	if (problem !== null) {
		test(`${name}: cannot run`, () => {
			throw new Error(problem);
		});
	}
	describe.skipIf(screensState !== "run")(name, body);
}

/**
 * Whether the desktop test page has read what every screen shows from the
 * start: the sample's repositories, the Timber in use, and the app's version,
 * each answered a moment after the page loads, and later on a busy machine.
 */
export const SCREENS_READY = `(() => {
	const state = window.timberTestStore.getState();
	return state.repositories.some(repository => repository.path === "/work/timber") && state.timber !== null && state.appVersion !== null;
})()`;

/** What a screenshot test needs of a page: the desktop's or the phone's. */
interface Shown {
	evaluate<Value>(expression: string): Promise<Value>;
	screenshot(): Promise<Uint8Array>;
}

/** The version of the Chrome that took the screen, for a failure message. */
function browserVersion(): string {
	if (stillChromePath === null) return "no browser";
	return spawnSync(stillChromePath, ["--version"], { encoding: "utf8" }).stdout?.trim() || stillChromePath;
}

/** Wait for the fonts, the images, and two frames, so what is drawn has settled, then cover each element `mask` matches with one gray. */
async function settle(page: Shown, mask: readonly string[]): Promise<void> {
	await page.evaluate(`(async () => {
		await document.fonts.ready;
		await Promise.all([...document.images].map(image => image.decode().catch(() => {})));
		await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
		const cover = document.createElement("div");
		cover.id = "timber-test-masks";
		for (const element of ${JSON.stringify(mask)}.flatMap(selector => [...document.querySelectorAll(selector)])) {
			const box = element.getBoundingClientRect();
			const patch = document.createElement("div");
			patch.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;background:#808080;left:" + box.left + "px;top:" + box.top + "px;width:" + box.width + "px;height:" + box.height + "px";
			cover.append(patch);
		}
		document.body.append(cover);
		await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
	})()`);
}

/** How many screenshots a screen may take to come out the same twice in a row. */
const STEADY_TRIES = 10;

/**
 * A screenshot taken when the page has stopped changing: two in a row, a
 * tenth of a second apart, are the same. A read that the test's wait did not
 * cover, finishing after it, would otherwise be caught halfway. After
 * STEADY_TRIES, the last one, which then fails its comparison.
 */
async function steadyShot(page: Shown): Promise<Uint8Array> {
	let shot = await page.screenshot();
	for (let tries = 1; tries < STEADY_TRIES; tries++) {
		await Bun.sleep(100);
		const again = await page.screenshot();
		if (Buffer.from(again).equals(Buffer.from(shot))) return again;
		shot = again;
	}
	return shot;
}

/** Where the kept images are and where a failed screen's images go, and whether kept images are written instead of compared: a test of `expectScreen` gives its own. */
export interface ScreenPlaces {
	kept: string;
	diffs: string;
	updating: boolean;
}

const PLACES: ScreenPlaces = { kept: KEPT_FOLDER, diffs: DIFF_FOLDER, updating: updatingScreens };

/**
 * The screens whose images in the diffs folder this run has removed. A
 * screen's leftovers from an earlier run are removed at its first comparison
 * only, so a later comparison of the same screen that passes, as the
 * desktop's "two runs in a row" test makes, keeps a first one's failure for CI.
 */
const cleared = new Set<string>();

/** Whether `kept` and `shot` match, by their bytes or else within SCREEN_TOLERANCE, or why not. A kept file that is not a PNG this reads never matches while updating, so the update can replace it. */
function compareShot(kept: Uint8Array, shot: Uint8Array, updating: boolean): ReturnType<typeof compareImages> | "matches" | "unreadable" {
	if (Buffer.from(kept).equals(Buffer.from(shot))) return "matches";
	let keptPixels;
	try {
		keptPixels = decodePng(kept);
	} catch (error) {
		if (updating) return "unreadable";
		throw error;
	}
	const comparison = compareImages(keptPixels, decodePng(shot), SCREEN_TOLERANCE);
	return comparison.matches ? "matches" : comparison;
}

/**
 * Take the page as it is now and compare it with the screen's kept image.
 * `mask` names parts whose look is not the app's own and is not the same on
 * every machine, such as a terminal that WebGL draws; each is covered with one
 * gray. Fails with the difference written into DIFF_FOLDER. While updating,
 * writes the kept image instead when it is missing or does not match, and
 * leaves one that matches as it is.
 */
export async function expectScreen(page: Shown, name: ScreenName, options: { mask?: readonly string[]; places?: ScreenPlaces } = {}): Promise<void> {
	const places = options.places ?? PLACES;
	await settle(page, options.mask ?? []);
	const shot = await steadyShot(page);
	await page.evaluate(`document.getElementById("timber-test-masks")?.remove()`);
	const keptFile = join(places.kept, `${name}.png`);
	const diffFile = (kind: string) => join(places.diffs, `${name}.${kind}.png`);
	if (!cleared.has(diffFile("now"))) {
		for (const kind of ["kept", "now", "diff"]) rmSync(diffFile(kind), { force: true });
		cleared.add(diffFile("now"));
	}
	const kept = existsSync(keptFile) ? new Uint8Array(readFileSync(keptFile)) : null;
	const comparison = kept === null ? null : compareShot(kept, shot, places.updating);
	if (comparison === "matches") return;
	if (places.updating) {
		mkdirSync(places.kept, { recursive: true });
		writeFileSync(keptFile, shot);
		return;
	}
	mkdirSync(places.diffs, { recursive: true });
	writeFileSync(diffFile("now"), shot);
	if (kept === null || comparison === null || comparison === "unreadable") {
		throw new Error(`The screen ${name} has no kept image in tests/screens. Run bun run test:screens:update, or copy ${name}.now.png from ${places.diffs}.`);
	}
	writeFileSync(diffFile("kept"), kept);
	writeFileSync(diffFile("diff"), encodePng(comparison.difference));
	throw new Error(`The screen ${name} does not match its kept image: ${comparison.reason}. Taken with ${browserVersion()}. Its kept, current (now), and difference (diff) images are in ${places.diffs}. When the change is meant, run bun run test:screens:update, or, where that cannot run, copy ${name}.now.png from CI's screen-diffs artifact into tests/screens/${name}.png.`);
}
