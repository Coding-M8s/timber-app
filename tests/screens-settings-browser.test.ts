import { afterAll, beforeAll, test } from "bun:test";
import { type BrowserPage, openSidebarPage } from "./support/browser";
import { SETTINGS_SECTIONS } from "../src/mainview/store/state";
import { SCREENS_READY, describeScreens, expectScreen } from "./support/screens";

/**
 * Screenshot tests of every section of the Settings dialog (issue 928), as
 * ./screens-desktop-browser.test.ts takes the window's other main screens:
 * the app over the mock engine's usual sample, held still, at 1280 by 800.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;

describeScreens("the Settings dialog's sections", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("sidebar-page.tsx", {}, { still: true });
		await page.resize(1280, 800);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	for (const section of SETTINGS_SECTIONS) {
		test(`Settings, ${section}`, async () => {
			await page.reload();
			await page.until(SCREENS_READY, "the sample was listed and Timber found");
			await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: ${JSON.stringify(section)} })`);
			await page.until(`${PANEL}?.querySelector(".settings-section") != null && !${PANEL}.textContent.includes("Reading")`, `Settings showed ${section}`);
			// A terminal in a section is drawn by xterm.js, with glyphs from the machine's own fonts.
			await expectScreen(page, `settings-${section}`, { mask: [".xterm"] });
		});
	}
});
