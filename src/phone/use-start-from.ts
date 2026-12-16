import { useState } from "react";
import type { BranchSuggestion, IssueTracker } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import { chosenTracker } from "../mainview/components/worktree-modes/tracker-choice";
import { suggestionTracker } from "../mainview/components/worktree-modes/issue-suggestions";
import { type StartFrom, branchRows } from "./start-from";
import type { Picks } from "./start-target";
import { useIssueSuggestions, useIssueTrackers, useReadOnce } from "./use-start-sources";

/**
 * What the New worktree screen holds for each mode (issue 821), so changing
 * the mode keeps what was typed or picked in each. The trackers are read when
 * the screen shows, as the Name's issues and the Tracker field need them,
 * and the branches the first time Existing branch is chosen. `startName` is
 * what Name holds at first, and `startBase` what Start from holds at first.
 */
export function useStartFrom(engine: PhoneEngine, repository: string, startName = "", startBase = "") {
	const [from, setFrom] = useState<StartFrom>("name");
	const [name, setName] = useState(startName);
	const [base, setBase] = useState(startBase);
	const [trackerPick, setTracker] = useState<IssueTracker | null>(null);
	const [branchText, setText] = useState("");
	// The branch list shows until a branch is picked, and again when the text is edited.
	const [listOpen, setListOpen] = useState(true);
	const trackers = useIssueTrackers(engine, repository, true);
	const branches = useReadOnce(from === "branch", () => engine.listBranches(repository), () => null);
	const suggestions = useIssueSuggestions(engine, repository, trackers, { active: from === "name", text: name, tracker: suggestionTracker(trackers, trackerPick) });
	// Only a listed branch can be opened: the text names it exactly, or nothing is picked.
	const branch = branches?.find(each => each.selector === branchText.trim()) ?? null;
	const picks: Picks = { from, name, tracker: chosenTracker(trackers, trackerPick), base, branch };
	const setBranchText = (text: string) => {
		setText(text);
		setListOpen(true);
	};
	const pickBranch = (picked: BranchSuggestion) => {
		setText(picked.selector);
		setListOpen(false);
	};
	return { picks, trackers, suggestions, listed: branchRows(branches, branchText), listOpen, branchText, setFrom, setName, setBase, setTracker, setBranchText, pickBranch, openList: () => setListOpen(true) };
}

/** What `useStartFrom` holds and sets. */
export type StartFromSources = ReturnType<typeof useStartFrom>;
