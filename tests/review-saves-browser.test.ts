import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * When the Review tab saves a note or an answer (issue 951), in a real
 * browser over the mock engine: typing runs nothing; leaving the field
 * saves it, as do another tab, another worktree, and another round; picking
 * another choice drops a note not saved; Other left with no note shows the
 * saved choice again; a note Timber would refuse stays with the reason; and
 * text being typed stays while a sync brings the review again. Choosing
 * Other puts the cursor in its note (issue 1471). Skipped where no browser
 * is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REVIEWED = "/work/timber-worktrees/feat-github-issue-lookup";
const PANEL = `document.querySelector(".report-tab")`;
const CARD = (title: string) => `[...document.querySelectorAll(".report-finding")].find(card => card.querySelector(".report-finding-title").textContent === ${JSON.stringify(title)})`;
const QUESTION = `document.querySelector(".report-question")`;
const SYNC = `document.querySelector(".report-sync")`;
const decides = `${ENGINE}.reviewRuns().filter(run => run.action === "decide").map(run => run.decision)`;
const reviewedId = `${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === ${JSON.stringify(REVIEWED)}).id`;

describe.skipIf(browserPath === null || process.platform === "win32")("the Review tab saves what was typed", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** Mark an element so a real click can find it; the name moves from any element that had it. */
	async function mark(expression: string, name: string) {
		await page.evaluate(`(() => {
			for (const marked of document.querySelectorAll('[data-test=${JSON.stringify(name)}]')) marked.removeAttribute("data-test");
			(${expression}).setAttribute("data-test", ${JSON.stringify(name)});
		})()`);
		return `[data-test="${name}"]`;
	}
	const choice = (card: string, label: string) => mark(`[...${CARD(card)}.querySelectorAll(".report-choice")].find(choice => choice.textContent === ${JSON.stringify(label)})`, `${card} ${label}`);
	const chosen = (card: string) => page.evaluate<string | null>(`${CARD(card)}.querySelector(".report-choice.chosen")?.textContent ?? null`);
	/** Click into a card's text field and type. */
	async function typeInto(field: string, text: string) {
		await page.click(await mark(field, "field"));
		await page.type(text);
	}
	/** Click on the verdict's sentence, which takes no focus: away from every field. */
	const clickAway = async () => page.click(await mark(`document.querySelector(".report-verdict-text")`, "away"));

	beforeEach(async () => {
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`${STORE}.select(${reviewedId})`);
		await page.until(`document.querySelector("#tab-review") != null`, "the Review tab showed");
		await page.click("#tab-review");
		await page.until(`${PANEL} != null && ${SYNC}?.classList.contains("in-step")`, "the review showed, synced once");
	}, 30_000);

	test("Leave, then Other with a note, then a click away saves Other with its note; typing ran nothing", async () => {
		await page.click(await choice("No test for a slow remote", "Leave"));
		await page.until(`${decides}.length === 1`, "Leave was saved");
		await page.click(await choice("No test for a slow remote", "Other"));
		await typeInto(`${CARD("No test for a slow remote")}.querySelector("textarea")`, "-x first, then the test");
		expect(await page.evaluate(`${decides}.length`)).toBe(1);
		await clickAway();
		await page.until(`${decides}.length === 2`, "Other was saved");
		expect(await page.evaluate(`${decides}.at(-1)`)).toEqual({ kind: "finding", slug: "slow-remote-test", pick: "other", note: "-x first, then the test" });
		expect(await chosen("No test for a slow remote")).toBe("Other");
		// Leaving again with the same note runs nothing more.
		await page.click(await mark(`${CARD("No test for a slow remote")}.querySelector("textarea")`, "again"));
		await clickAway();
		await page.until(`${CARD("No test for a slow remote")}.querySelector(".report-pending") == null`, "the save ended");
		expect(await page.evaluate(`${decides}.length`)).toBe(2);
		expect(await page.evaluate(`${CARD("No test for a slow remote")}.querySelector("textarea").value`)).toBe("-x first, then the test");
	}, 30_000);

	test("picking another choice after typing a note runs only that choice", async () => {
		await page.click(await choice("No test for a slow remote", "Other"));
		await typeInto(`${CARD("No test for a slow remote")}.querySelector("textarea")`, "Not this");
		await page.click(await choice("No test for a slow remote", "Leave"));
		await page.until(`${decides}.length === 1`, "Leave was saved");
		await clickAway();
		expect(await page.evaluate(decides)).toEqual([{ kind: "finding", slug: "slow-remote-test", pick: "leave", note: null }]);
		expect(await chosen("No test for a slow remote")).toBe("Leave");
		// On a finding with no fix the field stays, empty again, and leaving it runs nothing.
		await typeInto(`${CARD("Lookups are not cached")}.querySelector("textarea")`, "Not this either");
		await page.click(await choice("Lookups are not cached", "Leave"));
		await page.until(`${decides}.length === 2`, "Leave was saved");
		expect(await page.evaluate(`${CARD("Lookups are not cached")}.querySelector("textarea").value`)).toBe("");
		await clickAway();
		expect(await page.evaluate(`${decides}.at(-1)`)).toEqual({ kind: "finding", slug: "lookup-cache", pick: "leave", note: null });
		expect(await page.evaluate(`${decides}.length`)).toBe(2);
	}, 30_000);

	test("Other left with no note shows the saved choice again, and runs nothing", async () => {
		await page.click(await choice("No test for a slow remote", "Leave"));
		await page.until(`${decides}.length === 1`, "Leave was saved");
		await page.click(await choice("No test for a slow remote", "Other"));
		expect(await chosen("No test for a slow remote")).toBe("Other");
		await clickAway();
		await page.until(`${CARD("No test for a slow remote")}.querySelector(".report-choice.chosen")?.textContent === "Leave"`, "Leave showed again");
		expect(await page.evaluate(`${CARD("No test for a slow remote")}.querySelector("textarea")`)).toBeNull();
		expect(await page.evaluate(`${decides}.length`)).toBe(1);
	}, 30_000);

	test("a finding with no fix, and a question's answer, save when left", async () => {
		await typeInto(`${CARD("Lookups are not cached")}.querySelector("textarea")`, "Cache for a minute");
		await clickAway();
		await page.until(`${decides}.length === 1`, "the note was saved");
		expect(await chosen("Lookups are not cached")).toBe("Other");
		await typeInto(`${QUESTION}.querySelector("textarea")`, "Keep the last answer.");
		expect(await page.evaluate(`${decides}.length`)).toBe(1);
		await clickAway();
		await page.until(`${decides}.length === 2`, "the answer was saved");
		expect(await page.evaluate(decides)).toEqual([
			{ kind: "finding", slug: "lookup-cache", pick: "other", note: "Cache for a minute" },
			{ kind: "question", slug: "offline-lookup", answer: "Keep the last answer." },
		]);
	}, 30_000);

	test("another tab, another worktree, or another round shown with no click saves what was typed", async () => {
		await typeInto(`${QUESTION}.querySelector("textarea")`, "Tab");
		await page.evaluate(`${STORE}.showTab("workspace")`);
		await page.until(`${decides}.length === 1`, "the tab change saved it");
		await page.click("#tab-review");
		await page.until(`${PANEL} != null`, "the review showed again");
		await page.until(`${QUESTION}.querySelector("textarea").value === "Tab"`, "the saved answer showed");

		await typeInto(`${CARD("Lookups are not cached")}.querySelector("textarea")`, "Worktree");
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === "/work/timber").id)`);
		await page.until(`${decides}.length === 2`, "the worktree change saved it");
		expect(await page.evaluate(`${decides}.at(-1)`)).toEqual({ kind: "finding", slug: "lookup-cache", pick: "other", note: "Worktree" });

		await page.evaluate(`${STORE}.select(${reviewedId})`);
		await page.click("#tab-review");
		await page.until(`${PANEL} != null && ${QUESTION} != null`, "the review showed again");
		await typeInto(`${QUESTION}.querySelector("textarea")`, " and round");
		await page.evaluate(`${STORE}.showReviewRound(${reviewedId}, 1)`);
		await page.until(`${decides}.length === 3`, "the round change saved it");
		expect(await page.evaluate(`${decides}.at(-1)`)).toEqual({ kind: "question", slug: "offline-lookup", answer: "Tab and round" });
		expect(await page.evaluate(`${STORE}.getState().reviewTextHeld`)).toBe(0);
	}, 30_000);

	test("a note Timber would refuse stays with the reason, and a sync keeps text being typed", async () => {
		await page.click(await choice("No test for a slow remote", "Other"));
		await page.click(await mark(`${CARD("No test for a slow remote")}.querySelector("textarea")`, "long"));
		await page.evaluate(`(() => {
			const field = ${CARD("No test for a slow remote")}.querySelector("textarea");
			Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(field, "x".repeat(20001));
			field.dispatchEvent(new Event("input", { bubbles: true }));
		})()`);
		await clickAway();
		await page.until(`${CARD("No test for a slow remote")}.querySelector(".report-problem")?.textContent === "The note is longer than 20,000 characters."`, "the reason showed");
		expect(await page.evaluate(`${decides}.length`)).toBe(0);
		expect(await chosen("No test for a slow remote")).toBe("Other");
		expect(await page.evaluate(`${CARD("No test for a slow remote")}.querySelector("textarea").value.length`)).toBe(20001);

		await typeInto(`${QUESTION}.querySelector("textarea")`, "Halfway");
		await page.evaluate(`${ENGINE}.addReviewViewer(${JSON.stringify(REVIEWED)}, { login: "dee-ray", answers: { "offline-lookup": "Fail fast." } })`);
		await page.evaluate(`${STORE}.syncReview(${reviewedId})`);
		await page.until(`[...${QUESTION}.querySelectorAll(".report-answers li")].some(item => item.textContent.includes("Fail fast."))`, "the sync brought another answer");
		expect(await page.evaluate(`${QUESTION}.querySelector("textarea").value`)).toBe("Halfway");
		expect(await page.evaluate(`document.activeElement === ${QUESTION}.querySelector("textarea")`)).toBe(true);
	}, 30_000);

	test("the fetch that opening the tab starts (issue 896) keeps the scroll position and text being typed", async () => {
		// A failed sync leaves nothing fresh, so the next opening fetches at once.
		await page.evaluate(`${ENGINE}.failReviewPush(${JSON.stringify(REVIEWED)}, "offline")`);
		await page.evaluate(`${STORE}.syncReview(${reviewedId})`);
		await page.until(`${SYNC}?.classList.contains("failed")`, "the sync failed");
		await page.evaluate(`${ENGINE}.failReviewPush(${JSON.stringify(REVIEWED)}, null)`);
		const syncs = `${ENGINE}.reviewRuns().filter(run => run.action === "sync").length`;
		const before = await page.evaluate<number>(syncs);
		await page.click("#tab-workspace");
		await page.evaluate(`${ENGINE}.holdReviewWrites(); ${ENGINE}.addReviewViewer(${JSON.stringify(REVIEWED)}, { login: "dee-ray", answers: { "offline-lookup": "Fail fast." } })`);
		await page.click("#tab-review");
		await page.until(`${SYNC}?.classList.contains("syncing")`, "the sync bar showed the fetch");
		expect(await page.evaluate<number>(syncs)).toBe(before + 1);
		await typeInto(`${QUESTION}.querySelector("textarea")`, "Halfway");
		await page.evaluate(`${PANEL}.scrollTop = 120`);
		const scrolled = await page.evaluate<number>(`${PANEL}.scrollTop`);
		expect(scrolled).toBeGreaterThan(0);
		await page.evaluate(`${ENGINE}.releaseReviewWrites()`);
		await page.until(`[...${QUESTION}.querySelectorAll(".report-answers li")].some(item => item.textContent.includes("Fail fast."))`, "the fetch brought another answer");
		expect(await page.evaluate(`${QUESTION}.querySelector("textarea").value`)).toBe("Halfway");
		expect(await page.evaluate(`document.activeElement === ${QUESTION}.querySelector("textarea")`)).toBe(true);
		expect(await page.evaluate<number>(`${PANEL}.scrollTop`)).toBe(scrolled);
	}, 30_000);

	test("a press inside the row on a spot that takes no focus, then a click away, saves the note", async () => {
		await page.click(await choice("No test for a slow remote", "Other"));
		await typeInto(`${CARD("No test for a slow remote")}.querySelector("textarea")`, "Use -x");
		await page.click(await mark(`${CARD("No test for a slow remote")}.querySelector(".report-choices .report-field-label")`, "label"));
		await page.until(`${decides}.length === 1`, "the note was saved");
		await clickAway();
		expect(await page.evaluate(decides)).toEqual([{ kind: "finding", slug: "slow-remote-test", pick: "other", note: "Use -x" }]);
		expect(await page.evaluate(`${STORE}.getState().reviewTextHeld`)).toBe(0);
	}, 30_000);

	test("Tab out of the answer saves it; Save keeps working; a save that fails stays with Retry and the text", async () => {
		await typeInto(`${QUESTION}.querySelector("textarea")`, "By keyboard");
		// Tab moves to Save, inside the field's group: nothing yet. Tab again leaves it.
		await page.press("Tab");
		expect(await page.evaluate(`${decides}.length`)).toBe(0);
		await page.press("Tab");
		await page.until(`${decides}.length === 1`, "leaving by keyboard saved it");
		expect(await page.evaluate(`${decides}.at(-1)`)).toEqual({ kind: "question", slug: "offline-lookup", answer: "By keyboard" });

		await page.evaluate(`${ENGINE}.failReviewDecisions("The ref moved.")`);
		await typeInto(`${QUESTION}.querySelector("textarea")`, " again");
		await page.click(await mark(`[...${QUESTION}.querySelectorAll("button")].find(button => button.textContent === "Save")`, "save"));
		await page.until(`${QUESTION}.querySelector(".report-pending.failed") != null`, "the failure showed");
		expect(await page.evaluate(`${QUESTION}.querySelector(".report-pending.failed").textContent`)).toBe("Not saved: The ref moved.Retry");
		expect(await page.evaluate(`${QUESTION}.querySelector("textarea").value`)).toBe("By keyboard again");
		// Leaving again with the same text does not run it again; Retry does.
		await page.click(await mark(`${QUESTION}.querySelector("textarea")`, "answer"));
		await clickAway();
		expect(await page.evaluate(`${decides}.length`)).toBe(2);
		await page.evaluate(`${ENGINE}.failReviewDecisions(null)`);
		await page.click(await mark(`${QUESTION}.querySelector(".report-pending.failed button")`, "retry"));
		await page.until(`${decides}.length === 3 && ${QUESTION}.querySelector(".report-pending") == null`, "Retry saved it");
		expect(await page.evaluate(`${decides}.at(-1)`)).toEqual({ kind: "question", slug: "offline-lookup", answer: "By keyboard again" });
	}, 30_000);

	const SLOW = "No test for a slow remote";
	const noteOf = (card: string) => `${CARD(card)}.querySelector("textarea")`;
	const radioOf = (card: string, label: string) => `[...${CARD(card)}.querySelectorAll(".report-choice")].find(choice => choice.textContent === ${JSON.stringify(label)}).querySelector("input")`;
	const hasFocus = (expression: string) => page.evaluate<boolean>(`document.activeElement === ${expression}`);
	/** Wait for a card's note to take the cursor, which it does a moment after the click. */
	const focused = (card: string) => page.until(`document.activeElement === ${noteOf(card)}`, "the cursor went to the note");
	const inNote = () => page.evaluate<boolean>(`document.activeElement?.tagName === "TEXTAREA"`);
	const caret = (card: string) => page.evaluate<[number, number]>(`[${noteOf(card)}.selectionStart, ${noteOf(card)}.selectionEnd]`);

	test("clicking Other, or Space on it, puts the cursor in its note and saves nothing (issue 1471)", async () => {
		const other = await choice(SLOW, "Other");
		// Mid view, so moving to the note scrolls nothing from under the pointer.
		await page.evaluate(`document.querySelector(${JSON.stringify(other)}).scrollIntoView({ block: "center" })`);
		await page.click(other);
		await focused(SLOW);
		// The pointer is still on Other, so its hint stays under the row.
		expect(await page.evaluate(`${CARD(SLOW)}.querySelector(".report-command").textContent`)).toBe("Write what to do. It is saved when you leave the note, or with Save.");
		// Left empty: the saved choice, none, shows again.
		await clickAway();
		await page.until(`${noteOf(SLOW)} == null`, "the empty note went");
		expect(await chosen(SLOW)).toBeNull();

		await page.evaluate(`${radioOf(SLOW, "Other")}.focus()`);
		await page.press(" ");
		await focused(SLOW);
		expect(await page.evaluate(`${decides}.length`)).toBe(0);
	}, 30_000);

	test("a click that gives the radio no focus, as in WebKit on macOS, still reaches the note (issue 1471)", async () => {
		// The label picks its radio and focuses nothing, in place of the browser's own label click.
		await page.evaluate(`(() => {
			const label = ${radioOf(SLOW, "Other")}.closest("label");
			label.addEventListener("click", event => {
				if (event.target !== label) return;
				event.preventDefault();
				label.querySelector("input").click();
			});
		})()`);
		const other = await choice(SLOW, "Other");
		// On the label's text, not the radio: its right half.
		const at = await page.evaluate<{ x: number; y: number }>(`(() => {
			const label = document.querySelector(${JSON.stringify(other)});
			label.scrollIntoView({ block: "center" });
			const box = label.getBoundingClientRect();
			return { x: box.right - 6, y: box.top + box.height / 2 };
		})()`);
		await page.clickAt(at);
		await focused(SLOW);
		expect(await chosen(SLOW)).toBe("Other");
	}, 30_000);

	test("a finding with no fix, and Other already chosen, take the cursor after the saved note (issue 1471)", async () => {
		const card = "Lookups are not cached";
		await page.click(await choice(card, "Other"));
		await focused(card);
		await page.type("Cache for a minute");
		await clickAway();
		await page.until(`${decides}.length === 1`, "the note was saved");
		await page.until(`${CARD(card)}.querySelector(".report-pending") == null`, "the save ended");

		await page.evaluate(`${noteOf(card)}.setSelectionRange(0, 0)`);
		await page.click(await choice(card, "Other"));
		await focused(card);
		expect(await caret(card)).toEqual([18, 18]);
		await clickAway();
		expect(await page.evaluate(`${decides}.length`)).toBe(1);
	}, 30_000);

	test("arrowing onto Other leaves the cursor on the choices, and Tab reaches the note (issue 1471)", async () => {
		await page.click(await choice(SLOW, "Leave"));
		await page.until(`${decides}.length === 1`, "Leave was saved");
		await page.press("ArrowRight");
		await page.until(`${CARD(SLOW)}.querySelector(".report-choice.chosen")?.textContent === "Other"`, "the arrow chose Other");
		expect(await hasFocus(radioOf(SLOW, "Other"))).toBe(true);
		await page.press("Tab");
		expect(await hasFocus(noteOf(SLOW))).toBe(true);
		// Back on the choices, Space moves to the note: the arrow is over.
		await page.press("Tab", "shift");
		await page.press(" ");
		await focused(SLOW);
		expect(await page.evaluate(`${decides}.length`)).toBe(1);
	}, 30_000);

	test("a sync, another round, or the tab opened again never moves the cursor into a note (issue 1471)", async () => {
		await page.click(await choice(SLOW, "Other"));
		await focused(SLOW);
		await page.type("Use -x");
		await clickAway();
		await page.until(`${decides}.length === 1`, "the note was saved");

		await page.evaluate(`${ENGINE}.addReviewViewer(${JSON.stringify(REVIEWED)}, { login: "dee-ray", answers: { "offline-lookup": "Fail fast." } })`);
		await page.evaluate(`${STORE}.syncReview(${reviewedId})`);
		await page.until(`[...${QUESTION}.querySelectorAll(".report-answers li")].some(item => item.textContent.includes("Fail fast."))`, "the sync brought another answer");
		expect(await inNote()).toBe(false);

		await page.evaluate(`${STORE}.showReviewRound(${reviewedId}, 1)`);
		await page.until(`${PANEL}.querySelector(".report-older") != null`, "round 1 showed");
		await page.evaluate(`${STORE}.showReviewRound(${reviewedId}, 2)`);
		await page.until(`${PANEL}.querySelector(".report-older") == null && ${noteOf(SLOW)}?.value === "Use -x"`, "round 2 showed again");
		expect(await inNote()).toBe(false);

		await page.click("#tab-workspace");
		await page.click("#tab-review");
		await page.until(`${PANEL} != null && ${noteOf(SLOW)}?.value === "Use -x"`, "the review showed again");
		expect(await inNote()).toBe(false);
	}, 30_000);
});
