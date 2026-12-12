import { useCallback, useEffect, useState } from "react";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import type { PhonePlatform } from "./platform";
import { type PushSync, disablePush, enablePush, syncPush, toggleAction, toggled } from "./push-sync";
import { type PushView, pushRow } from "./push-state";

/**
 * The "Notify this phone" row's state (issue 460): read on every connect
 * (syncPush), turned on inside the tap, and off through the desktop first.
 * The row is only in the Settings screen (issue 808). The demo has none, so it answers null.
 */
export function usePush(platform: PhonePlatform, engine: () => PhoneEngine | null, connected: boolean, demo: boolean): PushView | null {
	const [known, setKnown] = useState<PushSync>({ state: null, held: false });
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		const current = engine();
		if (!connected || demo || current === null) return setKnown({ state: null, held: false });
		let live = true;
		void syncPush(current, platform.push).then(next => live && setKnown(next));
		return () => void (live = false);
	}, [connected, demo, platform]);

	const onToggle = useCallback(() => {
		const current = engine();
		const action = toggleAction(known, busy);
		if (current === null || action === null) return;
		const { turningOn, key } = action;
		// Turning on is asked here, synchronously in the tap: nothing may be awaited before the permission.
		const run = turningOn ? enablePush(current, platform.push, key) : disablePush(current, platform.push);
		setBusy(true);
		setError(null);
		run.then(
			() => setKnown(before => toggled(before, turningOn)),
			(failure: unknown) => setError(messageOf(failure)),
		).finally(() => setBusy(false));
	}, [busy, known, platform]);

	if (demo) return null;
	const row = pushRow(platform.push.availability(), known.state, known.held);
	return { row, busy, error, onToggle };
}
