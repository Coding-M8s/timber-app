import { afterAll, beforeAll, test } from "bun:test";
import { type PhonePage, openPhoneTestPage } from "./support/browser";
import { describeScreens, expectScreen } from "./support/screens";

/**
 * Screenshot tests of the phone page's Workspace and Terminal screens (issue
 * 928): the phone page's demo on the mock engine's sample repositories
 * (./support/phone-demo-page.tsx), held still, at 390 by 844 with one pixel
 * to a CSS pixel, so the kept images stay small.
 */

describeScreens("the phone page's main screens", () => {
	let phone: PhonePage;

	beforeAll(async () => {
		phone = await openPhoneTestPage("phone-demo-page.tsx", { still: true, scale: 1 });
		await phone.until(`innerWidth === 390 && document.querySelector("[data-screen=workspace] button[data-worktree]") !== null`, "the demo's Workspace showed at a phone's width");
	}, 60_000);

	afterAll(async () => {
		await phone?.close();
	});

	test("Workspace, then a session's Terminal", async () => {
		await expectScreen(phone, "phone-workspace");
		await phone.tap(`button[data-worktree][data-path$="feat-github-issue-lookup"]`);
		await phone.until(`document.querySelector("[data-screen=worktree] [data-session]") !== null`, "the worktree's sessions showed");
		await phone.tap(`[data-screen=worktree] [data-session]`);
		await phone.until(`document.querySelector("[data-screen=terminal] .xterm-rows")?.textContent.trim().length > 0`, "the terminal showed its text");
		await expectScreen(phone, "phone-terminal");

		// The rows down to the cursor's, painted again on their own as late output paints them: the same screen (issue 1478).
		const paintRows = (color: string) => phone.evaluate(`new Promise(done => {
			const rows = [...document.querySelector(".xterm-rows").children];
			const cursor = rows.findIndex(each => each.querySelector(".xterm-cursor"));
			if (cursor < 0) throw new Error("No row has the cursor, so none would be painted again.");
			for (const row of rows.slice(0, cursor + 1)) row.style.background = "${color}";
			requestAnimationFrame(() => requestAnimationFrame(() => done()));
		})`);
		await paintRows("red");
		await paintRows("");
		await expectScreen(phone, "phone-terminal");
	});
});
