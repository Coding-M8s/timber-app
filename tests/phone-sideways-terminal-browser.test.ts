import { describe, expect, test } from "bun:test";
import { appRule } from "./support/phone-app-rule";
import { browserPath, openPhonePage } from "./support/browser";
import { phone, startBridge, usePhone, screen, tap, openDemo, openWorktree, setUpPhoneSideways } from "./support/phone-sideways";

/*
 * Issues 862, 1157, 1159, 1187, and 1490: the phone's Terminal screen turned sideways and with the keyboard up, and the
 * home-screen app after a turn. What it runs on: ./support/phone-sideways.ts.
 */

setUpPhoneSideways();

describe.skipIf(browserPath === null)("the phone page turned sideways", () => {
	test("turning keeps the last lines of the terminal in view, and a place scrolled up to is left alone", async () => {
		await openDemo();
		await openWorktree(1);
		await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
		await tap("[data-session]");
		await screen("terminal");
		await phone!.until(`document.querySelector(".xterm-rows")?.textContent?.trim()`, "the terminal drew");
		const lastLinesInView = `(() => {
			const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
			const rows = [...document.querySelectorAll(".xterm-rows > div")].filter(row => row.textContent.trim() !== "");
			const last = rows.at(-1).getBoundingClientRect();
			return last.top >= pane.top - 1 && last.bottom <= pane.bottom + 1;
		})()`;
		for (const way of ["sideways", "upright", "sideways"] as const) {
			await phone!.turn(way);
			await phone!.until(lastLinesInView, `the last lines were in view ${way}`);
		}
		expect(await phone!.evaluate(lastLinesInView)).toBe(true);

		// Scrolled up to read: a turn leaves the place alone (the browser clamps it to what the pane can scroll).
		await phone!.evaluate(`document.querySelector(".terminal-pane").scrollTop = 0`);
		await Bun.sleep(100);
		await phone!.turn("upright");
		await phone!.evaluate(`new Promise(done => setTimeout(done, 300))`);
		expect(await phone!.evaluate(`document.querySelector(".terminal-pane").scrollTop`)).toBe(0);
		await phone!.turn("sideways");
		await phone!.evaluate(`new Promise(done => setTimeout(done, 300))`);
		expect(await phone!.evaluate(`document.querySelector(".terminal-pane").scrollTop`)).toBe(0);
	});

	test("with the keyboard up sideways the header is hidden, and the keys and the last lines are in the visible part", async () => {
		await openDemo();
		await openWorktree(1);
		await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
		await tap("[data-session]");
		await screen("terminal");
		await phone!.until(`document.querySelector(".xterm-rows")?.textContent?.trim()`, "the terminal drew");
		await tap(".text-size-open");
		await phone!.until(`document.querySelector("#text-size-row")`, "the text size row opened");
		await phone!.keyboard(200);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === "open"`, "the screen knew the keyboard was open");
		expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-header")).display`)).toBe("none");
		// The row hides with the header, so the last lines keep the room.
		expect(await phone!.evaluate(`getComputedStyle(document.querySelector("#text-size-row")).display`)).toBe("none");
		await phone!.until(`document.querySelector(".key-bar").getBoundingClientRect().bottom <= visualViewport.height`, "the keys were in the visible part");
		await phone!.until(`(() => {
			const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
			const rows = [...document.querySelectorAll(".xterm-rows > div")].filter(row => row.textContent.trim() !== "");
			const last = rows.at(-1).getBoundingClientRect();
			return last.top >= pane.top - 1 && last.bottom <= pane.bottom + 1 && pane.bottom <= visualViewport.height;
		})()`, "the last lines were in the visible part");
		await phone!.keyboard(0);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === undefined`, "the keyboard closed");
	});

	test("upright with the keyboard up the header is one line with Back, the name, and Stop, and all of it returns (issue 1490)", async () => {
		await openDemo();
		await phone!.turn("upright");
		await openWorktree(1);
		await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
		await tap("[data-session]");
		await screen("terminal");
		await phone!.until(`document.querySelector(".xterm-rows")?.textContent?.trim()`, "the terminal drew");
		await tap(".text-size-open");
		await phone!.until(`document.querySelector("#text-size-row")`, "the text size row opened");
		/** The header's parts that show, its height, and whether the subtitle and the text size row show. */
		const header = () => phone!.evaluate<{ parts: string[]; height: number; subtitle: boolean; row: boolean }>(`(() => {
			const shows = element => getComputedStyle(element).display !== "none";
			const header = document.querySelector(".terminal-header");
			return {
				parts: [...header.children].filter(shows).map(part => part.classList[0]),
				height: header.getBoundingClientRect().height,
				subtitle: shows(header.querySelector(".terminal-subtitle")),
				row: shows(document.querySelector("#text-size-row")),
			};
		})()`);
		const full = await header();
		expect(full).toMatchObject({ parts: ["back", "worktree-title", "text-size-open", "stop", "icon-button", "limits-open", "settings-open"], subtitle: true, row: true });

		await phone!.keyboard(336);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === "open"`, "the screen knew the keyboard was open");
		// One line of 44px under the 47px of the clock's safe area.
		expect(await header()).toEqual({ parts: ["back", "worktree-title", "stop"], height: 91, subtitle: false, row: false });
		expect(await phone!.evaluate(`[".back", ".stop"].map(selector => { const box = document.querySelector(".terminal-header " + selector).getBoundingClientRect(); return box.width >= 44 && box.height >= 44 && box.top >= 47; })`)).toEqual([true, true]);
		// What the header gave up is the terminal's.
		expect(await phone!.evaluate(`document.querySelector(".terminal-pane").getBoundingClientRect().top`)).toBe(91);

		await phone!.keyboard(0);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === undefined`, "the keyboard closed");
		expect(await header()).toEqual(full);
	});

	/** The page as an iPhone's home-screen app has it: loaded again with navigator.standalone true, in the demo. */
	async function openApp(): Promise<void> {
		const started = startBridge();
		usePhone(await openPhonePage(`http://127.0.0.1:${started.port}/`, { before: `Object.defineProperty(navigator, "standalone", { value: true });` }));
		await phone!.turn("upright");
		await screen("welcome");
		await tap(".button-second");
		await screen("workspace");
	}

	test("in the home-screen app a keyboard's height that iOS keeps after a turn leaves no gap, and the typed text and text size stay (issue 1159)", async () => {
		await openApp();
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
		await openWorktree(1);
		await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
		await tap("[data-session]");
		await screen("terminal");
		await phone!.until(`document.querySelector("[data-key=enter]:not(:disabled)")`, "the keys turned on");
		await tap(".keyboard-toggle");
		await phone!.type("git status");
		await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("git status")`, "the terminal showed what was typed");
		await phone!.turn("sideways");
		await phone!.keyboard(200);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === "open"`, "the screen knew the keyboard was open");
		const size = await phone!.evaluate(`getComputedStyle(document.querySelector(".xterm-rows")).fontSize`);
		await phone!.evaluate(`document.activeElement.blur()`);
		await phone!.turn("upright");
		await phone!.until(`document.querySelector("[data-screen=terminal]").getBoundingClientRect().height === innerHeight`, "the screen was as tall as the page");
		expect(await phone!.evaluate(`[document.querySelector(".xterm-rows").textContent.includes("git status"), getComputedStyle(document.querySelector(".xterm-rows")).fontSize, visualViewport.height < innerHeight]`)).toEqual([true, size, true]);
	});

	test("in the home-screen app a page iOS moves up after the keyboard closed is put back when the app is come back to (issue 1157)", async () => {
		await openApp();
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
		await openWorktree(1);
		await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
		await tap("[data-session]");
		await screen("terminal");
		// What the browser says of its visible part, as an iPhone does; scrolling the page to its top is what puts it back.
		await phone!.evaluate(`(() => {
			window.pushed = 55;
			Object.defineProperty(VisualViewport.prototype, "offsetTop", { configurable: true, get: () => window.pushed });
			window.scrollTo = (x, y) => { window.pushed = y; };
			document.dispatchEvent(new Event("visibilitychange"));
		})()`);
		await phone!.until(`window.pushed === 0`, "the page was scrolled back to its top");
		expect(await phone!.evaluate(`document.querySelector("[data-screen=terminal]").getBoundingClientRect().top`)).toBe(0);
	});

	test("in the home-screen app a page left short after a turn has its viewport tag written again, and Settings says what to do (issue 1159)", async () => {
		await openApp();
		await tap("[data-open=settings]");
		await screen("settings");
		expect(await phone!.evaluate(`document.querySelector("[data-note=turning]").textContent`)).toContain("use Timber in Safari");
		await phone!.turn("sideways");
		// The page says it is short, as iOS does, until the tag is written.
		await phone!.evaluate(`(() => {
			const tag = document.querySelector("meta[name=viewport]");
			window.tagWas = tag.content;
			window.tagWrites = [];
			Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, get: () => innerHeight - 59 });
			new MutationObserver(() => {
				window.tagWrites.push(tag.content);
				delete document.documentElement.clientHeight;
			}).observe(tag, { attributes: true });
			window.dispatchEvent(new Event("orientationchange"));
		})()`);
		await phone!.until(`window.tagWrites.length === 2`, "the tag was written and put back");
		expect(await phone!.evaluate(`[tagWrites[0].includes("viewport-fit"), tagWrites[1] === tagWas, document.querySelector("[data-screen]").dataset.screen]`)).toEqual([false, true, "settings"]);
	});

	test("in the home-screen app a root taller than a viewport that never grows neither scrolls nor takes the screen with it (issue 1187)", async () => {
		await openApp();
		// Only iOS matches the stylesheet's guard, so its rule is stood in for: the root 62 pixels taller than the window.
		const rule = appRule().replaceAll("100vh", "calc(100dvh + 62px)");
		await phone!.evaluate(`(() => {
			const style = document.createElement("style");
			style.textContent = ${JSON.stringify(rule)};
			document.head.append(style);
		})()`);
		expect(await phone!.evaluate(`document.documentElement.getBoundingClientRect().height - innerHeight`)).toBe(62);
		await phone!.pullDown(".header", -300);
		await Bun.sleep(300);
		expect(await phone!.evaluate(`[scrollY, document.querySelector("[data-screen]").getBoundingClientRect().bottom === innerHeight]`)).toEqual([0, true]);
	});
});
