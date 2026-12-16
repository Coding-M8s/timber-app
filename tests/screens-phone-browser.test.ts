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
	});
});
