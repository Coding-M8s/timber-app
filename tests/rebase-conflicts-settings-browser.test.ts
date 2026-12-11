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
});
