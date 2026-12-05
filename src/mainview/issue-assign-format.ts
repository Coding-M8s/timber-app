import { type IssueUpdateResult, issueUpdateCommand } from "../shared/bots";
import type { IssuePeopleResult } from "../shared/issue-people";
import type { IssueTracker } from "../shared/model";
import { displayText } from "../shared/timber-record";
import { menuIndexAfterKey } from "./agent-format";
import { TRACKER_NAMES, issueKeyLabel } from "./issue-format";

/**
 * Assigning an issue on the issues board (issue 633): the Assign to menu's
 * choices, the command each runs, and the words for how it went. Pure, so it
 * can be tested without a window. Assigning runs `timber
 * __app-issue-update --tracker=<tracker> --assignee=<person> -- <key>`,
 * which replaces everyone assigned with one person, or with nobody for
 * `none`. Names are text from the tracker, shown as text only.
 */

export const ASSIGN_MENU_LABEL = "Assign to";
export const ASSIGN_TO_ME_LABEL = "Assign to me";
export const UNASSIGNED_LABEL = "Unassigned";

/** One choice of the Assign to menu: the value `--assignee` takes, the name shown, and whether the issue has it now, which runs nothing. */
export interface AssigneeChoice {
	assignee: string;
	name: string;
	current: boolean;
	/** The signed-in account, said beside its name. */
	me: boolean;
}

/** The choices of the menu, a line under them when the list is not whole or not read, and the current assignee when no choice is them. */
export interface AssigneeMenu {
	choices: AssigneeChoice[];
	note: string | null;
}

/** Whether the board's assignee name is this person's: GitHub gives the login as both, and other trackers display names, compared without case. */
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * The Assign to menu for an issue whose assignee the board shows as
 * `current` (null for nobody), from the people Timber listed: each person,
 * then Unassigned. The current assignee is marked when exactly one person
 * has their name; two with one name mark neither, so neither runs nothing
 * by mistake. When the list says nobody is the signed-in account, "Me" is
 * offered first, as `me`. Without a list (reading, failed, or a Timber
 * without it), the menu offers Assign to me and Unassigned, and says why.
 */
export function assigneeMenu(people: IssuePeopleResult | undefined, current: string | null, tracker: IssueTracker): AssigneeMenu {
	const unassigned: AssigneeChoice = { assignee: "none", name: UNASSIGNED_LABEL, current: current === null, me: false };
	if (people === undefined || !people.ok || people.outcome !== "found") {
		return { choices: [{ assignee: "me", name: "Me", current: false, me: true }, unassigned], note: peopleNote(people, tracker) };
	}
	const named = current === null ? [] : people.people.filter(person => sameName(person.name, current));
	const choices = people.people.map(person => ({ assignee: person.id, name: person.name, current: named.length === 1 && named[0] === person, me: person.me === true }));
	const withMe = people.people.some(person => person.me === true) ? choices : [{ assignee: "me", name: "Me", current: false, me: true }, ...choices];
	const missing = current !== null && named.length === 0;
	const notes = [
		people.truncated ? `${TRACKER_NAMES[tracker]} has more people than Timber lists. Open the issue in ${TRACKER_NAMES[tracker]} to assign someone else.` : null,
		missing ? `${displayText(current, 100)} is assigned now and is not among the people listed.` : null,
	].filter(line => line !== null);
	return { choices: [...withMe, unassigned], note: notes.length === 0 ? null : notes.join(" ") };
}

/** Why the menu offers only Assign to me and Unassigned. */
function peopleNote(people: IssuePeopleResult | undefined, tracker: IssueTracker): string {
	if (people === undefined) return "Reading the people who can be assigned.";
	if (!people.ok) return people.unsupported ? people.message : `Timber could not list the people who can be assigned: ${people.message}`;
	if (people.outcome === "failed") return `Timber could not list the people who can be assigned in ${TRACKER_NAMES[tracker]}: ${people.diagnostic}`;
	return "";
}

/** The command a choice runs, as it is shown before it runs. */
export const assignCommand = (tracker: IssueTracker, key: string, assignee: string) => issueUpdateCommand(key, { tracker, assignee });

/** The line under the menu and the tooltip of a one-click assign: what it runs. */
export const describeAssignCommand = (tracker: IssueTracker, key: string, assignee: string) => `Runs ${assignCommand(tracker, key, assignee)}`;

/**
 * What a key does in the open menu of `count` entries, the one at `focused`
 * having the keyboard: the entry to move the keyboard to (the arrows wrap,
 * Home and End jump), "close" for Escape and Tab, which give the keyboard
 * back to the button, or null for a key the menu leaves alone, such as
 * Enter, which the entry's own click handles.
 */
export function assigneeMenuKey(count: number, focused: number, key: string): number | "close" | null {
	if (key === "Escape" || key === "Tab") return "close";
	return menuIndexAfterKey(count, focused, key);
}

/** The line at the foot of the menu: the command of the entry with the keyboard or the pointer, or that who has it now runs nothing. */
export function describeMenuCommand(tracker: IssueTracker, key: string, shown: AssigneeChoice | undefined): string {
	if (shown === undefined) return "";
	return shown.current ? `${shown.name} has it now. Choosing it runs nothing.` : describeAssignCommand(tracker, key, shown.assignee);
}

/** The assignee button's name for screen readers and its tooltip. */
export function describeAssigneeButton(tracker: IssueTracker, key: string, assignee: string | null, busy: boolean): { label: string; title: string } {
	const issue = issueKeyLabel(tracker, key);
	return {
		label: `Assignee of ${issue}: ${assignee ?? UNASSIGNED_LABEL}. ${busy ? "Assigning" : "Change it"}`,
		title: busy ? "Assigning" : `Assign ${issue} to someone else`,
	};
}

/** A menu entry's words for screen readers: who, and whether they have it now, or are the signed-in account. */
export function describeChoice(choice: AssigneeChoice): string {
	const you = choice.me && choice.name !== "Me" ? " (you)" : "";
	return `${choice.name}${you}`;
}

/** How an assignment went, for the toast, and whether it is a problem. `name` is the choice's name, or null for the signed-in account. */
export function describeAssigned(result: IssueUpdateResult, tracker: IssueTracker, key: string, choice: Pick<AssigneeChoice, "assignee" | "name" | "me">): { text: string; problem: boolean } {
	const label = issueKeyLabel(tracker, key);
	const who = choice.me ? "you" : choice.name;
	if (result.outcome === "updated") {
		if (result.assignee.outcome !== "set") return { text: `Timber did not assign ${label}.`, problem: true };
		return { text: choice.assignee === "none" ? `Unassigned ${label} in ${TRACKER_NAMES[tracker]}.` : `Assigned ${label} to ${who} in ${TRACKER_NAMES[tracker]}.`, problem: false };
	}
	if (result.detail?.assignee.outcome === "unknown-person") {
		return { text: `${TRACKER_NAMES[tracker]} does not allow ${who} as the assignee of ${label}. Nothing was changed.`, problem: true };
	}
	const unknown = result.reason === "stopped" || result.reason === "offline" || result.reason === "unreadable" || (result.reason === "failed" && result.detail === null);
	return { text: unknown ? `${result.message} It may have been assigned: the board reads it again.` : result.message, problem: true };
}
