import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The window while it shows another computer (issue 1649), over the mock engine and a stand-in for Electrobun's web
 * view element: where things lie, which keys still work, and when the page is hidden. Layout and focus need a real
 * browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const VIEW = `document.querySelector("electrobun-webview")`;
const SWITCH = (name: string) => `[...document.querySelectorAll(".computer-switch button")].find(button => button.textContent === ${JSON.stringify(name)})`;
/** As Electrobun's element does: given a size by a style of its own, made, then able to be hidden, then the page asks to be shown. */
const STAND_IN = `document.head.prepend(Object.assign(document.createElement("style"), { textContent: "electrobun-webview { display: block; width: 800px; height: 300px; }" })); customElements.define("electrobun-webview", class extends HTMLElement {
	listeners = {};
	connectedCallback() {
		requestAnimationFrame(() => {
			this.setupObservers?.({});
			setTimeout(() => this.listeners["host-message"]?.({ detail: "timber-hosted" }), 20);
		});
	}
	setupObservers() {}
	syncDimensions() { this.dataset.placed = String(Number(this.dataset.placed ?? 0) + 1); }
	on(name, listener) { this.listeners[name] = listener; }
	toggleHidden(hidden) { this.dataset.hidden = String(hidden); }
})`;

describe.skipIf(browserPath === null || process.platform === "win32")("switching to a computer", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.evaluate(STAND_IN);
		await page.evaluate(`${STORE}.addComputer({ link: ${ENGINE}.makeMockComputerLink("laptop"), name: "Laptop" }).then(() => true)`);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const shown = () => page.until(`${VIEW}?.dataset.hidden === "false"`, "the computer's page showed");
	const fits = async () => expect(await page.evaluate<boolean>(`document.documentElement.scrollHeight <= window.innerHeight`)).toBe(true);
	const dialog = () => page.evaluate<string | null>(`${STORE}.getState().dialog?.kind ?? null`);

	test("its page takes the workspace's place under a title bar that says so, and switching back removes it", async () => {
		await page.until(`${SWITCH("Laptop")} != null`, "the switcher offers it");
		await page.evaluate(`${SWITCH("Laptop")}.click()`);
		await shown();
		expect(await page.evaluate<string>(`document.querySelector(".titlebar-you").textContent`)).toBe("You are on Laptop");
		const layout = await page.evaluate<{ view: number; bar: number; window: number; bottom: number; inert: boolean }>(`(() => {
			const view = ${VIEW}.getBoundingClientRect();
			return { view: view.top, bar: document.querySelector(".titlebar").getBoundingClientRect().bottom, window: window.innerHeight, bottom: view.bottom, inert: document.querySelector(".computer-own").inert };
		})()`);
		expect(layout.view).toBeCloseTo(layout.bar, 0);
		expect(layout.bottom).toBeCloseTo(layout.window, 0);
		expect(layout.inert).toBe(true);
		await fits();

		await page.evaluate(`${SWITCH("This computer")}.click()`);
		await page.until(`${VIEW} == null && !document.querySelector(".computer-own").inert`, "this computer is back");
		await fits();
	}, 30_000);

	test("this computer's shortcuts do nothing there, and the palette's still opens it over a hidden page", async () => {
		await page.evaluate(`${SWITCH("Laptop")}.click()`);
		await shown();
		await page.press("P", "ctrl");
		expect(await dialog()).toBeNull();
		await page.press("P", "ctrlShift");
		await page.until(`${STORE}.getState().dialog?.kind === "palette"`, "the palette opened");
		await page.until(`${VIEW}.dataset.hidden === "true"`, "the page is hidden under it");
		await page.press("Escape");
		await page.until(`${STORE}.getState().dialog === null`, "it closed");
		await shown();
		await page.evaluate(`${STORE}.showComputer(null)`);
		await page.until(`${VIEW} == null`, "back");
	}, 30_000);

	test("a note has its own row above the page, which stays shown, and a new zoom places the page again", async () => {
		await page.evaluate(`${SWITCH("Laptop")}.click()`);
		await shown();
		const top = () => page.evaluate<number>(`${VIEW}.getBoundingClientRect().top`);
		const before = await top();
		await page.evaluate(`${STORE}.showToast("Deleted a chop.")`);
		await page.until(`document.querySelector(".toast") != null`, "the note showed");
		const below = await page.evaluate<boolean>(`document.querySelector(".toasts").getBoundingClientRect().bottom <= ${VIEW}.getBoundingClientRect().top + 0.5`);
		expect(below).toBe(true);
		expect(await top()).toBeGreaterThan(before);
		expect(await page.evaluate<string>(`${VIEW}.dataset.hidden`)).toBe("false");
		await fits();

		const placed = () => page.evaluate<number>(`Number(${VIEW}.dataset.placed ?? 0)`);
		const sent = await placed();
		await page.evaluate(`${STORE}.changeZoom("in")`);
		await page.until(`Number(${VIEW}.dataset.placed ?? 0) > ${sent}`, "the page was placed again");
		const again = await placed();
		await page.evaluate(`${STORE}.changeZoom("in")`);
		await page.until(`Number(${VIEW}.dataset.placed ?? 0) > ${again}`, "and again at the next step");
		await page.evaluate(`${STORE}.changeZoom("reset")`);
		await page.evaluate(`${STORE}.showComputer(null)`);
		await page.until(`${VIEW} == null`, "back");
	}, 30_000);

	test("the window getting the focus back moves the keyboard only while this computer shows", async () => {
		/** Leave the window with a button held, lose it while away, and come back. */
		const comeBack = () => page.evaluate<boolean>(`(() => {
			const button = ${SWITCH("Laptop")};
			button.focus();
			window.dispatchEvent(new FocusEvent("blur"));
			button.blur();
			window.dispatchEvent(new FocusEvent("focus"));
			return document.activeElement === button;
		})()`);
		expect(await comeBack()).toBe(true);
		await page.evaluate(`${SWITCH("Laptop")}.click()`);
		await shown();
		expect(await comeBack()).toBe(false);
		await page.evaluate(`${STORE}.showComputer(null)`);
		await page.until(`${VIEW} == null`, "back");
	}, 30_000);

	test("switching there and back and there at once leaves one page", async () => {
		await page.evaluate(`(() => {
			const laptop = ${STORE}.getState().computers[0].id;
			${STORE}.showComputer(laptop);
		})()`);
		await page.evaluate(`${STORE}.showComputer(null)`);
		await page.evaluate(`${SWITCH("Laptop")}.click()`);
		await shown();
		await page.until(`document.querySelectorAll("electrobun-webview").length === 1`, "one page");
		await page.evaluate(`${STORE}.showComputer(null)`);
		await page.until(`${VIEW} == null`, "back");
	}, 30_000);

	test("a computer that is off is said to be, with the way back", async () => {
		await page.evaluate(`${ENGINE}.setMockComputerOff("laptop", true)`);
		await page.evaluate(`${SWITCH("Laptop")}.click()`);
		await page.until(`document.querySelector(".computer-panel .notice-title")?.textContent === "Laptop cannot be reached"`, "it says so");
		expect(await page.evaluate<boolean>(`${VIEW} == null`)).toBe(true);
		await fits();
		await page.evaluate(`[...document.querySelectorAll(".computer-panel button")].find(button => button.textContent === "Switch to this computer").click()`);
		await page.until(`document.querySelector(".computer-panel") == null`, "back");
		await page.evaluate(`${ENGINE}.setMockComputerOff("laptop", false)`);
	}, 30_000);
});
