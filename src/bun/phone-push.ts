import { hostname } from "node:os";
import type { PhonePushPayload } from "../shared/phone/push";
import { defaultStateSounds } from "../shared/sound-setting";
import type { AlertSettings, StatusNotice } from "../shared/status-notices";
import type { PhonePairing } from "./phone-pairing";
import { sendPush } from "./web-push";

/**
 * Pushes to paired phones (issue 460, see docs/phone.md): the same moments a
 * desktop notification is made for, sent to every phone that turned
 * notifications on in its own page. It imports nothing of Electrobun, takes
 * `fetch` and the clock as arguments, and never writes an endpoint anywhere:
 * an endpoint is a capability.
 */

/**
 * The alert settings the phones' own runner uses: only Needs you, only while Let phones connect and Notify phones
 * are both on, and never a sound.
 */
export function phoneAlertSettings(pairing: Pick<PhonePairing, "enabled" | "notify">): AlertSettings {
	return { notify: pairing.enabled() && pairing.notify(), notifyStates: ["needs-you"], sounds: defaultStateSounds() };
}

export interface PhonePushOptions {
	pairing: Pick<PhonePairing, "enabled" | "notify" | "vapidKeys" | "pushTargets" | "setPush">;
	fetch: typeof fetch;
	now: () => number;
	/** Where a failed send is told, once per send, with no endpoint in it. */
	warn: (text: string) => void;
	/** A phone's subscription was dropped, so the window's list of phones should be read again. */
	onChange?: () => void;
	/** The name a test notification says works. The computer's name by default. */
	desktopName?: string;
}

export interface PhonePusher {
	/** Push every phone with a subscription about this notice. Does nothing unless both switches are on. Never throws. */
	notify(notice: StatusNotice): Promise<void>;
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

	return {
		async notify(notice) {
			if (!pairing.enabled() || !pairing.notify()) return;
			const payload: PhonePushPayload = { v: 1, title: notice.title, body: notice.body, session: notice.session };
			await Promise.all(pairing.pushTargets().map(async ({ id, subscription }) => {
				const outcome = await sendTo(id, subscription, payload, notice.session);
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
