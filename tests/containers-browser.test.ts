import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { PORTS_GAP_MILLISECONDS } from "../src/shared/ports";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The side panel's Containers view (issue 1619) in a real browser, over the
 * mock engine: the rail button and its key, only the list scrolling while the
 * page stays the window's height, a port's buttons, and the view reading by
 * itself. The rest is tested without a window, in containers-view.test.tsx.
 * Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const BUTTON = "#side-panel-rail-containers";
const LISTED = `document.querySelector('[data-view="containers"] .containers-strays') !== null`;
const PANEL_HIDDEN = `document.getElementById("chops-panel") === null`;
const READS = "window.timberTestEngine.containerReads()";

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the Containers view in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`document.querySelector(${JSON.stringify(BUTTON)}) !== null`, "the Containers rail button showed");
		await page.click(BUTTON);
		await page.until(LISTED, "the containers were read");
	}, 30_000);

	test("the rail button and Ctrl+Shift+H show and hide it, and the button counts what runs in no worktree", async () => {
		expect(await page.accessibleName(BUTTON)).toBe("Containers, 1 running without a worktree");
		await page.press("H", "ctrlShift");
		await page.until(PANEL_HIDDEN, "the panel hid");
		await page.press("H", "ctrlShift");
		await page.until(LISTED, "the containers showed again");
		await page.until(`document.getElementById("chops-panel").contains(document.activeElement)`, "the view took the keyboard");
	}, 30_000);

	test("only the list scrolls: the page stays the window's height", async () => {
		await page.resize(900, 260);
		try {
			const sizes = await page.evaluate(`(() => {
				const body = document.querySelector(".containers-panel-body");
				body.scrollTop = body.scrollHeight;
				return { page: document.documentElement.scrollHeight, window: innerHeight, scrolled: body.scrollTop > 0, sideways: body.scrollWidth > body.clientWidth, position: getComputedStyle(body).position };
			})()`);
			expect(sizes).toEqual({ page: 260, window: 260, scrolled: true, sideways: false, position: "relative" });
		} finally {
			await page.resize(1100, 640);
		}
	}, 30_000);

	test("shown by its key, the arrow keys scroll the list, and hidden it gives the keyboard back", async () => {
		await page.resize(900, 260);
		try {
			await page.click(BUTTON);
			await page.until(PANEL_HIDDEN, "the panel hid");
			await page.press("H", "ctrlShift");
			await page.until(LISTED, "the containers showed");
			await page.until(`document.activeElement.classList.contains("containers-view")`, "the list has the keyboard");
			await page.press("ArrowDown");
			await page.until(`document.querySelector(".containers-panel-body").scrollTop > 0`, "the list scrolled");
			await page.press("H", "ctrlShift");
			await page.until(`document.activeElement.id === "side-panel-rail-containers"`, "the rail button has the keyboard again");
		} finally {
			await page.resize(1100, 640);
		}
	}, 30_000);

	const ROW = '[data-container="feat-github-issue-lookup-database-1"]';
	const MENU = `document.querySelector('.worktree-menu')`;

	/** Point at a line, and wait until its buttons slid in and take a press. */
	const pointAt = async (line: string) => {
		const at = await page.evaluate<{ x: number; y: number }>(`(() => { const line = document.querySelector('${line}'); line.scrollIntoView({ block: "center" }); const box = line.getBoundingClientRect(); return { x: box.left + 40, y: box.top + box.height / 2 }; })()`);
		await page.moveTo(at);
		await page.until(`(() => { const actions = document.querySelector('${line} .containers-actions'); return getComputedStyle(actions).opacity === "1" && actions.getAnimations().length === 0; })()`, "the buttons slid in");
	};

	test("Stop and ⋯ slide in on the row with the pointer, the ports ending the line without them; a click on the row, right-click, and Shift+F10 open its menu too", async () => {
		/** How far the port ends from the row's end. */
		const portGap = () => page.evaluate<number>(`document.querySelector('${ROW}').getBoundingClientRect().right - document.querySelector('${ROW} .containers-port').getBoundingClientRect().right`);
		await page.moveTo({ x: 5, y: 5 });
		await page.until(`document.querySelector('${ROW} .containers-actions').getBoundingClientRect().width === 0`, "the buttons are away");
		expect(Math.round(await portGap())).toBe(6);
		await pointAt(ROW);
		expect(Math.round(await portGap())).toBe(62);
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll('${ROW} .containers-actions button')].map(button => button.dataset.action ?? "more")`)).toEqual(["stop", "more"]);
		await page.click(`${ROW} .containers-title`);
		await page.until(`${MENU} !== null`, "a click on the row opened the menu");
		await page.press("Escape");
		await page.until(`${MENU} === null`, "Escape closed it");
		await page.click(`${ROW} .containers-more`);
		await page.until(`${MENU} !== null`, "the menu opened");
		await page.evaluate(`[...document.querySelectorAll('.worktree-menu [role="menuitem"]')].find(item => item.textContent === "Copy link").click()`);
		await page.until(`${STORE}.getState().toasts.some(toast => toast.text.startsWith("Copied http://localhost:"))`, "the copy was said");
		await page.until(`document.activeElement === document.querySelector('${ROW} .containers-more')`, "⋯ has the keyboard again");
		await page.press("F10", "shift");
		await page.until(`${MENU} !== null`, "Shift+F10 opened the menu");
		await page.press("Escape");
		await page.until(`${MENU} === null`, "Escape closed it");
		await page.evaluate(`document.querySelector('${ROW}').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 900, clientY: 200 }))`);
		await page.until(`${MENU} !== null`, "a right-click opened the menu");
		await page.press("Escape");
	}, 30_000);

	test("a worktree folds, one all stopped starts folded, and Expected clears the count", async () => {
		const rows = (path: string) => page.evaluate<number>(`document.querySelectorAll('[data-worktree="${path}"] .containers-row').length`);
		expect(await rows("/work/timber")).toBe(0);
		await page.click('[data-worktree="/work/timber"] .containers-heading');
		await page.until(`document.querySelectorAll('[data-worktree="/work/timber"] .containers-row').length > 0`, "main unfolded");
		await page.click(".containers-expect");
		await page.until(`document.querySelector("${BUTTON} .side-panel-rail-badge") === null`, "the count went");
		expect(await page.accessibleName(BUTTON)).toBe("Containers");
		await page.evaluate(`document.querySelector(".containers-expected .button").click()`);
		await page.until(`document.querySelector("${BUTTON} .side-panel-rail-badge") !== null`, "Undo brought the count back");
	}, 30_000);

	const press = (label: string) => page.evaluate(`[...document.querySelectorAll('.worktree-menu [role="menuitem"]')].find(item => item.querySelector(".session-menu-label").textContent === ${JSON.stringify(label)}).click()`);
	const row = (name: string) => `document.querySelector('[data-container="${name}"]')`;

	test("Stop on a row shows its command and runs at once, the row says Stopping…, and Docker's refusal shows under the group", async () => {
		await page.evaluate(`window.release = window.timberTestEngine.holdContainerActions()`);
		await pointAt(ROW);
		expect(await page.evaluate<string>(`document.querySelector('${ROW} .containers-quick').title`)).toMatch(/^Stop\nRuns docker stop [0-9a-f]{40}/);
		await page.click(`${ROW} .containers-quick`);
		await page.until(`${row("feat-github-issue-lookup-database-1")}.textContent.includes("Stopping…")`, "the row says so");
		await page.evaluate(`window.release()`);
		await page.until(`${row("feat-github-issue-lookup-database-1")}.querySelector(".containers-dot.running") === null`, "it stopped");
		await page.evaluate(`window.timberTestEngine.failContainer("feat-github-issue-lookup-redis-1", "Error response from daemon: permission denied")`);
		await pointAt('[data-container="feat-github-issue-lookup-redis-1"]');
		await page.click('[data-container="feat-github-issue-lookup-redis-1"] .containers-more');
		await page.until(`${MENU} !== null`, "the menu opened again");
		await press("Restart");
		await page.until(`document.querySelector(".containers-problem p")?.textContent === "Error response from daemon: permission denied"`, "Docker's words show");
		await page.click(".containers-problem .button");
		await page.until(`document.querySelector(".containers-problem") === null`, "they are put away");
	}, 30_000);

	test("the button beside a worktree's name stops all, then starts all, and a key's press leaves the keyboard there", async () => {
		const group = '[data-worktree="/work/timber-worktrees/feat-github-issue-lookup"]';
		const running = (count: number) => `document.querySelectorAll('${group} .containers-dot.running').length === ${count}`;
		await pointAt(`${group} .containers-head`);
		await page.click(`${group} .containers-head .containers-quick`);
		await page.until(running(0), "all stopped");
		await page.until(`document.querySelector('${group} .containers-head .containers-quick').dataset.action === "start"`, "it starts them now");
		await page.evaluate(`document.querySelector('${group} .containers-head .containers-quick').focus()`);
		await page.press("Enter");
		await page.until(`document.activeElement === document.querySelector('${group} .containers-heading')`, "the name has the keyboard");
		await page.until(`document.querySelector('${group} .containers-head .containers-quick').dataset.action === "stop"`, "all started");
	}, 30_000);

	test("Remove stopped asks first, from Cancel, with the containers, the command, and that volumes are kept", async () => {
		await pointAt(".containers-strays .containers-head");
		await page.click(".containers-strays .containers-head .containers-more");
		await page.until(`${MENU} !== null`, "the group's menu opened");
		await press("Remove stopped…");
		await page.until(`document.querySelector("dialog .dialog-command") !== null`, "the dialog listed them");
		const seen = await page.evaluate<{ text: string; command: string; focus: string; page: number }>(`(() => { const dialog = document.querySelector("dialog[open]"); return { text: dialog.textContent, command: dialog.querySelector(".dialog-command").textContent, focus: document.activeElement.textContent, page: document.documentElement.scrollHeight }; })()`);
		expect(seen.text).toContain("scratch-redis");
		expect(seen.text).toContain("Volumes are kept");
		expect(seen.command).toMatch(/^docker rm [0-9a-f]{40}$/);
		expect([seen.focus, seen.page]).toEqual(["Cancel", 640]);
		expect(await page.evaluate(`${row("scratch-redis")} !== null`)).toBe(true);
		await page.click("dialog[open] .dialog-buttons .button:last-child");
		await page.until(`${row("scratch-redis")} === null`, "it was removed");
	}, 30_000);

	test("reads again every few seconds while it shows, and not once it is hidden", async () => {
		await page.click(BUTTON);
		await page.until(PANEL_HIDDEN, "the panel hid");
		// The view's own timer, run by the test instead of waited for.
		await page.evaluate(`(() => {
			const set = window.setInterval.bind(window);
			const clear = window.clearInterval.bind(window);
			window.timers = new Map();
			window.setInterval = (run, every, ...rest) => { const id = set(run, every, ...rest); window.timers.set(id, { run, every }); return id; };
			window.clearInterval = id => { window.timers.delete(id); clear(id); };
		})()`);
		const timers = `[...window.timers.values()].filter(timer => timer.every > ${PORTS_GAP_MILLISECONDS} && timer.every < ${PORTS_GAP_MILLISECONDS + 1000})`;
		await page.click(BUTTON);
		await page.until(`${timers}.length === 1`, "the view set its timer");
		await page.evaluate(`window.timberTestEngine.setDocker("stopped")`);
		const reads = await page.evaluate<number>(READS);
		await page.evaluate(`${timers}[0].run()`);
		await page.until(`document.querySelector('[data-view="containers"]').textContent.includes("Docker is not running.")`, "the view read again");
		expect(await page.evaluate<number>(READS)).toBe(reads + 1);
		await page.click(BUTTON);
		await page.until(`${timers}.length === 0`, "the timer went with the view");
	}, 30_000);
});
