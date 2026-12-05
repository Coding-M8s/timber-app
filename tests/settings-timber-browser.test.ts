import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Machine and Repository in groups (issue 603), in a real browser
 * over the mock engine: the shared header, File first, each of Timber's
 * groups drawn as every other group with its own Save, Issue tracking's
 * cards, everything inside the panel in a wide window and a narrow one, a
 * group saving through Timber, and Settings... in a repository's menu.
 * Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const TITLES = `[...${PANEL}.querySelectorAll(".settings-group-title")].map(title => title.textContent)`;
const GROUPS = ["File", "Editor", "Coding assistant", "Branch, remote, and folder", "Scripts", "Issue tracking", "Workflows"];
const groupForm = (title: string) => `[...${PANEL}.querySelectorAll("form.timber-group")].find(form => form.querySelector(".settings-group-title").textContent === ${JSON.stringify(title)})`;
const header = (name: string) => `section.group[aria-label="${name}"] .group-header`;
const DIALOG_OPEN = `document.querySelector("dialog.settings-dialog")?.open === true`;

/** Whether the groups sit top to bottom in order, and every group, panel, and card stays inside the section's width. */
const PLACE = `(() => {
	const groups = [...${PANEL}.querySelectorAll(".settings-group")].map(group => group.getBoundingClientRect());
	const section = ${PANEL}.querySelector(".settings-section").getBoundingClientRect();
	const parts = [...${PANEL}.querySelectorAll(".settings-group, .settings-rows, .settings-card, .dialog-command, .field-input")];
	return {
		inOrder: groups.every((box, index) => index === 0 || box.top >= groups[index - 1].bottom),
		fits: parts.every(part => {
			const box = part.getBoundingClientRect();
			return box.left >= section.left && box.right <= section.right + 0.5;
		}),
	};
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Machine and Repository in groups", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`document.querySelector(${JSON.stringify(header("api-server"))}) !== null`, "the sidebar showed");
	});

	const open = async (section: "machine" | "repository", repository?: string) => {
		await page.evaluate(`${STORE}.openDialog(${JSON.stringify({ kind: "settings", section, ...(repository === undefined ? {} : { repository }) })})`);
		await page.until(`${PANEL}?.querySelectorAll("form.timber-group").length === 6`, `${section} was read`);
	};

	test("Machine opens with the shared header, File first with the line said once, then Timber's groups, inside the panel at the default width and at 360px", async () => {
		await open("machine");
		expect(await page.evaluate<string>(`${PANEL}.querySelector(".settings-section-head .settings-section-title").textContent`)).toBe("Machine");
		expect(await page.evaluate<string>(`${PANEL}.querySelector(".settings-section-head .settings-section-text").textContent`)).not.toContain("saves on its own");
		expect(await page.evaluate<string[]>(TITLES)).toEqual(GROUPS);
		expect(await page.evaluate<string>(`${PANEL}.querySelector(".settings-group-text").textContent`)).toBe("Timber checks and saves every change. Each group below saves on its own.");
		expect(await page.evaluate<number>(`${PANEL}.textContent.split("saves on its own").length - 1`)).toBe(1);
		expect(await page.evaluate<string[]>(`[...${PANEL}.querySelector(".settings-group .settings-rows").querySelectorAll("button")].map(button => button.textContent)`)).toEqual(["Set up Timber", "Read again"]);
		// Every Timber group keeps its own Save.
		expect(await page.evaluate<number>(`[...${PANEL}.querySelectorAll("form.timber-group")].filter(form => [...form.querySelectorAll("button")].some(button => button.textContent === "Save")).length`)).toBe(6);
		expect(await page.evaluate<number>(`${PANEL}.querySelectorAll(".timber-block-title, .timber-subtitle, .timber-head").length`)).toBe(0);
		expect(await page.evaluate<Record<string, boolean>>(PLACE)).toEqual({ inOrder: true, fits: true });
		await page.resize(360, 800);
		expect(await page.evaluate<Record<string, boolean>>(PLACE)).toEqual({ inOrder: true, fits: true });
		await page.resize(1280, 800);
	}, 30_000);

	test("Issue tracking shows the default tracker, then a card for GitHub, Jira, and Linear, each with its login and check below", async () => {
		await open("repository", "/work/timber");
		const tracking = groupForm("Issue tracking");
		expect(await page.evaluate<string>(`${tracking}.querySelector(".settings-rows label").textContent`)).toBe("Default issue tracker");
		expect(await page.evaluate<string[]>(`[...${tracking}.querySelectorAll(".tracker-cards > li .settings-card-title")].map(title => title.textContent)`)).toEqual(["GitHub", "Jira", "Linear"]);
		expect(await page.evaluate<string[]>(`[...${tracking}.querySelectorAll(".tracker-cards > li")].map(card => card.querySelector(".settings-card-status button")?.textContent ?? "")`)).toEqual(["Test connection", "Test connection", "Test connection"]);
		expect(await page.evaluate<boolean>(`${tracking}.querySelectorAll(".tracker-cards > li")[1].querySelector(".settings-card-status input[type=email]") !== null`)).toBe(true);
		expect(await page.evaluate<Record<string, boolean>>(PLACE)).toEqual({ inOrder: true, fits: true });
		await page.resize(360, 800);
		expect(await page.evaluate<Record<string, boolean>>(PLACE)).toEqual({ inOrder: true, fits: true });
		await page.resize(1280, 800);
	}, 30_000);

	test("a file Timber cannot read shows File alone, with why and one Read again, and the groups once it reads", async () => {
		await page.evaluate(`${ENGINE}.breakTimberConfig("machine", "expected '=' at line 3")`);
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "machine" })`);
		await page.until(`${PANEL}?.textContent.includes("Could not read these settings") === true`, "the failure showed");
		expect(await page.evaluate<string[]>(TITLES)).toEqual(["File"]);
		expect(await page.evaluate<string[]>(`[...${PANEL}.querySelectorAll(".settings-group button")].map(button => button.textContent)`)).toEqual(["Read again"]);
		expect(await page.evaluate<number>(`${PANEL}.querySelectorAll(".settings-group-text").length`)).toBe(0);
		await page.evaluate(`${ENGINE}.breakTimberConfig("machine", null)`);
		await page.click(".settings-panel:not([hidden]) .settings-group .button-row button");
		await page.until(`${PANEL}.querySelectorAll("form.timber-group").length === 6`, "the groups showed once read");
		expect(await page.evaluate<string[]>(TITLES)).toEqual(GROUPS);
	}, 30_000);

	test("with the tracked-file box, the Jira site set here, and the workflow form open, everything stays inside at 360px, and the form's Name has the keyboard", async () => {
		await open("repository", "/work/timber");
		expect(await page.evaluate<boolean>(`${PANEL}.querySelector(".settings-group .sidebar-error.info") !== null`)).toBe(true);
		const tracking = groupForm("Issue tracking");
		await page.evaluate(`[...${tracking}.querySelectorAll("label.check")].find(label => label.textContent === "This site").querySelector("input").click()`);
		await page.until(`[...${tracking}.querySelectorAll("label")].some(label => label.textContent === "Site address")`, "the Jira site fields showed");
		await page.resize(360, 800);
		expect(await page.evaluate<Record<string, boolean>>(PLACE)).toEqual({ inOrder: true, fits: true });
		const workflows = groupForm("Workflows");
		expect(await page.evaluate<boolean>(`${workflows}.querySelector(".workflow-cards") !== null`)).toBe(true);
		await page.evaluate(`[...${workflows}.querySelectorAll("button")].find(button => button.textContent === "New workflow").click()`);
		await page.until(`${workflows}.querySelector(".workflow-form") !== null`, "the form opened");
		expect(await page.evaluate<string>(`document.activeElement.closest(".field").querySelector("label").textContent`)).toBe("Name");
		expect(await page.evaluate<boolean>(`${workflows}.querySelector(".workflow-form").getBoundingClientRect().bottom <= ${workflows}.querySelector(".workflow-cards").getBoundingClientRect().top`)).toBe(true);
		expect(await page.evaluate<Record<string, boolean>>(PLACE)).toEqual({ inOrder: true, fits: true });
		await page.resize(1280, 800);
	}, 30_000);

	test("a group still saves through Timber with its own Save", async () => {
		await open("machine");
		const git = groupForm("Branch, remote, and folder");
		await page.evaluate(`(() => {
			const input = [...${git}.querySelectorAll(".field")].find(field => field.querySelector("label")?.textContent === "Git remote").querySelector("input");
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "upstream");
			input.dispatchEvent(new Event("input", { bubbles: true }));
		})()`);
		await page.evaluate(`[...${git}.querySelectorAll("button")].find(button => button.textContent === "Save").click()`);
		await page.until(`${git}.querySelector(".settings-section-status").textContent === "Saved"`, "the group was saved");
		const remote = await page.evaluate<string | undefined>(`${STORE}.readTimberSettings({ scope: "machine", repository: null }).then(read => read.settings.values.remote)`);
		expect(remote).toBe("upstream");
	}, 30_000);

	for (const [how, close] of [["Escape", "Escape"], ["the Close button", "Close"]] as const) {
		test(`Settings... in a repository's menu opens Repository on it, and ${how} puts the keyboard back on its header`, async () => {
			await page.click(`[aria-label="More for api-server"]`);
			await page.until(`document.querySelector('[role="menu"]') !== null`, "the menu opened");
			const labels = await page.evaluate<string[]>(`[...document.querySelectorAll('[role="menuitem"]')].map(item => item.textContent)`);
			expect(labels.slice(-2)).toEqual(["Settings...", "Remove from the list"]);
			const item = await page.evaluate<string>(`[...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent === "Settings...").id`);
			await page.click(`[id=${JSON.stringify(item)}]`);
			await page.until(`${DIALOG_OPEN} && ${PANEL}?.querySelector("select")?.value === "/work/api-server"`, "Settings showed Repository on api-server");
			expect(await page.evaluate<string>(`${PANEL}.querySelector(".settings-section-title").textContent`)).toBe("Repository");
			// The picker sits in the header, and File is the first group under it.
			expect(await page.evaluate<boolean>(`${PANEL}.querySelector(".settings-section-head select") !== null`)).toBe(true);
			await page.until(`${PANEL}.querySelectorAll("form.timber-group").length === 6`, "the repository was read");
			expect(await page.evaluate<string[]>(TITLES)).toEqual(GROUPS);
			if (close === "Escape") await page.press("Escape");
			else await page.click(".settings-close");
			await page.until(`!(${DIALOG_OPEN})`, "Settings closed");
			await page.until(`document.activeElement === document.querySelector(${JSON.stringify(header("api-server"))})`, "the header has the keyboard back");
		}, 30_000);
	}

	test("Settings... from a repository header's right-click menu opens Repository on it too", async () => {
		const at = await page.middle(header("timber"));
		await page.evaluate(`document.querySelector(${JSON.stringify(header("timber"))}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: ${at.x}, clientY: ${at.y} }))`);
		await page.until(`document.querySelector('[role="menu"]') !== null`, "the menu opened");
		const item = await page.evaluate<string>(`[...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent === "Settings...").id`);
		await page.click(`[id=${JSON.stringify(item)}]`);
		await page.until(`${DIALOG_OPEN} && ${PANEL}?.querySelector("select")?.value === "/work/timber"`, "Settings showed Repository on timber");
		await page.press("Escape");
		await page.until(`!(${DIALOG_OPEN})`, "Settings closed");
		await page.until(`document.activeElement === document.querySelector(${JSON.stringify(header("timber"))})`, "the header has the keyboard back");
	}, 30_000);
});
