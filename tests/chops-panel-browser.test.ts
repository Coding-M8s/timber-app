import { describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath } from "./support/browser";
import { STORE, PANEL_SHOWN, PANEL_HIDDEN, BUTTON, FOCUS_IN_PANEL, ACTIVE, ROW_NAMES, SET_VALUE, NAME_FIELD, TEXT_FIELD, SAVED_NAMES, openChopsPage } from "./support/chops-panel";

const TITLE = `document.querySelector("#chops-panel .chops-panel-title").textContent`;
const MORE = "#chops-panel .chop-form-more";
/** Whether the right end of an element is on top, not under the panel's rail. */
const OVER_RAIL = (selector: string) => `(() => {
	const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
	return document.elementFromPoint(box.right - 6, box.top + box.height / 2)?.closest(${JSON.stringify(selector)}) !== null;
})()`;
const BACK = '#chops-panel [aria-label="Back to the chops"]';

/**
 * The chops panel in a real browser, over the mock engine: the button, the
 * shortcut, where the keyboard goes, the "Use chops" switch, running a chop
 * from it, its search box, its keys, and making, editing, and deleting a chop
 * in it. Moving and starring chops is in chops-order-browser.test.ts, and a
 * chop's card in chops-card-browser.test.ts. The rest is tested without a window. Skipped where no browser is installed.
 */

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the chops panel in a real browser", () => {
	let page: BrowserPage;
	openChopsPage(opened => (page = opened));

	/** Show the panel by its shortcut, so it has the keyboard, as a click in it would give it. */
	async function openPanel() {
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
		await page.press("K", "ctrlShift");
		await page.until(`document.querySelector('#chops-panel [aria-label="Run Dev server"]') !== null`, "the panel listed the repository's chops");
	}

	test("the rail button shows the panel and keeps the keyboard; Close only hides it and gives the keyboard back to the rail", async () => {
		expect(await page.evaluate<string | null>(`document.querySelector(${JSON.stringify(BUTTON)}).getAttribute("aria-pressed")`)).toBe("false");
		await page.click(BUTTON);
		await page.until(PANEL_SHOWN, "the panel showed");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-chops");
		expect(await page.evaluate<string | null>(`document.querySelector(${JSON.stringify(BUTTON)}).getAttribute("aria-pressed")`)).toBe("true");
		// By keyboard: from the panel, Tab reaches New chop, then the Close button, and Enter hides it.
		await page.evaluate(`document.getElementById("chops-panel").focus()`);
		await page.press("Tab");
		expect(await page.evaluate<string>(ACTIVE)).toBe("New chop");
		await page.press("Tab");
		expect(await page.evaluate<string>(ACTIVE)).toBe("Hide the chops panel");
		await page.press("Enter");
		await page.until(PANEL_HIDDEN, "the panel hid");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-chops");
		expect(await page.evaluate<boolean>(`${STORE}.getState().layout.chopsOpen`)).toBe(false);
		// Hidden, not turned off: the button is still there.
		expect(await page.evaluate<boolean>(`${STORE}.getState().preferences.useChops`)).toBe(true);
	}, 30_000);

	test("the shortcut shows the panel from wherever the keyboard is, and hiding it gives the keyboard back there", async () => {
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		const before = await page.evaluate<string>(ACTIVE);
		await page.press("K", "ctrlShift");
		await page.until(PANEL_SHOWN, "the panel showed");
		await page.until(FOCUS_IN_PANEL, "the panel took the keyboard");
		await page.press("K", "ctrlShift");
		await page.until(PANEL_HIDDEN, "the panel hid");
		expect(await page.evaluate<string>(ACTIVE)).toBe(before);
	}, 30_000);

	test("hidden while the keyboard is elsewhere, the keyboard stays where it is", async () => {
		await page.press("K", "ctrlShift");
		await page.until(PANEL_SHOWN, "the panel showed");
		await page.until(FOCUS_IN_PANEL, "the panel took the keyboard");
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		const elsewhere = await page.evaluate<string>(ACTIVE);
		await page.press("K", "ctrlShift");
		await page.until(PANEL_HIDDEN, "the panel hid");
		expect(await page.evaluate<string>(ACTIVE)).toBe(elsewhere);
	}, 30_000);

	test("a panel shown by the store alone, as the saved layout shows it at start, takes nothing from the keyboard", async () => {
		await page.evaluate(`${STORE}.toggleChopsPanel()`);
		await page.until(PANEL_SHOWN, "the panel showed");
		expect(await page.evaluate<boolean>(FOCUS_IN_PANEL)).toBe(false);
	}, 30_000);

	test("its edge resizes it by keyboard, and the width is saved when the key is let go", async () => {
		await page.click(BUTTON);
		await page.until(PANEL_SHOWN, "the panel showed");
		await page.evaluate(`document.querySelector('[aria-label="Chops panel width"]').focus()`);
		const start = await page.evaluate<number>(`${STORE}.getState().layout.chopsWidth`);
		await page.press("ArrowLeft");
		expect(await page.evaluate<number>(`${STORE}.getState().layout.chopsWidth`)).toBe(start + 16);
		await page.press("End");
		await page.until(`${STORE}.getState().layout.chopsWidth === 560`, "the panel went to its widest");
		// The window is 1300 pixels wide, so the panel is drawn at a third of it, not at 560.
		const DRAWN = `Math.round(document.getElementById("chops-panel").getBoundingClientRect().width)`;
		const widest = await page.evaluate<number>(DRAWN);
		expect(widest).toBeLessThan(560);
		expect(widest).toBeGreaterThan(start);
		// A step from there narrows what is on screen at once, with no dead zone above the cap.
		await page.press("ArrowRight");
		expect(await page.evaluate<number>(`${STORE}.getState().layout.chopsWidth`)).toBe(widest - 16);
		await page.until(`${DRAWN} === ${widest - 16}`, "the drawn panel narrowed");
	}, 30_000);

	test("hidden after what had the keyboard is gone, the keyboard goes to the Chops rail button", async () => {
		await page.evaluate(`(() => { const field = document.createElement("button"); field.id = "chops-test-origin"; document.body.append(field); field.focus(); })()`);
		await page.press("K", "ctrlShift");
		await page.until(FOCUS_IN_PANEL, "the panel took the keyboard");
		await page.evaluate(`document.getElementById("chops-test-origin").remove()`);
		await page.press("K", "ctrlShift");
		await page.until(PANEL_HIDDEN, "the panel hid");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-chops");
	}, 30_000);

	test("the shortcut does nothing while a dialog is open, and leaves the key to the page", async () => {
		await page.evaluate(`${STORE}.openPalette()`);
		await page.until(`${STORE}.getState().dialog !== null`, "the palette opened");
		await page.evaluate(`window.chopsKeyTaken = null; window.addEventListener("keydown", event => { if (event.key === "K") window.chopsKeyTaken = event.defaultPrevented; })`);
		await page.press("K", "ctrlShift");
		expect(await page.evaluate<boolean | null>("window.chopsKeyTaken")).toBe(false);
		expect(await page.evaluate<boolean>(`${STORE}.getState().layout.chopsOpen`)).toBe(false);
	}, 30_000);

	test("Use chops off in Settings removes the button, the panel, and the shortcut, and keeps the saved chops", async () => {
		await page.evaluate(`${STORE}.savePreferences({ chops: [{ name: "Test", kind: "command", text: "bun test", description: "", agent: null, repository: null, sound: null }] })`);
		await page.press("K", "ctrlShift");
		await page.until(PANEL_SHOWN, "the panel showed");
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "chops" })`);
		await page.until(`document.querySelector('.settings-dialog .settings-panel:not([hidden]) input[role="switch"]') !== null`, "Settings showed the Chops section");
		expect(await page.evaluate<boolean>(`document.querySelector('.settings-dialog .settings-panel:not([hidden]) input[role="switch"]').checked`)).toBe(true);
		await page.click(`.settings-dialog .settings-panel:not([hidden]) input[role="switch"]`);
		await page.click(`.settings-dialog button[type="submit"][aria-disabled="false"]`);
		await page.until(`${STORE}.getState().preferences.useChops === false`, "Use chops was saved off");
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.until(`${STORE}.getState().dialog === null`, "Settings closed");
		expect(await page.evaluate<boolean>(PANEL_HIDDEN)).toBe(true);
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(BUTTON)}) === null`)).toBe(true);
		await page.evaluate(`window.chopsKeyTaken = null; window.addEventListener("keydown", event => { if (event.key === "K") window.chopsKeyTaken = event.defaultPrevented; })`);
		await page.press("K", "ctrlShift");
		expect(await page.evaluate<boolean | null>("window.chopsKeyTaken")).toBe(false);
		expect(await page.evaluate<boolean>(PANEL_HIDDEN)).toBe(true);
		expect(await page.evaluate<string[]>(`${STORE}.getState().preferences.chops.map(chop => chop.name)`)).toEqual(["Test"]);
		// On again: the button, and the panel as it was left, come back.
		await page.evaluate(`${STORE}.savePreferences({ useChops: true })`);
		await page.until(`document.querySelector(${JSON.stringify(BUTTON)}) !== null`, "the button came back");
		expect(await page.evaluate<boolean>(PANEL_SHOWN)).toBe(true);
	}, 30_000);

	/** Enough chops of the person's for the search box, Hello first; three more are the sample file's. */
	const MANY = [{ name: "Hello", text: "pwd" }, ...Array.from({ length: 6 }, (_, index) => ({ name: `Mine ${index + 1}`, text: `echo ${index + 1}` }))]
		.map(chop => ({ ...chop, kind: "command", description: "", agent: null, repository: null, sound: null }));

	test("Run starts a personal chop in the selected worktree and keeps the keyboard in the panel; the search box and its kinds narrow the list", async () => {
		await page.evaluate(`${STORE}.savePreferences({ chops: ${JSON.stringify(MANY)} })`);
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
		await page.click(BUTTON);
		await page.until(`document.querySelector('#chops-panel [aria-label="Run Hello"]') !== null`, "the panel listed Hello");
		const NONE = `document.querySelector("#chops-panel .chops-panel-none h3")?.textContent`;
		expect(await page.evaluate<string>(`document.querySelector('#chops-panel input[type="search"]').placeholder`)).toBe("Search 10 chops");
		// The search matches text as well as names, and says so when nothing matches.
		await page.click(`#chops-panel input[type="search"]`);
		await page.type("dev:web");
		await page.until(`${ROW_NAMES} === "Dev server"`, "the search narrowed the list");
		await page.type(" and more");
		await page.until(`${NONE} === "No chop matches"`, "the panel said nothing matches");
		await page.press("Escape");
		await page.until(`document.querySelectorAll("#chops-panel .chops-panel-item").length === 10`, "Escape cleared the search");
		// Each button shows only its kind, and shows both again when it is pressed again.
		await page.click('#chops-panel [data-chop-kind="prompt"]');
		await page.until(`${ROW_NAMES} === "Review the diff"`, "only the prompt showed");
		expect(await page.evaluate<string | null>(`document.querySelector('#chops-panel [data-chop-kind="prompt"]').getAttribute("aria-pressed")`)).toBe("true");
		expect(await page.evaluate<string>(`document.querySelector('#chops-panel [data-chop-kind="command"]').title`)).toBe("Only commands (9)");
		await page.click('#chops-panel [data-chop-kind="command"]');
		await page.until(`document.querySelectorAll("#chops-panel .chops-panel-item").length === 9`, "only the commands showed");
		await page.click('#chops-panel [data-chop-kind="command"]');
		await page.until(`document.querySelectorAll("#chops-panel .chops-panel-item").length === 10`, "both kinds showed again");
		await page.click(`#chops-panel [aria-label="Run Hello"]`);
		await page.until(`${STORE}.getState().terminals.some(session => session.name === "Hello" && session.state.kind === "running")`, "Hello started");
		expect(await page.evaluate<boolean>(`${STORE}.getState().terminals.find(session => session.name === "Hello").worktree === ${STORE}.getState().repositories[0].worktrees[1].id`)).toBe(true);
		expect(await page.evaluate<boolean>(FOCUS_IN_PANEL)).toBe(true);
	}, 30_000);

	test("with more than seven chops the shortcut gives the keyboard to the search box; with fewer there is none, and the first chop gets it", async () => {
		await openPanel();
		await page.until(`document.activeElement?.dataset.chopMain === "Test"`, "the first chop took the keyboard");
		expect(await page.evaluate<boolean>(`document.querySelector('#chops-panel input[type="search"]') === null`)).toBe(true);
		await page.press("K", "ctrlShift");
		await page.until(PANEL_HIDDEN, "the panel hid");
		await page.evaluate(`${STORE}.savePreferences({ chops: ${JSON.stringify(MANY)} })`);
		await page.until(`${STORE}.getState().chops?.list?.chops?.length === 10`, "the chops were read again");
		await openPanel();
		await page.until(`document.activeElement?.matches('#chops-panel input[type="search"]') === true`, "the search box took the keyboard");
	}, 30_000);

	test("with up to three chops a New chop row ends the list, and opens the form", async () => {
		await openPanel();
		await page.click("#chops-panel .chops-panel-new-row");
		await page.until(`document.activeElement?.matches(${JSON.stringify(NAME_FIELD)}) === true`, "the form's name took the keyboard");
		await page.press("Escape");
		await page.until(`document.querySelector("#chops-panel .chop-editor") === null`, "Escape cancelled the form");
		await page.evaluate(`${STORE}.savePreferences({ chops: ${JSON.stringify(MANY.slice(0, 1))} })`);
		await page.until(`${ROW_NAMES} === "Hello,Test,Dev server,Review the diff"`, "four chops were listed");
		expect(await page.evaluate<number>(`document.querySelectorAll("#chops-panel .chops-panel-new-row").length`)).toBe(0);
	}, 30_000);

	test("the arrows, Home, and End move the keyboard between the chops, which are one tab stop, and Enter runs one", async () => {
		await page.evaluate(`${STORE}.savePreferences({ chops: ${JSON.stringify(MANY.slice(0, 1))} })`);
		await openPanel();
		const ON = `document.activeElement?.dataset.chopMain`;
		await page.until(`${ON} === "Hello"`, "the first chop took the keyboard");
		await page.press("ArrowDown");
		expect(await page.evaluate<string>(ON)).toBe("Test");
		await page.press("End");
		expect(await page.evaluate<string>(ON)).toBe("Review the diff");
		await page.press("ArrowDown");
		expect(await page.evaluate<string>(ON)).toBe("Review the diff");
		await page.press("Home");
		expect(await page.evaluate<string>(ON)).toBe("Hello");
		expect(await page.evaluate<number>(`document.querySelectorAll('#chops-panel [data-chop-main][tabindex="0"]').length`)).toBe(1);
		// Tab goes to the row's own buttons.
		await page.press("Tab");
		expect(await page.evaluate<string>(`document.activeElement.getAttribute("aria-label")`)).toBe("Actions for Hello");
		await page.press("Tab");
		expect(await page.evaluate<string>(`document.activeElement.getAttribute("aria-label")`)).toBe("Run Hello");
		await page.evaluate(`document.querySelector('#chops-panel [data-chop-main="Hello"]').focus()`);
		await page.press("Enter");
		await page.until(`${STORE}.getState().terminals.some(session => session.name === "Hello")`, "Enter ran Hello");
	}, 30_000);

	test("a chop from .timber/chops.json asks before its first run, from the panel too", async () => {
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
		await page.click(BUTTON);
		await page.until(`document.querySelector('#chops-panel [aria-label="Run Dev server"]') !== null`, "the panel listed Dev server");
		await page.click(`#chops-panel [aria-label="Run Dev server"]`);
		await page.until(`${STORE}.getState().dialog?.kind === "approve-chop"`, "the approval was asked");
		expect(await page.evaluate<number>(`${STORE}.getState().terminals.length`)).toBe(0);
	}, 30_000);

	test("\"All chops\" in an empty session pane shows the panel, and never hides it: shown, the panel takes the keyboard; on the files, it switches to the chops", async () => {
		const ALL = `.empty-actions[aria-label="Chops"] button[title="Show the chops panel, with every chop of this repository"]`;
		await page.evaluate(`${STORE}.savePreferences({ chops: [{ name: "Hello", kind: "command", text: "pwd", description: "", agent: null, repository: null, sound: null }] })`);
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
		await page.until(`document.querySelector(${JSON.stringify(ALL)}) !== null`, "the empty pane offered All chops");
		expect(await page.evaluate<number>(`document.querySelectorAll('.empty-actions[aria-label="Chops"] button').length`)).toBe(4);
		await page.click(ALL);
		await page.until(PANEL_SHOWN, "the panel showed");
		await page.until(FOCUS_IN_PANEL, "the panel took the keyboard");
		// Clicked again with the panel shown, it stays and takes the keyboard back.
		await page.evaluate(`document.querySelector(${JSON.stringify(ALL)}).focus()`);
		await page.click(ALL);
		await page.until(FOCUS_IN_PANEL, "the panel took the keyboard again");
		expect(await page.evaluate<boolean>(PANEL_SHOWN)).toBe(true);
		// On the files, it switches the panel to the chops.
		await page.evaluate(`${STORE}.switchSidePanel("files")`);
		await page.until(`document.getElementById("chops-panel")?.dataset.view === "files"`, "the panel showed the files");
		await page.click(ALL);
		await page.until(`document.getElementById("chops-panel")?.dataset.view === "chops"`, "the panel switched to the chops");
		expect(await page.evaluate<boolean>(`${STORE}.getState().layout.chopsOpen`)).toBe(true);
		// Shown already and asked again from the pane, hiding it gives the keyboard back to "All chops".
		await page.evaluate(`document.querySelector(${JSON.stringify(ALL)}).focus()`);
		await page.click(ALL);
		await page.until(FOCUS_IN_PANEL, "the panel took the keyboard");
		await page.press("K", "ctrlShift");
		await page.until(PANEL_HIDDEN, "the panel hid");
		expect(await page.evaluate<boolean>(`document.activeElement === document.querySelector(${JSON.stringify(ALL)})`)).toBe(true);
	}, 30_000);

	test("a click on a blocked Run does nothing: no session and no dialog", async () => {
		await page.evaluate(`${STORE}.savePreferences({ chops: [{ name: "Hello", kind: "command", text: "pwd", description: "", agent: null, repository: null, sound: null }] })`);
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
		await page.click(BUTTON);
		await page.until(`document.querySelector('#chops-panel [aria-label="Run Hello"]') !== null`, "the panel listed Hello");
		// Removing the worktree blocks a run, as the palette's rule says.
		await page.evaluate(`(() => { const state = ${STORE}.getState(); const worktree = state.repositories[0].worktrees[1]; state.removals = [{ repository: state.repositories[0].path, worktree, toast: "", status: { kind: "running" } }]; ${STORE}.showTab("pull-request"); })()`);
		await page.until(`document.querySelector('#chops-panel [aria-label="Run Hello"]').getAttribute("aria-disabled") === "true"`, "Run was blocked");
		await page.click(`#chops-panel [aria-label="Run Hello"]`);
		await Bun.sleep(200);
		expect(await page.evaluate<number>(`${STORE}.getState().terminals.length`)).toBe(0);
		expect(await page.evaluate<boolean>(`${STORE}.getState().dialog === null`)).toBe(true);
		expect(await page.evaluate<string>(`${STORE}.getState().tab`)).toBe("pull-request");
	}, 30_000);

	test("New chop makes one; a second Enter saves once; the keyboard goes to its Run", async () => {
		await openPanel();
		await page.click(`#chops-panel [aria-label="New chop"]`);
		await page.until(`document.activeElement?.matches(${JSON.stringify(NAME_FIELD)}) === true`, "the form's name took the keyboard");
		await page.type("Lint");
		await page.evaluate(SET_VALUE(TEXT_FIELD, "bun run lint"));
		await page.evaluate(`document.querySelector(${JSON.stringify(NAME_FIELD)}).focus()`);
		await page.evaluate(`window.chopSaves = 0; const save = ${STORE}.savePreferences; ${STORE}.savePreferences = change => { if (change.chops) window.chopSaves += 1; return save(change); }`);
		await page.press("Enter");
		await page.press("Enter");
		// Here the save is done before the second Enter, which so runs Lint: its button says Show then (issue 1455).
		await page.until(`document.querySelector('#chops-panel [data-chop-run="Lint"]') !== null`, "Lint was listed");
		await page.until(`document.activeElement?.dataset.chopRun === "Lint"`, "the keyboard went to Lint's Run");
		expect(await page.evaluate<number>("window.chopSaves")).toBe(1);
		expect(await page.evaluate<unknown>(`${STORE}.getState().preferences.chops`)).toEqual([{ name: "Lint", kind: "command", text: "bun run lint", description: "", agent: null, repository: "/work/timber", sound: null }]);
		expect(await page.evaluate<string>(`document.querySelector('#chops-panel [data-chop-run="Lint"]').closest("[data-chop-row]").dataset.chopRow`)).toBe("Lint");
	}, 30_000);

	test("a form half typed survives hiding and showing the panel; Escape cancels it", async () => {
		await openPanel();
		await page.click(`#chops-panel [aria-label="New chop"]`);
		await page.until(`document.activeElement?.matches(${JSON.stringify(NAME_FIELD)}) === true`, "the form opened");
		await page.type("Half");
		await page.press("K", "ctrlShift");
		await page.until(PANEL_HIDDEN, "the panel hid");
		await page.press("K", "ctrlShift");
		await page.until(PANEL_SHOWN, "the panel showed");
		expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(NAME_FIELD)}).value`)).toBe("Half");
		await page.evaluate(`document.querySelector(${JSON.stringify(NAME_FIELD)}).focus()`);
		await page.press("Escape");
		await page.until(`document.querySelector("#chops-panel .chop-editor") === null`, "Escape cancelled the form");
		expect(await page.evaluate<string[]>(SAVED_NAMES)).toEqual([]);
	}, 30_000);

	test("a double click edits your chop, and Settings shows the change", async () => {
		await page.evaluate(`${STORE}.savePreferences({ chops: [{ name: "Hello", kind: "command", text: "pwd", description: "", agent: null, repository: null, sound: null }] })`);
		await openPanel();
		const name = await page.evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector('#chops-panel [aria-label="Run Hello"]').closest("li").querySelector(".chop-row-name").getBoundingClientRect(); return { x: box.left + 4, y: box.top + box.height / 2 }; })()`);
		await page.evaluate(`document.querySelector('#chops-panel [aria-label="Run Hello"]').closest("li").querySelector(".chop-row").dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: ${name.x}, clientY: ${name.y} }))`);
		await page.until(`document.querySelector("#chops-panel .chop-editor") !== null`, "the form opened");
		expect(await page.evaluate<number>(`document.querySelectorAll("#chops-panel .chops-panel-item").length`)).toBe(0);
		expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(NAME_FIELD)}).value`)).toBe("Hello");
		await page.evaluate(SET_VALUE(TEXT_FIELD, "pwd -P"));
		await page.click(`#chops-panel .chop-editor button[type="submit"]`);
		await page.until(`${STORE}.getState().preferences.chops[0]?.text === "pwd -P"`, "the change was saved");
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "chops" })`);
		await page.until(`[...document.querySelectorAll(".settings-dialog textarea")].some(field => field.value === "pwd -P")`, "Settings showed the change");
	}, 30_000);

	test("Shift+F10 opens a row's menu; Delete removes the chop at once, and Undo in the toast brings it back with the keyboard on it", async () => {
		await page.evaluate(`${STORE}.savePreferences({ chops: ${JSON.stringify(MANY.slice(0, 3))}, chopOrder: { "/work/timber": { favorites: [], rest: ${JSON.stringify(MANY.slice(0, 3).map(chop => chop.name))} } } })`);
		await openPanel();
		const [first, name, third] = MANY.slice(0, 3).map(chop => chop.name);
		const before = await page.evaluate<string>(ROW_NAMES);
		await page.evaluate(`document.querySelector('#chops-panel [aria-label="Run ${name}"]').focus()`);
		await page.press("F10", "shift");
		await page.until(`document.querySelector('[role="menu"][aria-label="Actions for ${name}"]') !== null`, "the menu opened");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map(item => item.textContent)`)).toEqual(["Add to Favorites", "Copy command", "Edit", "Delete"]);
		expect(await page.evaluate<boolean>(OVER_RAIL('[role="menu"]'))).toBe(true);
		await page.press("End");
		await page.press("Enter");
		await page.until(`document.querySelector('#chops-panel [aria-label="Run ${name}"]') === null`, "it left the list");
		expect(await page.evaluate<string[]>(SAVED_NAMES)).toEqual([first!, third!]);
		await page.until(`document.activeElement?.dataset.chopMain === ${JSON.stringify(third)}`, "the keyboard went to the next chop");
		expect(await page.evaluate<string>(`document.querySelector(".toast .toast-text").textContent`)).toBe(`Deleted ${name}.`);
		expect(await page.evaluate<boolean>(OVER_RAIL(".toast"))).toBe(true);
		await page.click(".toast .toast-action");
		await page.until(`${ROW_NAMES} === ${JSON.stringify(before)}`, "it came back in its place");
		await page.until(`document.activeElement?.dataset.chopMain === ${JSON.stringify(name)}`, "the keyboard went to it");
	}, 30_000);

	test("Undo brings a starred chop back as a tile in its slot, with its sound", async () => {
		const mine = MANY.slice(0, 5).map((chop, index) => index === 1 ? { ...chop, sound: { kind: "bundled", name: "chime" } } : chop);
		const [first, name, third] = mine.map(chop => chop.name);
		await page.evaluate(`${STORE}.savePreferences({ chops: ${JSON.stringify(mine)}, chopOrder: { "/work/timber": { favorites: ${JSON.stringify([first, name, third])}, rest: [] } } })`);
		await openPanel();
		const saved = `JSON.stringify([${STORE}.getState().preferences.chops, ${STORE}.getState().preferences.chopOrder["/work/timber"].favorites])`;
		const TILES = `[...document.querySelectorAll("#chops-panel .chop-tile")].map(tile => tile.closest("[data-chop-row]")?.dataset.chopRow ?? tile.dataset.chopMain).join()`;
		await page.until(`${TILES} === ${JSON.stringify([first, name, third].join())}`, "three tiles showed");
		const before = await page.evaluate<string>(saved);
		expect(before).toContain('"sound":{');
		await page.evaluate(`document.querySelector('#chops-panel [data-chop-main="${name}"]').focus()`);
		await page.press("F10", "shift");
		await page.until(`document.querySelector('[role="menu"]') !== null`, "the menu opened");
		await page.press("End");
		await page.press("Enter");
		await page.until(`${TILES} === ${JSON.stringify([first, third].join())}`, "the tile left");
		await page.click(".toast .toast-action");
		await page.until(`${TILES} === ${JSON.stringify([first, name, third].join())}`, "the tile is back in its slot");
		expect(await page.evaluate<string>(saved)).toBe(before);
	}, 30_000);

	test("a delete that cannot be saved keeps the chop and says why", async () => {
		await page.evaluate(`${STORE}.savePreferences({ chops: ${JSON.stringify(MANY.slice(0, 1))} })`);
		await openPanel();
		await page.evaluate(`window.timberTestEngine.failPreferenceSaves("The disk is full.")`);
		await page.click(`#chops-panel [aria-label="Actions for Hello"]`);
		await page.until(`document.querySelector('[role="menu"]') !== null`, "the menu opened");
		await page.press("End");
		await page.press("Enter");
		await page.until(`document.querySelector(".toast.problem .toast-text")?.textContent === "Hello was not deleted: The disk is full."`, "a toast said why");
		expect(await page.evaluate<number>(`document.querySelectorAll(".toast .toast-action").length`)).toBe(0);
		expect(await page.evaluate<boolean>(`document.querySelector('#chops-panel [aria-label="Run Hello"]') !== null`)).toBe(true);
	}, 30_000);

	test("the form takes the list's place, and going back returns to the same place in the list with the keyboard on the chop", async () => {
		const many = Array.from({ length: 12 }, (_, index) => ({ ...MANY[0], name: `${String.fromCharCode(65 + index)}${index}` }));
		await page.evaluate(`${STORE}.savePreferences({ chops: ${JSON.stringify(many)} })`);
		await openPanel();
		await page.resize(1300, 360);
		try {
			const body = `document.querySelector("#chops-panel .chops-panel-body")`;
			const STILL = "document.scrollingElement.scrollHeight === window.innerHeight";
			await page.evaluate(`document.querySelector('#chops-panel [data-chop-main="L11"]').focus()`);
			const top = await page.evaluate<number>(`${body}.scrollTop`);
			expect(top).toBeGreaterThan(0);
			for (const back of ["button", "Cancel", "Escape"]) {
				await page.evaluate(`document.querySelector('#chops-panel [data-chop-main="L11"]').dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
				await page.until(`document.activeElement?.matches(${JSON.stringify(NAME_FIELD)}) === true`, "the form took the keyboard");
				expect(await page.evaluate<string>(TITLE)).toBe("Edit chop");
				expect(await page.evaluate<number>(`${body}.scrollTop`)).toBe(0);
				expect(await page.evaluate<number>(`document.querySelectorAll('#chops-panel .chops-panel-item, #chops-panel input[type="search"], #chops-panel .chops-panel-footer').length`)).toBe(0);
				await page.evaluate(`document.querySelector(${JSON.stringify(MORE)}).open = true`);
				await page.until(`${body}.scrollHeight > ${body}.clientHeight`, "the form is longer than the panel");
				expect(await page.evaluate<boolean>(STILL)).toBe(true);
				if (back === "button") await page.click(BACK);
				else if (back === "Escape") await page.press("Escape");
				else await page.evaluate(`document.querySelector("#chops-panel .chop-editor-actions .quiet").click()`);
				await page.until(`document.activeElement?.closest('[data-chop-row="L11"]') !== null`, `${back} gave the keyboard back to the chop`);
				expect(await page.evaluate<number>(`${body}.scrollTop`)).toBe(top);
			}
		} finally {
			await page.resize(1300, 900);
		}
	}, 30_000);

	test("More options starts closed or open by what is in it, and stays as it was left while typing and while the panel is hidden", async () => {
		await page.evaluate(`${STORE}.savePreferences({ chops: ${JSON.stringify([MANY[0], { ...MANY[1], description: "Says it" }])} })`);
		await openPanel();
		const isOpen = `document.querySelector(${JSON.stringify(MORE)}).open`;
		const edit = async (name: string) => {
			await page.evaluate(`document.querySelector('#chops-panel [data-chop-main=${JSON.stringify(name)}]').dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
			await page.until(`document.querySelector(${JSON.stringify(NAME_FIELD)})?.value === ${JSON.stringify(name)}`, "the form opened");
		};
		await edit(MANY[1]!.name);
		expect(await page.evaluate<boolean>(isOpen)).toBe(true);
		await page.evaluate(SET_VALUE(`${MORE} input`, ""));
		await Bun.sleep(100);
		expect(await page.evaluate<boolean>(isOpen)).toBe(true);
		await page.press("Escape");
		await page.until(`document.querySelector(".chop-editor") === null`, "the form closed");
		await edit(MANY[0]!.name);
		expect(await page.evaluate<boolean>(isOpen)).toBe(false);
		await page.click(`${MORE} > summary`);
		await page.until(isOpen, "a click opened it");
		// The browser tells the page at its next frame.
		await page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))");
		await page.press("K", "ctrlShift");
		await page.until(PANEL_HIDDEN, "the panel hid");
		await page.press("K", "ctrlShift");
		await page.until(`document.activeElement?.matches(${JSON.stringify(NAME_FIELD)}) === true`, "the form is back with the keyboard");
		expect(await page.evaluate<boolean>(isOpen)).toBe(true);
	}, 30_000);

	test("a form half typed survives selecting another repository, names its own, and saves there", async () => {
		await openPanel();
		await page.click(`#chops-panel [aria-label="New chop"]`);
		await page.until(`document.activeElement?.matches(${JSON.stringify(NAME_FIELD)}) === true`, "the form opened");
		await page.type("Half");
		await page.evaluate(SET_VALUE(TEXT_FIELD, "true"));
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[1].worktrees[0].id)`);
		await page.until(`document.querySelector("#chops-panel .side-panel-context")?.textContent === "timber"`, "the form says whose it is");
		expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(NAME_FIELD)}).value`)).toBe("Half");
		await page.click(`#chops-panel .chop-editor button[type="submit"]`);
		await page.until(`${STORE}.getState().preferences.chops[0]?.repository === "/work/timber"`, "it was saved for the repository it was opened for");
	}, 30_000);

	test("a chop from .timber/chops.json is only shown: its menu has View, and the view has no field to change but its sound", async () => {
		await openPanel();
		await page.evaluate(`document.querySelector('#chops-panel [aria-label="Run Dev server"]').focus()`);
		await page.press("F10", "shift");
		await page.until(`document.querySelector('[role="menu"][aria-label="Actions for Dev server"]') !== null`, "the menu opened");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map(item => item.textContent)`)).toEqual(["Add to Favorites", "Copy command", "View"]);
		await page.press("End");
		await page.press("Enter");
		await page.until(`document.querySelector("#chops-panel .chop-editor") !== null`, "the chop was shown");
		await page.until(`document.activeElement?.getAttribute("aria-label") === "Back to the chops"`, "the view opened with the keyboard on the way back");
		expect(await page.evaluate<string>(TITLE)).toBe("View chop");
		// Nothing of the file can change: the one field is its sound, kept in the app's settings.
		expect(await page.evaluate<number>(`[...document.querySelectorAll("#chops-panel .chop-editor input, #chops-panel .chop-editor textarea")].filter(field => !field.readOnly).length`)).toBe(0);
		await page.evaluate(`document.querySelector(${JSON.stringify(MORE)}).open = true`);
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll("#chops-panel .chop-editor select")].map(select => document.querySelector('label[for="' + select.id + '"]')?.textContent ?? "")`)).toEqual(["Sound"]);
		// Picking a sound saves it at once in the app's settings, and the list is read again with it.
		await page.evaluate(`(() => { const select = document.querySelector("#chops-panel .chop-editor select"); select.value = "bundled:ping"; select.dispatchEvent(new Event("change", { bubbles: true })); })()`);
		await page.until(`JSON.stringify(${STORE}.getState().preferences.fileChopSounds["/work/timber"]) === JSON.stringify([{ name: "Dev server", sound: { kind: "bundled", name: "ping" } }])`, "the sound was saved");
		await page.until(`${STORE}.getState().chops?.list?.chops?.find(chop => chop.name === "Dev server")?.sound?.name === "ping" && document.querySelector("#chops-panel .chop-editor select")?.disabled === false`, "the list has the sound, and the picker takes changes again");
		// None takes it away.
		await page.evaluate(`(() => { const select = document.querySelector("#chops-panel .chop-editor select"); select.value = "none"; select.dispatchEvent(new Event("change", { bubbles: true })); })()`);
		await page.until(`${STORE}.getState().preferences.fileChopSounds["/work/timber"] === undefined && ${STORE}.getState().chops?.list?.chops?.find(chop => chop.name === "Dev server")?.sound === null`, "None took the sound away");
		await page.evaluate(`(() => { const select = document.querySelector("#chops-panel .chop-editor select"); select.value = "bundled:knock"; select.dispatchEvent(new Event("change", { bubbles: true })); })()`);
		await page.until(`${STORE}.getState().chops?.list?.chops?.find(chop => chop.name === "Dev server")?.sound?.name === "knock"`, "the sound was saved again");
		await page.evaluate(`[...document.querySelectorAll("#chops-panel .chop-editor button")].find(button => button.textContent === "Close").focus()`);
		await page.until(`document.activeElement?.textContent === "Close"`, "the keyboard is on Close");
		await page.press("Enter");
		await page.until(`document.querySelector("#chops-panel .chop-editor") === null`, "Close put it away");
		await page.click('#chops-panel [data-chop-main="Dev server"]');
		await page.until(`[...document.querySelectorAll(".chop-card dd")].at(-1)?.textContent === "Knock"`, "the card shows the sound");
		await page.evaluate(`${STORE}.savePreferences({ fileChopSounds: {} })`);
	}, 30_000);

	test("Escape drops what was typed and gives the keyboard back to the row's actions", async () => {
		await page.evaluate(`${STORE}.savePreferences({ chops: [{ name: "Hello", kind: "command", text: "pwd", description: "", agent: null, repository: null, sound: null }] })`);
		await openPanel();
		await page.click(`#chops-panel [aria-label="Actions for Hello"]`);
		await page.until(`document.querySelector('[role="menu"]')?.contains(document.activeElement) === true`, "the menu opened");
		await page.evaluate(`[...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent === "Edit").focus()`);
		await page.press("Enter");
		await page.until(`document.activeElement?.matches(${JSON.stringify(NAME_FIELD)}) === true`, "the edit form took the keyboard");
		await page.type(" there");
		await page.press("Escape");
		await page.until(`document.activeElement?.getAttribute("aria-label") === "Actions for Hello"`, "the keyboard went back to the row");
		expect(await page.evaluate<string[]>(SAVED_NAMES)).toEqual(["Hello"]);
	}, 30_000);

	test("a row is one line, with its menu and Run only while it has the pointer or the keyboard; Copy prompt puts its text on the clipboard and says so", async () => {
		await openPanel();
		const ROW = `document.querySelector('[data-chop-row="Review the diff"]')`;
		const SHOWN = `getComputedStyle(${ROW}.querySelector(".chop-row-actions")).opacity`;
		await page.evaluate(`document.activeElement.blur()`);
		await page.pointAt({ x: 5, y: 450 });
		await page.until(`${SHOWN} === "0"`, "the row's buttons hid");
		expect(await page.evaluate<number>(`${ROW}.getBoundingClientRect().height`)).toBe(32);
		await page.hover('[data-chop-main="Review the diff"]');
		await page.until(`${SHOWN} === "1"`, "they showed with the pointer");
		expect(await page.evaluate<number>(`${ROW}.getBoundingClientRect().height`)).toBe(32);
		await page.pointAt({ x: 5, y: 450 });
		await page.until(`${SHOWN} === "0"`, "they hid again");
		await page.press("K", "ctrlShift");
		await page.until(PANEL_HIDDEN, "the panel hid");
		await page.press("K", "ctrlShift");
		await page.until(FOCUS_IN_PANEL, "the first chop took the keyboard");
		await page.press("End");
		await page.until(`${SHOWN} === "1"`, "they showed with the keyboard");
		await page.press("Tab");
		await page.press("Enter");
		await page.until(`document.querySelector('[role="menu"][aria-label="Actions for Review the diff"]') !== null`, "the menu opened");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map(item => item.textContent)`)).toEqual(["Add to Favorites", "Copy prompt", "View"]);
		await page.evaluate(`[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find(item => item.textContent === "Copy prompt").click()`);
		await page.until(`window.timberTestEngine.readClipboard().then(text => text?.startsWith("Review the changes on this branch") === true)`, "the prompt was copied");
		await page.until(`${STORE}.getState().toasts.some(toast => toast.text === "Copied Review the diff.")`, "the app said it was copied");
	}, 30_000);

	test("a failed save keeps the form and says why", async () => {
		await page.evaluate(`${STORE}.savePreferences({ chops: [{ name: "Hello", kind: "command", text: "pwd", description: "", agent: null, repository: null, sound: null }] })`);
		await openPanel();
		await page.evaluate(`document.querySelector('#chops-panel [aria-label="Run Hello"]').closest("li").querySelector(".chop-row").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
		await page.until(`document.activeElement?.matches(${JSON.stringify(NAME_FIELD)}) === true`, "the edit form opened");
		await page.evaluate(SET_VALUE(TEXT_FIELD, "pwd -L"));
		await page.evaluate(`window.timberTestEngine.failPreferenceSaves("The disk is full.")`);
		await page.click(`#chops-panel .chop-editor button[type="submit"]`);
		await page.until(`document.querySelector('#chops-panel .chop-editor [role="alert"]')?.textContent === "Not saved: The disk is full."`, "the failure was shown");
		expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(TEXT_FIELD)}).value`)).toBe("pwd -L");
		expect(await page.evaluate<string>(`${STORE}.getState().preferences.chops[0].text`)).toBe("pwd");
	}, 30_000);
});
