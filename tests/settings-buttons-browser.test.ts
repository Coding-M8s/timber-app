import { describe, expect, test } from "bun:test";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { DEFAULT_LIGHT_THEME } from "../src/shared/builtin-themes";
import { describeSettingsButtons, ENGINE, MISFITS, PANEL, show, STORE, WIDTHS } from "./support/settings-buttons";

/**
 * Every button in Settings keeps its label on one line inside its outline
 * (issue 310): the things beside a button give way, or the button goes to a
 * line of its own. "Test connection" stays beside its command wherever the
 * row has room, a button whose label changes while it runs keeps its width,
 * the states a section shows only after a step fit, and so do every dialog's
 * buttons. These run in Timber Light. Every section at every width is checked
 * in settings-buttons-dark-browser.test.ts,
 * settings-buttons-dark-wide-browser.test.ts,
 * settings-buttons-light-browser.test.ts, and
 * settings-buttons-light-wide-browser.test.ts, two files per theme, so no one
 * file holds a CI shard up on its own (issues 580 and 584).
 */

/** For each "Test connection" in the shown section, whether it sits on the same line as its command. */
const BESIDE = `[...${PANEL}.querySelectorAll(".connection-test-row")].map(row => {
	const command = row.querySelector(".dialog-command").getBoundingClientRect();
	const button = row.querySelector(".button").getBoundingClientRect();
	return button.left >= command.right && button.top < command.bottom && button.bottom > command.top;
})`;

/** Each button with a reserved label in the shown section whose width changes when its label says it is running, and the labels checked. */
const JUMPS = `(() => {
	const running = { "Test connection": "Testing", "Save": "Saving", "Read again": "Reading", "Check for updates": "Looking", "Uninstall and quit": "Uninstalling" };
	const buttons = [...${PANEL}.querySelectorAll(".button[data-reserve]")];
	const jumps = [];
	for (const button of buttons) {
		const text = [...button.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim() !== "");
		const idle = text.textContent;
		const before = button.getBoundingClientRect().width;
		text.textContent = running[idle.trim()];
		const after = button.getBoundingClientRect().width;
		text.textContent = idle;
		if (Math.abs(before - after) >= 0.5) jumps.push(idle.trim() + " goes from " + before + "px to " + after + "px");
	}
	return { labels: [...new Set(buttons.map(button => button.textContent.trim()))].sort(), jumps };
})()`;

describeSettingsButtons(DEFAULT_LIGHT_THEME, page => {
	for (const section of ["repository", "machine"] as const) {
		for (const width of [561, 720, 1040, 1440]) {
			test(`in ${section === "machine" ? "Global" : "Repository"}, at ${width} px wide, each Test connection sits beside its command`, async () => {
				await page().resize(width, 800);
				await show(page(), section);
				// GitHub, Jira, and Linear, and in Global the Bitbucket login (issue 661).
				expect(await page().evaluate<boolean[]>(BESIDE)).toEqual(section === "machine" ? [true, true, true, true] : [true, true, true]);
			}, 30_000);
		}
	}

	test("in Global, a button keeps its width while its label says it is running", async () => {
		await page().resize(1040, 800);
		await show(page(), "machine");
		const result = await page().evaluate<{ labels: string[]; jumps: string[] }>(JUMPS);
		expect(result.labels).toEqual(["Read again", "Save", "Test connection"]);
		expect(result.jumps).toEqual([]);
	}, 30_000);

	test("in About, Check for updates and Uninstall and quit keep their widths while they run", async () => {
		await page().resize(1040, 800);
		await show(page(), "about");
		const checking = await page().evaluate<{ labels: string[]; jumps: string[] }>(JUMPS);
		await page().evaluate(`[...${PANEL}.querySelectorAll("button")].find(button => button.textContent.trim() === "Uninstall Timber").click()`);
		await page().until(`[...${PANEL}.querySelectorAll("button")].some(button => button.textContent.trim() === "Uninstall and quit")`, "the uninstall question showed");
		const uninstalling = await page().evaluate<{ labels: string[]; jumps: string[] }>(JUMPS);
		await page().evaluate(`[...${PANEL}.querySelectorAll("button")].find(button => button.textContent.trim() === "Cancel").click()`);
		expect(checking).toEqual({ labels: ["Check for updates"], jumps: [] });
		expect(uninstalling.labels).toContain("Uninstall and quit");
		expect(uninstalling.jumps).toEqual([]);
	}, 30_000);

	/** Click the first button in the shown section whose text is this. */
	const clickText = (text: string) => page().evaluate(`[...${PANEL}.querySelectorAll("button")].find(button => button.textContent.trim() === ${JSON.stringify(text)}).click()`);
	const hasText = (text: string) => `[...${PANEL}.querySelectorAll("button")].some(button => button.textContent.trim() === ${JSON.stringify(text)})`;

	/** Every misfit at each width, for the section as it is now. */
	async function misfitsAtEveryWidth(what: string): Promise<string[]> {
		const misfits: string[] = [];
		for (const width of WIDTHS) {
			await page().resize(width, 800);
			for (const misfit of await page().evaluate<string[]>(MISFITS)) misfits.push(`${what} at ${width}px: ${misfit}`);
		}
		await page().resize(1040, 800);
		return misfits;
	}

	describe("in the states a section shows only after a step", () => {
		test("Theme, with a theme of the person's own and its delete question", async () => {
			await page().resize(1040, 800);
			await show(page(), "theme");
			await clickText("New theme");
			await page().until(hasText("Cancel"), "the theme maker showed");
			const misfits = await misfitsAtEveryWidth("the theme maker");
			await page().evaluate(`${PANEL}.querySelector("button[type=submit]").click()`);
			await page().until(`${PANEL}.querySelector(".custom-theme") !== null`, "the new theme showed in the list");
			misfits.push(...await misfitsAtEveryWidth("a theme of the person's own"));
			await page().evaluate(`${PANEL}.querySelector(".custom-theme-actions .button:last-child").click()`);
			await page().until(hasText("Keep"), "the delete question showed");
			misfits.push(...await misfitsAtEveryWidth("the delete question"));
			await clickText("Keep");
			expect(misfits).toEqual([]);
		}, 60_000);

		test("Theme, in its groups, with a theme exported from its card (issue 591)", async () => {
			await page().resize(1040, 800);
			await show(page(), "theme");
			const titles = `[...${PANEL}.querySelectorAll(".settings-group-title")].map(title => title.textContent)`;
			/** The top border of each row after the first in each panel of rows, which draws the hairline between them. */
			const hairlines = `[...${PANEL}.querySelectorAll(".settings-rows > * + *")].map(row => getComputedStyle(row).borderTopWidth)`;
			const tops = `[...${PANEL}.querySelectorAll(".settings-group")].map(group => group.getBoundingClientRect().top)`;
			expect(await page().evaluate<string[]>(titles)).toEqual(["Appearance", "Your themes"]);
			expect(await page().evaluate<string[]>(hairlines)).toEqual(["1px"]);
			// Following the system, both grids are rows of Appearance's panel, each under a hairline.
			await page().evaluate(`${PANEL}.querySelector('input[type=radio][value="system"]').click()`);
			await page().until(`${PANEL}.querySelectorAll(".settings-rows > .theme-grid").length === 2`, "the two grids showed");
			expect(await page().evaluate<string[]>(hairlines)).toEqual(["1px", "1px"]);
			await page().evaluate(`${PANEL}.querySelector('input[type=radio][value="fixed"]').click()`);
			await page().until(`${PANEL}.querySelectorAll(".settings-rows > .theme-grid").length === 1`, "one grid showed again");
			expect(await page().evaluate<boolean>(`${tops}.every((top, index, all) => index === 0 || top > all[index - 1])`)).toBe(true);
			await clickText("New theme");
			await page().until(hasText("Cancel"), "the theme maker showed");
			expect(await page().evaluate<string[]>(titles)).toEqual(["Details", "Contrast", "Colors"]);
			// Between Name and "This theme is", and between each color group.
			const rows = await page().evaluate<string[]>(hairlines);
			expect(rows.length).toBeGreaterThan(2);
			expect(rows.every(width => width === "1px")).toBe(true);
			// The groups stand on their own, with no panel around them all.
			expect(await page().evaluate<string>(`getComputedStyle(${PANEL}.querySelector(".settings-section > .dialog-fields")).borderTopWidth`)).toBe("0px");
			await page().evaluate(`${PANEL}.querySelector("button[type=submit]").click()`);
			await page().until(`${PANEL}.querySelector(".settings-cards .custom-theme") !== null`, "the new theme showed in a card");
			const name = await page().evaluate<string>(`${PANEL}.querySelector(".settings-cards .settings-card:last-child .custom-theme-name").firstChild.textContent`);
			const before = await page().evaluate<number>(`${ENGINE}.exportedThemes().length`);
			await page().evaluate(`${PANEL}.querySelector(".settings-cards .settings-card:last-child [aria-label^='Export ']").click()`);
			await page().until(`${ENGINE}.exportedThemes().length === ${before + 1}`, "the card's Export wrote a file");
			expect(await page().evaluate<string>(`JSON.parse(${ENGINE}.exportedThemes().at(-1).text).name`)).toBe(name);
			await page().until(`${PANEL}.textContent.includes("Exported ${name} to ")`, "the export was told");
			// The notice shows under New theme and Import, above the cards.
			expect(await page().evaluate<boolean>(`${PANEL}.querySelector(".custom-theme-new").nextElementSibling.matches(".settings-section-status")`)).toBe(true);
			expect(await page().evaluate<boolean>(hasText("Export this one"))).toBe(false);
		}, 60_000);

		test("Shortcuts, with a shortcut changed so Reset shows", async () => {
			await show(page(), "shortcuts");
			await page().evaluate(`${PANEL}.querySelector(".shortcut-field input").focus()`);
			await page().press("Y", "ctrlShift");
			await page().until(hasText("Reset"), "Reset showed");
			const misfits = await misfitsAtEveryWidth("a changed shortcut");
			await clickText("Reset");
			expect(misfits).toEqual([]);
		}, 60_000);

		test("About, asking before uninstalling", async () => {
			await show(page(), "about");
			await clickText("Uninstall Timber");
			await page().until(hasText("Uninstall and quit"), "the uninstall question showed");
			const misfits = await misfitsAtEveryWidth("the uninstall question");
			await clickText("Cancel");
			expect(misfits).toEqual([]);
		}, 60_000);

		test("Global, with a setup script and a pre-done script", async () => {
			await page().evaluate(`${ENGINE}.setTimberConfig("machine", { default_tracker: "github", hooks: { post_create: ["bun install"], pre_delete: ["bun run clean"] } })`);
			await show(page(), "machine");
			await page().until(`${PANEL}.querySelectorAll(".list-field-row").length === 2`, "the scripts showed with Remove");
			expect(await misfitsAtEveryWidth("scripts with Remove")).toEqual([]);
		}, 60_000);

		test("Global, when Timber cannot read the settings", async () => {
			await page().evaluate(`${ENGINE}.breakTimberConfig("machine", "expected a value at line 3, column 9")`);
			await show(page(), "machine");
			await page().until(`${PANEL}.querySelector(".failure") !== null && ${hasText("Read again")}`, "the read failure showed");
			const misfits = await misfitsAtEveryWidth("a read failure");
			await page().evaluate(`${ENGINE}.breakTimberConfig("machine", null)`);
			expect(misfits).toEqual([]);
		}, 60_000);
	});

	// The shared button styles reach every dialog: their buttons fit too.
	const repository = sampleRepositories[0]!;
	const worktree = JSON.stringify(repository.worktrees[1]!.id);
	const DIALOGS: Record<string, string> = {
		"New worktree": `{ kind: "new-worktree", repository: ${JSON.stringify(repository.path)} }`,
		"Done": `{ kind: "done-worktree", repository: ${JSON.stringify(repository.path)}, worktree: ${worktree} }`,
		"Rebase": `{ kind: "rebase-worktree", repository: ${JSON.stringify(repository.path)}, worktree: ${worktree} }`,
		"Icon": `{ kind: "sidebar-icon", target: { kind: "repository", path: ${JSON.stringify(repository.path)} } }`,
		"Clean up merged": `{ kind: "clean-up-merged", repository: ${JSON.stringify(repository.path)} }`,
	};
	for (const [name, request] of Object.entries(DIALOGS)) {
		test(`the ${name} dialog's buttons fit at every width`, async () => {
			await page().evaluate(`${STORE}.closeDialog()`);
			await page().evaluate(`${STORE}.openDialog(${request})`);
			await page().until(`document.querySelector("dialog[open] .button") !== null`, `the ${name} dialog showed`);
			const misfits: string[] = [];
			for (const width of WIDTHS) {
				await page().resize(width, 800);
				for (const misfit of await page().evaluate<string[]>(MISFITS.replace(PANEL, `document.querySelector("dialog[open]")`))) misfits.push(`${width}px: ${misfit}`);
			}
			await page().evaluate(`${STORE}.closeDialog()`);
			expect(misfits).toEqual([]);
		}, 60_000);
	}
});
