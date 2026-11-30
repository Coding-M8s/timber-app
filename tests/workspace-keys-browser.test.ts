import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The keys for New worktree, a new terminal or agent session, and Settings
 * (issue 446), in a real browser over the mock engine: each runs from its
 * key, from the sidebar and from a focused terminal, a new session takes
 * the keyboard, and the program in the terminal never gets the key. The
 * keys come through the browser's debugging protocol, which hands Ctrl+N
 * and Ctrl+T to the page; the desktop window is not checked here. When each can run
 * is tested without a window (workspace-keys.test.ts). Skipped where no
 * browser is installed.
 */

const STORE = "window.timberTestStore";
const NO_DIALOG = `${STORE}.getState().dialog === null`;
const TERMINALS = `${STORE}.getState().terminals.length`;
const SHOWN = `${STORE}.getState().shownSessions[${STORE}.getState().selection.worktree]`;
const TEXTAREA = (session: string) => `document.querySelector('.terminal-screen[data-drop-session="${session}"] .xterm-helper-textarea')`;
/** What the terminal sent to its program since the test started listening. */
const SENT = `window.sentToTerminal.join("")`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the keys for New worktree, new sessions, and Settings, in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.until(`${STORE}.getState().repositories.length > 0 && ${STORE}.getState().selection !== null`, "a worktree was selected");
		await page.evaluate(`(() => {
			window.sentToTerminal = [];
			const write = ${STORE}.writeTerminal;
			${STORE}.writeTerminal = (session, data) => (window.sentToTerminal.push(data), write.call(${STORE}, session, data));
		})()`);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** Wait for a new session in the selected worktree, shown and with the keyboard, and answer its id. */
	const newSessionTakesKeyboard = async (before: number, what: string) => {
		await page.until(`${TERMINALS} === ${before + 1} && ${SHOWN} === ${STORE}.getState().terminals.at(-1).id`, what);
		const id = await page.evaluate<string>(`${STORE}.getState().terminals.at(-1).id`);
		await page.until(`document.activeElement === ${TEXTAREA(id)}`, `${what}, and it took the keyboard`);
		return id;
	};

	test("Ctrl+N opens New worktree for the selected worktree's repository, and Ctrl+, opens Settings, from the sidebar", async () => {
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		await page.press("N", "ctrl");
		await page.until(`${STORE}.getState().dialog?.kind === "new-worktree" && ${STORE}.getState().dialog.repository === ${STORE}.getState().selection.repository`, "Ctrl+N opened New worktree");
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.until(NO_DIALOG, "New worktree closed");
		await page.press(",", "ctrl");
		await page.until(`${STORE}.getState().dialog?.kind === "settings"`, "Ctrl+, opened Settings");
		// With Settings open, Ctrl+N is the shortcut fields' to set, not New worktree's.
		await page.press("N", "ctrl");
		await Bun.sleep(200);
		expect(await page.evaluate<string>(`${STORE}.getState().dialog.kind`)).toBe("settings");
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.until(NO_DIALOG, "Settings closed");
		// The tooltips name the keys.
		expect(await page.evaluate<string>(`document.querySelector(".sidebar-settings").title`)).toBe("Settings (Ctrl+,)");
		expect(await page.evaluate<boolean>(`[...document.querySelectorAll(".group-new")].some(button => button.title.endsWith("(Ctrl+N)"))`)).toBe(true);
	}, 30_000);

	test("Ctrl+T starts a terminal in the selected worktree that takes the keyboard, from the sidebar and from a focused terminal, and the program never gets it", async () => {
		await page.evaluate(`(() => { ${STORE}.showTab("workspace"); document.querySelector(".group-header").focus(); })()`);
		const first = await page.evaluate<number>(TERMINALS);
		await page.press("T", "ctrl");
		const id = await newSessionTakesKeyboard(first, "Ctrl+T started a terminal");
		expect(await page.evaluate<string>(`${STORE}.getState().terminals.at(-1).worktree`)).toBe(await page.evaluate<string>(`${STORE}.getState().selection.worktree`));
		await page.until(`${TEXTAREA(id)} !== null`, "the terminal showed");
		await page.evaluate(`window.sentToTerminal = []`);
		await page.press("T", "ctrl");
		await newSessionTakesKeyboard(first + 1, "Ctrl+T from the terminal started another");
		// Ctrl+T would reach the program as the \\x14 byte.
		expect(await page.evaluate<string>(SENT)).not.toContain("\x14");
		// A held Ctrl+T is taken from the page on every repeat, and starts nothing more.
		await page.until(`${STORE}.getState().operations.every(operation => operation.kind !== "open-terminal")`, "the second terminal started");
		const prevented = await page.evaluate<boolean>(`(() => {
			const held = new KeyboardEvent("keydown", { key: "t", code: "KeyT", ctrlKey: true, repeat: true, bubbles: true, cancelable: true });
			window.dispatchEvent(held);
			return held.defaultPrevented;
		})()`);
		expect(prevented).toBe(true);
		await Bun.sleep(300);
		expect(await page.evaluate<number>(TERMINALS)).toBe(first + 2);
		// Ctrl+E is no shortcut, so the program still gets it.
		await page.press("E", "ctrl");
		await page.until(`${SENT}.includes("\\x05")`, "Ctrl+E reached the program");
	}, 30_000);

	test("the agent session's key, once set, starts the default agent in the selected worktree, and does nothing with no agent to start", async () => {
		await page.evaluate(`${STORE}.savePreferences({ shortcuts: { "new-agent-session": "Ctrl+Shift+A" } })`);
		await page.until(`${STORE}.getState().preferences.shortcuts["new-agent-session"] === "Ctrl+Shift+A"`, "the agent session's key was set");
		const before = await page.evaluate<number>(TERMINALS);
		await page.press("A", "ctrlShift");
		await newSessionTakesKeyboard(before, "the key started an agent");
		const started = await page.evaluate<{ kind: string; name: string }>(`(() => { const s = ${STORE}.getState().terminals.at(-1); return { kind: s.kind, name: s.name }; })()`);
		expect(started).toEqual({ kind: "agent", name: "Claude Code" });
		await page.evaluate(`window.sentToTerminal = []`);
		// With no agent saved there is none to start: the key does nothing, and never reaches the program.
		await page.evaluate(`${STORE}.savePreferences({ agents: [] })`);
		await page.until(`${STORE}.getState().preferences.agents.length === 0`, "the agents were removed");
		await page.press("A", "ctrlShift");
		await Bun.sleep(300);
		expect(await page.evaluate<number>(TERMINALS)).toBe(before + 1);
		expect(await page.evaluate<string>(SENT)).not.toContain("\x01");
	}, 30_000);
});
