import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sampleBitbucketMembers } from "../src/mainview/engine/mock-reviewers";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The Pull request tab's Reviewers field suggests who Timber says can review
 * (issue 400), from the mock's samples: nothing shows until a character is
 * typed, Arrow and Enter or a click pick as before, the code owners GitHub
 * asks anyway are named under the field, and on Bitbucket a pick shows the
 * display name while the command passes the account ID. Focus and keys need
 * a real browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const SPIKE = "/work/timber-worktrees/spike-new-idea";
const FIELD = `document.querySelector('input[name="reviewers"]')`;
const OPTIONS = `[...document.querySelectorAll(".reviewer-list [role=option]")].map(option => option.textContent)`;
const COMMAND = `document.querySelector('[aria-label="Command that will run"]').textContent`;
const FORM = `${STORE}.getState().pullRequestForms[${STORE}.getState().repositories.flatMap(r => r.worktrees).find(w => w.path === ${JSON.stringify(SPIKE)}).id]`;

describe.skipIf(browserPath === null || process.platform === "win32")("the Reviewers field in a real browser", () => {
	let page: BrowserPage;

	/** Show the form for the spike worktree afresh, after the engine answers as the test chose. */
	const showForm = async () => {
		await page.evaluate(`(() => {
			const worktree = ${STORE}.getState().repositories.flatMap(r => r.worktrees).find(w => w.path === ${JSON.stringify(SPIKE)});
			${STORE}.select(worktree.id);
			${STORE}.showTab("pull-request");
		})()`);
		await page.until(`${FIELD} !== null && ${FORM}?.suggested.lookup !== null`, "the form showed and Timber answered");
	};

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1280, 900);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("GitHub: nothing shows until a name is typed, then Arrow and Enter, or a click, pick", async () => {
		await showForm();
		expect(await page.evaluate<string>(`document.querySelector(".pull-create").textContent`)).toContain("GitHub asks the code owners for a review anyway: alice and example/core. They are not added here.");
		await page.click('input[name="reviewers"]');
		expect(await page.evaluate<boolean>(`document.querySelector(".reviewer-list") === null`)).toBe(true);
		await page.type("al");
		await page.until(`${OPTIONS}.length > 0`, "the list showed");
		expect(await page.evaluate<string[]>(OPTIONS)).toEqual(["alicecode owner"]);
		await page.press("ArrowDown");
		await page.press("Enter");
		await page.until(`${FIELD}.value === "alice, "`, "Enter picked alice");
		// Not one that was already typed, and no list for the empty name after the pick.
		expect(await page.evaluate<boolean>(`document.querySelector(".reviewer-list") === null`)).toBe(true);
		await page.type("maint");
		await page.until(`${OPTIONS}.length === 1`, "the list narrowed");
		await page.click(".reviewer-list [role=option]");
		await page.until(`${FIELD}.value === "alice, example/maintainers, "`, "the click picked the team");
		expect(await page.evaluate<string>(COMMAND)).toContain("--reviewer alice --reviewer example/maintainers --result-file");
		// The form was not submitted.
		expect(await page.evaluate<boolean>(`${FORM}.running`)).toBe(false);
	}, 60_000);

	test("Bitbucket: a pick shows the display name, the command passes the account ID, and Backspace puts it away", async () => {
		const [priya] = sampleBitbucketMembers;
		await page.evaluate(`(() => {
			${ENGINE}.setReviewers(${JSON.stringify(SPIKE)}, { ok: true, outcome: "found", host: "bitbucket", reviewers: ${JSON.stringify(sampleBitbucketMembers)}, incomplete: [] });
			const worktree = ${STORE}.getState().repositories.flatMap(r => r.worktrees).find(w => w.path === ${JSON.stringify(SPIKE)});
			${STORE}.editPullRequestForm(worktree.id, { reviewers: "" });
			// A new commit reads who can review again.
			${STORE}.startPullRequestForm("/work/timber", { ...worktree, head: "f".repeat(40) });
		})()`);
		await page.until(`${FORM}.suggested.lookup?.host === "bitbucket"`, "Timber answered for Bitbucket");
		await page.click('input[name="reviewers"]');
		// A display name holds a space; only a comma ends it.
		await page.type("Priya Nat");
		await page.until(`${OPTIONS}.length === 1`, "the list showed Priya");
		expect(await page.evaluate<string[]>(OPTIONS)).toEqual(["Priya Natarajandefault reviewer"]);
		await page.press("ArrowDown");
		await page.press("Enter");
		await page.until(`document.querySelector(".reviewer-chip-name")?.textContent === "Priya Natarajan"`, "the chip showed the name");
		expect(await page.evaluate<string>(`${FIELD}.value`)).toBe("");
		expect(await page.evaluate<string>(COMMAND)).toContain(`--reviewer ${priya!.id} --result-file`);
		await page.press("Backspace");
		await page.until(`document.querySelector(".reviewer-chip") === null`, "Backspace put the chip away");
		expect(await page.evaluate<string>(COMMAND)).not.toContain("--reviewer");
		// Its button puts a chip away too.
		await page.type("Sam");
		await page.until(`${OPTIONS}.length === 1`, "the list showed Sam");
		await page.press("ArrowDown");
		await page.press("Enter");
		await page.until(`document.querySelector(".reviewer-chip-name")?.textContent === "Sam Lee"`, "the chip showed Sam");
		await page.click('.reviewer-chip button[aria-label="Remove Sam Lee"]');
		await page.until(`document.querySelector(".reviewer-chip") === null`, "the button put the chip away");
		expect(await page.evaluate<string>(COMMAND)).not.toContain("--reviewer");
	}, 60_000);
});
