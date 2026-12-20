import { useEffect, useRef } from "react";
import type { CurrentDesktop, Kept } from "./current-desktop";

/**
 * Registers what a hook keeps for the current desktop (src/phone/current-desktop.ts) with its exits, for as long as
 * the hook is mounted. The exits called are always the latest given, so they may close over the latest render. Call
 * it before the page's first connect (`useOpening` in App.tsx), so its effect runs first.
 */
export function useKept(desktop: CurrentDesktop, kept: Kept): void {
	const latest = useRef(kept);
	latest.current = kept;
	useEffect(() => desktop.keep({
		ended: () => latest.current.ended?.(),
		drop: () => latest.current.drop?.(),
		leaveDemo: () => latest.current.leaveDemo?.(),
		forget: reason => latest.current.forget?.(reason),
		pairing: () => latest.current.pairing?.(),
		replaced: () => latest.current.replaced?.(),
	}), [desktop]);
}
