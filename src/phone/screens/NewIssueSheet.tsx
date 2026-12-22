import { useEffect, useRef } from "react";
import { issueCreateCommand } from "../../shared/issue-create";
import type { IssueTracker } from "../../shared/model";
import { TRACKER_NAMES } from "../../mainview/issue-format";
import type { BoardView } from "../../mainview/store/issue-board";
import { type IssueWrites, type IssueWritesState, newIssueBlocker, newIssueOf } from "../issue-writes";
import { ActionSheet } from "./ActionSheet";

export interface NewIssueSheetProps {
	/** The repository's name, for the title. */
	repository: string;
	tracker: IssueTracker;
	view: BoardView;
	draft: IssueWritesState["issue"];
	writes: Pick<IssueWrites, "typeIssue" | "create">;
	connected: boolean;
	onClose: () => void;
}

/** New issue (issue 1166): a title and a description, the command as the desktop shows it, and Create issue. What is typed is kept when the sheet closes. */
export function NewIssueSheet({ repository, tracker, view, draft, writes, connected, onClose }: NewIssueSheetProps) {
	const { request, notes } = newIssueOf(view, tracker, draft);
	const { sending, problem } = draft;
	const busy = sending !== "no";
	// Made while this sheet shows, also when it was closed and opened again meanwhile: it closes, so the line on the board shows.
	const wasBusy = useRef(busy);
	useEffect(() => {
		if (wasBusy.current && !busy && problem === null) onClose();
		wasBusy.current = busy;
	}, [busy, problem, onClose]);
	const fields = (
		<>
			<label className="commit-label" htmlFor="new-issue-title">Title</label>
			<input id="new-issue-title" className="sheet-input" value={draft.title} disabled={busy} autoComplete="off" onChange={event => writes.typeIssue({ title: event.target.value })} />
			<label className="commit-label" htmlFor="new-issue-body">Description</label>
			<textarea id="new-issue-body" className="commit-message" value={draft.body} disabled={busy} placeholder="Optional. Markdown." onChange={event => writes.typeIssue({ body: event.target.value })} />
			{notes.map(note => <p key={note} className="sheet-note">{note}</p>)}
		</>
	);
	return (
		<ActionSheet
			name="new-issue" title={`New ${TRACKER_NAMES[tracker]} issue in ${repository}`} notes={[]} fields={fields} command={issueCreateCommand(request)}
			blocker={sending === "sending" ? null : newIssueBlocker(draft, connected)} running={sending === "sending"} runLabel="Create issue" runningLabel="Creating the issue"
			outcome={problem === null ? null : { tone: "failed", title: "Could not create the issue", text: problem, files: [], link: null, shell: false }}
			onRun={() => void writes.create(request)} onCancel={onClose}
		/>
	);
}
