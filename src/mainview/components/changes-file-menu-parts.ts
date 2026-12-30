import type { FileChange } from "../../shared/file-changes";
import { type GitCommand, describeGitCommand } from "../../shared/index-writes";
import { type FilesActions, countFiles, filesActions } from "../changes-selection";
import { describeIndexCommand } from "../changes-format";
import { DISCARD_LABEL } from "../discard-format";
import { shownIndexCommand } from "../store/changes-view";
import type { ChangesView } from "../store/state";
import type { MenuEntry } from "./WorktreeMenu";

/** What an entry of a file's menu does. */
export type FileMenuId = "open" | "stage" | "unstage" | "resolve" | "discard" | "clear";

/** The tooltip of a discard of files of any groups: every command, in the order they run, or why one does not fit. */
export function discardTooltip(steps: FilesActions["discardSteps"]): string {
	const problem = steps.find(step => !step.planned.ok)?.planned;
	if (problem !== undefined && !problem.ok) return problem.message;
	return `Runs ${steps.flatMap(step => (step.planned.ok ? [describeGitCommand(step.planned.command)] : [])).join(", then ")}`;
}

const entry = (id: FileMenuId, label: string, more: Partial<MenuEntry<FileMenuId>> = {}): MenuEntry<FileMenuId> => ({ id, label, disabled: false, note: null, description: more.tooltip ?? null, ...more });

/**
 * The menu of a file of the Uncommitted list, or of the selected files, each
 * entry with how many files it takes when there are several. An entry that
 * would take none is not there. The Stash of issue 1607 is one more entry.
 */
export function fileMenu(files: readonly FileChange[], view: Pick<ChangesView, "hasCommit">): { label: string; actions: FilesActions; items: MenuEntry<FileMenuId>[] } {
	const actions = filesActions(files, view.hasCommit);
	const several = files.length > 1;
	const name = (verb: string, count: number) => (several ? `${verb} ${countFiles(count)}` : verb);
	const write = (id: "stage" | "unstage" | "resolve", verb: string): MenuEntry<FileMenuId>[] => {
		const own = actions[id];
		if (own.length === 0) return [];
		const command: GitCommand = shownIndexCommand(view, id === "unstage" ? "unstage" : "stage", own);
		return [entry(id, id === "resolve" && several ? `Mark ${countFiles(own.length)} resolved` : name(verb, own.length), { tooltip: describeIndexCommand(command) })];
	};
	const items = [
		...(several ? [] : [entry("open", "Open diff")]),
		...write("stage", "Stage"),
		...write("unstage", "Unstage"),
		...write("resolve", "Mark resolved"),
		...(actions.discard.length === 0 ? [] : [entry("discard", `${name(DISCARD_LABEL, actions.discard.length)}…`, { danger: true, tooltip: discardTooltip(actions.discardSteps) })]),
		...(several ? [entry("clear", "Clear selection")] : []),
	];
	return { label: several ? `Actions for ${countFiles(files.length)}` : `Actions for ${files[0]?.path ?? ""}`, actions, items };
}
