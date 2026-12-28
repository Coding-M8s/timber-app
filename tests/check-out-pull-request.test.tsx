import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import {
	CHECK_OUT_LABEL, type CheckOutAgents, FORK_REFUSAL, allRefused, describeUnlisted, ISSUE_ELSEWHERE_REFUSAL, checkOutChoice, checkOutPlan, checkOutRequest, describeCheckedOut, describePullRequest, firstOption,
} from "../src/mainview/check-out-format";
import { CheckOutDialogView, type CheckOutDialogViewProps, type KeptCheckOut, checkOutAgent, checkOutWorkflow, keptWithPlan, runCheckOut } from "../src/mainview/components/CheckOutPullRequestDialog";
import { startingAgent, withEditedPrompt } from "../src/mainview/components/worktree-modes/agent-choice";
import { WORKFLOW_AGENT_OPTION } from "../src/mainview/components/worktree-modes/dialog-controller";
import type { AgentSetting } from "../src/shared/agent";
import type { KeptWorktree } from "../src/mainview/components/worktree-modes/existing-branch-form";
import { createMockEngine } from "../src/mainview/engine/mock";
import { sampleWorkflows } from "../src/mainview/engine/mock-workflows";
import { selectedWorktree } from "../src/mainview/store/state";
import { boardShown, onScreen } from "../src/mainview/on-screen";
import { createAppStore } from "../src/mainview/store/store";
import type { LinkedPullRequest, SuggestedIssue } from "../src/shared/issue-search";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../src/shared/timber-result";
import { openWorktreeArguments } from "../src/shared/worktree-commands";
import { DEFAULT_TAGS } from "../src/shared/worktree-tags";

const TIMBER = "/work/timber";
const HERE = "example/timber";

const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};

async function startedStore(engine = createMockEngine()) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { store, engine };
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);

/** The text a command has once it is rendered as markup. */
const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("'", "&#x27;").replaceAll('"', "&quot;");

const pr = (number: number, branch: string, change: Partial<LinkedPullRequest> = {}): LinkedPullRequest => ({
	number, url: `https://github.com/${HERE}/pull/${number}`, branch, fromFork: false, draft: false, ...change,
});

const issue = (change: Partial<SuggestedIssue> = {}): SuggestedIssue => ({
	tracker: "github", key: "42", url: `https://github.com/${HERE}/issues/42`, title: "Title", status: { name: "Open", category: "open" }, assignee: null,
	worktree: null, pullRequests: [pr(48, "feat/header")], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none", generatedBranch: null, ...change,
});

/** The keys of the cards on screen that offer Check out PR, and those that show a worktree's pill. */
function cards(markup: string) {
	const all = [...markup.matchAll(/<li class="issue-card(?: [a-z ]+)?"[^>]*>([\s\S]*?)<\/li>/g)].map(match => match[1]!);
	const key = (card: string) => /class="issue-card-key">([^<]*)</.exec(card)![1];
	return {
		checkOut: all.filter(card => card.includes("issue-card-check-out")).map(key),
		pill: all.filter(card => card.includes("issue-card-worktree")).map(key),
	};
}

describe("which cards offer Check out PR", () => {
	test("an open issue with an open pull request and no worktree here", () => {
		expect(checkOutChoice(issue(), HERE)).toEqual({ issue: "github:42", options: [{ pullRequest: pr(48, "feat/header"), refused: null }] });
	});

	test("not an issue with a worktree here, a done one, one whose links could not be read, or one with none", () => {
		expect(checkOutChoice(issue({ worktree: { path: "/work/timber-worktrees/x", branch: "x" } }), HERE)).toBeNull();
		expect(checkOutChoice(issue({ status: { name: "Closed", category: "closed" } }), HERE)).toBeNull();
		expect(checkOutChoice(issue({ pullRequests: null }), HERE)).toBeNull();
		expect(checkOutChoice(issue({ pullRequests: [] }), HERE)).toBeNull();
	});

	test("not an issue whose key cannot be named to Timber exactly", () => {
		expect(checkOutChoice(issue({ tracker: "jira", key: "ENG", url: "https://example.atlassian.net/browse/ENG" }), HERE)).toBeNull();
	});

	test("an in-progress Jira issue, whose pull request's fork the tracker cannot tell, is Timber's to judge", () => {
		const bitbucket: LinkedPullRequest = { number: 12, url: "https://bitbucket.org/example/timber/pull-requests/12", branch: "TIM-80-x", fromFork: null, draft: null };
		const jira = issue({ tracker: "jira", key: "TIM-80", url: "https://example.atlassian.net/browse/TIM-80", status: { name: "In Progress", category: "in-progress" }, pullRequests: [bitbucket] });
		expect(checkOutChoice(jira, null)).toEqual({ issue: "jira:TIM-80", options: [{ pullRequest: bitbucket, refused: null }] });
	});

	test("a fork's pull request, or one of another repository, is refused with the reason, and nothing would run", () => {
		const several = issue({ pullRequests: [pr(50, "fix/a", { fromFork: true }), pr(51, "fix/b", { url: "https://github.com/someone/else/pull/51" }), pr(52, "fix/c", { url: "https://github.com/EXAMPLE/Timber/pull/52" })] });
		const choice = checkOutChoice(several, HERE)!;
		expect(choice.options.map(option => option.refused)).toEqual([FORK_REFUSAL, expect.stringContaining("someone/else"), null]);
		expect(firstOption(choice)).toBe(2);
	});

	test("in a repository not on github.com, a github.com pull request is of another repository", () => {
		const jira = issue({ tracker: "jira", key: "TIM-80", url: "https://example.atlassian.net/browse/TIM-80", pullRequests: [pr(5, "TIM-80-x")] });
		const choice = checkOutChoice(jira, null)!;
		expect(choice.options[0]!.refused).toContain(HERE);
		expect(allRefused(choice)).toBe(true);
	});

	test("a GitHub issue of another repository, from a project's sprint, cannot be linked here, so every pull request is refused", () => {
		const elsewhere = issue({ url: "https://github.com/someone/else/issues/42" });
		expect(checkOutChoice(elsewhere, HERE)!.options.map(option => option.refused)).toEqual([ISSUE_ELSEWHERE_REFUSAL]);
		expect(firstOption(checkOutChoice(elsewhere, HERE)!)).toBe(0);
	});

	test("the request opens the head branch exactly as the tracker gave it, after --, and links the issue, with no --base: Timber saves its default", () => {
		const odd = issue({ pullRequests: [pr(9, "--force")] });
		const choice = checkOutChoice(odd, HERE)!;
		const request = checkOutRequest(TIMBER, choice, choice.options[0]!.pullRequest);
		expect(request).toEqual({ repository: TIMBER, selector: "--force", issue: "github:42" });
		expect(openWorktreeArguments(request, "/tmp/r.json")).toEqual(["open", "--issue", "github:42", "--no-setup", "--result-file", "/tmp/r.json", "--no-editor", "--no-agent", "--", "--force"]);
	});

	test("the words: number and branch, draft and fork, and a branch Timber opened under another name", () => {
		expect(describePullRequest(pr(48, "feat/a", { draft: true, fromFork: true }))).toEqual({ name: "#48 feat/a", notes: ["draft", "from a fork"] });
		expect(describePullRequest(pr(48, "feat/\u001ba", { draft: null, fromFork: null }))).toEqual({ name: "#48 feat/�a", notes: [] });
		const worktree = { id: "w", path: "/work/timber-worktrees/feat-a", branch: "feat/a" };
		expect(describeCheckedOut(pr(48, "feat/a"), worktree, true)).toBe("Checked out #48 in feat/a.");
		expect(describeCheckedOut(pr(48, "feat/a"), worktree, false)).toBe("Opened feat/a for #48. Its worktree was already there.");
		expect(describeCheckedOut(pr(48, "GH-48"), worktree, true)).toBe("Checked out #48 in feat/a. Timber opened feat/a, not GH-48.");
	});
});

describe("Check out PR on the board", () => {
	test("shows on a card with an open pull request and no worktree, never on a done card or one with a worktree", async () => {
		const { store } = await startedStore();
		store.openBoard(TIMBER);
		store.pickBoardView(TIMBER, "board");
		await settle();
		const markup = render(store);
		// 41 has a worktree and a pull request: it keeps its pill. 7 is done. 42 and 44 have pull requests.
		expect(cards(markup)).toEqual({ checkOut: ["#42", "#44"], pill: ["#41"] });
		expect(markup).toContain(`>${CHECK_OUT_LABEL}</button>`);
		// Start work stays beside it: offered on #42, disabled on #44, which is jo-park's.
		expect(markup.match(/class="issue-card-start issue-card-start-work"/g)?.length).toBe(3);
	});

	test("links that could not be read leave the card as it is", async () => {
		const { store } = await startedStore();
		store.openBoard(TIMBER);
		store.pickBoardView(TIMBER, "board");
		await settle();
		await store.pickBoardList(TIMBER, "open");
		await settle();
		const markup = render(store);
		// 45 is the issue whose links Timber could not read.
		expect(markup).toContain('class="issue-card-key">#45<');
		expect(cards(markup).checkOut).not.toContain("#45");
	});

	test("the dialog shows the exact timber open command before anything runs", async () => {
		const { store, engine } = await startedStore();
		const calls: unknown[] = [];
		const { openWorktree } = engine;
		engine.openWorktree = request => {
			calls.push(request);
			return openWorktree(request);
		};
		store.openBoard(TIMBER);
		store.pickBoardView(TIMBER, "board");
		await settle();
		const listed = store.getState().issueBoards[TIMBER]!.good;
		const card = Object.values(listed).flatMap(read => read.result.ok && read.result.outcome === "found" ? read.result.issues : []).find(one => one.key === "42")!;
		store.openDialog({ kind: "check-out-pull-request", repository: TIMBER, issue: card });
		const markup = render(store);
		const command = describeTimberCommand(openWorktreeArguments({ repository: TIMBER, selector: "feat/linked-issue-header", issue: "github:42" }, RESULT_FILE_PLACEHOLDER));
		expect(command).toBe("timber open --issue github:42 --no-setup --result-file <temporary file> --no-editor --no-agent -- feat/linked-issue-header");
		expect(markup).toContain(escaped(command));
		expect(markup).toContain("#48 feat/linked-issue-header");
		expect(calls).toEqual([]);
	});

	test("checking out selects the worktree on its Pull request tab, runs the setup Timber left, and the card then shows its pill", async () => {
		const { store } = await startedStore();
		store.openBoard(TIMBER);
		store.pickBoardView(TIMBER, "board");
		await settle();
		const choice = checkOutChoice(issue({ url: "https://github.com/example/timber/issues/42", pullRequests: [pr(48, "feat/linked-issue-header")] }), HERE)!;
		const outcome = await runCheckOut(store, checkOutRequest(TIMBER, choice, choice.options[0]!.pullRequest), choice.options[0]!.pullRequest);
		expect(outcome).toEqual({ ok: true, toast: "Checked out #48 in feat/linked-issue-header." });
		const state = store.getState();
		expect(boardShown(onScreen(state))).toBeNull();
		expect(state.tab).toBe("pull-request");
		// Passed no base, Timber saves its default, so the row is not flagged as not from Timber.
		expect(selectedWorktree(state)?.worktree).toMatchObject({ branch: "feat/linked-issue-header", issue: { kind: "linked", tracker: "github", key: "42" }, base: { kind: "assigned", ref: "refs/remotes/origin/main" } });
		expect(state.terminals.map(session => session.name)).toEqual(["Setup"]);

		store.openBoard(TIMBER);
		store.pickBoardView(TIMBER, "board");
		await settle();
		const markup = render(store);
		expect(cards(markup)).toEqual({ checkOut: ["#44"], pill: ["#41", "#42"] });
		expect(markup).toContain('title="Open the worktree feat/linked-issue-header"');
	});

	test("a Jira pull request opens its branch too", async () => {
		const { store } = await startedStore();
		const outcome = await runCheckOut(store, { repository: TIMBER, selector: "TIM-80-saved-base", issue: "jira:TIM-80" }, { number: 12, url: "https://bitbucket.org/example/timber/pull-requests/12", branch: "TIM-80-saved-base", fromFork: null, draft: null });
		expect(outcome).toEqual({ ok: true, toast: "Checked out #12 in TIM-80-saved-base." });
		expect(store.getState().tab).toBe("pull-request");
	});

	test("a branch that cannot be opened keeps Timber's reason in the dialog, and nothing else changes", async () => {
		const { store } = await startedStore();
		store.openBoard(TIMBER);
		store.pickBoardView(TIMBER, "board");
		await settle();
		const outcome = await runCheckOut(store, { repository: TIMBER, selector: "feat/gone", issue: "github:42" }, pr(48, "feat/gone"));
		expect(outcome).toMatchObject({ ok: false, failure: { diagnostic: expect.stringContaining('No existing branch or worktree matches "feat/gone"') } });
		expect(boardShown(onScreen(store.getState()))).toBe(TIMBER);
		expect(store.getState().terminals).toEqual([]);
	});

	test("a worktree the list read afterwards does not show: the toast says so, and no tab or setup starts", async () => {
		const { store, engine } = await startedStore();
		store.openBoard(TIMBER);
		store.pickBoardView(TIMBER, "board");
		await settle();
		engine.failTimber(TIMBER, "Timber could not list the worktrees.");
		const outcome = await runCheckOut(store, { repository: TIMBER, selector: "feat/linked-issue-header", issue: "github:42" }, pr(48, "feat/linked-issue-header"));
		expect(outcome).toEqual({ ok: true, toast: `Checked out #48 in feat/linked-issue-header. ${describeUnlisted(true)}` });
		expect(boardShown(onScreen(store.getState()))).toBe(TIMBER);
		expect(store.getState().tab).not.toBe("pull-request");
		expect(store.getState().terminals).toEqual([]);
	});

	test("a worktree Timber kept although it stopped: the failure stays in the dialog, and the worktree is selected in the list", async () => {
		const { store, engine } = await startedStore();
		store.openBoard(TIMBER);
		store.pickBoardView(TIMBER, "board");
		await settle();
		engine.endCommands("stops-after-create");
		const outcome = await runCheckOut(store, { repository: TIMBER, selector: "feat/linked-issue-header", issue: "github:42" }, pr(48, "feat/linked-issue-header"));
		expect(outcome).toMatchObject({ ok: false });
		expect(selectedWorktree(store.getState())?.worktree.branch).toBe("feat/linked-issue-header");
		expect(store.getState().tab).not.toBe("pull-request");
		expect(store.getState().terminals).toEqual([]);
	});

	test("a cancelled run is a failure that says nothing changed", async () => {
		const outcome = await runCheckOut({
			openWorktree: async () => ({ outcome: "cancelled" }),
			startSessionsIn: () => { throw new Error("not expected"); },
			showTab: () => { throw new Error("not expected"); },
			getState: () => { throw new Error("not expected"); },
		}, { repository: TIMBER, selector: "x", issue: "github:42" }, pr(48, "x"));
		expect(outcome).toMatchObject({ ok: false, failure: { diagnostic: "timber open was cancelled before anything was changed." } });
	});

	test("a worktree already linked to another issue is refused in Timber's words", async () => {
		const { store } = await startedStore();
		const outcome = await runCheckOut(store, { repository: TIMBER, selector: "fix/macos-portability", issue: "jira:TIM-80" }, pr(12, "fix/macos-portability"));
		expect(outcome).toMatchObject({ ok: false, failure: { diagnostic: expect.stringContaining("already linked to jira:TIM-88") } });
	});

	test("several pull requests are listed by number and branch; a fork's cannot be submitted, with its reason", () => {
		const choice = checkOutChoice(issue({ pullRequests: [pr(50, "fix/explain-arena", { draft: true }), pr(51, "patch-1", { fromFork: true })] }), HERE)!;
		const view = (picked: number) => renderToStaticMarkup(
			<CheckOutDialogView repository={TIMBER} keyLabel="#44" choice={choice} picked={picked} onPick={() => {}} submission={{ running: false, failure: null }} onSubmit={() => {}} onClose={() => {}} />,
		);
		const first = view(0);
		expect([...first.matchAll(/class="review-agent-name">([^<]*)</g)].map(match => match[1])).toEqual(["#50 fix/explain-arena", "#51 patch-1"]);
		expect(first).toContain(">draft<");
		expect(first).toContain(">cannot be opened here, from a fork<");
		expect(first).toContain(escaped("-- fix/explain-arena"));
		const fork = view(1);
		expect(fork).toContain(escaped(FORK_REFUSAL));
		expect(fork).toMatch(/<button type="submit" class="button primary" data-reserve="[^"]*" disabled=""/);
	});
});

describe("Check out PR with a workflow (issue 539)", () => {
	const BRANCH = "feat/linked-issue-header";
	const choice = checkOutChoice(issue({ pullRequests: [pr(48, BRANCH)] }), HERE)!;
	const listed = { ok: true as const, workflows: sampleWorkflows };
	const view = (change: Partial<CheckOutDialogViewProps> = {}) => renderToStaticMarkup(
		<CheckOutDialogView repository={TIMBER} keyLabel="#42" choice={choice} picked={0} onPick={() => {}} submission={{ running: false, failure: null }} onSubmit={() => {}} onClose={() => {}} workflows={listed} {...change} />,
	);
	const names = (store: ReturnType<typeof createAppStore>) => store.getState().terminals.map(session => session.name);
	/** The sessions start one after the other, without the dialog waiting for them. */
	const sessions = async (store: ReturnType<typeof createAppStore>) => {
		await Bun.sleep(10);
		return store.getState().terminals;
	};
	const run = (store: ReturnType<typeof createAppStore>, workflow: string | null, options: Parameters<typeof runCheckOut>[3] = {}) =>
		runCheckOut(store, checkOutRequest(TIMBER, choice, choice.options[0]!.pullRequest, workflow), choice.options[0]!.pullRequest, { agent: startingAgent(checkOutPlan(listed, workflow)), ...options });

	test("the request passes the workflow as --workflow before the --, and none leaves it out", () => {
		const request = checkOutRequest(TIMBER, choice, choice.options[0]!.pullRequest, "review");
		expect(request).toEqual({ repository: TIMBER, selector: BRANCH, issue: "github:42", workflow: "review" });
		expect(openWorktreeArguments(request, "/tmp/r.json")).toEqual(["open", "--issue", "github:42", "--workflow", "review", "--no-setup", "--result-file", "/tmp/r.json", "--no-editor", "--no-agent", "--", BRANCH]);
		expect(checkOutRequest(TIMBER, choice, choice.options[0]!.pullRequest, null)).toEqual({ repository: TIMBER, selector: BRANCH, issue: "github:42" });
	});

	test("only a workflow that sets an agent's command starts one; none, off, unset, and unlisted start none", () => {
		expect(startingAgent(checkOutPlan(listed, null))).toBeNull();
		expect(startingAgent(checkOutPlan(listed, "review"))).toEqual({ label: "the review workflow's agent", command: "claude --permission-mode plan", session: { kind: "workflow", workflow: "review" } });
		expect(startingAgent(checkOutPlan(listed, "triage"))).toBeNull();
		expect(startingAgent(checkOutPlan(listed, "explore"))).toBeNull();
		expect(startingAgent(checkOutPlan(listed, "gone"))).toBeNull();
		expect(startingAgent(checkOutPlan(undefined, "review"))).toBeNull();
	});

	test("the field lists the workflows below the pull request and above Tag, None first and picked, and the footer passes none", () => {
		const markup = view({ tag: { tags: DEFAULT_TAGS, chosen: "review", onPick: () => {} } });
		expect(markup).toContain('<select class="field-input" name="workflow"><option value="" selected="">None</option><option value="review">review: Check out a pull request to review</option><option value="triage">triage: Look at a bug report</option><option value="explore">explore</option></select>');
		expect(markup.indexOf("#48 feat/linked-issue-header")).toBeLessThan(markup.indexOf('name="workflow"'));
		expect(markup.indexOf('name="workflow"')).toBeLessThan(markup.indexOf(">Tag<"));
		expect(markup).not.toContain("--workflow");
		expect(markup).not.toContain('name="agent"');
		expect(markup).not.toContain("starts the");
	});

	test("a workflow that sets an agent: the footer shows --workflow, setup with it, and its agent, and the field defaults to the workflow's", () => {
		const markup = view({ workflowPick: "review" });
		expect(markup).toContain(escaped(`timber open --issue github:42 --workflow review --no-setup --result-file <temporary file> --no-editor --no-agent -- ${BRANCH}`));
		expect(markup).toContain(escaped("timber open --setup --workflow review --no-editor --no-agent -- <worktree>"));
		expect(markup).toContain(escaped("And starts the review workflow's agent in it, if this creates a worktree, beside setup, or once setup succeeds if Timber's agent settings say wait_for_setup:"));
		expect(markup).toContain(">claude --permission-mode plan</pre>");
		expect(markup).toContain(`<select class="field-input" name="agent"><option value="${WORKFLOW_AGENT_OPTION}" selected="">The review workflow&#x27;s agent (claude)</option><option value="">None</option></select>`);
		expect(markup).toContain(escaped("Set by the review workflow: it starts in place of the app's agents"));
	});

	test("the workflow's own agent shows its prompt to edit, and the footer shows the command it then runs (issue 1202)", () => {
		const prompting = { ok: true as const, workflows: sampleWorkflows.map(workflow => workflow.name === "review" ? { ...workflow, agent: { kind: "command" as const, command: "claude", args: ["/loop-review"] } } : workflow) };
		const shown = (prompt?: string, change: Partial<CheckOutDialogViewProps> = {}) => view({ workflows: prompting, workflowPick: "review", onEditPrompt: () => {}, ...(prompt === undefined ? {} : { prompts: { review: prompt } }), ...change });
		expect(shown()).toContain('name="workflow-prompt" rows="3" aria-invalid="false">/loop-review</textarea>');
		expect(shown("Look at #48 only")).toContain(">claude &#x27;Look at #48 only&#x27;</pre>");
		const button = (markup: string) => /<button type="submit"[^>]*>/.exec(markup)![0];
		expect(button(shown("-p"))).toContain("disabled");
		// A kept worktree this dialog did not create starts no agent, so nothing waits for the prompt.
		const kept: KeptCheckOut = { worktree: { id: "w", path: "/work/timber-worktrees/kept", branch: BRANCH }, created: false, workflow: "review", agent: startingAgent(withEditedPrompt(checkOutPlan(prompting, "review"), "-p")) };
		expect(button(shown("-p", { kept }))).not.toContain("disabled");
	});

	describe("another agent picked in place of the workflow's (issue 769)", () => {
		const claude = { name: "Claude Code", command: "claude" } as AgentSetting;
		const saved: CheckOutAgents = { agents: [claude], multiplexers: [], locations: null };

		test("the field offers the saved agents, and a pick replaces the workflow's agent in the footer and the request", () => {
			const markup = view({ workflowPick: "review", saved, overrides: { review: "Claude Code" } });
			expect(markup).toContain('<option value="Claude Code" selected="">Claude Code</option>');
			expect(markup).toContain(escaped("Starts in place of the review workflow's agent"));
			expect(markup).toContain(escaped("timber open --setup --workflow review --no-editor --no-agent -- <worktree>"));
			expect(markup).not.toContain(">claude --permission-mode plan</pre>");
			expect(startingAgent(checkOutPlan(listed, "review", saved, "Claude Code"))?.session).toEqual({ kind: "workflow", workflow: "review", agent: "Claude Code", override: true });
		});

		test("the workflow's prompt shows for the picked agent, edited as the person left it, and the footer sends it", () => {
			const prompting = { ok: true as const, workflows: sampleWorkflows.map(workflow => workflow.name === "review" ? { ...workflow, agent: { kind: "command" as const, command: "claude", args: ["/loop-review"] } } : workflow) };
			const markup = view({ workflows: prompting, workflowPick: "review", saved, overrides: { review: "Claude Code" }, prompts: { review: "/loop-review --fast" }, onEditPrompt: () => {} });
			expect(markup).toContain('name="workflow-prompt" rows="3" aria-invalid="false">/loop-review --fast</textarea>');
			expect(markup).toContain(escaped("Then sends the review workflow's prompt to Claude Code once it is ready, with Enter:"));
			expect(markup).toContain(">/loop-review --fast</pre>");
		});

				test("for a workflow that turns the agent off, a saved agent can be picked, and with no workflow there is still no field", () => {
			expect(view({ workflowPick: "triage", saved })).toContain('<option value="Claude Code">Claude Code</option>');
			expect(startingAgent(checkOutPlan(listed, "triage", saved, "Claude Code"))?.label).toBe("Claude Code");
			expect(view({ saved })).not.toContain('name="agent"');
			expect(view({ workflowPick: "explore", saved })).not.toContain('name="agent"');
		});

		test("after a failed run, a pick changes the kept run's agent and keeps its worktree, so the footer and the retry follow it", () => {
			const kept: KeptCheckOut = { worktree: { id: "w", path: "/work/timber-worktrees/feat-linked-issue-header", branch: BRANCH }, created: true, workflow: "review", agent: startingAgent(checkOutPlan(listed, "review")) };
			const repicked = keptWithPlan(kept, checkOutPlan(listed, "review", saved, "Claude Code"))!;
			expect(repicked).toEqual({ ...kept, agent: { label: "Claude Code", command: "claude", session: { kind: "workflow", workflow: "review", agent: "Claude Code", override: true } } });
			expect(keptWithPlan(null, checkOutPlan(listed, "review", saved, "Claude Code"))).toBeNull();
			const markup = view({ workflowPick: "review", saved, overrides: { review: "Claude Code" }, kept: repicked });
			expect(markup).toContain(escaped(`timber open --setup --workflow review --no-editor --no-agent -- ${kept.worktree.path}`));
			expect(markup).toContain("And starts Claude Code in the new worktree");
		});

		test("a check out with an agent picked runs the workflow's setup, then starts that agent", async () => {
			const { store } = await startedStore();
			store.openBoard(TIMBER);
			store.pickBoardView(TIMBER, "board");
			await settle();
			const agent = startingAgent(checkOutPlan(listed, "review", { agents: store.getState().preferences.agents, multiplexers: [], locations: null }, "Codex"));
			expect(await run(store, "review", { agent })).toMatchObject({ ok: true });
			expect((await sessions(store)).map(session => session.name)).toEqual(["Setup", "Codex"]);
		});
	});

	test("a workflow that turns the agent off says so, and one that leaves it unset shows no agent at all", () => {
		const off = view({ workflowPick: "triage" });
		expect(off).toContain("None (set by the workflow)");
		expect(off).toContain("--workflow triage");
		expect(off).not.toContain("starts the");
		const unset = view({ workflowPick: "explore" });
		expect(unset).toContain("--workflow explore");
		expect(unset).not.toContain('name="agent"');
		expect(unset).not.toContain("starts the");
	});

	test("a list that cannot be read, or has no workflows, shows what Existing branch shows, and the command passes none", () => {
		const failed = view({ workflows: { ok: false, message: "Invalid TOML." }, workflowPick: "review" });
		expect(failed).toContain("Workflows could not be read, so none can be picked. The worktree is made without one. Invalid TOML.");
		expect(failed).not.toContain("--workflow");
		const none = view({ workflows: { ok: true, workflows: [] } });
		expect(none).not.toContain('name="workflow"');
		expect(view({ workflows: undefined })).not.toContain('name="workflow"');
	});

	test("a pull request that cannot be opened here shows no follow-ups, also with a workflow", () => {
		const refused = checkOutChoice(issue({ pullRequests: [pr(51, "patch-1", { fromFork: true })] }), HERE)!;
		const markup = view({ choice: refused, workflowPick: "review" });
		expect(markup).not.toContain("Command that will start next");
	});

	test("a run with a workflow's agent on the mock engine: setup with the workflow and the agent start, then the Pull request tab shows", async () => {
		const { store, engine } = await startedStore();
		const requests: Parameters<typeof engine.openTerminal>[0][] = [];
		const { openTerminal } = engine;
		engine.openTerminal = request => (requests.push(structuredClone(request)), openTerminal(request));
		store.openBoard(TIMBER);
		store.pickBoardView(TIMBER, "board");
		await settle();
		expect(await run(store, "review")).toEqual({ ok: true, toast: `Checked out #48 in ${BRANCH}.` });
		expect(store.getState().tab).toBe("pull-request");
		const started = await sessions(store);
		expect(started.map(session => session.name)).toEqual(["Setup", "review"]);
		expect(started[0]!.endedSetup?.command ?? started[0]!.command).toEndWith(`timber open --setup --workflow review --no-editor --no-agent -- ${selectedWorktree(store.getState())!.worktree.path}`);
		// Timber gives the workflow's Claude Code the id of a new conversation first (issue 1043).
		expect(started[1]).toMatchObject({ kind: "agent", command: expect.stringMatching(/^\/usr\/local\/bin\/claude --session-id [0-9a-f-]{36} --permission-mode plan$/) });
		expect(requests.map(request => request.timberWorktreeSetup ?? request.workflowAgent ?? null)).toEqual([{ workflow: "review" }, { workflow: "review" }]);
		expect(store.getState().tab).toBe("pull-request");
	});

	test("a workflow that turns the agent off or leaves it unset runs its setup, and no agent starts", async () => {
		for (const workflow of ["triage", "explore"]) {
			const { store } = await startedStore();
			expect(await run(store, workflow)).toMatchObject({ ok: true });
			expect((await sessions(store)).map(session => session.name)).toEqual(["Setup"]);
			expect(store.getState().tab).toBe("pull-request");
		}
	});

	test("the workflow's agent starts only in a worktree this check out created", async () => {
		const again = await startedStore();
		const there = { ...choice, options: [{ pullRequest: pr(48, "spike/new-idea"), refused: null }] };
		const outcome = await runCheckOut(again.store, checkOutRequest(TIMBER, there, there.options[0]!.pullRequest, "review"), there.options[0]!.pullRequest, { agent: startingAgent(checkOutPlan(listed, "review")) });
		expect(outcome).toMatchObject({ ok: true, toast: expect.stringContaining("Its worktree was already there.") });
		expect((await sessions(again.store)).map(session => session.name)).toEqual([]);
		expect(again.store.getState().tab).toBe("pull-request");
	});

	test("a worktree Timber created before it stopped is kept with the workflow, and the next run finishes it: setup and the agent start", async () => {
		const { store, engine } = await startedStore();
		store.openBoard(TIMBER);
		store.pickBoardView(TIMBER, "board");
		await settle();
		engine.endCommands("stops-after-create");
		let kept: KeptWorktree | null = null;
		expect(await run(store, "review", { onKept: worktree => (kept = worktree) })).toMatchObject({ ok: false });
		expect(kept).toMatchObject({ created: true, workflow: "review", worktree: { branch: BRANCH } });
		expect(names(store)).toEqual([]);

		engine.endCommands("succeeds");
		// The run then only opens it, and finishes the creation.
		expect(await run(store, kept!.workflow, { kept })).toEqual({ ok: true, toast: `Checked out #48 in ${BRANCH}.` });
		expect((await sessions(store)).map(session => session.name)).toEqual(["Setup", "review"]);
		expect(store.getState().tab).toBe("pull-request");
	});

	test("a failed run keeps the chosen workflow and its agent when tried again, also when the list read after it fails", () => {
		const agent = startingAgent(checkOutPlan(listed, "review"));
		const kept: KeptCheckOut = { worktree: { id: "w", path: "/work/timber-worktrees/feat-linked-issue-header", branch: BRANCH }, created: true, workflow: "review", agent };
		const unreadable = { ok: false as const, message: "Invalid TOML." };
		expect(checkOutWorkflow(listed, "review", null)).toBe("review");
		expect(checkOutWorkflow(unreadable, "review", kept)).toBe("review");
		expect(checkOutAgent(checkOutPlan(unreadable, "review"), kept)).toEqual(agent);
		expect(checkOutAgent(checkOutPlan(unreadable, "review"), null)).toBeNull();
		const markup = view({ workflows: unreadable, kept });
		expect(markup).toContain("Workflows could not be read. The next run passes the review workflow again, as the failed run did.");
		expect(markup).toContain(escaped(`timber open --issue github:42 --workflow review --no-setup`));
		expect(markup).toContain(escaped(`timber open --setup --workflow review --no-editor --no-agent -- ${kept.worktree.path}`));
		expect(markup).toContain("Then runs setup in a terminal in the worktree, without waiting for it:");
		expect(markup).toContain(escaped("And starts the review workflow's agent in the new worktree, beside setup, or once setup succeeds if Timber's agent settings say wait_for_setup:"));
	});

	test("a kept worktree that was already there gets no setup and no agent: it is set up", () => {
		const kept: KeptCheckOut = { worktree: { id: "w", path: "/work/timber-worktrees/spike-new-idea", branch: "spike/new-idea" }, created: false, workflow: "review", agent: startingAgent(checkOutPlan(listed, "review")) };
		const markup = view({ kept });
		expect(markup).not.toContain("timber open --setup");
		expect(markup).not.toContain("starts the");
	});

	test("the kept run's agent starts on the retry even when the list can no longer say what the workflow sets", async () => {
		const { store, engine } = await startedStore();
		store.openBoard(TIMBER);
		store.pickBoardView(TIMBER, "board");
		await settle();
		engine.endCommands("stops-after-create");
		const agent = startingAgent(checkOutPlan(listed, "review"));
		let kept: KeptCheckOut | null = null;
		await run(store, "review", { onKept: worktree => (kept = { ...worktree, agent }) });
		engine.endCommands("succeeds");
		const request = checkOutRequest(TIMBER, choice, choice.options[0]!.pullRequest, checkOutWorkflow({ ok: false, message: "Invalid TOML." }, null, kept));
		expect(await runCheckOut(store, request, choice.options[0]!.pullRequest, { agent: checkOutAgent(checkOutPlan({ ok: false, message: "Invalid TOML." }, request.workflow ?? null), kept), kept })).toMatchObject({ ok: true });
		expect((await sessions(store)).map(session => session.name)).toEqual(["Setup", "review"]);
	});

	test("not in the list afterwards: the toast names the setup and the agent that did not start", async () => {
		const { store, engine } = await startedStore();
		store.openBoard(TIMBER);
		store.pickBoardView(TIMBER, "board");
		await settle();
		engine.failTimber(TIMBER, "Timber could not list the worktrees.");
		expect(await run(store, "review")).toEqual({ ok: true, toast: `Checked out #48 in ${BRANCH}. ${describeUnlisted(true, "the review workflow's agent")}` });
		expect(describeUnlisted(true, "the review workflow's agent")).toBe("The list does not show it yet, so its Pull request tab is not shown and setup and the review workflow's agent did not start. Refresh the list.");
		expect(describeUnlisted(true)).toBe("The list does not show it yet, so its Pull request tab is not shown and setup did not start. Refresh the list.");
		expect(store.getState().terminals).toEqual([]);
	});
});
