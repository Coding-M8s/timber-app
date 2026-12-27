import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { LimitsPanel } from "../../mainview/components/LimitsPanel";
import type { PlanAccount } from "../../shared/plan-limits-shown";
import type { PlanLimitsColors } from "../../shared/plan-limits-colors";
import type { Theme } from "../../shared/theme";
import { statusHint } from "../plan-limits";
import { type PhoneUsageResets, awaitsNewNumbers } from "../usage-resets";

/** How often "Read 2 min ago" is said again while the sheet is open. */
const TICK_MILLISECONDS = 15_000;

function useNow(): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), TICK_MILLISECONDS);
		return () => clearInterval(timer);
	}, []);
	return now;
}

export interface PlanLimitsSheetProps {
	accounts: readonly PlanAccount[];
	colors: PlanLimitsColors;
	theme: Theme;
	/** Whether the numbers still come from the desktop, or are the last it sent. */
	connected: boolean;
	/** Refresh and the limit resets asked from this phone (issue 1357). */
	resets: PhoneUsageResets;
	onClose: () => void;
}

/**
 * Every plan limit, as the desktop's readout shows them (issue 1193): the window's own panel as a sheet, with its
 * Refresh and its resets (issue 1357).
 */
export function PlanLimitsSheet({ accounts, colors, theme, connected, resets, onClose }: PlanLimitsSheetProps) {
	const states = useSyncExternalStore(resets.subscribe, resets.snapshot, resets.snapshot);
	const reading = useSyncExternalStore(resets.subscribe, resets.reading, resets.reading);
	const now = useNow();
	const sheet = useRef<HTMLDivElement>(null);
	useEffect(() => sheet.current?.focus({ preventScroll: true }), []);
	return (
		<div className="sheet-backdrop plan-limits-backdrop" data-sheet="plan-limits" onClick={event => event.target === event.currentTarget && onClose()}>
			<LimitsPanel
				accounts={accounts}
				colors={colors}
				theme={theme}
				now={now}
				reading={reading !== null}
				refreshing={reading?.name ?? null}
				resets={states}
				onRefresh={name => void resets.refresh(name)}
				onUseReset={(name, readAt) => void resets.use(name, readAt)}
				phone={{ ref: sheet, connected, onClose, hint: statusHint, held: (name, readAt) => awaitsNewNumbers(states[name], readAt) }}
			/>
		</div>
	);
}
