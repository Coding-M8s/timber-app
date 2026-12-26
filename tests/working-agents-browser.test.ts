import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The title bar's working agents (issue 561) in a real browser: the button
 * opens a menu of the working agents in two repositories, longest working
 * first, with the keyboard on its first entry; the arrows move and wrap,
 * Escape closes it and gives the keyboard back to the button, a press
 * outside closes it, and Enter reveals the chosen agent, its sidebar row
 * scrolled into sight. Ctrl+Shift+M goes through the same agents in the same
 * order and wraps. A session that needs you stays out. Focus and real keys
 * need a browser, so this is skipped where none is installed.
 */

const DOCS = "/work/docs-site";
const AGENT = "/work/docs-site/.claude/worktrees/agent-b7e09f1233aa4c21";
const API = "/work/api-server";
const TIMBER = "/work/timber";

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const SIDEBAR = `document.querySelector(".sidebar .groups")`;
const ITEM = (path: string) => `document.querySelector(${JSON.stringify(`.sidebar [data-worktree-path="${path}"]`)})`;
const idOf = (path: string) => `${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === ${JSON.stringify(path)}).id`;
const ON_SCREEN = `(() => { const state = ${STORE}.getState(); const worktree = state.selection && state.selection.worktree; return state.tab === "workspace" && worktree ? state.shownSessions[worktree] ?? null : null; })()`;
const IN_TERMINAL = `document.activeElement?.closest(".terminal-screen")?.getAttribute("data-drop-session") ?? null`;
const MENU = `document.querySelector('[role="menu"][aria-label="Working agents"]')`;
const ITEMS = `[...${MENU}.querySelectorAll('[role="menuitem"]')]`;
const FOCUSED_INDEX = `${ITEMS}.indexOf(document.activeElement)`;

describe.skipIf(browserPath === null || process.platform === "win32")("the working agents' button, menu, and shortcut", () => {
	let page: BrowserPage;
	let ids: { docs: string; api: string; waiting: string };

	beforeAll(async () => {
		page = await openSidebarPage("browser-sample-page.tsx");
		await page.resize(1200, 560);
		ids = await page.evaluate(`(async () => {
			const store = ${STORE};
			const engine = ${ENGINE};
			const open = async (repository, worktree, agent) => {
				await store.openTerminal({ repository, worktree, cols: 80, rows: 24, agent });
				return store.getState().terminals.at(-1).id;
			};
			const docs = await open(${JSON.stringify(DOCS)}, ${JSON.stringify(AGENT)}, "Codex");
			const api = await open(${JSON.stringify(API)}, ${JSON.stringify(API)}, "Claude Code");
			const waiting = await open(${JSON.stringify(TIMBER)}, ${JSON.stringify(TIMBER)}, "Codex");
			// docs-site starts working first, then api-server; the timber one needs you.
			engine.agentStatus(docs, "state=working");
			await new Promise(done => setTimeout(done, 20));
			engine.agentStatus(api, "state=working");
			engine.agentStatus(waiting, "state=blocked:kind=permission");
			return { docs, api, waiting };
		})()`);
		await page.until(`document.querySelector(".titlebar-working")?.textContent === "2 working"`, "the title bar showed two working agents");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** Select the timber primary checkout, collapse docs-site so the agent's row is hidden, and scroll the sidebar to the top. */
	async function hideTheRow() {
		await page.evaluate(`(() => {
			const store = ${STORE};
			store.select(${idOf(TIMBER)});
			if (!store.getState().layout.collapsed.includes(${JSON.stringify(DOCS)})) store.toggleGroup(${JSON.stringify(DOCS)});
		})()`);
		await page.until(`${ITEM(AGENT)} === null`, "the agent's row was hidden");
		await page.evaluate(`${SIDEBAR}.scrollTop = 0`);
	}

	test("the menu lists the working agents only, longest working first, with the keyboard on the first", async () => {
		await page.click(".titlebar-working");
		await page.until(`${MENU} !== null && ${FOCUSED_INDEX} === 0`, "the menu opened with its first entry focused");
		expect(await page.evaluate<string>(`document.querySelector(".titlebar-working").getAttribute("aria-expanded")`)).toBe("true");
		expect(await page.evaluate<boolean>(`document.querySelector(".titlebar-working").getAttribute("aria-controls") === ${MENU}.id`)).toBe(true);
		const rows = await page.evaluate<string[]>(`${ITEMS}.map(item => item.querySelector(".working-menu-where").textContent)`);
		expect(rows).toHaveLength(2);
		expect(rows[0]!.startsWith("docs-site / ")).toBe(true);
		expect(rows[1]).toBe("api-server / main");
		// Each shows how long it has worked.
		expect(await page.evaluate<boolean>(`${ITEMS}.every(item => /^\\d+(s|m)$/.test(item.querySelector(".working-menu-time").textContent))`)).toBe(true);
		// The arrows move and wrap.
		await page.press("ArrowDown");
		expect(await page.evaluate<number>(FOCUSED_INDEX)).toBe(1);
		await page.press("ArrowDown");
		expect(await page.evaluate<number>(FOCUSED_INDEX)).toBe(0);
		await page.press("ArrowUp");
		expect(await page.evaluate<number>(FOCUSED_INDEX)).toBe(1);
		// Escape closes it and gives the keyboard back to the button.
		await page.press("Escape");
		await page.until(`${MENU} === null`, "Escape closed the menu");
		expect(await page.evaluate<boolean>(`document.activeElement === document.querySelector(".titlebar-working")`)).toBe(true);
		expect(await page.evaluate<string>(`document.querySelector(".titlebar-working").getAttribute("aria-expanded")`)).toBe("false");
	});

	test("Down on the button opens the menu, and Home and End jump", async () => {
		await page.evaluate(`document.querySelector(".titlebar-working").focus()`);
		await page.press("ArrowDown");
		await page.until(`${MENU} !== null && ${FOCUSED_INDEX} === 0`, "Down opened the menu at its first entry");
		await page.press("End");
		expect(await page.evaluate<number>(FOCUSED_INDEX)).toBe(1);
		await page.press("Home");
		expect(await page.evaluate<number>(FOCUSED_INDEX)).toBe(0);
		await page.press("Escape");
		await page.until(`${MENU} === null`, "Escape closed the menu");
	});

	test("an agent that stops while its entry has the keyboard hands it to the next, and the keys still work", async () => {
		const extra = await page.evaluate<string>(`(async () => {
			await ${STORE}.openTerminal({ repository: ${JSON.stringify(API)}, worktree: ${JSON.stringify(API)}, cols: 80, rows: 24, agent: "Codex" });
			const id = ${STORE}.getState().terminals.at(-1).id;
			${ENGINE}.agentStatus(id, "state=working");
			return id;
		})()`);
		await page.until(`document.querySelector(".titlebar-working")?.textContent === "3 working"`, "a third agent works");
		await page.click(".titlebar-working");
		await page.until(`${MENU} !== null && ${FOCUSED_INDEX} === 0`, "the menu opened");
		await page.press("End");
		expect(await page.evaluate<number>(FOCUSED_INDEX)).toBe(2);
		await page.evaluate(`${ENGINE}.agentStatus(${JSON.stringify(extra)}, "state=done")`);
		await page.until(`${MENU} !== null && ${ITEMS}.length === 2 && ${FOCUSED_INDEX} === 0`, "the first entry took the keyboard");
		await page.press("Escape");
		await page.until(`${MENU} === null`, "Escape still closed the menu");
		await page.evaluate(`${STORE}.closeTerminal(${JSON.stringify(extra)})`);
		await page.until(`document.querySelector(".titlebar-working")?.textContent === "2 working"`, "back to two");
	});

	test("an agent typed into a Terminal chip is listed while it works, with its mark and its name said, and leaves when it exits (issue 693)", async () => {
		const typed = await page.evaluate<string>(`(async () => {
			await ${STORE}.openTerminal({ repository: ${JSON.stringify(API)}, worktree: ${JSON.stringify(API)}, cols: 80, rows: 24 });
			const id = ${STORE}.getState().terminals.at(-1).id;
			${STORE}.writeTerminal(id, "codex\\r");
			return id;
		})()`);
		// Closed even when a step fails, so the later tests still see two working agents.
		try {
			await page.until(`${STORE}.getState().terminals.find(one => one.id === ${JSON.stringify(typed)})?.typed?.program === "codex"`, "Codex was typed");
			await page.evaluate(`${STORE}.writeTerminal(${JSON.stringify(typed)}, "fix the tests\\r")`);
			await page.until(`document.querySelector(".titlebar-working")?.textContent === "3 working"`, "the typed agent works");
			await page.click(".titlebar-working");
			await page.until(`${MENU} !== null && ${FOCUSED_INDEX} === 0`, "the menu opened");
			await page.press("End");
			expect(await page.evaluate<number>(FOCUSED_INDEX)).toBe(2);
			expect(await page.evaluate<boolean>(`document.activeElement.querySelector(".session-kind.branded") !== null`)).toBe(true);
			expect(await page.evaluate<string>(`document.activeElement.querySelector(".visually-hidden").textContent`)).toBe(", running Codex");
			await page.press("Enter");
			await page.until(`${MENU} === null && ${ON_SCREEN} === ${JSON.stringify(typed)}`, "Enter showed the typed agent's terminal");
			await page.evaluate(`${STORE}.writeTerminal(${JSON.stringify(typed)}, "exit\\r")`);
			await page.until(`document.querySelector(".titlebar-working")?.textContent === "2 working"`, "it left once it exited to the shell");
		} finally {
			await page.evaluate(`${STORE}.closeTerminal(${JSON.stringify(typed)})`);
		}
	});

	test("Ctrl+Shift+M with the menu open shows the agent and puts the menu away", async () => {
		await hideTheRow();
		await page.click(".titlebar-working");
		await page.until(`${MENU} !== null && ${FOCUSED_INDEX} === 0`, "the menu opened");
		await page.press("M", "ctrlShift");
		await page.until(`${ON_SCREEN} === ${JSON.stringify(ids.docs)}`, "the shortcut showed the first agent");
		await page.until(`${MENU} === null`, "the menu went away as the terminal took the keyboard");
	});

	test("a press outside closes the menu", async () => {
		await page.click(".titlebar-working");
		await page.until(`${MENU} !== null`, "the menu opened");
		await page.click(".titlebar-logo");
		await page.until(`${MENU} === null`, "the press outside closed the menu");
	});

	test("Enter on an entry reveals that agent and scrolls the sidebar to its row", async () => {
		await hideTheRow();
		await page.click(".titlebar-working");
		await page.until(`${MENU} !== null && ${FOCUSED_INDEX} === 0`, "the menu opened");
		await page.press("Enter");
		await page.until(`${MENU} === null && ${ON_SCREEN} === ${JSON.stringify(ids.docs)}`, "Enter revealed the docs-site agent");
		// The keyboard goes to the agent's terminal, not back to the button the menu opened from (issue 1008).
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(ids.docs)}`, "the agent's terminal took the keyboard");
		await page.until(`${ITEM(AGENT)}?.classList.contains("selected")`, "its row showed, selected");
		await page.until(`(() => {
			const box = ${ITEM(AGENT)}.getBoundingClientRect();
			const sidebar = ${SIDEBAR}.getBoundingClientRect();
			return box.top >= sidebar.top - 0.5 && box.bottom <= sidebar.bottom + 0.5;
		})()`, "its row scrolled into sight");
	});

	test("Ctrl+Shift+M goes through the working agents in the menu's order and wraps, never to the one that needs you", async () => {
		await hideTheRow();
		await page.evaluate(`document.activeElement?.blur()`);
		const seen: string[] = [];
		for (let press = 0; press < 3; press += 1) {
			const before = await page.evaluate<string | null>(ON_SCREEN);
			await page.press("M", "ctrlShift");
			await page.until(`${ON_SCREEN} !== ${JSON.stringify(before)}`, `press ${press + 1} showed another agent`);
			seen.push(await page.evaluate<string>(ON_SCREEN));
		}
		expect(seen).toEqual([ids.docs, ids.api, ids.docs]);
	});
});

/**
 * The rings on the sidebar's rows (issue 897): each turns by its own agent's
 * state, never by which worktree is selected. A ring is followed as its
 * animation object, marked at the start: one that stopped and started again,
 * or was drawn afresh, is another object without the mark.
 */
describe.skipIf(browserPath === null || process.platform === "win32")("the working rings while the selection moves", () => {
	let page: BrowserPage;
	/** Two agents in docs-site's worktree, one in each of the others. */
	let ids: { docs: string; docsToo: string; api: string; timber: string };
	const PATHS = [AGENT, API, TIMBER];

	/** Each row's rings, as whether each turns and still is the animation marked at the start. */
	const RINGS = `Object.fromEntries(${JSON.stringify(PATHS)}.map(path => [path,
		[...document.querySelectorAll('.sidebar [data-worktree-path="' + path + '"] .row-agent .status-working')].map(ring => {
			const turning = ring.getAnimations().find(one => one.animationName === "status-turn");
			return turning === undefined ? "still" : (turning.playState === "running" && turning.followed === true ? "same, turning" : "started again");
		})]))`;
	const say = (id: string, report: string) => page.evaluate(`${ENGINE}.agentStatus(${JSON.stringify(id)}, ${JSON.stringify(report)})`);
	const select = async (path: string) => {
		await page.evaluate(`${STORE}.select(${idOf(path)})`);
		await page.until(`${ITEM(path)}?.classList.contains("selected")`, `${path} was selected`);
	};
	const follow = () => page.evaluate(`document.querySelectorAll(".sidebar .row-agent .status-working").forEach(ring => ring.getAnimations().forEach(one => { one.followed = true; }))`);

	beforeAll(async () => {
		page = await openSidebarPage("browser-sample-page.tsx");
		await page.resize(1200, 900);
		ids = await page.evaluate(`(async () => {
			const store = ${STORE};
			const open = async (repository, worktree, agent) => {
				await store.openTerminal({ repository, worktree, cols: 80, rows: 24, agent });
				return store.getState().terminals.at(-1).id;
			};
			if (store.getState().layout.collapsed.includes(${JSON.stringify(DOCS)})) store.toggleGroup(${JSON.stringify(DOCS)});
			return {
				docs: await open(${JSON.stringify(DOCS)}, ${JSON.stringify(AGENT)}, "Codex"),
				docsToo: await open(${JSON.stringify(DOCS)}, ${JSON.stringify(AGENT)}, "Claude Code"),
				api: await open(${JSON.stringify(API)}, ${JSON.stringify(API)}, "Claude Code"),
				timber: await open(${JSON.stringify(TIMBER)}, ${JSON.stringify(TIMBER)}, "Codex"),
			};
		})()`);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("every working agent's ring turns, and selecting each worktree in turn stops, starts, and draws none again", async () => {
		// The agent's row in docs-site shows only while its worktree is selected or its line is open.
		await select(AGENT);
		for (const id of Object.values(ids)) await say(id, "state=working");
		await page.until(`document.querySelector(".titlebar-working")?.textContent === "4 working"`, "four agents work");
		await page.until(`document.querySelectorAll(".sidebar .row-agent .status-working").length === 4`, "four rings are drawn");
		await follow();
		const all = { [AGENT]: ["same, turning", "same, turning"], [API]: ["same, turning"], [TIMBER]: ["same, turning"] };
		expect(await page.evaluate<unknown>(RINGS)).toEqual(all);
		for (const path of [API, TIMBER, API]) {
			await select(path);
			expect({ path, rings: await page.evaluate<unknown>(RINGS) }).toEqual({ path, rings: all });
		}
	});

	test("an agent that finishes or starts while another worktree is selected changes only its own ring", async () => {
		await select(TIMBER);
		await say(ids.api, "state=done");
		await page.until(`${ITEM(API)}.querySelector(".row-agent.status-done") !== null`, "the agent finished");
		expect(await page.evaluate<unknown>(RINGS)).toEqual({ [AGENT]: ["same, turning", "same, turning"], [API]: [], [TIMBER]: ["same, turning"] });
		await say(ids.api, "state=working");
		await page.until(`${ITEM(API)}.querySelector(".row-agent.status-working") !== null`, "the agent started again");
		expect(await page.evaluate<unknown>(RINGS)).toEqual({ [AGENT]: ["same, turning", "same, turning"], [API]: ["started again"], [TIMBER]: ["same, turning"] });
	});

	test("a row whose agent is done while its tasks still run shows them at work, selected or not", async () => {
		await say(ids.api, "state=working:id=lint");
		await say(ids.api, "state=done");
		for (const path of [API, TIMBER]) {
			await select(path);
			await page.until(`${ITEM(API)}.querySelector(".row-agent.status-done") !== null && ${ITEM(API)}.querySelector(".row-subagents.status-working")?.textContent === "1"`, `the task still shows with ${path} selected`);
		}
	});

	test("every working mark steps on the same beat, whenever it started (issue 1210)", async () => {
		// Each step can redraw the whole window on Linux, so marks on beats of their own would multiply the frames.
		const marks = `document.querySelectorAll(".status-glyph.status-working").length`;
		const onBeat = `(() => {
			const turns = document.getAnimations().filter(one => one.animationName === "status-turn");
			return turns.length > 4 && turns.length === ${marks} && turns.every(one => one.startTime === 0);
		})()`;
		for (const id of Object.values(ids)) await say(id, "state=done");
		await page.until(`${marks} === 0`, "no mark is left working");
		// Each starts apart by less than one step of the turn, so no two would share a beat by themselves.
		for (const id of Object.values(ids)) {
			await say(id, "state=working");
			await Bun.sleep(70);
		}
		await page.until(onBeat, "marks started apart step together");
		await page.evaluate(`document.documentElement.toggleAttribute("data-away", true)`);
		await page.until(`document.getAnimations().every(one => one.animationName !== "status-turn")`, "the marks stood still");
		await page.evaluate(`document.documentElement.toggleAttribute("data-away", false)`);
		await page.until(onBeat, "marks turning again step together");
		await say(ids.api, "state=done");
		await page.until(`${ITEM(API)}.querySelector(".row-agent.status-done") !== null`, "the agent finished");
		await Bun.sleep(70);
		await say(ids.api, "state=working");
		await page.until(`${ITEM(API)}.querySelector(".row-agent.status-working") !== null`, "the agent started again");
		await page.until(onBeat, "a mark started later steps with the others");
		// As the tests before left it: the api-server agent is done.
		await say(ids.api, "state=done");
		await page.until(`${ITEM(API)}.querySelector(".row-agent.status-done") !== null`, "the agent finished");
	});

	test("the rings stand still while the window is away, and turn again once it is back", async () => {
		await follow();
		await page.evaluate(`document.documentElement.toggleAttribute("data-away", true)`);
		expect(await page.evaluate<unknown>(RINGS)).toEqual({ [AGENT]: ["still", "still"], [API]: [], [TIMBER]: ["still"] });
		await page.evaluate(`document.documentElement.toggleAttribute("data-away", false)`);
		expect(await page.evaluate<unknown>(RINGS)).toEqual({ [AGENT]: ["started again", "started again"], [API]: [], [TIMBER]: ["started again"] });
	});
});
