import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The side panel's Bots view in a real browser, over the mock engine: the
 * switch, Close and where the keyboard goes, turning a bot on through its
 * approval, New bot opening its file in the File tab, Retry, and the count
 * on the switch, Connect Slack and the bot's ⋯ menu by keyboard, the
 * Callers picker, and the Slack lines' contrast in Timber Light and Timber
 * Dark. The rest is tested without a window, in
 * bots-panel.test.tsx. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const TIMBER = "/work/timber";
const BOTS_SHOWN = `document.querySelector('[data-view="bots"] [data-bot="bug-fixer"]') !== null`;
const PANEL_HIDDEN = `document.getElementById("chops-panel") === null`;
const BOTS_BUTTON = "#side-panel-rail-bots";
const ACTIVE = `(() => {
	const active = document.activeElement;
	if (!active || active === document.body) return "nothing";
	return active.id || active.getAttribute("aria-label") || active.textContent || active.className;
})()`;
const ROW_STATE = (name: string) => `document.querySelector('[data-bot=${JSON.stringify(name)}]')?.dataset.botState ?? null`;
/** The label of the field that has the keyboard. */
const FIELD_LABEL = `document.activeElement?.closest("label")?.querySelector(".field-label")?.textContent ?? "none"`;
/** The contrast of each named element's text against what is drawn behind it, by WCAG's formula. */
const CONTRAST = (selectors: string) => `(() => {
	const rgb = color => color.match(/[\\d.]+/g).slice(0, 3).map(Number);
	const luminance = ([r, g, b]) => { const c = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b); };
	const background = element => { for (let at = element; at; at = at.parentElement) { const color = getComputedStyle(at).backgroundColor; if (!/rgba\\(.*, 0\\)$/.test(color) && color !== "transparent") return color; } return "rgb(255, 255, 255)"; };
	const ratio = (a, b) => { const [x, y] = [luminance(rgb(a)), luminance(rgb(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
	return Object.fromEntries(Object.entries(${selectors}).map(([name, selector]) => { const element = document.querySelector(selector); return [name, element ? ratio(getComputedStyle(element).color, background(element)) : 0]; }));
})()`;
/** Click the button with exactly this text, as a pointer would. */
const CLICK_TEXT = (text: string) => `[...document.querySelectorAll("button")].find(button => button.textContent === ${JSON.stringify(text)}).click()`;
const SET_VALUE = (selector: string, value: string) => `(() => {
	const field = document.querySelector(${JSON.stringify(selector)});
	Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, ${JSON.stringify(value)});
	field.dispatchEvent(new Event("input", { bubbles: true }));
})()`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the Bots view in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`document.querySelector(${JSON.stringify(BOTS_BUTTON)}) !== null`, "the Bots rail button showed");
		await page.click(BOTS_BUTTON);
		await page.until(BOTS_SHOWN, "the bots were read");
	}, 30_000);

	test("the rail button shows the bots and keeps the keyboard; Close hides the panel and gives the keyboard to the Bots rail button", async () => {
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-bots");
		expect(await page.evaluate<string | null>(ROW_STATE("broken"))).toBe("invalid");
		expect(await page.evaluate<string | null>(ROW_STATE("bug-fixer"))).toBe("off");
		await page.click('[aria-label="Hide the bots panel"]');
		await page.until(PANEL_HIDDEN, "the panel hid");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-bots");
		expect(await page.evaluate<string>(`${STORE}.getState().layout.sidePanel`)).toBe("bots");
	}, 30_000);

	test("Ctrl+Shift+B gives the keyboard to the first bot, or to the first card that needs the person; past three cards the rest wait behind a button (issue 757)", async () => {
		await page.click('[aria-label="Hide the bots panel"]');
		await page.until(PANEL_HIDDEN, "the panel hid");
		await page.press("B", "ctrlShift");
		await page.until(BOTS_SHOWN, "the bots showed");
		const first = await page.evaluate<string>(`document.querySelector('[data-view="bots"] [data-bot]').dataset.bot`);
		await page.until(`document.activeElement?.closest("[data-bot]")?.dataset.bot === ${JSON.stringify(first)}`, "the first bot took the keyboard");
		const item = (key: number) => `{ bot: "review-watcher", key: "${key}", kind: "notify", detail: "Review #${key}", worktree: null, url: "https://example.com/${key}" }`;
		for (const key of [1, 2, 3, 4, 5]) await page.evaluate(`${STORE}.addBotItem(${JSON.stringify(TIMBER)}, ${item(key)})`);
		await page.until(`document.querySelectorAll("[data-bot-item]").length === 3`, "three cards showed");
		expect(await page.evaluate<string>(`document.querySelector(".bots-needs-you-more").textContent`)).toBe("and 2 more");
		await page.press("B", "ctrlShift");
		await page.until(PANEL_HIDDEN, "the panel hid again");
		await page.press("B", "ctrlShift");
		await page.until(`document.activeElement?.closest("[data-bot-item]") !== null`, "the first card took the keyboard");
		await page.click(".bots-needs-you-more");
		await page.until(`document.querySelectorAll("[data-bot-item]").length === 5`, "all five cards showed");
		// The sample repository has more than six bots, so the filter shows, and narrows the list by name.
		expect(await page.evaluate<number>(`document.querySelectorAll('[data-view="bots"] [data-bot]').length`)).toBeGreaterThan(6);
		await page.click('[data-view="bots"] .side-panel-search input');
		await page.type("fixer");
		await page.until(`[...document.querySelectorAll('[data-view="bots"] [data-bot]')].every(row => row.dataset.bot.includes("fixer"))`, "the filter narrowed the list");
		await page.press("Escape");
		await page.until(`document.querySelector('[data-bot="broken"]') !== null`, "Escape cleared the filter");
	}, 30_000);

	test("the last bot's ⋯ menu shows whole in a short window, and in the overlay Escape closes only the menu (issue 757)", async () => {
		const MENU_INSIDE = `(() => {
			const menu = document.querySelector('[role="menu"]');
			if (!menu) return false;
			const box = menu.getBoundingClientRect();
			const inWindow = box.top >= 0 && box.bottom <= window.innerHeight && box.left >= 0 && box.right <= window.innerWidth;
			const hit = document.elementFromPoint(box.left + box.width / 2, box.bottom - 6);
			return inWindow && menu.contains(hit);
		})()`;
		for (const [width, height] of [[1300, 400], [800, 400]] as const) {
			await page.resize(width, height);
			await page.until(BOTS_SHOWN, "the bots still showed");
			// At 800 the panel lies over the workspace and slides in; the menu is placed from where its button is once it stops.
			await page.until(`document.querySelector('[data-view="bots"]').classList.contains("overlay") === ${width === 800}`, "the panel took its place");
			await page.until(`document.getAnimations().length === 0`, "the panel stopped moving");
			const last = `[...document.querySelectorAll('[data-view="bots"] [data-bot] .side-panel-more')].at(-1)`;
			await page.evaluate(`(() => { const button = ${last}; button.scrollIntoView({ block: "end" }); button.focus(); })()`);
			await page.press("Enter");
			await page.until(MENU_INSIDE, `the menu showed whole at ${width} by ${height}`);
			await page.press("Escape");
			await page.until(`document.querySelector('[role="menu"]') === null`, "Escape closed the menu");
			expect(await page.evaluate<boolean>(`document.querySelector('[data-view="bots"]') !== null`)).toBe(true);
			expect(await page.evaluate<boolean>(`document.activeElement === ${last}`)).toBe(true);
		}
		await page.resize(1300, 900);
	}, 30_000);

	test("turning a bot on shows its file, with Cancel focused, and Approve and turn on turns it on", async () => {
		await page.click('[data-bot="bug-fixer"] [role="switch"]');
		await page.until(`document.querySelector(".dialog") !== null && document.body.textContent.includes("Approve bug-fixer?")`, "the approval showed");
		expect(await page.evaluate<boolean>(`document.querySelector(".dialog").textContent.includes("You fix small bugs.")`)).toBe(true);
		expect(await page.evaluate<string>(ACTIVE)).toBe("Cancel");
		// Enter on Cancel approves nothing.
		await page.press("Enter");
		await page.until(`document.querySelector(".dialog") === null`, "the approval closed");
		expect(await page.evaluate<string | null>(ROW_STATE("bug-fixer"))).toBe("off");
		await page.click('[data-bot="bug-fixer"] [role="switch"]');
		await page.until(`document.body.textContent.includes("Approve bug-fixer?")`, "the approval showed again");
		await page.evaluate(CLICK_TEXT("Approve and turn on"));
		await page.until(`${ROW_STATE("bug-fixer")} === "on"`, "the bot turned on");
		expect(await page.evaluate<string | null>(`document.querySelector('[data-bot="bug-fixer"] [role="switch"]').getAttribute("aria-checked")`)).toBe("true");
		expect(await page.evaluate<number>(`window.timberTestEngine.botApprovals()[${JSON.stringify(TIMBER)}].length`)).toBe(1);
	}, 30_000);

	test("a watch bot's row lists its jobs; its approval fits the window with each command and file, and Run now shows the command", async () => {
		const ROW = `document.querySelector('[data-bot="vulnerability-watch"]')`;
		const PAGE_FITS = `document.scrollingElement.scrollHeight <= window.innerHeight`;
		const engine = "window.timberTestEngine";
		await page.resize(1300, 500);
		expect(await page.evaluate<string[]>(`[...${ROW}.querySelectorAll("[data-bot-job]")].map(job => job.dataset.botJob)`)).toEqual(["daily", "urgent"]);
		expect(await page.evaluate<boolean>(PAGE_FITS)).toBe(true);
		await page.evaluate(`${ROW}.querySelector('[role="switch"]').click()`);
		await page.until(`document.querySelector('[data-approve-file="scripts/vulnerabilities.ts"]') !== null`, "the approval showed the file it covers");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll("[data-approve-job] pre")].map(command => command.textContent)`)).toEqual(["bun scripts/vulnerabilities.ts", "bun scripts/vulnerabilities.ts --urgent"]);
		expect(await page.evaluate<boolean>(PAGE_FITS)).toBe(true);
		// Approve stays in view, under the fields that scroll.
		expect(await page.evaluate<boolean>(`(() => { const box = [...document.querySelectorAll("dialog button")].find(button => button.textContent === "Approve and turn on").getBoundingClientRect(); return box.bottom <= window.innerHeight; })()`)).toBe(true);
		await page.evaluate(CLICK_TEXT("Approve and turn on"));
		await page.until(`document.querySelector('[aria-label="Run now: daily of vulnerability-watch"]') !== null`, "Run now showed");
		await page.evaluate(`document.querySelector('[aria-label="Run now: daily of vulnerability-watch"]').click()`);
		await page.until(`document.querySelector('[aria-label="Command that will run"]')?.textContent === "bun scripts/vulnerabilities.ts"`, "the command showed before it ran");
		expect(await page.evaluate<number>(`${engine}.watchRuns().length`)).toBe(0);
		await page.evaluate(`[...document.querySelectorAll("dialog button")].find(button => button.textContent === "Run now").click()`);
		await page.until(`document.querySelector("dialog") === null && ${ROW}.querySelector('[data-bot-job="daily"]').textContent.includes("Last run ")`, "the job ran");
		expect(await page.evaluate<boolean>(PAGE_FITS)).toBe(true);
	}, 30_000);

	test("New bot writes the file from a template and opens it in the primary checkout's File tab", async () => {
		await page.click('[aria-label="New bot"]');
		await page.until(`document.querySelectorAll('input[name="bot-template"]').length === 7`, "the seven templates showed");
		await page.click('input[name="bot-template"][value="planner"]');
		await page.evaluate(SET_VALUE('input[name="bot-name"]', "scout"));
		await page.until(`document.querySelector(".dialog").textContent.includes("timber __app-bot new -- planner scout")`, "the command showed");
		await page.evaluate(CLICK_TEXT("Write bot"));
		await page.until(`(() => { const state = ${STORE}.getState(); const id = state.selection?.worktree; return state.tab === "workspace" && id ? state.files[state.shownDocs[id]]?.path === ".timber/bots/scout.md" : false; })()`, "the file opened");
		expect(await page.evaluate<boolean>(`${STORE}.getState().repositories[0].worktrees.find(worktree => worktree.primary).id === ${STORE}.getState().selection.worktree`)).toBe(true);
		await page.until(`document.querySelector('[data-bot="scout"]') !== null`, "the new bot is listed");
		expect(await page.evaluate<string | null>(ROW_STATE("scout"))).toBe("off");
	}, 30_000);

	test("Retry takes a key off the skip list, and the rail counts the items that need you", async () => {
		await page.evaluate(`${STORE}.skipBotKey(${JSON.stringify(TIMBER)}, "bug-fixer", "88")`);
		await page.evaluate(`${STORE}.addBotItem(${JSON.stringify(TIMBER)}, { bot: "review-watcher", key: "91", kind: "notify", detail: "Review the docs", worktree: null, url: "https://github.com/example/timber/issues/91" })`);
		await page.until(`document.querySelector("#side-panel-rail-bots .side-panel-rail-badge")?.textContent === "1"`, "the rail counted the item");
		await page.click('[data-bot="bug-fixer"] .bots-log-toggle');
		await page.until(`document.querySelector('[aria-label="Retry #88 for bug-fixer"]') !== null`, "the log unfolded with its skip list");
		await page.click('[aria-label="Retry #88 for bug-fixer"]');
		await page.until(`document.querySelector('[data-bot-skip="bug-fixer"]') === null`, "the skip list emptied");
		expect(await page.evaluate<unknown>(`${STORE}.getState().bots[${JSON.stringify(TIMBER)}].skip`)).toEqual({});
		await page.evaluate(CLICK_TEXT("Dismiss"));
		await page.until(`document.querySelector("#side-panel-rail-bots .side-panel-rail-badge") === null`, "the count went");
	}, 30_000);

	test("Connect Slack by keyboard alone: the configuration tokens, then the app's page, then its two tokens", async () => {
		await page.evaluate(`document.querySelector('[aria-label="Connect Slack for slack-triage"]').focus()`);
		await page.press("Enter");
		await page.until(`document.querySelector('[data-slack-step="needs-config"]') !== null`, "Connect Slack asked for the configuration tokens");
		await page.until(`${FIELD_LABEL} === "Access token"`, "the keyboard went to the access token");
		await page.type("xoxe.xoxp-1-access");
		await page.press("Tab");
		expect(await page.evaluate<string>(FIELD_LABEL)).toBe("Refresh token");
		await page.type("xoxe-1-refresh");
		await page.press("Enter");
		await page.until(`document.querySelector('[data-slack-step="created"]') !== null`, "the app was made");
		expect(await page.evaluate<string[]>(`window.timberTestEngine.openedLinks()`)).toContain("https://api.slack.com/apps/A0MOCK0001");
		await page.until(`${FIELD_LABEL}.startsWith("Bot User OAuth Token")`, "the keyboard went to the bot token");
		await page.type(["xo", "xb-1-2-abc"].join(""));
		await page.press("Tab");
		expect(await page.evaluate<string>(ACTIVE)).toBe("Open Install App");
		await page.press("Tab");
		expect(await page.evaluate<string>(FIELD_LABEL)).toStartWith("App-level token");
		await page.type(["xa", "pp-1-A0MOCK0001-3-def"].join(""));
		await page.press("Tab");
		expect(await page.evaluate<string>(ACTIVE)).toBe("Open Basic Information");
		await page.press("Enter");
		expect(await page.evaluate<string[]>(`window.timberTestEngine.openedLinks()`)).toContain("https://api.slack.com/apps/A0MOCK0001/general");
		await page.press("Tab");
		expect(await page.evaluate<string>(ACTIVE)).toBe("Cancel");
		await page.press("Tab");
		expect(await page.evaluate<string>(ACTIVE)).toBe("Connect");
		await page.press("Enter");
		await page.until(`document.querySelector(".slack-connect-dialog") === null`, "the dialog closed");
		await page.until(`document.querySelector('[data-bot="slack-triage"] [data-bot-slack]')?.dataset.botSlack === "connected"`, "the bot is connected");
		expect(await page.evaluate<string>(`JSON.stringify(${STORE}.getState())`)).not.toMatch(/xox|xapp/u);
	}, 30_000);

	test("with a configuration token saved, opening Connect Slack makes the app and opens its page; a bot waiting for its tokens opens nothing", async () => {
		await page.evaluate(`window.timberTestEngine.setSlackConfigSaved(true)`);
		await page.evaluate(`document.querySelector('[aria-label="Connect Slack for slack-triage"]').click()`);
		await page.until(`document.querySelector('[data-slack-step="created"]') !== null`, "the app was made");
		expect(await page.evaluate<string[]>(`window.timberTestEngine.openedLinks()`)).toEqual(["https://api.slack.com/apps/A0MOCK0001"]);
		expect(await page.evaluate<string>(`document.querySelector(".slack-connect-step .dialog-note").textContent`)).toContain("its settings page opened");
		await page.press("Escape");
		await page.until(`document.querySelector(".slack-connect-dialog") === null`, "the dialog closed");
		await page.until(`document.querySelector('[data-bot="slack-triage"] [data-bot-slack="connecting"]') !== null`, "slack-triage is connecting");
		await page.evaluate(`document.querySelector('[aria-label="Connect Slack for slack-triage"]').click()`);
		await page.until(`document.querySelector('[data-slack-step="created"]') !== null`, "the dialog went on from the tokens");
		expect(await page.evaluate<string>(`document.querySelector(".slack-connect-step .dialog-note").textContent`)).toContain("waits for its tokens");
		expect(await page.evaluate<string[]>(`window.timberTestEngine.openedLinks()`)).toEqual(["https://api.slack.com/apps/A0MOCK0001"]);
	}, 30_000);

	test("a start that fails as the dialog opens shows Slack's reason and offers the configuration tokens; Cancel works while it asks", async () => {
		await page.evaluate(`window.timberTestEngine.failSlackStep("start", "The configuration token was refused. Make a new one.")`);
		await page.evaluate(`document.querySelector('[aria-label="Connect Slack for slack-triage"]').click()`);
		await page.until(`document.querySelector('[data-slack-step="needs-config"]') !== null && document.querySelector(".slack-connect-failure") !== null`, "the failure showed with the token fields");
		expect(await page.evaluate<string>(`document.querySelector(".slack-connect-failure").textContent`)).toBe("The configuration token was refused. Make a new one.");
		expect(await page.evaluate<string>(FIELD_LABEL)).toBe("Access token");
		await page.press("Escape");
		await page.until(`document.querySelector(".slack-connect-dialog") === null`, "the dialog closed");
	}, 30_000);

	test("the bot's ⋯ menu holds Edit and the Slack actions, moves by keyboard, and Escape gives the keyboard back", async () => {
		await page.evaluate(`document.querySelector('[aria-label="Actions for slack-fixer"]').focus()`);
		await page.press("Enter");
		await page.until(`document.querySelector('[role="menu"]') !== null`, "the menu opened");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll('[role="menu"] [role^="menuitem"]')].map(item => item.textContent.trim())`)).toEqual(["Edit", "Callers…", "Disconnect Slack"]);
		await page.press("Escape");
		await page.until(`document.querySelector('[role="menu"]') === null`, "the menu closed");
		expect(await page.evaluate<string>(ACTIVE)).toBe("Actions for slack-fixer");
		await page.press("Enter");
		await page.until(`document.querySelector('[role="menu"]') !== null`, "the menu opened again");
		await page.press("ArrowDown");
		await page.until(`document.activeElement?.textContent?.trim() === "Callers…"`, "the keyboard is on Callers");
		await page.press("Enter");
		await page.until(`document.querySelector('[data-slack-member="U0MOCK0003"] input') !== null`, "the workspace's people showed");
		expect(await page.evaluate<boolean>(`document.querySelector('[data-slack-member="U0MOCK0002"] input').disabled`)).toBe(true);
		await page.click('[data-slack-member="U0MOCK0003"] input');
		await page.evaluate(CLICK_TEXT("Add callers"));
		await page.until(`document.querySelector(".slack-callers-dialog") === null`, "the picker closed");
		expect(await page.evaluate<string[]>(`${STORE}.getState().bots[${JSON.stringify(TIMBER)}].list.bots.find(bot => bot.name === "slack-fixer").settings.slack.callers`)).toEqual(["U0MOCK0001", "U0MOCK0002", "U0MOCK0003"]);
	}, 30_000);

	async function showTheme(theme: string) {
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: ${JSON.stringify(theme)} } })`);
		const brightness = `getComputedStyle(document.body).backgroundColor.match(/[\\d.]+/g).slice(0, 3).map(Number).reduce((sum, part) => sum + part, 0)`;
		await page.until(theme === "timber-light" ? `${brightness} > 600` : `${brightness} < 200`, `${theme} showed`);
	}

	test("each Slack line, a lost reason, and Slack's reason in the dialog are readable in Timber Light and Timber Dark", async () => {
		const engine = "window.timberTestEngine";
		// Connected (slack-fixer), owned elsewhere (slack-teammate), not connected (slack-helper), and connecting (slack-triage) at once; then slack-fixer lost.
		await page.evaluate(`(async () => { ${engine}.setSlackConfigSaved(true); await ${STORE}.startSlackConnect(${JSON.stringify(TIMBER)}, "slack-triage"); })()`);
		await page.until(`document.querySelector('[data-bot="slack-triage"] [data-bot-slack="connecting"]') !== null`, "slack-triage is connecting");
		for (const theme of ["timber-light", "timber-dark"]) {
			await showTheme(theme);
			await page.evaluate(`${engine}.setSlackLost(${JSON.stringify(TIMBER)}, "slack-fixer", null)`);
			await page.until(`document.querySelector('[data-bot="slack-fixer"] [data-bot-slack="connected"]') !== null`, "slack-fixer is connected");
			const first = await page.evaluate<Record<string, number>>(CONTRAST(`{ connected: '[data-bot-slack="connected"] .bots-slack-text', ownedElsewhere: '[data-bot-slack="owned-elsewhere"] .bots-slack-text', notConnected: '[data-bot-slack="not-connected"] .bots-slack-text', connecting: '[data-bot-slack="connecting"] .bots-slack-text' }`));
			await page.evaluate(`${engine}.setSlackLost(${JSON.stringify(TIMBER)}, "slack-fixer", "Slack could not be reached.")`);
			await page.until(`document.querySelector('[data-bot-slack="lost"] .bots-slack-reason') !== null`, "slack-fixer lost Slack");
			const second = await page.evaluate<Record<string, number>>(CONTRAST(`{ lost: '[data-bot-slack="lost"] .bots-slack-text', reason: '[data-bot-slack="lost"] .bots-slack-reason' }`));
			for (const [name, ratio] of Object.entries({ ...first, ...second })) expect({ theme, name, readable: ratio >= 4.5 }).toEqual({ theme, name, readable: true });
		}
		await page.evaluate(`${engine}.failSlackStep("start", "Slack refused apps.manifest.create: invalid_manifest.")`);
		await page.evaluate(`document.querySelector('[aria-label="Connect Slack for slack-helper"]').click()`);
		await page.until(`document.querySelector(".slack-connect-failure") !== null`, "Slack's reason showed");
		expect(await page.evaluate<string>(`document.querySelector(".slack-connect-failure").textContent`)).toBe("Slack refused apps.manifest.create: invalid_manifest.");
		for (const theme of ["timber-light", "timber-dark"]) {
			await showTheme(theme);
			const failure = await page.evaluate<Record<string, number>>(CONTRAST(`{ failure: '.slack-connect-failure' }`));
			expect({ theme, readable: failure.failure! >= 4.5 }).toEqual({ theme, readable: true });
			// The failure is red, the theme's error color, over the dialog note's own color (issue 962).
			const colors = await page.evaluate<{ failure: string; error: string }>(`(() => {
				const failure = document.querySelector(".slack-connect-failure");
				const probe = document.createElement("span");
				probe.style.color = "var(--error)";
				failure.parentElement.append(probe);
				const error = getComputedStyle(probe).color;
				probe.remove();
				return { failure: getComputedStyle(failure).color, error };
			})()`);
			expect({ theme, color: colors.failure }).toEqual({ theme, color: colors.error });
		}
	}, 30_000);
});
