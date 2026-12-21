import { useEffect, useId, useRef, useState } from "react";
import { DEFAULT_PORT_ADDRESS, checkPortAddress, portAddressOf } from "../../shared/port-addresses";
import { afterPortAddressSave, describePortAddressPreview } from "../ports-format";
import { useAppState, useStore } from "../store/react";
import type { DialogRequest } from "../store/state";
import { useDialogDismiss } from "./dialog-dismiss";

export interface PortAddressDialogViewProps {
	/** The repository's name, for the title. */
	name: string;
	/** What the field holds. */
	text: string;
	/** A host port from the list for the preview, or null when it lists none. */
	port: number | null;
	/** Whether a save is waiting on the engine. */
	saving: boolean;
	/** Why the last save did not save, or null. */
	problem: string | null;
	onText: (text: string) => void;
	onSave: () => void;
	onClose: () => void;
}

/** What the address dialog shows for a given state. It holds no state of its own (see `PortAddressDialog` below). */
export function PortAddressDialogView({ name, text, port, saving, problem, onText, onSave, onClose }: PortAddressDialogViewProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	const titleId = useId();
	const previewId = useId();

	useEffect(() => {
		const element = dialog.current;
		if (element && !element.open) element.showModal();
		return () => element?.close();
	}, []);

	const preview = describePortAddressPreview(text, port);
	const dismiss = useDialogDismiss(() => {
		// While a save waits, the dialog stays: its answer closes it or says why.
		if (!saving) onClose();
	}, { kind: "port-address", dialog });
	return (
		<dialog
			ref={dialog}
			className="dialog port-address-dialog"
			aria-labelledby={titleId}
			{...dismiss}
		>
			<form
				className="dialog-form"
				onSubmit={event => {
					event.preventDefault();
					if (preview.ok && !saving) onSave();
				}}
			>
				<header className="dialog-head">
					<h2 id={titleId} className="dialog-title">Address of ports in {name}</h2>
				</header>
				<label className="field">
					<span className="field-label">Address</span>
					<input
						className="field-input"
						type="text"
						value={text}
						placeholder={DEFAULT_PORT_ADDRESS}
						spellCheck={false}
						autoFocus
						aria-describedby={previewId}
						aria-invalid={!preview.ok}
						disabled={saving}
						onChange={event => onText(event.target.value)}
					/>
					<span className="field-hint">Every port of every worktree in this repository opens here, with {"{port}"} filled in. Leave it empty for {DEFAULT_PORT_ADDRESS}. Kept on this machine only.</span>
				</label>
				<p id={previewId} className={preview.ok ? "dialog-note port-address-preview" : "dialog-note port-address-preview port-address-problem"} aria-live="polite">{preview.text}</p>
				{problem && <p className="dialog-note port-address-problem" role="alert">{problem}</p>}
				<footer className="dialog-foot">
					<div className="dialog-buttons">
						<button type="button" className="button quiet" disabled={saving} onClick={onClose}>Cancel</button>
						<button type="submit" className="button primary" disabled={!preview.ok || saving}>{saving ? "Saving" : "Save"}</button>
					</div>
				</footer>
			</form>
		</dialog>
	);
}

/**
 * The address dialog of a repository, from the Ports list (issue 514). The
 * field starts as the saved template; Save checks it again, saves it, or
 * clears it when empty, and closes with a toast. A refusal or a failure
 * stays in the dialog with its reason, and nothing is saved. It closes
 * itself when the repository leaves the list.
 */
export function PortAddressDialog({ request }: { request: Extract<DialogRequest, { kind: "port-address" }> }) {
	const store = useStore();
	const state = useAppState();
	const [text, setText] = useState(() => portAddressOf(state.portAddresses, request.repository) ?? "");
	const [saving, setSaving] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const repository = state.repositories.find(candidate => candidate.path === request.repository);

	useEffect(() => {
		if (!repository && state.loaded) store.closeDialog();
	}, [repository, state.loaded, store]);

	if (!repository) return null;

	const save = () => {
		const checked = checkPortAddress(text);
		if (!checked.ok) return;
		setSaving(true);
		setProblem(null);
		void store.setPortAddress(request.repository, checked.template).then(result => {
			setSaving(false);
			const next = afterPortAddressSave(result, repository.name, checked.template);
			if (next === "close") store.closeDialog();
			else if ("problem" in next) setProblem(next.problem);
			else {
				store.closeDialog();
				store.showToast(next.toast);
			}
		});
	};

	return (
		<PortAddressDialogView
			name={repository.name}
			text={text}
			port={request.port}
			saving={saving}
			problem={problem}
			onText={next => {
				setText(next);
				setProblem(null);
			}}
			onSave={save}
			onClose={() => store.closeDialog()}
		/>
	);
}
