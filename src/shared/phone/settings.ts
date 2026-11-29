/** What the desktop says about its phone bridge, for Settings, Phone. */
export interface PhoneBridgeStatus {
	enabled: boolean;
	running: boolean;
	/** "host:port" while running. */
	address: string | null;
	/** Why the bridge is not running although it is on, in plain words. */
	problem: string | null;
	/** The desktop key's fingerprint, to compare with the phone's. */
	fingerprint: string | null;
}

/** The one-time pairing link, shown as a QR code. */
export interface PhoneOffer {
	link: string;
	/** Milliseconds since the epoch. */
	expiresAt: number;
}

/** A phone that paired with this desktop. */
export interface PairedPhone {
	id: string;
	name: string;
	connected: boolean;
	/** Milliseconds since the epoch, null when it never connected again. */
	lastSeen: number | null;
}
