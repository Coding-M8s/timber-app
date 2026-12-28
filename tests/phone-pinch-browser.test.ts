import { describe, expect, test } from "bun:test";
import { browserPath } from "./support/browser";
import { sizes, terminals, session, print, phone, openWorkspace, openTerminal, MIDDLE, frames, pinch, watchRedraw, pinchRedraws, setUpPhonePinch } from "./support/phone-pinch";

/* Issue 954 end to end: two fingers on the phone's terminal. What it runs on: ./support/phone-pinch.ts. */

setUpPhonePinch();

const zoom = () => phone!.evaluate<number>(`visualViewport.scale`);
const fontSize = () => phone!.evaluate<number>(`parseFloat(getComputedStyle(document.querySelector(".xterm-rows")).fontSize)`);
const saved = () => phone!.evaluate<string | null>(`localStorage.getItem("timber-phone-terminal-text-size")`);

/** The row at the top of the pane, and how much of it is above the edge, in rows. */
const topRow = () => phone!.evaluate<number>(`(() => {
	const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
	const screen = document.querySelector(".xterm-screen").getBoundingClientRect();
	return (pane.top - screen.top) / (screen.height / 30);
})()`);

describe.skipIf(browserPath === null)("two fingers on the phone (issue 954)", () => {
	test("the text grows and shrinks under the fingers and is kept, one tap goes back to the fit, a pinch leaves it, and only a tap opens the keyboard", async () => {
		await openWorkspace("");
		await openTerminal();
		await phone!.until(`document.querySelector(".stop:not(:disabled)")`, "the keys turned on");
		const button = `document.querySelector(".terminal-fit")`;
		expect(await phone!.evaluate(button)).toBeNull();
		const redrawn = await watchRedraw();
		await phone!.pinch(MIDDLE, 100, 180);
		await frames();
		// While the fingers are still down.
		expect(await fontSize()).toBeGreaterThan(16);
		expect(await saved()).toBeNull();
		await phone!.finger.up();
		await phone!.until(`localStorage.getItem("timber-phone-terminal-text-size") !== null`, "the size was kept");
		await redrawn();
		const grown = Number(await saved());
		expect(grown).toBeGreaterThan(16);
		expect(await fontSize()).toBe(grown);
		// The last lines were in view, and still are.
		expect(await phone!.evaluate(`(() => {
			const last = [...document.querySelectorAll(".xterm-rows > div")].findLast(row => row.textContent.includes("ready")).getBoundingClientRect();
			const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
			return last.top >= pane.top && last.bottom <= pane.bottom;
		})()`)).toBe(true);

		await pinch(200, 100);
		const shrunk = Number(await saved());
		expect(shrunk).toBeLessThan(grown);
		expect(await fontSize()).toBe(shrunk);

		expect(await zoom()).toBe(1);
		expect(await phone!.evaluate(`[document.activeElement === document.body, document.querySelector("[data-selection=bar]"), document.scrollingElement.scrollTop]`)).toEqual([true, null, 0]);
		// The Aa row says the same size, and the desktop's terminal was never sized.
		await phone!.tap(".text-size-open");
		await phone!.until(`document.querySelector(".text-size-now")?.textContent === ${JSON.stringify(`${shrunk}px`)}`, "the row showed the pinched size");
		expect(sizes).toEqual([]);
		expect(terminals.size(session)).toEqual({ cols: 100, rows: 30 });

		// One tap on the button a pinch leaves goes back to the fitted size, and the button goes.
		await phone!.tap(".text-size-open");
		await pinch(100, 180);
		await phone!.until(button, "the button showed");
		await phone!.tap(".terminal-fit");
		await phone!.until(`localStorage.getItem("timber-phone-terminal-text-size") === "fit"`, "the fit was kept");
		await frames();
		expect(await phone!.evaluate(`(() => { const pane = document.querySelector(".terminal-pane"); return pane.scrollWidth <= pane.clientWidth; })()`)).toBe(true);
		expect(await phone!.evaluate(button)).toBeNull();

		// On Fit to width, two fingers that do not move leave it as it is, and a pinch leaves the fit.
		await frames();
		const fit = await fontSize();
		expect(fit).toBeLessThan(8);
		await pinch(100, 104);
		expect([await fontSize(), await saved()]).toEqual([fit, "fit"]);
		await pinch(60, 300);
		await phone!.until(`localStorage.getItem("timber-phone-terminal-text-size") !== "fit"`, "the pinched size was kept");
		await frames();
		expect(await fontSize()).toBe(Number(await saved()));
		expect(await fontSize()).toBeGreaterThan(8);

		// No pinch opens a keyboard, and a tap does.
		await pinch(100, 180);
		await pinch(100, 101);
		expect(await phone!.evaluate(`document.activeElement === document.body`)).toBe(true);
		await phone!.finger.down(MIDDLE);
		await phone!.finger.up();
		expect(await phone!.evaluate(`document.activeElement.id`)).toBe("terminal-typing");
	});

	test("scrolled up to read, the same row stays at the top through a pinch, and the pane where it was sideways", async () => {
		await openWorkspace(`localStorage.setItem("timber-phone-terminal-text-size", "20");`);
		await openTerminal();
		// A table's row, which is not wrapped, so there is something to the side (issue 1220).
		print(`\r\n\u2502 ${"wide ".repeat(18)}\u2502\r\ntable-drawn`);
		await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("table-drawn")`, "the wide row showed");
		const place = () => phone!.evaluate<number>(`(() => {
			const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
			const screen = document.querySelector(".xterm-screen").getBoundingClientRect();
			return (pane.left - screen.left) / screen.width;
		})()`);
		// The page takes no scroll for the person's own while it still settles after drawing, so scroll until it kept the place.
		await phone!.until(`(() => {
			const pane = document.querySelector(".terminal-pane");
			pane.scrollTop = pane.scrollTop === 60 ? 61 : 60;
			pane.scrollLeft = 300;
			return /"top":6[01]\\b/.test(localStorage.getItem("timber-phone-places") ?? "");
		})()`, "the place scrolled to was kept");
		await frames();
		expect(await phone!.evaluate(`(() => { const pane = document.querySelector(".terminal-pane"); return [pane.scrollLeft, pane.scrollHeight - pane.clientHeight > 100]; })()`)).toEqual([300, true]);
		const [top, left] = [await topRow(), await place()];
		await pinchRedraws(100, 120);
		expect(await fontSize()).toBeGreaterThan(20);
		expect(Math.abs(await topRow() - top)).toBeLessThan(1);
		expect(Math.abs(await place() - left)).toBeLessThan(0.02);
	});

	test("a pinch still zooms the other screens, a page left zoomed can be zoomed out on the terminal, and one turned while zoomed fills the screen", async () => {
		await openWorkspace("");
		await pinch(80, 200);
		await phone!.until(`visualViewport.scale > 1.2`, "Workspace zoomed");
		await openTerminal();
		expect(await phone!.evaluate(`document.querySelector(".terminal-pane").style.touchAction`)).toBe("");
		await pinch(300, 40);
		await phone!.until(`visualViewport.scale < 1.01`, "the page zoomed back out");
		expect([await fontSize(), await saved()]).toEqual([12, null]);
		await phone!.until(`document.querySelector(".terminal-pane").style.touchAction !== ""`, "the terminal took two fingers again");
		await pinch(100, 180);
		expect(await fontSize()).toBeGreaterThan(16);
		expect(await zoom()).toBe(1);

		// Turned while zoomed after its keyboard was open, the terminal fills the screen.
		await phone!.keyboard(300);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === "open"`, "the screen knew the keyboard was open");
		// On the header: the terminal takes two fingers for its text.
		await pinch(80, 200, { x: 195, y: 24 });
		await phone!.until(`visualViewport.scale > 1.2`, "the page zoomed");
		await phone!.evaluate(`window.timberTestKeyboard = 0`);
		await phone!.turn("sideways");
		await phone!.until(`visualViewport.scale > 1.2 && document.querySelector("[data-screen=terminal]").getBoundingClientRect().height === document.documentElement.clientHeight`, "the screen was as tall as the page");
	});
});
