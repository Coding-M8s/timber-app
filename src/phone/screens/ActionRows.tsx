import type { ReactNode } from "react";
import type { ActionRow } from "../action-plan";
import { Chevron } from "./parts";

/**
 * Rows that start an action (issue 807), each at least 44px, off with the reason under its name when it cannot run.
 * `icon` draws a mark before a row's name, as the start sheet's rows have (issue 950).
 */
export function ActionRows<Row extends ActionRow<string>>({ rows, busy, onChoose, icon }: { rows: readonly Row[]; busy: boolean; onChoose: (id: Row["id"]) => void; icon?: (row: Row) => ReactNode }) {
	return rows.map(row => (
		<button key={row.id} type="button" className="row action-row" data-action-row={row.id} disabled={busy || row.blocker !== null} onClick={() => onChoose(row.id)}>
			{icon?.(row)}
			<span className="row-text">
				<span className="row-name">{row.label}</span>
				{row.blocker !== null && <span className="row-detail">{row.blocker}</span>}
			</span>
			<Chevron />
		</button>
	));
}
