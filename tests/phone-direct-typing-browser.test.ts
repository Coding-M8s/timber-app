import { describe, expect, test } from "bun:test";
import { TYPING_LOST } from "../src/phone/direct-input";
import { browserPath } from "./support/browser";
import { LINK, agentId, bridge, hasKeyboard, holdParts, onScreen, openSession, phone, placeOf, setUpDirectTyping, shellId, startBridge, tapAt, typed, wrote } from "./support/phone-direct";

/* Issue 949 end to end: typing straight into the phone's terminal. What it runs on: ./support/phone-direct.ts. */

setUpDirectTyping();

const note = (text: string) => phone!.until(`document.querySelector("[data-direct=note]")?.textContent === ${JSON.stringify(text)}`, `it said: ${text}`);

const pick = (name: string) => phone!.evaluate(`(() => {
	const input = document.querySelector('[data-attach-input="library"]');
	const data = new DataTransfer();
	data.items.add(new File([Uint8Array.from({ length: 5000 }, (_, index) => index % 251)], ${JSON.stringify(name)}, { type: "image/png" }));
	input.files = data.files;
	input.dispatchEvent(new Event("change", { bubbles: true }));
})()`);

describe.skipIf(browserPath === null)("typing straight into the terminal (issue 949)", () => {
	test("a tap opens the keyboard and letters go to the terminal as they are typed; a link, a scroll and a long press do not open it", async () => {
		await openSession(startBridge().link, agentId);
		// The cursor shows before anything is typed.
		await phone!.until(`document.querySelector(".xterm-cursor")`, "the cursor was drawn");

		await tapAt(await placeOf(LINK));
		expect(await hasKeyboard()).toBe(false);
		await phone!.comeBack();
		const empty = await placeOf(null);
		await phone!.finger.down(empty);
		await phone!.finger.move({ x: empty.x - 60, y: empty.y });
		await phone!.finger.up();
		expect(await hasKeyboard()).toBe(false);
		await phone!.finger.down(await placeOf("ready"));
		await phone!.until(`document.querySelector("[data-selection=bar]")`, "text was selected");
		await phone!.finger.up();
		expect(await hasKeyboard()).toBe(false);
		await phone!.tap("[data-selection=bar] [data-action=cancel]");
		await phone!.until(`!document.querySelector("[data-selection=bar]")`, "the selection ended");

		await tapAt(await placeOf(null));
		expect(await hasKeyboard()).toBe(true);
		await phone!.type("h");
		await phone!.type("i");
		await phone!.press("Backspace");
		await phone!.type("o");
		await phone!.press("Enter");
		await wrote(0, "h", "i", "\x7f", "o", "\r");
	});

	test("a composed word, its correction, a swiped word, an emoji and an accent arrive once, and Backspace goes on past them", async () => {
		await openSession(startBridge().link, shellId);
		await tapAt(await placeOf(null));
		await phone!.compose("t");
		await phone!.compose("te");
		await phone!.compose("teh");
		await phone!.compose("the");
		await phone!.type("the");
		await phone!.type(" ");
		await phone!.type("swiped");
		await phone!.type("\u{1f600}");
		await phone!.type("\u00e9");
		await phone!.press("Backspace");
		await phone!.press("Enter");
		await phone!.press("Backspace");
		await phone!.press("Backspace");
		await wrote(1, "t", "e", "h", "\x7f\x7f", "he", " ", "swiped", "\u{1f600}", "\u00e9", "\x7f", "\r", "\x7f", "\x7f");
	});

	/*
	 * Issue 1359: an iPhone's keyboard dictation, taken from documentation and not recorded on a phone. The words are
	 * inserted with no key and no composition, and rewritten by selecting them and inserting over them; the selection and
	 * the insert can come as two calls, with the page's own events between them.
	 */
	test("dictation that selects its words and inserts over them types them once, after Backspaces too, and Cmd+A still collapses", async () => {
		await openSession(startBridge().link, shellId, `localStorage.setItem("timber-phone-report-button", "on");`);
		await tapAt(await placeOf(null));
		/** Insert `text` over the last `over` characters, a moment after they are selected, or in the same turn. */
		const dictate = (text: string, over = 0, apart = true) => phone!.evaluate(`(async () => {
			const field = document.querySelector("#terminal-typing");
			if (${over} > 0) field.setSelectionRange(field.value.length - ${over}, field.value.length);
			if (${apart}) await new Promise(done => setTimeout(done, 100));
			document.execCommand("insertText", false, ${JSON.stringify(text)});
		})()`);
		await phone!.press("Backspace");
		await phone!.press("Backspace");
		await dictate("dose this work?");
		await dictate("does this work?", 15, false);
		await dictate("does this work?", 15);
		await phone!.press("Enter");
		await wrote(1, "\x7f", "\x7f", "dose this work?", "\x7f".repeat(13), "es this work?", "\r");
		const selected = await phone!.evaluate<number[]>(`(async () => {
			const field = document.querySelector("#terminal-typing");
			field.select();
			await new Promise(done => setTimeout(done, 100));
			return [field.selectionStart, field.selectionEnd, field.value.length];
		})()`);
		expect(selected).toEqual([64, 64, 64]);
		// A problem report tells what the field did, and never its words.
		await phone!.tap(".report-button");
		await onScreen("report");
		const report = await phone!.evaluate<string>(`document.querySelector(".report-preview").textContent`);
		// Chrome says nothing before an insert a script makes, so that line has no length from before it. WebKit does.
		expect(report).toContain("deleteContentBackward: 64 to 62 long (2 times");
		expect(report).toMatch(/insertText: (62 to )?77 long\n/);
		expect(report).toContain("selection moved: 77 long, selected 62-77");
		expect(report).not.toContain("work?");
	});

	test("Ctrl holds for the next letter, Clear and Paste send theirs, and a paste is one paste", async () => {
		await openSession(startBridge().link, shellId);
		await tapAt(await placeOf(null));
		await phone!.tap("[data-key=ctrl]");
		await phone!.type("c");
		await phone!.type("x");
		await phone!.tap("[data-key=clear]");
		await phone!.evaluate(`window.clipboardText = "one\\ntwo"`);
		await phone!.tap("[data-key=paste]");
		await wrote(1, "\x03", "x", "\x05\x15", "\x1b[200~one\rtwo\x1b[201~");
		// A keyboard's own Paste.
		await phone!.evaluate(`(() => { const data = new DataTransfer(); data.setData("text/plain", "three"); document.querySelector("#terminal-typing").dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })); })()`);
		// Where the page may not read the clipboard, a box takes the paste.
		await phone!.evaluate(`delete window.clipboardText`);
		await phone!.tap("[data-key=paste]");
		await phone!.until(`document.querySelector("#paste-box")`, "the box showed");
		await phone!.tap("#paste-box");
		await phone!.type("four");
		await phone!.tap("[data-sheet=paste] [data-action=paste]");
		await wrote(1, "\x03", "x", "\x05\x15", "\x1b[200~one\rtwo\x1b[201~", "\x1b[200~three\x1b[201~", "\x1b[200~four\x1b[201~");
	});

	test("dictated words show over the keys, go in once when listening ends, and wait for Return", async () => {
		await openSession(startBridge().link, agentId);
		await phone!.tap(".mic");
		await phone!.evaluate(`window.say("fix")`);
		await phone!.evaluate(`window.say("fix the tests")`);
		await phone!.until(`document.querySelector(".direct-heard")?.textContent === "fix the tests"`, "the words showed");
		expect(typed[0]).toEqual([]);
		await phone!.tap(".mic");
		await wrote(0, "\x1b[200~fix the tests\x1b[201~");
		await phone!.tap("[data-key=enter]");
		await wrote(0, "\x1b[200~fix the tests\x1b[201~", "\r");
	});

	test.each([".stop", "[data-key=ctrl-c]"])("%s while dictating interrupts first, and the words then wait at the cursor", async stop => {
		await openSession(startBridge().link, agentId);
		await phone!.tap(".mic");
		await phone!.evaluate(`window.say("fix the tests")`);
		await phone!.until(`document.querySelector(".direct-heard")`, "the words showed");
		await phone!.tap(stop);
		await wrote(0, "\x03", "\x1b[200~fix the tests\x1b[201~");
	});

	test("a key of the row in the middle of a composed word loses no Backspace after it", async () => {
		await openSession(startBridge().link, shellId);
		await tapAt(await placeOf(null));
		await phone!.compose("s");
		await phone!.compose("st");
		await phone!.compose("sta");
		await phone!.tap("[data-key=left]");
		await phone!.compose("st");
		await phone!.compose("s");
		await wrote(1, "s", "t", "a", "\x1b[D", "\x7f", "\x7f");
	});

	test("a picture goes into the prompt after the words, and a Return pressed while it uploads sends both once", async () => {
		await openSession(startBridge().link, agentId);
		await tapAt(await placeOf(null));
		await phone!.type("l");
		let failing = true;
		// The first part fails, so the file stays in the tray until Retry.
		holdParts(() => {
			if (failing) throw new Error("Held by the test.");
		});
		await pick("shot.png");
		await phone!.until(`document.querySelector('[data-attachment][data-state="failed"]')`, "the upload stopped");
		failing = false;
		await phone!.evaluate(`document.querySelector("[data-action=retry-attachment]").click(); true`);
		await phone!.press("Enter");
		for (let round = 0; round < 300 && !typed[0]!.includes("\r"); round += 1) await Bun.sleep(20);
		const [letter, space, picture, enter, ...rest] = typed[0]!;
		expect([letter, space, enter, rest]).toEqual(["l", " ", "\r", []]);
		expect(picture).toMatch(/^\x1b\[200~\S+\/shot\.png \x1b\[201~$/);
		expect(await phone!.evaluate(`document.querySelectorAll("[data-attachment], [data-direct=note]").length`)).toBe(0);
	});

	test("a lost connection sends nothing twice, says that keys may be lost, and typing goes on after it", async () => {
		const first = startBridge();
		await openSession(first.link, shellId);
		await tapAt(await placeOf(null));
		await phone!.type("a");
		await wrote(1, "a");
		// The desktop takes the next letter and never answers it.
		await phone!.evaluate(`WebSocket.prototype.send = () => {}; true`);
		await phone!.type("b");
		bridge!.stop();
		await note(TYPING_LOST);
		await phone!.evaluate(`delete WebSocket.prototype.send; true`);
		expect(typed[1]).toEqual(["a"]);
	});

	test("the screen is exactly what the keyboard leaves, below the clock, with the keys within 8px of it, and the whole screen again after", async () => {
		await openSession(startBridge().link, agentId);
		await phone!.turn("upright");
		const measured = () => phone!.evaluate<{ top: number; bottom: number; keys: number; title: number; page: number }>(`(() => {
			const screen = document.querySelector("[data-screen=terminal]").getBoundingClientRect();
			return { top: screen.top, bottom: screen.bottom, keys: document.querySelector(".key").getBoundingClientRect().bottom, title: document.querySelector(".terminal-name").getBoundingClientRect().top, page: document.scrollingElement.scrollHeight };
		})()`);
		const closed = await measured();
		expect([closed.top, closed.bottom, closed.page]).toEqual([0, 844, 844]);
		expect(844 - 34 - closed.keys).toBeLessThanOrEqual(8);
		// An iPhone pushes the page up by 55px as its keyboard opens.
		await phone!.evaluate(`Object.defineProperty(VisualViewport.prototype, "offsetTop", { configurable: true, get: () => window.pushed ?? 0 }); window.pushed = 55; true`);
		await phone!.keyboard(336);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === "open"`, "the screen knew the keyboard");
		const open = await measured();
		expect([open.top, open.bottom]).toEqual([55, 55 + 844 - 336]);
		expect(open.bottom - open.keys).toBeLessThanOrEqual(8);
		expect(open.bottom - open.keys).toBeGreaterThanOrEqual(0);
		// The status bar is 47px high.
		expect(open.title - open.top).toBeGreaterThanOrEqual(47);
		await phone!.evaluate(`window.pushed = 0`);
		await phone!.keyboard(0);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === undefined`, "the keyboard closed");
		expect((await measured()).bottom).toBe(844);
	});

	test("after another app was in front, a page the iPhone left pushed up is followed, and the whole screen is used again (issue 1157)", async () => {
		await openSession(startBridge().link, agentId);
		await phone!.turn("upright");
		const placed = () => phone!.evaluate<[number, number]>(`(() => { const box = document.querySelector("[data-screen=terminal]").getBoundingClientRect(); return [box.top, box.bottom]; })()`);
		await phone!.evaluate(`Object.defineProperty(VisualViewport.prototype, "offsetTop", { configurable: true, get: () => window.pushed ?? 0 }); window.pushed = 55; true`);
		await phone!.keyboard(336);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === "open"`, "the screen knew the keyboard");
		// The keyboard is gone and the page is still pushed up, with no event of the visible part to say so.
		await phone!.keyboard(0);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === undefined`, "the keyboard closed");
		expect((await placed())[0]).toBe(55);
		await phone!.evaluate(`window.pushed = 0; document.dispatchEvent(new Event("visibilitychange"))`);
		await phone!.until(`document.querySelector("[data-screen=terminal]").getBoundingClientRect().top === 0`, "the screen went back to the top");
		expect(await placed()).toEqual([0, 844]);
	});

	test("a phone that had the switch off has no box to type in either, and Settings has no switch (issue 1157)", async () => {
		await openSession(startBridge().link, agentId, `localStorage.setItem("timber-phone-direct-typing", "off");`);
		// Every field on the screen: the hidden one, and xterm's own, which takes nothing.
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-screen=terminal] :is(input:not([type=file]), textarea)")].map(field => field.id || field.className).sort()`)).toEqual(["terminal-typing", "xterm-helper-textarea"]);
		await tapAt(await placeOf(null));
		expect(await hasKeyboard()).toBe(true);
		await phone!.type("y");
		await wrote(0, "y");
		await phone!.tap(".back");
		await onScreen("worktree");
		await phone!.tap(".back");
		await onScreen("workspace");
		await phone!.tap("[data-open=settings]");
		await onScreen("settings");
		expect(await phone!.evaluate(`document.body.textContent.includes("Type straight into the terminal")`)).toBe(false);
	});

	test("the paperclip ends listening, so the words are typed before the picture and one Return sends both", async () => {
		// The paperclip opens the phone's picker itself (issue 1494), which headless Chrome is kept from doing.
		await openSession(startBridge().link, agentId, `localStorage.setItem("timber-phone-dictation", JSON.stringify({ whenQuiet: "send", quietSeconds: 0.5 }));
			document.addEventListener("click", event => { if (event.target.type === "file") event.preventDefault(); }, true);`);
		await phone!.tap(".mic");
		await phone!.evaluate(`window.say("what is this")`);
		await phone!.tap(".attach");
		await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "false"`, "listening ended");
		await wrote(0, "\x1b[200~what is this\x1b[201~");
		await pick("shot.png");
		await phone!.until(`document.querySelectorAll("[data-attachment]").length === 0`, "the picture went in");
		await phone!.tap("[data-key=enter]");
		for (let round = 0; round < 300 && !typed[0]!.includes("\r"); round += 1) await Bun.sleep(20);
		expect(typed[0]!.filter(each => each === "\r")).toHaveLength(1);
		expect(typed[0]!.at(-1)).toBe("\r");
		expect(typed[0]!.slice(1).join("")).toContain("shot.png");
	});
});
