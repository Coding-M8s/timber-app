import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { BUILT_ON_HINT, MERGE_TIMBER_UNREAD } from "../src/mainview/merge-format";
import { browserPath, openPhoneTestPage } from "./support/browser";
import { passRunGuard } from "./support/page-clock";

/*
 * The phone's Merge in (issue 1629) in headless Chrome, for what only a drawn page shows: Timber asked each time the
 * Branch sheet opens, the Rebase sheet's hint leading to Merge in with what Onto holds, and a conflict leading to
 * Changes (./support/phone-merge-page.tsx). Its words and states are in phone-action-screens.test.tsx and merge.test.tsx.
 */

setDefaultTimeout(90_000);

describe.skipIf(browserPath === null)("Merge in on a phone", () => {
	test("a Timber not told of is asked again at the next opening, and the Rebase sheet's hint leads to a merge and its conflicts to Changes", async () => {
		const phone = await openPhoneTestPage("phone-merge-page.tsx");
		const row = (id: string) => `[data-sheet=branch] [data-action-row="${id}"]`;
		const text = (selector: string) => phone.evaluate<string>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ""`);
		const shows = (selector: string, words: string) => phone.until(`document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(words)})`, `${selector} said "${words}"`);
		try {
			await phone.until("window.mergeTest !== undefined", "the page drew");

			await phone.evaluate("window.mergeTest.unanswered(true)");
			await phone.tap("[data-action=branch]");
			await shows(row("merge"), MERGE_TIMBER_UNREAD);
			await phone.tap("[data-sheet=branch] [data-action=cancel]");

			await phone.evaluate("window.mergeTest.unanswered(false)");
			await phone.tap("[data-action=branch]");
			await phone.until(`document.querySelector(${JSON.stringify(`${row("merge")}:not(:disabled)`)})`, "Merge in could be chosen");
			expect(await text(row("merge"))).not.toContain(MERGE_TIMBER_UNREAD);

			await phone.tap(row("rebase"));
			await shows("[data-sheet=rebase]", BUILT_ON_HINT);
			await phone.evaluate(`document.querySelector("[data-field=onto] input").select()`);
			await phone.tap("[data-field=onto] input");
			await phone.evaluate(`document.querySelector("[data-field=onto] input").select()`);
			await phone.type("release");
			await phone.evaluate("document.activeElement.blur()");
			await phone.tap("[data-action=merge-instead]");

			await phone.until(`document.querySelector("[data-sheet=merge]")`, "the merge sheet opened");
			expect(await phone.evaluate<string>(`document.querySelector("[data-field=onto] input").value`)).toBe("release");
			await passRunGuard(phone, "[data-action=run]");
			await phone.tap("[data-action=run]");
			await phone.until(`document.querySelector("[data-action=open-changes]")`, "the conflict offered Changes");
			expect(await phone.evaluate<boolean>(`document.querySelector("[data-action=open-shell]") !== null`)).toBe(true);
			await phone.tap("[data-action=open-changes]");
			await phone.until(`!document.querySelector("[data-sheet=merge]")`, "the sheet closed");
			expect(await phone.evaluate<number>("window.mergeTest.changesShown()")).toBe(1);
		} finally {
			await phone.close();
		}
	});
});
