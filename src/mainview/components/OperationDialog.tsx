import { Fragment, type ReactNode, type RefObject, type SubmitEvent, useEffect, useId, useRef, useState } from "react";
import type { DialogKind } from "../../shared/dialog-frames";
import { describeElapsed } from "../elapsed-format";
import type { SubmissionState } from "../store/submission";
import { useDialogDismiss } from "./dialog-dismiss";
import { TimberFailureDetails } from "./TimberFailureDetails";

interface OperationDialogProps {
	/** The kind its size and place are remembered by (`DIALOG_KINDS`), one for each dialog. */
	kind: DialogKind;
	title: string;
	/** Sits beside the title, for example a switch between modes. It is outside the fields, so it disables itself while the command runs. */
	headerAside?: ReactNode;
	/**
	 * Changed to put the keyboard in the first text field again, as after a
	 * click on a mode of the switch. It moves once the event that changed it
	 * is over, so it lands after anything the browser itself focuses for that
	 * event. With no text field, nothing moves. Opening the dialog does not
	 * need it.
	 */
	focusFields?: number;
	/** The exact command the dialog is about to run, shown before it runs: a Timber command, or a chop's text. Null while there is none, such as while Start workflow reads its list. */
	command: string | null;
	/**
	 * A label over the command, such as "Timber command". Given, the command
	 * is drawn quieter under it, for a dialog that leads with a plain sentence
	 * and whose command is Timber's machine interface. It is still shown in
	 * full before it runs.
	 */
	commandLabel?: string;
	/** The state of the dialog's submission (see `useSubmission`). */
	submission: SubmissionState;
	/** On the submit button, for example "Create worktree". */
	submitLabel: string;
	/**
	 * Other labels the submit button can show while the dialog is open, such
	 * as those of another step or mode. The button is as wide as the widest of
	 * these, `submitLabel`, and "Running", so the buttons beside it never move.
	 */
	reserveLabels?: readonly string[];
	/**
	 * A class of the dialog's own, such as for its width. Every one is as tall
	 * as what it shows (`.dialog.fit` in OperationDialog.css); "steady" beside
	 * it keeps the larger least size of a dialog with many fields.
	 */
	className?: string;
	/** Beside the progress bar while the command runs, for example "Creating the worktree". */
	runningLabel: string;
	/** Show how long the command has run under `runningLabel`, for a command that reports nothing until it ends. */
	showElapsed?: boolean;
	/** Above a failure, for example "Could not create the worktree". */
	failureTitle: string;
	/** False while the fields do not make a command that can run. */
	canSubmit?: boolean;
	onSubmit: () => void;
	/** Asked for by Cancel, Escape, and a click outside the dialog. Never while the command runs. */
	onClose: () => void;
	/**
	 * Set while the dialog does work besides its command, such as an agent
	 * writing its text, so a click outside leaves it open. Cancel and Escape
	 * still close it.
	 */
	busy?: boolean;
	/**
	 * For a command that deletes work. The submit button is marked as such,
	 * and nothing but pressing that button itself submits: Enter in a field
	 * does not, and focus starts on the other button, the one that closes the
	 * dialog and changes nothing.
	 */
	destructive?: boolean;
	/** On the button that closes the dialog. "Cancel" unless given, for example "Keep". */
	cancelLabel?: string;
	/** Shown right below a failure, for what the person should know next. */
	failureNote?: ReactNode;
	/**
	 * What the app itself starts once the command worked, such as setup and
	 * an agent, in that order, each shown under the command with a note
	 * saying when. Not part of the command: never joined to it as one line.
	 */
	followUps?: readonly { note: string; command: string }[];
	/**
	 * Closed for now with everything in it kept, as the New worktree dialog
	 * is while a login its Sign in started runs (issue 348), and shown again
	 * as a modal once false.
	 */
	parked?: boolean;
	/** The fields. They are disabled as a group while the command runs. */
	children: ReactNode;
}

/** A control a dialog can put the keyboard in, as `HTMLFieldSetElement.elements` lists it. */
interface Focusable {
	localName: string;
	type?: string;
	disabled?: boolean;
	focus(): void;
}

const FIELD_CONTROLS = new Set(["input", "select", "textarea", "button"]);

/**
 * Puts the keyboard in the first field: the first enabled input, select,
 * text area, or button among `controls`, in order. Returns whether one was
 * found, so nothing moves when the fields have no control. A control hidden
 * by style is not told apart, and links or other focusable elements are not
 * fields here.
 */
export function focusFirstField(controls: Iterable<Focusable>): boolean {
	for (const control of controls) {
		if (!FIELD_CONTROLS.has(control.localName) || control.type === "hidden" || control.disabled) continue;
		control.focus();
		return true;
	}
	return false;
}

const TEXT_INPUTS = new Set(["", "text", "search", "url", "email", "password", "tel", "number"]);

/**
 * After a run that failed, puts the keyboard back where the correction is
 * typed: the first enabled text field among `controls`, such as Name. With
 * none, as when New branch offers "Run setup", it goes to `retry`, the button
 * that runs the command again.
 */
export function focusAfterFailure(controls: Iterable<Focusable>, retry: { focus(): void } | null): void {
	if (!focusFirstTextField(controls)) retry?.focus();
}

/**
 * Puts the keyboard in the first enabled text field among `controls`, such
 * as Name, and says whether there was one. Past buttons, selects, and boxes,
 * so a step with no text field, as New branch offering "Run setup", moves
 * nothing.
 */
export function focusFirstTextField(controls: Iterable<Focusable>): boolean {
	for (const control of controls) {
		if (control.disabled) continue;
		const text = control.localName === "textarea" || (control.localName === "input" && TEXT_INPUTS.has(control.type ?? ""));
		if (!text) continue;
		control.focus();
		return true;
	}
	return false;
}

/** On the submit button while the command runs. */
const RUNNING_LABEL = "Running";

/**
 * The `data-reserve` of a button that can show any of `labels`: each label
 * once, one per line, in a fixed order, so it is the same at every step.
 * controls.css makes the button as wide as the widest line.
 */
export function reservedLabels(labels: readonly string[]): string {
	return [...new Set(labels)].sort().join("\n");
}

/**
 * Opens `dialog` as a modal with the keyboard in its first field. React's
 * autoFocus runs while the dialog is still closed, so it does nothing, and
 * showModal() then picks the first control in the dialog, which can be in
 * the header, such as a switch between modes. A destructive dialog is left
 * to put it on the button that changes nothing.
 */
export function openModal(dialog: { open: boolean; showModal(): void }, fields: { elements: Iterable<Focusable> } | null, destructive: boolean): void {
	if (!dialog.open) dialog.showModal();
	if (!destructive && fields) focusFirstField(fields.elements);
}

/**
 * After a dialog closed, gives the keyboard back to `opener`, what had it
 * when the dialog opened, such as a worktree row. Only when closing left the
 * keyboard nowhere, on the page's body, and `opener` is still in the page.
 * The dialog is already out of the page then, so the browser cannot do it.
 */
export function returnFocusToOpener(opener: { readonly isConnected: boolean; focus(): void }, page: { readonly activeElement: unknown; readonly body: unknown }): void {
	const lost = page.activeElement === null || page.activeElement === page.body;
	if (lost && opener.isConnected) opener.focus();
}

/**
 * The frame every dialog that runs a Timber command shares, so they all
 * behave the same. While the command runs, the fields and buttons are
 * disabled, progress is shown, and the dialog cannot be submitted again or,
 * unless the command goes on in the background, closed. A failure is shown
 * in the dialog, which stays open for a correction and a retry.
 */
export function OperationDialog(props: OperationDialogProps) {
	const { title, headerAside, command, submission, submitLabel, runningLabel, failureTitle, canSubmit = true, onSubmit, onClose, children } = props;
	const { destructive = false, cancelLabel = "Cancel", failureNote, followUps = [], reserveLabels = [], className, commandLabel, busy = false, showElapsed = false } = props;
	const { running, failure } = submission;
	const closable = !running;
	const { dialog, cancel, fields, retry } = useOperationDialogFocus(destructive, running, failure);
	useParked(dialog, fields, props.parked === true, destructive);
	useFocusFieldsOn(props.focusFields, fields);
	const titleId = useId();
	const reserve = reservedLabels([submitLabel, RUNNING_LABEL, ...reserveLabels]);
	// Escape and a click outside ask to close. The dialog decides, and never while the command runs.
	const dismiss = useDialogDismiss(() => {
		if (closable) onClose();
	}, { kind: props.kind, dialog, busy: running || busy });

	const run = () => {
		if (!running && canSubmit) onSubmit();
	};
	const submit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		// Enter in a field submits a form. A destructive command runs only from its own button.
		if (!destructive) run();
	};

	return (
		<dialog
			ref={dialog}
			className={className ? `dialog fit ${className}` : "dialog fit"}
			aria-labelledby={titleId}
			{...dismiss}
		>
			<form className="dialog-form" aria-busy={running} onSubmit={submit}>
				<header className="dialog-head">
					<h2 id={titleId} className="dialog-title">{title}</h2>
					{headerAside}
				</header>
				{/* What scrolls between the header and the footer. In a very short window it is not a box of its own. */}
				<div className="dialog-body">
					<fieldset ref={fields} className="dialog-fields" disabled={running}>{children}</fieldset>
				</div>
				{/* Under the fields, never scrolled out of view with them, so a failure or progress is always seen. */}
				{(failure || running) && dialogStatus({ failure, running, failureTitle, failureNote, runningLabel, showElapsed })}
				<footer className={commandLabel ? "dialog-foot labelled" : "dialog-foot"}>
					{/* What gives way in a tall footer, so the buttons stay. */}
					{(commandLabel || command !== null || followUps.length > 0) && (
						<div className="dialog-foot-text">
							{commandLabel && <p className="dialog-command-label" aria-hidden="true">{commandLabel}</p>}
							{command !== null && <pre className="dialog-command" aria-label="Command that will run">{command}</pre>}
							{followUps.map(followUp => (
								<Fragment key={followUp.command}>
									<p className="dialog-note">{followUp.note}</p>
									<pre className="dialog-command" aria-label="Command that will start next">{followUp.command}</pre>
								</Fragment>
							))}
						</div>
					)}
					<div className="dialog-buttons">
						<button ref={cancel} type="button" className="button quiet" disabled={!closable} autoFocus={destructive} onClick={onClose}>{cancelLabel}</button>
						{submitButton({ destructive, retry, reserve, running, canSubmit, run, submitLabel })}
					</div>
				</footer>
			</form>
		</dialog>
	);
}

/**
 * Where the dialog puts the keyboard: in its first field when it opens, back
 * to what opened it when it closes, and to the field to correct after a run
 * that failed. Returns the refs the dialog hangs on its elements.
 */
/** Close the dialog while it is parked, and open it again as a modal once it is not. Nothing in it is lost: it stays in the page. */
function useParked(dialog: RefObject<HTMLDialogElement | null>, fields: RefObject<HTMLFieldSetElement | null>, parked: boolean, destructive: boolean): void {
	// Only a dialog that was parked opens again here: opening it the first time is `useOperationDialogFocus`'s.
	const wasParked = useRef(false);
	useEffect(() => {
		const element = dialog.current;
		if (!element) return;
		if (parked) {
			wasParked.current = true;
			element.close();
		} else if (wasParked.current) {
			wasParked.current = false;
			openModal(element, fields.current as { elements: Iterable<Focusable> } | null, destructive);
		}
	}, [parked]);
}

function useOperationDialogFocus(destructive: boolean, running: boolean, failure: SubmissionState["failure"]) {
	const dialog = useRef<HTMLDialogElement>(null);
	const cancel = useRef<HTMLButtonElement>(null);
	const fields = useRef<HTMLFieldSetElement>(null);
	const retry = useRef<HTMLButtonElement>(null);
	const ran = useRef(false);

	// Opened as a modal, so the rest of the window is inert and focus stays inside.
	// Closing gives the keyboard back to what opened it, such as a worktree row, when that is still there. The
	// dialog is already out of the page when this runs, so the browser cannot do it and would leave it nowhere.
	useEffect(() => {
		const element = dialog.current;
		const opener = document.activeElement;
		if (element) openModal(element, fields.current as { elements: Iterable<Focusable> } | null, destructive);
		return () => {
			element?.close();
			if (opener instanceof HTMLElement) returnFocusToOpener(opener, document);
		};
	}, []);

	// Opening moves focus to the first field, past the header, and a run takes it away, because the buttons are disabled meanwhile.
	// A destructive dialog puts it on the button that changes nothing, at the start and after every run.
	useEffect(() => {
		if (destructive && !running) cancel.current?.focus();
	}, [destructive, running]);

	// A run takes the keyboard away, because the fields and buttons are disabled meanwhile. One that failed gives it
	// back to the field to correct, once the fields are enabled again. A destructive dialog has its own rule above.
	useEffect(() => {
		if (running) {
			ran.current = true;
			return;
		}
		const failed = ran.current && failure !== null;
		ran.current = false;
		if (failed && !destructive && fields.current) focusAfterFailure(fields.current.elements as unknown as Iterable<Focusable>, retry.current);
	}, [running, failure, destructive]);

	return { dialog, cancel, fields, retry };
}

/**
 * Puts the keyboard in the first text field of `fields` each time `request`
 * changes, not when the dialog opens. A timer waits out the event behind the
 * change, so a browser that focuses the clicked control after its handlers,
 * as a label or a radio can, does not take the keyboard back.
 */
function useFocusFieldsOn(request: number | undefined, fields: RefObject<HTMLFieldSetElement | null>) {
	// The value the dialog opened with. Requests only ever count up, so it never comes back.
	const opening = useRef(request);
	useEffect(() => {
		if (request === opening.current) return;
		const timer = setTimeout(() => {
			if (fields.current) focusFirstTextField(fields.current.elements as unknown as Iterable<Focusable>);
		}, 0);
		return () => clearTimeout(timer);
	}, [request, fields]);
}

/** The failure and progress under the fields. */
function dialogStatus({ failure, running, failureTitle, failureNote, runningLabel, showElapsed }: Pick<SubmissionState, "failure" | "running"> & Pick<OperationDialogProps, "failureTitle" | "failureNote" | "runningLabel" | "showElapsed">) {
	return (
		<div className="dialog-status">
			{failure && <TimberFailureDetails title={failureTitle} failure={failure} />}
			{failure && failureNote}
			{running && (
				<div className="dialog-progress">
					<div className="progress" role="progressbar" aria-label={runningLabel} />
					<p className="dialog-progress-text" role="status">{runningLabel}</p>
					{/* Beside the status line, not in it, so the time is not read out again every second. */}
					{showElapsed && <Elapsed />}
				</div>
			)}
		</div>
	);
}

/** How long since it showed, counted from that moment on every tick, so a late tick never drifts. */
function Elapsed() {
	const [since] = useState(() => Date.now());
	const [now, setNow] = useState(since);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);
	return <p className="dialog-progress-elapsed">{describeElapsed(now - since)}</p>;
}

interface SubmitButtonProps {
	destructive: boolean;
	retry: RefObject<HTMLButtonElement | null>;
	reserve: string;
	running: boolean;
	canSubmit: boolean;
	run: () => void;
	submitLabel: string;
}

/** The button that runs the command: a submit button, or for a destructive command one that runs only when pressed itself. */
function submitButton({ destructive, retry, reserve, running, canSubmit, run, submitLabel }: SubmitButtonProps) {
	return (
		<button
			ref={destructive ? undefined : retry}
			type={destructive ? "button" : "submit"}
			className={destructive ? "button danger" : "button primary"}
			data-reserve={reserve}
			disabled={running || !canSubmit}
			onClick={destructive ? run : undefined}
		>
			{running ? RUNNING_LABEL : submitLabel}
		</button>
	);
}
