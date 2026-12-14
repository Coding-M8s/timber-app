import type { ActionRow } from "../action-plan";
import { Chevron } from "./parts";

/** Rows that start an action (issue 807), each at least 44px, off with the reason under its name when it cannot run. */
export function ActionRows<Id extends string>({ rows, busy, onChoose }: { rows: readonly ActionRow<Id>[]; busy: boolean; onChoose: (id: Id) => void }) {
	return rows.map(row => (
		<button key={row.id} type="button" className="row action-row" data-action-row={row.id} disabled={busy || row.blocker !== null} onClick={() => onChoose(row.id)}>
			<span className="row-text">
				<span className="row-name">{row.label}</span>
				{row.blocker !== null && <span className="row-detail">{row.blocker}</span>}
			</span>
			<Chevron />
		</button>
	));
}
