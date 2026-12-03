import { issueLinkSelector, isIssueLinkSelector } from "../shared/issue-trackers";
import type { IssueTracker } from "../shared/model";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../shared/timber-result";
import { openWorktreeArguments } from "../shared/worktree-commands";
import { TRACKER_NAMES } from "./issue-format";
import { type FollowUp, followUps } from "./components/worktree-modes/agent-choice";

/**
 * Words and commands for a worktree not created with Timber (issue 324): its
 * flag on the row, and Set up with Timber, which saves a base for it with
 * `timber base --set` and can also link an issue and run setup. Pure, so they
 * can be tested without a window. Which worktrees are marked is
 * `notFromTimber` in ../shared/worktree-origin.ts.
 */

/** The flag on a marked row's second line, after the kind. */
export const NOT_FROM_TIMBER_FLAG = "not from Timber";

/** The flag's tooltip, also said in the row's description. */
export const NOT_FROM_TIMBER_SENTENCE = "This worktree was not created with Timber, so it has no saved base. Rebase and Changes against base cannot run until it has one. Choose Set up with Timber to add it.";

/** The entry in a marked row's menu and in the palette. */
export const ADOPT_LABEL = "Set up with Timber…";

/** The palette entry's hint, and the menu entry's description. */
export function adoptHint(worktree: string): string {
	return `Opens Set up with Timber for ${worktree}, which saves a base for it and shows each Timber command before it runs.`;
}

/** The dialog's title. */
export function describeAdoptTitle(worktree: string): string {
	return `Set up ${worktree} with Timber`;
}

/** Above the fields: what the dialog does and what it leaves alone. */
export const ADOPT_NOTE = "This worktree was not created with Timber, so it has no saved base. Saving one lets Rebase and Changes against base run. It changes only Timber's record of the worktree, never its files or branches.";

/** Under the Issue field. */
export const ADOPT_ISSUE_HINT = "Optional. Timber looks the issue up once and saves the link, as Start work does.";

/** Under the Issue field of a worktree linked to an issue already: Timber keeps one link, and replacing it is not offered here. */
export function adoptLinkedHint(tracker: IssueTracker, key: string): string {
	return `Already linked to ${tracker}:${key}. Timber refuses another issue without --replace-issue, which this dialog does not pass.`;
}

/** Beside the setup checkbox. */
export const ADOPT_SETUP_LABEL = "Run setup scripts";

/** Under the setup checkbox. */
export const ADOPT_SETUP_HINT = "Optional. Runs the post_create hooks of Timber's settings in a terminal of their own. A worktree made elsewhere may already be set up, and scripts that are not safe to run twice may fail.";

/** Below a failure to link the issue, which comes after the base was saved. */
export const ADOPT_LINK_FAILED_NOTE = "The base was saved. Only linking the issue failed: change or clear the Issue field, then try again.";

/** The example selectors, said wherever a typed issue cannot be read. */
const SELECTOR_EXAMPLES = "github:42, jira:ENG-12, or linear:ENG-12";

/** What the Issue field's text links to: nothing, an issue as `timber open --issue` takes it, or why it cannot be read. */
export type AdoptIssue = { kind: "none" } | { kind: "selector"; selector: string } | { kind: "invalid"; reason: string };

/**
 * The issue a typed text links to. A whole selector such as `jira:ENG-12` is
 * taken as it is; a bare key, or a GitHub number with or without `#`, goes
 * with `tracker`: the one picked, else the repository's default. Never a bare
 * key passed on, which Timber would read with its own default tracker.
 */
export function adoptIssueSelector(text: string, tracker: IssueTracker | null): AdoptIssue {
	const typed = text.trim();
	if (typed === "") return { kind: "none" };
	// A type guard, so it is asked of the text as unknown: a string that is not a selector is still a string.
	if (isIssueLinkSelector(typed as unknown)) return { kind: "selector", selector: typed };
	if (tracker === null) return { kind: "invalid", reason: `No default tracker is set up. Type the issue as ${SELECTOR_EXAMPLES}.` };
	const key = tracker === "github" && typed.startsWith("#") ? typed.slice(1) : typed;
	const selector = issueLinkSelector(tracker, key);
	if (selector === null) return { kind: "invalid", reason: `${typed} is not a ${TRACKER_NAMES[tracker]} issue. Type it as ${SELECTOR_EXAMPLES}.` };
	return { kind: "selector", selector };
}

/** The command that links an existing worktree to an issue: `timber open --issue` on its exact path, which creates nothing and runs no setup. */
export function adoptLinkCommand(worktree: string, issue: string): string {
	return describeTimberCommand(openWorktreeArguments({ repository: "", selector: worktree, issue }, RESULT_FILE_PLACEHOLDER));
}

/**
 * What runs after the base is saved, in order, each shown under the base's
 * command: the issue link, then setup, each only when asked for.
 */
export function adoptFollowUps(worktree: string, issue: string | null, setup: { workflow: string | null } | null): FollowUp[] {
	const link = issue === null ? [] : [{ note: "Then links the worktree to the issue:", command: adoptLinkCommand(worktree, issue) }];
	return [...link, ...(setup === null ? [] : followUps(null, "never", "always", worktree, setup.workflow))];
}

/** The toast once every step worked. */
export function describeAdopted(worktree: string, issue: string | null, setup: boolean): string {
	const done = ["its base is saved", ...(issue === null ? [] : [`it is linked to ${issue}`]), ...(setup ? ["setup started"] : [])];
	const said = done.length === 1 ? done[0] : `${done.slice(0, -1).join(", ")}, and ${done.at(-1)}`;
	return `${worktree} is set up with Timber: ${said}.`;
}
