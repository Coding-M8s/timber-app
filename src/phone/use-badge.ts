import { useEffect, useRef } from "react";
import type { TerminalSession } from "../shared/terminal";
import { badgeAction } from "./badge-state";
import type { PhonePlatform } from "./platform";
import type { PushView } from "./push-state";

/**
 * Keeps the app icon's badge at the sessions that need the person (issue 828): written on every change of the sessions,
 * even to the same number, and again when the worker says a push set it, so the page's live count wins over a late push.
 * It writes only once the sessions were read since this connect: the list held while not connected, the empty first
 * one or the old one before a lost connection, is never written. A lost connection leaves the badge as it is.
 */
export function useBadge(platform: PhonePlatform, push: PushView | null, sessions: readonly TerminalSession[], connected: boolean, demo: boolean): void {
	const away = useRef(sessions);
	if (!connected) away.current = sessions;
	const action = badgeAction({ connected, demo, read: sessions !== away.current, row: push === null ? null : push.row, sessions });
	const count = action.kind === "set" ? action.count : null;
	useEffect(() => {
		if (count === null) return;
		platform.badge.set(count);
		return platform.badge.onPushed(() => platform.badge.set(count));
	}, [platform, count, sessions]);
}
