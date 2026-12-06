import type { OpenTerminalRequest, OpenTerminalResult } from "../../shared/terminal";

/**
 * Agent sessions the browser build starts with (issue 561), so the title
 * bar's working agents and its Needs you / Done button show something:
 * agents at work in two repositories, one that needs you, and one that is
 * done. Each is an ordinary acted agent session that reported its status
 * through OSC 7501. Two run subagents, one of them a reviewer, and one
 * edits files a moment after it starts, so the row's marks for them show
 * (issue 559). They are left out of the save at quit, so a reload starts
 * them afresh instead of bringing them back asleep beside new ones.
 */
export interface MockSampleAgent {
	repository: string;
	/** The worktree's path. */
	worktree: string;
	/** The agent's name in Settings, Agents. */
	agent: string;
	name: string;
	/** What it reports, as after `7501;`. */
	report: string;
	/** What its subagents report after it, each as after `7501;` with its `id`. */
	children?: readonly string[];
	/** Files it changes in its worktree a moment after it starts, as paths in the worktree. */
	edits?: readonly string[];
}

const base64 = (text: string) => btoa(text);

export const browserSampleAgents: readonly MockSampleAgent[] = [
	{
		repository: "/work/timber", worktree: "/work/timber-worktrees/feat-github-issue-lookup", agent: "Claude Code", name: "Issue lookup", report: `state=working:msg=${base64("Reading the issue")}`,
		children: [`state=working:id=review:title=${base64("review")}:msg=${base64("Reading the diff")}`, `state=working:id=tests:title=${base64("tests")}`],
		edits: ["src/issue-lookup.ts", "src/issue-lookup-format.ts", "tests/issue-lookup.test.ts"],
	},
	{ repository: "/work/api-server", worktree: "/work/api-server-worktrees/feat-rate-limit-headers", agent: "Codex", name: "Rate limits", report: `state=working:msg=${base64("Running the tests")}` },
	{ repository: "/work/timber", worktree: "/work/timber-worktrees/spike-new-idea", agent: "Claude Code", name: "Spike", report: `state=working:msg=${base64("Thinking")}` },
	{
		// At work itself while its reviewer needs you, which makes the session need you too.
		repository: "/work/timber", worktree: "/work/timber-worktrees/fix-macos-portability", agent: "Codex", name: "Portability", report: `state=working:msg=${base64("Running the tests")}`,
		children: [
			`state=blocked:kind=permission:id=review:title=${base64("review")}:msg=${base64("approve Bash: bun run test")}`,
			`state=working:id=explore:title=${base64("explore")}`,
			// No title: it goes by its path.
			"state=working:id=agent-2/lint",
		],
	},
	{ repository: "/work/api-server", worktree: "/work/api-server", agent: "Claude Code", name: "Docs pass", report: `state=done:msg=${base64("Turn complete")}` },
];

/** What starting the samples needs of the acted terminals, and of the worktrees to change their files. */
export interface SampleTerminals {
	openTerminal(request: OpenTerminalRequest): Promise<OpenTerminalResult>;
	agentStatus(id: string, report: string): void;
	/** Change files of a worktree, as an agent's edits, and tell the interface. */
	editFiles(repository: string, worktree: string, paths: readonly string[]): void;
}

/** How long after it starts a sample edits its files: long enough that the window has read the worktree as it was when the turn started. */
export const SAMPLE_EDIT_DELAY_MS = 2500;

/**
 * Start each sample, one after another so they start working in this order,
 * and report its status. `started` hears each session's id, to leave it out
 * of the save. A sample that cannot start is skipped. Each sample's edits
 * land `editDelay` milliseconds after it started.
 */
export async function startSampleAgents(terminals: SampleTerminals, samples: readonly MockSampleAgent[], started: (id: string) => void, editDelay = SAMPLE_EDIT_DELAY_MS): Promise<void> {
	for (const sample of samples) {
		const result = await terminals.openTerminal({ repository: sample.repository, worktree: sample.worktree, cols: 100, rows: 30, agent: sample.agent, name: sample.name });
		if (result.outcome !== "opened") continue;
		started(result.session.id);
		terminals.agentStatus(result.session.id, sample.report);
		for (const child of sample.children ?? []) terminals.agentStatus(result.session.id, child);
		const { edits } = sample;
		if (edits !== undefined) {
			const timer = setTimeout(() => terminals.editFiles(sample.repository, sample.worktree, edits), editDelay);
			// Under Bun, a test that started the samples does not wait for the edits to end.
			(timer as { unref?: () => void }).unref?.();
		}
	}
}
