import { useEffect, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import type { PhonePermissions } from "../shared/phone/settings";

/**
 * What the desktop lets phones do (issue 817): resolve merge conflicts, edit files (issue 823), add and remove
 * repositories (issue 914), make and change issues (issue 1166), see and wake sleeping sessions (issue 1164), and run Done and Discard (issue 458) and remove containers (issue 1621). Read on each connection and heard when it changes. Null until it is known, or when the desktop cannot say. The bridge refuses a
 * call that is not allowed whatever this says.
 */
export function usePermissions(engine: PhoneEngine | null, connected: boolean): PhonePermissions | null {
	const [permissions, setPermissions] = useState<PhonePermissions | null>(null);
	useEffect(() => {
		if (!connected || engine === null) return;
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
