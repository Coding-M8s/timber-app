/**
 * What the phone page needs of the phone itself: keep the pairing secret,
 * notify, and vibrate. The page fills it with browser code now; a native
 * shell can fill it later without touching the screens (see docs/phone.md).
 */
export interface PhonePlatform {
	secret: {
		get(): string | null;
		set(value: string): void;
		clear(): void;
	};
	notify(title: string, body: string): void;
	vibrate(milliseconds: number): void;
}

const SECRET_KEY = "timber-phone-token";

/** The browser's: the secret in localStorage, which can be missing or refuse, as in a private tab. */
export function browserPlatform(): PhonePlatform {
	const storage = (): Storage | null => {
		try {
			return window.localStorage;
		} catch {
			return null;
		}
	};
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
		notify(title, body) {
			if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
			new Notification(title, { body });
		},
		vibrate(milliseconds) {
			navigator.vibrate?.(milliseconds);
		},
	};
}
