import { describe, expect, test } from "bun:test";
import { SESSION_CLOSED_NOTE } from "../src/phone/phone-format";
import { SCROLLBACK_LIMIT } from "../src/shared/terminal";
import { LONG_PRESS_MS } from "../src/phone/terminal-select";
import { browserPath } from "./support/browser";
import { passClock, passRunGuard, passTime } from "./support/page-clock";
import { sizesBesideRedraws } from "./support/phone";
import { repository, terminals, agentId, windowParts, standIns, bridge, phone, stopBridge, seen, setGraphemes, startBridge, onScreen, shownText, showing, agent, showKeyboard, typedUntil, openAgent, setUpPhoneTerminal } from "./support/phone-terminal";

/* The phone's Terminal screen: following a session, closing and starting one. What it runs on: ./support/phone-terminal.ts. */

setUpPhoneTerminal();

describe.skipIf(browserPath === null)("a terminal on the phone", () => {
	test("an idle agent whose kept text holds only its ticks shows its whole screen (issue 1123)", async () => {
		const opened = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 100, rows: 30, agent: "Prober" });
		if (opened.outcome !== "opened") throw new Error(`The agent did not open: ${opened.outcome}`);
		const { id } = opened.session;
		const standIn = standIns.at(-1)!;
		const whole = "\x1b[2J\x1b[Hthe-conversation\x1b[28;1Hstatus line 7";
		const tick = "\x1b[28;13H7";
		standIn.print(whole);
		standIn.print(tick.repeat(Math.ceil(SCROLLBACK_LIMIT / tick.length) + 1));
		expect(terminals.read(id)!.data).not.toContain("the-conversation");
		standIn.draws = whole;
		await openAgent(startBridge().link, {}, id);
		await showing("the-conversation");
		await showing("status line 7");
		for (let round = 0; round < 100 && standIn.sizes.length < 2; round += 1) await Bun.sleep(20);
		expect(standIn.sizes).toEqual([{ cols: 100, rows: 29 }, { cols: 100, rows: 30 }]);
		expect(standIn.typed).toEqual([]);
		await terminals.close(id);
	});

	describe("the space over the key row (issue 1191)", () => {
		/** How far the bottom of the last row with text is from the bottom of the pane, in rows. */
		const gap = `(() => { const rows = [...document.querySelectorAll(".xterm-rows > div")]; const last = rows.findLast(row => row.textContent.trim() !== "").getBoundingClientRect(); return (document.querySelector(".terminal-pane").getBoundingClientRect().bottom - last.bottom) / last.height; })()`;
		const atBottom = (what: string) => phone!.until(`${gap} < 1.5 && ${gap} >= 0`, what);
		/** A session as a phone opens one, 80 by 24, which printed `text`. */
		async function openShort(text: string): Promise<string> {
			const opened = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 80, rows: 24, agent: "Prober" });
			if (opened.outcome !== "opened") throw new Error(`The agent did not open: ${opened.outcome}`);
			standIns.at(-1)!.print(text);
			await openAgent(startBridge().link, {}, opened.session.id);
			return opened.session.id;
		}

		test("a session that printed a little shows it just over the key row, also after the keyboard", async () => {
			const id = await openShort("welcome\r\n> prompt");
			await showing("prompt");
			await atBottom("the prompt stood over the keys");
			await showKeyboard();
			await phone!.keyboard(300);
			await atBottom("the prompt stood over the keys with the keyboard up");
			await phone!.keyboard(0);
			await atBottom("the prompt stood over the keys again");
			await terminals.close(id);
		});

		test("a long press moves no text of a short screen, and a handle under the last row is scrolled to", async () => {
			const id = await openShort("alpha bravo\r\nsecond line\r\nthird line\r\nfourth line\r\nlast line");
			await showing("last line");
			await atBottom("the last line stood over the keys");
			const top = () => phone!.evaluate<number>(`document.querySelector(".xterm-screen").getBoundingClientRect().top`);
			const hold = async (row: number) => {
				await phone!.finger.down(await phone!.evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelectorAll(".xterm-rows > div")[${row}].getBoundingClientRect(); return { x: box.left + 12, y: box.top + box.height / 2 }; })()`));
				await passTime(phone!, LONG_PRESS_MS);
				await phone!.until(`document.querySelectorAll(".select-handle:not([hidden])").length === 2`, "the two handles showed");
				await phone!.finger.up();
			};
			const before = await top();
			await hold(0);
			expect(await top()).toBe(before);
			await phone!.tap(`.selection-bar [data-action="cancel"]`);
			await phone!.until(`!document.querySelector(".selection-bar")`, "the selection ended");
			await hold(4);
			await phone!.until(`(() => { const pane = document.querySelector(".terminal-pane").getBoundingClientRect(); return [...document.querySelectorAll(".select-handle")].every(handle => handle.getBoundingClientRect().bottom <= pane.bottom + 1); })()`, "both handles stood in the pane");
			await terminals.close(id);
		});

		test("the history fills the space above the program's screen", async () => {
			const id = await openShort(Array.from({ length: 100 }, (_, at) => `line-${at + 1}.`).join("\r\n"));
			await showing("line-100.");
			await atBottom("the last line stood over the keys");
			// More than the program's 24 rows, and nothing over the pane's top edge.
			await phone!.until(`document.querySelectorAll(".xterm-rows > div").length > 24`, "the rows filled the pane");
			expect(await phone!.evaluate(`(() => { const pane = document.querySelector(".terminal-pane"); const screen = document.querySelector(".xterm-screen").getBoundingClientRect(); return [pane.scrollTop, screen.top >= pane.getBoundingClientRect().top]; })()`)).toEqual([0, true]);
			expect(terminals.size(id)).toEqual({ cols: 80, rows: 24 });
			await terminals.close(id);
		});

		test("a screen the program clears under a person a little way back is followed again", async () => {
			const id = await openShort(Array.from({ length: 100 }, (_, at) => `line-${at + 1}.`).join("\r\n"));
			await showing("line-100.");
			await atBottom("the last line stood over the keys");
			const box = await phone!.evaluate<{ x: number; y: number }>(`(() => { const pane = document.querySelector(".terminal-pane").getBoundingClientRect(); return { x: pane.left + pane.width / 2, y: pane.top + 100 }; })()`);
			await phone!.finger.down(box);
			for (let step = 1; step <= 10; step += 1) await phone!.finger.move({ x: box.x, y: box.y + step * 8 });
			await passClock(phone!, 200);
			await phone!.finger.up();
			await phone!.until(`document.querySelector(".terminal-newest")`, "the newest line went out of view");
			standIns.at(-1)!.print("\x1b[2J\x1b[Hdone");
			await showing("done");
			await phone!.until(`!document.querySelector(".terminal-newest")`, "the newest line was in view, and followed");
			standIns.at(-1)!.print("\r\nafter-that.");
			await showing("after-that.");
			await atBottom("the next output stood over the keys");
			await terminals.close(id);
		});

		/** A finger drawn down the pane, which goes back in the history. */
		async function swipeBack(): Promise<void> {
			const box = await phone!.evaluate<{ x: number; y: number }>(`(() => { const pane = document.querySelector(".terminal-pane").getBoundingClientRect(); return { x: pane.left + pane.width / 2, y: pane.top + 40 }; })()`);
			await phone!.finger.down(box);
			// Far enough that the newest line is out of view with the keyboard half up, and not so far that it stays out with it down.
			for (let step = 1; step <= 10; step += 1) await phone!.finger.move({ x: box.x, y: box.y + step * 22 });
			// Held still past the time a lift's speed is taken from, so nothing glides on.
			await passClock(phone!, 200);
			await phone!.finger.up();
		}
		/** The number of the first line that shows whole in the pane. */
		const top = () => phone!.evaluate<number>(`(() => { const pane = document.querySelector(".terminal-pane").getBoundingClientRect(); const row = [...document.querySelectorAll(".xterm-rows > div")].find(row => row.getBoundingClientRect().top >= pane.top - 1 && row.textContent.includes("line-")); return Number(/line-(\\d+)/.exec(row.textContent)[1]); })()`);
		const frames = () => phone!.evaluate(`new Promise(done => setTimeout(done, 500))`);

		test("the keyboard leaves nothing to scroll to under a screen it made shorter (issue 1527)", async () => {
			const id = await openShort(Array.from({ length: 45 }, (_, at) => `line-${at + 1}.`).join("\r\n"));
			await showing("line-45.");
			await phone!.until(`document.querySelectorAll(".xterm-rows > div").length > 24`, "the rows filled the pane");
			await showKeyboard();
			await phone!.keyboard(336);
			// xterm leaves its own text field on the row the cursor was at, which is below the screen now.
			await phone!.until(`document.querySelectorAll(".xterm-rows > div").length === 24`, "the screen got shorter");
			await phone!.until(`(() => { const pane = document.querySelector(".terminal-pane"); return pane.scrollHeight <= Math.ceil(document.querySelector(".terminal-host").getBoundingClientRect().height); })()`, "the pane ended where the screen does");
			await terminals.close(id);
		});

		test("swiping back shows the history, and the keyboard closing there follows new output again", async () => {
			const id = await openShort(Array.from({ length: 45 }, (_, at) => `line-${at + 1}.`).join("\r\n"));
			await showing("line-45.");
			await showKeyboard();
			await phone!.keyboard(336);
			// The screen as it was stands over the keys too, until the keyboard has taken its room. A swipe over that
			// taller screen goes on to the history's first line.
			await phone!.until(`document.querySelectorAll(".xterm-rows > div").length === 24`, "the keyboard made the screen shorter");
			await atBottom("the last line stood over the keys with the keyboard up");
			await swipeBack();
			await phone!.until(`document.querySelector(".terminal-newest")`, "the newest line went out of view");
			// The person stays at the line they read, whatever the keyboard does while the newest line is out of view: by less
			// than a row, as the pane hides a part of one.
			await frames();
			const read = await top();
			await phone!.keyboard(200);
			await frames();
			expect(Math.abs(await top() - read)).toBeLessThanOrEqual(1);
			await phone!.keyboard(336);
			await frames();
			expect(Math.abs(await top() - read)).toBeLessThanOrEqual(1);
			await phone!.keyboard(0);
			await phone!.until(`!document.querySelector(".terminal-newest")`, "the newest line came back with the taller pane");
			standIns.at(-1)!.print("\r\nline-46.");
			await showing("line-46.");
			await atBottom("the new line stood over the keys");
			await terminals.close(id);
		});

		test("the keyboard closing and opening keeps the line read, as the header changes its height (issue 1490)", async () => {
			const id = await openShort(Array.from({ length: 300 }, (_, at) => `line-${at + 1}.`).join("\r\n"));
			await showing("line-300.");
			await showKeyboard();
			await phone!.keyboard(336);
			await phone!.until(`document.querySelectorAll(".xterm-rows > div").length === 24`, "the keyboard made the screen shorter");
			await atBottom("the last line stood over the keys with the keyboard up");
			// Far enough back that the newest line stays out of view with the keyboard closed.
			for (let swipe = 0; swipe < 3; swipe += 1) await swipeBack();
			await phone!.until(`document.querySelector(".terminal-newest")`, "the newest line went out of view");
			await frames();
			const read = await top();
			for (const keyboard of [0, 336]) {
				await phone!.keyboard(keyboard);
				// The header has changed before the line is looked for.
				await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard ${keyboard === 0 ? "=== undefined" : `=== "open"`}`, "the screen knew of the keyboard");
				await frames();
				expect(Math.abs(await top() - read)).toBeLessThanOrEqual(1);
				expect(await phone!.evaluate(`document.querySelector(".terminal-newest") !== null`)).toBe(true);
			}
			await terminals.close(id);
		});
	});

	test("opens on its scrollback and follows live output, and every key and the keyboard send their bytes, without the pty's size changing", async () => {
		const { link } = startBridge();
		await openAgent(link);

		// The header: the session's name, "worktree · Agent", and Stop.
		expect(await phone!.evaluate(`[document.querySelector(".terminal-name").textContent, document.querySelector(".terminal-subtitle").textContent, document.querySelector(".stop").textContent]`))
			.toEqual(["Prober", "feat-x · Agent", "Stop"]);
		expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-name")).fontSize`)).toBe("16px");
		await showing("scrollback-before-the-phone");
		// Drawn at the pseudo terminal's size, scrolling sideways in a pane narrower than 100 columns.
		expect(await phone!.evaluate(`document.querySelector(".terminal-host").scrollWidth > document.querySelector(".terminal-pane").clientWidth`)).toBe(true);
		await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on once the session was followed");

		// Live output, past a window that never acknowledges anything.
		agent().print("live-output-1\r\n");
		await showing("live-output-1");
		expect(windowParts.some(part => part.data.includes("live-output-1"))).toBe(false);

		// The key row.
		const before = agent().typed.length;
		for (const key of ["esc", "tab", "ctrl-c", "up", "down", "right", "left"]) await phone!.tap(`[data-key="${key}"]`);
		expect((await typedUntil(before + 7)).slice(before)).toEqual(["\x1b", "\t", "\x03", "\x1b[A", "\x1b[B", "\x1b[C", "\x1b[D"]);
		// The program asks for application cursor keys: the arrows change.
		agent().print("\x1b[?1happ-cursor\r\n");
		await showing("app-cursor");
		await phone!.tap(`[data-key="up"]`);
		await phone!.tap(`[data-key="left"]`);
		expect((await typedUntil(before + 9)).slice(before + 7)).toEqual(["\x1bOA", "\x1bOD"]);

		// Ctrl stays held until the next key: Ctrl and a letter typed sends its control byte.
		await phone!.tap(`[data-key="ctrl"]`);
		expect(await phone!.evaluate(`document.querySelector('[data-key="ctrl"]').getAttribute("aria-pressed")`)).toBe("true");
		await showKeyboard();
		await phone!.type("d");
		expect((await typedUntil(before + 10)).slice(before + 9)).toEqual(["\x04"]);
		expect(await phone!.evaluate(`document.querySelector('[data-key="ctrl"]').getAttribute("aria-pressed")`)).toBe("false");

		// Text goes as it is typed, and Enter sends a carriage return.
		await phone!.type("ls -la");
		await phone!.tap("[data-key=enter]");
		expect((await typedUntil(before + 12)).slice(before + 10)).toEqual(["ls -la", "\r"]);

		// Stop sends Ctrl-C.
		await phone!.tap(".stop");
		expect((await typedUntil(before + 13)).slice(before + 12)).toEqual(["\x03"]);

		// Nothing the phone did changed the pseudo terminal's size, but for the redraw as it opened.
		expect(sizesBesideRedraws(agent().sizes, { cols: 100, rows: 30 })).toEqual([]);
		expect(terminals.size(agentId)).toEqual({ cols: 100, rows: 30 });
	});

	test("counts emoji as the desktop's setting said when the terminal opened, in the history and in what comes after (issue 1124)", async () => {
		// At "Fit to width" nothing is wrapped anew (issue 1220), so the desktop's rows show as they are.
		// 100 columns: with two cells for each of the 20 joined emoji the line fits in one row, and with xterm's own three it does not.
		const line = (name: string) => `${name}-start${"\u{1f468}\u200d\u{1f469}\u200d\u{1f467}".repeat(20)}${"x".repeat(35)}${name}-end\r\n`;
		const inOneRow = (name: string) => phone!.evaluate<boolean>(`[...document.querySelectorAll(".xterm-rows > div")].some(row => row.textContent.includes("${name}-start") && row.textContent.includes("${name}-end"))`);
		agent().print(line("history"));
		await openAgent(startBridge().link, { textSize: "fit" });
		await showing("history-end");
		expect(await inOneRow("history")).toBe(false);
		await phone!.close();
		bridge!.stop();
		setGraphemes(true);
		const { link, port, pairing } = startBridge();
		await openAgent(link, { textSize: "fit" });
		await showing("history-end");
		expect(await inOneRow("history")).toBe(true);
		agent().print(line("later"));
		await showing("later-end");
		expect(await inOneRow("later")).toBe(true);

		// Turned off meanwhile, the same screen counts as before once it follows the session again.
		bridge!.stop();
		await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the screen said it lost the desktop");
		setGraphemes(false);
		agent().print(line("last"));
		startBridge({ port, pairing });
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await showing("last-end");
		expect(await inOneRow("last")).toBe(false);
	});

	test("tells the desktop the session is shown on open, after a reconnect, and when the page comes back, never while it is hidden (issue 827)", async () => {
		const first = startBridge();
		await openAgent(first.link);
		await phone!.until(`document.querySelector(".stop") && !document.querySelector(".stop").disabled`, "the session was followed");
		expect(seen).toEqual([agentId]);

		// Hidden: coming back is told, hiding is not, and a reconnect while hidden says nothing.
		const visibility = (state: string) => phone!.evaluate(`Object.defineProperty(document, "visibilityState", { value: ${JSON.stringify(state)}, configurable: true }), document.dispatchEvent(new Event("visibilitychange"))`);
		await visibility("hidden");
		await Bun.sleep(100);
		expect(seen).toEqual([agentId]);
		await visibility("visible");
		for (let round = 0; round < 100 && seen.length < 2; round += 1) await Bun.sleep(20);
		expect(seen).toEqual([agentId, agentId]);

		// After a reconnect the screen follows again, and says so again.
		stopBridge();
		await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the screen said it lost the desktop");
		startBridge({ port: first.port, pairing: first.pairing });
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		for (let round = 0; round < 200 && seen.length < 3; round += 1) await Bun.sleep(20);
		expect(seen.length).toBeGreaterThanOrEqual(3);
		expect(new Set(seen)).toEqual(new Set([agentId]));
	});

	test("tells the desktop again when the session turns into a state that can be seen while the screen shows, and for no other change (issue 815)", async () => {
		const first = startBridge();
		await openAgent(first.link);
		await phone!.until(`document.querySelector(".stop") && !document.querySelector(".stop").disabled`, "the session was followed");
		expect(seen).toEqual([agentId]);
		const report = async (pairs: string, told: number) => {
			agent().print(`\x1b]7501;${pairs}\x07`);
			for (let round = 0; round < 100 && seen.length < told; round += 1) await Bun.sleep(20);
			// Give a send that should not happen time to arrive.
			await Bun.sleep(150);
			expect(seen).toHaveLength(told);
		};
		// Working cannot be seen: nothing is told, and nothing is told when the report only changes.
		await report("state=working", 1);
		await report("state=working:msg=VGhpbmtpbmc=", 1);
		// Done can: told once, and not again for a new message in the same state.
		await report("state=done", 2);
		await report("state=done:msg=QWxsIHNldA==", 2);
		// Leaving it tells nothing, and coming back to a state that can be seen tells again.
		await report("state=working", 2);
		await report("state=error", 3);
		// Straight from one state that can be seen to another is a new state to see.
		await report("state=done", 4);
	});

	test("after a reconnect the terminal shows one clean snapshot, with nothing repeated", async () => {
		const first = startBridge();
		await openAgent(first.link);
		agent().print("marker-before-lock\r\n");
		await showing("marker-before-lock");

		// The socket closes, as when the phone locks, and output goes on meanwhile.
		stopBridge();
		await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the screen said it lost the desktop");
		// The keyboard button stays on, since what is typed now is kept (issue 1165, tests/phone-kept-typing-browser.test.ts).
		expect(await phone!.evaluate(`[...document.querySelectorAll(".key:not(.keyboard-toggle)")].every(key => key.disabled)`)).toBe(true);
		agent().print("marker-while-away\r\n");

		startBridge({ port: first.port, pairing: first.pairing });
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await showing("marker-while-away");
		const text = await shownText();
		expect(text.split("marker-before-lock").length - 1).toBe(1);
		expect(text.split("scrollback-before-the-phone").length - 1).toBe(1);
		agent().print("marker-after\r\n");
		await showing("marker-after");
	});

	test("answers whether it shows the session: yes while visible on the Terminal screen, no when the page is hidden or the screen is left", async () => {
		const { link } = startBridge();
		await openAgent(link);
		await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on once the session was followed");
		const [device] = [...bridge!.connectedIds()];
		expect(await bridge!.shows(device!, agentId)).toBe(true);

		await phone!.evaluate(`Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" })`);
		expect(await bridge!.shows(device!, agentId)).toBe(false);
		await phone!.evaluate(`delete document.visibilityState`);
		expect(await bridge!.shows(device!, agentId)).toBe(true);

		await phone!.tap(`button[aria-label="Back to feat-x"]`);
		await onScreen("worktree");
		await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
		expect(await bridge!.shows(device!, agentId)).toBe(false);
	});

	test("an ended session says so and takes no input, and one closed on the desktop goes back to the worktree with a note", async () => {
		const shell = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 80, rows: 24 });
		if (shell.outcome !== "opened") throw new Error("no shell");
		const { link } = startBridge();
		await openAgent(link);
		await phone!.tap(`button[aria-label="Back to feat-x"]`);
		await onScreen("worktree");
		await phone!.tap(`[data-session="${shell.session.id}"]`);
		await onScreen("terminal");
		expect(await phone!.evaluate(`document.querySelector(".terminal-subtitle").textContent`)).toBe("feat-x · Shell");
		await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");

		standIns.at(-1)!.end(3);
		await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "The session ended. Exited with code 3."`, "the screen said the session ended");
		expect(await phone!.evaluate(`document.querySelectorAll(".mic").length`)).toBe(1);
		expect(await phone!.evaluate(`[...document.querySelectorAll(".key, .mic, .stop, #terminal-typing")].every(control => control.disabled)`)).toBe(true);

		await terminals.close(shell.session.id);
		await onScreen("worktree");
		// The note comes with the effect that sees the session gone, a render after the list shows.
		await phone!.until(`document.querySelector(".note")?.textContent === ${JSON.stringify(SESSION_CLOSED_NOTE)}`, "the worktree said the session closed");
	});

	test("the x of an ended session dismisses it with no question, and the desktop's list loses it (issue 813)", async () => {
		const shell = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 80, rows: 24 });
		if (shell.outcome !== "opened") throw new Error("no shell");
		const { link } = startBridge();
		await openAgent(link);
		await phone!.tap(`button[aria-label="Back to feat-x"]`);
		await onScreen("worktree");
		await phone!.tap(`[data-session="${shell.session.id}"]`);
		await onScreen("terminal");
		await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
		standIns.at(-1)!.end(3);
		await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "The session ended. Exited with code 3."`, "the screen said the session ended");
		await phone!.tap(`button[aria-label="Back to feat-x"]`);
		await onScreen("worktree");
		await phone!.until(`document.querySelector("[data-close-session='${shell.session.id}']")?.getAttribute("aria-label")?.startsWith("Dismiss")`, "the x says Dismiss");
		await phone!.tap(`[data-close-session="${shell.session.id}"]`);
		expect(await phone!.evaluate(`document.querySelector("[data-sheet]")`)).toBeNull();
		await phone!.until(`!document.querySelector("[data-session='${shell.session.id}']")`, "the row went");
		expect(terminals.list().some(each => each.id === shell.session.id)).toBe(false);
	});

	/** A shell of its own in feat-x, for a test that closes it. */
	async function openShell(): Promise<string> {
		const shell = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 80, rows: 24 });
		if (shell.outcome !== "opened") throw new Error("no shell");
		return shell.session.id;
	}

	/** Pairs, and stops on the Sessions tab of feat-x. */
	async function openSessionsTab(link: string): Promise<void> {
		await openAgent(link);
		await phone!.tap(`button[aria-label="Back to feat-x"]`);
		await onScreen("worktree");
	}

	/** Presses a running session's x, then Close session once the sheet takes it. */
	async function askAndClose(id: string): Promise<void> {
		await phone!.tap(`[data-close-session="${id}"]`);
		await phone!.until(`document.querySelector("[data-sheet=close-session]")`, "the close sheet showed");
		await passRunGuard(phone!, "[data-action=close-session]");
		await phone!.tap("[data-action=close-session]");
	}

	test("a close that fails says why: in the sheet, which stays, for a running session, and above the list for an ended one (issue 813)", async () => {
		const id = await openShell();
		const { link } = startBridge({ handlers: { closeTerminal: async () => { throw new Error("The close broke."); } } });
		await openSessionsTab(link);
		await askAndClose(id);
		await phone!.until(`document.querySelector("[data-problem=close-session]")?.textContent.includes("The close broke.")`, "the sheet said why");
		expect(await phone!.evaluate(`document.querySelector("[data-action=close-session]").disabled`)).toBe(false);
		await phone!.tap("[data-sheet=close-session] [data-action=cancel]");
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the sheet went");

		standIns.at(-1)!.end(3);
		await phone!.until(`document.querySelector("[data-close-session='${id}']")?.getAttribute("aria-label")?.startsWith("Dismiss")`, "the x says Dismiss");
		await phone!.tap(`[data-close-session="${id}"]`);
		await phone!.until(`document.querySelector("[data-problem=close]")?.textContent.includes("did not close: The close broke.")`, "the list said why");
		expect(await phone!.evaluate(`document.querySelector("[data-session='${id}']") !== null`)).toBe(true);
		await terminals.close(id);
	});

	test("while a close runs the back gesture keeps its sheet, and its late answer leaves the sheet of another session open (issue 813)", async () => {
		const first = await openShell();
		const second = await openShell();
		const start = Promise.withResolvers<void>();
		const answer = Promise.withResolvers<void>();
		const answered = Promise.withResolvers<void>();
		const { link } = startBridge({
			handlers: {
				closeTerminal: async id => {
					await start.promise;
					await terminals.close(id);
					await answer.promise;
					setTimeout(answered.resolve, 0);
				},
			},
		});
		await openSessionsTab(link);
		await askAndClose(first);
		await phone!.until(`document.querySelector("[data-action=close-session]")?.textContent === "Closing…"`, "the close runs");
		await phone!.evaluate(`history.back()`);
		await Bun.sleep(300);
		expect(await phone!.evaluate(`document.querySelector("[data-sheet=close-session] [data-action=close-session]")?.disabled`)).toBe(true);

		// The session leaves the list, and its sheet with it, before the close is answered.
		start.resolve();
		await phone!.until(`!document.querySelector("[data-sheet]") && !document.querySelector("[data-session='${first}']")`, "the first session and its sheet went");
		await phone!.tap(`[data-close-session="${second}"]`);
		await phone!.until(`document.querySelector("[data-sheet=close-session]")`, "the second session's sheet showed");
		answer.resolve();
		await answered.promise;
		await Bun.sleep(300);
		expect(await phone!.evaluate(`document.querySelector("[data-sheet=close-session] [data-action=close-session]")?.disabled`)).toBe(false);
		await phone!.tap("[data-sheet=close-session] [data-action=cancel]");
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the second sheet went");
		expect(terminals.list().some(each => each.id === second)).toBe(true);
		await terminals.close(second);
	});

	/** Opens the start sheet with the plus, and waits until a press in it is taken. */
	async function openStart(): Promise<void> {
		await phone!.tap("[data-start-session]");
		await phone!.until(`document.querySelector("[data-sheet=start]")`, "the start sheet showed");
		await passRunGuard(phone!, "[data-sheet=start]");
	}

	test("an agent that does not start says why in the start sheet, which stays open (issues 813, 950)", async () => {
		const { link } = startBridge({
			handlers: { listSessionStarts: async () => ({ agents: [{ name: "Prober", program: null }], multiplexers: [] }), openTerminal: async () => ({ outcome: "not-listed", message: "The worktree is gone." }) },
		});
		await openSessionsTab(link);
		await openStart();
		await phone!.until(`document.querySelector('[data-action-row="agent:Prober"]')`, "the agent's row showed");
		await phone!.tap(`[data-action-row="agent:Prober"]`);
		await phone!.until(`document.querySelector("[data-sheet=start] [data-problem=start]")?.textContent === "Prober did not start: The worktree is gone."`, "the sheet said why");
	});

	test("while a start runs the back gesture keeps the start sheet, which then says why it did not start and keeps the command (issue 950)", async () => {
		const release = Promise.withResolvers<void>();
		const { link } = startBridge({
			handlers: {
				openTerminal: async () => {
					await release.promise;
					return { outcome: "not-listed", message: "The worktree is gone." };
				},
			},
		});
		await openSessionsTab(link);
		await openStart();
		await phone!.tap("[data-field=command]");
		await phone!.type("make test");
		await phone!.tap("[data-action=run-command]");
		await phone!.until(`document.querySelector("[data-action=cancel]")?.disabled === true`, "the start runs");
		await phone!.evaluate(`history.back()`);
		await Bun.sleep(300);
		expect(await phone!.evaluate(`document.querySelector("[data-sheet=start]") !== null`)).toBe(true);
		release.resolve();
		await phone!.until(`document.querySelector("[data-sheet=start] [data-problem=start]")?.textContent === "The command did not start: The worktree is gone."`, "the sheet said why");
		expect(await phone!.evaluate(`document.querySelector("[data-field=command]").value`)).toBe("make test");
		// Once nothing runs, back closes it.
		await phone!.evaluate(`history.back()`);
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the sheet closed");
	});

	test("a typed command that does not start says why in the sheet and keeps what was typed, and the desktop got exactly the command (issue 950)", async () => {
		const asked: unknown[] = [];
		const { link } = startBridge({
			handlers: { openTerminal: async request => (asked.push(request), { outcome: "not-found", command: "nope", executable: "nope", message: "nope was not found." }) },
		});
		await openSessionsTab(link);
		await openStart();
		await phone!.tap("[data-field=command]");
		await phone!.type("ll --all");
		await phone!.tap("[data-action=run-command]");
		await phone!.until(`document.querySelector("[data-sheet=start] [data-problem=start]")?.textContent === "The command did not start: nope was not found."`, "the sheet said why");
		expect(await phone!.evaluate(`document.querySelector("[data-field=command]").value`)).toBe("ll --all");
		expect(asked).toEqual([{ repository: expect.any(String), worktree: expect.any(String), cols: 80, rows: 24, command: "ll --all" }]);
	});
});
