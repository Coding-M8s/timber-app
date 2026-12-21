import { useId, useState } from "react";
import { createPortal } from "react-dom";
import type { RetiredHookView } from "../../shared/status-hooks";
import { describeRetiredHookDialog, retiredHookBannerText } from "../retired-hook-format";
import { useAppState, useStore } from "../store/react";
import { useDialogDismiss, useModalOnShow } from "./dialog-dismiss";

/**
 * Across the top of the window while the entries an earlier version added to
 * Gemini CLI's settings file are still there (issue 1061). Remove shows the
 * exact entries before anything is written; Later hides it for this run.
 */
export function RetiredHookBanner() {
	const store = useStore();
	const state = useAppState();
	const [open, setOpen] = useState(false);
	const text = retiredHookBannerText(state.retiredHook, state.retiredHookLater);
	if (text === null || state.retiredHook === null) return null;
	return (
		<div className="update-banner" role="status">
			<div className="update-banner-text">
				<p className="update-banner-line">{text}</p>
			</div>
			<button type="button" className="button quiet" onClick={() => store.retiredHookLater()}>Later</button>
			<button type="button" className="button" onClick={() => setOpen(true)}>Remove…</button>
			{open && <RetiredHookDialog retired={state.retiredHook} onClose={() => setOpen(false)} />}
		</div>
	);
}

/** The dialog over the window: the file and its entries, then Remove, which writes only if the file is still as shown. */
function RetiredHookDialog({ retired, onClose }: { retired: RetiredHookView; onClose: () => void }) {
	const store = useStore();
	const { dialog, cancel } = useModalOnShow();
	const titleId = useId();
	const [running, setRunning] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const model = describeRetiredHookDialog(retired);

	const dismiss = useDialogDismiss(() => {
		if (!running) onClose();
	}, { kind: "retired-hook", dialog });
	const confirm = async () => {
		setRunning(true);
		const result = await store.removeRetiredHook({ token: retired.token });
		setRunning(false);
		if (result.outcome === "done") onClose();
		else setProblem(result.message);
	};
	return createPortal(
		<dialog ref={dialog} className="dialog status-hook-dialog" aria-labelledby={titleId} {...dismiss}>
			<div className="dialog-form">
				<header className="dialog-head">
					<h2 id={titleId} className="dialog-title">{model.title}</h2>
				</header>
				<div className="dialog-body">
					<p className="dialog-note">{model.lead}</p>
					<div className="status-hook-block">
						<p className="dialog-command-label">Entries to take out</p>
						<pre className="dialog-command status-hook-text" aria-label="Entries to take out">{model.entries}</pre>
					</div>
					{problem !== null && <p className="field-error" role="alert">{problem}</p>}
				</div>
				<footer className="dialog-foot">
					<div className="dialog-buttons">
						<button ref={cancel} type="button" className="button quiet" disabled={running} onClick={onClose}>{model.cancel}</button>
						{model.confirm !== null && (
							<button type="button" className="button danger" disabled={running} onClick={() => void confirm()}>{running ? "Removing" : model.confirm}</button>
						)}
					</div>
				</footer>
			</div>
		</dialog>,
		document.body,
	);
}
