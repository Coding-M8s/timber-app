/**
 * Carries out what the alert policy decided, in the main process: a
 * notification shown or withdrawn, and the sound chosen for its status. A
 * session a phone shows gets neither (issue 1342, see docs/phone.md).
 */
import type { AlertAction, AlertStanding } from "../shared/status-notices";
import type { DesktopNotices } from "./desktop-notices";
import type { SoundPlayer } from "./sounds";

export function carryAlert(action: AlertAction, notices: Pick<DesktopNotices, "show" | "withdraw">, sounds: Pick<SoundPlayer, "play">): void {
	if (action.kind === "withdraw") {
		notices.withdraw(action.session);
		return;
	}
	if (action.kind === "show") notices.show(action.notice, { withSound: action.sound !== null });
	// The player keeps its rules for every status: one sound at a time, and none longer than its limit.
	// An automatic sound whose own file is gone plays the chime instead. The outcome is not logged: it may name the file.
	if (action.sound !== null) void sounds.play(action.sound, { fallBackToChime: true });
}

export interface DeskAlertOptions {
	notices: Pick<DesktopNotices, "show" | "withdraw">;
	sounds: Pick<SoundPlayer, "play">;
	/** Whether a phone shows the session now, or null when none follows it, so there is nothing to wait for. */
	shownOnPhone(session: string): Promise<boolean> | null;
	/** Taken as the question goes out, and asked once it is answered (see `AlertStanding`). */
	standing(session: string): AlertStanding;
}

/** The question to the phones, or null when there is none to wait for. One that fails is a no, so no alert is lost to it. */
function askPhones(options: DeskAlertOptions, session: string): Promise<boolean> | null {
	try {
		return options.shownOnPhone(session)?.catch(() => false) ?? null;
	} catch {
		return null;
	}
}

/**
 * The desktop's `act` for its alert runner. An alert for a session a phone follows waits for the phones' answer, and
 * goes out only if none shows the session and its status still stands. A newer action for the session takes its place.
 * Every other alert goes out at once.
 */
export function createDeskAlerts(options: DeskAlertOptions): (action: AlertAction) => void {
	const { notices, sounds } = options;
	/** The question each session's held alert waits for. */
	const asked = new Map<string, Promise<boolean>>();
	return action => {
		const session = action.kind === "show" ? action.notice.session : action.session;
		asked.delete(session);
		const answer = action.kind === "withdraw" ? null : askPhones(options, session);
		if (action.kind === "withdraw" || answer === null) return carryAlert(action, notices, sounds);
		// The policy takes nothing back before a newer notification, so the one on screen goes now rather than stay stale.
		if (action.kind === "show") notices.withdraw(session);
		const standing = options.standing(session);
		asked.set(session, answer);
		void answer.then(shown => {
			if (asked.get(session) !== answer) return;
			asked.delete(session);
			if (!shown && standing(action.kind)) carryAlert(action, notices, sounds);
		});
	};
}
