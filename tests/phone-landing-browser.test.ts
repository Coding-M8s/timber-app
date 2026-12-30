import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { type PhoneCore, phoneHandlers } from "../src/bun/phone-handlers";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { type MockEngine, createMockEngine } from "../src/mainview/engine/mock";
import { applyLandingSample, landingSampleRepository } from "../src/mainview/engine/mock-landing-sample";
import { PERMISSION_REFUSED } from "../src/shared/phone/settings";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { otherReads } from "./support/phone";
import { phonePageFolder } from "./support/phone-page-build";

/*
 * The phone's Landing (issue 1549) in headless Chrome at 320 wide: the page as it ships, paired through the real
 * bridge with a desktop that is the mock engine, whose changes are passed on as the main process passes them.
 * With TIMBER_SHOTS set to a folder, it saves screenshots of the pages there, dark and light, at 390 by 844.
 */

setDefaultTimeout(90_000);

const REPOSITORY = landingSampleRepository.path;
const ROW = `[data-repository="${REPOSITORY}"] [data-repository-row=landing]`;
const SCREEN = "[data-screen=landing]";
let root: string;
let pageFolder: string;
let stores = 0;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-landing-")));
	pageFolder = await phonePageFolder();
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
});

const q = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const shown = (selector: string, what: string) => phone!.until(`${q(selector)} !== null`, what);
const gone = (selector: string, what: string) => phone!.until(`${q(selector)} === null`, what);
const text = (selector: string) => phone!.evaluate<string>(`${q(selector)}?.textContent ?? ""`);
const tap = async (selector: string) => {
	await phone!.evaluate(`${q(selector)}.scrollIntoView({ block: "center" })`);
	await phone!.tap(selector);
};
const action = (name: string) => `[data-action=${name}]:not([disabled])`;
const press = async (name: string) => {
	await shown(action(name), `the ${name} button`);
	await tap(action(name));
};
const onPage = (page: string) => shown(`${SCREEN}[data-page=${page}]`, `the ${page} page`);
const inPhase = (phase: string) => shown(`${SCREEN}[data-phase=${phase}]`, `the phone shows ${phase}`);

/** A desktop with a repository of finished branches, paired with a phone 320 wide. */
async function pairedDesktop() {
	const engine: MockEngine = createMockEngine([landingSampleRepository]);
	applyLandingSample(engine);
	await engine.savePreferences({ showLanding: true });
	mkdirSync(join(root, `store-${stores += 1}`));
	const pairing = createPhonePairing({ file: join(root, `store-${stores}`, "phone.json"), desktopName: "Test desktop" });
	pairing.setEnabled(true);
	bridge = startPhoneBridge({ host: "127.0.0.1", port: 0, pageFolder, log: () => {}, pairing, handlers: { ...otherReads, ...phoneHandlers(engine as unknown as PhoneCore) } });
	engine.onLandingChanged(news => bridge?.send("landingChanged", news));
	phone = await openPhonePage(bridge.newOffer().link);
	await shown("[data-screen=confirm]", "the Confirm screen");
	await phone.tap(".button-main");
	await shown(ROW, "the Mass-merge row");
	await phone.resize(320);
	/** The phone and the desktop show one landing in one phase. */
	const same = async (phase: string) => {
		await inPhase(phase);
		const landing = (await engine.readLanding(REPOSITORY))!;
		expect({ id: await phone!.evaluate<string>(`${q(SCREEN)}.dataset.landing`), phase: landing.phase }).toEqual({ id: landing.id, phase: phase as typeof landing.phase });
	};
	const off = () => {
		pairing.setPermission("landings", false);
		bridge!.send("permissionsChanged", pairing.permissions());
	};
	return { engine, same, off };
}

/** Whether the page fits: nothing sideways, the window's height, and no control under 44px. */
const layout = () => phone!.evaluate<{ sideways: boolean; taller: boolean; small: string[] }>(`(() => {
	const page = document.scrollingElement;
	const controls = [...document.querySelectorAll("[data-screen^=landing] button:not(.status):not(.settings-gear):not(.limits-open), [data-screen^=landing] a.button-second, [data-screen^=landing] label.landing-pick")];
	return {
		sideways: page.scrollWidth > page.clientWidth,
		taller: page.scrollHeight > innerHeight,
		small: controls.filter(each => each.checkVisibility()).map(each => [each, each.getBoundingClientRect()]).filter(([, box]) => box.width < 43.5 || box.height < 43.5).map(([each, box]) => (each.className || each.textContent) + " " + box.width + " by " + box.height),
	};
})()`);
const fits = async () => expect(await layout()).toEqual({ sideways: false, taller: false, small: [] });

/** Dark and light pictures at 390 wide, when a folder for them is named. */
async function picture(name: string): Promise<void> {
	const folder = process.env.TIMBER_SHOTS;
	if (!folder) return;
	mkdirSync(folder, { recursive: true });
	await phone!.resize(390);
	for (const scheme of ["dark", "light"] as const) {
		await phone!.colorScheme(scheme);
		// The page draws the other theme's colors a frame after the setting changes.
		await phone!.evaluate(`new Promise(drawn => requestAnimationFrame(() => requestAnimationFrame(drawn)))`);
		// A color's soft change is taken to its end, so the picture is not of the way there.
		await phone!.evaluate(`document.getAnimations().filter(each => each instanceof CSSTransition).forEach(each => each.finish())`);
		writeFileSync(join(folder, `${name}-${scheme}.png`), await phone!.screenshot());
	}
	await phone!.resize(320);
}

async function openPick(): Promise<void> {
	await tap(ROW);
	await onPage("pick");
	await shown(action("land"), "the plan was read");
}

describe.skipIf(browserPath === null)("Landing on a phone", () => {
	test("Pick, Run, Review, a conflict, Approve and the pull request, the window and the phone on one landing", async () => {
		const { engine, same } = await pairedDesktop();
		await openPick();
		expect(await text("[aria-label='Runs on the desktop']")).toContain("timber ");
		await fits();
		await picture("pick");
		await tap("[data-view=cards]");
		await shown(".landing-board .landing-tile[role=checkbox]", "Pick as tiles");
		await fits();
		await tap("[data-view=list]");

		engine.holdLanding(true);
		await press("land");
		await onPage("run");
		await same("planning");
		await press("stop");
		await same("stopped");
		await press("continue");
		await shown(action("stop"), "it goes on");
		for (let stage = 0; stage < 60 && (await engine.readLanding(REPOSITORY))!.phase !== "combining"; stage++) await engine.stepLanding(REPOSITORY);
		await same("combining");
		await fits();
		await tap("[data-view=cards]");
		await shown(".landing-rail", "the row of steps over the tiles");
		await fits();
		await picture("run-cards");
		await tap(".landing-tile");
		await phone!.until(`${q(".landing-line strong")} !== null`, "a tap on a tile tells its branch");
		// A change of the phone's light or dark setting redraws the tiles, not only the page around them.
		const fill = () => phone!.evaluate<string>(`${q(".landing-tile.is-waiting")}.style.getPropertyValue("--landing-fill")`);
		await phone!.colorScheme("light");
		await phone!.until(`${q(".landing-tile.is-waiting")} !== null`, "a waiting tile");
		const light = await fill();
		await phone!.colorScheme("dark");
		await phone!.until(`${q(".landing-tile.is-waiting")}.style.getPropertyValue("--landing-fill") !== ${JSON.stringify(light)}`, "the tile took the dark theme's color");
		await tap("[data-view=list]");

		engine.holdLanding(false);
		await engine.landingSettled(REPOSITORY);
		await same("ready");
		await press("review");
		await onPage("review");
		await fits();
		await picture("review");
		await tap("[data-view=cards]");
		await shown(".landing-board", "one grid");
		expect(await phone!.evaluate<number>(`document.querySelectorAll(".landing-board").length`)).toBe(1);
		await fits();
		await tap("[data-view=list]");

		await tap("[data-resolved]");
		await shown("[data-screen=landing-conflict] .diff-pane", "the result's lines");
		await fits();
		await picture("conflict");
		await tap("[data-side=ours]");
		await phone!.until(`${q("[data-screen=landing-conflict] .landing-summary")}.textContent.startsWith("Ours, already in the mass-merge")`, "ours");
		await tap("button[aria-label='Back to Mass-merge']");

		await onPage("review");
		await press("approve");
		await onPage("approve");
		expect(await text("[aria-label='Runs on the desktop']")).toContain("timber pr ");
		await fits();
		await picture("approve");
		await press("approve");
		await same("opened");
		expect(await text(".landing-opened")).toContain("Open in browser");
		await fits();
	});

	test("with the setting off Land gives way to the reason, and nothing starts", async () => {
		const { engine, off } = await pairedDesktop();
		await openPick();
		off();
		await gone("[data-action=land]", "Land went");
		expect(await text(".landing-refused")).toBe(PERMISSION_REFUSED.landings);
		await fits();
		expect(await engine.readLanding(REPOSITORY)).toBeNull();
	});
});
