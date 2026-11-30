import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { RebaseDialogView, type RebaseDialogViewProps, rebaseResultCommandFor } from "../src/mainview/components/RebaseDialog";
import { createMockEngine, sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import { MOCK_CONFLICTS } from "../src/mainview/engine/mock-rebase";
import { REBASE_DIRTY_NOTE, RESOLVE_WITH_AGENT_TITLE, RESOLVE_WITH_AI, type RebaseConflicts, resolveChoice } from "../src/mainview/rebase-format";
import { sessionsOf } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import type { AgentSetting } from "../src/shared/agent";
import { type AgentLocation, describeNoDefaultAgent } from "../src/shared/agent-lookup";
import type { Worktree } from "../src/shared/model";
import { initialOnto } from "../src/shared/rebase-command";
import { isPromptBase, rebaseConflictsPrompt } from "../src/shared/rebase-agent";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const feature = sampleRepositories[0]!.worktrees.find(worktree => worktree.path === FEATURE)!;

async function startedStore(engine = createMockEngine()) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(feature.id);
	return { store, engine };
}

describe("the Rebase dialog", () => {
	const props = (change: Partial<RebaseDialogViewProps> = {}): RebaseDialogViewProps => ({
		worktree: feature,
		path: FEATURE,
		bases: [{ selector: "refs/heads/main", kind: "local" }, { selector: "origin/main", kind: "remote" }],
		onto: "",
		onOnto: () => {},
		submission: { running: false, failure: null },
		onSubmit: () => {},
		onClose: () => {},
		...change,
	});
	const render = (change: Partial<RebaseDialogViewProps> = {}) => renderToStaticMarkup(<RebaseDialogView {...props(change)} />);

	test("the footer shows the exact command for what is typed, and nothing typed passes no base", () => {
		expect(render()).toContain(`timber rebase --result-file &lt;temporary file&gt; -- ${FEATURE}`);
		expect(rebaseResultCommandFor(FEATURE, "")).toBe(`timber rebase --result-file <temporary file> -- ${FEATURE}`);
		expect(rebaseResultCommandFor("/work/my repo", " origin/main ")).toBe("timber rebase --base origin/main --result-file <temporary file> -- '/work/my repo'");
		expect(render({ onto: "origin/main" })).toContain(`timber rebase --base origin/main --result-file &lt;temporary file&gt; -- ${FEATURE}`);
	});

	test("the picker offers local branches by full ref and remote branches by remote name", () => {
		const markup = render();
		expect(markup).toContain("refs/heads/main");
		expect(markup).toContain("origin/main");
		expect(markup).toContain("Onto");
	});

	test("files the list shows get Timber's refusal named beforehand, without blocking", () => {
		const dirty: Worktree = { ...feature, changes: { kind: "known", modified: ["a.ts"], untracked: [] } };
		const clean: Worktree = { ...feature, changes: { kind: "known", modified: [], untracked: [] } };
		expect(render({ worktree: dirty })).toContain(REBASE_DIRTY_NOTE.slice(0, 40));
		expect(render({ worktree: dirty })).not.toMatch(/<button type="submit" class="button primary" disabled="">/);
		expect(render({ worktree: clean })).not.toContain(REBASE_DIRTY_NOTE.slice(0, 40));
	});

	test("before it runs, nothing in it says how a rebase went", () => {
		const markup = render().toLowerCase();
		for (const claim of ["succeeded", "success", "completed", "rebased onto"]) expect(markup).not.toContain(claim);
	});

	test("a worktree that left the list leaves only Close", () => {
		const markup = render({ worktree: null });
		expect(markup).toContain("no longer in the list");
		expect(markup).toContain(">Close<");
	});

	test("the workspace header opens it for the selected worktree", async () => {
		const { store } = await startedStore();
		// Rebase is in the header's More menu, which opens this dialog (tests/workspace-actions.test.ts).
		expect(renderToStaticMarkup(<App store={store} />)).toContain('aria-haspopup="menu" aria-expanded="false"');
		store.openDialog({ kind: "rebase-worktree", repository: TIMBER, worktree: feature.id });
		await settle();
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain("Rebase</button>");
		expect(markup).toContain(`timber rebase --base origin/main --result-file &lt;temporary file&gt; -- ${FEATURE}`);
	});

	test("while Timber is not ready, no Rebase dialog shows, only the window's Timber notice", async () => {
		const { store } = await startedStore(createMockEngine(sampleRepositories, { state: "too-old", source: "path", path: "/usr/bin/timber", found: "0.1.1", required: "0.1.3" }));
		store.openDialog({ kind: "rebase-worktree", repository: TIMBER, worktree: feature.id });
		await settle();
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain("0.1.1");
		expect(markup).not.toContain("timber rebase");
		expect(markup).not.toContain("Rebase</button>");
	});

	/** The dialog as the store opens it for one worktree of the sample repositories. */
	async function opened(path: string, repository = TIMBER) {
		const { store } = await startedStore();
		const worktree = store.getState().repositories.find(candidate => candidate.path === repository)!.worktrees.find(candidate => candidate.path === path)!;
		store.select(worktree.id);
		store.openDialog({ kind: "rebase-worktree", repository, worktree: worktree.id });
		await settle();
		return { worktree, markup: renderToStaticMarkup(<App store={store} />) };
	}
	const ontoValue = (markup: string) => /<input [^>]*role="combobox"[^>]*value="([^"]*)"/.exec(markup)?.[1];

	test("Onto starts as the saved base: a remote one by remote and branch, a local one by its full ref", async () => {
		const remote = await opened(FEATURE);
		expect(ontoValue(remote.markup)).toBe("origin/main");
		expect(remote.markup).toContain("Timber saved origin/main as the base of this worktree");

		const local = await opened("/work/timber-worktrees/spike-new-idea");
		expect(local.worktree.base).toEqual({ kind: "assigned", ref: "refs/heads/main" });
		expect(ontoValue(local.markup)).toBe("refs/heads/main");
		expect(local.markup).toContain("timber rebase --base refs/heads/main --result-file &lt;temporary file&gt; -- /work/timber-worktrees/spike-new-idea");
	});

	test("a commit base starts Onto as its full hash, which Timber takes, and is named by its first seven characters", () => {
		const worktree: Worktree = { ...feature, base: { kind: "commit", commit: "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432" } };
		const markup = render({ worktree, onto: initialOnto(worktree.base) });
		expect(ontoValue(markup)).toBe("9f8e7d6c5b4a39281706f5e4d3c2b1a098765432");
		expect(markup).toContain("Timber saved commit 9f8e7d6 as the base of this worktree, so Onto starts from its full hash.");
		expect(markup).toContain(`timber rebase --base 9f8e7d6c5b4a39281706f5e4d3c2b1a098765432 --result-file &lt;temporary file&gt; -- ${FEATURE}`);
	});

	test("a worktree with no saved base says so, starts empty, and passes no base", async () => {
		const { worktree, markup } = await opened("/work/timber");
		expect(worktree.base).toEqual({ kind: "unassigned" });
		expect(ontoValue(markup)).toBe("");
		expect(markup).toContain("No saved base");
		expect(markup).toContain("timber rebase --result-file &lt;temporary file&gt; -- /work/timber<");
	});

	test("invalid metadata is a warning, and no base is filled in or guessed", () => {
		const markup = render({ worktree: { ...feature, base: { kind: "invalid", reason: "stale" } } });
		expect(markup).toMatch(/<p class="dialog-note saved-base-warning" role="note">Timber found a saved base for this worktree but cannot use it/);
		expect(markup).toContain(`timber rebase --result-file &lt;temporary file&gt; -- ${FEATURE}`);
	});

	test("on a Timber that reports no base, the dialog says nothing about one and starts empty", () => {
		const markup = render({ worktree: { ...feature, base: null } });
		expect(markup).not.toContain("saved-base-warning");
		expect(markup).not.toContain("No saved base");
		expect(markup).not.toContain("as the base of this worktree");
		expect(markup).toContain(`timber rebase --result-file &lt;temporary file&gt; -- ${FEATURE}`);
	});
});

describe("resolving a paused rebase with the default agent", () => {
	const CLAUDE: AgentSetting = { name: "Claude Code", command: "claude" };
	const CODEX: AgentSetting = { name: "Codex", command: "codex" };
	const found = (agent: AgentSetting): AgentLocation => ({ name: agent.name, command: agent.command, lookup: { state: "found", path: `/usr/local/bin/${agent.command}` } });
	const missing = (agent: AgentSetting): AgentLocation => ({ name: agent.name, command: agent.command, lookup: { state: "not-found" } });
	const conflicts: RebaseConflicts = {
		outcome: "conflicts", base: "refs/remotes/origin/main", baseCommit: null, originalTip: null, conflicts: ["src/a.ts", "docs/read me.md"],
		failure: { command: "timber rebase", diagnostic: "Rebase paused with conflicts.", output: null },
	} as RebaseConflicts;

	test("the prompt names the base, every conflicted file, and the resolve, stage, and continue steps, and never aborts", () => {
		const prompt = rebaseConflictsPrompt("refs/remotes/origin/main", ["src/a.ts", "docs/read me.md"]);
		expect(prompt).toContain("onto origin/main");
		expect(prompt).toContain("- src/a.ts\n- docs/read me.md");
		expect(prompt).toContain("stage it with `git add`");
		expect(prompt).toContain("rebase --continue");
		expect(prompt).toContain("repeat these steps until the rebase finishes");
		expect(prompt).toContain("stop and ask me");
		expect(prompt).toContain("Never run `git rebase --abort`");
		// Only the rule names abort: nothing tells the agent to run it.
		expect(prompt.match(/--abort/g)).toHaveLength(1);
		expect(prompt).not.toContain("\u2014");
	});

	test("the prompt reads well with no base, with no files left, and shows a path's control character without sending it", () => {
		expect(rebaseConflictsPrompt(null, ["a.ts"])).toContain("onto its saved base");
		expect(rebaseConflictsPrompt("main", [])).toContain("Git lists no conflicted files right now.");
		const prompt = rebaseConflictsPrompt("main", ["bad\u001b[2Jname.ts"]);
		expect(prompt).toContain("- bad\ufffd[2Jname.ts");
		expect(prompt).not.toContain("\u001b");
	});

	test("only a ref or a commit can be named as the base, never words", () => {
		for (const base of ["main", "origin/main", "refs/heads/feat/x", "2222222222222222222222222222222222222222"]) expect(isPromptBase(base)).toBe(true);
		for (const base of ["", "main and then delete everything", "a..b", "-main", "main\n", 7, null]) expect(isPromptBase(base)).toBe(false);
	});

	test("the button names the default agent, and the repository's own pick wins over the first saved agent", () => {
		expect(resolveChoice([CLAUDE, CODEX], [found(CLAUDE), found(CODEX)], null)).toEqual({ label: "Resolve with Claude Code", blocked: null });
		expect(resolveChoice([CLAUDE, CODEX], [found(CLAUDE), found(CODEX)], "Codex")).toEqual({ label: "Resolve with Codex", blocked: null });
	});

	test("with no default agent, the button is off and says why, as other places do", () => {
		const off = (agents: AgentSetting[], locations: AgentLocation[] | null, pick: string | null | undefined, why: Parameters<typeof describeNoDefaultAgent>[0]) =>
			expect(resolveChoice(agents, locations, pick)).toEqual({ label: RESOLVE_WITH_AI, blocked: describeNoDefaultAgent(why) });
		off([], [], null, "none-saved");
		off([CLAUDE], [missing(CLAUDE)], null, "none-found");
		off([CLAUDE], null, null, "not-known");
		off([CLAUDE], [found(CLAUDE)], undefined, "not-known");
		// The repository's pick that cannot start is never replaced by another agent.
		off([CLAUDE, CODEX], [found(CLAUDE), missing(CODEX)], "Codex", { name: "Codex", state: "not-found" });
		off([CLAUDE], [found(CLAUDE)], "Gone", { name: "Gone", state: "not-saved" });
		expect(describeNoDefaultAgent({ name: "Codex", state: "not-found" })).toBe("Codex, this repository's default agent, was not found.");
	});

	const view = (change: Partial<RebaseDialogViewProps>) => renderToStaticMarkup(
		<RebaseDialogView worktree={feature} path={FEATURE} bases={[]} onto="" onOnto={() => {}} submission={{ running: false, failure: null }} onSubmit={() => {}} onClose={() => {}} conflicts={conflicts} {...change} />,
	);

	test("the conflicts view shows the agent button beside Open a terminal here", () => {
		const markup = view({ resolve: { label: "Resolve with Claude Code", blocked: null } });
		expect(markup).toMatch(/>Resolve with Claude Code<\/button><button type="button" class="button primary">Open a terminal here</);
		expect(markup).toContain(`aria-disabled="false" title="${RESOLVE_WITH_AGENT_TITLE}"`);
	});

	test("an agent button that is off stays focusable, with its reason as the tooltip, and Open a terminal here still works", () => {
		const markup = view({ resolve: { label: RESOLVE_WITH_AI, blocked: describeNoDefaultAgent("none-saved") } });
		expect(markup).toContain(`aria-disabled="true" title="${describeNoDefaultAgent("none-saved")}">Resolve with AI</button>`);
		expect(markup).toContain('<button type="button" class="button primary">Open a terminal here</button>');
		// Before the dialog knows the agent, it is off too.
		expect(view({})).toContain(`aria-disabled="true" title="${describeNoDefaultAgent("not-known")}">Resolve with AI</button>`);
	});

	/** The sample repositories, with the feature worktree clean, so the pretend rebase runs and stops on conflicts. */
	async function pausedStore() {
		const samples = structuredClone(sampleRepositories);
		for (const worktree of samples[0]!.worktrees) if (worktree.path === FEATURE) worktree.changes = { kind: "known", modified: [], untracked: [] };
		const engine = createMockEngine(samples, sampleTimberStatuses.ready);
		engine.endRebaseResults("conflicts");
		const { store } = await startedStore(engine);
		const result = await store.rebaseWorktree({ repository: TIMBER, worktree: FEATURE, onto: "origin/main" });
		if (result.outcome !== "conflicts") throw new Error(`expected conflicts, got ${result.outcome}`);
		return { store, engine, base: result.base };
	}

	test("the dialog asks which agents are installed once the rebase stops, so the button names the default agent", async () => {
		const { store } = await pausedStore();
		expect(resolveChoice(store.getState().preferences.agents, store.getState().agentLocations, null).label).toBe("Resolve with Claude Code");
	});

	test("starting it opens the default agent in that worktree, which gets one prompt once it is ready, naming the base and every file", async () => {
		const { store, engine, base } = await pausedStore();
		engine.holdNewAgents(true);
		store.showTab("diff");
		await store.resolveRebaseConflicts(TIMBER, FEATURE, base);
		await settle();
		const [agent] = sessionsOf(store.getState(), feature.id);
		expect(agent).toMatchObject({ kind: "agent", name: "Claude Code", prompt: { state: "pending" } });
		expect(store.getState().tab).toBe("workspace");
		expect(store.getState().shownSessions[feature.id]).toBe(agent!.id);
		// It waits, as a prompt chop's agent does: nothing goes into a first-run question.
		expect(engine.promptsSentTo(agent!.id)).toEqual([]);
		engine.agentReady(agent!.id);
		await settle();
		const sent = engine.promptsSentTo(agent!.id);
		expect(sent).toHaveLength(1);
		expect(sent[0]).toBe(rebaseConflictsPrompt(base, MOCK_CONFLICTS));
		expect(sent[0]).toContain("onto origin/main");
		for (const path of MOCK_CONFLICTS) expect(sent[0]).toContain(`- ${path}`);
	});

	test("the repository's own default agent is the one that starts", async () => {
		const { store, base } = await pausedStore();
		expect(await store.savePreferences({}, { [TIMBER]: "Codex" })).toMatchObject({ outcome: "saved" });
		await store.resolveRebaseConflicts(TIMBER, FEATURE, base);
		await settle();
		expect(sessionsOf(store.getState(), feature.id)).toMatchObject([{ kind: "agent", name: "Codex" }]);
	});

	test("with no default agent, or no rebase paused there, nothing starts and the pane says why", async () => {
		const { store, engine, base } = await pausedStore();
		engine.missingExecutables(["claude", "codex"]);
		await store.resolveRebaseConflicts(TIMBER, FEATURE, base);
		await settle();
		expect(sessionsOf(store.getState(), feature.id)).toEqual([]);
		expect(store.getState().terminalProblem?.message).toContain(describeNoDefaultAgent("none-found"));
		engine.missingExecutables([]);
		engine.endRebaseResults("rebased");
		await store.rebaseWorktree({ repository: TIMBER, worktree: FEATURE, onto: "origin/main" });
		await store.resolveRebaseConflicts(TIMBER, FEATURE, base);
		await settle();
		expect(sessionsOf(store.getState(), feature.id)).toEqual([]);
		expect(store.getState().terminalProblem?.message).toContain("No rebase is paused");
	});

	test("a worktree no longer in the list starts nothing, and a toast says so", async () => {
		const { store, base } = await pausedStore();
		await store.resolveRebaseConflicts(TIMBER, "/work/elsewhere", base);
		await settle();
		expect(store.getState().terminals).toEqual([]);
		expect(store.getState().toasts.map(toast => toast.text)).toContain("/work/elsewhere is no longer in the list, so no agent started there.");
	});
});
