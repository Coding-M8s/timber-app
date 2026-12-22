import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Agents' Rebase conflicts (issue 779), in a real browser over the
 * mock engine: the machine's handoff and the repository's, each read and
 * saved through Timber with the command its Save runs, the focus on the
 * group when the Rebase dialog's link opens it, and a save that keeps every
 * other key of [agent]. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const STOREFRONT = "/work/storefront";
const groupForm = (title: string) => `[...${PANEL}.querySelectorAll("form.timber-group")].find(form => form.querySelector(".settings-group-title").textContent === ${JSON.stringify(title)})`;
const MACHINE = groupForm("Rebase conflicts");
const REPOSITORY = groupForm("Rebase conflicts in this repository");

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Agents, Rebase conflicts", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("browser-sample-page.tsx");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`${STORE}.openDialog(${JSON.stringify({ kind: "settings", section: "agents", repository: STOREFRONT, group: "rebase-conflicts" })})`);
		await page.until(`${MACHINE} !== undefined && ${REPOSITORY} !== undefined`, "both groups were read");
	});

	test("opened from the Rebase dialog's link, the machine's group has the focus, and each shows its handoff and its Save command", async () => {
		await page.until(`document.activeElement?.textContent === "Rebase conflicts"`, "the group took the focus");
		expect(await page.evaluate<string>(`${MACHINE}.querySelector("select").value`)).toBe("claude");
		expect(await page.evaluate<string>(`${REPOSITORY}.querySelector("select").value`)).toBe("");
		expect(await page.evaluate<boolean>(`${REPOSITORY}.querySelector("select").disabled`)).toBe(false);
		expect(await page.evaluate<string>(`${MACHINE}.querySelector(".dialog-command").textContent`)).toContain("timber __app-config apply");
		expect(await page.evaluate<string>(`${REPOSITORY}.querySelector(".settings-group-text").textContent`)).toStartWith("storefront. ");
	}, 30_000);

	test("choosing Codex for the repository saves it through Timber, and keeps the rest of its [agent]", async () => {
		await page.evaluate(`(() => {
			const select = ${REPOSITORY}.querySelector("select");
			Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "codex");
			select.dispatchEvent(new Event("change", { bubbles: true }));
		})()`);
		await page.evaluate(`[...${REPOSITORY}.querySelectorAll("button")].find(button => button.textContent === "Save").click()`);
		await page.until(`${REPOSITORY}.querySelector(".settings-section-status").textContent === "Saved"`, "the group was saved");
		const agent = await page.evaluate<unknown>(`${STORE}.readTimberSettings({ scope: "repository", repository: ${JSON.stringify(STOREFRONT)} }).then(read => read.settings.values.agent)`);
		expect(agent).toEqual({ command: "claude", args: [], enabled: false, resolve_handoff: "codex" });
	}, 30_000);

	test("asked for the repository's group, as the link does for a repository with its own [agent], that group has the focus", async () => {
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.evaluate(`${STORE}.openDialog(${JSON.stringify({ kind: "settings", section: "agents", repository: STOREFRONT, group: "rebase-conflicts-repository" })})`);
		await page.until(`document.activeElement?.textContent === "Rebase conflicts in this repository"`, "the repository's group took the focus");
	}, 30_000);

	/** A group of the section by its title: its edges, and those of the group above it. */
	const groups = () => page.evaluate<{ title: string; left: number; width: number; top: number; bottom: number }[]>(`[...${PANEL}.querySelectorAll(".settings-group")].map(group => {
		const { left, width, top, bottom } = group.getBoundingClientRect();
		return { title: group.querySelector(".settings-group-title").textContent, left, width, top, bottom };
	})`);
	/** Every group from Plan limits on stands under the agents' Save, 28px apart, in Sessions' inset and width. */
	const expectOneLayout = async () => {
		const drawn = await groups();
		const sessions = drawn.find(group => group.title === "Sessions")!;
		for (const { left, width } of drawn) expect({ left, width }).toEqual({ left: sessions.left, width: sessions.width });
		const own = drawn.slice(drawn.findIndex(group => group.title === "Per repository") + 1);
		expect(own.map(group => group.title).slice(-4)).toEqual(["Agent skill", "Agent reviews", "Rebase conflicts", "Rebase conflicts in this repository"]);
		own.slice(1).forEach((group, index) => expect(group.top - own[index]!.bottom).toBeCloseTo(28, 1));
		return own[0]!;
	};
	const AGENTS_FORM = `${PANEL}.querySelector("form.settings-section-form")`;
	const AGENTS_SAVE = `${AGENTS_FORM}.querySelector("button[type=submit]")`;

	test("the groups that save on their own have the other groups' inset, width, and spacing, wide and narrow (issue 1182)", async () => {
		await page.until(`${PANEL}.textContent.includes("Agent skill")`, "the agent skill was read");
		for (const [width, height] of [[1280, 800], [640, 800]] as const) {
			await page.resize(width, height);
			await expectOneLayout();
		}
		await page.resize(1280, 800);
		const look = await page.evaluate<unknown>(`(() => {
			const fields = [${MACHINE}, ${REPOSITORY}].map(form => form.querySelector("fieldset"));
			const switches = [...${PANEL}.querySelectorAll(".settings-group")].find(group => group.querySelector(".settings-group-title").textContent === "Agent reviews").querySelectorAll(".settings-rows > .field");
			return {
				fieldsetBorders: fields.map(field => getComputedStyle(field).borderTopWidth),
				inPanel: fields.map(field => field.querySelector(".settings-rows select") !== null),
				panelBorders: fields.map(field => getComputedStyle(field.querySelector(".settings-rows")).borderTopWidth),
				switches: switches.length,
				lineBetween: getComputedStyle(switches[1]).borderTopWidth,
				nestedForms: document.querySelectorAll("form form").length,
			};
		})()`);
		expect(look).toEqual({ fieldsetBorders: ["0px", "0px"], inPanel: [true, true], panelBorders: ["1px", "1px"], switches: 2, lineBetween: "1px", nestedForms: 0 });
	}, 30_000);

	test("the agents' Save stays in view over what it saves, says what that is, and rests above the groups that save on their own (issue 1182)", async () => {
		const place = () => page.evaluate<{ foot: number; panel: number; form: number }>(`({ foot: ${AGENTS_SAVE}.closest(".settings-section-foot").getBoundingClientRect().bottom, panel: ${PANEL}.getBoundingClientRect().bottom, form: ${AGENTS_FORM}.getBoundingClientRect().bottom })`);
		await page.evaluate(`${PANEL}.scrollTop = 0`);
		const atTop = await place();
		expect(atTop.foot).toBeCloseTo(atTop.panel, 0);
		expect(atTop.form).toBeGreaterThan(atTop.panel);
		await page.evaluate(`${PANEL}.scrollTop = ${PANEL}.scrollHeight`);
		const atEnd = await place();
		expect(atEnd.foot).toBeCloseTo(atEnd.form, 0);
		expect((await expectOneLayout()).top).toBeGreaterThan(atEnd.foot);
		expect(await page.evaluate<string>(`document.getElementById(${AGENTS_SAVE}.getAttribute("aria-describedby")).textContent`)).toBe("Saves the settings above, from Your agents to Per repository.");
	}, 30_000);

	test("a switch of Agent reviews saves at once and leaves the agents' unsaved choice to their own Save (issue 1182)", async () => {
		const IDLE = `[...${AGENTS_FORM}.querySelectorAll("select")].find(select => select.labels[0]?.textContent === "Put idle agents to sleep")`;
		const saved = await page.evaluate<number>(`${STORE}.getState().preferences.idleSleep`);
		const picked = await page.evaluate<string>(`(() => {
			const select = ${IDLE};
			const value = [...select.options].find(option => option.value !== select.value).value;
			Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, value);
			select.dispatchEvent(new Event("change", { bubbles: true }));
			return value;
		})()`);
		await page.until(`${AGENTS_SAVE}.getAttribute("aria-disabled") === "false"`, "the agents' Save was offered");
		await page.evaluate(`[...${PANEL}.querySelectorAll("label.check")].find(label => label.textContent === "Publish agent reviews without asking").querySelector("input").click()`);
		await page.until(`${STORE}.getState().preferences.agentReviews.publishWithoutAsking === true`, "the switch was saved");
		expect(await page.evaluate<number>(`${STORE}.getState().preferences.idleSleep`)).toBe(saved);
		expect(await page.evaluate<string>(`${IDLE}.value`)).toBe(picked);
		expect(await page.evaluate<string>(`${AGENTS_SAVE}.getAttribute("aria-disabled")`)).toBe("false");
		// Focus in a group under the form is not taken when the agents' save ends.
		await page.evaluate(`(() => { ${AGENTS_SAVE}.click(); ${MACHINE}.querySelector("select").focus(); })()`);
		await page.until(`${AGENTS_FORM}.querySelector(".settings-section-status").textContent === "Saved"`, "the agents were saved");
		expect(await page.evaluate<boolean>(`document.activeElement === ${MACHINE}.querySelector("select")`)).toBe(true);
	}, 30_000);

	test("a read that fails keeps the group's place and focus, and Read again draws it once the file is repaired (issue 1182)", async () => {
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.evaluate(`window.timberTestEngine.breakTimberConfig("machine", "Invalid TOML")`);
		await page.evaluate(`${STORE}.openDialog(${JSON.stringify({ kind: "settings", section: "agents", repository: STOREFRONT, group: "rebase-conflicts" })})`);
		const AGAIN = `[...(${PANEL}?.querySelectorAll("button") ?? [])].find(button => button.textContent === "Read again")`;
		await page.until(`${AGAIN} !== undefined && ${PANEL}.textContent.includes("Agent skill")`, "the failure showed");
		await page.until(`document.activeElement?.textContent === "Rebase conflicts"`, "the failed group took the focus");
		const failed = (await groups()).find(group => group.title === "Rebase conflicts")!;
		const sessions = (await groups()).find(group => group.title === "Sessions")!;
		expect({ left: failed.left, width: failed.width }).toEqual({ left: sessions.left, width: sessions.width });
		await page.evaluate(`window.timberTestEngine.breakTimberConfig("machine", null)`);
		await page.evaluate(`${AGAIN}.click()`);
		await page.until(`${MACHINE} !== undefined`, "the group was read");
		await page.until(`document.activeElement?.textContent === "Rebase conflicts"`, "the group kept the focus");
	}, 30_000);
});
