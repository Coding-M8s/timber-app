import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { WorktreeDialogFrame } from "../src/mainview/components/NewWorktreeDialog";
import { startWorkMode } from "../src/mainview/components/StartWorkDialog";
import { issueMentionHint } from "../src/mainview/pull-request-create-format";
import { backgroundAgentToast } from "../src/mainview/components/worktree-modes/agent-choice";
import { createWorktreeDialogController } from "../src/mainview/components/worktree-modes/dialog-controller";
import { createStartWorkModel } from "../src/mainview/components/worktree-modes/start-work-model";
import { createMockEngine } from "../src/mainview/engine/mock";
import { START_ELSEWHERE_REFUSAL, START_KEY_REFUSAL, branchPrefix, describeAssigneeRefusal, describeAssignment, describeBlock, describeQuestion, describeReassign, initialQuestion, startWorkChoice, startWorkRequest, startWorkSubmitLabel } from "../src/mainview/start-work-format";
import { selectedWorktree } from "../src/mainview/store/state";
import { boardShown, onScreen } from "../src/mainview/on-screen";
import { createAppStore } from "../src/mainview/store/store";
import { createSubmission } from "../src/mainview/store/submission";
import { ISSUE_LISTS, type IssueList } from "../src/shared/issue-lists";
import { type SuggestedIssue, readListedIssue } from "../src/shared/issue-search";
import type { NewWorktreeRequest, WorktreeCommandResult } from "../src/shared/model";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand, readTimberResult } from "../src/shared/timber-result";
import { newWorktreeArguments, readAssignment, unknownStartWorkOption, worktreeCommandResult, assigneeRefusal } from "../src/shared/worktree-commands";
import { takeTerminalFocus, wantTerminalFocus } from "../src/mainview/terminal-focus";
import { recordedResult } from "./support/timber";
import { NO_BASE, typedBase } from "../src/shared/rebase-command";

const TIMBER = "/work/timber";
const HERE = "example/timber";

const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};

/** As it appears in markup. */
const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;");

const issue = (change: Partial<SuggestedIssue> = {}): SuggestedIssue => ({
	tracker: "github", key: "42", url: `https://github.com/${HERE}/issues/42`, title: "Show the linked issue", status: { name: "Open", category: "open" }, assignee: null,
	worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none", generatedBranch: null, ...change,
});
const jira = (change: Partial<SuggestedIssue> = {}) => issue({ tracker: "jira", key: "TIM-91", url: "https://example.atlassian.net/browse/TIM-91", status: { name: "To Do", category: "open" }, ...change });
const linear = (change: Partial<SuggestedIssue> = {}) => issue({ tracker: "linear", key: "API-21", url: "https://linear.app/example/issue/API-21", status: { name: "Backlog", category: "open" }, ...change });

const failedRun = (change: Partial<Extract<WorktreeCommandResult, { outcome: "failed" }>> = {}): WorktreeCommandResult => ({
	outcome: "failed", failure: { command: null, diagnostic: "refused", output: null }, worktree: null, created: false, setupSkipped: false, ...change,
});

describe("newWorktreeArguments for an issue", () => {
	test("--branch, -c, and --assign go among the options, and the issue's selector stays after --", () => {
		for (const name of ["github:42", "jira:TIM-91", "linear:API-21"]) {
			const request: NewWorktreeRequest = { repository: TIMBER, name, base: "develop", workflow: "review", branch: "X-1-short", allowClosed: true, assign: "assign" };
			expect(newWorktreeArguments(request, "/tmp/r.json")).toEqual([
				"new", "--base", "develop", "--workflow", "review", "--branch", "X-1-short", "-c", "--assign",
				"--no-setup", "--result-file", "/tmp/r.json", "--no-editor", "--no-agent", "--", name,
			]);
		}
		expect(describeTimberCommand(newWorktreeArguments({ repository: TIMBER, name: "jira:TIM-91", base: null, assign: "assign" }, RESULT_FILE_PLACEHOLDER)))
			.toBe("timber new --assign --no-setup --result-file <temporary file> --no-editor --no-agent -- jira:TIM-91");
	});

	test("without them, the command is the one New branch has always run", () => {
		expect(newWorktreeArguments({ repository: TIMBER, name: "feat/x", base: null }, "/tmp/r.json"))
			.toEqual(["new", "--no-setup", "--result-file", "/tmp/r.json", "--no-editor", "--no-agent", "--", "feat/x"]);
	});
});

describe("reading what Timber did about the assignee", () => {
	const run = (fields: object, exitCode = 0, output = "") => {
		const base = JSON.parse(recordedResult.succeeded);
		const text = JSON.stringify({ ...base, ...fields, ...(exitCode === 0 ? {} : { outcome: "failed", exitCode, diagnostic: "GitHub issue GH-42 is assigned to jo-park. Nothing was created.", materialized: false }) });
		return worktreeCommandResult({ command: "timber new", result: readTimberResult("new", text, exitCode), output: { text: output, truncated: false } });
	};

	test("each result is kept, with the names made safe to show", () => {
		for (const result of ["assigned", "reassigned", "already-mine", "failed", "not-attempted"] as const) {
			const read = readAssignment({ tracker: "github", key: "42", result, me: "octo\u0007sam", previous: ["jo-park"], diagnostic: result === "failed" ? "no permission" : null });
			expect(read).toEqual({ result, me: "octo�sam", previous: ["jo-park"], diagnostic: result === "failed" ? "no permission" : null });
		}
		for (const bad of [null, "assigned", { result: "maybe", me: "a", previous: [], diagnostic: null }, { result: "assigned", me: 1, previous: [], diagnostic: null }, { result: "assigned", me: "a", previous: [1], diagnostic: null }]) {
			expect(readAssignment(bad)).toBeUndefined();
		}
	});

	test("a record carries it on success and on Timber's refusal, and a record without it has none", () => {
		const assignment = { tracker: "github", key: "42", result: "assigned", me: "octo-sam", previous: [], diagnostic: null };
		expect(run({ assignment })).toMatchObject({ outcome: "succeeded", assignment: { result: "assigned", me: "octo-sam" } });
		const refused = run({ assignment: { ...assignment, result: "not-attempted", previous: ["jo-park"] }, worktree: null }, 1);
		expect(refused).toMatchObject({ outcome: "failed", created: false, assignment: { result: "not-attempted", previous: ["jo-park"] } });
		expect("assignment" in run({})).toBe(false);
	});

	test("a Timber without the options says Start work needs a newer one", () => {
		for (const option of ["--assign", "--branch"]) {
			const result = worktreeCommandResult({ command: "timber new", result: readTimberResult("new", null, 1), output: { text: `error: unknown option '${option}'\n`, truncated: false } });
			expect(result.outcome === "failed" && result.failure.diagnostic).toBe(unknownStartWorkOption(option));
		}
	});
});

describe("assignedToMe in a listed issue", () => {
	const listed = { tracker: "github", key: "42", url: `https://github.com/${HERE}/issues/42`, title: "T", status: { name: "Open", category: "open" }, assignee: "jo-park", worktree: null, pullRequests: [] };
	test("is read when Timber gives it, and unknown when it is left out or cannot be read", () => {
		expect(readListedIssue({ ...listed, assignedToMe: false })?.assignedToMe).toBe(false);
		expect(readListedIssue({ ...listed, assignedToMe: true })?.assignedToMe).toBe(true);
		expect(readListedIssue(listed)?.assignedToMe).toBeNull();
		expect(readListedIssue({ ...listed, assignedToMe: "yes" })?.assignedToMe).toBeNull();
	});
});

describe("blocks in a listed issue", () => {
	const listed = { tracker: "github", key: "46", url: `https://github.com/${HERE}/issues/46`, title: "T", status: { name: "Open", category: "open" }, assignee: null, worktree: null, pullRequests: [] };
	const blocker = { key: "42", title: "Show the linked issue", url: `https://github.com/${HERE}/issues/42` };
	test("are read when Timber gives them, and unknown when left out, as from an older Timber", () => {
		expect(readListedIssue({ ...listed, blockedBy: [blocker], blocked: true })).toMatchObject({ blockedBy: [blocker], blocked: true });
		expect(readListedIssue({ ...listed, blockedBy: [], blocked: false })).toMatchObject({ blockedBy: [], blocked: false });
		expect(readListedIssue(listed)).toMatchObject({ blockedBy: null, blocked: null });
	});

	test("one blocker that cannot be read leaves the field unknown, never the issue or the list unread", () => {
		for (const bad of [{ ...blocker, key: "" }, { ...blocker, key: 42 }, { ...blocker, title: null }, { ...blocker, url: "http://github.com/x/y/issues/1" }, "42"]) {
			expect(readListedIssue({ ...listed, blockedBy: [blocker, bad], blocked: true })).toMatchObject({ key: "46", blockedBy: null, blocked: true });
		}
		expect(readListedIssue({ ...listed, blockedBy: "42", blocked: "yes" })).toMatchObject({ blockedBy: null, blocked: null });
	});
});

describe("a blocked issue", () => {
	const blocker = (key: string, url = `https://github.com/${HERE}/issues/${key}`) => ({ key, title: `Issue ${key}`, url });
	test("names each open blocker on its mark and on Start work, which it refuses", () => {
		const one = issue({ key: "46", url: `https://github.com/${HERE}/issues/46`, blockedBy: [blocker("12")], blocked: true });
		expect(describeBlock(one)).toEqual({ mark: "Blocked by #12", reason: "Blocked by #12. Finish it first." });
		expect(startWorkChoice(one, HERE)).toEqual({ ok: false, reason: "Blocked by #12. Finish it first." });
		const two = jira({ blockedBy: [{ key: "TIM-4", title: "A", url: "https://example.atlassian.net/browse/TIM-4" }, { key: "PROJ-4", title: "B", url: "https://example.atlassian.net/browse/PROJ-4" }], blocked: true });
		expect(startWorkChoice(two, HERE)).toEqual({ ok: false, reason: "Blocked by TIM-4, PROJ-4. Finish those first." });
		expect(startWorkChoice(linear({ blockedBy: [{ key: "API-19", title: "C", url: "https://linear.app/example/issue/API-19" }], blocked: true }), null)).toEqual({ ok: false, reason: "Blocked by API-19. Finish it first." });
	});

	test("names a GitHub blocker in another repository with that repository, and caps a long list", () => {
		const elsewhere = issue({ blockedBy: [blocker("12"), blocker("3", "https://github.com/other/lib/issues/3")], blocked: true });
		expect(describeBlock(elsewhere)?.mark).toBe("Blocked by #12, other/lib#3");
		const many = issue({ blockedBy: Array.from({ length: 7 }, (_, index) => blocker(String(index + 1))), blocked: true });
		expect(describeBlock(many)?.reason).toBe("Blocked by #1, #2, #3, #4, #5 and 2 more. Finish those first.");
	});

	test("with the links read and no open blocker is blocked by its label", () => {
		const label = { mark: "Labeled blocked", reason: "Labeled blocked. Remove the label to start work." };
		expect(describeBlock(jira({ blockedBy: [], blocked: true }))).toEqual(label);
		expect(startWorkChoice(linear({ blockedBy: [], blocked: true }), null)).toEqual({ ok: false, reason: label.reason });
	});

	test("with the links unknown names both the label and blockers, since a blocker this app could not read leaves them unknown too", () => {
		expect(describeBlock(jira({ blockedBy: null, blocked: true }))).toEqual({ mark: "Blocked in Jira", reason: "Blocked in Jira. Remove the blocked label or finish its blockers to start work." });
		const unreadable = readListedIssue({ tracker: "github", key: "46", url: `https://github.com/${HERE}/issues/46`, title: "T", status: { name: "Open", category: "open" }, assignee: null, worktree: null, pullRequests: [], blockedBy: [{ key: "42", title: "T", url: "http://github.com/x/y/issues/42" }], blocked: true })!;
		expect(startWorkChoice(unreadable, HERE)).toEqual({ ok: false, reason: "Blocked in GitHub. Remove the blocked label or finish its blockers to start work." });
	});

	test("is one Timber says is blocked: not blocked or unknown keeps Start work", () => {
		expect(describeBlock(issue({ blocked: false }))).toBeNull();
		expect(describeBlock(issue({ blockedBy: null, blocked: null }))).toBeNull();
		expect(startWorkChoice(jira({ blockedBy: null, blocked: null }), HERE)).toEqual({ ok: true, selector: "jira:TIM-91" });
		expect(startWorkChoice(issue({ blockedBy: [], blocked: false }), HERE)).toEqual({ ok: true, selector: "github:42" });
	});

	test("with a worktree still offers Open worktree, and a refusal that lasts is said before the block", () => {
		expect(startWorkChoice(jira({ blocked: true, worktree: { path: "/w", branch: "TIM-91-x" } }), HERE)).toBeNull();
		expect(startWorkChoice(issue({ blocked: true, url: "https://github.com/other/repo/issues/42" }), HERE)).toEqual({ ok: false, reason: START_ELSEWHERE_REFUSAL });
		expect(startWorkChoice(jira({ key: "TIM 91", blocked: true }), HERE)).toEqual({ ok: false, reason: START_KEY_REFUSAL });
	});
});

describe("startWorkChoice", () => {
	test("GitHub, Jira, and Linear issues start with their whole selector, a card with a worktree offers Open worktree instead", () => {
		expect(startWorkChoice(issue(), HERE)).toEqual({ ok: true, selector: "github:42" });
		expect(startWorkChoice(jira(), HERE)).toEqual({ ok: true, selector: "jira:TIM-91" });
		expect(startWorkChoice(linear(), null)).toEqual({ ok: true, selector: "linear:API-21" });
		expect(startWorkChoice(jira({ worktree: { path: "/w", branch: "TIM-91-x" } }), HERE)).toBeNull();
	});

	test("a GitHub issue of another repository, or a key Timber cannot be given whole, cannot start here", () => {
		expect(startWorkChoice(issue({ url: "https://github.com/other/repo/issues/42" }), HERE)).toEqual({ ok: false, reason: START_ELSEWHERE_REFUSAL });
		expect(startWorkChoice(issue(), null)).toEqual({ ok: false, reason: START_ELSEWHERE_REFUSAL });
		expect(startWorkChoice(jira({ key: "TIM 91" }), HERE)).toEqual({ ok: false, reason: START_KEY_REFUSAL });
	});

	test("someone else's issue starts too: the dialog asks whether to replace them (issue 633)", () => {
		expect(startWorkChoice(issue({ assignee: "jo-park", assignedToMe: false }), HERE)).toEqual({ ok: true, selector: "github:42" });
		expect(startWorkChoice(jira({ assignee: "Sam Okafor", assignedToMe: false }), HERE)).toEqual({ ok: true, selector: "jira:TIM-91" });
		expect(startWorkChoice(linear({ assignee: "Sam", assignedToMe: false }), null)).toEqual({ ok: true, selector: "linear:API-21" });
	});

	test("unassigned, mine, or an owner nobody can tell still starts", () => {
		expect(startWorkChoice(issue({ assignee: null, assignedToMe: false }), HERE)).toEqual({ ok: true, selector: "github:42" });
		expect(startWorkChoice(jira({ assignee: "Alex Doe", assignedToMe: true }), HERE)).toEqual({ ok: true, selector: "jira:TIM-91" });
		expect(startWorkChoice(linear({ assignee: "Sam", assignedToMe: null }), null)).toEqual({ ok: true, selector: "linear:API-21" });
	});

	test("a block still stops someone else's issue, and a refusal that lasts comes before it", () => {
		expect(startWorkChoice(jira({ assignee: "Sam Okafor", assignedToMe: false, blocked: true, blockedBy: [] }), HERE))
			.toEqual({ ok: false, reason: "Labeled blocked. Remove the label to start work." });
		expect(startWorkChoice(issue({ assignee: "jo-park", assignedToMe: false, url: "https://github.com/other/repo/issues/42" }), HERE))
			.toEqual({ ok: false, reason: START_ELSEWHERE_REFUSAL });
		expect(startWorkChoice(jira({ assignee: "Sam Okafor", assignedToMe: false, worktree: { path: "/w", branch: "TIM-91-x" } }), HERE)).toBeNull();
	});

	test("the branch hint names the ID a typed name must start with", () => {
		expect(branchPrefix("github", "42")).toBe("GH-42-");
		expect(branchPrefix("jira", "tim-91")).toBe("TIM-91-");
		expect(branchPrefix("linear", "API-21")).toBe("API-21-");
	});
});

describe("what Start work asks first", () => {
	test("unassigned, already mine, or unknown: nothing, and --assign", () => {
		for (const card of [issue(), jira({ assignee: "Alex Doe", assignedToMe: true }), linear({ assignee: "Sam", assignedToMe: null })]) {
			const question = initialQuestion(card);
			expect(question).toEqual({ closed: null, others: null, reassign: false });
			expect(describeReassign(question, card.tracker, card.key)).toBeNull();
			expect(describeQuestion(question, card.tracker, card.key)).toEqual([]);
			expect(startWorkSubmitLabel(question)).toBe("Start work");
			expect(startWorkRequest(TIMBER, "x:1", { branch: "", base: NO_BASE }, question, null).assign).toBe("assign");
		}
	});

	test("a closed issue asks too and passes -c", () => {
		const question = initialQuestion(linear({ status: { name: "Canceled", category: "closed" } }));
		expect(question.closed).toBe("Canceled");
		expect(describeQuestion(question, "linear", "API-21")).toEqual(["API-21 is Canceled in Linear. Start work anyway creates its worktree (-c) and does not reopen it."]);
		expect(startWorkSubmitLabel(question)).toBe("Start work anyway");
		expect(startWorkRequest(TIMBER, "linear:API-21", { branch: "", base: NO_BASE }, question, null)).toMatchObject({ allowClosed: true, assign: "assign" });
	});

	test("someone else's issue asks, unticked: no assign option leaves them the issue, and ticking passes --reassign", () => {
		const card = jira({ assignee: "Sam Okafor", assignedToMe: false });
		const question = initialQuestion(card);
		expect(question).toEqual({ closed: null, others: ["Sam Okafor"], reassign: false });
		expect(startWorkRequest(TIMBER, "jira:TIM-91", { branch: "", base: NO_BASE }, question, null)).toEqual({ repository: TIMBER, name: "jira:TIM-91", base: null });
		expect(describeReassign(question, "jira", "TIM-91")).toEqual({ label: "Assign to me, replacing Sam Okafor", hint: "Sam Okafor keeps TIM-91, and the worktree is created without assigning it." });
		expect(describeAssignment(undefined, "jira", "TIM-91", question)).toEqual({ text: "Sam Okafor keeps TIM-91.", problem: false });
		const ticked = { ...question, reassign: true };
		expect(startWorkRequest(TIMBER, "jira:TIM-91", { branch: "", base: NO_BASE }, ticked, null).assign).toBe("reassign");
		expect(describeReassign(ticked, "jira", "TIM-91")?.hint).toBe("TIM-91 becomes yours in Jira (--reassign).");
		expect(startWorkSubmitLabel(ticked)).toBe("Start work");
	});

	test("the request keeps the issue's selector whatever the branch, base, and workflow", () => {
		const question = initialQuestion(jira());
		expect(startWorkRequest(TIMBER, "jira:TIM-91", { branch: " TIM-91-proxy ", base: typedBase(" develop ") }, question, "review"))
			.toEqual({ repository: TIMBER, name: "jira:TIM-91", base: "develop", workflow: "review", branch: "TIM-91-proxy", assign: "assign" });
		expect(startWorkRequest(TIMBER, "jira:TIM-91", { branch: "  ", base: NO_BASE }, question, null)).toEqual({ repository: TIMBER, name: "jira:TIM-91", base: null, assign: "assign" });
		// A local branch picked from Start from's list shows by its name and is given by its full ref (issue 1203).
		expect(startWorkRequest(TIMBER, "jira:TIM-91", { branch: "", base: { text: "main", local: "refs/heads/main" } }, question, null).base).toBe("refs/heads/main");
	});
});

describe("assigneeRefusal", () => {
	const notAttempted = (previous: string[], me = "octo-sam") => ({ result: "not-attempted" as const, me, previous, diagnostic: null });

	test("Timber's refusal of --assign names the assignees, and the failure asks to choose whether to replace them", () => {
		expect(assigneeRefusal(failedRun({ assignment: notAttempted(["jo-park"]) }))).toEqual(["jo-park"]);
		// A card read before someone took the issue, as unassigned or as the person's, is refused the same way.
		expect(assigneeRefusal(failedRun({ assignment: notAttempted(["jo-park", "sam"]) }))).toEqual(["jo-park", "sam"]);
		expect(describeAssigneeRefusal(["jo-park"], "github", "44")).toBe("#44 is assigned to jo-park in GitHub. Nothing was created or assigned. Choose whether to replace them, then start work again.");
		expect(describeAssigneeRefusal(["Sam Okafor", "Jo Park"], "jira", "TIM-90")).toBe("TIM-90 is assigned to Sam Okafor and Jo Park in Jira. Nothing was created or assigned. Choose whether to replace them, then start work again.");
	});

	test("anything else is an ordinary failure", () => {
		// Created anyway, mine, no names, or another result.
		expect(assigneeRefusal(failedRun({ created: true, assignment: notAttempted(["jo-park"]) }))).toBeNull();
		expect(assigneeRefusal(failedRun({ assignment: notAttempted(["octo-sam"]) }))).toBeNull();
		expect(assigneeRefusal(failedRun({ assignment: notAttempted([]) }))).toBeNull();
		expect(assigneeRefusal(failedRun())).toBeNull();
		expect(assigneeRefusal(failedRun({ assignment: { ...notAttempted(["jo-park"]), result: "failed" } }))).toBeNull();
		// A later step failed on an issue that is mine, beside others: Timber did not refuse over the assignee.
		expect(assigneeRefusal(failedRun({ assignment: notAttempted(["Octo-Sam", "jo-park"]) }))).toBeNull();
	});
});

describe("describeAssignment", () => {
	test("says what Timber did, and marks a write that failed as a problem", () => {
		const of = (result: "assigned" | "reassigned" | "already-mine" | "failed" | "not-attempted", previous: string[] = [], diagnostic: string | null = null) => ({ result, me: "Alex Doe", previous, diagnostic });
		expect(describeAssignment(of("assigned"), "jira", "TIM-91")).toEqual({ text: "Assigned TIM-91 to Alex Doe.", problem: false });
		expect(describeAssignment(of("reassigned", ["Sam Okafor", "Jo Park"]), "jira", "TIM-91")).toEqual({ text: "Assigned TIM-91 to Alex Doe, replacing Sam Okafor and Jo Park.", problem: false });
		expect(describeAssignment(of("already-mine"), "github", "42")).toEqual({ text: "#42 was already assigned to you.", problem: false });
		expect(describeAssignment(of("failed", [], "The login may not assign issues."), "linear", "API-21")).toEqual({ text: "Could not assign API-21 to you: The login may not assign issues.", problem: true });
		expect(describeAssignment(undefined, "linear", "API-21").problem).toBe(true);
	});
});

/** The board's card for a key, as the mock lists it. */
async function boardIssue(engine: ReturnType<typeof createMockEngine>, tracker: SuggestedIssue["tracker"], key: string, list: IssueList = "sprint"): Promise<SuggestedIssue> {
	const result = await engine.listIssues({ repository: TIMBER, list, tracker });
	if (!result.ok || result.outcome !== "found") throw new Error("no list");
	const found = result.issues.find(candidate => candidate.key === key);
	if (!found) throw new Error(`no ${key}`);
	return found;
}

/** The Start work dialog as StartWorkDialog.tsx wires it, without a window, on the mock engine, noting every `timber new` it asks for. */
async function startWork(pick: (engine: ReturnType<typeof createMockEngine>) => Promise<SuggestedIssue>, missingExecutables: string[] = [], stay?: () => boolean) {
	const engine = createMockEngine();
	engine.missingExecutables(missingExecutables);
	const asked: NewWorktreeRequest[] = [];
	const { newWorktree } = engine;
	engine.newWorktree = request => (asked.push(request), newWorktree(request));
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	const card = await pick(engine);
	const choice = startWorkChoice(card, HERE);
	if (!choice?.ok) throw new Error("cannot start");
	const repository = store.getState().repositories.find(candidate => candidate.path === TIMBER)!;
	const toasts: { toast: string; problem: boolean }[] = [];
	const submission = createSubmission((toast, problem) => toasts.push({ toast, problem: problem === true }));
	const model = createStartWorkModel(store, TIMBER, card, choice.selector, stay);
	const controller = createWorktreeDialogController(store, TIMBER, submission);
	const mode = () => startWorkMode(model, model.getState(), repository, card, choice.selector, submission);
	return {
		store, engine, asked, model, toasts, mode, card, controller,
		submit: () => controller.submit(mode()),
		render: () => renderToStaticMarkup(
			<WorktreeDialogFrame repositoryAgent={null}
				title="Start work" repository={repository} modes={[mode()]} selected={0} submission={submission.getState()}
				agents={store.getState().preferences.agents} agentLocations={store.getState().agentLocations} plan={controller.plan}
				onSelect={() => {}} onPickAgent={() => {}} onSubmit={() => {}} onClose={() => {}}
			/>,
		),
	};
}

describe("Start work in the mock app", () => {
	test("its Agent field picks the first agent found, marks the missing one, and starts the one picked", async () => {
		const dialog = await startWork(engine => boardIssue(engine, "github", "42"), ["claude"]);
		await dialog.controller.locateAgents();
		expect(dialog.render()).toContain('<option value="Claude Code">Claude Code (not found)</option><option value="Codex" selected="">Codex</option>');
		expect(await dialog.submit()).toBe(true);
		await settle();
		expect(dialog.store.getState().terminals.map(session => session.name)).toContain("Codex");
	});

	test("with a workflow that sets an agent, another agent picked in its place starts after the workflow's setup (issue 769)", async () => {
		const dialog = await startWork(engine => boardIssue(engine, "github", "42"));
		await dialog.controller.readWorkflows();
		dialog.model.edit({ workflow: "review" });
		const mode = () => startWorkMode(dialog.model, dialog.model.getState(), dialog.store.getState().repositories.find(candidate => candidate.path === TIMBER)!, dialog.card, "github:42", createSubmission(() => {}), dialog.controller.getState().workflows);
		expect(dialog.controller.plan(mode().workflow)).toMatchObject({ source: "workflow", kind: "command" });
		dialog.controller.pickAgent("Codex", mode().workflow);
		expect(dialog.controller.plan(mode().workflow)).toMatchObject({ source: "override", agent: { name: "Codex" } });
		expect(await dialog.controller.submit(mode())).toBe(true);
		await settle();
		const names = dialog.store.getState().terminals.map(session => session.name);
		expect(names).toContain("Setup");
		expect(names).toContain("Codex");
		expect(names).not.toContain("review");
	});

	test("GitHub, unassigned: the footer shows --assign first, and the worktree it creates is linked, selected, and assigned", async () => {
		const dialog = await startWork(engine => boardIssue(engine, "github", "42"));
		const command = "timber new --assign --no-setup --result-file <temporary file> --no-editor --no-agent -- github:42";
		expect(dialog.render()).toContain(escaped(command));
		expect(dialog.render()).not.toContain("start-work-question");
		expect(await dialog.submit()).toBe(true);
		expect(dialog.asked).toEqual([{ repository: TIMBER, name: "github:42", base: null, assign: "assign" }]);
		const worktree = selectedWorktree(dialog.store.getState())?.worktree;
		expect(worktree?.issue).toEqual({ kind: "linked", tracker: "github", key: "42", url: `https://github.com/${HERE}/issues/42` });
		expect(dialog.toasts.at(-1)).toEqual({ toast: `Created worktree ${worktree!.branch}. Assigned #42 to octo-sam.`, problem: false });
	});

	test("Jira, with an edited branch, base, and workflow-free run: the link stays and the Pull request tab names the issue", async () => {
		const dialog = await startWork(engine => boardIssue(engine, "jira", "TIM-91"));
		dialog.model.edit({ branch: "TIM-91-proxy-login", base: typedBase("origin/develop") });
		expect(dialog.render()).toContain(escaped("timber new --base origin/develop --branch TIM-91-proxy-login --assign --no-setup"));
		expect(await dialog.submit()).toBe(true);
		const worktree = selectedWorktree(dialog.store.getState())?.worktree!;
		expect(worktree.branch).toBe("TIM-91-proxy-login");
		expect(worktree.issue).toMatchObject({ kind: "linked", tracker: "jira", key: "TIM-91" });
		// Its Pull request tab: the key leads the title, and Timber's Refs line is named under Description.
		dialog.store.showTab("pull-request");
		dialog.store.startPullRequestForm(TIMBER, worktree);
		await settle();
		expect(dialog.store.getState().pullRequestForms[worktree.id]?.title).toStartWith("TIM-91: ");
		expect(issueMentionHint(worktree.issue)).toBe("Timber adds Refs TIM-91 unless the description already mentions it.");
	});

	test("Linear, with an edited branch: the name Timber refuses creates nothing, and a good one keeps the link", async () => {
		// Linear's open list is not set up in the samples: the card is as Timber would list it.
		const dialog = await startWork(async () => linear());
		dialog.model.edit({ branch: "rotate-tokens" });
		expect(await dialog.submit()).toBe(false);
		expect(selectedWorktree(dialog.store.getState())?.worktree?.branch).not.toBe("rotate-tokens");
		dialog.model.edit({ branch: "API-21-rotate-tokens" });
		expect(await dialog.submit()).toBe(true);
		expect(dialog.asked.map(request => request.branch)).toEqual(["rotate-tokens", "API-21-rotate-tokens"]);
		expect(selectedWorktree(dialog.store.getState())?.worktree?.issue).toMatchObject({ kind: "linked", tracker: "linear", key: "API-21" });
	});

	test("someone else's issue asks before replacing them: unticked, it starts without assigning, and they keep it", async () => {
		const dialog = await startWork(engine => boardIssue(engine, "jira", "TIM-90"));
		const markup = dialog.render();
		expect(markup).toContain("Assign to me, replacing Sam Okafor");
		expect(markup).toContain("Sam Okafor keeps TIM-90, and the worktree is created without assigning it.");
		expect(markup).toMatch(/<input type="checkbox" name="reassign"\/>/);
		expect(markup).not.toContain("--assign");
		expect(await dialog.submit()).toBe(true);
		expect(dialog.asked[0]!.assign).toBeUndefined();
	});

	test("ticking Assign to me shows --reassign in the command before it runs, and replaces them", async () => {
		const dialog = await startWork(engine => boardIssue(engine, "github", "44"));
		dialog.model.setReassign(true);
		const markup = dialog.render();
		expect(markup).toContain(escaped("timber new --reassign --no-setup"));
		expect(markup).toContain("#44 becomes yours in GitHub (--reassign).");
		expect(await dialog.submit()).toBe(true);
		expect(dialog.asked.map(request => request.assign)).toEqual(["reassign"]);
	});

	test("Cancel runs nothing: closing the dialog asks Timber for nothing and assigns nothing", async () => {
		const engine = createMockEngine();
		const asked: NewWorktreeRequest[] = [];
		const { newWorktree } = engine;
		engine.newWorktree = request => (asked.push(request), newWorktree(request));
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		const card = await boardIssue(engine, "jira", "TIM-91");
		store.openDialog({ kind: "start-work", repository: TIMBER, issue: card });
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain("Start work on TIM-91 in timber");
		const before = store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.length;
		store.closeDialog();
		await settle();
		expect(asked).toEqual([]);
		expect(store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.length).toBe(before);
	});

	test("a stale card that said the issue was mine gets the same failure once someone else has it, and then the choice", async () => {
		const dialog = await startWork(async engine => ({ ...await boardIssue(engine, "jira", "TIM-90"), assignedToMe: true }));
		expect(dialog.render()).not.toContain("Assign to me, replacing");
		expect(await dialog.submit()).toBe(false);
		const shown = dialog.render().replace(/<pre class="failure-output"[\s\S]*?<\/pre>/, "");
		expect(shown).toContain("TIM-90 is assigned to Sam Okafor in Jira. Nothing was created or assigned. Choose whether to replace them, then start work again.");
		expect(shown).toContain("Assign to me, replacing Sam Okafor");
		// Starting again unticked creates the worktree and leaves them the issue.
		expect(await dialog.submit()).toBe(true);
		expect(dialog.asked.map(request => request.assign)).toEqual(["assign", undefined]);
	});

	test("when the board could not tell, Timber's refusal names the assignee, nothing was created or assigned, and the form asks", async () => {
		const dialog = await startWork(async engine => ({ ...await boardIssue(engine, "github", "44"), assignedToMe: null }));
		const worktrees = () => dialog.store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.length;
		const before = worktrees();
		expect(dialog.render()).not.toContain("start-work-question");
		expect(await dialog.submit()).toBe(false);
		expect(dialog.asked.map(request => request.assign)).toEqual(["assign"]);
		const markup = dialog.render();
		expect(markup).toContain("#44 is assigned to jo-park in GitHub. Nothing was created or assigned. Choose whether to replace them, then start work again.");
		// Timber's own words offer --reassign; the app asks instead, unticked, so the command now has no assign option.
		const shown = markup.replace(/<pre class="failure-output"[\s\S]*?<\/pre>/, "");
		expect(markup).toContain("rerun with --reassign");
		expect(shown).toContain("Assign to me, replacing jo-park");
		expect(shown).toContain(escaped("timber new --no-setup"));
		expect(dialog.model.getState().step).toEqual({ kind: "form" });
		await settle();
		expect(worktrees()).toBe(before);
	});

	test("a closed issue asks first and passes -c", async () => {
		const dialog = await startWork(engine => boardIssue(engine, "github", "7"));
		expect(dialog.render()).toContain("#7 is Closed in GitHub.");
		expect(dialog.render()).toContain(escaped("timber new -c --assign --no-setup"));
		// The button keeps room for every label it can show, so it keeps one width.
		expect(dialog.render()).toContain('data-reserve="Run setup\nRunning\nStart work\nStart work anyway">Start work anyway</button>');
		expect(await dialog.submit()).toBe(true);
		expect(dialog.asked[0]).toMatchObject({ allowClosed: true, assign: "assign" });
	});
});

describe("Start work when Timber stops before setup", () => {
	test("the Run setup step says the issue was not assigned, and runs setup in the kept worktree", async () => {
		const dialog = await startWork(engine => boardIssue(engine, "jira", "TIM-91"));
		dialog.engine.endCommands("stops-after-create");
		expect(await dialog.submit()).toBe(false);
		const step = dialog.model.getState().step;
		expect(step).toMatchObject({ kind: "setup", assigned: false });
		const markup = dialog.render();
		expect(markup).toContain("so TIM-91 was not assigned to you.");
		expect(markup).toContain(">Run setup</button>");
		expect(await dialog.submit()).toBe(true);
		expect(dialog.asked.length).toBe(1);
	});
});

describe("Start work on the board", () => {
	test("once the worktree exists, the card offers Open worktree on the next read", async () => {
		const dialog = await startWork(engine => boardIssue(engine, "jira", "TIM-91"));
		expect(await dialog.submit()).toBe(true);
		const branch = selectedWorktree(dialog.store.getState())?.worktree.branch;
		dialog.store.openBoard(TIMBER);
		await settle();
		await dialog.store.pickBoardTracker(TIMBER, "jira");
		await settle();
		const markup = renderToStaticMarkup(<App store={dialog.store} />);
		const card = [...markup.matchAll(/<li class="issue-card(?: [a-z ]+)?"[^>]*>([\s\S]*?)<\/li>/g)].map(match => match[1]!).find(one => one.includes(">TIM-91<"))!;
		expect(card).toContain(`title="Open the worktree ${branch}"`);
		expect(card).not.toContain("issue-card-start-work");
	});

	test("every list offers it on cards without a worktree, and it opens the dialog for that issue", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		store.openBoard(TIMBER);
		await settle();
		// Jira's samples have cards without a worktree in every list, both toggles on included.
		await store.pickBoardTracker(TIMBER, "jira");
		await settle();
		for (const list of ISSUE_LISTS) {
			await store.pickBoardList(TIMBER, list);
			await settle();
			const markup = renderToStaticMarkup(<App store={store} />);
			expect(markup).toContain('class="issue-card-start issue-card-start-work"');
		}
		const card = await boardIssue(engine, "jira", "TIM-8", "open");
		store.openDialog({ kind: "start-work", repository: TIMBER, issue: card });
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain("Start work on TIM-8 in timber");
		expect(markup).toContain(escaped("-- jira:TIM-8"));
	});
});

describe("Start work with the board left open (issue 701)", () => {
	/** Start work as StartWorkDialog.tsx wires it, with "Show the new worktree after Start work" as `focus`, from the open Jira board. */
	async function fromBoard(focus: boolean, key = "TIM-91") {
		const dialog = await startWork(engine => boardIssue(engine, "jira", key), [], () => !dialog.store.getState().preferences.focusAfterStartWork);
		await dialog.store.savePreferences({ focusAfterStartWork: focus });
		dialog.store.openBoard(TIMBER);
		await settle();
		await dialog.store.pickBoardTracker(TIMBER, "jira");
		await settle();
		// The wish is the window's, kept between tests: one left by an earlier test, whose mock made the same worktree, is put aside.
		wantTerminalFocus("no worktree");
		return { ...dialog, before: { selection: dialog.store.getState().selection, tab: dialog.store.getState().tab } };
	}

	/** The worktree Timber created for the issue, from the list read again. */
	const createdFor = (dialog: Awaited<ReturnType<typeof fromBoard>>, key: string) =>
		dialog.store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.find(worktree => worktree.issue?.kind === "linked" && worktree.issue.key === key);

	/** The card of an issue on the board as the window draws it. */
	const cardOf = (dialog: Awaited<ReturnType<typeof fromBoard>>, key: string) => {
		const markup = renderToStaticMarkup(<App store={dialog.store} />);
		return [...markup.matchAll(/<li class="issue-card(?: [a-z ]+)?"[^>]*>([\s\S]*?)<\/li>/g)].map(match => match[1]!).find(one => one.includes(`>${key}<`))!;
	};

	test("off: the board stays, nothing is selected, the tab and the keyboard stay, and setup and the agent run in the new worktree", async () => {
		const dialog = await fromBoard(false);
		expect(await dialog.submit()).toBe(true);
		await settle();
		const state = dialog.store.getState();
		expect(boardShown(onScreen(state))).toBe(TIMBER);
		expect(state.selection).toEqual(dialog.before.selection);
		expect(state.tab).toBe(dialog.before.tab);
		const created = createdFor(dialog, "TIM-91")!;
		expect(created).toBeDefined();
		expect(state.terminals.filter(session => session.worktree === created.id).map(session => session.name)).toContain("Claude Code");
		expect(takeTerminalFocus(created.id)).toBe(false);
		expect(dialog.toasts.at(-1)!.toast).toStartWith(`Created worktree ${created.branch}. `);
		expect(dialog.toasts.at(-1)!.toast).toEndWith(". Claude Code starts in the new worktree in the background.");
		expect(dialog.toasts.at(-1)!.toast).not.toContain("..");
	});

	test("off: the board is read again, so the card offers Open worktree in place of Start work", async () => {
		const dialog = await fromBoard(false);
		expect(cardOf(dialog, "TIM-91")).toContain("issue-card-start-work");
		expect(await dialog.submit()).toBe(true);
		await settle();
		const card = cardOf(dialog, "TIM-91");
		expect(card).toContain(`title="Open the worktree ${createdFor(dialog, "TIM-91")!.branch}"`);
		expect(card).not.toContain("issue-card-start-work");
	});

	test("off, with no agent: nothing is selected, and the toast names the worktree alone", async () => {
		const dialog = await fromBoard(false);
		dialog.controller.pickAgent(null);
		expect(await dialog.submit()).toBe(true);
		await settle();
		expect(boardShown(onScreen(dialog.store.getState()))).toBe(TIMBER);
		expect(dialog.store.getState().selection).toEqual(dialog.before.selection);
		const created = createdFor(dialog, "TIM-91")!;
		expect(dialog.toasts.at(-1)!.toast).toStartWith(`Created worktree ${created.branch}. `);
		expect(dialog.toasts.at(-1)!.toast).not.toContain("in the background");
	});

	test("off: an agent that does not start says so in a toast, since its pane is not on screen", async () => {
		const dialog = await fromBoard(false);
		dialog.engine.missingExecutables(["claude"]);
		dialog.controller.pickAgent("Claude Code");
		expect(await dialog.submit()).toBe(true);
		await settle();
		const created = createdFor(dialog, "TIM-91")!;
		expect(dialog.store.getState().toasts.at(-1)).toMatchObject({ text: `Claude Code did not start in ${created.branch}. Open the worktree to see why.`, problem: true });
		expect(dialog.store.getState().selection).toEqual(dialog.before.selection);
	});

	test("off: setup that does not start says so in a toast too", async () => {
		const dialog = await fromBoard(false);
		dialog.engine.endCommands("stops-after-create");
		expect(await dialog.submit()).toBe(false);
		const { openTerminal } = dialog.engine;
		dialog.engine.openTerminal = request => request.timberWorktreeSetup ? Promise.resolve({ outcome: "failed", message: "no setup here" }) : openTerminal(request);
		expect(await dialog.submit()).toBe(true);
		await settle();
		const created = createdFor(dialog, "TIM-91")!;
		expect(dialog.store.getState().toasts.map(toast => toast.text)).toContain(`Setup did not start in ${created.branch}. Open the worktree to see why.`);
		expect(dialog.store.getState().selection).toEqual(dialog.before.selection);
	});

	test("off: Run setup after Timber stopped before setup stays on the board too", async () => {
		const dialog = await fromBoard(false);
		dialog.engine.endCommands("stops-after-create");
		expect(await dialog.submit()).toBe(false);
		expect(await dialog.submit()).toBe(true);
		await settle();
		expect(boardShown(onScreen(dialog.store.getState()))).toBe(TIMBER);
		expect(dialog.store.getState().selection).toEqual(dialog.before.selection);
		expect(dialog.toasts.at(-1)!.toast).toStartWith("Setup started in ");
	});

	test("on: as before, the new worktree is selected, the board closes, the Workspace tab shows, and its terminal takes the keyboard", async () => {
		const dialog = await fromBoard(true);
		expect(await dialog.submit()).toBe(true);
		await settle();
		const state = dialog.store.getState();
		const created = createdFor(dialog, "TIM-91")!;
		expect(boardShown(onScreen(state))).toBeNull();
		expect(state.selection?.worktree).toBe(created.id);
		expect(state.tab).toBe("workspace");
		expect(takeTerminalFocus(created.id)).toBe(true);
		expect(dialog.toasts.at(-1)!.toast).not.toContain("in the background");
	});

	test("off does not touch New worktree: it still selects the worktree it creates", async () => {
		const dialog = await fromBoard(false);
		const result = await dialog.store.newWorktree({ repository: TIMBER, name: "plain-new", base: null });
		if (result.outcome !== "succeeded") throw new Error("not created");
		expect(dialog.store.getState().selection?.worktree).toBe(result.worktree!.id);
		expect(boardShown(onScreen(dialog.store.getState()))).toBeNull();
	});
});

describe("backgroundAgentToast", () => {
	test("adds the agent as a sentence of its own, after a toast with or without a period, whatever the agent is called", () => {
		expect(backgroundAgentToast("Created worktree GH-42-x. Assigned #42 to octo-sam.", "Claude Code")).toBe("Created worktree GH-42-x. Assigned #42 to octo-sam. Claude Code starts in the new worktree in the background.");
		expect(backgroundAgentToast("Setup started in GH-42-x", "the fix workflow's agent")).toBe("Setup started in GH-42-x. The fix workflow's agent starts in the new worktree in the background.");
		expect(backgroundAgentToast("Created worktree GH-42-x.", "codex (or the fix workflow's agent, if it sets one)")).toBe("Created worktree GH-42-x. Codex (or the fix workflow's agent, if it sets one) starts in the new worktree in the background.");
	});
});
