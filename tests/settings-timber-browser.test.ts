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
/** A repository adds the app's own Reviews group after Timber's (issue 688). */
const GROUPS = ["File", "Editor", "Coding assistant", "Branch, remote, and folder", "Scripts", "Copy ignored files", "Issue tracking", "Workflows", "Reviews"];
/** The machine has one more: its Bitbucket login, after Issue tracking (issue 661). */
const MACHINE_GROUPS = ["File", "Editor", "Coding assistant", "Branch, remote, and folder", "Scripts", "Copy ignored files", "Issue tracking", "Bitbucket login", "Workflows"];
const formsOf = (section: "machine" | "repository") => section === "machine" ? 8 : 7;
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
		await page.until(`${PANEL}?.querySelectorAll("form.timber-group").length === ${formsOf(section)}`, `${section} was read`);
	};

	test("Machine opens with the shared header, File first with the line said once, then Timber's groups, inside the panel at the default width and at 360px", async () => {
		await open("machine");
		expect(await page.evaluate<string>(`${PANEL}.querySelector(".settings-section-head .settings-section-title").textContent`)).toBe("Machine");
		expect(await page.evaluate<string>(`${PANEL}.querySelector(".settings-section-head .settings-section-text").textContent`)).not.toContain("saves on its own");
		expect(await page.evaluate<string[]>(TITLES)).toEqual(MACHINE_GROUPS);
		expect(await page.evaluate<string>(`${PANEL}.querySelector(".settings-group-text").textContent`)).toBe("Timber checks and saves every change. Each group below saves on its own.");
		expect(await page.evaluate<number>(`${PANEL}.textContent.split("saves on its own").length - 1`)).toBe(1);
		expect(await page.evaluate<string[]>(`[...${PANEL}.querySelector(".settings-group .settings-rows").querySelectorAll("button")].map(button => button.textContent)`)).toEqual(["Set up Timber", "Read again"]);
		// Every Timber group keeps its own Save.
		expect(await page.evaluate<number>(`[...${PANEL}.querySelectorAll("form.timber-group")].filter(form => [...form.querySelectorAll("button")].some(button => button.textContent === "Save")).length`)).toBe(8);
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
		await page.until(`${PANEL}.querySelectorAll("form.timber-group").length === 8`, "the groups showed once read");
		expect(await page.evaluate<string[]>(TITLES)).toEqual(MACHINE_GROUPS);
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

	const copied = groupForm("Copy ignored files");
	const rows = () => page.evaluate<string[]>(`[...${copied}.querySelectorAll(".list-field-row input")].map(input => input.value + (input.getAttribute("aria-invalid") === "true" ? " (refused)" : ""))`);
	const press = (form: string, name: string) => page.evaluate(`[...${form}.querySelectorAll("button")].find(button => (button.getAttribute("aria-label") ?? button.textContent) === ${JSON.stringify(name)}).click()`);
	const addFile = async (number: number, value: string) => {
		await press(copied, "Add file or pattern");
		await page.until(`${copied}.querySelectorAll(".list-field-row").length === ${number}`, "a row was added");
		await page.evaluate(`(() => {
			const input = [...${copied}.querySelectorAll(".list-field-row input")][${number - 1}];
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(value)});
			input.dispatchEvent(new Event("input", { bubbles: true }));
		})()`);
	};
	const choose = (label: string) => page.evaluate(`[...${copied}.querySelectorAll("label.check")].find(choice => choice.textContent === ${JSON.stringify(label)}).querySelector("input").click()`);
	const savedCopies = () => page.evaluate<unknown>(`${STORE}.readTimberSettings({ scope: "machine", repository: null }).then(read => read.settings.values.copy_ignored ?? null)`);

	test("copied files are added, refused on their row, followed there as rows are removed, and kept while off (issue 1628)", async () => {
		await open("machine");
		await choose("Copy these files");
		await addFile(1, ".env");
		await addFile(2, "../key");
		await press(copied, "Save");
		await page.until(`${copied}.querySelector('input[aria-invalid="true"]') !== null`, "Timber refused a row");
		expect(await rows()).toEqual([".env", "../key (refused)"]);
		await press(copied, "Remove file or pattern 1");
		await page.until(`${copied}.querySelectorAll(".list-field-row").length === 1`, "the first row was removed");
		expect(await rows()).toEqual(["../key (refused)"]);
		await press(copied, "Remove file or pattern 1");
		await page.until(`${copied}.querySelector(".sidebar-error") === null`, "the refusal was put away with its row");

		await addFile(1, ".env");
		await press(copied, "Save");
		await page.until(`${copied}.querySelector(".settings-section-status").textContent === "Saved"`, "the list was saved");
		expect(await savedCopies()).toEqual({ enabled: true, files: [".env"] });
		await choose("Off");
		await press(copied, "Save");
		await page.until(`${STORE}.readTimberSettings({ scope: "machine", repository: null }).then(read => read.settings.values.copy_ignored.enabled === false)`, "copying was turned off");
		expect(await savedCopies()).toEqual({ enabled: false, files: [".env"] });
		expect(await rows()).toEqual([".env"]);

		// Removing a row is a change too, so "Saved" no longer stands beside it.
		await page.until(`${copied}.querySelector(".settings-section-status").textContent === "Saved"`, "the group said it saved");
		await press(copied, "Remove file or pattern 1");
		await page.until(`${copied}.querySelectorAll(".list-field-row").length === 0`, "the row was removed");
		expect(await page.evaluate<string>(`${copied}.querySelector(".settings-section-status").textContent`)).toBe("");
	}, 30_000);

	test("an older Timber's refusal of copied files says so in the group, and nothing is saved (issue 1628)", async () => {
		await page.evaluate(`${ENGINE}.setCopiedFilesUnsupported(true)`);
		try {
			await open("machine");
			await choose("Copy these files");
			await addFile(1, ".env");
			await press(copied, "Save");
			await page.until(`${copied}.querySelector(".sidebar-error")?.textContent.includes("This Timber cannot copy ignored files") === true`, "the refusal showed");
			expect(await savedCopies()).toBeNull();
			expect(await rows()).toEqual([".env"]);
		} finally {
			await page.evaluate(`${ENGINE}.setCopiedFilesUnsupported(false)`);
		}
	}, 30_000);

	const bitbucket = groupForm("Bitbucket login");
	const typeInto = (form: string, label: string, value: string) => page.evaluate(`(() => {
		const input = [...${form}.querySelectorAll(".field")].find(field => field.querySelector("label")?.textContent === ${JSON.stringify(label)}).querySelector("input");
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(value)});
		input.dispatchEvent(new Event("input", { bubbles: true }));
	})()`);
	const saveButton = `[...${bitbucket}.querySelectorAll("button")].find(button => button.textContent === "Save" || button.textContent === "Saving")`;
	const bitbucketLogin = () => page.evaluate<unknown>(`${STORE}.readTimberSettings({ scope: "machine", repository: null }).then(read => read.settings.credentials.bitbucket)`);

	test("the Bitbucket login says only whether one is saved, and saves and removes it through Timber (issue 661)", async () => {
		await open("machine");
		expect(await page.evaluate<string>(`${bitbucket}.querySelector(".dialog-note").textContent`)).toBe("A login is saved.");
		// Never filled in from what is saved: the token is hidden and nothing is in either field.
		expect(await page.evaluate<string[]>(`[...${bitbucket}.querySelectorAll("input:not([type=checkbox])")].map(input => input.type + ":" + input.value)`)).toEqual(["email:", "password:"]);
		expect(await page.evaluate<string>(`${bitbucket}.querySelector('[aria-label="Bitbucket check command"]').textContent`)).toBe("timber __app-config check bitbucket --scope global --input-file <settings draft>");
		// Both fields empty changes nothing.
		expect(await page.evaluate<string | null>(`${saveButton}.getAttribute("aria-disabled")`)).toBe("true");

		await typeInto(bitbucket, "Bitbucket email", "sam@example.invalid");
		await typeInto(bitbucket, "Bitbucket API token", "ATATTnotReal123");
		await page.until(`${saveButton}.getAttribute("aria-disabled") === "false"`, "Save could be pressed");
		await page.evaluate(`${saveButton}.click()`);
		await page.until(`${bitbucket}.querySelector(".settings-section-status").textContent === "Saved"`, "the login was saved");
		// What was typed is never shown again.
		expect(await page.evaluate<string[]>(`[...${bitbucket}.querySelectorAll("input:not([type=checkbox])")].map(input => input.value)`)).toEqual(["", ""]);
		expect(await bitbucketLogin()).toEqual({ state: "saved", environmentOverride: false });

		await page.evaluate(`[...${bitbucket}.querySelectorAll("label.check")].find(label => label.textContent === "Remove the saved Bitbucket login").querySelector("input").click()`);
		await page.until(`${saveButton}.getAttribute("aria-disabled") === "false"`, "Save could be pressed to remove");
		await page.evaluate(`${saveButton}.click()`);
		await page.until(`${bitbucket}.querySelector(".dialog-note").textContent === "No login is saved."`, "the login was removed");
		expect(await bitbucketLogin()).toEqual({ state: "none", environmentOverride: false });
	}, 30_000);

	test("Test connection with nothing typed checks the saved login, and says Timber's answer", async () => {
		await page.evaluate(`${STORE}.readTimberSettings({ scope: "machine", repository: null }).then(read => ${STORE}.saveTimberSettings({ scope: "machine", repository: null, revision: read.settings.revision, values: read.settings.values, credentials: { bitbucket: null }, editTracked: false }))`);
		await open("machine");
		await page.evaluate(`[...${bitbucket}.querySelectorAll("button")].find(button => button.textContent === "Test connection").click()`);
		await page.until(`${bitbucket}.querySelector(".connection-result")?.textContent.includes("Bitbucket login is missing") === true`, "the check answered");
		expect(await page.evaluate<string>(`${bitbucket}.querySelector(".connection-result").textContent`)).toStartWith("Bitbucket did not accept with the saved login:");
	}, 30_000);

	test("PRs need Bitbucket sign-in in a worktree's header opens Settings at the Bitbucket login, which takes the keyboard", async () => {
		const diagnostic = "No usable Bitbucket login. Run timber setup to save an Atlassian email and Bitbucket API token, or set BITBUCKET_EMAIL and BITBUCKET_API_TOKEN.";
		await page.evaluate(`(() => {
			const timber = ${STORE}.getState().repositories.find(repository => repository.path === "/work/timber");
			${ENGINE}.setPullRequests("/work/timber", { ok: true, host: "bitbucket", worktrees: timber.worktrees.map(worktree => ({ path: worktree.path, branch: worktree.branch, outcome: "failed", reason: "sign-in-needed", diagnostic: ${JSON.stringify(diagnostic)} })) });
			${STORE}.select(timber.worktrees.find(worktree => !worktree.primary).id);
			return ${STORE}.fetchNow("/work/timber");
		})()`);
		const word = `document.querySelector(".workspace-meta button.pull-problem")`;
		await page.until(`${word}?.textContent === "PRs need Bitbucket sign-in"`, "the header said Bitbucket sign-in is needed");
		await page.evaluate(`${word}.click()`);
		await page.until(`${DIALOG_OPEN} && document.activeElement?.textContent === "Bitbucket login"`, "the Bitbucket login took the keyboard");
		expect(await page.evaluate<string>(`${PANEL}.querySelector(".settings-section-title").textContent`)).toBe("Machine");
	}, 30_000);

	test("a Timber that says nothing of a Bitbucket login gets a note in place of the group", async () => {
		await page.evaluate(`${ENGINE}.setBitbucketLoginUnknown(true)`);
		try {
			await open("repository", "/work/api-server");
			expect(await page.evaluate<string[]>(TITLES)).toEqual(GROUPS);
			await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "machine" })`);
			await page.until(`${PANEL}?.querySelector(".settings-section-title")?.textContent === "Machine" && ${PANEL}.querySelectorAll("form.timber-group").length === 7`, "machine was read");
			expect(await page.evaluate<string[]>(TITLES)).toEqual(MACHINE_GROUPS);
			expect(await page.evaluate<string>(`[...${PANEL}.querySelectorAll(".settings-group")].find(group => group.querySelector(".settings-group-title").textContent === "Bitbucket login").textContent`)).toContain("This Timber does not say whether a Bitbucket login is saved");
		} finally {
			await page.evaluate(`${ENGINE}.setBitbucketLoginUnknown(false)`);
		}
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
			await page.until(`${PANEL}.querySelectorAll("form.timber-group").length === 7`, "the repository was read");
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
