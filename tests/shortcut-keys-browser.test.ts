import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Shortcuts that are Ctrl and a letter or a digit, without Shift (issue
 * 445), in a real browser over the mock engine: set in Settings, Shortcuts
 * by pressing them, kept keys refused with the reason, and the keys as set
 * working from the sidebar, a focused terminal, and the text editor. The
 * keys come through the browser's debugging protocol, which hands Ctrl+T
 * and the like to the page as the desktop's webview does. The rules are
 * tested without a window (shortcuts.test.ts). Skipped where no browser is
 * installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const field = (id: string) => `document.querySelector('.shortcut-field[data-shortcut="${id}"]')`;
const ALERT = (id: string) => `${field(id)}.querySelector('[role="alert"]')?.textContent`;
const VALUE = (id: string) => `${field(id)}.querySelector("input").value`;
const PALETTE_OPEN = `${STORE}.getState().dialog?.kind === "palette"`;
const NO_DIALOG = `${STORE}.getState().dialog === null`;
const FILES_SHOWN = `document.querySelector("#side-panel-rail-files").getAttribute("aria-pressed") === "true"`;
/** What the terminal sent to its program since the test started listening. */
const SENT = `window.sentToTerminal.join("")`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("shortcuts of Ctrl and a letter or digit, in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.until(`${STORE}.getState().repositories.length > 0 && ${STORE}.getState().selection !== null`, "a worktree was selected");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** Press Ctrl+5, the files' key as set, and wait for the files to show or hide. */
	const toggleFiles = async (before: boolean) => {
		await page.press("5", "ctrl");
		await page.until(before ? `!(${FILES_SHOWN})` : FILES_SHOWN, before ? "Ctrl+5 hid the files" : "Ctrl+5 showed the files");
	};

	test("Settings, Shortcuts takes Ctrl and a letter or digit by pressing it, refuses kept keys with the reason, and saves them", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "shortcuts" })`);
		await page.until(`${field("palette")} !== null`, "the shortcut fields showed");
		await page.evaluate(`${field("palette")}.querySelector("input").focus()`);
		expect(await page.evaluate<string>(VALUE("palette"))).toBe("Ctrl+Shift+P");
		// Ctrl+I selects the syntax around the caret in the text editor, a key the editor gives up to a shortcut.
		await page.press("I", "ctrl");
		await page.until(`${VALUE("palette")} === "Ctrl+I"`, "Ctrl+I showed");
		await page.press("C", "ctrl");
		await page.until(`${ALERT("palette")} === "Ctrl+C stops the program in a terminal, so it cannot be the key that opens the command palette."`, "Ctrl+C was refused");
		await page.press("S", "ctrl");
		await page.until(`${ALERT("palette")} === "Ctrl+S saves in the text editor, so it cannot be the key that opens the command palette."`, "Ctrl+S was refused");
		await page.press("/", "ctrl");
		await page.until(`${ALERT("palette")} === "Ctrl+/ comments or uncomments a line in the text editor, so it cannot be a shortcut."`, "Ctrl+/ was refused");
		await page.press("0", "ctrl");
		await page.until(`${ALERT("palette")} === "Ctrl+0 zooms back to 100%, so it cannot be the key that opens the command palette."`, "Ctrl+0 was refused");
		// The field hears a zoom key instead of the window, which would have zoomed.
		await page.press("=", "ctrl");
		await page.until(`${ALERT("palette")} === "Ctrl+= zooms in, so it cannot be a shortcut."`, "Ctrl+= was refused");
		await page.press("J", "ctrlShift");
		await page.until(`${ALERT("palette")} === "Ctrl+Shift+J already shows the next session that needs you or is done. Change that one first."`, "another shortcut's key was refused");
		expect(await page.evaluate<string>(VALUE("palette"))).toBe("Ctrl+I");
		await page.evaluate(`${field("files-panel")}.querySelector("input").focus()`);
		await page.press("5", "ctrl");
		await page.until(`${VALUE("files-panel")} === "Ctrl+5"`, "Ctrl+5 showed");
		// With Shift the 7 key types &, and it is still read by the key.
		await page.evaluate(`${field("changes-panel")}.querySelector("input").focus()`);
		await page.press("7", "ctrlShift");
		await page.until(`${VALUE("changes-panel")} === "Ctrl+Shift+7"`, "Ctrl+Shift+7 showed");
		await page.press("I", "ctrl");
		await page.until(`${ALERT("changes-panel")} === "Ctrl+I already opens the command palette. Change that one first."`, "the palette's new key was refused");
		// The terminal note is said once, as the General group's line, not under each field.
		expect(await page.evaluate<number>(`${field("palette")}.closest("form").textContent.split("works in a terminal too, so the program there does not get it.").length - 1`)).toBe(1);
		expect(await page.evaluate<boolean>(`${field("palette")}.textContent.includes("terminal too")`)).toBe(false);
		await page.evaluate(`${field("palette")}.closest("form").querySelector('button[type="submit"]').click()`);
		await page.until(`JSON.stringify(${STORE}.getState().preferences.shortcuts) === JSON.stringify({ palette: "Ctrl+I", "files-panel": "Ctrl+5", "changes-panel": "Ctrl+Shift+7" })`, "the keys were saved");
		expect(await page.evaluate<number>(`${STORE}.getState().preferences.zoom`)).toBe(1);
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.until(NO_DIALOG, "Settings closed");
		expect(await page.evaluate<string>(`document.querySelector(".titlebar-palette").title`)).toContain("(Ctrl+I)");
		expect(await page.evaluate<string>(`document.querySelector("#side-panel-rail-files").getAttribute("aria-description")`)).toContain("(Ctrl+5)");
		expect(await page.evaluate<string>(`document.querySelector("#side-panel-rail-files").getAttribute("aria-keyshortcuts")`)).toBe("Control+5");
	}, 30_000);

	test("the keys as set work from the sidebar, and the default set aside does nothing", async () => {
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		await page.press("I", "ctrl");
		await page.until(PALETTE_OPEN, "Ctrl+I opened the palette");
		await page.press("I", "ctrl");
		await page.until(NO_DIALOG, "Ctrl+I closed it");
		await page.press("P", "ctrlShift");
		await Bun.sleep(200);
		expect(await page.evaluate<boolean>(NO_DIALOG)).toBe(true);
		const shown = await page.evaluate<boolean>(FILES_SHOWN);
		await toggleFiles(shown);
		await toggleFiles(!shown);
	}, 30_000);

	test("a digit key that types a zoom key on this keyboard is the shortcut's, not zoom's", async () => {
		// On AZERTY, Ctrl and the 6 key types Ctrl+-, which zooms out. The files' key is set to Ctrl+6.
		const pressAzerty = (code: string, key: string) => page.evaluate(`window.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, code: ${JSON.stringify(code)}, ctrlKey: true, bubbles: true, cancelable: true }))`);
		await page.evaluate(`${STORE}.savePreferences({ shortcuts: { palette: "Ctrl+I", "files-panel": "Ctrl+6" } })`);
		await page.until(`${STORE}.getState().preferences.shortcuts["files-panel"] === "Ctrl+6"`, "the files' key moved to Ctrl+6");
		const shown = await page.evaluate<boolean>(FILES_SHOWN);
		await pressAzerty("Digit6", "-");
		await page.until(shown ? `!(${FILES_SHOWN})` : FILES_SHOWN, "Ctrl and the 6 key showed or hid the files");
		expect(await page.evaluate<number>(`${STORE}.getState().preferences.zoom`)).toBe(1);
		// With chops off, a chop shortcut on that key takes nothing, so the key zooms out.
		await page.evaluate(`${STORE}.savePreferences({ useChops: false, shortcuts: { palette: "Ctrl+I", "files-panel": "Ctrl+5", "chops-panel": "Ctrl+6" } })`);
		await page.until(`${STORE}.getState().preferences.useChops === false && ${STORE}.getState().preferences.shortcuts["chops-panel"] === "Ctrl+6"`, "chops were turned off");
		await pressAzerty("Digit6", "-");
		await page.until(`${STORE}.getState().preferences.zoom < 1`, "the key zoomed out");
		await page.evaluate(`${STORE}.savePreferences({ useChops: true, zoom: 1, shortcuts: { palette: "Ctrl+I", "files-panel": "Ctrl+5", "changes-panel": "Ctrl+Shift+7" } })`);
		await page.until(`${STORE}.getState().preferences.zoom === 1 && ${STORE}.getState().preferences.useChops`, "zoom and chops were put back");
	}, 30_000);

	test("from a focused terminal the keys as set are the app's and never reach the program; other Ctrl keys still do", async () => {
		const id = await page.evaluate<string>(`(async () => {
			const store = ${STORE};
			const worktree = store.getState().repositories[0].worktrees[0];
			store.select(worktree.id);
			store.showTab("workspace");
			const session = await store.openTerminal({ repository: store.getState().repositories[0].path, worktree: worktree.path, cols: 80, rows: 24 });
			return session?.id ?? store.getState().terminals.at(-1).id;
		})()`);
		const TEXTAREA = `document.querySelector('.terminal-screen[data-drop-session="${id}"] .xterm-helper-textarea')`;
		await page.until(`${TEXTAREA} !== null`, "the terminal showed");
		await page.evaluate(`(() => {
			window.sentToTerminal = [];
			const write = ${STORE}.writeTerminal;
			${STORE}.writeTerminal = (session, data) => (window.sentToTerminal.push(data), write.call(${STORE}, session, data));
		})()`);
		const focusTerminal = async () => {
			await page.evaluate(`${TEXTAREA}.focus()`);
			await page.until(`document.activeElement === ${TEXTAREA}`, "the terminal had the keyboard");
		};
		await focusTerminal();
		await page.press("I", "ctrl");
		await page.until(PALETTE_OPEN, "Ctrl+I opened the palette from the terminal");
		await page.press("Escape");
		await page.until(NO_DIALOG, "the palette closed");
		await focusTerminal();
		const shown = await page.evaluate<boolean>(FILES_SHOWN);
		await toggleFiles(shown);
		await focusTerminal();
		// Ctrl+E is no shortcut, so the program gets it, as the Ctrl+E byte.
		await page.press("E", "ctrl");
		await page.until(`${SENT}.includes("\\x05")`, "Ctrl+E reached the program");
		// Ctrl+I would reach the program as Tab, and Ctrl+5 as nothing it can read: neither was sent.
		expect(await page.evaluate<string>(SENT)).not.toContain("\t");
		expect(await page.evaluate<string>(SENT)).not.toContain("5");
	}, 30_000);

	test("from the text editor the keys as set are the app's, before the editor's own", async () => {
		await page.evaluate(`(() => {
			const feature = ${STORE}.getState().repositories[0].worktrees[1];
			${ENGINE}.setWorktreeFile(feature.path, "src/keys.ts", "const one = [1, 2, 3];\\n");
			${STORE}.openFile(feature.id, "src/keys.ts");
		})()`);
		await page.until(`document.querySelector(".cm-content") !== null`, "the editor showed");
		const SELECTION = `JSON.stringify(document.querySelector(".cm-content").cmTile.view.state.selection.main)`;
		await page.evaluate(`document.querySelector(".cm-content").focus()`);
		const before = await page.evaluate<string>(SELECTION);
		await page.press("I", "ctrl");
		await page.until(PALETTE_OPEN, "Ctrl+I opened the palette from the editor");
		// The editor's Ctrl+I would have selected the syntax around the caret.
		expect(await page.evaluate<string>(SELECTION)).toBe(before);
		await page.press("Escape");
		await page.until(NO_DIALOG, "the palette closed");
		await page.evaluate(`document.querySelector(".cm-content").focus()`);
		const shown = await page.evaluate<boolean>(FILES_SHOWN);
		await toggleFiles(shown);
		expect(await page.evaluate<string>(`document.querySelector(".cm-content").cmTile.view.state.doc.toString()`)).toBe("const one = [1, 2, 3];\n");
		await page.evaluate(`${STORE}.savePreferences({ shortcuts: {} })`);
	}, 30_000);
});
