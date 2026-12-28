import { useRef, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import type { ActionOutcome } from "./action-plan";
import type { ConflictSheet } from "../shared/conflict-sheets";
import { runConflict } from "./conflict-plan";
import type { Status } from "./screens/parts";
import { useBackCloses } from "./use-back-closes";
import { usePermissions } from "./use-permissions";

/** The conflict actions of the Changes tab: whether they are allowed, with the rest the desktop lets phones do, the open sheet, how its last run ended, and the line over the list after one worked. */
export function useConflicts(engine: PhoneEngine, status: Status, onChanged: () => void) {
	const permissions = usePermissions(engine, status === "connected" || status === "demo");
	const [sheet, setSheet] = useState<ConflictSheet | null>(null);
	const [running, setRunning] = useState(false);
	const [outcome, setOutcome] = useState<ActionOutcome | null>(null);
	const [note, setNote] = useState<string | null>(null);
	const busy = useRef(false);

	const close = () => {
		setSheet(null);
		setOutcome(null);
	};
	useBackCloses(sheet !== null, () => {
		if (busy.current) return false;
		close();
		return true;
	});
	const open = (next: ConflictSheet) => {
		setNote(null);
		setOutcome(null);
		setSheet(next);
	};
	const run = async () => {
		if (sheet === null || busy.current) return;
		busy.current = true;
		setRunning(true);
		setOutcome(null);
		const told = await runConflict(engine, sheet);
		busy.current = false;
		setRunning(false);
		if (told.done) {
			close();
			setNote(told.note);
		} else setOutcome(told.outcome);
		// Whatever happened, the list and the branch are read again: an action with no answer may still have run.
		onChanged();
	};
	return { allowed: permissions?.conflicts ?? null, permissions, sheet, running, outcome, note, open, close, run: () => void run() };
}
