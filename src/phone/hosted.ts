import { parseSavedDesktop, serializeSavedDesktop } from "../shared/phone/saved-desktop";
import type { PhonePlatform } from "./platform";
import type { SecretSlot } from "./secret-slot";

/**
 * The page as another computer's Timber shows it, in a web view of its window (issue 1649, decision 0006). That app
 * has the pairing and hands it over as the page loads (src/bun/computer-views.ts), so the page holds it in memory and
 * keeps nothing of it.
 */

declare global {
	interface Window {
		/** Takes the pairing from the app whose window shows this page. */
		timberHost?: (record: unknown) => void;
	}
}

function memorySlot(value: string): SecretSlot {
	let held: string | null = value;
	return {
		get: () => held,
		set(next) {
			held = next;
			return true;
		},
		clear: () => void (held = null),
		readable: () => true,
	};
}

/** The platform with this pairing in memory, or null when the record is not one. */
export function hostedPlatform(platform: PhonePlatform, record: unknown): PhonePlatform | null {
	const saved = parseSavedDesktop(JSON.stringify(record ?? null));
	return saved === null ? null : { ...platform, secret: memorySlot(serializeSavedDesktop(saved)), hosted: true };
}

/** Let the app hand over the pairing, once: a second one would draw the page again and drop its live connection. */
export function takeHosted(page: Pick<Window, "timberHost">, platform: PhonePlatform, show: (hosted: PhonePlatform) => void): void {
	let taken = false;
	page.timberHost = record => {
		const hosted = taken ? null : hostedPlatform(platform, record);
		if (hosted === null) return;
		taken = true;
		show(hosted);
	};
}
