import { describe, expect, test } from "bun:test";
import { browserPath, openPhonePage } from "./support/browser";
import { STAND_INS, hasKeyboard, keysOn, onScreen, openSession, phone, placeOf, repository, setUpDirectTyping, shellId, startBridge, tapAt, typed, usePhone, wrote } from "./support/phone-direct";

/* Issue 1158 end to end: arranging the key row under the phone's terminal. What it runs on: ./support/phone-direct.ts. */

setUpDirectTyping();

describe.skipIf(browserPath === null)("arranging the key row (issue 1158)", () => {
	const kept = (keys?: string[]) => `if (localStorage.getItem("timber-phone-key-row") === null) localStorage.setItem("timber-phone-key-row", ${JSON.stringify(JSON.stringify({ on: true, keys }))});`;
	const FEW = ["attach", "esc", "tab", "enter", "voice", "keyboard"];
	const tiles = () => phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-tile]")].map(tile => [tile.getBoundingClientRect().left, tile.dataset.tile]).sort((one, other) => one[0] - other[0]).map(each => each[1])`);
	const savedKeys = () => phone!.evaluate<string[] | null>(`JSON.parse(localStorage.getItem("timber-phone-key-row"))?.keys ?? null`);
	const drawnRow = () => phone!.evaluate<string[]>(`[...document.querySelectorAll(".key-bar button")].map(key => key.dataset.key ?? key.className)`);
	const arranging = (on: boolean) => phone!.until(`${on ? "" : "!"}document.querySelector("[data-arranging]")`, on ? "the row can be arranged" : "the row is a key row again");

	async function hold(selector: string): Promise<void> {
		await phone!.finger.down(await middle(selector));
		await arranging(true);
		await phone!.finger.up();
	}
	const middle = (selector: string) => phone!.evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`);
	const tile = (key: string) => `[data-tile="${key}"]`;
	/** Lift a key, ready to be dragged. The finger is still down. */
	async function lift(key: string): Promise<{ x: number; y: number }> {
		const at = await middle(tile(key));
		// Its lower half, clear of the minus.
		await phone!.finger.down({ x: at.x, y: at.y + 10 });
		await phone!.until(`document.querySelector('${tile(key)}[data-lifted]')`, "the key was lifted");
		return at;
	}

	test("with the switch off, a long press on a key arranges nothing", async () => {
		await openSession(startBridge().link, shellId, `localStorage.setItem("timber-phone-key-row", JSON.stringify({ on: false }));`);
		await phone!.finger.down(await middle("[data-key=esc]"));
		await phone!.evaluate(`new Promise(done => setTimeout(done, 800))`);
		await phone!.finger.up();
		expect(await phone!.evaluate(`document.querySelector("[data-arranging], [data-arranges]") === null`)).toBe(true);
		expect((await drawnRow()).at(-1)).toBe("keyboard-toggle");
	});

	test("a hold makes the keys jiggle, a drag moves one, minus takes one away, plus brings one, and no key reaches the terminal until Done", async () => {
		await openSession(startBridge().link, shellId, kept(FEW));
		await phone!.tap("[data-key=tab]");
		await wrote(1, "\t");
		await tapAt(await placeOf(null));
		expect(await hasKeyboard()).toBe(true);
		const height = await phone!.evaluate<number>(`document.querySelector(".key-bar").getBoundingClientRect().height`);
		await hold("[data-key=esc]");
		// The keyboard goes, so nothing can be typed.
		expect(await hasKeyboard()).toBe(false);
		expect(await phone!.evaluate(`document.querySelector(".key-bar").getBoundingClientRect().height`)).toBe(height);
		expect(await phone!.evaluate(`document.getAnimations().filter(each => each.animationName === "key-jiggle").length`)).toBe(FEW.length);
		expect(await tiles()).toEqual(FEW);

		for (const key of FEW) await phone!.tap(`${tile(key)} .key`);
		const from = await lift("esc");
		const to = await middle(tile("enter"));
		await phone!.finger.move({ x: to.x + 8, y: from.y });
		await phone!.until(`document.querySelector('${tile("esc")}').style.order === "3"`, "the others made room");
		// It is under the finger, and saved once it is let go.
		expect(Math.abs((await middle(tile("esc"))).x - to.x - 8)).toBeLessThan(6);
		expect(await savedKeys()).toEqual(FEW);
		await phone!.finger.up();
		await phone!.until(`!document.querySelector("[data-lifted]")`, "the key was let go");
		expect(await tiles()).toEqual(["attach", "tab", "enter", "esc", "voice", "keyboard"]);

		for (const key of ["attach", "enter", "voice", "keyboard"]) await phone!.tap(`${tile(key)} .key-minus`);
		expect(await savedKeys()).toEqual(["tab", "esc"]);
		await phone!.tap(".key-add");
		await phone!.tap("[data-add=keyboard]");
		await phone!.tap("[data-add=pipe]");
		await phone!.tap("[data-sheet=add-key] [data-action=close]");
		expect(await tiles()).toEqual(["tab", "esc", "pipe", "keyboard"]);

		await phone!.tap(".key-done");
		await arranging(false);
		expect(await drawnRow()).toEqual(["tab", "esc", "pipe", "keyboard-toggle"]);
		await wrote(1, "\t");
		await phone!.tap("[data-key=pipe]");
		await wrote(1, "\t", "|");
	});

	test("the row scrolls as a key is dragged to its edge, the keyboard button moves too, and a tap outside ends it", async () => {
		await openSession(startBridge().link, shellId, kept());
		await hold(".keyboard-toggle");
		const scrolled = () => phone!.evaluate<number>(`document.querySelector(".key-row").scrollLeft`);
		const end = await scrolled();
		expect(end).toBeGreaterThan(0);
		const from = await lift("keyboard");
		await phone!.finger.move({ x: 4, y: from.y });
		await phone!.until(`document.querySelector(".key-row").scrollLeft < ${end - 200}`, "the row scrolled");
		await phone!.finger.up();
		await phone!.until(`!document.querySelector("[data-lifted]")`, "the key was let go");
		const moved = await tiles();
		expect(moved.indexOf("keyboard")).toBeLessThan(moved.length - 3);
		await tapAt(await placeOf(null));
		await arranging(false);
		expect((await drawnRow()).indexOf("keyboard-toggle")).toBe(moved.indexOf("keyboard"));
		expect(typed[1]).toEqual([]);

		// Reset brings the default row back.
		await phone!.evaluate(`document.querySelector(".key-row").scrollLeft = 0`);
		// The last key in sight stays in sight, though Add and Done take room from the row.
		const last = (await phone!.evaluate<string[]>(`(() => { const right = document.querySelector(".key-row").getBoundingClientRect().right; return [...document.querySelectorAll(".key-row [data-key]")].filter(key => key.getBoundingClientRect().right <= right).map(key => key.dataset.key); })()`)).at(-1)!;
		await hold(`[data-key="${last}"]`);
		expect(await phone!.evaluate(`document.querySelector('${tile(last)}').getBoundingClientRect().right <= document.querySelector(".key-row").getBoundingClientRect().right`)).toBe(true);
		await phone!.tap(".key-add");
		await phone!.tap("[data-action=reset-keys]");
		await phone!.until(`document.querySelector("[data-tile]").dataset.tile === "attach"`, "the default row was back");
		expect(await savedKeys()).toBeNull();
		expect(await scrolled()).toBe(0);
	});

	test("Ctrl is let go as the keys are arranged, and a keyboard's Tab out of the row ends that before anything is typed", async () => {
		await openSession(startBridge().link, shellId, kept(["ctrl", "esc", "keyboard"]));
		await phone!.tap("[data-key=ctrl]");
		await hold("[data-key=esc]");
		// A press on a minus takes the key away, however long it rests.
		await phone!.finger.down(await middle(`${tile("esc")} .key-minus`));
		await phone!.evaluate(`new Promise(done => setTimeout(done, 300))`);
		await phone!.finger.up();
		await phone!.until(`!document.querySelector('${tile("esc")}')`, "the key was removed");
		await phone!.evaluate(`document.querySelector(".key-done").focus()`);
		await phone!.press("Tab");
		await phone!.until(`document.activeElement?.id === "terminal-typing"`, "the field had the keyboard");
		await arranging(false);
		await phone!.type("c");
		await wrote(1, "c");
	});

	test("sideways the row keeps its height too, and every minus is in sight", async () => {
		await openSession(startBridge().link, shellId, kept(FEW));
		await phone!.turn("sideways");
		const height = () => phone!.evaluate<number>(`document.querySelector(".key-bar").getBoundingClientRect().height`);
		const before = await height();
		await hold("[data-key=esc]");
		expect(await height()).toBe(before);
		expect(await phone!.evaluate(`(() => { const row = document.querySelector(".key-row").getBoundingClientRect(); return [...document.querySelectorAll(".key-minus")].every(minus => { const box = minus.getBoundingClientRect(); return box.top >= row.top - 1 && box.left >= row.left - 1; }); })()`)).toBe(true);
	});

	test("Settings changes the row without dragging, the switch on at first, and the phone remembers it", async () => {
		const { link } = startBridge();
		const page = usePhone(await openPhonePage(link, { before: STAND_INS, flags: ["--force-prefers-reduced-motion"] }));
		await onScreen("confirm");
		await page.tap(".button-main");
		await onScreen("workspace");
		await page.tap(".settings-open");
		await onScreen("settings");
		await page.tap("[data-action=change-keys]");
		await page.tap("[data-listed=enter] [data-step='-1']");
		expect(await page.evaluate(`document.activeElement.getAttribute("aria-label")`)).toBe("Move Enter key up");
		await page.tap("[data-listed=attach] [data-action=remove-key]");
		expect(await page.evaluate(`document.activeElement.getAttribute("aria-label")`)).toBe("Remove Voice");
		expect((await savedKeys())!.slice(0, 3)).toEqual(["enter", "voice", "ctrl"]);
		expect(await page.evaluate(`document.documentElement.scrollHeight <= innerHeight`)).toBe(true);

		await page.tap(".back");
		await onScreen("workspace");
		await page.tap(`button[data-path="${repository.path}"]`);
		await page.until(`document.querySelector('[data-session="${shellId}"]')`, "the session showed");
		await page.tap(`[data-session="${shellId}"]`);
		await onScreen("terminal");
		await keysOn();
		expect((await drawnRow()).slice(0, 3)).toEqual(["enter", "mic", "ctrl"]);
		// Reduce Motion is on here: nothing jiggles, and the rest is the same.
		await hold("[data-key=ctrl]");
		expect(await page.evaluate(`document.getAnimations().length`)).toBe(0);
		await page.tap(`${tile("voice")} .key-minus`);
		expect((await savedKeys())!.slice(0, 2)).toEqual(["enter", "ctrl"]);
	});
});
