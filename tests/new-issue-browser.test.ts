import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * New issue on the issues board (issue 635) in a real browser: the button
 * opens the dialog with the keyboard in Title, the people are read for
 * Assignee, the command follows what is typed and picked, and Create issue
 * makes the issue once, closes the dialog, and the board lists it. Skipped
 * where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const TIMBER = JSON.stringify("/work/timber");
const DIALOG = `document.querySelector("dialog.new-issue-dialog")`;
const creates = `${ENGINE}.botCalls().filter(call => call.method === "createIssue").map(call => call.args)`;

describe.skipIf(browserPath === null || process.platform === "win32")("New issue on the issues board", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** Open the board's New issue dialog afresh, with the mock engine as `setUp` leaves it. */
	async function opened(setUp = "") {
		await page.reload();
		if (setUp !== "") await page.evaluate(setUp);
		await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
		await page.evaluate(`${STORE}.pickBoardList(${TIMBER}, "open")`);
		await page.until(`document.querySelector(".board-new-issue") != null`, "New issue showed");
		await page.click(".board-new-issue");
		await page.until(`${DIALOG}?.open === true && document.activeElement?.name === "title"`, "the dialog opened with the keyboard in Title");
	}

	test("Create issue makes the issue with what was typed and picked, once, and the board lists it", async () => {
		await opened();
		await page.until(`[...${DIALOG}.querySelectorAll("select[name=assignee] option")].some(option => option.textContent === "octo-sam (you)")`, "the people were read");
		await page.type("Fold long logs");
		await page.evaluate(`(() => {
			const select = ${DIALOG}.querySelector("select[name=assignee]");
			select.value = "jo-park";
			select.dispatchEvent(new Event("change", { bubbles: true }));
		})()`);
		await page.click(`dialog.new-issue-dialog input[name=label][value="ui"]`);
		await page.until(`${DIALOG}.querySelector(".dialog-command").textContent.endsWith("--label=ui --assignee=jo-park")`, "the command shows the parts");
		expect(await page.evaluate(`${DIALOG}.querySelector(".dialog-command").textContent`)).toBe("timber __app-issue-create --tracker=github --title=<title> --label=ui --assignee=jo-park");
		await page.press("Enter");
		await page.until(`${DIALOG} == null`, "the dialog closed");
		expect(await page.evaluate(creates)).toEqual([[{ tracker: "github", title: "Fold long logs", body: "", labels: ["ui"], assignee: "jo-park" }]]);
		await page.until(`${STORE}.getState().toasts.some(toast => toast.text === "Created #101 in GitHub.")`, "the toast named the issue");
		await page.until(`document.querySelector('.issues-board [data-issue-url$="/issues/101"]') != null`, "the board lists #101");
	}, 30_000);

	test("a Timber without the command keeps the dialog open and says which Timber New issue needs", async () => {
		await opened(`${ENGINE}.setSlackSupport(false)`);
		await page.type("Fold long logs");
		await page.press("Enter");
		await page.until(`${DIALOG}?.querySelector(".failure-diagnostic") != null`, "the failure showed");
		const shown = await page.evaluate<Record<string, unknown>>(`({ open: ${DIALOG}.open, words: ${DIALOG}.querySelector(".failure-diagnostic").textContent, creates: ${creates}.length })`);
		expect(shown).toEqual({ open: true, words: expect.stringMatching(/^New issue needs Timber 0\.5\.0 or later\./), creates: 1 });
	}, 30_000);

	test("an issue made with a part Timber did not set closes the dialog after one create, and the toast says what was not set", async () => {
		const made = JSON.stringify({
			outcome: "created", key: "41", url: "https://github.com/example/timber/issues/41", title: "Fold long logs", bodyCut: false, labels: [], notSet: ["assignee"],
			problem: "The issue was created, but not every part was set: The --assignee person cannot be assigned this issue. Nothing was changed.",
		});
		await opened(`${ENGINE}.setIssueCreates(${made})`);
		await page.type("Fold long logs");
		await page.press("Enter");
		await page.until(`${DIALOG} == null`, "the dialog closed");
		const toast = await page.evaluate<{ text: string; problem: boolean }>(`${STORE}.getState().toasts.at(-1)`);
		expect(toast).toMatchObject({ text: "Created #41 in GitHub, but Timber did not set its assignee: The --assignee person cannot be assigned this issue. Nothing was changed. Set them on the board.", problem: true });
		expect(await page.evaluate(`${creates}.length`)).toBe(1);
	}, 30_000);

	test("a label typed in, though no issue on the board has it, is added with Enter, ticked, and sent; Enter there creates nothing", async () => {
		await opened();
		await page.type("Fold long logs");
		await page.click(`dialog.new-issue-dialog input[name="new-label"]`);
		await page.type("needs design");
		await page.press("Enter");
		await page.until(`${DIALOG}.querySelector('input[name=label][value="needs design"]')?.checked === true`, "the typed label showed ticked");
		const after = await page.evaluate<Record<string, unknown>>(`({ open: ${DIALOG}.open, typed: ${DIALOG}.querySelector('input[name="new-label"]').value, creates: ${creates}.length, command: ${DIALOG}.querySelector(".dialog-command").textContent })`);
		expect(after).toEqual({ open: true, typed: "", creates: 0, command: "timber __app-issue-create --tracker=github --title=<title> --label=needs design" });
		await page.click(`dialog.new-issue-dialog button[type=submit]`);
		await page.until(`${DIALOG} == null`, "the dialog closed");
		expect(await page.evaluate(creates)).toEqual([[{ tracker: "github", title: "Fold long logs", body: "", labels: ["needs design"] }]]);
	}, 30_000);
});
