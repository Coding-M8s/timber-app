import type { ReportedWorktree, Worktree } from "../../shared/model";
import { baseFromText } from "../../shared/timber-base";
import { type AdoptIssue, describeAdopted } from "../adopt-format";
import { worktreeLabel } from "../format";
import { type BaseFailureKind, presentSetBase } from "../base-change-format";
import type { AppStore } from "../store/store";
import type { SubmissionOutcome } from "../store/submission";
import { workflowPart } from "./worktree-modes/workflow-choice";

/** What Set up with Timber runs for one worktree (issue 324). */
export interface AdoptionPlan {
	repository: string;
	worktree: ReportedWorktree;
	/** The worktree's name in a sentence. */
	label: string;
	/** The base as Timber takes it: as typed, or a picked local branch by its full ref. Required: saving it is what sets the worktree up. */
	base: string;
	/** The issue to link, as `timber open --issue` takes it, or null for none. */
	issue: string | null;
	/** Run setup in a session of its own, with the workflow picked, or null for no setup. */
	setup: { workflow: string | null } | null;
}

/**
 * The plan Set up with Timber runs from what is in its fields, or null when
 * nothing can run: the worktree left the list, or the Issue field holds
 * text that cannot be linked. Setup passes the workflow only when ticked.
 */
export function adoptionPlan(
	repository: string,
	worktree: Worktree | null,
	fields: { base: string; issue: AdoptIssue; setup: boolean; workflow: string | null },
): AdoptionPlan | null {
	if (worktree === null || fields.issue.kind === "invalid") return null;
	return {
		repository,
		worktree: { id: worktree.id, path: worktree.path, branch: worktree.branch },
		label: worktreeLabel(worktree),
		base: fields.base,
		issue: fields.issue.kind === "selector" ? fields.issue.selector : null,
		setup: fields.setup ? { workflow: fields.workflow } : null,
	};
}

export interface AdoptionResult {
	outcome: SubmissionOutcome;
	/** The step that failed, or null when every step worked. */
	failed: "base" | "issue" | null;
	/** How saving the base failed, for the words above the failure. */
	baseFailureKind: BaseFailureKind | null;
}

/**
 * Run Set up with Timber's steps in order, each only once the one before it
 * worked: save the base (`timber base --set`), then link the issue
 * (`timber open --issue` on the worktree's exact path, which creates nothing
 * and runs no setup), then start setup in a session of its own. A failure
 * stops there with Timber's own words, and the dialog stays open for a
 * retry, which saves the same base again first. The repository is read again
 * after each Timber command, so the flag goes once the base is listed.
 * Never throws.
 */
export async function runAdoption(store: Pick<AppStore, "setWorktreeBase" | "openWorktree" | "startSessionsIn">, plan: AdoptionPlan): Promise<AdoptionResult> {
	const base = baseFromText(plan.base);
	if (base === null) {
		const failure = { command: null, diagnostic: "Type a base to save. Nothing was run.", output: null };
		return { outcome: { ok: false, failure }, failed: "base", baseFailureKind: "not-run" };
	}
	const saved = presentSetBase(plan.label, await store.setWorktreeBase({ repository: plan.repository, worktree: plan.worktree.path, base }));
	if (!saved.outcome.ok) return { outcome: saved.outcome, failed: "base", baseFailureKind: saved.failureKind };
	if (plan.issue !== null) {
		const linked = await store.openWorktree({ repository: plan.repository, selector: plan.worktree.path, issue: plan.issue });
		if (linked.outcome === "failed") return { outcome: { ok: false, failure: linked.failure }, failed: "issue", baseFailureKind: null };
		if (linked.outcome === "cancelled") {
			const failure = { command: null, diagnostic: "Linking the issue was cancelled. The base was saved.", output: null };
			return { outcome: { ok: false, failure }, failed: "issue", baseFailureKind: null };
		}
	}
	const setup = plan.setup === null ? false : store.startSessionsIn(plan.repository, plan.worktree, { setup: true, ...workflowPart(plan.setup.workflow), agent: null });
	return { outcome: { ok: true, toast: describeAdopted(plan.label, plan.issue, setup) }, failed: null, baseFailureKind: null };
}
