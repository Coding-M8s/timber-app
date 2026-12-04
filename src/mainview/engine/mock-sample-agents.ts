import type { OpenTerminalRequest, OpenTerminalResult } from "../../shared/terminal";

/**
 * Agent sessions the browser build starts with (issue 561), so the title
 * bar's working agents and its Needs you / Done button show something:
 * agents at work in two repositories, one that needs you, and one that is
 * done. Each is an ordinary acted agent session that reported its status
 * through OSC 7501. They are left out of the save at quit, so a reload starts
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
}

const base64 = (text: string) => btoa(text);

export const browserSampleAgents: readonly MockSampleAgent[] = [
	{ repository: "/work/timber", worktree: "/work/timber-worktrees/feat-github-issue-lookup", agent: "Claude Code", name: "Issue lookup", report: `state=working:msg=${base64("Reading the issue")}` },
	{ repository: "/work/api-server", worktree: "/work/api-server-worktrees/feat-rate-limit-headers", agent: "Codex", name: "Rate limits", report: `state=working:msg=${base64("Running the tests")}` },
	{ repository: "/work/timber", worktree: "/work/timber-worktrees/spike-new-idea", agent: "Claude Code", name: "Spike", report: `state=working:msg=${base64("Thinking")}` },
	{ repository: "/work/timber", worktree: "/work/timber-worktrees/fix-macos-portability", agent: "Codex", name: "Portability", report: `state=blocked:kind=permission:msg=${base64("approve Write: src/a.ts")}` },
	{ repository: "/work/api-server", worktree: "/work/api-server", agent: "Claude Code", name: "Docs pass", report: `state=done:msg=${base64("Turn complete")}` },
];

/** What starting the samples needs of the acted terminals. */
export interface SampleTerminals {
	openTerminal(request: OpenTerminalRequest): Promise<OpenTerminalResult>;
	agentStatus(id: string, report: string): void;
}

/**
 * Start each sample, one after another so they start working in this order,
 * and report its status. `started` hears each session's id, to leave it out
 * of the save. A sample that cannot start is skipped.
 */
export async function startSampleAgents(terminals: SampleTerminals, samples: readonly MockSampleAgent[], started: (id: string) => void): Promise<void> {
	for (const sample of samples) {
		const result = await terminals.openTerminal({ repository: sample.repository, worktree: sample.worktree, cols: 100, rows: 30, agent: sample.agent, name: sample.name });
		if (result.outcome !== "opened") continue;
		started(result.session.id);
		terminals.agentStatus(result.session.id, sample.report);
	}
}
