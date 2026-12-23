import type { ReactNode } from "react";
import type { AgentStart, FollowUp, ModeRun, SetupStart } from "./agent-choice";

/**
 * One way the worktree dialog can make a worktree, for example from a new
 * branch. The frame in ../NewWorktreeDialog.tsx draws whichever mode is
 * selected and runs it through the dialog's one submission.
 */
export interface WorktreeDialogMode {
	/** On the switch, for example "New branch". */
	label: string;
	fields: ReactNode;
	/** The exact command this mode is about to run, for the footer. */
	command: string;
	canSubmit: boolean;
	submitLabel: string;
	/**
	 * Every label the submit button can show in this mode, at any step, such
	 * as "Create worktree" and "Run setup". The button is as wide as the
	 * widest of them in every mode, so the buttons beside it never move sideways.
	 */
	submitLabels: readonly string[];
	runningLabel: string;
	/** True when the dialog shows how long the run has taken beside `runningLabel`, for a command that reports nothing until it ends. */
	elapsed?: boolean;
	failureTitle: string;
	/** Whether the picked agent starts after the next run works (see ./agent-choice.ts). */
	agentStart: AgentStart;
	/** Whether setup runs in a session after the next run works (see ./agent-choice.ts). */
	setupStart: SetupStart;
	/** The path of the worktree the next run opens, when it is known before it runs, for the footer. */
	worktree: string | null;
	/**
	 * True while the mode shows an outcome in place of its form, as New branch
	 * offering "Run setup". Left out for a mode that always shows its form.
	 */
	outcome?: boolean;
	/** The workflow the next run passes, or null for none. The setup session passes it again, so the footer shows it there too. */
	workflow: string | null;
	/** Run the command the footer shows. The frame starts setup and the picked agent in the worktree it reports. */
	run(): Promise<ModeRun>;
	/**
	 * Set for a mode that starts its own agents, as Arena does for each
	 * attempt: the footer shows these lines in place of setup and the picked
	 * agent, and the dialog has no Agent field.
	 */
	ownFollowUps?: readonly FollowUp[];
	/** Shown right below a failure, for what the person should know next. */
	failureNote?: ReactNode;
	/** Why this mode cannot be chosen now, or null or left out when it can. The switch shows it and keeps the mode off. */
	unavailable?: string | null;
}
