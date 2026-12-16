import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import {
	type ArenaGroupDraft, describeAttemptSession, describeAttemptTool, offersAttemptAgent, pickFailure, pickTakesArenaName, describeAttemptComparison, describePickOutcome, firstGroupDraft, fitGroups, groupAgent, groupArenaRows, groupChoices, groupOf,
	arenaAgentsFollowUp, arenasUnavailable, describeArenaCreated, describePicked, groupNote, newArenaCommandFor, oneTurnAgentOf, pickCommandFor, startAgainNote, takesEffort, takesModel,
} from "../src/mainview/arena-format";
import { ArenaCompareView, type ArenaCompareViewProps, type CompareRow } from "../src/mainview/components/ArenaCompareDialog";
import { WorktreeDialogFrame, openingMode } from "../src/mainview/components/NewWorktreeDialog";
import { arenaMode } from "../src/mainview/components/worktree-modes/arena";
import { type ArenaFormState, createArenaForm } from "../src/mainview/components/worktree-modes/arena-form";
import { createWorktreeDialogController } from "../src/mainview/components/worktree-modes/dialog-controller";
import type { WorktreeDialogMode } from "../src/mainview/components/worktree-modes/mode";
import { createSubmission } from "../src/mainview/store/submission";
import type { SubmissionState } from "../src/mainview/store/submission";
import { createMockEngine, sampleRepositories, sampleStatesRepository } from "../src/mainview/engine/mock";
import { sampleArenaTools } from "../src/mainview/engine/mock-arenas";
import { createAppStore } from "../src/mainview/store/store";
import { type ArenaList, type InspectedAttempt, offeredArenaTools } from "../src/shared/arenas";
import type { Worktree } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import { manualClock } from "./support/clock";
import { describeElapsed } from "../src/mainview/elapsed-format";

const escapeHtml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("'", "&#x27;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const settle = async () => {
	for (let round = 0; round < 12; round++) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const BILLING = "/work/billing";
const TASK = "PRIVATE_TASK_SENTINEL: make login faster";
/** What every Timber with arenas for apps runs, and what one with every native tool offers. */
const OLDER = offeredArenaTools({ state: "older" });
const EVERY = offeredArenaTools(sampleArenaTools);
const NEW_TOOLS = ["gemini", "grok", "opencode", "copilot", "qwen", "amp", "pi"] as const;

async function startedStore(engine = createMockEngine([...sampleRepositories, sampleStatesRepository])) {
	const clock = manualClock();
	const store = createAppStore(engine, clock.schedule);
	store.start();
	await settle();
	return { store, engine, clock };
}
const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);

const worktree = (path: string, fields: Partial<Worktree> = {}): Worktree => ({
	id: `id:${path}`, path, canonicalPath: path, branch: path.split("/").at(-1)!, head: null, primary: false, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null, ...fields,
});
const listOf = (attempts: { label: string; path: string; git?: "ok" | "stale" | "missing" }[]): ArenaList => ({
	state: "listed",
	arenas: [{
		name: "demo", outcome: "read", base: { ref: "refs/heads/main", commit: "abcdef0123456789abcdef0123456789abcdef01" }, createdAt: null, ticket: null, active: false, winner: null,
		attempts: attempts.map(attempt => ({
			label: attempt.label, tool: "codex", preset: "codex", model: null, effort: null, branch: `arena/demo/${attempt.label}`, path: attempt.path,
			state: "prepared", stage: "ready", git: attempt.git ?? "ok", archive: null,
		})),
	}],
});

describe("arena words and rules", () => {
	test("attempts are grouped by their path only, while Git has them as Timber made them", () => {
		const worktrees = [worktree("/w/app", { primary: true }), worktree("/w/app-worktrees/feat"), worktree("/w/app-worktrees/arena-demo-codex-1"), worktree("/w/app-worktrees/arena-demo-codex-2"), worktree("/w/app-worktrees/arena-demo-codex-3")];
		const list = listOf([
			{ label: "codex-1", path: "/w/app-worktrees/arena-demo-codex-1" },
			{ label: "codex-2", path: "/w/app-worktrees/arena-demo-codex-2", git: "stale" },
			{ label: "codex-3", path: "/w/elsewhere" },
		]);
		const grouped = groupArenaRows(worktrees, list);
		expect(grouped.arenas.map(arena => [arena.name, arena.rows.map(row => row.attempt.label)])).toEqual([["demo", ["codex-1"]]]);
		// A branch or folder named like an attempt stays a plain worktree.
		expect(grouped.plain.map(entry => entry.path)).toEqual(["/w/app", "/w/app-worktrees/feat", "/w/app-worktrees/arena-demo-codex-2", "/w/app-worktrees/arena-demo-codex-3"]);
		expect(groupArenaRows(worktrees, { state: "unsupported" }).plain).toHaveLength(5);
	});

	test("a winner that took the arena's name is a plain worktree again, with no arena header", () => {
		const worktrees = [worktree("/w/app", { primary: true }), worktree("/w/app-worktrees/demo")];
		const list = listOf([{ label: "codex-1", path: "/w/app-worktrees/demo" }]);
		const [arena] = list.state === "listed" ? list.arenas : [];
		if (arena?.outcome === "read") arena.attempts[0]!.branch = "demo";
		const grouped = groupArenaRows(worktrees, list);
		expect(grouped.arenas).toEqual([]);
		expect(grouped.plain.map(entry => entry.path)).toEqual(["/w/app", "/w/app-worktrees/demo"]);		// Compare offers no attempt's agent for it: Timber starts none once it has the arena's name.
		expect(offersAttemptAgent({ tool: "codex", branch: "demo" }, "demo", false)).toBe(false);
		expect(offersAttemptAgent({ tool: "codex", branch: "arena/demo/codex-1" }, "demo", false)).toBe(true);
		expect(offersAttemptAgent({ tool: "manual", branch: "arena/demo/manual-1" }, "demo", false)).toBe(false);
	});

	test("Keep gives the winner the arena's name only when the comparison says this Timber can", () => {
		const inspected = { state: "inspected" as const, arena: "demo", base: null, winner: null, attempts: [] };
		expect(pickTakesArenaName({ ...inspected, takesName: true })).toBe(true);
		expect(pickTakesArenaName({ ...inspected, takesName: false })).toBe(false);
		expect(pickTakesArenaName({ state: "failed", message: "No answer." })).toBe(false);
		expect(pickTakesArenaName(null)).toBe(false);
	});

	test("a failed pick shows Timber's reason when the winner did not take the arena's name", () => {
		const failure = { command: "timber arena pick demo --winner codex-1 --take-name", diagnostic: "codex-2 could not be removed.", output: null };
		const pick = { name: "demo", winner: "codex-1", attempts: [], rename: null, renameReason: "codex-2 was kept, so codex-1 keeps its name." };
		expect(pickFailure({ outcome: "failed", ran: true, pick, failure }).diagnostic).toBe("codex-2 could not be removed. codex-2 was kept, so codex-1 keeps its name.");
		expect(pickFailure({ outcome: "failed", ran: true, pick: null, failure })).toBe(failure);
	});

	test("the command New arena shows names the task file, never the task", () => {
		const groups: ArenaGroupDraft[] = [{ choice: "tool:claude", model: "opus", effort: "high", runs: "2" }, { choice: "tool:manual", model: "ignored", effort: "", runs: "1" }];
		expect(newArenaCommandFor(" demo ", groups, " main ")).toBe(
			"timber arena new --tool=claude --model=opus --effort=high --runs=2 --tool=manual --runs=1 --base=main --prompt-file <task file> --no-editor --no-agent --result-file <temporary file> -- demo",
		);
		expect(groupOf({ ...firstGroupDraft(OLDER), runs: "x" }).runs).toBeNaN();
		expect(groupOf({ choice: "preset:fast", model: "m", effort: "e", runs: "3" })).toEqual({ kind: "preset", preset: "fast", runs: 3 });
		expect(groupChoices(OLDER, [{ name: "fast", tool: "codex" }]).at(-1)).toEqual({ value: "preset:fast", label: "Preset: fast (codex)" });
		expect(pickCommandFor("demo", "codex-1")).toBe("timber arena pick demo --winner codex-1 --result-file <temporary file>");
	});

	test("a group offers the tools the Timber found runs, by their agents' names, then a manual attempt, then the presets", () => {
		expect(groupChoices(OLDER, []).map(choice => choice.label)).toEqual(["Codex", "Claude Code", "Cursor CLI", "Manual (no agent)"]);
		expect(groupChoices(EVERY, [{ name: "stub", tool: "wrapper" }])).toEqual([
			{ value: "tool:codex", label: "Codex" },
			{ value: "tool:claude", label: "Claude Code" },
			{ value: "tool:cursor", label: "Cursor CLI" },
			{ value: "tool:gemini", label: "Gemini CLI" },
			{ value: "tool:grok", label: "Grok Build" },
			{ value: "tool:opencode", label: "OpenCode" },
			{ value: "tool:copilot", label: "GitHub Copilot CLI" },
			{ value: "tool:qwen", label: "Qwen Code" },
			{ value: "tool:amp", label: "Amp (one turn, no replies)" },
			{ value: "tool:pi", label: "Pi" },
			{ value: "tool:antigravity", label: "Antigravity CLI" },
			{ value: "tool:manual", label: "Manual (no agent)" },
			{ value: "preset:stub", label: "Preset: stub (wrapper)" },
		]);
		// Each new tool takes a model; only the tools Timber can ask for an effort take one.
		for (const tool of NEW_TOOLS) {
			expect(takesModel(`tool:${tool}`)).toBe(true);
			expect(takesEffort(`tool:${tool}`, EVERY)).toBe(false);
			expect(groupAgent(`tool:${tool}`, EVERY, [])).toBe(tool);
		}
		expect(takesEffort("tool:codex", EVERY)).toBe(true);
		expect(takesEffort("tool:manual", EVERY)).toBe(false);
		// A preset shows its tool's mark when Timber says it runs a tool of the registry; a wrapper or manual shows none.
		expect(groupAgent("preset:fast", EVERY, [{ name: "fast", tool: "grok" }])).toBe("grok");
		expect(groupAgent("preset:stub", EVERY, [{ name: "stub", tool: "wrapper" }])).toBeNull();
		expect(groupAgent("tool:manual", EVERY, [])).toBeNull();
		// A tool the Timber found does not run has no mark either: it is not offered.
		expect(groupAgent("tool:gemini", OLDER, [])).toBeNull();
		// Antigravity CLI takes a model and an effort, as Codex and Claude Code do, and shows its mark; a Timber without it offers neither.
		expect(takesModel("tool:antigravity")).toBe(true);
		expect(takesEffort("tool:antigravity", EVERY)).toBe(true);
		expect(groupAgent("tool:antigravity", EVERY, [])).toBe("antigravity");
		expect(takesEffort("tool:antigravity", OLDER)).toBe(false);
		expect(groupAgent("tool:antigravity", OLDER, [])).toBeNull();
	});

	test("a group whose tool is not offered takes the first one offered, and a tool without effort drops the effort typed", () => {
		const groups: ArenaGroupDraft[] = [
			{ choice: "tool:gemini", model: "gemini-3-pro", effort: "high", runs: "1" },
			{ choice: "tool:claude", model: "opus", effort: "high", runs: "1" },
			{ choice: "tool:manual", model: "x", effort: "y", runs: "1" },
			{ choice: "preset:stub", model: "", effort: "", runs: "1" },
		];
		expect(fitGroups(groups, EVERY)).toEqual([
			{ choice: "tool:gemini", model: "gemini-3-pro", effort: "", runs: "1" },
			{ choice: "tool:claude", model: "opus", effort: "high", runs: "1" },
			{ choice: "tool:manual", model: "", effort: "", runs: "1" },
			{ choice: "preset:stub", model: "", effort: "", runs: "1" },
		]);
		// A group moved to another tool keeps no model typed for the one it had.
		expect(fitGroups(groups, OLDER)[0]).toEqual({ choice: "tool:codex", model: "", effort: "", runs: "1" });
		// With no tool offered at all, a fresh group is a manual one.
		expect(firstGroupDraft([]).choice).toBe("tool:manual");
		expect(firstGroupDraft(offeredArenaTools({ state: "listed", tools: [{ tool: "grok", effort: false, interactive: true }] })).choice).toBe("tool:grok");
	});

	test("comparisons, tools, sessions, and pick outcomes in words", () => {
		expect(describeAttemptComparison({ commits: 1, committed: { files: 2, insertions: 10, deletions: 3 }, uncommitted: { files: 0, insertions: 0, deletions: 0 }, untracked: 1, ignored: 0 }))
			.toEqual({ commits: "1 commit", committed: "2 files, +10 -3", uncommitted: "none", untracked: "1 file" });
		expect(describeAttemptTool({ tool: "codex", preset: "codex", model: "gpt-5", effort: "high" })).toBe("codex, gpt-5, high effort");
		expect(describeAttemptTool({ tool: "wrapper", preset: "stub", model: null, effort: null })).toBe("stub preset (wrapper)");
		expect(describePickOutcome({ label: "a", outcome: "archived", archiveRef: "refs/timber/arena/demo/a", reason: null })).toBe("Removed, its work saved under refs/timber/arena/demo/a");
		expect(describePickOutcome({ label: "a", outcome: "kept", archiveRef: null, reason: "It runs." })).toBe("Kept by Timber: It runs.");
		const session = (state: TerminalSession["state"]): TerminalSession => ({ id: "1", kind: "agent", name: "codex-1", repository: "/r", worktree: "w", path: "/p", shell: "codex", command: "codex", state, status: null, children: [] });
		expect(describeAttemptSession([session({ kind: "running" })])).toEqual({ text: "Agent running", running: true });
		expect(describeAttemptSession([session({ kind: "exited", exitCode: 0, signal: null })])).toEqual({ text: "Agent exited with 0", running: false });
		expect(describeAttemptSession([])).toEqual({ text: "No agent", running: false });
		// An agent that ended and left a shell in its chip still counts as the attempt's agent, and the chip runs.
		const ended = (exitCode: number | null, signal: string | null, state: TerminalSession["state"] = { kind: "running" }): TerminalSession =>
			({ ...session(state), kind: "terminal", endedAgent: { name: "codex-1", agent: null, program: "codex", resumable: null, conversation: null, command: "codex", exitCode, signal } });
		expect(describeAttemptSession([ended(3, null)])).toEqual({ text: "Agent exited with 3", running: true });
		expect(describeAttemptSession([ended(null, "SIGKILL")])).toEqual({ text: "Agent stopped by SIGKILL", running: true });
		expect(describeAttemptSession([ended(0, null, { kind: "exited", exitCode: 1, signal: null })])).toEqual({ text: "Agent exited with 0", running: false });
		// An attempt's agent back after a restart (issue 791): asleep with nothing running it counts as running, so Start agent is not offered. An agent typed into a Terminal chip by hand counts as the attempt's agent.
		expect(describeAttemptSession([], true)).toEqual({ text: "Agent asleep", running: true });
		expect(describeAttemptSession([{ ...session({ kind: "running" }), kind: "terminal" }], true)).toEqual({ text: "A terminal runs", running: true });
		expect(describeAttemptSession([{ ...session({ kind: "running" }), kind: "terminal", typed: { program: "codex", executable: "codex" } }])).toEqual({ text: "Agent running", running: true });
	});

	test("the dialog opens on Arena when asked, or on New branch when the Timber found has no arenas", () => {
		expect(openingMode("arena", arenasUnavailable({ state: "listed", arenas: [] }))).toBe(2);
		expect(openingMode("arena", arenasUnavailable({ state: "unsupported" }))).toBe(0);
		expect(openingMode("new", null)).toBe(0);
		expect(openingMode("existing", null)).toBe(1);
	});
});

describe("the Arena mode of the New worktree dialog", () => {
	const repository = sampleRepositories[0]!;
	const form = { setName() {}, setTask() {}, setGroups() {}, setBase() {}, pickIssue() {}, run: async () => ({ outcome: { ok: true as const, toast: "" }, created: null, setup: null }) };
	const fake = (label: string): WorktreeDialogMode => ({
		label, fields: <p>{label} fields</p>, command: "timber new x", canSubmit: true, submitLabel: "Create worktree", submitLabels: ["Create worktree"], runningLabel: "Running", failureTitle: "Failed",
		agentStart: "always", setupStart: "always", worktree: null, workflow: null, run: async () => ({ outcome: { ok: true, toast: "" }, created: null, setup: null }),
	});
	type Change = Partial<ArenaFormState> & { submission?: SubmissionState; unavailable?: string | null; selected?: number; agentStarts?: boolean };
	const frame = (change: Change = {}) => {
		const { submission = { running: false, failure: null }, unavailable = null, selected = 2, agentStarts, ...fields } = change;
		const state: ArenaFormState = { name: "demo", task: TASK, groups: [firstGroupDraft(OLDER)], base: "", tools: OLDER, toolsProblem: null, presets: [{ name: "stub", tool: "wrapper" }], presetsProblem: null, models: {}, reserved: null, trackers: undefined, ...fields };
		const modes = [fake("New branch"), fake("Existing branch"), arenaMode(form, state, TIMBER, unavailable, { agentStarts })];
		const agents = [{ name: "Codex", command: "codex", args: [] }];
		return renderToStaticMarkup(
			<WorktreeDialogFrame repositoryAgent={null}
				repository={repository} modes={modes} selected={selected} submission={submission} agents={agents} agentLocations={null}
				plan={() => ({ source: "pick", agent: agents[0]!, workflow: null, unread: false })}
				onSelect={() => {}} onPickAgent={() => {}} onSubmit={() => {}} onClose={() => {}}
			/>,
		);
	};

	test("is the third mode on the switch, beside New branch and Existing branch", () => {
		const markup = frame();
		expect([...markup.matchAll(/<span class="mode-label">([^<]+)<\/span>/g)].map(match => match[1])).toEqual(["New branch", "Existing branch", "Arena (Beta)"]);
		expect(markup).toMatch(/class="mode-option selected"[^>]*><input[^>]*checked=""\/><span class="mode-label">Arena \(Beta\)/);
	});

	test("has no Agent field: each attempt starts its own agent, as Timber says", () => {
		expect(frame()).not.toContain('name="agent"');
		expect(frame({ selected: 0 })).toContain('name="agent"');
	});

	test("cannot be picked, and says why, when the Timber found has no arenas", () => {
		const markup = frame({ selected: 0, unavailable: "The Timber found has no arenas for apps. Install a newer Timber." });
		expect(markup).toMatch(/<label class="mode-option" title="The Timber found has no arenas for apps. Install a newer Timber."><input class="mode-radio" type="radio" disabled="" name="[^"]+"\/><span class="mode-label">Arena \(Beta\)/);
		const shown = frame({ unavailable: "No arenas." });
		expect(shown).toContain("No arenas.");
		expect(shown).toMatch(/<button type="submit" class="button primary" data-reserve="Create arena\nCreate worktree\nRunning" disabled="">Create arena<\/button>/);
	});

	test("shows the exact command and the launch Timber is asked for, says Beta, and never shows the task in a command", () => {
		const markup = frame();
		expect(markup).toContain("New worktree in timber");
		expect(markup).toContain("Arenas are beta in Timber");
		expect(markup).toContain('aria-label="Command that will run">timber arena new --tool=codex --runs=2 --prompt-file &lt;task file&gt; --no-editor --no-agent --result-file &lt;temporary file&gt; -- demo</pre>');
		expect(markup).toContain('aria-label="Command that will start next">timber __app-arena launch &lt;arena&gt; --attempt &lt;label&gt;</pre>');
		expect(markup).toContain("Preset: stub (wrapper)");
		// The task is in its own field only.
		expect(markup.split(TASK)).toHaveLength(2);
		expect(markup).toMatch(/<textarea[^>]*name="task"[^>]*>PRIVATE_TASK_SENTINEL/);
	});

	test("the footer says whether the attempts' agents start, by the repository's Start agent setting, and both ways while it is not read (issue 781)", () => {
		expect(frame()).toContain(escapeHtml(arenaAgentsFollowUp(undefined)));
		expect(arenaAgentsFollowUp(undefined)).toContain('in the background, unless "Start it by itself when opening a workspace" (Settings, Repository, Agent) is off.');
		expect(frame({ agentStarts: true })).toContain(escapeHtml(arenaAgentsFollowUp(true)));
		expect(arenaAgentsFollowUp(true)).not.toContain("unless");
		const off = frame({ agentStarts: false });
		expect(off).toContain(escapeHtml(arenaAgentsFollowUp(false)));
		expect(arenaAgentsFollowUp(false)).toStartWith("No agent starts by itself");
		// Start agent still asks Timber what to run.
		expect(off).toContain("timber __app-arena launch &lt;arena&gt; --attempt &lt;label&gt;");
	});

	test("while creating, shows a moving bar, what runs, and the time taken, never a label alone (issue 781)", () => {
		const markup = frame({ submission: { running: true, failure: null } });
		expect(markup).toContain('<div class="progress" role="progressbar" aria-label="Creating every attempt&#x27;s worktree"></div>');
		expect(markup).toContain('<p class="dialog-progress-elapsed">0:00 elapsed</p>');
		// Another mode keeps its plain progress.
		expect(frame({ submission: { running: true, failure: null }, selected: 0 })).not.toContain("dialog-progress-elapsed");
		expect([0, 999, 7_000, 65_400, 723_000, -5].map(describeElapsed)).toEqual(["0:00 elapsed", "0:00 elapsed", "0:07 elapsed", "1:05 elapsed", "12:03 elapsed", "0:00 elapsed"]);
	});

	test("cannot be submitted without a task, or with fewer than two attempts, and says why", () => {
		const noTask = frame({ task: "" });
		expect(noTask).toContain("Write the task the attempts work on.");
		expect(noTask).toMatch(/<button type="submit" class="button primary" data-reserve="Create arena\nCreate worktree\nRunning" disabled="">Create arena<\/button>/);
		const one = frame({ groups: [{ ...firstGroupDraft(OLDER), runs: "1" }] });
		expect(one).toContain("An arena has at least 2 attempts.");
	});

	test("offers each tool the Timber found runs, with its agent's mark, a model, and an effort only where Timber takes one", () => {
		const older = frame();
		for (const name of ["Codex", "Claude Code", "Cursor CLI"]) expect(older).toContain(`>${name}</option>`);
		for (const name of ["Gemini CLI", "Grok Build", "OpenCode", "GitHub Copilot CLI", "Qwen Code", "Amp (one turn, no replies)", "Pi", "Antigravity CLI"]) expect(older).not.toContain(name);
		expect(older).toContain('class="agent-icon agent-icon-codex"');

		for (const tool of NEW_TOOLS) {
			const markup = frame({ tools: EVERY, groups: [{ choice: `tool:${tool}`, model: "some-model", effort: "", runs: "2" }] });
			for (const name of ["Gemini CLI", "Grok Build", "OpenCode", "GitHub Copilot CLI", "Qwen Code", "Amp (one turn, no replies)", "Pi"]) expect(markup).toContain(`>${name}</option>`);
			expect(markup).toContain(`class="agent-icon agent-icon-${tool}"`);
			expect(markup).toMatch(/<input [^>]*role="combobox"[^>]*placeholder="Tool default" value="some-model"\/>/);
			expect(markup).toContain('<input class="field-input" disabled="" placeholder="Not for this tool" spellCheck="false" value=""/>');
			expect(arenaMode({ setName() {}, setTask() {}, setGroups() {}, setBase() {}, pickIssue() {}, run: async () => ({ outcome: { ok: true as const, toast: "" }, created: null, setup: null }) },
				{ name: "demo", task: TASK, groups: [{ choice: `tool:${tool}`, model: "some-model", effort: "", runs: "2" }], base: "", tools: EVERY, toolsProblem: null, presets: [], presetsProblem: null, models: {}, reserved: null, trackers: undefined }, TIMBER).command)
				.toContain(`--tool=${tool} --model=some-model --runs=2`);
		}
		// A preset shows its tool's mark when that is an agent of the registry, and a wrapper preset none.
		const presets = [{ name: "fast", tool: "grok" }, { name: "stub", tool: "wrapper" }];
		expect(frame({ tools: EVERY, presets, groups: [{ choice: "preset:fast", model: "", effort: "", runs: "2" }] })).toContain('class="agent-icon agent-icon-grok"');
		expect(frame({ tools: EVERY, presets, groups: [{ choice: "preset:stub", model: "", effort: "", runs: "2" }] })).not.toContain("agent-icon");
		// A manual attempt shows no mark.
		expect(frame({ groups: [{ choice: "tool:manual", model: "", effort: "", runs: "2" }] })).not.toContain("agent-icon");
	});

	test("a group of Antigravity CLI takes a model and an effort, shows its mark, and says its attempts run on your own Antigravity plan", () => {
		const draft = { choice: "tool:antigravity", model: "gemini-pro-orchestrator", effort: "high", runs: "2" };
		const markup = frame({ tools: EVERY, groups: [draft] });
		expect(markup).toMatch(/<option value="tool:antigravity" selected="">Antigravity CLI<\/option>/);
		expect(markup).toContain('class="agent-icon agent-icon-antigravity"');
		expect(markup).toMatch(/<input [^>]*role="combobox"[^>]*placeholder="Tool default" value="gemini-pro-orchestrator"\/>/);
		expect(markup).toContain('<input class="field-input" placeholder="Tool default" spellCheck="false" value="high"/>');
		expect(markup).toContain('<p class="field-hint arena-group-note">Each Antigravity CLI attempt runs on your own Antigravity plan, through its own sign-in.</p>');
		expect(groupNote("tool:antigravity", EVERY)).toBe("Each Antigravity CLI attempt runs on your own Antigravity plan, through its own sign-in.");
		expect(groupNote("tool:antigravity", OLDER)).toBeNull();
		// A saved preset of it, as `timber setup` offers one, says so too; a preset of another tool does not.
		const presets = [{ name: "agy", tool: "antigravity" }, { name: "fast", tool: "grok" }];
		expect(groupNote("preset:agy", EVERY, presets)).toBe("Each Antigravity CLI attempt runs on your own Antigravity plan, through its own sign-in.");
		expect(groupNote("preset:fast", EVERY, presets)).toBeNull();
		expect(frame({ tools: EVERY, presets, groups: [{ choice: "preset:agy", model: "", effort: "", runs: "2" }] })).toContain('<p class="field-hint arena-group-note">Each Antigravity CLI attempt runs on your own Antigravity plan, through its own sign-in.</p>');
		const run = async () => ({ outcome: { ok: true as const, toast: "" }, created: null, setup: null });
		const mode = (groups: ArenaGroupDraft[]) => arenaMode({ setName() {}, setTask() {}, setGroups() {}, setBase() {}, pickIssue() {}, run },
			{ name: "demo", task: TASK, groups, base: "", tools: EVERY, toolsProblem: null, presets: [], presetsProblem: null, models: {}, reserved: null, trackers: undefined }, TIMBER);
		expect(mode([draft]).command).toContain("--tool=antigravity --model=gemini-pro-orchestrator --effort=high --runs=2");
		// The form has no field for other agy flags: whatever is typed as a model stays one word of --model, never a flag of its own.
		const typed = mode([{ ...draft, model: "x --settings=y", effort: "" }]).command;
		expect(typed).toContain("--tool=antigravity '--model=x --settings=y' --runs=2");
		expect(groupOf({ ...draft, model: "x --settings=y", effort: "" })).toEqual({ kind: "tool", tool: "antigravity", model: "x --settings=y", effort: null, runs: 2 });
	});

	test("a group of Amp or Pi says how its model is written, and Amp's that it runs one turn and its session becomes a shell", () => {
		expect(groupNote("tool:amp", EVERY)).toBe("Amp models are written provider/name, such as openai/gpt-6-astra. Amp runs the task for one turn and takes no replies. Its session then becomes a shell.");
		expect(groupNote("tool:pi", EVERY)).toBe("A model for Pi can name its provider too, as provider/model, such as deepseek/deepseek-v4-pro.");
		for (const choice of ["tool:qwen", "tool:codex", "tool:manual", "preset:fast"]) expect(groupNote(choice, EVERY)).toBeNull();
		// A tool the Timber found does not run says nothing: it is not offered.
		expect(groupNote("tool:amp", OLDER)).toBeNull();
		const amp = frame({ tools: EVERY, groups: [{ choice: "tool:amp", model: "openai/gpt-6-astra", effort: "", runs: "2" }] });
		expect(amp).toContain('<p class="field-hint arena-group-note">Amp models are written provider/name, such as openai/gpt-6-astra. Amp runs the task for one turn and takes no replies. Its session then becomes a shell.</p>');
		expect(amp).toMatch(/<option value="tool:amp" selected="">Amp \(one turn, no replies\)<\/option>/);
		expect(frame({ tools: EVERY, groups: [{ choice: "tool:qwen", model: "", effort: "", runs: "2" }] })).not.toContain("arena-group-note");
	});

	test("a list of tools that could not be read says so, offers the three every Timber runs, and still lets the arena be made", () => {
		const markup = frame({ toolsProblem: "timber __app-arena tools was stopped" });
		expect(markup).toContain("The tools of the Timber found could not be read, so only Codex, Claude Code, and Cursor CLI are offered: timber __app-arena tools was stopped");
		expect(markup).toMatch(/<button type="submit" class="button primary" data-reserve="Create arena\nCreate worktree\nRunning">Create arena<\/button>/);
	});

	test("after a create that stopped, says what Timber kept and does not offer the same name again", () => {
		const reserved = { name: "demo", base: { ref: "refs/heads/main", commit: "a".repeat(40) }, failure: { stage: "setup", attempt: "codex-1" }, attempts: [{ label: "codex-1", tool: "codex", preset: "codex", model: null, effort: null, branch: "arena/demo/codex-1", path: "/w/a", created: true, stage: "failed", failedStage: "setup" }] };
		const markup = frame({ reserved, submission: { running: false, failure: { command: "timber arena new", diagnostic: "Setup failed.", output: null } } });
		expect(markup).toContain("Timber kept arena demo; it stopped at setup of codex-1. No agent was started.");
		expect(markup).toContain("codex-1: created, setup failed");
		expect(markup).toContain("Timber already kept an arena called demo. Choose another name.");
		expect(markup).toMatch(/<button type="submit" class="button primary" data-reserve="Create arena\nCreate worktree\nRunning" disabled="">Create arena<\/button>/);
	});
});

describe("creating an arena from the app", () => {
	test("creates through Timber, groups the attempts in the sidebar, and starts each agent in its own session with Timber's command", async () => {
		const { store, engine } = await startedStore();
		const result = await store.newArena({
			repository: TIMBER, name: "demo", task: TASK, base: null,
			groups: [{ kind: "tool", tool: "codex", model: "gpt-5", effort: null, runs: 2 }, { kind: "tool", tool: "manual", model: null, effort: null, runs: 1 }],
		});
		await settle();
		expect(result.outcome).toBe("created");
		// The task reached Timber's file only.
		expect(engine.lastArenaTask()).toEqual({ task: TASK, command: expect.stringContaining("--prompt-file <task file>") });
		expect(engine.lastArenaTask()!.command).not.toContain("PRIVATE_TASK_SENTINEL");

		const sessions = store.getState().terminals.filter(session => session.repository === TIMBER && session.path.includes("arena-demo"));
		expect(sessions.map(session => [session.name, session.kind, session.path])).toEqual([
			["codex-1", "agent", "/work/timber-worktrees/arena-demo-codex-1"],
			["codex-2", "agent", "/work/timber-worktrees/arena-demo-codex-2"],
		]);
		expect(sessions[0]!.command).toBe("/usr/local/bin/codex --model gpt-5 /work/timber/.git/timber/arenas/demo/task.txt");

		const markup = render(store);
		expect(markup).toMatch(/<section class="arena-rows" aria-label="Arena demo">/);
		expect(markup).toContain('<span class="arena-beta">Beta</span>');
		expect(markup).toContain('<span class="row-name">codex-1</span>');
		expect(markup).toContain('<span class="row-name">manual-1</span>');
		// The first attempt is selected.
		expect(markup).toMatch(/class="workspace-title" title="arena\/demo\/codex-1"/);
	});

	test("an arena of Gemini CLI, Grok Build, OpenCode, Copilot CLI, Qwen Code, Amp, and Pi attempts, each with a model, gives each attempt's chip its agent's mark", async () => {
		const { store, engine } = await startedStore();
		const result = await store.newArena({
			repository: TIMBER, name: "agents", task: TASK, base: null,
			// Each model written provider/name, as Timber requires of Amp's.
			groups: NEW_TOOLS.map(tool => ({ kind: "tool" as const, tool, model: `${tool}/model`, effort: null, runs: 1 })),
		});
		await settle();
		expect(result.outcome).toBe("created");
		expect(engine.lastArenaTask()!.command).toContain("--tool=gemini --model=gemini/model --runs=1 --tool=grok --model=grok/model --runs=1 --tool=opencode --model=opencode/model --runs=1 --tool=copilot --model=copilot/model --runs=1 --tool=qwen --model=qwen/model --runs=1 --tool=amp --model=amp/model --runs=1 --tool=pi --model=pi/model --runs=1");
		const sessions = store.getState().terminals.filter(session => session.path.includes("arena-agents"));
		expect(sessions.map(session => [session.name, session.kind, session.program])).toEqual(NEW_TOOLS.map(tool => [`${tool}-1`, "agent", tool]));
		expect(sessions.map(session => session.command.split(" ").slice(0, 3).join(" "))).toEqual(NEW_TOOLS.map(tool => `/usr/local/bin/${tool} --model ${tool}/model`));

		// Each attempt's chip, shown on its own worktree, carries its agent's mark.
		for (const tool of NEW_TOOLS) {
			store.select(sessions.find(session => session.program === tool)!.worktree);
			await settle();
			expect(render(store)).toMatch(new RegExp(`class="[^"]*session-chip[^"]*"[^>]*>(?:(?!</button>).)*agent-icon-${tool}`, "s"));
		}
	});

	test("an arena of Antigravity CLI attempts with a model and an effort gives each attempt's chip Antigravity's mark", async () => {
		const { store, engine } = await startedStore();
		const result = await store.newArena({
			repository: TIMBER, name: "agy", task: TASK, base: null,
			groups: [{ kind: "tool", tool: "antigravity", model: "gemini-pro-orchestrator", effort: "high", runs: 2 }],
		});
		await settle();
		expect(result.outcome).toBe("created");
		expect(engine.lastArenaTask()!.command).toContain("--tool=antigravity --model=gemini-pro-orchestrator --effort=high --runs=2");
		const sessions = store.getState().terminals.filter(session => session.path.includes("arena-agy"));
		expect(sessions.map(session => [session.name, session.kind, session.program])).toEqual([["antigravity-1", "agent", "antigravity"], ["antigravity-2", "agent", "antigravity"]]);
		for (const session of sessions) {
			store.select(session.worktree);
			await settle();
			expect(render(store)).toMatch(/class="[^"]*session-chip[^"]*"[^>]*>(?:(?!<\/button>).)*agent-icon-antigravity/s);
		}
	});

	test("an Amp model not written provider/name is refused in Timber's words, so none is made", async () => {
		const { store } = await startedStore();
		const result = await store.newArena({ repository: TIMBER, name: "amp-shape", task: TASK, base: null, groups: [{ kind: "tool", tool: "amp", model: "gpt-6", effort: null, runs: 2 }] });
		expect(result).toMatchObject({ outcome: "failed" });
		expect(JSON.stringify(result)).toContain("Amp models are written provider/name, such as openai/gpt-6-astra.");
	});

	test("a Timber that does not list the new tools refuses them, so none is made", async () => {
		const { store, engine } = await startedStore();
		engine.setArenaTools({ state: "older" });
		const result = await store.newArena({ repository: TIMBER, name: "older", task: TASK, base: null, groups: [{ kind: "tool", tool: "gemini", model: null, effort: null, runs: 2 }] });
		await settle();
		expect(result).toMatchObject({ outcome: "failed", arena: null, failure: { diagnostic: expect.stringContaining("No matching agent tool. Choices: codex, claude, cursor, manual.") } });
		expect(store.getState().terminals.filter(session => session.path.includes("arena-older"))).toEqual([]);
	});

	test("an effort for a tool Timber asks for none is refused in Timber's words, so none is made", async () => {
		const { store } = await startedStore();
		const result = await store.newArena({ repository: TIMBER, name: "effort", task: TASK, base: null, groups: [{ kind: "tool", tool: "gemini", model: null, effort: "high", runs: 2 }] });
		expect(result).toMatchObject({ outcome: "failed", arena: null, failure: { diagnostic: expect.stringContaining("Gemini CLI effort is not supported in arena; use its native default.") } });
	});

	test("a repository whose Timber has no arenas for apps has no tools action either", async () => {
		const { engine } = await startedStore();
		expect(await engine.listArenaTools(BILLING)).toEqual({ state: "older" });
	});

	test("a create that stopped starts no agent", async () => {
		const { store, engine } = await startedStore();
		engine.endArenaCommands("setup-fails");
		const result = await store.newArena({ repository: TIMBER, name: "broken", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
		await settle();
		expect(result).toMatchObject({ outcome: "failed", arena: { name: "broken", failure: { stage: "setup" } } });
		expect(store.getState().terminals.filter(session => session.path.includes("arena-broken"))).toEqual([]);
	});

	test("with the repository's agent set not to start by itself, every attempt is made, no agent starts, and each offers Start agent (issue 781)", async () => {
		const { store, engine } = await startedStore();
		engine.setTimberConfig(TIMBER, { agent: { command: "claude", args: [], enabled: false } });
		const result = await store.newArena({ repository: TIMBER, name: "quiet", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
		await settle();
		expect(result).toMatchObject({ outcome: "created", agentsStart: false });
		expect(store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.filter(worktree => worktree.path.includes("arena-quiet"))).toHaveLength(2);
		expect(store.getState().terminals.filter(session => session.path.includes("arena-quiet"))).toEqual([]);
		// The dashboard offers Start agent on each attempt's row.
		store.showArena(TIMBER, "quiet");
		await settle();
		expect(render(store).match(/>Start agent</g)).toHaveLength(2);
	});

	test("with settings that cannot be read, or the agent on, the agents start as before", async () => {
		for (const setUp of [
			(engine: ReturnType<typeof createMockEngine>) => engine.breakTimberConfig(TIMBER, "Timber could not read its settings."),
			(engine: ReturnType<typeof createMockEngine>) => engine.setTimberConfig(TIMBER, { agent: { command: "claude", args: [], enabled: true } }),
		]) {
			const { store, engine } = await startedStore();
			setUp(engine);
			const result = await store.newArena({ repository: TIMBER, name: "loud", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
			await settle();
			expect(result).toMatchObject({ outcome: "created", agentsStart: true });
			expect(store.getState().terminals.filter(session => session.path.includes("arena-loud")).map(session => session.name)).toEqual(["codex-1", "codex-2"]);
		}
	});

	test("answers once the attempts exist, and their agents start after, in the background", async () => {
		const { store, engine } = await startedStore();
		const { openTerminal } = engine;
		let release = () => {};
		const held = new Promise<void>(resolve => (release = resolve));
		engine.openTerminal = async request => (await held, openTerminal(request));
		const result = await store.newArena({ repository: TIMBER, name: "demo", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
		expect(result).toMatchObject({ outcome: "created", agentsStart: true });
		expect(store.getState().terminals.filter(session => session.path.includes("arena-demo"))).toEqual([]);
		release();
		await settle();
		expect(store.getState().terminals.filter(session => session.path.includes("arena-demo")).map(session => session.name)).toEqual(["codex-1", "codex-2"]);
	});

	test("an attempt whose agent was started with Start agent meanwhile gets no second one", async () => {
		const { store, engine } = await startedStore();
		const { openTerminal } = engine;
		let release = () => {};
		const held = new Promise<void>(resolve => (release = resolve));
		engine.openTerminal = async request => (await held, openTerminal(request));
		await store.newArena({ repository: TIMBER, name: "demo", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
		store.startAttemptAgent({ repository: TIMBER, worktree: "/work/timber-worktrees/arena-demo-codex-2", arena: "demo", attempt: "codex-2" }, true);
		release();
		await settle();
		expect(store.getState().terminals.filter(session => session.path.includes("arena-demo")).map(session => session.name).sort()).toEqual(["codex-1", "codex-2"]);
	});

	test("an agent that does not start in the background says so in a toast, one for all of them", async () => {
		const { store, engine } = await startedStore();
		const { openTerminal } = engine;
		engine.openTerminal = async request => {
			if (request.arenaAttempt?.attempt === "codex-2") throw new Error("gone");
			return openTerminal(request);
		};
		await store.newArena({ repository: TIMBER, name: "demo", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
		await settle();
		expect(store.getState().terminals.filter(session => session.path.includes("arena-demo")).map(session => session.name)).toEqual(["codex-1"]);
		expect(store.getState().toasts.map(toast => toast.text)).toContain("The agent of codex-2 did not start in arena demo. Start each again with Start agent to see why.");

		// A tool that is not found, answered rather than thrown, fails every attempt: one toast names them all.
		engine.openTerminal = async request => request.arenaAttempt ? { outcome: "not-found", message: "codex is not on the PATH.", command: "codex", executable: "codex" } : openTerminal(request);
		await store.newArena({ repository: TIMBER, name: "lost", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
		await settle();
		expect(store.getState().toasts.map(toast => toast.text).filter(text => text.includes("arena lost"))).toEqual(["The agents of codex-1, codex-2 did not start in arena lost. Start each again with Start agent to see why."]);
	});

	test("a shell opened in an attempt meanwhile does not keep its agent from starting", async () => {
		const { store, engine } = await startedStore();
		const { openTerminal } = engine;
		let release = () => {};
		const held = new Promise<void>(resolve => (release = resolve));
		engine.openTerminal = async request => (request.arenaAttempt ? await held : undefined, openTerminal(request));
		await store.newArena({ repository: TIMBER, name: "demo", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
		await store.openTerminal({ repository: TIMBER, worktree: "/work/timber-worktrees/arena-demo-codex-2", cols: 80, rows: 24 });
		release();
		await settle();
		const sessions = store.getState().terminals.filter(session => session.path.includes("arena-demo-codex-2"));
		expect(sessions.map(session => session.kind).sort()).toEqual(["agent", "terminal"]);
	});

	test("a repository whose Timber has no arenas offers none", async () => {
		const { store } = await startedStore();
		expect(store.getState().arenas[BILLING]).toEqual({ state: "unsupported" });
		expect(arenasUnavailable(store.getState().arenas[BILLING])).toContain("no arenas for apps");
	});
});

describe("comparing and keeping an attempt", () => {
	const attempt = (label: string, fields: Partial<InspectedAttempt> = {}): InspectedAttempt => ({
		label, tool: "codex", preset: "codex", model: null, effort: null, branch: `arena/demo/${label}`, path: `/w/${label}`, state: "prepared", stage: "ready", removed: false, archiveRef: null,
		comparison: { commits: 2, committed: { files: 3, insertions: 40, deletions: 5 }, uncommitted: { files: 1, insertions: 4, deletions: 0 }, untracked: 2, ignored: 0 }, reason: null, ...fields,
	});
	const row = (label: string, fields: Partial<CompareRow> = {}): CompareRow => ({ attempt: attempt(label), worktree: worktree(`/w/${label}`), sessions: [], asleep: false, outcome: null, ...fields });
	const props = (change: Partial<ArenaCompareViewProps> = {}): ArenaCompareViewProps => ({
		arena: "demo",
		inspection: { state: "inspected", arena: "demo", base: { ref: "refs/heads/main", commit: "abcdef0123456789" }, winner: null, attempts: [attempt("codex-1"), attempt("claude-1")], takesName: false },
		rows: [row("codex-1"), row("claude-1")], choosing: null, starting: null, toolsRead: true, ending: [], keeping: [], submission: { running: false, failure: null },
		onChoose() {}, onCompare() {}, onPick() {}, onOpenChanges() {}, onStartAgent() {}, onConfirmStart() {}, onCancelStart() {}, onClose() {}, ...change,
	});

	test("shows the read-only comparison command and one row per attempt, untracked files apart", () => {
		const markup = renderToStaticMarkup(<ArenaCompareView {...props()} />);
		expect(markup).toContain("Compare attempts of arena demo (Beta)");
		expect(markup).toContain('aria-label="Command that will run">timber arena pick demo --inspect --json</pre>');
		expect(markup).toContain("Counted against the arena&#x27;s base, refs/heads/main @ abcdef0.");
		expect(markup).toContain("<td>2 commits</td><td>3 files, +40 -5</td><td>1 file, +4 -0</td><td>2 files</td>");
		expect(markup.match(/>Keep this one</g)).toHaveLength(2);
		expect(markup.match(/>Open in Changes</g)).toHaveLength(2);
		expect(markup.match(/>Start agent</g)).toHaveLength(2);
	});

	test("an attempt whose agent's chip sleeps, as after a restart, reads Agent asleep and offers no Start agent (issue 791)", () => {
		const markup = renderToStaticMarkup(<ArenaCompareView {...props({ rows: [row("codex-1", { asleep: true }), row("claude-1")] })} />);
		expect(markup).toContain("Agent asleep");
		expect(markup.match(/>Start agent</g)).toHaveLength(1);
	});

	test("a tool Timber lists as ending after its task is named, so Start agent asks first; any other tool, or tools not read, asks nothing (issue 774)", () => {
		expect(oneTurnAgentOf("amp", sampleArenaTools)).toBe("Amp");
		expect(oneTurnAgentOf("codex", sampleArenaTools)).toBeNull();
		expect(oneTurnAgentOf("manual", sampleArenaTools)).toBeNull();
		expect(oneTurnAgentOf("amp", { state: "older" })).toBeNull();
		expect(oneTurnAgentOf("amp", { state: "failed", message: "no answer" })).toBeNull();
		expect(oneTurnAgentOf("amp", null)).toBeNull();
		expect(oneTurnAgentOf("amp", { state: "listed", tools: [{ tool: "amp", effort: false, interactive: true }] })).toBeNull();
		// A tool the app has no agent for is still named, by Timber's word for it.
		expect(oneTurnAgentOf("oneshot", { state: "listed", tools: [{ tool: "oneshot", effort: false, interactive: false }] })).toBe("oneshot");
		expect(startAgainNote("Amp")).toBe("Amp runs the task again, for one turn, on this attempt's current work. Start it?");
	});

	test("starting an Amp attempt again asks first, with the launch command, and offers no other action meanwhile (issue 774)", () => {
		const amp = row("amp-1", { attempt: attempt("amp-1", { tool: "amp", preset: "amp" }) });
		const asking = renderToStaticMarkup(<ArenaCompareView {...props({ rows: [row("codex-1"), amp], starting: { label: "amp-1", agent: "Amp" } })} />);
		expect(asking).toContain("Start Amp again in amp-1? (Beta)");
		expect(asking).toContain('aria-label="Command that will run">timber __app-arena launch demo --attempt amp-1</pre>');
		expect(asking).toContain("Amp runs the task again, for one turn, on this attempt&#x27;s current work. Start it?");
		expect(asking).toMatch(/<button type="button" class="button danger" data-reserve="Running\nStart Amp">Start Amp<\/button>/);
		expect(asking).toContain(">Back to the comparison<");
		expect(asking).not.toContain(">Start agent<");
		expect(asking).not.toContain(">Keep this one<");
		// Not asking, the Amp row offers Start agent as any other.
		expect(renderToStaticMarkup(<ArenaCompareView {...props({ rows: [row("codex-1"), amp] })} />).match(/>Start agent</g)).toHaveLength(2);
		// Until Timber's tools are read, Start agent waits, as it may have to ask first.
		const reading = renderToStaticMarkup(<ArenaCompareView {...props({ rows: [row("codex-1"), amp], toolsRead: false })} />);
		expect(reading.match(/<button type="button" class="text-button" disabled="" title="Reading Timber&#x27;s tools first">Start agent<\/button>/g)).toHaveLength(2);
		// Keep's question wins over a start's: the two never show together.
		const both = renderToStaticMarkup(<ArenaCompareView {...props({ rows: [row("codex-1"), amp], choosing: "codex-1", starting: { label: "amp-1", agent: "Amp" } })} />);
		expect(both).toContain("Keep codex-1 of arena demo? (Beta)");
		expect(both).not.toContain("Start it?");
	});

	test("Keep this one shows the exact pick command and the sessions it ends and keeps before it runs, and running agents never block it", () => {
		const confirming = renderToStaticMarkup(<ArenaCompareView {...props({ choosing: "codex-1" })} />);
		expect(confirming).toContain('aria-label="Command that will run">timber arena pick demo --winner codex-1 --result-file &lt;temporary file&gt;</pre>');
		expect(confirming).toContain("Removed: claude-1.");
		expect(confirming).toMatch(/<button type="button" class="button danger" data-reserve="Keep codex-1\nRunning">Keep codex-1<\/button>/);
		expect(confirming).toContain("No session of the app is open in the other attempts.");
		const busy = renderToStaticMarkup(<ArenaCompareView {...props({ choosing: "codex-1", ending: ["claude-1", "Terminal 2"], keeping: ["codex-1"] })} />);
		expect(busy).toContain("Ends these sessions first: claude-1, Terminal 2.");
		expect(busy).toContain("Keeps open: codex-1.");
		expect(busy).toMatch(/<button type="button" class="button danger" data-reserve="Keep codex-1\nRunning">Keep codex-1<\/button>/);
	});

	test("a Timber without --take-name keeps the winner on its attempt branch, and says to update Timber for the arena's name", () => {
		const confirming = renderToStaticMarkup(<ArenaCompareView {...props({ choosing: "codex-1" })} />);
		expect(confirming).not.toContain("--take-name");
		expect(confirming).toContain("The Timber found cannot give the kept attempt the arena&#x27;s name, so it stays on its attempt branch and folder. Update Timber for that.");
	});

	test("a Timber with --take-name shows that command, where the winner goes, and that its sessions stop and start again there", () => {
		const inspection = { state: "inspected" as const, arena: "demo", base: null, winner: null, attempts: [attempt("codex-1"), attempt("claude-1")], takesName: true };
		const confirming = renderToStaticMarkup(<ArenaCompareView {...props({ inspection, choosing: "codex-1", keeping: ["codex-1", "Terminal 1"] })} />);
		expect(confirming).toContain('aria-label="Command that will run">timber arena pick demo --winner codex-1 --take-name --result-file &lt;temporary file&gt;</pre>');
		expect(confirming).toContain("its branch becomes demo, and its folder moves to the one timber new demo would use.");
		expect(confirming).toContain("Stops these sessions first and starts them again in the new folder: codex-1, Terminal 1.");
		expect(confirming).not.toContain("Keeps open:");
		expect(confirming).not.toContain("Update Timber for that.");
		const idle = renderToStaticMarkup(<ArenaCompareView {...props({ inspection, choosing: "codex-1" })} />);
		expect(idle).toContain("No session of the app is open in it.");
	});

	test("the toast says where the winner went once it took the arena's name", () => {
		expect(describePicked("codex-1")).toBe("Kept codex-1; the other attempts were removed");
		expect(describePicked("codex-1", { fromBranch: "arena/demo/codex-1", toBranch: "demo", fromPath: "/w/arena-demo-codex-1", toPath: "/w/demo" })).toBe("Kept codex-1 as demo in /w/demo; the other attempts were removed");
	});

	test("reports what pick did on each row, Timber's reason for a kept one included", () => {
		const markup = renderToStaticMarkup(<ArenaCompareView {...props({
			inspection: { state: "inspected", arena: "demo", base: null, winner: "codex-1", attempts: [attempt("codex-1"), attempt("claude-1")], takesName: true },
			rows: [row("codex-1", { outcome: { label: "codex-1", outcome: "winner", archiveRef: null, reason: null } }), row("claude-1", { outcome: { label: "claude-1", outcome: "kept", archiveRef: null, reason: "It is still running." } })],
		})} />);
		expect(markup).toContain('<span class="arena-outcome">Kept as the winner</span>');
		expect(markup).toContain('<span class="arena-outcome failing">Kept by Timber: It is still running.</span>');
		expect(markup).not.toContain(">Keep this one<");
	});

	test("keeping one ends the other attempts' sessions first and keeps the chosen one's running, then removes the others", async () => {
		const { store } = await startedStore();
		await store.newArena({ repository: TIMBER, name: "demo", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
		await settle();
		const sessions = () => store.getState().terminals.filter(session => session.path.includes("arena-demo"));
		expect(sessions().map(session => [session.name, session.state.kind])).toEqual([["codex-1", "running"], ["codex-2", "running"]]);
		// A shell in the other attempt ends too, since its folder goes.
		await store.openTerminal({ repository: TIMBER, worktree: "/work/timber-worktrees/arena-demo-codex-2", cols: 80, rows: 24 });
		await settle();

		const picked = await store.pickArena({ repository: TIMBER, arena: "demo", winner: "codex-1" });
		await settle();
		expect(picked).toMatchObject({ outcome: "picked", pick: { winner: "codex-1" } });
		expect(sessions().map(session => [session.name, session.state.kind])).toEqual([["codex-1", "running"]]);
		const paths = store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.map(entry => entry.path);
		expect(paths).toContain("/work/timber-worktrees/arena-demo-codex-1");
		expect(paths).not.toContain("/work/timber-worktrees/arena-demo-codex-2");
		// The list was read again: the winner is recorded, and only it is grouped under the arena.
		const list = store.getState().arenas[TIMBER];
		expect(list?.state === "listed" && list.arenas[0]!.outcome === "read" && list.arenas[0]!.winner).toBe("codex-1");
		expect(render(store)).toContain("1 attempt, codex-1 kept");
	});

	test("with --take-name, the winner's sessions stop, Timber moves it to the arena's name, and they start again in its new folder", async () => {
		const { store, engine } = await startedStore();
		const moved: [string, string][] = [];
		const { moveSavedSessions, sleepSessions } = engine;
		const sleeps: unknown[] = [];
		engine.moveSavedSessions = (from, to) => (moved.push([from, to]), moveSavedSessions(from, to));
		engine.sleepSessions = request => (sleeps.push(request), sleepSessions(request));
		await store.newArena({ repository: TIMBER, name: "demo", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
		await settle();
		const winnerPath = "/work/timber-worktrees/arena-demo-codex-1";
		const newPath = "/work/timber-worktrees/demo";
		const listed = () => store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees;
		const before = listed().find(entry => entry.path === winnerPath)!;
		// A shell in the winner too, beside the attempt's agent.
		await store.openTerminal({ repository: TIMBER, worktree: winnerPath, cols: 80, rows: 24 });
		await settle();
		store.select(before.id);

		const picked = await store.pickArena({ repository: TIMBER, arena: "demo", winner: "codex-1", takeName: true });
		await settle();
		expect(picked).toMatchObject({ outcome: "picked", pick: { rename: { fromBranch: "arena/demo/codex-1", toBranch: "demo", fromPath: winnerPath, toPath: newPath } } });
		// Every session in the winner slept at once, the attempt's agent included.
		expect(sleeps).toEqual([{ sessions: expect.any(Array), snooze: before.id, attempts: true }]);
		// One worktree is left for the arena, on its name, and nothing is left at the old folder.
		const after = listed().find(entry => entry.path === newPath)!;
		expect(after.branch).toBe("demo");
		expect(listed().some(entry => entry.path.includes("arena-demo"))).toBe(false);
		expect(moved).toEqual([[before.id, after.id]]);
		// Both sessions run again, in the new folder, and the selection followed.
		const running = store.getState().terminals.filter(session => session.state.kind === "running" && session.repository === TIMBER && session.path.includes("timber-worktrees"));
		expect(running.map(session => session.path)).toEqual([newPath, newPath]);
		expect(store.getState().savedChips.filter(chip => !store.getState().settledChips.includes(chip.id))).toEqual([]);
		expect(store.getState().snoozed).not.toContain(after.id);
		expect(store.getState().selection?.worktree).toBe(after.id);
		const list = store.getState().arenas[TIMBER];
		expect(list?.state === "listed" && list.arenas[0]!.outcome === "read" && list.arenas[0]!.attempts.find(attempt => attempt.label === "codex-1")).toMatchObject({ branch: "demo", path: newPath });
		// In the sidebar it is one plain worktree now, with no arena header to start an attempt's agent from.
		expect(render(store)).not.toContain("Arena demo");
	});

	test("with --take-name, when the arenas cannot be read again, the sessions still start in the folder the pick named", async () => {
		const { store, engine } = await startedStore();
		await store.newArena({ repository: TIMBER, name: "demo", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
		await settle();
		const { pickArena } = engine;
		engine.pickArena = async request => {
			const result = await pickArena(request);
			engine.listArenas = async () => ({ state: "failed", message: "Timber did not answer." });
			return result;
		};
		const picked = await store.pickArena({ repository: TIMBER, arena: "demo", winner: "codex-1", takeName: true });
		await settle();
		expect(picked.outcome).toBe("picked");
		const newPath = "/work/timber-worktrees/demo";
		const running = store.getState().terminals.filter(session => session.state.kind === "running" && session.path.includes("timber-worktrees"));
		// The attempt's agent comes back typed into a Terminal chip, in its conversation.
		expect(running.map(session => session.path)).toEqual([newPath]);
		expect(store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.some(entry => entry.path.includes("arena-demo"))).toBe(false);
	});

	test("with --take-name, a Timber that turns out to lack it refuses before running, and the winner's sessions start again where they were", async () => {
		const { store, engine } = await startedStore();
		await store.newArena({ repository: TIMBER, name: "demo", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
		await settle();
		const winnerPath = "/work/timber-worktrees/arena-demo-codex-1";
		engine.setArenaTakesName(false);
		const picked = await store.pickArena({ repository: TIMBER, arena: "demo", winner: "codex-1", takeName: true });
		await settle();
		expect(picked).toMatchObject({ outcome: "failed", ran: false, failure: { diagnostic: "The Timber found cannot give codex-1 the arena's name. Update Timber, then keep codex-1 again. Nothing was run." } });
		const running = store.getState().terminals.filter(session => session.state.kind === "running" && session.path.includes("arena-demo"));
		// The winner's agent came back where it was, typed into a Terminal chip; the other attempt's never stopped.
		expect(running.map(session => session.path).sort()).toEqual([winnerPath, "/work/timber-worktrees/arena-demo-codex-2"]);
		expect(store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.some(entry => entry.path === winnerPath)).toBe(true);
	});

	test("with --take-name, a taken name stops the pick, and the winner's sessions start again where they were", async () => {
		const { store } = await startedStore();
		await store.newArena({ repository: TIMBER, name: "demo", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
		await settle();
		const winnerPath = "/work/timber-worktrees/arena-demo-codex-1";
		// A worktree already on the branch the winner would take.
		await store.newWorktree({ repository: TIMBER, name: "demo", base: null });
		await settle();
		expect(store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.some(entry => entry.branch === "demo")).toBe(true);
		const picked = await store.pickArena({ repository: TIMBER, arena: "demo", winner: "codex-1", takeName: true });
		await settle();
		expect(picked).toMatchObject({ outcome: "failed", ran: true, pick: null, failure: { diagnostic: expect.stringContaining("Branch demo already exists") } });
		const running = store.getState().terminals.filter(session => session.state.kind === "running" && session.path === winnerPath);
		expect(running.map(session => session.name)).toHaveLength(1);
	});

	test("with --take-name, a session that cannot sleep stops the pick before Timber runs, and nothing changes", async () => {
		const { store, engine } = await startedStore();
		await store.newArena({ repository: TIMBER, name: "demo", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
		await settle();
		let picks = 0;
		const { pickArena } = engine;
		engine.pickArena = request => (picks++, pickArena(request));
		engine.sleepSessions = async request => request.sessions.map(id => ({ id, outcome: "kept", reason: "A program runs in it that Timber could not bring back." }));
		const picked = await store.pickArena({ repository: TIMBER, arena: "demo", winner: "codex-1", takeName: true });
		expect(picked).toEqual({
			outcome: "failed", ran: false, pick: null,
			failure: { command: null, diagnostic: "These sessions in codex-1 cannot stop now and start again in the new folder: codex-1 (A program runs in it that Timber could not bring back.). Close them, then keep codex-1 again. Nothing was run.", output: null },
		});
		expect(picks).toBe(0);
		expect(store.getState().terminals.filter(session => session.state.kind === "running" && session.path.includes("arena-demo")).map(session => session.name)).toEqual(["codex-1", "codex-2"]);
	});
});

describe("running the Arena mode through the New worktree dialog", () => {
	async function opened() {
		const engine = createMockEngine([...sampleRepositories, sampleStatesRepository]);
		const asked = { arenas: 0, presets: 0, tools: 0 };
		const { newArena, listArenaPresets, listArenaTools } = engine;
		engine.newArena = request => (asked.arenas++, newArena(request));
		engine.listArenaPresets = repository => (asked.presets++, listArenaPresets(repository));
		engine.listArenaTools = repository => (asked.tools++, listArenaTools(repository));
		const { store } = await startedStore(engine);
		store.openDialog({ kind: "new-worktree", repository: TIMBER, mode: "arena" });
		const submission = createSubmission(toast => {
			store.showToast(toast);
			store.closeDialog();
		});
		const form = createArenaForm(store, TIMBER, submission);
		const controller = createWorktreeDialogController(store, TIMBER, submission, 2);
		const mode = () => arenaMode(form, form.getState(), TIMBER);
		return { store, engine, asked, form, submission, controller, mode };
	}

	test("creates the arena once, closes the dialog with Timber's count, and starts only the attempts' agents, never the dialog's pick", async () => {
		const { store, asked, form, controller, mode } = await opened();
		expect(store.getState().preferences.agents.length).toBeGreaterThan(0);
		form.setName("demo");
		form.setTask(TASK);
		expect(await controller.submit(mode())).toBe(true);
		await settle();
		expect(asked.arenas).toBe(1);
		expect(store.getState().dialog).toBeNull();
		expect(store.getState().toasts.map(toast => toast.text)).toContain("Arena demo created with 2 attempts. Their agents start in the background.");
		expect(store.getState().terminals.map(session => session.name)).toEqual(["codex-1", "codex-2"]);
	});

	test("with the repository's agent set not to start by itself, the dialog closes and its toast says why no agent started (issue 781)", async () => {
		const { store, engine, form, controller, mode } = await opened();
		engine.setTimberConfig(TIMBER, { agent: { command: "claude", args: [], enabled: false } });
		form.setName("demo");
		form.setTask(TASK);
		expect(await controller.submit(mode())).toBe(true);
		await settle();
		expect(store.getState().dialog).toBeNull();
		expect(store.getState().toasts.map(toast => toast.text)).toContain(
			"Arena demo created with 2 attempts. No agent was started, as \"Start it by itself when opening a workspace\" (Settings, Repository, Agent) is off. Start each with Start agent.",
		);
		expect(store.getState().terminals).toEqual([]);
		expect(describeArenaCreated("demo", 2)).toBe("Arena demo created with 2 attempts");
		// The store keeps what it read, so the footer says the same.
		expect(store.getState().agentStarts[TIMBER]).toBe(false);
	});

	test("an arena of manual attempts only says nothing of agents", async () => {
		const { store, form, controller, mode } = await opened();
		form.setName("hands");
		form.setTask(TASK);
		form.setGroups([{ choice: "tool:manual", model: "", effort: "", runs: "2" }]);
		expect(await controller.submit(mode())).toBe(true);
		await settle();
		expect(store.getState().toasts.map(toast => toast.text)).toContain("Arena hands created with 2 attempts");
	});

	test("a create that stopped keeps the dialog open with what Timber reserved, and an edit puts the failure away", async () => {
		const { store, engine, form, submission, controller, mode } = await opened();
		engine.endArenaCommands("setup-fails");
		form.setName("broken");
		form.setTask(TASK);
		expect(await controller.submit(mode())).toBe(false);
		expect(store.getState().dialog).toEqual({ kind: "new-worktree", repository: TIMBER, mode: "arena" });
		expect(form.getState().reserved?.name).toBe("broken");
		expect(mode().failureNote).toBeDefined();
		expect(mode().canSubmit).toBe(false);
		form.setName("other");
		expect(submission.getState().failure).toBeNull();
		expect(mode().canSubmit).toBe(true);
	});

	test("a request for the Arena mode, as the palette's New arena sends, opens the dialog on it", async () => {
		const { store } = await opened();
		const markup = render(store);
		expect(markup).toMatch(/class="mode-option selected"[^>]*><input[^>]*checked=""\/><span class="mode-label">Arena \(Beta\)/);
		expect(markup).toContain(">Create arena</button>");
		expect(markup).not.toContain('name="agent"');
	});

	test("reads the tools and presets once, however often it is asked", async () => {
		const { asked, form } = await opened();
		await Promise.all([form.readChoices(), form.readChoices()]);
		await form.readChoices();
		expect(asked).toMatchObject({ presets: 1, tools: 1 });
		expect(form.getState().presetsProblem).toBeNull();
		expect(form.getState().toolsProblem).toBeNull();
	});

	test("offers the new tools only once the Timber found lists them, and a group of one no longer listed moves to the first one offered", async () => {
		const { form, mode } = await opened();
		expect(form.getState().tools.map(tool => tool.tool)).toEqual(["codex", "claude", "cursor"]);
		await form.readChoices();
		expect(form.getState().tools.map(tool => tool.tool)).toEqual(["codex", "claude", "cursor", ...NEW_TOOLS, "antigravity"]);
		expect(mode().command).toContain("--tool=codex");

		const again = await opened();
		again.engine.setArenaTools({ state: "older" });
		again.form.setGroups([{ choice: "tool:grok", model: "grok-5", effort: "", runs: "2" }]);
		await again.form.readChoices();
		expect(again.form.getState().tools.map(tool => tool.tool)).toEqual(["codex", "claude", "cursor"]);
		expect(again.form.getState().groups).toEqual([{ choice: "tool:codex", model: "", effort: "", runs: "2" }]);
		expect(again.form.getState().toolsProblem).toBeNull();
	});

	test("reads each tool's models from Timber once, only after the tools, and only for a tool a group shows", async () => {
		const { engine, form } = await opened();
		const askedModels: string[] = [];
		const { listArenaModels } = engine;
		engine.listArenaModels = request => (askedModels.push(request.tool), listArenaModels(request));
		form.setGroups([{ choice: "tool:claude", model: "", effort: "", runs: "2" }]);
		expect(askedModels).toEqual([]);
		await form.readChoices();
		expect(form.getState().models.claude).toEqual({ state: "reading" });
		await settle();
		const claude = form.getState().models.claude;
		expect(claude?.state === "listed" && claude.models.map(model => model.value)).toEqual(["sonnet", "opus", "haiku"]);
		expect(claude?.state === "listed" && claude.warning).toContain("effort capabilities are unavailable");
		// Typing a model, a second group of the same tool, and a manual group ask nothing more.
		form.setGroups([{ choice: "tool:claude", model: "op", effort: "", runs: "2" }, { choice: "tool:claude", model: "", effort: "", runs: "1" }, { choice: "tool:manual", model: "", effort: "", runs: "1" }]);
		form.setGroups([{ choice: "tool:grok", model: "", effort: "", runs: "2" }, { choice: "tool:claude", model: "", effort: "", runs: "1" }]);
		await settle();
		expect(askedModels).toEqual(["claude", "grok"]);
		expect(form.getState().models.grok).toEqual({ state: "listed", models: [], warning: null });
		expect(form.getState().models).not.toHaveProperty("codex");
		expect(form.getState().models).not.toHaveProperty("manual");
	});

	test("a Timber without the tools action is not asked for models, and a failed read says why while any model can be typed", async () => {
		const older = await opened();
		const askedModels: string[] = [];
		older.engine.setArenaTools({ state: "older" });
		older.engine.listArenaModels = async request => (askedModels.push(request.tool), { state: "none" });
		await older.form.readChoices();
		expect(askedModels).toEqual([]);
		expect(older.form.getState().models.codex).toEqual({ state: "none" });

		const broken = await opened();
		broken.engine.listArenaModels = async () => { throw new Error("gone"); };
		await broken.form.readChoices();
		await settle();
		expect(broken.form.getState().models.codex).toMatchObject({ state: "failed", message: expect.stringContaining("codex models") });
		broken.form.setName("demo");
		broken.form.setTask(TASK);
		broken.form.setGroups([{ choice: "tool:codex", model: "my-own-model", effort: "", runs: "2" }]);
		expect(broken.mode().canSubmit).toBe(true);
		expect(broken.mode().command).toContain("--tool=codex --model=my-own-model --runs=2");
	});

	test("a Timber that cannot be asked for its tools still offers the three, and says why", async () => {
		const { engine, form } = await opened();
		engine.listArenaTools = async () => ({ state: "failed", message: "timber __app-arena tools was stopped" });
		await form.readChoices();
		expect(form.getState().tools.map(tool => tool.tool)).toEqual(["codex", "claude", "cursor"]);
		expect(form.getState().toolsProblem).toBe("timber __app-arena tools was stopped");
	});
});
