import { describe, expect, test } from "bun:test";
import { REDRAW_LIMIT_MILLISECONDS } from "../src/shared/terminal-redraw";
import { browserPath } from "./support/browser";
import { sizesBesideRedraws } from "./support/phone";
import { repository, terminals, type StandIn, standIns, bridge, phone, stopBridge, closePhone, startBridge, onScreen, showing, showKeyboard, reloaded, openAgent, setUpPhoneTerminal } from "./support/phone-terminal";

/* The phone's Terminal screen: turned sideways, and the text size. What it runs on: ./support/phone-terminal.ts. */

setUpPhoneTerminal();

describe.skipIf(browserPath === null)("a terminal on the phone", () => {
	describe("turned sideways (issue 862)", () => {
		/** A session of its own, 60 columns wide in the window, with a line of 90 characters in its scrollback. */
		const LONG_LINE = `long-${"0123456789".repeat(8)}-end`;
		async function openNarrow(): Promise<{ id: string; standIn: StandIn }> {
			const opened = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 60, rows: 30, agent: "Prober" });
			if (opened.outcome !== "opened") throw new Error(`The agent did not open: ${opened.outcome}`);
			const standIn = standIns.at(-1)!;
			standIn.print(`${LONG_LINE}\r\nsecond-line\r\n`);
			return { id: opened.session.id, standIn };
		}
		const windowColumns = (id: string) => terminals.size(id)!.cols;
		const columnsBecome = async (id: string, wide: boolean, what: string) => {
			for (let round = 0; round < 300 && (windowColumns(id) > 60) !== wide; round += 1) await Bun.sleep(20);
			expect([what, windowColumns(id) > 60]).toEqual([what, wide]);
		};
		/** The pane shows its columns whole: nothing to scroll sideways once the phone's xterm has the answer. */
		const paneFits = () => phone!.until(`(() => { const pane = document.querySelector(".terminal-pane"); return pane.scrollWidth <= pane.clientWidth; })()`, "the pane did not scroll sideways");
		/** xterm's row that holds the long line, whole, on one row. */
		const wholeRow = () => phone!.until(`[...document.querySelectorAll(".xterm-rows > div")].some(row => row.textContent.includes(${JSON.stringify(LONG_LINE)}))`, "the long line showed whole on one row");

		test("asks for the columns that fit, and the pseudo terminal gets them; upright and Back give them back", async () => {
			const { id, standIn } = await openNarrow();
			const { link } = startBridge();
			await openAgent(link, {}, id);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			// Upright from the start: nothing is asked, and the pane scrolls sideways as before.
			await showing("second-line");
			expect(sizesBesideRedraws(standIn.sizes, { cols: 60, rows: 30 })).toEqual([]);
			expect(windowColumns(id)).toBe(60);
			expect(await phone!.evaluate(`document.querySelector(".terminal-pane").scrollWidth > document.querySelector(".terminal-pane").clientWidth`)).toBe(true);

			await phone!.turn("sideways");
			await columnsBecome(id, true, "sideways lent columns");
			await paneFits();
			await wholeRow();
			// Wide enough for the pane, not wider: what fits.
			expect(windowColumns(id)).toBeGreaterThan(90);
			expect(windowColumns(id)).toBeLessThan(140);

			await phone!.turn("upright");
			await columnsBecome(id, false, "upright gave them back");
			await phone!.until(`(() => { const pane = document.querySelector(".terminal-pane"); return pane.scrollWidth > pane.clientWidth; })()`, "the pane scrolled sideways again");
			await showing("second-line");

			await phone!.turn("sideways");
			await columnsBecome(id, true, "sideways again");
			await paneFits();
			await phone!.tap(`button[aria-label^="Back to"]`);
			await onScreen("worktree");
			await columnsBecome(id, false, "Back gave them back");
			// What the stand-in was sized to never passed the window's rows, and was fewer only for the one redraw as the phone opened it.
			expect(standIn.sizes.filter(size => size.rows !== 30)).toEqual([{ cols: 60, rows: 29 }]);
		});

		test("the page going to the background and coming back, and a reconnect, give the columns back and ask again", async () => {
			const { id } = await openNarrow();
			const first = startBridge();
			await openAgent(first.link, {}, id);
			await phone!.turn("sideways");
			await columnsBecome(id, true, "sideways lent columns");

			await phone!.evaluate(`window.dispatchEvent(new Event("pagehide"))`);
			await columnsBecome(id, false, "pagehide gave them back");
			await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
			await columnsBecome(id, true, "coming back asked again");

			// The socket closes and a new one follows: the new subscribe asks again, and the scrollback shows whole.
			stopBridge();
			await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the screen said it lost the desktop");
			await columnsBecome(id, false, "the closed socket's lend ended");
			startBridge({ port: first.port, pairing: first.pairing });
			await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
			await columnsBecome(id, true, "the reconnect asked again");
			await paneFits();
			await wholeRow();
		});
	});

	describe("the text size (issue 811)", () => {
		/** A session of its own, `cols` wide in the window, with `lines` numbered lines printed. */
		async function openOwn(cols: number, lines = 3, withAgent = true): Promise<{ id: string; standIn: StandIn }> {
			const opened = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols, rows: 30, ...(withAgent ? { agent: "Prober" } : {}) });
			if (opened.outcome !== "opened") throw new Error(`The agent did not open: ${opened.outcome}`);
			const standIn = standIns.at(-1)!;
			standIn.print(Array.from({ length: lines }, (_, line) => `line-${line + 1}-${"x".repeat(Math.min(cols, 90) - 12)}\r\n`).join(""));
			return { id: opened.session.id, standIn };
		}
		const ROW = `[role=group][aria-label="Text size"]`;
		const openRow = async () => {
			await phone!.tap(".text-size-open");
			await phone!.until(`document.querySelector(${JSON.stringify(ROW)})`, "the row opened");
			// xterm is loaded after the screen shows, and the row says the chosen size without it.
			await phone!.until(`document.querySelector(".xterm-rows")`, "xterm drew the terminal");
		};
		const tapSize = (which: "smaller" | "bigger" | "fit") => phone!.tap(`[data-text-size=${which}]`);
		const sizeText = () => phone!.evaluate<string>(`document.querySelector(".text-size-now").textContent`);
		const fontSize = () => phone!.evaluate<number>(`parseFloat(getComputedStyle(document.querySelector(".xterm-rows")).fontSize)`);
		const rowHeight = () => phone!.evaluate<number>(`document.querySelector(".xterm-rows > div").getBoundingClientRect().height`);
		const shows = (text: string) => phone!.until(`document.querySelector(".text-size-now").textContent === ${JSON.stringify(text)}`, `the row said ${text}`);
		const fitsPane = `(() => { const pane = document.querySelector(".terminal-pane"); return document.querySelector(".terminal-host").scrollWidth <= pane.clientWidth && pane.scrollWidth <= pane.clientWidth; })()`;
		const saved = () => phone!.evaluate<string | null>(`localStorage.getItem("timber-phone-terminal-text-size")`);
		const settle = () => phone!.evaluate(`new Promise(done => setTimeout(done, 500))`);

		test("Aa opens a row that makes the text bigger and smaller by 1px, remembers it, and limits no zoom of the page", async () => {
			const { id, standIn } = await openOwn(100);
			const { link } = startBridge();
			await openAgent(link, {}, id);
			await showing("line-1-");
			expect(await phone!.evaluate(`document.querySelector(${JSON.stringify(ROW)})`)).toBeNull();
			expect(await phone!.evaluate(`(() => { const open = document.querySelector(".text-size-open"); return [open.textContent, open.getAttribute("aria-label"), open.getAttribute("aria-expanded"), open.getAttribute("aria-controls")]; })()`))
				.toEqual(["Aa", "Text size", "false", "text-size-row"]);
			await openRow();
			expect(await phone!.evaluate(`document.querySelector(".text-size-open").getAttribute("aria-expanded")`)).toBe("true");
			expect(await phone!.evaluate(`[...document.querySelectorAll(${JSON.stringify(ROW + " button")})].map(button => [button.getAttribute("aria-label") ?? button.textContent, button.getAttribute("aria-pressed")])`))
				.toEqual([["Smaller text", null], ["Bigger text", null], ["Fit to width", "false"]]);
			expect(await sizeText()).toBe("12px");
			expect(await phone!.evaluate(`document.querySelector(".text-size-now").getAttribute("role")`)).toBe("status");
			expect(await fontSize()).toBe(12);

			// Every control is 44px in both directions, and the page itself never scrolls.
			expect(await phone!.evaluate(`[".text-size-open", "[data-text-size=smaller]", "[data-text-size=bigger]", "[data-text-size=fit]"].map(selector => { const box = document.querySelector(selector).getBoundingClientRect(); return box.width >= 44 && box.height >= 44; })`)).toEqual([true, true, true, true]);

			const twelve = await rowHeight();
			await tapSize("bigger");
			await shows("13px");
			expect(await fontSize()).toBe(13);
			expect(await rowHeight()).toBeGreaterThan(twelve);
			await tapSize("smaller");
			await tapSize("smaller");
			await shows("11px");
			expect(await fontSize()).toBe(11);
			expect(await rowHeight()).toBeLessThan(twelve);
			expect(await saved()).toBe("11");

			// The fingers on the terminal are the page's (issue 1160), and the other screens still zoom.
			expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-pane")).touchAction`)).toBe("none");
			expect(await phone!.evaluate(`document.querySelector("meta[name=viewport]").content`)).not.toMatch(/maximum-scale|minimum-scale|user-scalable/);
			expect(await phone!.evaluate(`(() => { const page = document.scrollingElement; return [page.scrollTop, page.scrollLeft, page.scrollHeight <= innerHeight, page.scrollWidth <= innerWidth]; })()`)).toEqual([0, 0, true, true]);

			// Upright, the pseudo terminal was never sized by the phone, whatever the text size.
			expect(sizesBesideRedraws(standIn.sizes, { cols: 100, rows: 30 })).toEqual([]);
			expect(terminals.size(id)).toEqual({ cols: 100, rows: 30 });
		});

		test("a second tap that comes before xterm has drawn the first one's size still counts", async () => {
			const { id } = await openOwn(100);
			const { link } = startBridge();
			await openAgent(link, {}, id);
			await openRow();
			// Both clicks in one task: only React's own microtasks run between them.
			await phone!.evaluate(`(async () => { const bigger = document.querySelector("[data-text-size=bigger]"); bigger.click(); for (let turn = 0; turn < 10; turn += 1) await null; bigger.click(); return true; })()`);
			await shows("14px");
			expect(await fontSize()).toBe(14);
			expect(await saved()).toBe("14");
		});

		test("Smaller stops at 8 and Bigger at 24, and a size kept on the phone is drawn from the start", async () => {
			const { id } = await openOwn(100);
			const { link } = startBridge();
			await openAgent(link, { textSize: "9" }, id);
			await openRow();
			await shows("9px");
			expect(await fontSize()).toBe(9);
			await tapSize("smaller");
			await shows("8px");
			expect(await phone!.evaluate(`document.querySelector("[data-text-size=smaller]").disabled`)).toBe(true);
			expect(await phone!.evaluate(`document.querySelector("[data-text-size=bigger]").disabled`)).toBe(false);
			expect(await saved()).toBe("8");

			await phone!.evaluate(`localStorage.setItem("timber-phone-terminal-text-size", "23")`);
			await phone!.tap(`button[aria-label^="Back to"]`);
			await onScreen("worktree");
			await phone!.tap(`[data-session="${id}"]`);
			await onScreen("terminal");
			await openRow();
			await shows("23px");
			await tapSize("bigger");
			await shows("24px");
			expect(await phone!.evaluate(`document.querySelector("[data-text-size=bigger]").disabled`)).toBe(true);
			expect(await fontSize()).toBe(24);
		});

		test("a size nobody can read back is 12px", async () => {
			const { id } = await openOwn(100);
			const { link } = startBridge();
			await openAgent(link, { textSize: "huge" }, id);
			await openRow();
			await shows("12px");
		});

		test("the row works with the session ended, and the keyboard keeps its focus on the field", async () => {
			const { id, standIn } = await openOwn(100, 3, false);
			const { link } = startBridge();
			await openAgent(link, {}, id);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			await showKeyboard();
			await openRow();
			await tapSize("bigger");
			await shows("13px");
			expect(await phone!.evaluate(`document.activeElement?.id`)).toBe("terminal-typing");
			standIn.end(3);
			await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "The session ended. Exited with code 3."`, "the screen said the session ended");
			await tapSize("smaller");
			await shows("12px");
			await tapSize("fit");
			await phone!.until(`document.querySelector("[data-text-size=fit]").getAttribute("aria-pressed") === "true"`, "fit was held");
		});

		test("Fit to width shows every column without scrolling sideways, again when the columns grow and when the phone turns, and is kept", async () => {
			const { id } = await openOwn(100);
			const first = startBridge();
			await openAgent(first.link, {}, id);
			await showing("line-1-");
			await openRow();
			expect(await phone!.evaluate(fitsPane)).toBe(false);
			await tapSize("fit");
			await phone!.until(fitsPane, "100 columns fit the pane");
			expect(await phone!.evaluate(`document.querySelector("[data-text-size=fit]").getAttribute("aria-pressed")`)).toBe("true");
			expect(await saved()).toBe("fit");
			const small = await fontSize();
			expect(small).toBeLessThan(12);
			// The page says the size a moment after xterm draws it.
			await shows(`${Math.round(small * 10) / 10}px`);

			// Tapping Fit again while it is held does nothing.
			await tapSize("fit");
			await settle();
			expect(await fontSize()).toBe(small);
			expect(await saved()).toBe("fit");

			// The columns grow: the text goes under 8 and still fits.
			terminals.resize(id, 200, 30);
			bridge!.resized(id);
			await phone!.until(`document.querySelectorAll(".xterm-rows > div").length === 30 && parseFloat(getComputedStyle(document.querySelector(".xterm-rows")).fontSize) < ${small}`, "the text got smaller for 200 columns");
			await phone!.until(fitsPane, "200 columns fit the pane");
			expect(await fontSize()).toBeLessThan(8);
			await phone!.until(`document.querySelector("[data-text-size=smaller]").disabled`, "Smaller went off under 8px");

			// Turned, the pane is wider: the text is bigger and still fits.
			const upright = await fontSize();
			await phone!.turn("sideways");
			await phone!.until(`parseFloat(getComputedStyle(document.querySelector(".xterm-rows")).fontSize) > ${upright}`, "the text grew for the wider pane");
			await phone!.until(fitsPane, "200 columns fit the sideways pane");
			await phone!.turn("upright");
			await phone!.until(`parseFloat(getComputedStyle(document.querySelector(".xterm-rows")).fontSize) <= ${upright}`, "the text shrank again");
			await phone!.until(fitsPane, "200 columns fit again upright");

			// Bigger from a fit size under 8 goes to 8, and leaves the mode.
			await tapSize("bigger");
			await shows("8px");
			expect(await phone!.evaluate(`document.querySelector("[data-text-size=fit]").getAttribute("aria-pressed")`)).toBe("false");
			expect(await saved()).toBe("8");
			await tapSize("fit");
			await phone!.until(fitsPane, "fit again");

			// Back and into the session again, and a reload of the page: the choice is kept.
			await phone!.tap(`button[aria-label^="Back to"]`);
			await onScreen("worktree");
			await phone!.tap(`[data-session="${id}"]`);
			await onScreen("terminal");
			await phone!.until(fitsPane, "the reopened session fit");
			await openRow();
			expect(await phone!.evaluate(`document.querySelector("[data-text-size=fit]").getAttribute("aria-pressed")`)).toBe("true");
			await reloaded();
			// The page comes back to the session by itself (issue 911).
			await phone!.until(`document.querySelector("[data-screen=terminal][data-session='${id}']")`, "the session showed again");
			await phone!.until(fitsPane, "the reloaded page fit");
			await openRow();
			expect(await phone!.evaluate(`document.querySelector("[data-text-size=fit]").getAttribute("aria-pressed")`)).toBe("true");
			expect(await saved()).toBe("fit");
		});

		test("sideways, no text size or fit changes the pseudo terminal's size", async () => {
			const { id, standIn } = await openOwn(60);
			const { link } = startBridge();
			await openAgent(link, {}, id);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			await phone!.turn("sideways");
			for (let round = 0; round < 300 && terminals.size(id)!.cols <= 60; round += 1) await Bun.sleep(20);
			expect(terminals.size(id)!.cols).toBeGreaterThan(60);
			await settle();
			// The redraw as the phone opened the session is over: the stand-in never draws again, so it takes the longest.
			await Bun.sleep(REDRAW_LIMIT_MILLISECONDS);
			const lent = terminals.size(id)!;
			const sized = standIn.sizes.length;
			await openRow();
			for (const which of ["bigger", "bigger", "smaller", "fit", "bigger", "smaller", "smaller"] as const) {
				await tapSize(which);
				await settle();
			}
			await tapSize("fit");
			await phone!.until(`document.querySelector("[data-text-size=fit]").getAttribute("aria-pressed") === "true"`, "fit was held");
			await settle();
			expect(terminals.size(id)).toEqual(lent);
			expect(standIn.sizes.length).toBe(sized);
			// The page asks again whenever it comes back to the front: at any text size it asks for the columns that fit at 12px.
			await phone!.evaluate(`window.dispatchEvent(new Event("pagehide"))`);
			for (let round = 0; round < 300 && terminals.size(id)!.cols > 60; round += 1) await Bun.sleep(20);
			expect(terminals.size(id)!.cols).toBe(60);
			await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
			for (let round = 0; round < 300 && terminals.size(id)!.cols <= 60; round += 1) await Bun.sleep(20);
			await settle();
			expect(terminals.size(id)).toEqual(lent);
			// The engine's allowlist has no way to resize, so the page cannot ask.
			expect(await phone!.evaluate<string[]>(`window.sentFrames.filter(frame => frame.includes("resizeTerminal"))`)).toEqual([]);
		});

		test("the columns lent sideways are the same whatever size the phone had kept: 12, 8, 23 or fit", async () => {
			const lentAt: Record<string, number> = {};
			for (const saved of ["12", "8", "23", "fit"]) {
				const { id } = await openOwn(60);
				const { link } = startBridge();
				await openAgent(link, { textSize: saved }, id);
				await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
				await phone!.turn("sideways");
				for (let round = 0; round < 300 && terminals.size(id)!.cols <= 60; round += 1) await Bun.sleep(20);
				await settle();
				lentAt[saved] = terminals.size(id)!.cols;
				await closePhone();
				stopBridge();
			}
			expect(lentAt["8"]).toBeGreaterThan(60);
			expect(lentAt).toEqual({ "12": lentAt["12"]!, "8": lentAt["12"]!, "23": lentAt["12"]!, fit: lentAt["12"]! });
		});

		test("the last lines stay in view after Bigger while following, and a place scrolled up to stays about the same", async () => {
			const { id } = await openOwn(60, 80);
			const { link } = startBridge();
			await openAgent(link, {}, id);
			await showing("line-80-");
			await openRow();
			const lastInView = `(() => {
				const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
				const rows = [...document.querySelectorAll(".xterm-rows > div")].filter(row => row.textContent.trim() !== "");
				const last = rows.at(-1).getBoundingClientRect();
				return last.top >= pane.top - 1 && last.bottom <= pane.bottom + 1;
			})()`;
			await phone!.until(lastInView, "the last lines were in view");
			await tapSize("bigger");
			await tapSize("bigger");
			await shows("14px");
			await phone!.until(lastInView, "the last lines stayed in view after Bigger");
			await tapSize("smaller");
			await shows("13px");
			await phone!.until(lastInView, "the last lines stayed in view after Smaller");

			// Scrolled up to row 5 at the top: after Bigger, row 5 is still about the top.
			const topRow = `(() => {
				const pane = document.querySelector(".terminal-pane");
				const height = document.querySelector(".xterm-rows > div").getBoundingClientRect().height;
				const screen = document.querySelector(".xterm-screen").getBoundingClientRect();
				return (pane.scrollTop - (screen.top - pane.getBoundingClientRect().top + pane.scrollTop)) / height;
			})()`;
			await phone!.evaluate(`(() => { const pane = document.querySelector(".terminal-pane"); const height = document.querySelector(".xterm-rows > div").getBoundingClientRect().height; pane.scrollTop = 5 * height + 8; })()`);
			await settle();
			const before = await phone!.evaluate<number>(topRow);
			await tapSize("bigger");
			await tapSize("bigger");
			await shows("15px");
			await settle();
			expect(Math.abs((await phone!.evaluate<number>(topRow)) - before)).toBeLessThan(1.5);
		});
	});
});
