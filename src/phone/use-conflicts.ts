import { useEffect, useRef, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import type { PhonePermissions } from "../shared/phone/settings";
import type { ActionOutcome } from "./action-plan";
import { type ConflictSheet, runConflict } from "./conflict-plan";
import type { Status } from "./screens/parts";
import { useBackCloses } from "./use-back-closes";

/**
 * What the desktop lets phones do (issue 817), read on each connection and heard when it changes. Null until it is
 * known, or when the desktop cannot say. The bridge refuses a call that is not allowed whatever this says.
 */
function usePermissions(engine: PhoneEngine, connected: boolean): PhonePermissions | null {
	const [permissions, setPermissions] = useState<PhonePermissions | null>(null);
	useEffect(() => {
		if (!connected) return;
		let live = true;
		// A change heard before the read's answer is the newer of the two.
		let told = false;
		const stop = engine.onPermissionsChanged(next => {
			told = true;
			setPermissions(next);
		});
		engine.readPermissions().then(next => live && !told && setPermissions(next), () => undefined);
		return () => {
			live = false;
			stop();
		};
	}, [engine, connected]);
	return permissions;
}

/** The conflict actions of the Changes tab: whether they are allowed, the open sheet, how its last run ended, and the line over the list after one worked. */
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
	return { allowed: permissions?.conflicts ?? null, sheet, running, outcome, note, open, close, run: () => void run() };
}
