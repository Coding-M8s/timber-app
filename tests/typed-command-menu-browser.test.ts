import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * "Run a command" at the top of the "+" menu (issue 1472), with real keys and
 * clicks in a real browser over the mock engine. Skipped where no browser is
 * installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const MENU = `document.querySelector(".session-menu.placed")`;
const FIELD = `.session-menu-command input`;
const RUN = `.session-menu-command button`;
const FIRST_ENTRY = `.session-menu [role="menuitem"]`;
const focused = (selector: string) => `document.activeElement === document.querySelector(${JSON.stringify(selector)})`;
const SESSIONS = `${STORE}.getState().terminals.map(session => session.id)`;
/** The newest session, as the store has it. */
const NEWEST = `${STORE}.getState().terminals.at(-1)`;
const CHOPS = `${ENGINE}.listChops({ repository: ${STORE}.getState().selection.repository }).then(list => JSON.stringify(list))`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("a typed command from the + menu", () => {
	let page: BrowserPage;

	const sessions = () => page.evaluate<string[]>(SESSIONS);

	/** Opens the menu, which takes the keyboard on its first entry. */
	const openMenu = async () => {
		await page.click(".session-add");
		await page.until(focused(FIRST_ENTRY), "the menu opened on its first entry");
	};

	/** Up from the first entry to the field, by keyboard: Run, then the field. */
	const toField = async () => {
		await page.press("Tab", "shift");
		await page.until(focused(RUN), "Shift+Tab reached Run");
		await page.press("Tab", "shift");
		await page.until(focused(FIELD), "Shift+Tab reached the field");
	};

	/** Puts text in the field as a paste would, tabs and length kept. */
	const fill = (text: string) => page.evaluate(`(() => {
		const field = document.querySelector(${JSON.stringify(FIELD)});
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, ${JSON.stringify(text)});
		field.dispatchEvent(new Event("input", { bubbles: true }));
	})()`);

	/** Waits for one more session than `before`, named `command`, with it typed in and the keyboard in its terminal. */
	const started = async (before: string[], command: string) => {
		await page.until(`${MENU} === null`, "the menu closed");
		await page.until(`${SESSIONS}.length === ${before.length + 1}`, "a session started");
		expect(await page.evaluate<{ name: string; kind: string }>(`(({ name, kind }) => ({ name, kind }))(${NEWEST})`)).toEqual({ name: command, kind: "terminal" });
		await page.until(`${ENGINE}.typedInto(${NEWEST}.id).includes(${JSON.stringify(command)})`, "the command was typed into the shell");
		await page.until(`document.activeElement?.closest(".terminal-screen") != null`, "the new terminal took the keyboard");
	};

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		// "+" is at the end of the chips, so the worktree needs a session.
		await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
		await page.evaluate(`(async () => {
			const store = ${STORE};
			const { repository, worktree } = store.getState().selection;
			const path = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id === worktree).path;
			await store.openTerminal({ repository, worktree: path, cols: 80, rows: 24 });
		})()`);
		await page.until(`document.querySelector(".session-add[aria-haspopup=menu]") !== null`, "the \"+\" showed");
	}, 30_000);

	test("Enter in the field starts the command in a new shell, and saves no chop", async () => {
		const before = await sessions();
		const chops = await page.evaluate<string>(CHOPS);
		await openMenu();
		await toField();
		await page.type("npm run dev");
		await page.press("Enter");
		await started(before, "npm run dev");
		expect(await page.evaluate<string>(CHOPS)).toBe(chops);
	}, 30_000);

	test("Run starts it too", async () => {
		const before = await sessions();
		await openMenu();
		await page.click(FIELD);
		await page.type("git log --oneline");
		await page.click(RUN);
		await started(before, "git log --oneline");
	}, 30_000);

	test("a command that cannot be typed into a shell stays in the field with why, and starts nothing", async () => {
		const before = await sessions();
		await openMenu();
		await page.click(FIELD);
		const refused = async (why: string) => {
			await page.press("Enter");
			await page.until(`document.querySelector(".session-menu-command [role=alert]")?.textContent === ${JSON.stringify(why)}`, `refused: ${why}`);
			expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(FIELD)}).getAttribute("aria-invalid")`)).toBe("true");
		};
		await refused("Type a command to run.");
		await fill("make\tall");
		await refused("The command must be one line, with no tab.");
		await fill("x".repeat(1001));
		await refused("The command is longer than 1000 characters.");
		expect(await sessions()).toEqual(before);
	}, 30_000);

	test("a command that cannot start says why in the pane", async () => {
		await page.evaluate(`${ENGINE}.failTerminals({ outcome: "failed", message: "Could not start the shell in this folder." })`);
		await openMenu();
		await page.click(FIELD);
		await page.type("ll");
		await page.press("Enter");
		await page.until(`${MENU} === null`, "the menu closed");
		await page.until(`document.querySelector(".terminal-problem")?.textContent.includes("Could not start the shell in this folder.")`, "the pane said why");
	}, 30_000);

	test("the field's keys stay in it, and the keyboard moves between it and the entries", async () => {
		const before = await sessions();
		await openMenu();
		await toField();
		await page.type("a b");
		for (const key of ["Home", "End", "ArrowUp"] as const) await page.press(key);
		expect(await page.evaluate<boolean>(focused(FIELD))).toBe(true);
		expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(FIELD)}).value`)).toBe("a b");
		expect(await page.evaluate<boolean>(`document.querySelector("dialog[open]") === null`)).toBe(true);
		expect(await sessions()).toEqual(before);
		await page.press("ArrowDown");
		await page.until(focused(FIRST_ENTRY), "ArrowDown reached the first entry");
		await page.press("Tab", "shift");
		await page.until(focused(RUN), "Shift+Tab reached Run");
		await page.press("Tab");
		await page.until(focused(FIRST_ENTRY), "Tab past Run reached the first entry");
		await toField();
		await page.press("Tab");
		await page.until(focused(RUN), "Tab reached Run");
	}, 30_000);

	test("Escape closes the menu from the field, and Tab and Shift+Tab leave it for good", async () => {
		const outside = `${MENU} === null && document.activeElement?.closest(".session-menu") == null`;
		await openMenu();
		await toField();
		await page.press("Escape");
		await page.until(`${MENU} === null && ${focused(".session-add")}`, "Escape closed the menu and went back to \"+\"");
		await openMenu();
		await toField();
		await page.press("Tab", "shift");
		await page.until(outside, "Shift+Tab from the field left the menu");
		await openMenu();
		await page.press("Tab");
		await page.until(outside, "Tab from an entry left the menu");
	}, 30_000);
});
