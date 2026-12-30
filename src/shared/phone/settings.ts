/** The moments a phone can be pushed for (issue 825): an agent needs the person, an agent finished, or a terminal rang its bell. */
export const PHONE_TRIGGERS = ["needs-you", "done", "bell"] as const;
export type PhoneTrigger = typeof PHONE_TRIGGERS[number];

/**
 * What a paired phone may do only once Settings, Phone allows it: resolve merge conflicts, with Continue and Abort
 * (issue 817), edit and save files (issue 823), browse the home folder's folders to add and remove repositories
 * (issue 914), make issues, comment on them, and assign them (issue 1166),
 * run Done on a worktree and Discard on changed files (issue 458), and start, stop, continue, forget, and approve a
 * landing (issue 1549). That last one alone is on for a phone.json that does not name it.
 */
export const PHONE_PERMISSIONS = ["conflicts", "edit", "repositories", "issues", "removal", "landings"] as const;
export type PhonePermission = typeof PHONE_PERMISSIONS[number];

/** Each permission, and whether it is allowed. */
export type PhonePermissions = Record<PhonePermission, boolean>;

/** Why a call that needs a permission is refused while it is off, which the page shows too. */
export const PERMISSION_REFUSED: Record<PhonePermission, string> = {
	conflicts: "Resolving merge conflicts from phones is off. Turn it on in Settings, Phone, on the desktop.",
	edit: "Editing files from phones is off. Turn it on in Settings, Phone, on the desktop.",
	repositories: "Adding and removing repositories from phones is off. Turn it on in Settings, Phone, on the desktop.",
	issues: "Making issues, commenting on them, and assigning them from phones is off. Turn it on in Settings, Phone, on the desktop.",
	removal: "Running Done and Discard from phones is off. Turn it on in Settings, Phone, on the desktop.",
	landings: "Starting and approving mass-merges from phones is off. Turn it on in Settings, Phone, on the desktop.",
};

/** What the desktop says about its phone bridge, for Settings, Phone. */
export interface PhoneBridgeStatus {
	enabled: boolean;
	running: boolean;
	/** "host:port" of the Wi-Fi address while running, or null when the bridge is reached only through Tailscale. */
	address: string | null;
	/** Why the bridge is not running although it is on, in plain words. */
	problem: string | null;
	/** The desktop key's fingerprint, to compare with the phone's. */
	fingerprint: string | null;
	/** "name:port" of the https address through Tailscale while it listens, or null. */
	secureAddress: string | null;
	/** Why there is no https address although Tailscale is on, in plain words. A note, not an error: the Wi-Fi address still works. */
	secureProblem: string | null;
	/** Whether phones are pushed when an agent needs the person (issue 460). */
	notify: boolean;
	/** Whether phones are pushed when an agent finishes (issue 825). */
	notifyDone: boolean;
	/** Whether phones are pushed when a terminal rings its bell (issue 825). */
	notifyBell: boolean;
	/** What phones may do beyond the rest (issue 817). Each is on until turned off (issue 1223), `landings` also in a phone.json from before it (issue 1549). */
	permissions: PhonePermissions;
}

/** The one-time pairing link, shown as a QR code. */
export interface PhoneOffer {
	/** The link the QR code holds: https through Tailscale when it listens, else the Wi-Fi one. */
	link: string;
	/** The same offer's http link on the Wi-Fi, or null when the bridge has no Wi-Fi address. */
	wifiLink: string | null;
	/** Milliseconds since the epoch. */
	expiresAt: number;
}

/** A phone that asks to be allowed (issue 1224), while the desktop's Connect a phone dialog is open. */
export interface PhoneAsk {
	/** Random, and gone for good once the ask is answered or ends. */
	id: string;
	/** What kind of phone it says it is: "iPhone", "Android phone", and so on. */
	name: string;
	/** Six digits the phone shows too. */
	check: string;
}

/** The phones asking now, the oldest first. `spent` once no more may ask until New code. */
export interface PhoneAsks {
	asks: PhoneAsk[];
	spent: boolean;
}

/** How far this computer is with "Use it away from home" (issue 1224), from what Tailscale says. */
export interface PhoneAway {
	installed: boolean;
	/** Tailscale runs and is signed in. */
	signedIn: boolean;
	/** The tailnet offers HTTPS certificates for this computer's name. */
	certificates: boolean;
	/** A phone of the tailnet is online now. */
	phoneOnline: boolean;
}

/** A phone that paired with this desktop. */
export interface PairedPhone {
	id: string;
	name: string;
	connected: boolean;
	/** Milliseconds since the epoch, null when it never connected again. */
	lastSeen: number | null;
	/** Whether the desktop holds a push subscription for it. */
	push: boolean;
	/** The name of the phone it was added from as a home-screen app (issue 860). Absent, or null, when it paired by the desktop's code. */
	addedFrom?: string | null;
}
