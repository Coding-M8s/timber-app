import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Picking the orchestrator (issue 1557) in a real browser, over the mock
 * engine: the button with the leading chat's name on the dashboard's card and
 * the board's tile, and the arrow on its chip in the main checkout, open one
 * list of the main checkout's chats, by pointer and by keyboard; a pick
 * changes all three; and the window never scrolls. Skipped where no browser is
 * installed.
 */

const STORE = "window.timberTestStore";
const REPOSITORY = "/work/timber";
const ROW = ".sidebar-global .global-row:has(.orchestration-row-icon)";
const CARD = `[...document.querySelectorAll(".repository-card")].find(card => card.getAttribute("aria-label") === "timber")`;
const PICK = ".orchestrator-picker-button";
const CHIP_PICK = ".session-chip-pick";
const MENU = ".orchestrator-menu";
const entries = `[...document.querySelectorAll("${MENU} [role=menuitemradio]")].map(item => [item.querySelector(".session-menu-label").textContent, item.getAttribute("aria-checked")])`;
const focused = `(document.activeElement?.querySelector(".session-menu-label")?.textContent ?? "")`;

describe.skipIf(browserPath === null || process.platform === "win32")("picking the orchestrator in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1100, 640);
		await page.evaluate(`(async () => {
			await ${STORE}.savePreferences({ showOrchestration: true });
			for (const name of ["one", "two"]) await ${STORE}.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: ${JSON.stringify(REPOSITORY)}, cols: 80, rows: 24, agent: "Claude Code", name });
			// Each says it is at its prompt, as an agent does that can be sent something.
			for (const session of ${STORE}.getState().terminals) window.timberTestEngine.agentStatus(session.id, "state=idle");
		})()`);
		await page.click(ROW);
		await page.until(`(${CARD})?.querySelector("${PICK}") != null`, "the button on timber's card");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const named = () => page.evaluate<string>(`(${CARD}).querySelector(".orchestrator-picker-name").textContent`);
	const windowSize = () => page.evaluate<number[]>(`[document.documentElement.scrollWidth, document.documentElement.scrollHeight]`);

	test("the card's button opens the list by keyboard, the current chat ticked and focused, and the window keeps its size", async () => {
		const current = await named();
		await page.evaluate(`(${CARD}).querySelector("${PICK}").focus()`);
		await page.press("ArrowDown");
		await page.until(`document.querySelector("${MENU}") !== null && ${focused} === ${JSON.stringify(current)}`, "the list, at the current chat");
		const listed = await page.evaluate<[string, string][]>(entries);
		expect(listed.map(([name]) => name).sort()).toEqual(["one", "two"]);
		expect(listed.filter(([, checked]) => checked === "true").map(([name]) => name)).toEqual([current]);
		expect(await windowSize()).toEqual([1100, 640]);
		await page.press("Escape");
		await page.until(`document.querySelector("${MENU}") === null && document.activeElement?.matches("${PICK}")`, "closed, back on the button");
	});

	test("picking another shows what is sent before the press, and then it leads on the card, the tile, and its chip", async () => {
		const other = (await named()) === "one" ? "two" : "one";
		await page.evaluate(`(${CARD}).querySelector("${PICK}").click()`);
		await page.until(`document.querySelector("${MENU}") !== null`, "the list");
		await page.evaluate(`[...document.querySelectorAll("${MENU} [role=menuitemradio]")].find(item => item.textContent.includes(${JSON.stringify(other)})).click()`);
		await page.until(`document.querySelector("dialog[open] .plan-message") !== null`, "the message that will be sent");
		expect(await page.evaluate<string>(`document.querySelector("dialog[open] .dialog-title").textContent`)).toBe(`Make ${other} the orchestrator`);
		expect(await windowSize()).toEqual([1100, 640]);
		await page.evaluate(`[...document.querySelectorAll("dialog[open] button")].find(button => button.textContent === "Make orchestrator").click()`);
		await page.until(`document.querySelector("dialog[open]") === null && (${CARD}).querySelector(".orchestrator-picker-name").textContent === ${JSON.stringify(other)}`, "the card naming it");
		// The row opens its chat in the main checkout, where its chip carries the arrow.
		await page.evaluate(`(${CARD}).querySelector(".dashboard-row-beside .dashboard-row").click()`);
		await page.until(`document.querySelector("${CHIP_PICK}") !== null`, "the arrow on the chip");
		await page.until(`document.activeElement?.classList.contains("xterm-helper-textarea") === true`, "the chat having the keyboard");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll(".session-chip")].filter(chip => chip.querySelector("${CHIP_PICK}") !== null).map(chip => chip.querySelector(".session-name").textContent)`)).toEqual([other]);
		await page.evaluate(`document.querySelector("${CHIP_PICK}").focus()`);
		await page.press("Enter");
		await page.until(`document.querySelector("${MENU}") !== null`, "the list under the chip");
		expect((await page.evaluate<[string, string][]>(entries)).filter(([, checked]) => checked === "true").map(([name]) => name)).toEqual([other]);
		expect(await windowSize()).toEqual([1100, 640]);
		await page.press("Escape");
		await page.click(ROW);
		await page.until(`(${CARD}) !== undefined`, "the dashboard");
		await page.evaluate(`(${CARD}).querySelector(".repository-card-head").click()`);
		await page.until(`document.querySelector(".group-orchestrator ${PICK}") !== null`, "the button on the board's tile");
		expect(await page.evaluate<string>(`document.querySelector(".group-orchestrator .orchestrator-picker-name").textContent`)).toBe(other);
	}, 30_000);

	test("a plan that waits shows above the chat, and under an approved one the list only offers to switch the orchestrator", async () => {
		// The mock takes a command as its reply is read, which has none while the plan waits.
		await page.evaluate(`(async () => {
			const lead = ${STORE}.getState().terminals.find(one => one.orchestrator).id;
			const asked = await window.timberTestEngine.crewCommand(lead, { command: "propose", text: JSON.stringify({ goal: "Tidy up.", tasks: [{ title: "Fix a typo", brief: "Fix it.", branch: "fix-typo" }] }) });
			await window.timberTestEngine.crewReply(asked);
		})()`);
		await page.until(`${STORE}.getState().crewPlans[${JSON.stringify(REPOSITORY)}]?.proposed != null`, "the proposed plan");
		await page.click(ROW);
		await page.until(`(${CARD}) !== undefined`, "the dashboard");
		await page.evaluate(`(${CARD}).querySelector(".dashboard-row-beside .dashboard-row").click()`);
		await page.until(`document.querySelector(".orchestrator-plan-line-text") !== null`, "what waits, above the chat");
		expect(await windowSize()).toEqual([1100, 640]);
		await page.evaluate(`document.querySelector(".orchestrator-plan-line button").click()`);
		const approve = `[...document.querySelectorAll(".crew-plan button")].find(one => one.textContent === "Approve" && !one.disabled)`;
		await page.until(`${approve} !== undefined`, "the plan on the board");
		await page.evaluate(`${approve}.click()`);
		await page.until(`${STORE}.getState().crewPlans[${JSON.stringify(REPOSITORY)}]?.approved !== undefined`, "approved");
		await page.evaluate(`document.querySelector(".group-orchestrator ${PICK}").click()`);
		await page.until(`document.querySelector("${MENU} .orchestrator-menu-note") !== null`, "why nothing can be picked");
		expect(await page.evaluate<boolean>(`[...document.querySelectorAll("${MENU} [role=menuitemradio]")].every(item => item.getAttribute("aria-disabled") === "true")`)).toBe(true);
		await page.evaluate(`[...document.querySelectorAll("${MENU} [role=menuitem]")].find(item => item.textContent.startsWith("Switch orchestrator")).click()`);
		await page.until(`document.querySelector("dialog[open] .dialog-title")?.textContent === "Switch orchestrator"`, "the switch dialog");
		expect(await page.evaluate<number>(`document.querySelector("dialog[open] .dialog-body").children.length`)).toBeGreaterThan(0);
		expect(await windowSize()).toEqual([1100, 640]);
		await page.evaluate(`[...document.querySelectorAll("dialog[open] .dialog-buttons button")].at(-1).click()`);
		await page.until(`document.querySelector("dialog[open]") === null`, "closed");
	}, 30_000);

	test("with Orchestration off nothing of it shows", async () => {
		await page.evaluate(`${STORE}.savePreferences({ showOrchestration: false })`);
		await page.evaluate(`${STORE}.showSession(${STORE}.getState().terminals[0].id)`);
		await page.until(`document.querySelector(".session-chip") !== null`, "the chips");
		expect(await page.evaluate<boolean>(`document.querySelector("${CHIP_PICK}") === null && document.querySelector(".session-orchestrates") === null`)).toBe(true);
	});
});
