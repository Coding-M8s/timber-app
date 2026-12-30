import { isApple, isOwnApp, isStandalone } from "./own-app";
import { b64url, fromB64url } from "../shared/phone/secure-channel";
import type { PushSubscriptionData } from "../shared/phone/push";
import { type BrowserClipboard, browserClipboard } from "./clipboard";
import type { DraftStorage } from "./file-drafts";
import type { ReportStore } from "./report-queue";
import type { KeptTyping } from "./kept-typing";
import type { Recording, RecordingListener } from "./desktop-dictation";
import { afterTimeout } from "../shared/speech-service";
import { dictationAvailable } from "./dictation";
import { type DictationLog, createDictationLog } from "./dictation-log";
import { canRecord, startRecording } from "./recorder";
import { type DictationListener, type PageRecognizer, type Recognition, createRecognizerTurns } from "./recognizer-turns";
import { type BrowserBadge, browserBadge } from "./badge";
import type { SpotKeeper } from "./places";
import { PUSH_BLOCKED, type PushAvailability, closeNotices, pushAvailabilityOf, takesClears } from "./push-state";
import { type SecretSlot, secretSlot } from "./secret-slot";

/** A value the phone keeps for itself, as text. */
export interface TextSizeStore {
	get(): string | null;
	set(value: string): void;
}

/**
 * What the phone page needs of the phone itself: keep the saved desktop (its keys and token, as JSON)
 * and the theme chosen with the sun button, notify, and vibrate. The page
 * fills it with browser code now; a native shell can fill it later without
 * touching the screens (see docs/phone.md).
 */
export interface PhonePlatform {
	secret: SecretSlot;
	/** The desktop being paired, kept apart until it connects, so a pairing that fails never costs the one in `secret`. */
	pending: SecretSlot;
	/** Why this phone last gave up its desktop (removed, or disconnected here), for Welcome on a later opening. */
	left: SecretSlot;
	/** Adding Timber to the home screen of an iPhone or iPad (issue 860). */
	homeScreen: BrowserHomeScreen;
	/** The sun button's choice, as `src/phone/appearance.ts` writes it, or null when none is kept. */
	appearance: {
		get(): string | null;
		set(value: string): void;
	};
	/** How the Workspace list draws tags and header colors, as `src/shared/worktree-colors.ts` writes it, or null when none is kept (issue 912). Never sent to the desktop. */
	worktreeColors: {
		get(): string | null;
		set(value: string): void;
	};
	/** This phone's Orchestration switch, as `src/phone/orchestration.ts` writes it, or null when none is kept (issue 1093). */
	orchestration: {
		get(): string | null;
		set(value: string): void;
		clear(): void;
	};
	/** This phone's choice of List or Cards on Landing, as `src/phone/landing.ts` reads it, or null when none is kept (issue 1549). */
	landingView: {
		get(): string | null;
		set(value: string): void;
		clear(): void;
	};
	/** The Terminal screen's text size, as `src/phone/text-size.ts` writes it, or null when none is kept (issue 811). */
	textSize: TextSizeStore;
	/** The Terminal screen's key row as the person arranged it, as `src/phone/key-row.ts` writes it, or null when none is kept (issue 1158). */
	keyRow: TextSizeStore;
	/** "Tap to move the cursor", as `src/phone/terminal-switches.ts` writes it, or null when none is kept (issue 1161). */
	tapCursor: TextSizeStore;
	/** Whether an agent's question shows its choices as buttons, as `src/phone/terminal-switches.ts` reads it, or null when none is kept (issue 1163). */
	answers: TextSizeStore;
	/** "Settings on every screen" (issue 1192). */
	settingsEverywhere: TextSizeStore;
	/** "Plan limits on every screen" (issue 1193). */
	planLimitsButton: TextSizeStore;
	/** The ids of limit resets that got no answer yet, so pressing again never uses a second one (issue 1357). */
	resetAttempts: TextSizeStore;
	/** "Keep what you type while not connected" (issue 1165), written as the switches above, and the words kept, as `src/phone/kept-typing.ts` writes them. */
	keepTyping: TextSizeStore;
	keptTyping: DraftStorage;
	/** The repositories folded in the Workspace list, as `src/phone/folded.ts` writes them, or null when none is kept. */
	folded: {
		get(): string | null;
		set(value: string): void;
		clear(): void;
	};
	/** The approved plans collapsed to one line (issue 1513), as `src/shared/collapsed-plans.ts` reads them, or null when none is kept. */
	collapsedPlans: {
		get(): string | null;
		set(value: string): void;
		clear(): void;
	};
	/** The files opened lately in each worktree, as `src/shared/recent-files.ts` writes them, or null when none is kept (issue 915). */
	recentFiles: {
		get(): string | null;
		set(value: string): void;
		clear(): void;
	};
	/** Where the person left off, as `src/phone/places.ts` writes it, or null when nothing is kept (issue 911). */
	places: {
		get(): string | null;
		set(value: string): void;
		clear(): void;
	};
	/** Whether "Report a problem" is on every screen (issue 1188), as `src/phone/terminal-switches.ts` writes a switch, or null when none is kept. */
	reportButton: TextSizeStore;
	/** The problem reports waiting to be sent (issue 1188), as `src/phone/report-queue.ts` writes them. */
	reports: ReportStore;
	/** The connection log, as `src/phone/connection-log.ts` writes it, or null when none is kept (issue 824). It outlives the desktop it is about: why this phone was refused is read after the page forgot the desktop. */
	connectionLog: {
		get(): string | null;
		set(value: string): void;
	};
	/** Edits of files not saved yet (issue 823), as `src/phone/file-drafts.ts` writes them. */
	drafts: DraftStorage;
	/** Notes and answers of a review not saved yet (issue 1520), as `src/phone/review-state.ts` writes them. */
	reviewDrafts: DraftStorage;
	notify(title: string, body: string): void;
	vibrate(milliseconds: number): void;
	/** Web push (issue 460): this phone's subscription, made only when asked for inside a tap. */
	push: BrowserPush;
	/** Dictation (issue 461): the browser's own speech recognition, and the phone's settings for it. */
	dictation: BrowserDictation;
	/** Copying text (issue 810): the browser's clipboard, or the copy command over plain http. */
	clipboard: BrowserClipboard;
	/** The number on the home-screen app's icon (issue 828). */
	badge: BrowserBadge;
}

export interface BrowserHomeScreen {
	/** This is an iPhone or iPad, also one whose browser calls itself a Mac. */
	apple(): boolean;
	/** This page is an iPhone's or iPad's home-screen app, whose storage is its own. */
	ownApp(): boolean;
	/** This is a tab on an iPhone or iPad, where an app added to the home screen starts with storage of its own. */
	separateApp(): boolean;
	/** Whether this page has a manifest already. Safari reads a page's manifest once, so a later one counts for nothing. */
	linked(): boolean;
	/** Give this page its plain manifest. */
	linkPlain(): void;
	/** Give this page a manifest made from its plain one by `make`. */
	linkMade(make: (plain: Record<string, unknown>, base: string) => string): Promise<void>;
	/** Whether the person closed the hint about adding the app. */
	hintClosed(): boolean;
	closeHint(): void;
}

/** What the Terminal screen takes of the phone: the microphone, the clipboard, and where its text size (issue 811), its key row (issue 1158), and its place are kept. Any may be absent. */
export interface TerminalDevice {
	dictation?: BrowserDictation | undefined;
	clipboard?: BrowserClipboard | undefined;
	textSize?: TextSizeStore | undefined;
	/** The arranged key row (issue 1158). Absent means the default row, which cannot be arranged. */
	keyRow?: TextSizeStore | undefined;
	/** Whether a session has this phone's width while it is used here, and whether a tap moves the cursor (issue 1161). Absent means no. */
	tapCursor?: TextSizeStore | undefined;
	/** Whether an agent's question shows its choices as buttons (issue 1163). Absent means never. */
	answers?: TextSizeStore | undefined;
	/** Whether what is typed while not connected is kept, and where (issue 1165). Without both, nothing is. */
	keepTyping?: TextSizeStore | undefined;
	typing?: KeptTyping | undefined;
	/** Where the session shown was scrolled to, when not at its last lines (issue 911). Absent means not kept. */
	spot?: SpotKeeper | undefined;
}

export interface BrowserDictation {
	/** Whether this page is a secure context and the browser has a speech recognizer. */
	available(): boolean;
	/**
	 * Start listening, in the phone's language. Call it inside the tap, with nothing awaited before it. It starts at
	 * once when the last recognition has ended, and otherwise when it does or after a short limit (./recognizer-turns.ts).
	 * Throws when the browser refuses at once.
	 */
	start(listener: DictationListener): Recognition;
	/** Whether this page can record, for dictation through the desktop (issue 829): a secure context, and a browser that gives samples. */
	canRecord(): boolean;
	/** Get ready to record. Call it inside the tap, as `start`. Throws when the browser refuses at once. */
	record(listener: RecordingListener): Recording;
	/** The phone's dictation settings as JSON (`src/phone/dictation.ts` writes it), or null when none are kept. */
	settings: {
		get(): string | null;
		set(value: string): void;
	};
	/** When dictation started and ended, for a problem report (issue 1358). Never the words. */
	log: DictationLog;
}

export interface BrowserPush {
	/** Whether this phone can show notifications, or why not. */
	availability(): PushAvailability;
	/** The notification permission: "granted", "denied", "default", or "unsupported". */
	permission(): string;
	/** The subscription this phone holds and the key it was made with, as the desktop's key is said (base64url), or null. */
	subscription(): Promise<{ data: PushSubscriptionData; key: string } | null>;
	/**
	 * Ask for permission, then subscribe with the desktop's `key`. The first await is the permission, since iOS asks
	 * only inside the tap, so the key is known before the tap. Throws with a plain reason.
	 */
	enable(key: string): Promise<PushSubscriptionData>;
	/** Unsubscribe, if subscribed. */
	disable(): Promise<void>;
	/**
	 * Close this phone's notifications whose session `clears` picks (issue 827), using the worker already registered:
	 * it never registers one. Best effort: never throws.
	 */
	clearNotices(clears: (session: string) => boolean): Promise<void>;
	/** The session a tapped notification saved for the page, taken once; null when none. */
	takeOpenedSession(): Promise<string | null>;
	/** Hears a tapped notification's session while the page is open. Answers a function that stops it. */
	onOpenSession(listener: (session: string) => void): () => void;
}

const PENDING_KEY = "timber-phone-pairing";
const LEFT_KEY = "timber-phone-left";
const HINT_KEY = "timber-phone-home-hint";
const PLAIN_MANIFEST = "./manifest.webmanifest";
const SECRET_KEY = "timber-phone-desktop";
/** Before secure pairing the page kept the pairing token here. It is removed on load. */
const OLD_SECRET_KEY = "timber-phone-token";
/** Until issue 1157 the page kept a switch for typing straight into the terminal here. It is removed on load. */
const OLD_DIRECT_TYPING_KEY = "timber-phone-direct-typing";
/** Until issue 1160 the page kept a switch for the pinch on the terminal here. It is removed on load. */
const OLD_PINCH_KEY = "timber-phone-pinch-text-size";
const APPEARANCE_KEY = "timber-phone-appearance";
const WORKTREE_COLORS_KEY = "timber-phone-worktree-colors";
const ORCHESTRATION_KEY = "timber-phone-orchestration";
const LANDING_VIEW_KEY = "timber-phone-landing-view";
const FOLDED_KEY = "timber-phone-folded";
const COLLAPSED_PLANS_KEY = "timber-phone-collapsed-plans";
const RECENT_FILES_KEY = "timber-phone-recent-files";
const CONNECTION_LOG_KEY = "timber-phone-connection-log";
/** Each draft is under this and its own name. */
const DRAFT_PREFIX = "timber-phone-draft:";
const REVIEW_DRAFT_PREFIX = "timber-phone-review-draft:";
const PLACES_KEY = "timber-phone-places";
const DICTATION_KEY = "timber-phone-dictation";
const TEXT_SIZE_KEY = "timber-phone-terminal-text-size";
const KEY_ROW_KEY = "timber-phone-key-row";
const TAP_CURSOR_KEY = "timber-phone-terminal-tap-cursor";
const ANSWERS_KEY = "timber-phone-answer-buttons";
const REPORT_BUTTON_KEY = "timber-phone-report-button";
const REPORTS_KEY = "timber-phone-reports";
const SETTINGS_EVERYWHERE_KEY = "timber-phone-settings-everywhere";
const PLAN_LIMITS_KEY = "timber-phone-plan-limits";
const RESET_ATTEMPTS_KEY = "timber-phone-reset-attempts";
const KEEP_TYPING_KEY = "timber-phone-terminal-keep-typing";
/** The words kept for a session are under this and its id. */
const KEPT_TYPING_PREFIX = "timber-phone-kept-typing:";
/** Where the service worker saves a tapped notification's session (push-notice.ts holds the same two). */
const OPEN_CACHE = "timber-push";
const OPEN_REQUEST = "./open-session";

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
		storage()?.removeItem(OLD_DIRECT_TYPING_KEY);
		storage()?.removeItem(OLD_PINCH_KEY);
	} catch {
		// Nothing was kept.
	}
	return {
		secret: secretSlot(storage, SECRET_KEY),
		pending: secretSlot(storage, PENDING_KEY),
		left: secretSlot(storage, LEFT_KEY),
		homeScreen: browserHomeScreen(storage),
		appearance: kept(storage, APPEARANCE_KEY),
		worktreeColors: kept(storage, WORKTREE_COLORS_KEY),
		orchestration: keptAndCleared(storage, ORCHESTRATION_KEY),
		landingView: keptAndCleared(storage, LANDING_VIEW_KEY),
		textSize: kept(storage, TEXT_SIZE_KEY),
		keyRow: kept(storage, KEY_ROW_KEY),
		tapCursor: kept(storage, TAP_CURSOR_KEY),
		answers: kept(storage, ANSWERS_KEY),
		settingsEverywhere: kept(storage, SETTINGS_EVERYWHERE_KEY),
		planLimitsButton: kept(storage, PLAN_LIMITS_KEY),
		resetAttempts: kept(storage, RESET_ATTEMPTS_KEY),
		keepTyping: kept(storage, KEEP_TYPING_KEY),
		keptTyping: browserDrafts(storage, KEPT_TYPING_PREFIX),
		folded: keptAndCleared(storage, FOLDED_KEY),
		collapsedPlans: keptAndCleared(storage, COLLAPSED_PLANS_KEY),
		recentFiles: keptAndCleared(storage, RECENT_FILES_KEY),
		reportButton: kept(storage, REPORT_BUTTON_KEY),
		reports: browserReports(storage),
		connectionLog: kept(storage, CONNECTION_LOG_KEY),
		drafts: browserDrafts(storage, DRAFT_PREFIX),
		reviewDrafts: browserDrafts(storage, REVIEW_DRAFT_PREFIX),
		places: keptAndCleared(storage, PLACES_KEY),
		dictation: browserDictation(storage),
		clipboard: browserClipboard(),
		notify(title, body) {
			if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
			new Notification(title, { body });
		},
		vibrate(milliseconds) {
			navigator.vibrate?.(milliseconds);
		},
		push: browserPush(),
		badge: browserBadge(),
	};
}

/**
 * The drafts, or the words kept (issue 1165), in localStorage under `prefix`, which keeps a value before the call returns, so the last keys typed are kept as the page
 * goes away. It can be missing, refuse, or be full, and then `set` says so.
 */
function browserDrafts(storage: () => Storage | null, prefix: string): DraftStorage {
	const attempt = <T,>(act: (held: Storage) => T, otherwise: T): T => {
		try {
			const held = storage();
			return held === null ? otherwise : act(held);
		} catch {
			return otherwise;
		}
	};
	return {
		get: name => attempt(held => held.getItem(prefix + name), null),
		set: (name, value) => attempt(held => {
			held.setItem(prefix + name, value);
			return true;
		}, false),
		remove: name => attempt(held => held.removeItem(prefix + name), undefined),
		names: () => attempt(held => Object.keys(held).filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length)), []),
	};
}

/** The waiting problem reports, whose `set` says whether they were kept: a screenshot may not fit. */
function browserReports(storage: () => Storage | null): ReportStore {
	const value = keptAndCleared(storage, REPORTS_KEY);
	return {
		get: value.get,
		clear: value.clear,
		set(text) {
			try {
				const held = storage();
				held?.setItem(REPORTS_KEY, text);
				return held !== null;
			} catch {
				return false;
			}
		},
	};
}

/** One value kept in localStorage, which can be missing or refuse: nothing is read, and a write lasts for this visit only. */
function kept(storage: () => Storage | null, key: string): { get(): string | null; set(value: string): void } {
	return {
		get() {
			try {
				return storage()?.getItem(key) ?? null;
			} catch {
				return null;
			}
		},
		set(value) {
			try {
				storage()?.setItem(key, value);
			} catch {
				// Kept for this visit only.
			}
		},
	};
}

/** A kept value that can also be forgotten, as a phone forgets what it kept of a desktop. */
function keptAndCleared(storage: () => Storage | null, key: string): { get(): string | null; set(value: string): void; clear(): void } {
	return {
		...kept(storage, key),
		clear() {
			try {
				storage()?.removeItem(key);
			} catch {
				// Nothing was kept.
			}
		},
	};
}

function browserHomeScreen(storage: () => Storage | null): BrowserHomeScreen {
	const linked = () => document.querySelector('link[rel="manifest"]') !== null;
	const link = (href: string) => {
		if (linked()) return;
		const element = document.createElement("link");
		element.rel = "manifest";
		element.href = href;
		document.head.append(element);
	};
	return {
		apple: isApple,
		ownApp: isOwnApp,
		separateApp: () => !inDemo() && isApple() && !isStandalone(),
		linked,
		linkPlain: () => link(PLAIN_MANIFEST),
		async linkMade(make) {
			const plain = await (await fetch(PLAIN_MANIFEST)).json() as Record<string, unknown>;
			link(make(plain, new URL("./", document.baseURI).href));
		},
		hintClosed() {
			try {
				return storage()?.getItem(HINT_KEY) === "closed";
			} catch {
				return false;
			}
		},
		closeHint() {
			try {
				storage()?.setItem(HINT_KEY, "closed");
			} catch {
				// Closed for this visit only.
			}
		},
	};
}

/** The browser's speech recognizer, which Chrome and Safari still name with a prefix, or null. */
function recognizerConstructor(): (new () => PageRecognizer) | null {
	const named = window as unknown as { SpeechRecognition?: new () => PageRecognizer; webkitSpeechRecognition?: new () => PageRecognizer };
	return named.SpeechRecognition ?? named.webkitSpeechRecognition ?? null;
}

/** The browser's dictation: its recognizer for a secure page, one recognition after another, and the settings in localStorage beside the theme. */
function browserDictation(storage: () => Storage | null): BrowserDictation {
	const log = createDictationLog(() => Date.now());
	const turns = createRecognizerTurns({
		create() {
			const Recognizer = recognizerConstructor();
			if (Recognizer === null) throw new Error("This browser cannot dictate.");
			return new Recognizer();
		},
		language: () => navigator.language,
		after: afterTimeout,
		now: () => Date.now(),
		note: log.note,
	});
	return {
		available: () => dictationAvailable({ secure: window.isSecureContext, recognizer: recognizerConstructor() !== null }),
		start: turns.start,
		canRecord,
		record: startRecording,
		settings: kept(storage, DICTATION_KEY),
		log,
	};
}

/** The dev server's demo has no desktop to notify, so it never registers the worker. */
const inDemo = () => typeof __PHONE_DEMO__ !== "undefined" && __PHONE_DEMO__;

/** Whether notifications can work here: the phone's facts, decided in push-state.ts. */
function pushAvailability(): PushAvailability {
	const supported = "serviceWorker" in navigator && "PushManager" in window && typeof Notification !== "undefined";
	return pushAvailabilityOf({ demo: inDemo(), secure: window.isSecureContext, supported, apple: isApple(), standalone: isStandalone(), permission: supported ? Notification.permission : "unsupported" });
}

/** The key as bytes, for the push manager. */
function keyBytes(key: string): Uint8Array<ArrayBuffer> {
	const bytes = fromB64url(key);
	if (bytes === null) throw new Error("Timber sent a notification key this phone cannot read.");
	return new Uint8Array(bytes);
}

/** The worker, registered at the page's root and ready. */
async function worker(): Promise<ServiceWorkerRegistration> {
	await navigator.serviceWorker.register(new URL("sw.js", document.baseURI), { scope: "./" });
	return navigator.serviceWorker.ready;
}

/** A subscription, or null; never registers a worker. */
async function heldSubscription(): Promise<PushSubscription | null> {
	if (!pushAvailable()) return null;
	const registration = await navigator.serviceWorker.getRegistration("./");
	return (await registration?.pushManager.getSubscription()) ?? null;
}

const pushAvailable = () => !inDemo() && "serviceWorker" in navigator && "PushManager" in window;

const keyOf = (subscription: PushSubscription): string => {
	const key = subscription.options.applicationServerKey;
	return key === null ? "" : b64url(new Uint8Array(key));
};

const dataOf = (subscription: PushSubscription): PushSubscriptionData => {
	const p256dh = subscription.getKey("p256dh");
	const auth = subscription.getKey("auth");
	if (p256dh === null || auth === null) throw new Error("This phone's push subscription has no keys.");
	const data = { endpoint: subscription.endpoint, p256dh: b64url(new Uint8Array(p256dh)), auth: b64url(new Uint8Array(auth)) };
	// Says that this phone's worker takes a clear push, and only where the push service allows one (issue 827).
	return takesClears(subscription.endpoint) ? { ...data, clears: true } : data;
};

/** The browser's web push: the service worker at sw.js, and a subscription made only by `enable`. */
function browserPush(): BrowserPush {
	return {
		availability: pushAvailability,
		permission: () => (typeof Notification === "undefined" ? "unsupported" : Notification.permission),
		async subscription() {
			const held = await heldSubscription();
			return held === null ? null : { data: dataOf(held), key: keyOf(held) };
		},
		async enable(key) {
			// The permission comes first, inside the tap: iOS asks only there, and nothing may wait before it.
			const permission = await Notification.requestPermission();
			if (permission !== "granted") throw new Error(permission === "denied" ? PUSH_BLOCKED : "Notifications were not allowed.");
			const registration = await worker();
			const existing = await registration.pushManager.getSubscription();
			if (existing !== null && keyOf(existing) !== key) await existing.unsubscribe();
			const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
			return dataOf(subscription);
		},
		async disable() {
			await (await heldSubscription())?.unsubscribe();
		},
		async clearNotices(clears) {
			try {
				if (!pushAvailable()) return;
				const registration = await navigator.serviceWorker.getRegistration("./");
				if (registration !== undefined) await closeNotices(registration, clears);
			} catch {
				// Left as it is.
			}
		},
		async takeOpenedSession() {
			if (typeof caches === "undefined" || inDemo()) return null;
			try {
				const cache = await caches.open(OPEN_CACHE);
				const request = new URL(OPEN_REQUEST, document.baseURI).href;
				const saved = await cache.match(request);
				if (saved === undefined) return null;
				await cache.delete(request);
				return (await saved.text()) || null;
			} catch {
				return null;
			}
		},
		onOpenSession(listener) {
			if (!pushAvailable()) return () => undefined;
			const heard = (event: MessageEvent) => {
				const { t, session } = (event.data ?? {}) as { t?: unknown; session?: unknown };
				if (t === "open-session" && typeof session === "string") listener(session);
			};
			navigator.serviceWorker.addEventListener("message", heard);
			return () => navigator.serviceWorker.removeEventListener("message", heard);
		},
	};
}
