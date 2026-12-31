import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Layout in its groups (issues 589, 701, and 836): Window, Plan
 * limits, Files, Changes, Issues board, and Workspace. Tab reaches the fields in the order
 * they are drawn, and Save keeps a zoom the zoom keys saved after another
 * field was changed, as each field
 * followed what is saved until it was changed before. Focus and clicks need
 * a real browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const SAVE = `[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Save")`;
/** What has the keyboard, in words: a radio's group and value, else the field's label, else its text. */
const FOCUSED = `(() => {
	const element = document.activeElement;
	if (element instanceof HTMLInputElement && element.type === "radio") return element.name + ":" + element.value;
	if (element instanceof HTMLInputElement && element.type === "checkbox") return element.closest("label").querySelector(".check-text").firstChild.textContent;
	if (element instanceof HTMLSelectElement || element instanceof HTMLInputElement && element.type === "color") return element.labels[0].textContent.trim();
	return element.getAttribute("aria-label") ?? element.textContent;
})()`;

/** Choose `value` in Layout's Zoom list, or its Review text size list, as a person picking it does. */
function pickZoom(page: BrowserPage, value: string, list: "Zoom" | "Review text size" = "Zoom"): Promise<unknown> {
	return page.evaluate(`(() => {
		const select = [...${PANEL}.querySelectorAll("select")].find(select => select.labels[0].textContent === ${JSON.stringify(list)});
		Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, ${JSON.stringify(value)});
		select.dispatchEvent(new Event("change", { bubbles: true }));
	})()`);
}

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Layout in groups", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("shows Window, Worktree rows, Plan limits, Files, Changes, Issues board, Workspace, and Dialogs in order, and Tab follows them to Save", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${PANEL}?.querySelector('input[name="sidebar-side"]') != null`, "Layout showed");
		expect(await page.evaluate<string[]>(`[...${PANEL}.querySelectorAll(".settings-group-title")].map(title => title.textContent)`)).toEqual(["Window", "Worktree rows", "Plan limits", "Files", "Changes", "Issues board", "Workspace", "Dialogs"]);
		// Each group is drawn below the one before it.
		expect(await page.evaluate<boolean>(`[...${PANEL}.querySelectorAll(".settings-group")].map(group => group.getBoundingClientRect().top).every((top, index, tops) => index === 0 || top > tops[index - 1])`)).toBe(true);
		await page.evaluate(`${PANEL}.querySelector('input[name="sidebar-side"]:checked').focus()`);
		const order = [await page.evaluate<string>(FOCUSED)];
		for (let step = 0; step < 31; step += 1) {
			await page.press("Tab");
			order.push(await page.evaluate<string>(FOCUSED));
		}
		expect(order).toEqual(["sidebar-side:left", "side-panel-side:right", ...["Files", "Changes", "Chops", "Bots", "Workflows", "Containers"].flatMap(view => [`Move ${view} up`, `Move ${view} down`]), "Reset to default", "agent-chips-place:right", "Zoom", "Review text size", "Group worktrees by tag", "worktree-sort:my-order", "plan-limits-place:title-bar", "Below 50%", "50% to below 80%", "80% to below 95%", "95% and above", "Show ignored files", "Show commit details on hover", "Show the new worktree after Start work", "Copy text when it is selected", "Copy text when it is selected in file tabs", "Remember each dialog's size and place", "Save"]);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("Side panel side, under Sidebar side, moves the panel at once and draws the arrangement", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${PANEL}?.querySelector('input[name="side-panel-side"]') != null`, "Layout showed Side panel side");
		const drawing = `[...${PANEL}.querySelectorAll(".settings-arrangement > span")].map(part => part.className.replace("settings-arrangement-", ""))`;
		expect(await page.evaluate<string[]>(drawing)).toEqual(["sidebar", "workspace", "panel", "rail"]);
		await page.evaluate(`${PANEL}.querySelector('input[name="side-panel-side"][value="left"]').click()`);
		await page.until(`${STORE}.getState().preferences.sidePanelSide === "left"`, "the side was saved without Save");
		await page.until(`document.querySelector(".side-panel-rail.at-left") !== null`, "the rail moved to the left");
		// Both on the left: from the window's edge, the rail, the panel, the sidebar, then the workspace.
		expect(await page.evaluate<string[]>(drawing)).toEqual(["rail", "panel", "sidebar", "workspace"]);
		await page.evaluate(`${PANEL}.querySelector('input[name="side-panel-side"][value="right"]').click()`);
		await page.until(`${STORE}.getState().preferences.sidePanelSide === "right"`, "the side was saved back");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("Side panel order lists the rail's buttons, moves one at once, and Reset to default puts them back (issue 832)", async () => {
		const RAIL = `[...document.querySelectorAll(".side-panel-rail-button")].map(button => button.dataset.railView).join()`;
		const LIST = `[...${PANEL}.querySelectorAll("[data-order-view]")].map(row => row.dataset.orderView).join()`;
		const button = (label: string) => `[...${PANEL}.querySelectorAll("button")].find(button => (button.getAttribute("aria-label") ?? button.textContent) === "${label}")`;
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${PANEL}?.querySelector("[data-order-view]") != null`, "Layout showed Side panel order");
		expect(await page.evaluate<string>(LIST)).toBe("files,changes,chops,bots,workflows,containers");
		expect(await page.evaluate<string>(`${button("Reset to default")}.getAttribute("aria-disabled")`)).toBe("true");
		expect(await page.evaluate<string>(`${button("Move Files up")}.getAttribute("aria-disabled")`)).toBe("true");
		await page.evaluate(`${button("Move Changes up")}.focus()`);
		await page.press("Enter");
		await page.until(`${RAIL} === "changes,files,chops,bots,workflows,containers"`, "the rail followed without Save");
		expect(await page.evaluate<string>(LIST)).toBe("changes,files,chops,bots,workflows,containers");
		// At the top now, the button stays and keeps the keyboard.
		expect(await page.evaluate<string | null>(`document.activeElement.getAttribute("aria-label")`)).toBe("Move Changes up");
		// Chops off is not listed and keeps its place.
		await page.evaluate(`${STORE}.savePreferences({ useChops: false })`);
		await page.until(`${LIST} === "changes,files,bots,workflows,containers"`, "Chops left the list");
		await page.evaluate(`${button("Move Workflows up")}.click()`);
		await page.until(`${RAIL} === "changes,files,workflows,bots,containers"`, "Workflows went up");
		await page.evaluate(`${STORE}.savePreferences({ useChops: true })`);
		await page.until(`${RAIL} === "changes,files,chops,workflows,bots,containers"`, "Chops came back to its place");
		await page.evaluate(`${button("Reset to default")}.click()`);
		await page.until(`${RAIL} === "files,changes,chops,bots,workflows,containers"`, "the default order came back");
		await page.until(`${STORE}.getState().preferences.sidePanelOrder.length === 0`, "the default was saved");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("usage colors reflect each window, save separately, and reset to the current theme", async () => {
		const button = "document.querySelector('.limits-sidebar .limits-button')";
		const picker = (index: number) => `${PANEL}.querySelectorAll('input[type=color]')[${index}]`;
		const fillColors = "[...document.querySelectorAll('.limits-fill')].map(fill => getComputedStyle(fill).backgroundColor)";
		await page.evaluate(`(async () => {
			await ${STORE}.savePreferences({ planLimitsPlace: "sidebar" });
			window.timberTestEngine.setUsage("claude", { state: "read", windows: [49.9, 50, 79.9, 80, 94.9, 95].map((percentUsed, index) => ({ label: index ? "Weekly" : "5-hour", percentUsed, resetsAt: null, model: index === 5 ? "Fable" : null })) });
			window.timberTestEngine.setUsage("codex", { state: "unavailable" });
			await ${STORE}.refreshAgentUsage();
		})()`);
		await page.until(`${button}?.textContent.includes("50%")`, "readings showed");
		await page.evaluate(`${button}.click()`);
		const defaults = await page.evaluate<string[]>(fillColors);
		expect(defaults).toHaveLength(6);
		expect(new Set(defaults).size).toBe(4);
		expect(defaults[1]).toBe(defaults[2]!);
		expect(defaults[3]).toBe(defaults[4]!);
		expect(await page.evaluate(`document.querySelectorAll(".limits-row .limits-warning").length`)).toBe(3);
		await page.press("Escape");
		const unavailable = ".limits-glance-none";
		const neutral = await page.evaluate<string>(`getComputedStyle(document.querySelector('${unavailable}')).color`);

		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${picker(3)} != null`, "four usage color pickers showed");
		const pick = (index: number, color: string) => page.evaluate(`(() => {
			const field = ${picker(index)};
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "${color}");
			field.dispatchEvent(new Event("input", { bubbles: true }));
		})()`);
		await pick(0, "#ffe17b");
		await pick(3, "#000000");
		await page.until(`${STORE}.getState().preferences.planLimitsColors?.critical === "#000000"`, "the colors were saved");
		expect(await page.evaluate(`${STORE}.getState().preferences.planLimitsColors`)).toEqual({ low: "#ffe17b", critical: "#000000" });
		expect(await page.evaluate(`getComputedStyle(document.querySelector(".limits-glance-value")).color`)).toBe("rgb(255, 225, 123)");
		expect(await page.evaluate(`getComputedStyle(document.querySelector('${unavailable}')).color`)).toBe(neutral);
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.evaluate(`${button}.click()`);
		expect(await page.evaluate(fillColors)).toEqual(["rgb(255, 225, 123)", ...defaults.slice(1, 5), "rgb(0, 0, 0)"]);
		expect(await page.evaluate(`(() => {
			const row = document.querySelector(".limits-model .limits-row");
			const percent = row.querySelector(".limits-percent > span");
			return getComputedStyle(percent).color === getComputedStyle(document.querySelector(".limits-title")).color
				&& row.querySelector(".limits-warning") !== null
				&& row.textContent.includes("nearly used up");
		})()`)).toBe(true);
		await page.press("Escape");

		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${picker(3)}?.value === "#000000"`, "saved colors showed on reopen");
		await page.evaluate(`[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Restore default colors").click()`);
		await page.until(`Object.keys(${STORE}.getState().preferences.planLimitsColors).length === 0`, "default colors were saved");
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.evaluate(`${button}.click()`);
		expect(await page.evaluate(fillColors)).toEqual(defaults);
		await page.press("Escape");
		await page.evaluate(`${STORE}.savePreferences({ planLimitsPlace: "title-bar" })`);
	}, 30_000);

	test("the Issues board switch is on, and Save keeps it off until it is turned on again (issue 701)", async () => {
		const SWITCH = `[...${PANEL}.querySelectorAll("label.check")].find(label => label.textContent.startsWith("Show the new worktree after Start work")).querySelector("input")`;
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${PANEL}?.querySelector('input[name="sidebar-side"]') != null`, "Layout showed");
		expect(await page.evaluate<boolean>(`${SWITCH}.checked`)).toBe(true);
		expect(await page.evaluate<string>(`${SAVE}.getAttribute("aria-disabled")`)).toBe("true");
		await page.evaluate(`${SWITCH}.click()`);
		await page.until(`${SAVE}.getAttribute("aria-disabled") === "false"`, "Save was offered");
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.focusAfterStartWork === false`, "the switch was saved off");
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${PANEL}?.querySelector('input[name="sidebar-side"]') != null`, "Layout showed again");
		expect(await page.evaluate<boolean>(`${SWITCH}.checked`)).toBe(false);
		await page.evaluate(`${SWITCH}.click()`);
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.focusAfterStartWork === true`, "the switch was saved on");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("the copy on select switch is on, and Save keeps it off until it is turned on again (issue 415)", async () => {
		const SWITCH = `[...${PANEL}.querySelectorAll("label.check")].find(label => label.querySelector(".check-text").firstChild.textContent === "Copy text when it is selected").querySelector("input")`;
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${PANEL}?.querySelector('input[name="sidebar-side"]') != null`, "Layout showed");
		expect(await page.evaluate<boolean>(`${SWITCH}.checked`)).toBe(true);
		await page.evaluate(`${SWITCH}.click()`);
		await page.until(`${SAVE}.getAttribute("aria-disabled") === "false"`, "Save was offered");
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.copyOnSelect === false`, "the switch was saved off");
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${PANEL}?.querySelector('input[name="sidebar-side"]') != null`, "Layout showed again");
		expect(await page.evaluate<boolean>(`${SWITCH}.checked`)).toBe(false);
		await page.evaluate(`${SWITCH}.click()`);
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.copyOnSelect === true`, "the switch was saved on");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("copy on select in file tabs is off, can be changed only while copy on select is on, and Save keeps it (issue 997)", async () => {
		const switchFor = (label: string) => `[...${PANEL}.querySelectorAll("label.check")].find(label => label.querySelector(".check-text").firstChild.textContent === ${JSON.stringify(label)}).querySelector("input")`;
		const MAIN = switchFor("Copy text when it is selected");
		const FILES = switchFor("Copy text when it is selected in file tabs");
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${PANEL}?.querySelector('input[name="sidebar-side"]') != null`, "Layout showed");
		expect(await page.evaluate<boolean>(`${FILES}.checked`)).toBe(false);
		expect(await page.evaluate<boolean>(`${FILES}.disabled`)).toBe(false);
		// Turning copy on select off, before it is saved, disables the switch under it.
		await page.evaluate(`${MAIN}.click()`);
		await page.until(`${FILES}.disabled === true`, "the file tabs switch was disabled");
		await page.evaluate(`${MAIN}.click()`);
		await page.until(`${FILES}.disabled === false`, "the file tabs switch was enabled again");
		await page.evaluate(`${FILES}.click()`);
		await page.until(`${SAVE}.getAttribute("aria-disabled") === "false"`, "Save was offered");
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.copyOnSelectInFiles === true`, "the file tabs switch was saved on");
		expect(await page.evaluate<boolean>(`${STORE}.getState().preferences.copyOnSelect`)).toBe(true);
		await page.evaluate(`${STORE}.closeDialog()`);
		// Saved with copy on select off, it keeps its value and shows it, disabled.
		await page.evaluate(`${STORE}.savePreferences({ copyOnSelect: false })`);
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${PANEL}?.querySelector('input[name="sidebar-side"]') != null`, "Layout showed again");
		expect(await page.evaluate<boolean>(`${FILES}.checked`)).toBe(true);
		expect(await page.evaluate<boolean>(`${FILES}.disabled`)).toBe(true);
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.evaluate(`${STORE}.savePreferences({ copyOnSelect: true, copyOnSelectInFiles: false })`);
		await page.until(`${STORE}.getState().preferences.copyOnSelectInFiles === false`, "the file tabs switch was put back off");
	}, 30_000);

	test("Save keeps a zoom the zoom keys saved after the side was changed", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${PANEL}?.querySelector('input[name="sidebar-side"]') != null`, "Layout showed");
		expect(await page.evaluate<number>(`${STORE}.getState().preferences.zoom`)).toBe(1);
		await page.evaluate(`${PANEL}.querySelector('input[name="sidebar-side"][value="right"]').click()`);
		await page.until(`${SAVE}.getAttribute("aria-disabled") === "false"`, "Save was offered");
		await page.evaluate(`${STORE}.changeZoom("in")`);
		await page.until(`${STORE}.getState().preferences.zoom === 1.1`, "the zoom key saved the zoom");
		await page.until(`${PANEL}.querySelector("select").value === "1.1"`, "Layout shows the new zoom");
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.sidebarSide === "right"`, "the side was saved");
		expect(await page.evaluate<number>(`${STORE}.getState().preferences.zoom`)).toBe(1.1);
		await page.until(`${PANEL}.textContent.includes("Saved")`, "Layout said Saved");
		expect(await page.evaluate<string>(`${SAVE}.getAttribute("aria-disabled")`)).toBe("true");
		await page.evaluate(`${STORE}.savePreferences({ sidebarSide: "left", zoom: 1 })`);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("a zoom chosen and put back follows a zoom the keys save, and Save stays unavailable", async () => {
		const SELECT = `${PANEL}.querySelector("select")`;
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${SELECT} != null`, "Layout showed");
		await pickZoom(page, "1.25");
		await page.until(`${SAVE}.getAttribute("aria-disabled") === "false"`, "Save was offered");
		await pickZoom(page, "1");
		await page.until(`${SAVE}.getAttribute("aria-disabled") === "true"`, "Save was put away");
		await page.evaluate(`${STORE}.changeZoom("in")`);
		await page.until(`${STORE}.getState().preferences.zoom === 1.1`, "the zoom key saved the zoom");
		await page.until(`${SELECT}.value === "1.1"`, "Layout follows the saved zoom");
		expect(await page.evaluate<string>(`${SAVE}.getAttribute("aria-disabled")`)).toBe("true");
		await page.evaluate(`${STORE}.savePreferences({ zoom: 1 })`);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("Save saves every choice of the three groups at once", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${PANEL}?.querySelector('input[name="sidebar-side"]') != null`, "Layout showed");
		await page.evaluate(`${PANEL}.querySelector('input[name="sidebar-side"][value="right"]').click()`);
		await pickZoom(page, "1.5");
		await pickZoom(page, "1.25", "Review text size");
		await page.evaluate(`${PANEL}.querySelector('input[name="agent-chips-place"][value="after-name"]').click()`);
		await page.evaluate(`${PANEL}.querySelector('input[name="plan-limits-place"][value="sidebar"]').click()`);
		// Files' switch: the Worktree rows one before it is saved at once, with no Save.
		await page.evaluate(`[...${PANEL}.querySelectorAll("label.check")].find(label => label.textContent.startsWith("Show ignored files")).querySelector("input").click()`);
		await page.until(`${SAVE}.getAttribute("aria-disabled") === "false"`, "Save was offered");
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${PANEL}.textContent.includes("Saved")`, "Layout said Saved");
		const saved = await page.evaluate<Record<string, unknown>>(`(({ sidebarSide, agentChipsPlace, zoom, reviewTextSize, planLimitsPlace, showIgnoredFiles }) => ({ sidebarSide, agentChipsPlace, zoom, reviewTextSize, planLimitsPlace, showIgnoredFiles }))(${STORE}.getState().preferences)`);
		expect(saved).toEqual({ sidebarSide: "right", agentChipsPlace: "after-name", zoom: 1.5, reviewTextSize: 1.25, planLimitsPlace: "sidebar", showIgnoredFiles: false });
		await page.evaluate(`${STORE}.savePreferences({ sidebarSide: "left", agentChipsPlace: "right", zoom: 1, reviewTextSize: 1, planLimitsPlace: "title-bar", showIgnoredFiles: true })`);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);
});
