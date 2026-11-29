/**
 * What the phone page needs of the phone itself: keep the saved desktop (its keys and token, as JSON)
 * and the theme chosen with the sun button, notify, and vibrate. The page
 * fills it with browser code now; a native shell can fill it later without
 * touching the screens (see docs/phone.md).
 */
export interface PhonePlatform {
	secret: {
		get(): string | null;
		set(value: string): void;
		clear(): void;
	};
	/** The sun button's choice, as `src/phone/appearance.ts` writes it, or null when none is kept. */
	appearance: {
		get(): string | null;
		set(value: string): void;
	};
	notify(title: string, body: string): void;
	vibrate(milliseconds: number): void;
}

const SECRET_KEY = "timber-phone-desktop";
/** Before secure pairing the page kept the pairing token here. It is removed on load. */
const OLD_SECRET_KEY = "timber-phone-token";
const APPEARANCE_KEY = "timber-phone-appearance";

/** The browser's: the secret in localStorage, which can be missing or refuse, as in a private tab. */
export function browserPlatform(): PhonePlatform {
	const storage = (): Storage | null => {
		try {
			return window.localStorage;
		} catch {
			return null;
		}
	};
	try {
		storage()?.removeItem(OLD_SECRET_KEY);
	} catch {
		// Nothing was kept.
	}
	return {
		secret: {
			get() {
				try {
					return storage()?.getItem(SECRET_KEY) ?? null;
				} catch {
					return null;
				}
			},
			set(value) {
				try {
					storage()?.setItem(SECRET_KEY, value);
				} catch {
					// Kept for this visit only.
				}
			},
			clear() {
				try {
					storage()?.removeItem(SECRET_KEY);
				} catch {
					// Nothing was kept.
				}
			},
		},
		appearance: {
			get() {
				try {
					return storage()?.getItem(APPEARANCE_KEY) ?? null;
				} catch {
					return null;
				}
			},
			set(value) {
				try {
					storage()?.setItem(APPEARANCE_KEY, value);
				} catch {
					// Kept for this visit only.
				}
			},
		},
		notify(title, body) {
			if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
			new Notification(title, { body });
		},
		vibrate(milliseconds) {
			navigator.vibrate?.(milliseconds);
		},
	};
}
