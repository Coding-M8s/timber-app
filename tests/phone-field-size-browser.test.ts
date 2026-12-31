import { afterAll, afterEach, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { otherReads } from "./support/phone";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { passRunGuard } from "./support/page-clock";
import { phonePageFolder } from "./support/phone-page-build";

/*
 * Issue 859: iPhone zooms the page when a focused text field's text is under 16px. Every field the phone page can
 * focus is read for its computed font size in the page's demo (the mock engine, on sample data), in headless Chrome at
 * a phone's size. Headless Chrome does not zoom, so the size itself is what is tested.
 */

setDefaultTimeout(60_000);

const projectRoot = resolve(import.meta.dirname, "..");

/**
 * The text fields each test below finds on its screen: by id, by accessible name when it has no id, by `name` when it
 * has neither in the source, and xterm's own by class.
 */
const FIELDS = {
	welcome: ["pairing-link"],
	// Confirm has a field only for a computer's link (issue 1647).
	confirm: ["device-name"],
	newBranch: ["start-from"],
	existingBranch: ["branch-filter"],
	// The Files tab's search and the Workspace list's search of sessions (issue 1493) are one component.
	files: ["search-field"],
	commit: ["commit-message"],
	pullRequest: ["pr-title", "pr-body"],
	startCommand: ["start-command"],
	// The field nobody sees (issue 949), and xterm's own.
	terminal: ["terminal-typing", "xterm-helper-textarea"],
	// The box to paste into where the page may not read the clipboard.
	pasteByHand: ["paste-box"],
	copyByHand: ["copy-box"],
	settings: ["dictation-seconds"],
	// "Report a problem", opened from Settings (issue 1188).
	report: ["report-note"],
	// The issues board's search, and its Filters sheet's Tracker (the sample repository has two) and Label (issue 919).
	issues: ["issue-search"],
	issueFilters: ["issue-tracker", "issue-label"],
	// Making an issue, and commenting on one (issue 1166).
	newIssue: ["new-issue-title", "new-issue-body"],
	issueComment: ["issue-comment"],
	// Find and Go to line share the one field of the editor's bar, open one at a time (issue 823).
	// CodeMirror's text, by the accessible name the editor gives it, and its bar's one field.
	editor: ["Text of README.md", "edit-field"],
	compare: ["compared-attempt"],
	// The box for a `timber crew ask` question on a card of the Orchestration board (issue 1236).
	crewQuestion: ["Your answer"],
	// The Dispatch screen's choosers, a workflow's and an effort once its issue is ticked (issues 1094 and 1237).
	dispatch: ["dispatch-tracker", "dispatch-workflow", "dispatch-effort", "dispatch-racer"],
	// Plan work's goal and tracker, and Review plan's fields for a task of each issue choice (issue 1243).
	planStart: ["goal", "plan-work-tracker"],
	planReview: ["plan-title", "plan-brief", "plan-issue-choice", "plan-branch", "plan-tracker", "plan-issue-key", "plan-issue-title", "plan-issue-body", "plan-comment"],
	// The Review tab's round chooser, and the one box an answer and a note of your own are typed in (issue 1520).
	review: ["review-round", "review-text"],
	// The sheet that renames a session (issue 1493).
	rename: ["Session name"],
};

/** Fields their own packages make, which no tag in src/phone names: xterm's textarea and CodeMirror's editable text. */
const PACKAGE_FIELDS = ["xterm-helper-textarea", "Text of README.md"];

/** New worktree's fields that are the desktop's own components, so no tag in src/phone names them: by `name`. */
const SHARED_FIELDS = ["name", "tracker"];

/** Dispatch's Workers at once, the desktop's own component too: by `id`. */
const SHARED_DISPATCH_FIELDS = ["dispatch-limit"];

const timber = sampleRepositories[0]!;
const worktreeAt = (branch: string) => timber.worktrees.find(worktree => worktree.branch === branch)!;
let root: string;
let pageFolder: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-field-size-")));
	pageFolder = await phonePageFolder();
	mkdirSync(join(root, "store"));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
});

const handlers: PhoneHandlers = { listRepositories: async () => [], listTerminals: async () => [], ...otherReads };

/** A stand-in recognizer, so the Settings screen shows its dictation rows (the page is served from 127.0.0.1, a secure context). */
const FAKE_RECOGNIZER = `window.webkitSpeechRecognition = window.SpeechRecognition = class { start() {} abort() {} };`;

/** A browser that lets the page copy in neither way, so Copy shows the text in a box. */
const NO_COPY = `Object.defineProperty(navigator, "clipboard", { value: undefined }); document.execCommand = () => false;`;

/** The page, in the demo, on the Welcome screen. */
async function openWelcome(): Promise<PhonePage> {
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
	const page = await openPhonePage(`http://127.0.0.1:${bridge.port}/`, { before: FAKE_RECOGNIZER + NO_COPY });
	phone = page;
	await screen("welcome");
	return page;
}

async function openWorkspace(): Promise<PhonePage> {
	const page = await openWelcome();
	await page.tap(".button-second");
	await screen("workspace");
	await page.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
	return page;
}

async function openWorktree(branch: string, tab: number): Promise<PhonePage> {
	const page = await openWorkspace();
	await page.tap(`button[data-path="${worktreeAt(branch).path}"]`);
	await screen("worktree");
	await page.tap(`.tab:nth-child(${tab})`);
	return page;
}

const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);

interface Field { names: string[]; size: number }

/** Every field in the document that can take the keyboard, with its computed font size. Checkboxes, radios, ranges and file pickers take none. */
const fields = () => phone!.evaluate<Field[]>(`[...document.querySelectorAll("input, textarea, select, [contenteditable]")]
	.filter(element => !(element instanceof HTMLInputElement && ["checkbox", "radio", "range", "file"].includes(element.type)))
	.map(element => ({ names: [element.id, element.getAttribute("name"), element.getAttribute("aria-label"), element.className, element.tagName.toLowerCase()].filter(Boolean), size: parseFloat(getComputedStyle(element).fontSize) }))`);

/** The fields on the screen are all at least 16px, and these are among them. */
async function expectFields(present: string[]): Promise<void> {
	const found = await fields();
	for (const name of present) expect(found.flatMap(field => field.names)).toContain(name);
	const small = found.filter(field => field.size < 16);
	expect(small).toEqual([]);
}

/** What a field's tag in the source is known by: its id, else its accessible name, else its `name`. */
const nameOf = (tag: string, file: string): string =>
	[/\bid="([^"]+)"/, /\baria-label="([^"]+)"/, /\bname="([^"]+)"/].map(part => part.exec(tag)?.[1]).find(name => name !== undefined) ?? `a field with no id, aria-label, or name in ${file}`;

test("every text field in the phone's source is one a test here opens", () => {
	const ids: string[] = [];
	for (const file of new Bun.Glob("**/*.tsx").scanSync(join(projectRoot, "src/phone"))) {
		const source = readFileSync(join(projectRoot, "src/phone", file), "utf8");
		expect(source, `${file} has a contentEditable element: open its screen here`).not.toMatch(/contentEditable/i);
		for (const [tag] of source.matchAll(/<(?:input|textarea|select)\b[\s\S]*?(?:\/>|<\/)/g)) {
			if (/\btype="(?:checkbox|radio|range|file)"/.test(tag)) continue;
			ids.push(nameOf(tag, file));
		}
	}
	const opened = Object.values(FIELDS).flat().filter(name => !PACKAGE_FIELDS.includes(name));
	expect(ids.sort()).toEqual(opened.sort());
});

test.skipIf(browserPath === null)("the Review tab's round chooser and text box are 16px (issue 1520)", async () => {
	const page = await openWorkspace();
	await page.tap(`[data-worktree-path='${worktreeAt("feat/github-issue-lookup").path}'] .row-new-review`);
	await page.until(`document.querySelector("[data-panel=review] textarea")`, "the review showed, with its question");
	await expectFields(FIELDS.review);
});

test.skipIf(browserPath === null)("the Workspace list's search field and the rename sheet's field are 16px (issue 1493)", async () => {
	const page = await openWorkspace();
	await page.until(`document.querySelector("#session-search-field")`, "the search field showed");
	await expectFields(["session-search-field", ...FIELDS.files]);
	await page.tap(`[data-worktree-path='${worktreeAt("feat/github-issue-lookup").path}'] button[data-worktree]`);
	await screen("worktree");
	await page.until(`document.querySelector("[data-rename-session]")`, "the sessions showed");
	await page.tap("[data-rename-session]");
	await page.until(`document.querySelector("[data-sheet=rename-session]")`, "the rename sheet showed");
	await expectFields(FIELDS.rename);
});

test.skipIf(browserPath === null)("Welcome's field is 16px", async () => {
	await openWelcome();
	await expectFields(FIELDS.welcome);
});

test.skipIf(browserPath === null)("New worktree's fields are 16px in both modes", async () => {
	const page = await openWorkspace();
	await page.tap(`[data-new-worktree="${timber.path}"]`);
	await screen("new-worktree");
	await page.until(`document.querySelector("select[name=tracker]")`, "the trackers were read");
	await expectFields([...SHARED_FIELDS, ...FIELDS.newBranch]);
	await page.tap(".mode-option:nth-child(2)");
	await page.until(`document.querySelector("#branch-filter")`, "Existing branch's field showed");
	await expectFields(FIELDS.existingBranch);
});

test.skipIf(browserPath === null)("the issues board's search and its Filters' fields are 16px", async () => {
	const page = await openWorkspace();
	await page.tap(`[data-issues="${timber.path}"]`);
	await screen("issues");
	await page.until(`document.querySelector("#issue-search")`, "the issues board showed");
	await expectFields(FIELDS.issues);
	await page.tap("[data-action=filters]");
	await page.until(`document.querySelector("#issue-tracker") && document.querySelector("#issue-label")`, "the Filters sheet showed its fields");
	await expectFields(FIELDS.issueFilters);
});

test.skipIf(browserPath === null)("New issue's fields and an issue's comment box are 16px (issue 1166)", async () => {
	const page = await openWorkspace();
	await page.tap(`[data-issues="${timber.path}"]`);
	await screen("issues");
	await page.until(`document.querySelector("[data-action=new-issue]")`, "New issue showed");
	await page.tap("[data-action=new-issue]");
	await page.until(`document.querySelector("[data-sheet=new-issue]")`, "the New issue sheet opened");
	await expectFields(FIELDS.newIssue);
	await page.tap("[data-action=cancel]");
	await page.until(`!document.querySelector("[data-sheet]")`, "the sheet closed");
	await page.tap("[data-issue]");
	await page.until(`document.querySelector("#issue-comment")`, "the comment box showed");
	await expectFields(FIELDS.issueComment);
});

test.skipIf(browserPath === null)("the Files tab's search is 16px", async () => {
	const page = await openWorktree("feat/github-issue-lookup", 3);
	await page.until(`document.querySelector("[data-panel=files] input")`, "the Files tab showed");
	await expectFields(FIELDS.files);
	// The same field, 16px with each of its two labels: by name, and the text of every file.
	await expectFields(["Search files by name"]);
	await page.tap("[data-panel=files] input");
	await page.tap("[data-panel=files] [data-mode=text]");
	await page.until(`document.querySelector("[data-panel=files] input").getAttribute("aria-label") === "Search the text of every file"`, "the field took its text label");
	await expectFields(["Search the text of every file"]);
});

test.skipIf(browserPath === null)("Commit's message is 16px", async () => {
	const page = await openWorktree("feat/github-issue-lookup", 2);
	await page.until(`document.querySelector("[data-file-path]")`, "the changes showed");
	await page.tap("[data-action=open-commit]");
	await screen("commit");
	await expectFields(FIELDS.commit);
});

test.skipIf(browserPath === null)("the pull request sheet's title and description are 16px", async () => {
	const page = await openWorktree("feat/github-issue-lookup", 1);
	await page.tap("[data-screen=worktree] .branch-button");
	await page.until(`document.querySelector("[data-action-row=pull-request]")`, "the Branch sheet showed");
	await page.tap("[data-action-row=pull-request]");
	await page.until(`document.querySelector("[data-sheet=pull-request]")`, "the sheet opened");
	await expectFields(FIELDS.pullRequest);
});

test.skipIf(browserPath === null)("the Rebase sheet's Onto, the desktop's own field, is 16px", async () => {
	const page = await openWorktree("feat/github-issue-lookup", 1);
	await page.tap("[data-screen=worktree] .branch-button");
	await page.until(`document.querySelector("[data-action-row=rebase]")`, "the Branch sheet showed");
	await page.tap("[data-action-row=rebase]");
	await page.until(`document.querySelector("[data-field=onto] input")`, "the sheet opened");
	await expectFields(["field-input"]);
});

test.skipIf(browserPath === null)("the Terminal screen's hidden field, xterm's own, and the box to copy by hand are 16px", async () => {
	const page = await openWorktree("feat/github-issue-lookup", 1);
	await page.tap("[data-start-session]");
	await page.until(`document.querySelector("[data-sheet=start] [data-field=command]")`, "the start sheet opened");
	// The start sheet's command field is 16px too (issue 950).
	await expectFields(FIELDS.startCommand);
	await passRunGuard(page, "[data-action-row=shell]");
	await page.tap("[data-action-row=shell]");
	await screen("terminal");
	await page.until(`document.querySelector(".xterm-helper-textarea")`, "xterm opened");
	await page.tap(".xterm-screen");
	await expectFields(FIELDS.terminal);
	// A long press on the first text drawn selects a word, and Copy, which this browser blocks, shows the box.
	const word = `[...document.querySelectorAll(".xterm-rows span")].find(span => /\\w{2}/.test(span.textContent))`;
	await page.until(word, "the terminal drew text");
	const at = await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${word}.getBoundingClientRect(); return { x: box.left + 12, y: box.top + box.height / 2 }; })()`);
	await page.finger.down(at);
	await page.until(`document.querySelector(".selection-bar")`, "the long press selected text");
	await page.finger.up();
	await page.tap(".selection-bar [data-action=copy]");
	await page.until(`document.querySelector("[data-copy-box]")`, "the box to copy by hand showed");
	await expectFields(FIELDS.copyByHand);
});

test.skipIf(browserPath === null)("the box to paste into by hand is 16px (issue 949)", async () => {
	const page = await openWorktree("feat/github-issue-lookup", 1);
	await page.tap("[data-start-session]");
	await page.until(`document.querySelector("[data-sheet=start] [data-field=command]")`, "the start sheet opened");
	await passRunGuard(page, "[data-action-row=shell]");
	await page.tap("[data-action-row=shell]");
	await screen("terminal");
	await page.until(`document.querySelector("[data-key=paste]:not(:disabled)")`, "the keys turned on");
	// This browser does not let the page read the clipboard, so Paste shows the box.
	await page.tap("[data-key=paste]");
	await page.until(`document.querySelector("#paste-box")`, "the box to paste into showed");
	await expectFields(FIELDS.pasteByHand);
});

test.skipIf(browserPath === null)("Settings' dictation box is 16px", async () => {
	const page = await openWorkspace();
	await page.tap("[data-open=settings]");
	await screen("settings");
	await phone!.until(`document.querySelector("[data-dictation=settings]")`, "the dictation rows showed");
	await expectFields(FIELDS.settings);
	await page.tap("[data-action=report-problem]");
	await screen("report");
	await expectFields(FIELDS.report);
});

test.skipIf(browserPath === null)("the editor's text, and its Find and Go to line field, are 16px (issue 823)", async () => {
	const page = await openWorktree("feat/github-issue-lookup", 3);
	await page.until(`document.querySelector('button[data-tree-path="README.md"]')`, "the Files tab showed");
	await page.tap('button[data-tree-path="README.md"]');
	await screen("file");
	// The demo lets phones edit its pretend files.
	await page.until(`document.querySelector(".file-edit")?.disabled === false`, "Edit could be pressed");
	await page.tap(".file-edit");
	await screen("file-editor");
	await page.until(`document.querySelector(".cm-content")`, "the editor opened");
	await page.tap(".cm-content .cm-line");
	await expectFields(["Text of README.md"]);
	for (const label of ["Find", "Go to line"]) {
		const tool = `[...document.querySelectorAll(".edit-tool")].find(each => each.textContent === ${JSON.stringify(label)})`;
		await page.until(`${tool}?.disabled === false`, `${label} could be pressed`);
		await page.evaluate(`${tool}.setAttribute("data-tapped", "")`);
		await page.tap("[data-tapped]");
		await page.evaluate(`document.querySelectorAll("[data-tapped]").forEach(each => each.removeAttribute("data-tapped"))`);
		// Each bar opens its own field, which takes the keyboard: "Find in this file", then "Line, 1 to" the last line.
		const named = label === "Find" ? "Find in this file" : "Line, 1 to";
		await page.until(`document.activeElement?.id === "edit-field" && document.activeElement.getAttribute("aria-label").startsWith(${JSON.stringify(named)})`, `the ${label} field took the keyboard`);
		await expectFields(FIELDS.editor);
	}
});

test.skipIf(browserPath === null)("Compare changes' choosers are 16px (issue 920)", async () => {
	const page = await openWorkspace();
	await page.tap("[data-arena-open]");
	await screen("arena");
	await page.tap("[data-action=compare]");
	await screen("arena-compare");
	await expectFields(FIELDS.compare);
});

test.skipIf(browserPath === null)("a field with no class of its own is 16px, so a field added later is too", async () => {
	await openWelcome();
	const sizes = await phone!.evaluate<number[]>(`["textarea", "select", "input"].map(tag => {
		const element = document.body.appendChild(document.createElement(tag));
		return parseFloat(getComputedStyle(element).fontSize);
	})`);
	expect(sizes).toEqual([16, 16, 16]);
});

test.skipIf(browserPath === null)("the viewport still lets a pinch zoom", async () => {
	await openWelcome();
	const content = await phone!.evaluate<string>(`document.querySelector("meta[name=viewport]").content`);
	expect(content).not.toContain("maximum-scale");
	expect(content).not.toContain("user-scalable");
});

test.skipIf(browserPath === null)("the box on a card that asks is 16px (issue 1236)", async () => {
	// The demo asks no question, so this page is paired with a desktop that does.
	const question = { session: "s1", id: "a".repeat(32), repository: timber.path, worktree: timber.worktrees[0]!.id, path: timber.worktrees[0]!.path, name: "Claude Code", text: "What name?", askedAt: 1, waiting: null };
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, log: () => {},
		handlers: { ...handlers, listRepositories: async () => sampleRepositories, readShowOrchestration: async () => true, readCrewQuestions: async () => [question] },
		pairing: createPhonePairing({ file: join(root, "store", "asked.json"), desktopName: "Test desktop" }),
	});
	const page = await openPhonePage(bridge.newOffer().link);
	phone = page;
	await screen("confirm");
	await page.tap(".button-main");
	await screen("workspace");
	await page.tap("[data-open=settings]");
	await screen("settings");
	await page.tap("[data-orchestration-switch] [role=switch]");
	await page.until(`document.querySelector("[data-orchestration-switch=on]")`, "the switch turned on");
	await page.tap("button[aria-label=Back]");
	const row = `[data-repository="${timber.path}"] [data-repository-row=orchestration]`;
	await page.until(`document.querySelector(${JSON.stringify(row)})`, "the Orchestration row showed");
	await page.tap(row);
	await screen("orchestration");
	await page.until(`document.querySelector(".card-crew textarea")`, "the question showed");
	await expectFields(FIELDS.crewQuestion);
});

test.skipIf(browserPath === null)("Confirm's name field for a computer is 16px (issue 1647)", async () => {
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, log: () => {}, handlers,
		pairing: createPhonePairing({ file: join(root, "store", "computer.json"), desktopName: "Test desktop" }),
	});
	phone = await openPhonePage(bridge.newOffer("computer").link);
	await screen("confirm");
	await expectFields(FIELDS.confirm);
});

test.skipIf(browserPath === null)("Dispatch's choosers are 16px (issue 1094)", async () => {
	const page = await openWorkspace();
	await page.tap("[data-open=settings]");
	await screen("settings");
	await page.tap("[data-orchestration-switch] [role=switch]");
	await page.tap("button[aria-label=Back]");
	const row = `[data-repository="${timber.path}"] [data-repository-row=orchestration]`;
	await page.until(`document.querySelector(${JSON.stringify(row)})`, "the Orchestration row showed");
	await page.tap(row);
	await screen("orchestration");
	await page.tap("[data-dispatch]");
	await screen("dispatch");
	await page.until(`document.querySelector("[data-dispatch-issue] input:not(:disabled)")`, "the open issues showed");
	await page.tap("[data-dispatch-issue]:has(input:not(:disabled)) .dispatch-tick");
	await page.until(`document.querySelector("[name=dispatch-workflow]")`, "the ticked issue showed its workflow");
	await expectFields([...SHARED_DISPATCH_FIELDS, ...FIELDS.dispatch.filter(name => name !== "dispatch-racer")]);
	// A raced issue (issue 1324) has each agent's fields in place of the workflow and the agent.
	await page.tap("[data-dispatch-issue]:has(input:not(:disabled)) .dispatch-race");
	await page.until(`document.querySelector("[name=dispatch-racer]")`, "the race's agents showed");
	await expectFields(["dispatch-racer", "field-input dispatch-effort"]);
});

test.skipIf(browserPath === null)("Plan work's fields are 16px (issue 1243)", async () => {
	const page = await openWorkspace();
	await page.tap("[data-open=settings]");
	await screen("settings");
	await page.tap("[data-orchestration-switch] [role=switch]");
	await page.tap("button[aria-label=Back]");
	const row = `[data-repository="${timber.path}"] [data-repository-row=orchestration]`;
	await page.until(`document.querySelector(${JSON.stringify(row)})`, "the Orchestration row showed");
	await page.tap(row);
	await screen("orchestration");
	await page.until(`document.querySelector("[data-orchestrator-plan]:not(:disabled)")`, "Plan could be pressed");
	await page.tap("[data-orchestrator-plan]");
	await screen("plan-start");
	await page.until(`document.querySelector("[name=plan-work-tracker]")`, "the trackers were read");
	await expectFields(FIELDS.planStart);
});

test.skipIf(browserPath === null)("Review plan's fields are 16px (issue 1243)", async () => {
	// The demo proposes no plan, so this page is paired with a desktop that does.
	const task = (id: number, issue: object) => ({ id, title: "Fix the port", brief: "Make the port 8080.", issue, agent: "Claude Code" });
	const rows = [task(1, { kind: "none", branch: "fix-port" }), task(2, { kind: "use", tracker: "github", key: "12" }), task(3, { kind: "new", tracker: "github", title: "Fix it", body: "" })];
	const plan = { repository: timber.path, proposed: { id: "a".repeat(32), revision: 1, session: "s1", goal: "", heard: true, rows }, approved: null, asks: [], paused: false, deciding: false };
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, log: () => {},
		handlers: { ...handlers, listRepositories: async () => sampleRepositories, readShowOrchestration: async () => true, readCrewPlan: async () => plan } as PhoneHandlers,
		pairing: createPhonePairing({ file: join(root, "store", "planned.json"), desktopName: "Test desktop" }),
	});
	const page = await openPhonePage(bridge.newOffer().link);
	phone = page;
	await screen("confirm");
	await page.tap(".button-main");
	await screen("workspace");
	await page.tap("[data-open=settings]");
	await screen("settings");
	await page.tap("[data-orchestration-switch] [role=switch]");
	await page.until(`document.querySelector("[data-orchestration-switch=on]")`, "the switch turned on");
	await page.tap("button[aria-label=Back]");
	const row = `[data-repository="${timber.path}"] [data-repository-row=orchestration]`;
	await page.until(`document.querySelector(${JSON.stringify(row)})`, "the Orchestration row showed");
	await page.tap(row);
	await screen("orchestration");
	await page.until(`document.querySelector("[data-plan-review]")`, "the plan showed");
	await page.evaluate(`document.querySelector("[data-plan-review]").scrollIntoView({ block: "center" })`);
	await page.tap("[data-plan-review]");
	await screen("plan-review");
	await expectFields(FIELDS.planReview);
});
