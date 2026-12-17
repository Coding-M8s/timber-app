import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { RUN_GUARD_MS } from "../src/phone/run-guard";
import { type PhonePage, browserPath, openPhoneTestPage } from "./support/browser";

/*
 * When Keep on the phone may run (issue 920), on the Arena screen alone in headless Chrome, with every answer, the
 * connection, and the page's clock held by the test (./support/phone-keep-page.tsx). So nothing here waits for a time:
 * a tap is "too soon" because the clock was not moved.
 */

setDefaultTimeout(90_000);

let phone: PhonePage;
const ask = <Value>(call: string) => phone.evaluate<Value>(`window.keepTest.${call}`);
const blocker = () => phone.evaluate<string | null>(`document.querySelector("[data-blocker=sheet]")?.textContent ?? null`);
const notes = () => phone.evaluate<string[]>(`[...document.querySelectorAll("[data-keep-note]")].map(note => note.textContent)`);
/** Press Keep in the page itself, so nothing passes between what is on the screen and the press. Answers how many picks the desktop was asked for by then. */
const pressKeep = () => phone.evaluate<number>(`(document.querySelector("[data-action=keep]").click(), window.keepTest.picks().length)`);
const reading = "Reading the attempts again before keeping one.";
const keepIsOn = () => phone.until(`document.querySelector("[data-action=keep]:not([disabled])")`, "Keep could be pressed");
const blocked = (words: string) => phone.until(`document.querySelector("[data-blocker=sheet]")?.textContent === ${JSON.stringify(words)}`, `the sheet said "${words}"`);
const readsAre = (count: number) => phone.until(`window.keepTest.reads() === ${count}`, `the comparison was asked for ${count} times`);

/** The sheet for claude-1, open and waiting for its read of the comparison, which is the second. */
async function openSheet(change = "{}"): Promise<void> {
	await readsAre(1);
	await ask(`answer(0, ${change})`);
	await phone.until(`document.querySelector("[data-keep=claude-1]")`, "the attempt offered Keep");
	await phone.tap("[data-keep=claude-1]");
	await blocked(reading);
	await readsAre(2);
}

describe.skipIf(browserPath === null)("Keep on the phone's Arena screen", () => {
	beforeEach(async () => {
		phone = await openPhoneTestPage("phone-keep-page.tsx");
		await phone.until("window.keepTest !== undefined", "the page read the demo's arena");
	});
	afterEach(() => phone.close());

	test("a comparison from before the connection went, or of another engine, does not count: Keep waits for a new one, and says what that found", async () => {
		await openSheet();
		expect(await notes()).toContain("An agent sleeps in manual-1. It goes with the worktree, so it cannot be woken again.");
		await ask("answer(1)");
		await keepIsOn();
		await ask("connect(false)");
		expect(await blocker()).toBe("Not connected to Timber, so no attempt can be kept.");
		await ask("connect(true)");
		expect(await blocker()).toBe(reading);
		await readsAre(3);
		// It goes and comes back once more: the answer of the read between does not count either.
		await ask("connect(false)");
		await ask("connect(true)");
		await readsAre(4);
		await ask("answer(2)");
		expect(await blocker()).toBe(reading);
		await ask("answer(3)");
		await keepIsOn();
		await ask("replaceEngine()");
		expect(await blocker()).toBe(reading);
		await readsAre(5);
		await ask(`answer(4, { winner: "codex-1" })`);
		await blocked("codex-1 was already kept in this arena, so claude-1 cannot be kept.");
		await ask(`pass(${RUN_GUARD_MS})`);
		expect(await pressKeep()).toBe(0);
	});

	for (const [what, before, after] of [["the command", "{ takesName: false }", "{ takesName: true }"], ["what is removed", "{}", `{ gone: ["manual-1"] }`]] as const) {
		test(`a press that was on its way when ${what} changed does nothing, and one after it keeps the attempt`, async () => {
			await openSheet(before);
			await ask(`pass(${RUN_GUARD_MS * 3})`);
			await ask(`answer(1, ${after})`);
			await keepIsOn();
			expect(await pressKeep()).toBe(0);
			await ask(`pass(${RUN_GUARD_MS})`);
			expect(await pressKeep()).toBe(1);
			expect(await ask<unknown[]>("picks()")).toEqual([{ repository: "/work/timber", arena: "retry-backoff", winner: "claude-1", takeName: true }]);
		});
	}

	test("edits this phone has not saved in an attempt that goes turn Keep off, also when they were kept after the sheet drew", async () => {
		await openSheet();
		await ask("answer(1)");
		await keepIsOn();
		await ask(`pass(${RUN_GUARD_MS})`);
		await ask(`keepDraftsIn("manual-1")`);
		expect(await pressKeep()).toBe(0);
		await blocked("This phone has edits in manual-1 (gone.ts) that are not saved. Save or discard them first.");
		// Saved or discarded, and the sheet opened again.
		await ask("keepDraftsIn()");
		await phone.tap("[data-action=cancel]");
		await phone.until(`document.querySelector("[data-sheet=keep]") === null`, "the sheet closed");
		await phone.tap("[data-keep=claude-1]");
		await readsAre(3);
		await ask("answer(2)");
		await keepIsOn();
		await ask(`pass(${RUN_GUARD_MS})`);
		expect(await pressKeep()).toBe(1);
	});

	test("an edit of a file that was deleted since can be discarded in the sheet, which turns Keep on, and an edit in a worktree that stays is left alone", async () => {
		await ask(`keepDraftsIn("manual-1")`);
		await ask("keepDraftElsewhere()");
		await openSheet();
		// Not offered while the comparison is read: what goes is not known yet.
		expect(await phone.evaluate(`document.querySelector("[data-action=discard-edits]")`)).toBeNull();
		await ask("answer(1)");
		await blocked("This phone has edits in manual-1 (gone.ts) that are not saved. Save or discard them first.");
		const discard = () => phone.evaluate(`document.querySelector("[data-action=discard-edits]").click()`);
		await discard();
		expect(await ask<string[]>("draftsIn()")).toHaveLength(2);
		await ask(`pass(${RUN_GUARD_MS})`);
		await discard();
		await keepIsOn();
		expect(await ask<string[]>("draftsIn()")).toEqual(["/work/timber"]);
		expect(await phone.evaluate(`document.querySelector("[data-action=discard-edits]")`)).toBeNull();
		// Keep moved under the finger: its first moments begin again.
		expect(await pressKeep()).toBe(0);
		await ask(`pass(${RUN_GUARD_MS})`);
		expect(await pressKeep()).toBe(1);
	});
});
