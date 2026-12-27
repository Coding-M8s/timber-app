import { describe, expect, test } from "bun:test";
import { browserPath } from "./support/browser";
import { sizesBesideRedraws } from "./support/phone";
import { repository, terminals, type StandIn, standIns, bridge, phone, startBridge, onScreen, showing, showKeyboard, reloaded, openAgent, setUpPhoneTerminal } from "./support/phone-terminal";

/* The phone's Terminal screen: the text size. What it runs on: ./support/phone-terminal.ts. */

setUpPhoneTerminal();

describe.skipIf(browserPath === null)("a terminal on the phone", () => {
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

		test("the last lines stay in view after Bigger while following, and a place scrolled up to stays about the same", async () => {
			const { id } = await openOwn(60, 80);
			const { link } = startBridge();
			await openAgent(link, {}, id);
			await showing("line-80-");
			await openRow();
			const lastInView = `(() => {
				const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
				const rows = [...document.querySelectorAll(".xterm-rows > div")].filter(row => row.textContent.trim() !== "");
				// A new size draws the rows again a frame later: meanwhile there may be none.
				if (rows.length === 0) return false;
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

			// Scrolled up with a line at the top: after Bigger, which wraps the lines anew, that line is still about the top.
			const topLine = `(() => {
				const edge = document.querySelector(".terminal-pane").getBoundingClientRect().top;
				const rows = [...document.querySelectorAll(".xterm-rows > div")];
				const at = rows.findIndex(row => row.getBoundingClientRect().bottom > edge + 1);
				const found = rows.slice(at).map(row => /line-(\\d+)-/.exec(row.textContent)).find(match => match !== null);
				return found === undefined ? 0 : Number(found[1]);
			})()`;
			// The last size is drawn whole before the person scrolls.
			await settle();
			await phone!.evaluate(`(() => { const pane = document.querySelector(".terminal-pane"); const height = document.querySelector(".xterm-rows > div").getBoundingClientRect().height; pane.scrollTop = 5 * height + 8; })()`);
			await settle();
			const before = await phone!.evaluate<number>(topLine);
			expect(before).toBeGreaterThan(0);
			await tapSize("bigger");
			await tapSize("bigger");
			await shows("15px");
			await settle();
			expect(Math.abs((await phone!.evaluate<number>(topLine)) - before)).toBeLessThanOrEqual(1);
		});
	});
});
