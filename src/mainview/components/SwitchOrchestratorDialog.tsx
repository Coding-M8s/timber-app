import { useEffect, useId, useRef } from "react";
import type { Repository } from "../../shared/model";
import { PICKER_TEXT } from "../orchestrator-pick-format";
import { useStore } from "../store/react";
import { useDialogDismiss } from "./dialog-dismiss";
import { openModal } from "./OperationDialog";
import { ORCHESTRATOR_SWITCH_TEXT, useOrchestratorSwitch } from "./OrchestratorSwitch";

/** "Switch orchestrator" as the list leads to it while an approved plan is under way (issue 1557): the board tile's own panel. */
export function SwitchOrchestratorDialog({ repository }: { repository: Repository }) {
	const store = useStore();
	const dialog = useRef<HTMLDialogElement>(null);
	const titleId = useId();
	const { panel } = useOrchestratorSwitch(repository.path, true);
	const close = () => store.closeDialog();
	const dismiss = useDialogDismiss(close, { kind: "switch-orchestrator", dialog });
	useEffect(() => {
		if (dialog.current) openModal(dialog.current, null, false);
	}, []);
	return (
		<dialog ref={dialog} className="dialog fit" aria-labelledby={titleId} {...dismiss}>
			<div className="dialog-form">
				<header className="dialog-head">
					<h2 id={titleId} className="dialog-title">{ORCHESTRATOR_SWITCH_TEXT.button}</h2>
				</header>
				<div className="dialog-body">{panel}</div>
				<footer className="dialog-foot">
					<div className="dialog-buttons">
						<button type="button" className="button quiet" onClick={close}>{PICKER_TEXT.close}</button>
					</div>
				</footer>
			</div>
		</dialog>
	);
}
