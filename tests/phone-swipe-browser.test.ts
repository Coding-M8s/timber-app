import { describe, expect, test } from "bun:test";
import { browserPath } from "./support/browser";
import { passClock } from "./support/page-clock";
import { print, written, phone, bridge, terminals, session, useSession, openSession, openWorkspace, openTerminal, MIDDLE, frames, pinchRedraws, setUpPhonePinch } from "./support/phone-pinch";

/* Issue 1160 end to end: one finger that swipes on the phone's terminal. What it runs on: ./support/phone-pinch.ts. */

setUpPhonePinch();

describe.skipIf(browserPath === null)("one finger that swipes (issue 1160)", () => {
	/** The first line that shows whole in the pane, by its number: `line-<n>`. */
	const TOP_LINE = `(() => {
		const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
		const row = [...document.querySelectorAll(".xterm-rows > div")].find(row => row.getBoundingClientRect().top >= pane.top - 1 && /line-\\d/.test(row.textContent));
		return row === undefined ? null : Number(/line-(\\d+)/.exec(row.textContent)[1]);
	})()`;
	const topLine = () => phone!.evaluate<number>(TOP_LINE);
	const NEWEST = `document.querySelector(".terminal-newest")`;
	const lastShows = (text: string) => `(() => {
		const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
		return [...document.querySelectorAll(".xterm-rows > div")].some(row => row.textContent.includes(${JSON.stringify(text)}) && row.getBoundingClientRect().bottom <= pane.bottom + 1);
	})()`;
	const nothingElse = `[document.activeElement === document.body, document.querySelector("[data-selection=bar]"), visualViewport.scale, document.scrollingElement.scrollTop]`;

	/** A session with `count` numbered lines, drawn on the phone. */
	async function openLines(count = 300, before = ""): Promise<void> {
		useSession(await openSession());
		await Bun.sleep(50);
		print(`\r\n${Array.from({ length: count }, (_, line) => `line-${line + 1}`).join("\r\n")}`);
		await openWorkspace(before);
		await openTerminal("line-" + count);
		await phone!.until(`document.querySelector(".stop:not(:disabled)")`, "the keys turned on");
		await phone!.until(lastShows(`line-${count}`), "the newest line was in view");
	}

	/** One finger from the middle by `down` and `right` pixels in steps, then held still before it lifts, so that nothing glides. */
	async function drag(down: number, right = 0, lift = true): Promise<void> {
		await phone!.finger.down(MIDDLE);
		for (let step = 1; step <= 10; step += 1) await phone!.finger.move({ x: MIDDLE.x + right * step / 10, y: MIDDLE.y + down * step / 10 });
		await frames();
		// Past the time a lift's speed is taken from (src/phone/swipe.ts).
		await passClock(phone!, 200);
		if (lift) await phone!.finger.up();
		await frames();
	}

	test("scrolls back through the history under the finger and forward again, glides, and new output leaves the person where they read", async () => {
		await openLines();
		expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-pane")).touchAction`)).toBe("none");
		const left = await phone!.evaluate<number>(`document.querySelector(".terminal-pane").scrollLeft`);
		// The rows of the page's screen, which holds more than the program's where the pane does (issue 1191).
		const [from, row] = [await topLine(), await phone!.evaluate<number>(`document.querySelector(".xterm-rows > div").getBoundingClientRect().height`)];
		await drag(200, 40);
		await drag(200, -40);
		await drag(200);
		// Three times 200 pixels, each less the few that made it a swipe.
		const back = (from - await topLine()) * row;
		expect(back).toBeGreaterThan(450);
		expect(back).toBeLessThan(620);
		expect(await phone!.evaluate(`document.querySelector(".terminal-pane").scrollLeft`)).toBe(left);
		expect(await phone!.evaluate(nothingElse)).toEqual([true, null, 1, 0]);
		for (let count = 0; count < 4; count += 1) await drag(-250);
		await phone!.until(lastShows("line-300"), "the newest line was back");
		expect(await phone!.evaluate(NEWEST)).toBeNull();
		expect(written).toEqual([]);

		// A quick one glides on after the finger lifted.
		{
			// Heard in the page, so that a slow machine does not make the finger slow: where the text was as the finger lifted.
			await phone!.evaluate(`void document.querySelector(".terminal-pane").addEventListener("touchend", () => { window.liftedAt = ${TOP_LINE}; }, true)`);
			const glided = () => phone!.evaluate<boolean>(`new Promise(done => setTimeout(() => done(${TOP_LINE} < window.liftedAt - 2), 500))`);
			let went = false;
			// A finger whose moves came too far apart to have a speed is tried again.
			for (let time = 0; time < 10 && !went; time += 1) {
				await phone!.finger.down(MIDDLE);
				for (let step = 1; step <= 8; step += 1) await phone!.finger.move({ x: MIDDLE.x, y: MIDDLE.y + step * 30 });
				await phone!.finger.up();
				went = await glided();
			}
			expect(went).toBe(true);
			expect(await phone!.evaluate(nothingElse)).toEqual([true, null, 1, 0]);
		}
		await phone!.until(NEWEST, "the button showed");
		await phone!.tap(".terminal-newest");
		await phone!.until(lastShows("line-300"), "the newest line showed");

		// New output leaves the person where they read, and one tap goes to the newest line and follows again.
		{
			for (let count = 0; count < 3; count += 1) await drag(250);
			await phone!.until(NEWEST, "the button showed");
			const at = await topLine();
			print(`\r\n${Array.from({ length: 60 }, (_, line) => `line-${line + 301}`).join("\r\n")}`);
			await Bun.sleep(300);
			expect(await topLine()).toBe(at);
			await phone!.tap(".terminal-newest");
			await phone!.until(lastShows("line-360"), "the newest line showed");
			await phone!.until(`${NEWEST} === null`, "the button went");
			expect(await phone!.evaluate(`document.activeElement === document.body`)).toBe(true);
			print("\r\nline-361\r\nline-362");
			await phone!.until(lastShows("line-362"), "it followed the output again");
		}

		// Output that comes while the finger is down leaves the text under it.
		await drag(250);
		await drag(100, 0, false);
		const at = await topLine();
		print(`\r\n${Array.from({ length: 60 }, (_, line) => `line-${line + 363}`).join("\r\n")}\r\n\x1b]0;printed\x07`);
		await Bun.sleep(300);
		expect(await topLine()).toBe(at);
		await phone!.finger.up();
		await frames();
		expect(await topLine()).toBe(at);
	});

	/**
	 * Has xterm yield between its writes while `window.slow` is on, as a slow machine's long redraw does: the clock it
	 * measures its turns with runs fast, and each turn after the first comes a while later (`window.turns` holds those).
	 */
	const SLOW_WRITES = `(() => {
		const [later, drop, date, clock] = [window.setTimeout, window.clearTimeout, Date.now, performance.now.bind(performance)];
		let ahead = 0;
		window.turns = new Set();
		Date.now = () => date() + (window.slow ? ahead += 20 : ahead);
		performance.now = () => clock() + (window.slow ? ahead += 20 : ahead);
		window.setTimeout = (run, ms, ...rest) => {
			if (!window.slow || ms) return later(run, ms, ...rest);
			const turn = later(() => { window.turns.delete(turn); run(...rest); }, 100);
			window.turns.add(turn);
			return turn;
		};
		window.clearTimeout = turn => { window.turns.delete(turn); drop(turn); };
	})()`;

	test("a pinch keeps the place also where its redraw takes long enough for the screen's new size to be heard half way (issue 1527)", async () => {
		await openLines(300, SLOW_WRITES);
		// Far enough back that the program's own screen is under the phone's, also after the pinch made that hold more.
		for (let count = 0; count < 8; count += 1) await drag(250);
		const at = await topLine();
		await phone!.evaluate(`window.slow = true`);
		await pinchRedraws(200, 90);
		await phone!.until(`window.turns.size === 0 && document.querySelector(".xterm-rows").textContent.includes("line-")`, "the redraws were over");
		await frames();
		expect(Math.abs(await topLine() - at)).toBeLessThanOrEqual(1);
	});

	test("up in the history a pinch, a selection, and a program that takes the whole screen keep the place, with the newest line one tap away", async () => {
		await openLines();
		for (let count = 0; count < 3; count += 1) await drag(250);
		for (const [from, to] of [[100, 170], [200, 90]] as const) {
			const at = await topLine();
			await pinchRedraws(from, to);
			expect(Math.abs(await topLine() - at)).toBeLessThanOrEqual(1);
			// The next swipe goes on from here, though xterm kept its place in pixels of the size before.
			await drag(40);
			const next = await topLine();
			expect(next).toBeLessThanOrEqual(at);
			expect(next).toBeGreaterThan(at - 8);
		}
		const at = await topLine();
		const word = await phone!.evaluate<{ x: number; y: number }>(`(() => {
			const row = [...document.querySelectorAll(".xterm-rows > div")].find(row => row.textContent.includes("line-${at + 5}")).getBoundingClientRect();
			return { x: row.left + 20, y: row.top + row.height / 2 };
		})()`);
		await phone!.finger.down(word);
		await phone!.until(`document.querySelector("[data-selection=bar]")`, "the word was selected");
		expect(await phone!.evaluate(NEWEST)).toBeNull();
		await phone!.finger.up();
		await phone!.tap(`[data-selection=bar] [data-action=cancel]`);
		await phone!.until(`document.querySelector("[data-selection=bar]") === null`, "the selection was over");
		await frames();
		expect(await topLine()).toBe(at);
		await phone!.tap(".terminal-newest");
		await phone!.until(lastShows("line-300"), "the newest line showed");

		// A program that takes the whole screen and leaves gives the history back where it was.
		{
			for (let count = 0; count < 3; count += 1) await drag(250);
			await phone!.until(NEWEST, "the button showed");
			const at = await topLine();
			print("\x1b[?1049h\x1b[2J\x1b[Hfull screen");
			await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("full screen")`, "the program drew");
			await phone!.until(`${NEWEST} === null`, "the button went");
			// To the end of the program's screen: this says nothing of the history.
			await drag(-250);
			await drag(-250);
			print("\x1b[?1049l");
			await phone!.until(NEWEST, "the button was back");
			expect(await topLine()).toBeLessThan(at + 40);
			await phone!.tap(".terminal-newest");
			await phone!.until(lastShows("line-300"), "the newest line showed");
			print("\r\nline-301\r\nline-302");
			await phone!.until(lastShows("line-302"), "it followed the output again");
		}
	});

	test("a program that takes the wheel is scrolled, and is told nothing once it lets go or while text is selected", async () => {
		await openLines(40);
		print("\x1b[?1049h\x1b[?1000h\x1b[?1006h\x1b[2J\x1b[Hfull screen");
		await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("full screen")`, "the program drew");
		await drag(250);
		await drag(250);
		const up = written.join("");
		expect(up).toMatch(/^(\x1b\[<64;\d+;\d+M)+$/);
		written.length = 0;
		await drag(-250);
		await drag(-250);
		expect(written.join("")).toMatch(/^(\x1b\[<65;\d+;\d+M)+$/);
		written.length = 0;
		print("\x1b[?1000l\r\nlet-go");
		await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("let-go")`, "the program let the mouse go");
		await drag(250);
		await drag(-250);
		expect(written).toEqual([]);
		expect(await phone!.evaluate(nothingElse)).toEqual([true, null, 1, 0]);

		// While text is selected a swipe tells the program nothing.
		print("\x1b[?1049h\x1b[?1000h\x1b[?1006h\x1b[2J\x1b[Hfull again");
		await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("full again")`, "the program drew again");
		await phone!.evaluate(`document.querySelector(".terminal-pane").scrollTop = 0`);
		const word = await phone!.evaluate<{ x: number; y: number }>(`(() => { const row = document.querySelector(".xterm-rows > div").getBoundingClientRect(); return { x: row.left + 10, y: row.top + row.height / 2 }; })()`);
		await phone!.finger.down(word);
		await phone!.until(`document.querySelector("[data-selection=bar]")`, "the word was selected");
		await phone!.finger.up();
		await drag(250);
		await drag(-250);
		expect(written).toEqual([]);
		await phone!.tap(`[data-selection=bar] [data-action=cancel]`);
		await phone!.until(`document.querySelector("[data-selection=bar]") === null`, "the selection was over");
		await drag(250);
		expect(written.join("")).toContain("\x1b[<64;");
	});

	test("the wheel turns once a row for Claude Code, once a row of its own where the phone wraps that, and once in three for a shell (issue 1492)", async () => {
		/** How often one swipe turns the wheel over a full screen of `lines`, in a new session. */
		async function turns(lines: string[], agent?: "Claude Code"): Promise<number> {
			useSession(await openSession(agent));
			await Bun.sleep(50);
			await openWorkspace("");
			await openTerminal();
			await phone!.until(`document.querySelector(".stop:not(:disabled)")`, "the keys turned on");
			print(`\x1b[?1049h\x1b[?1000h\x1b[?1006h\x1b[2J\x1b[H${lines.join("\r\n")}`);
			await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("end-of-screen")`, "the program drew");
			// The rows the pane hides come into view first: after this every pixel is the program's.
			await drag(250);
			await drag(250);
			written.length = 0;
			await drag(250);
			const count = written.join("").split("\x1b[<64;").length - 1;
			await phone!.close();
			written.length = 0;
			return count;
		}
		const short = [...Array.from({ length: 27 }, (_, line) => `line-${line + 1}`), "end-of-screen"];
		// Each fills most of the program's 100 columns, so that it takes two rows of the phone's or more.
		const prose = [...Array.from({ length: 27 }, (_, line) => `${line + 1}. ${"some words of prose ".repeat(4)}and no more`), "end-of-screen"];

		const shell = await turns(short);
		const agent = await turns(short, "Claude Code");
		const wrapped = await turns(prose, "Claude Code");
		expect(shell).toBeGreaterThan(1);
		expect(agent).toBeGreaterThanOrEqual(3 * shell);
		expect(wrapped).toBeLessThanOrEqual(agent * 0.7);
		expect(wrapped).toBeGreaterThan(shell / 2);
	});

	const BAR = `document.querySelector(".terminal-typed-line")`;
	const barText = () => phone!.evaluate<string | null>(`${BAR}?.textContent ?? null`);
	const barShows = (end: string) => phone!.until(`${BAR}?.textContent.endsWith(${JSON.stringify(end)})`, "the typed line showed");
	const scrolledTo = () => phone!.evaluate<number>(`document.querySelector(".terminal-pane").scrollTop`);
	/** Types as the phone's keyboard does. The stand-in program echoes nothing: a test prints what it would. */
	async function typeKeys(text: string): Promise<void> {
		const before = written.length;
		await phone!.evaluate(`document.querySelector("#terminal-typing").focus({ preventScroll: true })`);
		await phone!.type(text);
		while (written.length === before) await Bun.sleep(10);
		await frames();
	}

	test("typing while up in the history keeps the place and shows what is typed, and a Return goes to the newest line (issue 1491)", async () => {
		await openLines();
		print("\r\n$ ");
		await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("$ ")`, "the prompt showed");
		// At the newest line typing shows no bar.
		await typeKeys("a");
		print("a");
		await frames();
		expect(await barText()).toBeNull();
		for (let count = 0; count < 3; count += 1) await drag(250);
		await phone!.until(NEWEST, "the button showed");
		const at = await topLine();
		await typeKeys("b");
		print("b");
		await barShows("$ ab");
		expect(await topLine()).toBe(at);
		expect(await phone!.evaluate(`[${NEWEST}.getAttribute("aria-label"), ${NEWEST}.getBoundingClientRect().width > 300]`)).toEqual(["Go to the newest line", true]);
		await phone!.tap(".terminal-newest");
		await phone!.until(lastShows("$ ab"), "the newest line showed");
		await phone!.until(`${BAR} === null && ${NEWEST} === null`, "the bar went");

		// Scrolling back down by hand takes the bar away too.
		for (let count = 0; count < 3; count += 1) await drag(250);
		await typeKeys("c");
		await barShows("$ ab");
		for (let count = 0; count < 4; count += 1) await drag(-250);
		await phone!.until(`${BAR} === null`, "the bar went");

		for (let count = 0; count < 3; count += 1) await drag(250);
		await phone!.until(NEWEST, "the button showed");
		await phone!.tap(`[data-key=enter]`);
		await phone!.until(lastShows("$ ab"), "the Return went to the newest line");
		await phone!.until(`${NEWEST} === null`, "the button went");
	});

	test("a pane panned up in the program's screen stays put while typing and while its prompt grows a row (issue 1491)", async () => {
		await openLines(60);
		// Big enough that the program's 30 rows are taller than the pane.
		await pinchRedraws(100, 220);
		await drag(150);
		await phone!.until(NEWEST, "the button showed");
		const at = await topLine();
		await typeKeys("a");
		await barShows("line-60");
		expect(await topLine()).toBe(at);
		print("\r\nmore of the prompt");
		await barShows("more of the prompt");
		await frames();
		expect(await topLine()).toBe(at);
		await phone!.tap(".terminal-newest");
		await phone!.until(lastShows("more of the prompt"), "the newest line showed");
		await phone!.until(`${BAR} === null`, "the bar went");
	});

	test("on a full screen typing does not move the pane, and the bar shows only while the cursor is out of it (issue 1491)", async () => {
		await openLines(40);
		await pinchRedraws(100, 220);
		print(`\x1b[?1049h\x1b[2J\x1b[H${Array.from({ length: 30 }, (_, line) => `full-${line + 1}`).join("\r\n")}\x1b[2;1H`);
		await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("full-30")`, "the program drew");
		for (let count = 0; count < 3; count += 1) await drag(250);
		const at = await scrolledTo();
		// The cursor is on the second row, still in the pane.
		await typeKeys("a");
		expect(await barText()).toBeNull();
		expect(await scrolledTo()).toBe(at);
		print("\x1b[30;1H> typed");
		await barShows("> typed");
		expect(await scrolledTo()).toBe(at);
		await phone!.tap(".terminal-newest");
		await phone!.until(lastShows("> typed"), "the last lines showed");
		await phone!.until(`${BAR} === null`, "the bar went");
	});

	test("a panned pane does not jump into old history when the desktop's columns change (issue 1491)", async () => {
		// Lines long enough that another width reflows them, and so renumbers the program's rows.
		await openLines(60);
		print(Array.from({ length: 300 }, (_, line) => `\r\nlong-${line + 1} ${"wide ".repeat(18)}`).join(""));
		await phone!.until(lastShows("long-300"), "the long lines showed");
		await pinchRedraws(100, 220);
		await drag(150);
		await phone!.until(NEWEST, "the button showed");
		const topLong = `Number(/long-(\\d+)/.exec(${"`"}\${[...document.querySelectorAll(".xterm-rows > div")].filter(row => row.getBoundingClientRect().top >= document.querySelector(".terminal-pane").getBoundingClientRect().top - 1).map(row => row.textContent).join(" ")}${"`"})?.[1])`;
		const at = await phone!.evaluate<number>(topLong);
		expect(at).toBeGreaterThan(200);
		const height = () => phone!.evaluate<number>(`document.querySelector(".xterm-screen").getBoundingClientRect().height`);
		const before = await height();
		terminals.resize(session, 80, 30);
		bridge!.resized(session);
		await phone!.until(`document.querySelector(".xterm-screen").getBoundingClientRect().height !== ${before}`, "the phone drew the new size");
		await Bun.sleep(500);
		print("x-after-resize");
		await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("x-after-resize")`, "the output was drawn");
		await frames();
		expect(Math.abs(await phone!.evaluate<number>(topLong) - at)).toBeLessThanOrEqual(2);
	});
});
