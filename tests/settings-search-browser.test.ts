import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SETTINGS_SECTION_LABELS } from "../src/mainview/shell";
import { SETTINGS_SEARCH_ITEMS } from "../src/mainview/settings-search-format";
import { SETTINGS_SECTIONS } from "../src/mainview/store/state";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The search at the top of the Settings list (issue 660), in a real
 * browser over the mock engine: Ctrl+F, typing, the results with their
 * places, picking one, which shows its section and gives its setting the
 * keyboard, Escape, no match, and saving. It also checks that the list of
 * what the search finds matches what each section shows, both ways.
 * Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const SEARCH = `document.querySelector(".settings-search-input")`;
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const OPTIONS = `[...document.querySelectorAll('.settings-search-results [role="option"]')]`;
const ROWS = `${OPTIONS}.map(option => option.querySelector(".settings-search-label").textContent + " | " + (option.querySelector(".settings-search-place")?.textContent ?? ""))`;
const SELECTED = `document.querySelector(".settings-nav-item.selected")?.textContent`;
/** The control the label with this text gives the keyboard to, in the shown section. */
const controlFor = (label: string) => `[...${PANEL}.querySelectorAll("label")].find(label => label.textContent.trim() === ${JSON.stringify(label)})?.control`;
/** Whether an element is within the shown section's scrolling box. */
const inView = (element: string) => `(() => {
	const box = ${PANEL}.getBoundingClientRect();
	const at = ${element}.getBoundingClientRect();
	return at.top >= box.top - 1 && at.bottom <= box.bottom + 1;
})()`;
const typeSearch = (text: string) => `(() => {
	const input = ${SEARCH};
	Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(text)});
	input.dispatchEvent(new Event("input", { bubbles: true }));
})()`;

/**
 * Labels the list names that the mock's sections do not show as they open,
 * each shown only in another state, by section. Picking one shows its group.
 */
const SHOWN_ELSEWHEN: Partial<Record<string, readonly string[]>> = {
	// With "Use" set to follow the system; the mock's theme is fixed.
	theme: ["When the system is light", "When the system is dark"],
	// With a custom editor chosen.
	editor: ["Command", "Preview"],
	// While phones may connect.
	phone: ["Pair a phone"],
	// With "Which Timber" set to a path.
	executable: ["Path"],
	// Each with another mode or tracker chosen, or a login saved.
	machine: ["Command", "Argument", "Setup script", "Pre-done script", "File or pattern", "Site address", "Cloud ID", "Current sprint from", "Board ID", "Sprint JQL", "Jira project", "Remove the saved Jira login", "Remove the saved Linear key", "Change the tracked file with the next save"],
	// With an OpenCode row saved; the mock's agents have none.
	agents: ["OpenCode API key for plan limits"],
	repository: ["Start it by itself when opening a workspace", "Wait for setup scripts first", "File or pattern", "Sprint JQL", "Remove the saved Linear key"],
};

/**
 * What the mock's sections show that the search need not find: names from
 * the person's own data (repositories, agents' cards), the command a Save
 * runs, and words that only lead to another field.
 */
// "Orchestrator" and "You" are the two boxes of one choice, "Who answers workers' questions".
const NOT_SEARCHED = new Set(["Orchestrator", "You", "timber", "api-server", "Save runs", "Presets", "The app's editor", "Name", "Command", "Agent", "Config folder", "Repository"]);

describe.skipIf(browserPath === null || process.platform === "win32")("the Settings search", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const open = async (section = "fetch") => {
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "${section}" })`);
		await page.until(`${SEARCH} && ${SELECTED} === ${JSON.stringify(SETTINGS_SECTION_LABELS[section as keyof typeof SETTINGS_SECTION_LABELS])}`, "Settings showed");
		// Timber's own sections read Timber's settings once the dialog opens.
		await page.until(`[...document.querySelectorAll(".settings-panel")].filter(panel => [...panel.querySelectorAll(".settings-group-title")].some(title => title.textContent === "Issue tracking")).length === 2`, "Machine and Repository read Timber's settings");
	};

	test("Ctrl+F focuses the search; typing narrows the list to what matches, each with its place", async () => {
		await open();
		await page.press("F", "ctrl");
		expect(await page.evaluate<boolean>(`document.activeElement === ${SEARCH}`)).toBe(true);
		expect(await page.evaluate<string>(`document.querySelector(".settings-search-key").textContent`)).toBe("Ctrl F");
		await page.type("fetch");
		await page.until(`${OPTIONS}.length === 4`, "the search found four");
		expect(await page.evaluate<string[]>(ROWS)).toEqual([
			"Fetching | Activity",
			"Background fetching | Activity › Fetching",
			"Fetch in the background | Activity › Fetching › Background fetching",
			"Minutes between fetches | Activity › Fetching › Background fetching",
		]);
		expect(await page.evaluate<string>(`document.querySelector('.settings-search [role="status"]').textContent`)).toBe("4 results");
		expect(await page.evaluate<number>(`document.querySelectorAll(".settings-nav-group").length`)).toBe(0);
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll(".settings-search-mark")].slice(0, 2).map(mark => mark.textContent)`)).toEqual(["Fetch", "fetch"]);
		expect(await page.evaluate<string>(`document.querySelector(".settings-search-key").textContent`)).toBe("Esc");
		expect(await page.evaluate<string | null>(`${SEARCH}.getAttribute("aria-expanded")`)).toBe("true");
	}, 30_000);

	test("picking a result clears the search, shows its section, and scrolls to and focuses its setting", async () => {
		await open("layout");
		await page.evaluate(`${SEARCH}.focus()`);
		await page.type("minutes");
		await page.until(`${OPTIONS}.length === 1`, "the search found the interval");
		expect(await page.evaluate<string>(`${SEARCH}.getAttribute("aria-activedescendant")`)).toBe(await page.evaluate<string>(`${OPTIONS}[0].id`));
		await page.press("Enter");
		await page.until(`${SELECTED} === "Fetching" && document.activeElement === ${controlFor("Minutes between fetches")}`, "the interval took the keyboard");
		expect(await page.evaluate<string>(`${SEARCH}.value`)).toBe("");
		expect(await page.evaluate<number>(`document.querySelectorAll(".settings-nav-group").length`)).toBe(4);
		expect(await page.evaluate<boolean>(inView("document.activeElement"))).toBe(true);
	}, 30_000);

	test("a setting low in a long section scrolls into view, in the group the result names", async () => {
		await open();
		await page.evaluate(`${SEARCH}.focus()`);
		await page.type("jira token");
		await page.until(`${OPTIONS}.length === 2`, "the search found both Jira API token fields");
		await page.press("ArrowDown");
		await page.press("Enter");
		await page.until(`${SELECTED} === "Repository" && document.activeElement === ${controlFor("Jira API token")}`, "the token field took the keyboard");
		expect(await page.evaluate<boolean>(inView("document.activeElement"))).toBe(true);
		// The chosen entry in the list is in sight again too.
		expect(await page.evaluate<boolean>(`(() => {
			const nav = document.querySelector(".settings-nav").getBoundingClientRect();
			const entry = document.querySelector(".settings-nav-item.selected").getBoundingClientRect();
			// Within a pixel: the list's edge falls between pixels.
			return entry.top >= nav.top - 1 && entry.bottom <= nav.bottom + 1;
		})()`)).toBe(true);
	}, 30_000);

	test("a click picks a result too, and a section's result gives its entry in the list the keyboard", async () => {
		await open();
		await page.evaluate(`${SEARCH}.focus()`);
		await page.type("pull");
		await page.until(`${OPTIONS}.length > 0`, "the search found Pull");
		await page.click('.settings-search-results [role="option"]');
		await page.until(`${SELECTED} === "Pull and push" && document.activeElement === document.querySelector(".settings-nav-item.selected")`, "the section's entry took the keyboard");
	}, 30_000);

	test("no match says so, with nothing to pick; Escape clears the search, and closes Settings once it is empty", async () => {
		await open();
		await page.evaluate(`${SEARCH}.focus()`);
		await page.type("zebra");
		await page.until(`document.querySelector(".settings-search-empty")?.textContent === "No settings match"`, "the search said nothing matches");
		expect(await page.evaluate<number>(`${OPTIONS}.length`)).toBe(0);
		expect(await page.evaluate<string | null>(`${SEARCH}.getAttribute("aria-expanded")`)).toBe("false");
		await page.press("Enter");
		expect(await page.evaluate<string>(SELECTED + ` ?? "none"`)).toBe("none");
		await page.press("Escape");
		await page.until(`${SEARCH}.value === "" && document.querySelectorAll(".settings-nav-group").length === 4`, "Escape gave back the full list");
		expect(await page.evaluate<string | undefined>(`${STORE}.getState().dialog?.kind`)).toBe("settings");
		expect(await page.evaluate<boolean>(`document.activeElement === ${SEARCH}`)).toBe(true);
		await page.press("Escape");
		await page.until(`${STORE}.getState().dialog === null`, "the second Escape closed Settings");
	}, 30_000);

	test("while a section saves, a result in another section cannot be picked", async () => {
		await open();
		await page.evaluate(`(() => {
			const save = ${STORE}.savePreferences;
			window.releaseSave = null;
			${STORE}.savePreferences = change => new Promise(done => { window.releaseSave = () => { ${STORE}.savePreferences = save; done(save(change)); }; });
		})()`);
		await page.evaluate(`${PANEL}.querySelector('input[role="switch"]').click()`);
		await page.evaluate(`[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Save").click()`);
		await page.until(`window.releaseSave !== null`, "the save started");
		await page.evaluate(typeSearch("zoom"));
		await page.until(`${OPTIONS}.length === 1`, "the search found Zoom");
		expect(await page.evaluate<string | null>(`${OPTIONS}[0].getAttribute("aria-disabled")`)).toBe("true");
		await page.click('.settings-search-results [role="option"]');
		expect(await page.evaluate<string>(`${SEARCH}.value`)).toBe("zoom");
		await page.evaluate(`window.releaseSave()`);
		await page.until(`${OPTIONS}[0] && !${OPTIONS}[0].hasAttribute("aria-disabled")`, "the save ended");
		await page.click('.settings-search-results [role="option"]');
		await page.until(`${SELECTED} === "Layout" && document.activeElement === ${controlFor("Zoom")}`, "Zoom took the keyboard");
	}, 30_000);

	test("Down keeps the active result in sight in a long list", async () => {
		await open();
		await page.evaluate(`${SEARCH}.focus()`);
		await page.type("e");
		await page.until(`${OPTIONS}.length > 40`, "the search found many");
		for (let step = 0; step < 40; step += 1) await page.press("ArrowDown");
		expect(await page.evaluate<boolean>(`(() => {
			const nav = document.querySelector(".settings-nav").getBoundingClientRect();
			const at = document.querySelector('.settings-search-result.active').getBoundingClientRect();
			return at.top >= nav.top - 1 && at.bottom <= nav.bottom + 1;
		})()`)).toBe(true);
		expect(await page.evaluate<string>(`${SEARCH}.getAttribute("aria-activedescendant")`)).toBe(await page.evaluate<string>(`document.querySelector('.settings-search-result.active').id`));
	}, 30_000);

	test("a link to another section while results show brings the list back, with the keyboard on that section's entry", async () => {
		await open("notifications");
		await page.evaluate(`${SEARCH}.focus()`);
		await page.type("fetch");
		await page.until(`${OPTIONS}.length === 4`, "the search found four");
		await page.evaluate(`[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Agents").click()`);
		await page.until(`${SELECTED} === "Agents" && document.activeElement === document.querySelector(".settings-nav-item.selected")`, "Agents' entry took the keyboard");
		expect(await page.evaluate<string>(`${SEARCH}.value`)).toBe("");
	}, 30_000);

	test("Ctrl+F in a shortcut field is the field's, which is setting a key", async () => {
		await open("shortcuts");
		await page.evaluate(`document.querySelector(".settings-panel:not([hidden]) .shortcut-field input").focus()`);
		await page.press("F", "ctrl");
		expect(await page.evaluate<boolean>(`document.activeElement.closest(".shortcut-field") !== null`)).toBe(true);
	}, 30_000);

	test("finds every setting each section shows, and each one it lists is there", async () => {
		await open();
		const shown = await page.evaluate<Record<string, { settings: string[]; all: string[] }>>(`(() => {
			const own = element => [...element.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent).join("").trim();
			const shown = {};
			for (const panel of document.querySelectorAll(".settings-panel")) {
				const section = panel.id.replace(/^.*-panel-/, "");
				const all = [...panel.querySelectorAll(".settings-group-title, .field-label, legend, .check-text, label > span")];
				// A choice's options and the rows of the person's own lists are values, not settings.
				const settings = all.filter(element => !element.closest('label')?.querySelector('input[type="radio"]') && !element.closest(".settings-card, .settings-cards"));
				const texts = elements => [...new Set(elements.map(own).filter(text => text !== ""))];
				shown[section] = { settings: texts(settings), all: texts(all) };
			}
			return shown;
		})()`);
		for (const section of SETTINGS_SECTIONS) {
			const listed = SETTINGS_SEARCH_ITEMS[section].map(item => item.label);
			const missing = shown[section]!.settings.filter(label => !listed.includes(label) && !NOT_SEARCHED.has(label));
			expect({ section, missing }).toEqual({ section, missing: [] });
			const absent = listed.filter(label => !shown[section]!.all.includes(label) && !(SHOWN_ELSEWHEN[section] ?? []).includes(label));
			expect({ section, absent }).toEqual({ section, absent: [] });
		}
	}, 30_000);
});
