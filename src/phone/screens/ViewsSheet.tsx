import type { MouseEvent } from "react";
import { type PhoneView, viewRows } from "../worktree-views";
import { ActionRows } from "./ActionRows";

/** Every view of the desktop's side panel that the phone has (issue 916), one row each. Choosing one shows it under the tabs. */
export function ViewsSheet({ onChoose, onClose }: { onChoose: (view: PhoneView) => void; onClose: () => void }) {
	const tapped = (event: MouseEvent) => {
		if (event.target === event.currentTarget) onClose();
	};
	return (
		<div className="sheet-backdrop" data-sheet="views" onClick={tapped}>
			<div className="sheet" role="dialog" aria-label="Views">
				<h2 className="sheet-title">Views</h2>
				<div className="sheet-rows">
					<ActionRows rows={viewRows()} busy={false} onChoose={onChoose} />
				</div>
				<button type="button" className="button-second" data-action="cancel" onClick={onClose}>Cancel</button>
			</div>
		</div>
	);
}
