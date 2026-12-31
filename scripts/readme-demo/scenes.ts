import type { BrowserPage } from "../../tests/support/browser";
import type { Recorder } from "./recorder";

/**
 * What the README's demo shows, scene by scene, over the sample of
 * tests/support/readme-demo-page.tsx. Each scene starts from the app as it
 * opens, so they are recorded side by side.
 */

export interface Scene {
	name: string;
	title: string;
	detail: string;
	/** Get the app ready, before anything is filmed. */
	before(page: BrowserPage): Promise<void>;
	act(recorder: Recorder): Promise<void>;
}

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const SHOP = "/work/acme-shop";

const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const CYAN = "\x1b[36m";
const PLAIN = "\x1b[0m";
/** Clear the terminal and hide its cursor, whose blinking the recorder does not step. */
const CLEAR = "\x1b[2J\x1b[3J\x1b[H\x1b[?25l";
const DOT = `${GREEN}●${PLAIN}`;
const asked = (text: string) => `${CLEAR}${CYAN}>${PLAIN} ${BOLD}${text}${PLAIN}\r\n\r\n`;
/** An agent's screen: what it was asked, then what it did. */
const screen = (task: string, ...lines: string[]) => asked(task) + lines.map(line => `${DOT} ${line}\r\n\r\n`).join("");
const counts = (added: number, removed = 0) => `${GREEN}+${added}${PLAIN}${removed === 0 ? "" : ` ${RED}-${removed}${PLAIN}`}`;

const call = (page: BrowserPage, name: string, ...given: unknown[]) => page.evaluate(`window.readmeDemo.${name}(${given.map(one => JSON.stringify(one)).join(", ")})`);
/** What was printed is on screen once xterm.js has drawn, which takes it a frame or two. */
async function print(page: BrowserPage, branch: string, session: string, text: string): Promise<void> {
	await call(page, "print", branch, session, text);
	await Bun.sleep(60);
}

const find = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const withText = (selector: string, text: string) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find(found => found.textContent.trim().startsWith(${JSON.stringify(text)}))`;
const DIALOG = find("dialog[open]");
const DISMISS = `document.querySelectorAll(".toasts button").forEach(button => button.click())`;
const NO_DIALOG = `${DIALOG} === null`;

async function select(page: BrowserPage, branch: string): Promise<void> {
	await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees.find(found => found.branch === ${JSON.stringify(branch)}).id)`);
}

/** The app with an agent at work on dark-mode, which most scenes start from. */
async function darkMode(page: BrowserPage): Promise<void> {
	await select(page, "dark-mode");
	await page.until(`${find(".terminal-screen .xterm")} !== null`, "the first agent's terminal showed");
	await print(page, "dark-mode", "Dark mode", `${screen("Add a dark mode that follows the system", "Read src/theme.ts and src/header.tsx", `Wrote src/dark.css ${counts(42)}`, `Edited src/theme.ts ${counts(18, 4)}`)}${DIM}  Editing the header...${PLAIN}`);
	await Bun.sleep(400);
}

async function newWorktree({ press, hold }: Recorder): Promise<void> {
	await press(find(".group-new"), `${DIALOG} !== null`, "New worktree");
	await hold(500);
}

const chipShown = (name: string) => `${withText(".session-chip", name)} !== undefined`;

const issues: Scene = {
	name: "issues",
	title: "Start from an issue",
	detail: "GitHub, Jira, and Linear on one board",
	before: darkMode,
	async act({ hold, press, point }) {
		await hold(1000);
		await press(find(".global-row:has(.issues-row-icon)"), `document.querySelector(".dashboard-issue") !== null`, "Issues");
		await hold(1400);
		await press(find(".repository-card-head"), `document.querySelectorAll(".issues-board .issue-row, .issues-board .issue-card").length > 0`, "Open board");
		await hold(1400);
		await point(withText(".issues-board button", "+ Start work") + ` ?? ${withText(".issues-board button", "Start work")}`, "Start work");
		await hold(1600);
	},
};

const FIX = "fix-login-bug";
const AGENT = "Claude Code";

/** What the new worktree's agent prints, a piece at a time, and for how long each is the newest. */
const WORK: readonly [text: string, milliseconds: number][] = [
	[`${DOT} Read src/auth/login.ts\r\n\r\n`, 650],
	[`  Login always redirects to the home page. It should\r\n  carry the page that asked for it.\r\n\r\n`, 1100],
	[`${DOT} Wrote src/auth/return-path.ts ${counts(5)}\r\n\r\n`, 550],
	[`${DOT} Edited src/auth/login.ts ${counts(4, 2)}\r\n\r\n`, 550],
	[`${DOT} Wrote tests/login.test.ts ${counts(4)}\r\n\r\n`, 550],
	[`${DOT} Ran the tests: ${GREEN}14 passed${PLAIN}\r\n\r\n`, 650],
	[`  ${BOLD}Done.${PLAIN} Login now returns to the same page.\r\n`, 0],
];

/** Type the task into the new agent, a letter at a time. */
async function askAgent({ page, hold }: Recorder): Promise<void> {
	for (const letter of "After login, go back to the page I was on") {
		await print(page, FIX, AGENT, `${BOLD}${letter}${PLAIN}`);
		await hold(50);
	}
}

/** The new agent does its task, and its changes and state show as it goes. */
async function work({ page, hold }: Recorder): Promise<void> {
	for (const [index, [text, milliseconds]] of WORK.entries()) {
		if (index === 4) await call(page, "edit");
		if (index === WORK.length - 1) await call(page, "report", FIX, AGENT, "done", "Turn complete");
		await print(page, FIX, AGENT, text);
		await hold(milliseconds);
	}
}

const agent: Scene = {
	name: "agent",
	title: "Give every task its own worktree and agent",
	detail: "They work side by side, and never touch each other's files",
	before: darkMode,
	async act(recorder) {
		const { page, hold, press, type } = recorder;
		await hold(900);
		await newWorktree(recorder);
		await type("Fix login bug");
		await hold(900);
		await press(withText("dialog[open] button", "Create worktree"), `${NO_DIALOG} && ${chipShown(AGENT)}`, "Create worktree");
		await call(page, "closeSetup", FIX);
		await print(page, FIX, AGENT, `${CLEAR}${CYAN}>${PLAIN} `);
		await Bun.sleep(300);
		await hold(900);
		await askAgent(recorder);
		await print(page, FIX, AGENT, "\r\n\r\n");
		await call(page, "report", FIX, AGENT, "working", "Fixing the login redirect");
		await hold(700);
		await work(recorder);
		await hold(1500);
	},
};

/** The new worktree with its agent done, as the scene before leaves it. */
async function fixed(page: BrowserPage): Promise<void> {
	await page.evaluate(`${STORE}.openDialog({ kind: "new-worktree", repository: ${JSON.stringify(SHOP)} })`);
	await page.until(`${find("dialog[open] input[name=name]")} !== null`, "the dialog showed");
	await page.click("dialog[open] input[name=name]");
	await page.type("Fix login bug");
	await page.click("dialog[open] button.primary");
	await page.until(`${NO_DIALOG} && ${chipShown(AGENT)}`, "the worktree was made");
	await call(page, "closeSetup", FIX);
	await print(page, FIX, AGENT, asked("After login, go back to the page I was on") + WORK.map(([text]) => text).join(""));
	await call(page, "report", FIX, AGENT, "done", "Turn complete");
	await call(page, "edit");
	// The toast of the new worktree goes by itself; the scene starts without it.
	await page.evaluate(DISMISS);
	await Bun.sleep(500);
}

const ship: Scene = {
	name: "ship",
	title: "Read the diff, commit, open the pull request",
	detail: "Without leaving the window",
	before: fixed,
	async act({ page, hold, press, type }) {
		await hold(600);
		await press(find("#side-panel-rail-changes"), `document.querySelectorAll(".change-file").length === 3`, "Changes");
		await hold(600);
		await press(find(".change-file"), `document.querySelectorAll(".diff-line").length > 0`, "the diff");
		await hold(3200);
		await press(withText("button", "Stage all"), `${find(".commit-note")}.textContent.includes("message")`, "Stage all");
		await hold(400);
		await press(find(".commit-message"), `document.activeElement?.classList.contains("commit-message")`, "the commit message");
		await type("Return to the same page after login");
		await hold(400);
		await press(find(".commit-button"), `document.body.textContent.includes("Committed ")`, "Commit");
		await call(page, "committed");
		await hold(900);
		await press(find("#tab-pull-request"), `${find("#tab-pull-request")}.classList.contains("selected")`, "the Pull request tab");
		const create = find(".pull-create-foot button[type=submit]");
		await page.until(`${create} !== null`, "the pull request's form showed");
		await hold(1200);
		await page.evaluate(`(() => {
			for (let part = ${create}; part !== null; part = part.parentElement) if (getComputedStyle(part).overflowY === "auto") part.scrollTop = part.scrollHeight;
		})()`);
		await press(create, `${create} === null`, "Publish and open");
		await call(page, "published");
		await call(page, "pullRequest", false);
		await page.until(`${find(".pull-tab")}.textContent.includes("#300")`, "the pull request showed");
		await hold(1500);
		await call(page, "pullRequest", true);
		await page.until(`${find(".pull-tab")}.textContent.includes("Checks pass")`, "its checks passed");
		await hold(2200);
	},
};

const REVIEWED = "gift-cards";

const review: Scene = {
	name: "review",
	title: "Review a teammate's branch with your own workflow",
	detail: "A workflow is a setup and a prompt you save once",
	before: darkMode,
	async act(recorder) {
		const { page, hold, press, scroll, type } = recorder;
		await hold(500);
		await newWorktree(recorder);
		await press(withText(".mode-option", "Existing branch"), `${withText("dialog[open] button", "Open worktree")} !== undefined`, "Existing branch");
		await hold(600);
		await press(find("dialog[open] input[role=combobox]"), `document.activeElement?.getAttribute("role") === "combobox"`, "the branch");
		await type("gift");
		await hold(500);
		await press(withText("dialog[open] [role=option]", "origin/gift-cards"), `${find("dialog[open] input[role=combobox]")}.value === "origin/gift-cards"`, "the teammate's branch");
		await hold(400);
		await press(withText("dialog[open] .tag-choice", "Review"), `${find("dialog[open] input[value=review]")}.checked`, "the Review tag");
		await scroll(find("dialog[open] .dialog-body"), "end");
		await hold(300);
		await recorder.pick(find("dialog[open] select[name=workflow]"), "review", "the workflow");
		await hold(2000);
		await press(withText("dialog[open] button", "Open worktree"), `${NO_DIALOG} && ${chipShown("review")}`, "Open worktree");
		await call(page, "closeSetup", REVIEWED);
		await print(page, REVIEWED, "review", asked("Review this branch"));
		await call(page, "report", REVIEWED, "review", "working", "Reading the diff");
		await Bun.sleep(300);
		await hold(900);
		for (const line of [`Read the diff: 6 files ${counts(184, 12)}`, `Ran the tests: ${GREEN}31 passed${PLAIN}`, "Checked what happens with two orders at once", "Wrote a review with 2 findings"]) {
			await print(page, REVIEWED, "review", `${DOT} ${line}\r\n\r\n`);
			await hold(750);
		}
		await call(page, "report", REVIEWED, "review", "done", "Turn complete");
		await call(page, "review");
		await page.until(`${find("#tab-review")} !== null`, "the Review tab showed");
		await hold(700);
		await press(find("#tab-review"), `document.querySelectorAll(".report-finding").length === 2`, "the Review tab");
		await hold(2600);
		await press(withText(".report-finding .report-choice", "Fix"), `${find(".report-choice.chosen")} !== null`, "Fix");
		await hold(1800);
	},
};

const ATTEMPTS = ["codex-1", "codex-2", "claude-1", "claude-2"] as const;
const TASK = "Make checkout faster";
/** What each attempt has done by each turn of the scene. The line counts are those the mock engine gives the attempts, in order. */
const RACE: Readonly<Record<typeof ATTEMPTS[number], readonly string[]>> = {
	"codex-1": ["Read src/checkout.ts", `Cached the prices ${counts(40, 5)}`, `Tests: ${GREEN}40 passed${PLAIN}`, "Done: 1.9 s, was 3.2 s"],
	"codex-2": ["Measured each step", `Moved tax to the server ${counts(33, 6)}`, `Tests: ${RED}1 failed${PLAIN}`, "Fixing the tax test"],
	"claude-1": ["Profiled the page", `Split the form's script ${counts(26, 7)}`, `Tests: ${GREEN}40 passed${PLAIN}`, "Done: 1.4 s, was 3.2 s"],
	"claude-2": ["Read src/checkout.ts", `Load the cart once ${counts(19, 8)}`, `Tests: ${GREEN}42 passed${PLAIN}`, "Done: 0.8 s, was 3.2 s"],
};

/** Every attempt is given the task. */
async function startRace(page: BrowserPage): Promise<void> {
	for (const attempt of ATTEMPTS) {
		await print(page, `arena-faster-checkout-${attempt}`, attempt, asked(TASK));
		await call(page, "report", `arena-faster-checkout-${attempt}`, attempt, "working", TASK);
	}
}

/** The attempts work side by side, and all but one finish. */
async function race({ page, hold }: Recorder): Promise<void> {
	for (let turn = 0; turn < 4; turn++) {
		for (const attempt of ATTEMPTS) {
			const line = RACE[attempt][turn];
			await print(page, `arena-faster-checkout-${attempt}`, attempt, `${DOT} ${line}\r\n\r\n`);
			if (line.startsWith("Done")) await call(page, "report", `arena-faster-checkout-${attempt}`, attempt, "done", "Turn complete");
			await hold(250);
		}
	}
}

const arena: Scene = {
	name: "arena",
	title: "Race agents on the same task",
	detail: "An arena gives each its own copy. Compare them, and keep the best (beta)",
	/** The dialog is filled in before the scene starts: it is long, and the race is what counts. */
	async before(page) {
		await darkMode(page);
		await page.evaluate(`${STORE}.openDialog({ kind: "new-worktree", repository: ${JSON.stringify(SHOP)} })`);
		await page.until(`${withText(".mode-option", "Arena")} !== undefined`, "the dialog showed");
		await page.evaluate(`${withText(".mode-option", "Arena")}.click()`);
		await page.until(`${find("dialog[open] textarea[name=task]")} !== null`, "the arena's form showed");
		await page.evaluate(`${find("dialog[open] .dialog-body")}.querySelector("input:not([type=radio])").focus()`);
		await page.type("faster-checkout");
		await page.evaluate(`${find("dialog[open] textarea[name=task]")}.focus()`);
		await page.type(TASK);
		await page.evaluate(`${withText("dialog[open] button", "Add a group")}.click()`);
		await page.until(`document.querySelectorAll("dialog[open] .arena-group").length === 2`, "a second group showed");
		await page.evaluate(`(() => {
			const group = document.querySelectorAll("dialog[open] .arena-group")[1];
			const set = (field, kind, value) => { Object.getOwnPropertyDescriptor(kind.prototype, "value").set.call(field, value); field.dispatchEvent(new Event(kind === HTMLSelectElement ? "change" : "input", { bubbles: true })); };
			const tool = group.querySelector("select");
			set(tool, HTMLSelectElement, [...tool.options].find(option => /claude/i.test(option.textContent)).value);
			set(group.querySelector(".arena-runs input"), HTMLInputElement, "2");
			${find("dialog[open] textarea[name=task]")}.scrollIntoView({ block: "center" });
		})()`);
		await Bun.sleep(300);
	},
	async act(recorder) {
		const { page, hold, press, point } = recorder;
		await hold(2600);
		await press(withText("dialog[open] button", "Create arena"), `${NO_DIALOG} && ${find(".arena-head")} !== null`, "Create arena");
		await page.until(`${STORE}.getState().terminals.filter(session => session.path.includes("/arena-")).length === 4`, "every attempt's agent started");
		await call(page, "attempts");
		await startRace(page);
		await hold(500);
		await press(find(".arena-head"), `document.querySelectorAll(".screen-tile").length === 4`, "the arena");
		await call(page, "fit");
		await Bun.sleep(500);
		await hold(500);
		await race(recorder);
		await hold(1200);
		await press(withText("button", "Compare"), `document.querySelectorAll("dialog[open] tbody tr").length === 4`, "Compare");
		await hold(1500);
		await point(`[...document.querySelectorAll("dialog[open] tbody tr")].find(row => row.textContent.includes("claude-2")).querySelectorAll("button")[1]`, "Keep this one");
		await hold(1800);
	},
};

const TASKS = [
	{ title: "Add a sale banner", brief: "Show it on the home page while the sale runs.", branch: "sale-banner" },
	{ title: "Speed up search", brief: "Cache the most common searches.", branch: "search-cache" },
	{ title: "Test the discounts", brief: "Cover every kind of discount.", branch: "discount-tests" },
];
const GOAL = "Get the shop ready for the winter sale";
const orchestrator = `${STORE}.getState().terminals.find(session => session.orchestrator)`;

/** Act out the orchestrator's `timber crew` command, and give the app a moment to answer it. */
async function crew(page: BrowserPage, command: object): Promise<void> {
	await page.evaluate(`(async () => {
		const id = await ${ENGINE}.crewCommand(${orchestrator}.id, ${JSON.stringify(command)});
		await ${ENGINE}.crewReply(id);
	})()`);
}

/** The orchestrator hands out the approved tasks, and a worker starts on each. */
async function startWorkers({ page, hold }: Recorder): Promise<void> {
	for (const [index, { brief, branch }] of TASKS.entries()) {
		await crew(page, { command: "delegate", worker: `worker:${branch}`, text: brief });
		await page.until(`${STORE}.getState().terminals.filter(session => session.path.includes("-worktrees/") && ${JSON.stringify(TASKS.map(task => task.branch))}.some(name => session.path.endsWith(name)) && session.kind === "agent").length === ${index + 1}`, `${branch} started`);
		await Bun.sleep(300);
		const name = await page.evaluate<string>(`${STORE}.getState().terminals.find(session => session.path.endsWith(${JSON.stringify(branch)}) && session.kind === "agent").name`);
		await print(page, branch, name, asked(brief));
		await call(page, "report", branch, name, "working", brief);
		await page.evaluate(DISMISS);
		await hold(700);
	}
}

/** The workers go on with their tasks, side by side. */
async function workersWork({ page, hold }: Recorder): Promise<void> {
	for (const line of ["Read the code", "Wrote the first test", `Edited 2 files ${counts(31, 6)}`]) {
		for (const { branch } of TASKS) {
			const name = await page.evaluate<string>(`${STORE}.getState().terminals.find(session => session.path.endsWith(${JSON.stringify(branch)}) && session.kind === "agent").name`);
			await print(page, branch, name, `${DOT} ${line}\r\n\r\n`);
			await hold(250);
		}
	}
}

const orchestration: Scene = {
	name: "orchestration",
	title: "Let one agent plan the work for the others",
	detail: "Nothing starts until you approve. Turn on Orchestration in Settings",
	async before(page) {
		await page.evaluate(`${STORE}.runOrchestrator(${JSON.stringify(SHOP)}, { kind: "new", agent: "Claude Code" }, null)`);
		await page.until(`Boolean(${orchestrator})`, "the orchestrator started");
		await Bun.sleep(500);
		await print(page, "acme-shop", "Orchestrator", `${CLEAR}${CYAN}>${PLAIN} ${BOLD}${GOAL}${PLAIN}\r\n\r\n`);
		await page.evaluate(DISMISS);
		await darkMode(page);
	},
	async act(recorder) {
		const { page, hold, press, scroll } = recorder;
		const board = find(".orchestration-groups");
		await hold(500);
		await press(find(".global-row:has(.orchestration-row-icon)"), `${find(".orchestration-board")} !== null`, "Orchestration");
		await press(withText(".global-tab", "acme-shop"), `${find(".orchestration-groups > .group-orchestrator")} !== null`, "The repository's board");
		await call(page, "fit");
		await Bun.sleep(300);
		await hold(900);
		for (const line of ["Read the open issues", "Split the work into 3 tasks", "Proposed a plan"]) {
			await print(page, "acme-shop", "Orchestrator", `${DOT} ${line}\r\n\r\n`);
			await hold(600);
		}
		await crew(page, { command: "propose", text: JSON.stringify({ goal: `${GOAL}.`, tasks: TASKS }) });
		await page.until(`document.querySelectorAll(".crew-plan-row").length === 3`, "the plan");
		await hold(900);
		await scroll(board, 230);
		await hold(1500);
		await scroll(board, "end");
		await hold(500);
		await press(withText(".crew-plan button", "Approve"), `${find('.crew-plan [aria-label="Approved plan"]')} !== null`, "Approve");
		await hold(400);
		await page.evaluate(`document.querySelector(".crew-plan .section-fold").click()`);
		await page.evaluate(`${board}.scrollTop = 0`);
		await startWorkers(recorder);
		// The workers' tiles, from the first one's top.
		await scroll(board, await page.evaluate<number>(`${board}.scrollTop + document.querySelectorAll(".screen-tile")[1].getBoundingClientRect().top - ${board}.getBoundingClientRect().top - 44`));
		await workersWork(recorder);
		await hold(2200);
	},
};

const THEMES = [
	["timber-light", "Timber Light"],
	["catppuccin-mocha", "Catppuccin Mocha"],
	["gruvbox-dark", "Gruvbox Dark"],
	["nord", "Nord"],
	["solarized-dark", "Solarized Dark"],
	["solarized-light", "Solarized Light"],
	["timber-dark", "Timber Dark"],
] as const;

/** The color behind the app, which every theme sets to its own. */
const COLOR = "getComputedStyle(document.body).backgroundColor";

/** Name the theme at the foot of the window. */
const nameTheme = (name: string) => `(() => {
	let label = document.getElementById("demo-theme");
	if (label === null) {
		label = document.createElement("div");
		label.id = "demo-theme";
		label.style.cssText = "position:absolute;left:50%;bottom:28px;transform:translateX(-50%);padding:10px 20px;border-radius:999px;background:#0b0c0e;color:#f2f4f7;font:600 18px/1 Geist,Inter,system-ui,sans-serif";
		document.getElementById("demo-layer").prepend(label);
	}
	label.textContent = ${JSON.stringify(name)};
})()`;

const themes: Scene = {
	name: "themes",
	title: "Make it yours",
	detail: "Seven themes, or one you make yourself",
	async before(page) {
		await fixed(page);
		await page.click("#side-panel-rail-changes");
		await page.until(`document.querySelectorAll(".change-file").length === 3`, "the changes were read");
		await page.evaluate(`${find(".change-file")}.click()`);
		await page.until(`document.querySelectorAll(".diff-line").length > 0`, "the diff showed");
		// Off the button it pressed, whose tooltip would stay over the panel.
		await page.pointAt({ x: 640, y: 640 });
		await page.evaluate("document.activeElement?.blur()");
		await Bun.sleep(700);
	},
	async act({ page, hold, reveal }) {
		await page.evaluate(`document.getElementById("demo-pointer").style.display = "none"`);
		await hold(900);
		for (const [theme, name] of THEMES) {
			await reveal(async () => {
				const before = await page.evaluate<string>(COLOR);
				await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: ${JSON.stringify(theme)} } })`);
				await page.until(`${COLOR} !== ${JSON.stringify(before)}`, `the theme ${name} showed`);
				await page.evaluate(nameTheme(name));
				await Bun.sleep(250);
			});
			await hold(1100);
		}
	},
};

export const SCENES: readonly Scene[] = [issues, agent, ship, review, arena, orchestration, themes];
