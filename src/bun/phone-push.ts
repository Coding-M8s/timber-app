import { hostname } from "node:os";
import type { PhonePushPayload } from "../shared/phone/push";
import { defaultStateSounds } from "../shared/sound-setting";
import { alertStatus } from "../shared/session-status";
import { type AlertSettings, type AlertState, NOTICE_INTERVAL_MILLISECONDS, type StatusNotice, describeBell } from "../shared/status-notices";
import type { TerminalChange, TerminalSession } from "../shared/terminal";
import { type PhonePairing, type PhoneSwitches, phonesNotified } from "./phone-pairing";
import { sendPush } from "./web-push";

/**
 * Pushes to paired phones (issue 460, see docs/phone.md): the same moments a
 * desktop notification is made for, sent to every phone that turned
 * notifications on in its own page. It imports nothing of Electrobun, takes
 * `fetch` and the clock as arguments, and never writes an endpoint anywhere:
 * an endpoint is a capability.
 */

/**
 * The alert settings the phones' own runner uses: Needs you and Done, each by its own switch, and only while Let
 * phones connect is on and at least one of them is. Never a sound. A bell is not a status and has its own limiter.
 */
export function phoneAlertSettings(pairing: Pick<PhoneSwitches, "enabled" | "notify" | "notifyDone">): AlertSettings {
	const notifyStates: AlertState[] = [];
	if (pairing.notify()) notifyStates.push("needs-you");
	if (pairing.notifyDone()) notifyStates.push("done");
	return { notify: pairing.enabled() && notifyStates.length > 0, notifyStates, sounds: defaultStateSounds() };
}

/**
 * The change as the phones' runner should hear it: while the session's shown status is Done, without the root
 * status's message, which can hold the program's own output, so a Done push says only "Done" (issue 825). Any other
 * change is returned as it came, and the change is never altered: the desktop's alerts hear the original.
 */
export function withoutDoneMessage(change: TerminalChange): TerminalChange {
	const session = change.session;
	if (session === null || session.status === null || session.status.message === null) return change;
	if (alertStatus(session).status.kind !== "done") return change;
	return { ...change, session: { ...session, status: { ...session.status, message: null } } };
}

export interface BellLimiter {
	/**
	 * A session's terminal rang its bell. The notice to push, or null when bells are not wanted (`wanted` false, which
	 * records nothing) or when this session's last bell was less than the interval ago: such a bell is dropped, not delayed.
	 */
	rang(session: Pick<TerminalSession, "id" | "name" | "path">, wanted: boolean, now: number): StatusNotice | null;
	/** A session changed. One that is gone is forgotten. */
	changed(change: TerminalChange): void;
}

/** At most one bell per session in `interval` milliseconds (issue 825). The notice holds only the session's name and its worktree's folder, never terminal output. */
export function createBellLimiter(interval: number = NOTICE_INTERVAL_MILLISECONDS): BellLimiter {
	const last = new Map<string, number>();
	return {
		rang(session, wanted, now) {
			if (!wanted) return null;
			const before = last.get(session.id);
			if (before !== undefined && now - before < interval) return null;
			last.set(session.id, now);
			return describeBell(session);
		},
		changed(change) {
			if (change.session === null) last.delete(change.id);
		},
	};
}

export interface PhonePushOptions {
	pairing: Pick<PhonePairing, "vapidKeys" | "pushTargets" | "setPush"> & PhoneSwitches;
	fetch: typeof fetch;
	now: () => number;
	/** Where a failed send is told, once per send, with no endpoint in it. */
	warn: (text: string) => void;
	/** A phone's subscription was dropped, so the window's list of phones should be read again. */
	onChange?: () => void;
	/**
	 * Whether this phone shows the session now, asked at push time (issue 826). A phone that does is not pushed. A
	 * rejection pushes anyway, so a push is never lost to a question.
	 */
	shows?: (deviceId: string, session: string) => Promise<boolean>;
	/** The name a test notification says works. The computer's name by default. */
	desktopName?: string;
}

export interface PhonePusher {
	/**
	 * Push every phone with a subscription about this notice. Does nothing unless Let phones connect and a Notify
	 * phones setting are on, and a bell also needs its own switch. A bell is sent as one, with its own topic. Never throws.
	 */
	notify(notice: StatusNotice, kind?: "bell"): Promise<void>;
	/** Push one phone a test, whether or not Notify phones is on. Throws, in plain words, why it did not arrive. */
	test(id: string): Promise<void>;
}

export function createPhonePush(options: PhonePushOptions): PhonePusher {
	const { pairing, now, warn, onChange } = options;
	const desktopName = (options.desktopName ?? hostname()).slice(0, 32);

	/**
	 * Send one payload to one phone. A subscription the push service no longer knows (404, 410) is dropped. A 403 is
	 * not: Apple and Google answer it for a token they will not take, as with a wrong clock on this computer, and a key
	 * that does not match heals when the phone's page compares keys on its next connect and subscribes again.
	 */
	async function sendTo(id: string, subscription: Parameters<typeof sendPush>[0]["subscription"], payload: PhonePushPayload, topic: string) {
		const outcome = await sendPush({ subscription, payload, keys: pairing.vapidKeys(), topic, now: now(), fetch: options.fetch });
		if (outcome === "gone") {
			try {
				pairing.setPush(id, null);
			} catch (error) {
				warn(`Timber could not drop a phone's notifications: ${error instanceof Error ? error.message : String(error)}`);
			}
			onChange?.();
		}
		return outcome;
	}

	/** Whether the phone shows the session. A question that fails is a no, so the phone is pushed. */
	async function showsSession(id: string, session: string): Promise<boolean> {
		if (options.shows === undefined) return false;
		try {
			return await options.shows(id, session);
		} catch {
			return false;
		}
	}

	return {
		async notify(notice, kind) {
			const wanted = () => phonesNotified(pairing) && (kind !== "bell" || pairing.notifyBell());
			if (!wanted()) return;
			const payload: PhonePushPayload = { v: 1, title: notice.title, body: notice.body, session: notice.session, ...kind === undefined ? {} : { kind } };
			// A bell has its own topic, so it never replaces a Needs you push for the same session that the phone has not shown yet.
			const topic = kind === "bell" ? `${notice.session}:bell` : notice.session;
			await Promise.all(pairing.pushTargets().map(async ({ id }) => {
				if (await showsSession(id, notice.session)) return;
				// The answer may have taken a while: the phone may have been removed or turned off meanwhile.
				if (!wanted()) return;
				const subscription = pairing.pushTargets().find(each => each.id === id)?.subscription;
				if (subscription === undefined) return;
				const outcome = await sendTo(id, subscription, payload, topic);
				if (typeof outcome === "object") warn(`Timber could not push a phone: ${outcome.failed}`);
				else if (outcome === "refused") warn("A phone's push service refused this desktop's token (403).");
			}));
		},
		async test(id) {
			if (!pairing.enabled()) throw new Error("Let phones connect is off.");
			const target = pairing.pushTargets().find(each => each.id === id);
			if (target === undefined) throw new Error("This phone has not turned on notifications.");
			const payload: PhonePushPayload = { v: 1, title: "Timber", body: `Notifications from ${desktopName} work.`, session: null };
			const outcome = await sendTo(id, target.subscription, payload, "test");
			if (outcome === "gone") throw new Error("The phone's notifications were turned off there, so it has to turn them on again.");
			if (outcome === "refused") throw new Error("The push service refused this desktop's token (403). Check this computer's clock, then turn notifications off and on again in the phone's Timber page.");
			if (typeof outcome === "object") throw new Error(outcome.failed);
		},
	};
}
