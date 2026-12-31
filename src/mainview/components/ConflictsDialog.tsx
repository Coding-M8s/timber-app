import { type ReactNode, useEffect, useId, useRef } from "react";
import type { DialogKind } from "../../shared/dialog-frames";
import type { TimberFailure } from "../../shared/model";
import { CONFLICTS_OUTPUT_TITLE, describeConflictCount } from "../rebase-format";
import { TimberRunOutput } from "./TimberFailureDetails";
import { useDialogDismiss } from "./dialog-dismiss";

interface ConflictsDialogProps {
	/** The kind its size and place are remembered by (`DIALOG_KINDS`). */
	kind: DialogKind;
	title: string;
	/** Under the title: where things stand, in one line. */
	lead: string;
	/** The conflicted files. */
	files: readonly string[];
	/** Timber's own words and what it printed, closed at the end. */
	failure: TimberFailure;
	onClose: () => void;
	/** The ways on, between the list and what Timber said. */
	children: ReactNode;
}

/**
 * What a rebase or a merge that stopped on conflicts shows: every conflicted
 * path, then its ways on. The keyboard starts on the title, so an Enter meant
 * for the form before it starts nothing.
 */
export function ConflictsDialog({ kind, title, lead, files, failure, onClose, children }: ConflictsDialogProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	const heading = useRef<HTMLHeadingElement>(null);
	const titleId = useId();
	useEffect(() => {
		const element = dialog.current;
		if (element && !element.open) element.showModal();
		heading.current?.focus();
		return () => element?.close();
	}, []);
	const dismiss = useDialogDismiss(onClose, { kind, dialog });
	return (
		<dialog ref={dialog} className="dialog fit rebase-conflicts-dialog" aria-labelledby={titleId} {...dismiss}>
			<div className="dialog-form">
				<header className="dialog-head">
					<h2 ref={heading} id={titleId} className="dialog-title rebase-conflicts-title" tabIndex={-1}>{title}</h2>
				</header>
				<div className="dialog-body">
					<p className="dialog-note">{lead}</p>
					<div className="field">
						<p className="field-label rebase-conflicts-count">{describeConflictCount(files.length)}</p>
						<ul className="rebase-conflicts" aria-label="Conflicted files" tabIndex={0}>
							{files.map(file => <li key={file}>{file}</li>)}
						</ul>
					</div>
					{children}
					<details className="failure-details">
						<summary>{CONFLICTS_OUTPUT_TITLE}</summary>
						<p className="failure-diagnostic">{failure.diagnostic}</p>
						<TimberRunOutput command={failure.command} output={failure.output} />
					</details>
				</div>
				<footer className="dialog-foot">
					<div className="dialog-buttons">
						<button type="button" className="button quiet" onClick={onClose}>Close</button>
					</div>
				</footer>
			</div>
		</dialog>
	);
}
