import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sampleBitbucketMembers } from "../src/mainview/engine/mock-reviewers";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The Pull request tab's Reviewers field, a multiselect list of who Timber
 * says can review (issues 400 and 616), from the mock's samples: focus opens
 * the whole list, typing narrows it, checkboxes toggle and keep it open, the
 * keys, the chips, two Bitbucket people of one name, the line while Timber
 * reads, and a failed read on both hosts. Focus and keys need a real
 * browser, so this is skipped where none is installed.
 */

const ENGINE = "window.timberTestEngine";
const SPIKE = "/work/timber-worktrees/spike-new-idea";
const FIELD = `document.querySelector('input[name="reviewers"]')`;
const LIST = `document.querySelector(".reviewer-list")`;
const OPTIONS = `[...document.querySelectorAll(".reviewer-list [role=option]")].map(option => option.textContent)`;
const CHECKED = `[...document.querySelectorAll(".reviewer-list [role=option][aria-selected=true]")].map(option => option.textContent)`;
const CHIPS = `[...document.querySelectorAll(".reviewer-chip-name")].map(chip => chip.textContent)`;
const NOTE = `(document.querySelector(".reviewer-list-note")?.textContent ?? null)`;
const POPUP = `document.querySelector(".reviewer-popup")`;
const MARKED = `document.getElementById(${FIELD}.getAttribute("aria-activedescendant"))?.textContent`;
const COMMAND = `document.querySelector('[aria-label="Command that will run"]').textContent`;
const WORKTREE = `window.timberTestStore.getState().repositories.flatMap(r => r.worktrees).find(w => w.path === ${JSON.stringify(SPIKE)})`;
const FORM = `window.timberTestStore.getState().pullRequestForms[${WORKTREE}.id]`;

describe.skipIf(browserPath === null || process.platform === "win32")("the Reviewers field in a real browser", () => {
	let page: BrowserPage;
	let heads = 0;

	/** Show the spike worktree's form. */
	const showTab = () => page.evaluate(`(() => {
		const store = window.timberTestStore;
		store.select(${WORKTREE}.id);
		store.showTab("pull-request");
	})()`);

	/** Answer the next read as the test chose, empty the form's reviewers, and read again as a new commit does. */
	const answerWith = async (lookup: unknown, what: string) => {
		heads += 1;
		await page.evaluate(`(() => {
			const store = window.timberTestStore;
			${ENGINE}.setReviewers(${JSON.stringify(SPIKE)}, ${JSON.stringify(lookup)});
			store.editPullRequestForm(${WORKTREE}.id, { reviewers: "" });
			store.startPullRequestForm("/work/timber", { ...${WORKTREE}, head: ${JSON.stringify(String(heads).padStart(40, "e"))} });
		})()`);
		await page.until(`${FORM}.suggested.reading === null`, what);
	};

	/** Put the keyboard back on the field, with the list closed and nothing typed. */
	const refocus = async () => {
		await page.evaluate(`document.querySelector('input[name="title"]').focus()`);
		await page.until(`${POPUP} === null`, "the list closed on blur");
		await page.click('input[name="reviewers"]');
		await page.until(`${POPUP} !== null`, "the list opened");
	};

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1280, 900);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("while Timber reads, the list says so and offers the pull requests' reviewers; its answer then shows", async () => {
		await page.evaluate(`${ENGINE}.holdReviewers()`);
		await showTab();
		await page.until(`${FIELD} !== null`, "the form showed");
		expect(await page.evaluate<boolean>(`${FORM}.suggested.lookup === null`)).toBe(true);
		await page.click('input[name="reviewers"]');
		await page.until(`${NOTE} !== null`, "the list opened");
		expect(await page.evaluate<string | null>(NOTE)).toBe("Reading who can review. More may show.");
		expect(await page.evaluate<string[]>(OPTIONS)).toEqual(["alice", "bob", "carol", "example/maintainersteam"]);
		expect(await page.evaluate<string>(`document.querySelector(".reviewer-box [role=status]").textContent`)).toBe("Reading who can review. More may show.");
		// The mark follows the person, not the place, when Timber's answer changes the list.
		await page.press("ArrowDown");
		await page.press("ArrowDown");
		await page.until(`${MARKED} === "bob"`, "bob was marked");
		await page.evaluate(`${ENGINE}.releaseReviewers()`);
		await page.until(`${NOTE} === null && ${OPTIONS}.length > 4`, "Timber answered");
		expect(await page.evaluate<string>(MARKED)).toBe("bob");
		// Who Timber lists first, code owners marked, then the pull requests' reviewers it did not list.
		expect(await page.evaluate<string[]>(OPTIONS)).toEqual([
			"alicecode owner", "example/coreteam, code owner", "bob", "carol", "example/docsteam", "example/maintainersteam", "octo-sam",
		]);
		// Nothing is ever checked for the person, code owners included.
		expect(await page.evaluate<string[]>(CHECKED)).toEqual([]);
	}, 60_000);

	test("GitHub: focus opens the whole list, typing narrows it, and checkboxes, keys, and chips choose", async () => {
		await refocus();
		expect(await page.evaluate<string | null>(`${LIST}.getAttribute("aria-multiselectable")`)).toBe("true");
		expect(await page.evaluate<string | null>(`${FIELD}.getAttribute("aria-expanded")`)).toBe("true");
		// Typing narrows by login or team.
		await page.type("al");
		await page.until(`${OPTIONS}.length === 1`, "the list narrowed");
		expect(await page.evaluate<string[]>(OPTIONS)).toEqual(["alicecode owner"]);
		// Arrow marks, Space checks; the list stays open.
		await page.press("ArrowDown");
		await page.press(" ");
		await page.until(`${CHECKED}.length === 1`, "Space checked alice");
		expect(await page.evaluate<string[]>(CHIPS)).toEqual(["alice"]);
		expect(await page.evaluate<string>(`${FIELD}.value`)).toBe("al");
		expect(await page.evaluate<boolean>(`${LIST} !== null`)).toBe(true);
		// Enter with text typed and none marked marks the first match, and never submits.
		await page.press("Backspace");
		await page.press("Backspace");
		await page.type("core");
		await page.until(`${OPTIONS}.length === 1`, "the list showed the team");
		await page.press("Enter");
		await page.until(`${FIELD}.getAttribute("aria-activedescendant") !== null`, "Enter marked the first match");
		expect(await page.evaluate<boolean>(`${FORM}.running || ${FORM}.reported !== null`)).toBe(false);
		await page.press("Enter");
		await page.until(`${CHIPS}.length === 2`, "Enter checked the team");
		expect(await page.evaluate<string>(COMMAND)).toContain("--reviewer alice --reviewer example/core --result-file");
		// A click on a checked entry unchecks it, and the list stays open.
		for (let index = 0; index < 4; index++) await page.press("Backspace");
		await page.until(`${OPTIONS}.length === 7`, "the whole list showed again");
		await page.click(".reviewer-list [role=option][aria-selected=true]");
		await page.until(`${CHIPS}.length === 1`, "the click unchecked alice");
		expect(await page.evaluate<string[]>(CHIPS)).toEqual(["example/core"]);
		expect(await page.evaluate<boolean>(`${LIST} !== null`)).toBe(true);
		// Escape closes the list, which ArrowDown opens again.
		await page.press("Escape");
		await page.until(`${LIST} === null`, "Escape closed the list");
		await page.press("ArrowDown");
		await page.until(`${LIST} !== null`, "ArrowDown opened it");
		// Text that matches nobody is never a reviewer.
		await page.type("zed");
		await page.until(`${NOTE} === "Nobody listed matches that."`, "nobody matched");
		// A press on the line beside the list keeps it open and what is typed.
		await page.click(".reviewer-list-note");
		expect(await page.evaluate<boolean>(`${POPUP} !== null && ${FIELD}.value === "zed"`)).toBe(true);
		await page.press("Enter");
		expect(await page.evaluate<string>(COMMAND)).not.toContain("zed");
		expect(await page.evaluate<string>(`${FORM}.reviewers`)).toBe("example/core");
		// Backspace in the empty box takes out the last chip.
		// Three take out "zed", the fourth the chip.
		for (let index = 0; index < 4; index++) await page.press("Backspace");
		await page.until(`${CHIPS}.length === 0`, "Backspace took out the chip");
		expect(await page.evaluate<string>(COMMAND)).not.toContain("--reviewer");
		expect(await page.evaluate<boolean>(`${FORM}.running`)).toBe(false);
	}, 60_000);

	test("Enter with the list open marks and never submits; the list opens over the fields below, so one click on the draft switch below takes effect", async () => {
		await refocus();
		await page.press("Enter");
		await page.until(`${MARKED} === "alicecode owner"`, "Enter marked the first entry");
		expect(await page.evaluate<boolean>(`${FORM}.running || ${FORM}.reported !== null`)).toBe(false);
		await page.press("Escape");
		await page.until(`${LIST} === null`, "the list closed");
		const before = await page.evaluate<number>(`document.querySelector('[name="draft"]').getBoundingClientRect().top`);
		await page.press("ArrowDown");
		await page.until(`${LIST} !== null`, "the list opened");
		expect(await page.evaluate<number>(`document.querySelector('[name="draft"]').getBoundingClientRect().top`)).toBe(before);
		// The title above takes one click, and the list closes without moving anything.
		await page.click('input[name="title"]');
		await page.until(`${LIST} === null && document.activeElement?.name === "title"`, "the click focused the title");
		await page.click('[name="draft"]');
		await page.until(`${FORM}.draft === true`, "one click switched draft on");
		await page.click('[name="draft"]');
		await page.until(`${FORM}.draft === false`, "and off");
	}, 60_000);

	test("Bitbucket: default reviewers first, display names, two people of one name told apart, and the account IDs passed", async () => {
		const [priya, alex, alex2, , sam] = sampleBitbucketMembers;
		// Timber's order puts a default reviewer last: the field puts it first.
		const reviewers = [sam, alex, alex2, { ...priya, name: "Priya Natarajan" }];
		await answerWith({ ok: true, outcome: "found", host: "bitbucket", reviewers, incomplete: [] }, "Timber answered for Bitbucket");
		await refocus();
		expect(await page.evaluate<string[]>(OPTIONS)).toEqual(["Priya Natarajandefault reviewer", "Sam Lee", "Alex DoeID ...555555", "Alex DoeID ...0a1b2c"]);
		expect(await page.evaluate<string[]>(CHECKED)).toEqual([]);
		// Both people named Alex Doe, by click; their chips tell them apart.
		await page.click(`.reviewer-list [role=option]:nth-child(3)`);
		await page.click(`.reviewer-list [role=option]:nth-child(4)`);
		await page.until(`${CHIPS}.length === 2`, "both were checked");
		expect(await page.evaluate<string[]>(CHIPS)).toEqual(["Alex Doe (ID ...555555)", "Alex Doe (ID ...0a1b2c)"]);
		// A display name holds a space, which is typed while nothing is marked.
		await page.type("Priya Nat");
		await page.until(`${OPTIONS}.length === 1`, "the list showed Priya");
		await page.press("ArrowDown");
		await page.press("Enter");
		await page.until(`${CHIPS}.length === 3`, "Enter checked Priya");
		expect(await page.evaluate<string>(COMMAND)).toContain(`--reviewer ${alex!.id} --reviewer ${alex2!.id} --reviewer ${priya!.id} --result-file`);
		expect(await page.evaluate<string>(COMMAND)).not.toContain("Natarajan");
		// Its button takes a chip out, and the keyboard goes back to the box.
		await page.click(`.reviewer-chip button[aria-label="Remove Alex Doe (ID ...555555)"]`);
		await page.until(`${CHIPS}.length === 2`, "the button took the chip out");
		expect(await page.evaluate<boolean>(`document.activeElement === ${FIELD}`)).toBe(true);
		expect(await page.evaluate<string>(COMMAND)).toContain(`--reviewer ${alex2!.id} --reviewer ${priya!.id} --result-file`);
	}, 60_000);

	test("a failed read says why: GitHub offers the pull requests' reviewers, Bitbucket nobody, and typing chooses no one", async () => {
		await answerWith({ ok: false, message: "Timber is too old to list reviewers." }, "the read failed");
		await refocus();
		expect(await page.evaluate<string>(`document.querySelector(".pull-create").textContent`)).toContain("Timber could not say who can review, so only reviewers of this repository's pull requests are offered. Timber is too old to list reviewers.");
		expect(await page.evaluate<string[]>(OPTIONS)).toEqual(["alice", "bob", "carol", "example/maintainersteam"]);
		await page.type("zed");
		await page.press("Enter");
		expect(await page.evaluate<string>(COMMAND)).not.toContain("--reviewer");

		await page.evaluate(`(() => {
			const answer = window.timberTestStore.getState().pullRequests["/work/timber"];
			${ENGINE}.setPullRequests("/work/timber", { ...answer, host: "bitbucket" });
		})()`);
		await page.evaluate(`window.timberTestStore.fetchNow("/work/timber")`);
		await answerWith({ ok: true, outcome: "failed", reason: "failed", diagnostic: "Bitbucket could not be reached." }, "the Bitbucket read failed");
		await refocus();
		expect(await page.evaluate<string>(`document.querySelector(".pull-create").textContent`)).toContain("Timber could not say who can review, so nobody is offered. Bitbucket could not be reached.");
		expect(await page.evaluate<string | null>(NOTE)).toBe("Nobody to offer.");
		expect(await page.evaluate<boolean>(`${LIST} === null`)).toBe(true);
		// With only the line showing, the box still says the list is open, and the line is read out.
		expect(await page.evaluate<string | null>(`${FIELD}.getAttribute("aria-expanded")`)).toBe("true");
		expect(await page.evaluate<string>(`document.querySelector(".reviewer-box [role=status]").textContent`)).toBe("Nobody to offer.");
		await page.type("Priya");
		await page.press("Enter");
		expect(await page.evaluate<string>(COMMAND)).not.toContain("--reviewer");
		await page.evaluate(`${ENGINE}.setPullRequests("/work/timber", null)`);
	}, 60_000);
});
