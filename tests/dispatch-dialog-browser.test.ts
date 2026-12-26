import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Dispatch (issue 1091) in a real browser, over the mock engine: three
 * issues ticked, one given another agent, the commands read, and one press
 * makes three tiles on the board, which stays in view. Only the dialog's
 * body scrolls. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const TIMBER = JSON.stringify("/work/timber");
const DIALOG = `document.querySelector("dialog.dispatch-dialog[open]")`;
const KEYS = ["TIM-91", "TIM-8", "TIM-80"];
const row = (key: string) => `[...${DIALOG}.querySelectorAll("tbody tr")].find(row => row.querySelector(".dispatch-key").textContent === ${JSON.stringify(key)})`;
const button = (start: string) => `[...${DIALOG}.querySelectorAll("button")].find(one => one.textContent.startsWith(${JSON.stringify(start)}))`;
const commands = `${DIALOG}.querySelector(".dialog-foot .dialog-command").textContent`;

describe.skipIf(browserPath === null || process.platform === "win32")("Dispatch in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1000, 620);
		await page.evaluate(`${STORE}.savePreferences({ showOrchestration: true })`);
		await page.evaluate(`${STORE}.openOrchestration(${TIMBER})`);
		await page.until(`document.querySelector(".orchestration-dispatch") !== null`, "the board's button");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const pickJira = async () => {
		await page.click(".orchestration-dispatch");
		await page.until(`${DIALOG}?.querySelector('select[name="tracker"]') != null`, "the Tracker field");
		await page.evaluate(`(() => { const field = ${DIALOG}.querySelector('select[name="tracker"]'); field.value = "jira"; field.dispatchEvent(new Event("change", { bubbles: true })); })()`);
		await page.until(`${DIALOG}?.querySelector(".dispatch-key")?.textContent.startsWith("TIM-") === true`, "the Jira issues");
	};

	test("only the dialog's body scrolls: the page stays the window's height, and the buttons stay in view", async () => {
		await pickJira();
		const sizes = await page.evaluate<object>(`(() => {
			const body = ${DIALOG}.querySelector(".dialog-body"), press = ${button("Dispatch")}.getBoundingClientRect();
			return { page: document.documentElement.scrollHeight, window: innerHeight, scrolls: body.scrollHeight > body.clientHeight, position: getComputedStyle(body).position, seen: press.bottom <= innerHeight && press.top >= 0, sideways: body.scrollWidth <= body.clientWidth };
		})()`);
		expect(sizes).toEqual({ page: 620, window: 620, scrolls: true, position: "relative", seen: true, sideways: true });
		expect(await page.evaluate<boolean>(`${button("Dispatch")}.disabled`)).toBe(true);
	});

	test("Cancel starts nothing", async () => {
		const count = `${STORE}.getState().repositories.find(one => one.path === ${TIMBER}).worktrees.length`;
		const before = await page.evaluate<number>(count);
		await page.evaluate(`${row("TIM-91")}.querySelector("input").click()`);
		await page.until(`${button("Dispatch 1")} != null`, "the count");
		await page.evaluate(`${button("Cancel")}.click()`);
		await page.until(`${DIALOG} === null`, "the dialog closed");
		await Bun.sleep(300);
		expect(await page.evaluate<number>(count)).toBe(before);
	});

	test("a ticked issue takes a model from the list and an effort, the command shows them, and the page does not scroll (issue 1226)", async () => {
		await pickJira();
		await page.evaluate(`${row("TIM-91")}.querySelector("input").click()`);
		const model = `${row("TIM-91")}.querySelector('input[aria-label^="Model"]')`;
		await page.until(`${model} != null`, "the Model field");
		await page.evaluate(`${model}.focus()`);
		await page.until(`${row("TIM-91")}.querySelector(".model-list") !== null`, "the model list");
		expect(await page.evaluate<object>(`(() => {
			const body = ${DIALOG}.querySelector(".dialog-body"), value = ${DIALOG}.querySelector(".model-value");
			return { page: document.documentElement.scrollHeight, sideways: body.scrollWidth <= body.clientWidth, whole: value.scrollWidth <= value.clientWidth };
		})()`)).toEqual({ page: 620, sideways: true, whole: true });
		await page.type("op");
		await page.press("ArrowDown");
		await page.press("Enter");
		// Enter picked the model, and did not dispatch.
		await page.until(`${model}?.value === "opus"`, "the model picked");
		await page.evaluate(`(() => { const field = ${row("TIM-91")}.querySelector('select[aria-label^="Effort"]'); field.value = "high"; field.dispatchEvent(new Event("change", { bubbles: true })); })()`);
		await page.until(`${DIALOG}.textContent.includes("claude --model opus --effort high")`, "the agent's command");
		// A level belongs to its model: another model starts at its own.
		await page.evaluate(`${model}.focus()`);
		await page.type("x");
		await page.until(`${row("TIM-91")}.querySelector('select[aria-label^="Effort"]').value === ""`, "the level left behind");
		await page.evaluate(`${button("Cancel")}.click()`);
		await page.until(`${DIALOG} === null`, "the dialog closed");
	});

	test("three ticked issues, one with another agent, become three tiles", async () => {
		await pickJira();
		for (const key of KEYS) await page.evaluate(`${row(key)}.querySelector("input").click()`);
		await page.until(`${button("Dispatch 3")}?.disabled === false`, "Dispatch 3");
		expect((await page.evaluate<string>(commands)).split("\n").map(line => line.split(" ").at(-1)).sort()).toEqual(KEYS.map(key => `jira:${key}`).sort());
		await page.evaluate(`(() => { const field = ${row("TIM-8")}.querySelector('select[aria-label^="Agent"]'); field.value = [...field.options].at(-1).value; field.dispatchEvent(new Event("change", { bubbles: true })); })()`);
		const agent = await page.evaluate<string>(`${row("TIM-8")}.querySelector('select[aria-label^="Agent"]').value`);
		await page.evaluate(`${button("Dispatch 3")}.click()`);
		await page.until(`${DIALOG} === null`, "the dialog closed");
		await page.until(`${JSON.stringify(KEYS)}.every(key => [...document.querySelectorAll(".screen-tile")].some(tile => tile.textContent.includes(key)))`, "three tiles");
		expect(await page.evaluate<unknown>(`${STORE}.getState().main`)).toEqual({ kind: "orchestration", repository: "/work/timber" });
		expect(await page.evaluate<string>(`${STORE}.getState().dispatches[${TIMBER}].workers.find(worker => worker.key === "TIM-8").agent`)).toBe(agent);
		await pickJira();
		for (const key of KEYS) expect(await page.evaluate<unknown>(`(() => { const found = ${row(key)}; return found === undefined ? null : [found.querySelector("input").disabled, found.querySelector(".dispatch-note").textContent]; })()`)).toEqual([true, "Has a worktree"]);
	});

	test("with no place free, more issues wait in Queued: Start now starts one, and only the groups scroll", async () => {
		await page.evaluate(`${row("TIM-96")}.querySelector("input").click()`);
		await page.until(`${row("TIM-96")}.querySelector(".dispatch-note").textContent.startsWith("Waits for ")`, "what it waits for");
		await page.evaluate(`${button("Dispatch 1")}.click()`);
		const line = `[...document.querySelectorAll(".orchestration-queued")].find(one => one.textContent.includes("TIM-96"))`;
		await page.until(`${DIALOG} === null && ${line}?.textContent.includes("Waits for ") === true`, "the queued line");
		expect(await page.evaluate<string>(`${line}.querySelector("code").textContent`)).toContain("jira:TIM-96");
		expect(await page.evaluate<object>(`({ page: document.documentElement.scrollHeight, limit: document.querySelector(".orchestration-limit").textContent.startsWith("At most"), sideways: document.querySelector(".orchestration-groups").scrollWidth <= document.querySelector(".orchestration-groups").clientWidth })`)).toEqual({ page: 620, limit: true, sideways: true });
		await page.evaluate(`${line}.querySelector("button").click()`);
		await page.until(`${line} === undefined && [...document.querySelectorAll(".screen-tile")].some(tile => tile.textContent.includes("TIM-96"))`, "its tile");
	});

	test("an issue queued for an agent that became Cursor's is held, and another agent can be given on the board (issue 1232)", async () => {
		const save = (command: string) => `${STORE}.savePreferences({ agents: [...${STORE}.getState().preferences.agents.filter(one => one.name !== "Later"), { name: "Later", command: ${JSON.stringify(command)} }] })`;
		const line = `[...document.querySelectorAll(".orchestration-queued")].find(one => one.textContent.includes("TIM-77"))`;
		await page.evaluate(save("codex"));
		// No place is free by now, so it waits in the queue.
		await page.evaluate(`${STORE}.dispatchIssues({ repository: ${TIMBER}, issues: [{ tracker: "jira", key: "TIM-77", workflow: null, agent: "Later" }] })`);
		await page.until(`${line} !== undefined`, "the queued line");
		await page.evaluate(save("cursor-agent"));
		await page.until(`${line}?.textContent.includes("Dispatch does not start Later.") === true`, "the reason");
		const give = `${line}.querySelector('button[aria-label^="Give it another agent"]')`;
		expect(await page.evaluate<boolean>(`${give}.disabled`)).toBe(true);
		expect(await page.evaluate<boolean>(`${line}.querySelector('button[aria-label^="Start now"]').disabled`)).toBe(true);
		await page.evaluate(`(() => { const field = ${line}.querySelector("select"); field.value = "Codex"; field.dispatchEvent(new Event("change", { bubbles: true })); })()`);
		await page.until(`${give}.disabled === false`, "the agent picked");
		expect(await page.evaluate<object>(`({ page: document.documentElement.scrollHeight, sideways: document.querySelector(".orchestration-groups").scrollWidth <= document.querySelector(".orchestration-groups").clientWidth })`)).toEqual({ page: 620, sideways: true });
		await page.evaluate(`${give}.click()`);
		await page.until(`${line}?.querySelector("select") === null && ${line}.textContent.includes("Codex")`, "the other agent");
	});
});
