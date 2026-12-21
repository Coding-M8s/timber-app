import { useEffect, useId, useRef } from "react";
import { useAppState, useStore } from "../store/react";
import { describeQuitQuestion, unsavedFilePaths } from "../file-view-format";
import { describeUnsavedReview, unsavedReview } from "../review-artifact-format";
import type { QuitRequest } from "../../shared/terminal";
import { useDialogDismiss } from "./dialog-dismiss";

/**
 * Asked when the app is about to quit, or its window to close, while
 * sessions the app runs end, files hold unsaved edits, or a review decision is still being saved (kept sessions alone never ask). With kept
 * sessions, they keep running unless "Stop all and quit" is pressed. Nothing quits until Quit is pressed. Focus starts on the
 * button that keeps the app open, and Escape keeps it open too.
 */
export function QuitDialog() {
	const store = useStore();
	const state = useAppState();
	const { quitRequest, files } = state;
	if (quitRequest === null) return null;
	return (
		<QuitQuestion
			request={quitRequest}
			unsaved={unsavedFilePaths(files)}
			review={describeUnsavedReview(unsavedReview(state))}
			onQuit={() => void store.confirmQuit()}
			onStopAndQuit={() => void store.confirmQuit(true)}
			onStay={() => store.cancelQuit()}
		/>
	);
}

interface QuitQuestionProps {
	request: QuitRequest;
	unsaved: readonly string[];
	/** What the Review tab would lose (issue 951), or null. */
	review: string | null;
	onQuit: () => void;
	onStopAndQuit: () => void;
	onStay: () => void;
}

function QuitQuestion({ request, unsaved, review, onQuit, onStopAndQuit, onStay }: QuitQuestionProps) {
	const { live, kept } = request;
	const dialog = useRef<HTMLDialogElement>(null);
	const titleId = useId();
	const textId = useId();
	const { title, text, stay } = describeQuitQuestion(live, unsaved, kept, review, request);

	useEffect(() => {
		const element = dialog.current;
		if (element && !element.open) element.showModal();
		return () => element?.close();
	}, []);

	const dismiss = useDialogDismiss(onStay, { kind: "quit", dialog });
	return (
		<dialog
			ref={dialog}
			className="dialog quit-dialog"
			role="alertdialog"
			aria-labelledby={titleId}
			aria-describedby={textId}
			{...dismiss}
		>
			<div className="dialog-form">
				<header className="dialog-head">
					<h2 id={titleId} className="dialog-title">{title}</h2>
				</header>
				<p id={textId} className="dialog-note">{text}</p>
				<footer className="dialog-foot">
					<div className="dialog-buttons">
						<button type="button" className="button quiet" autoFocus onClick={onStay}>{stay}</button>
						{kept > 0 && <button type="button" className="button danger" onClick={onStopAndQuit}>Stop all and quit</button>}
						<button type="button" className="button danger" onClick={onQuit}>Quit</button>
					</div>
				</footer>
			</div>
		</dialog>
	);
}
