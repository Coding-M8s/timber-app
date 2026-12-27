/**
 * Talking to an agent by voice on the phone (issue 461, see docs/phone.md): what the Terminal screen's microphone
 * button and the Settings screen's dictation rows decide. The phone browser's own speech recognition hears the
 * audio, or the desktop's speech to text when the phone is set so (issue 829, ./desktop-dictation.ts). Nothing here
 * touches the page, so every rule is tested without one. The settings are the phone's own, kept on the phone like the
 * sun button's theme, and are not desktop preferences.
 */

/** The most words one listening keeps, in characters. */
export const FIELD_LIMIT = 4096;

/** The quiet time's bounds, in seconds. */
export const QUIET_MIN = 0.5;
export const QUIET_MAX = 10;

/** How long listening waits for a first word, in seconds, when the quiet time is shorter. */
export const FIRST_WORD_SECONDS = 8;

/** Said when the quiet timer ran out, or the clip had no words. */
export const NOTHING_HEARD = "No words were heard. Try again, closer to the phone.";
/** Said when the microphone was asked for and never came. */
export const NOT_STARTED = "The microphone did not start. Tap to try again.";

/** Whether the microphone button and the dictation rows show: a secure context, and a recognizer in the browser. */
export const dictationAvailable = ({ secure, recognizer }: { secure: boolean; recognizer: boolean }): boolean => secure && recognizer;

/** What the recognizer's results said, in order, final and interim alike. */
export function transcriptsOf(results: ArrayLike<ArrayLike<{ transcript: string }> | undefined>): string[] {
	return Array.from({ length: results.length }, (_, index) => results[index]?.[0]?.transcript ?? "");
}

/** The character, or a space for a control character (C0 and C1, and delete). */
function controlToSpace(character: string): string {
	const code = character.charCodeAt(0);
	return code < 0x20 || (code >= 0x7f && code <= 0x9f) ? " " : character;
}

/**
 * The words heard so far: those there when a recognition began, then every transcript
 * of that recognition in order. Rebuilt on each result, never added to, so a result sent again changes nothing.
 * One space joins them when what was there is not empty and does not end in a space, and spaces the words begin
 * with are dropped. A control character, a newline included, becomes a space, so the words never send a key. Cut to
 * `FIELD_LIMIT`.
 */
export function dictatedText(base: string, transcripts: readonly string[]): string {
	const words = Array.from(transcripts.join(""), controlToSpace).join("").trimStart();
	if (words === "") return base.slice(0, FIELD_LIMIT);
	const joiner = base !== "" && !/\s$/.test(base) ? " " : "";
	return `${base}${joiner}${words}`.slice(0, FIELD_LIMIT);
}

/** What to say for the error code a recognizer gave, or null when it needs no words. */
export function dictationProblem(code: string): string | null {
	switch (code) {
		case "not-allowed":
		case "service-not-allowed":
			return "The microphone is blocked for Timber in this phone's settings.";
		case "audio-capture":
			return "This phone has no microphone Timber can use.";
		case "network":
			return "Dictation needs the internet on this phone.";
		case "no-speech":
		case "aborted":
			return null;
		default:
			return "Dictation stopped. Try again.";
	}
}

export interface DictationSettings {
	/** The pause that ends listening. From 0.5 to 10, to five decimal places. */
	quietSeconds: number;
	/** The desktop turns speech into words, not this browser (issue 829). Absent, as at first: this browser does. */
	throughDesktop?: true;
}

/** Who hears the audio for the microphone button, or null for no button. */
export type DictationEngine = "browser" | "desktop";

/** The desktop when the phone is set so and can record, otherwise this browser where it can. Neither can over plain http. */
export function dictationEngine(settings: DictationSettings, can: { browser: boolean; record: boolean }): DictationEngine | null {
	if (settings.throughDesktop && can.record) return "desktop";
	return can.browser ? "browser" : null;
}

export const DEFAULT_DICTATION: DictationSettings = { quietSeconds: 2 };

/** Five decimal places: more than anyone times a pause to, and short enough to read back in the box. */
const fiveDecimals = (seconds: number): number => Math.round(seconds * 100000) / 100000;

/** The saved settings, field by field: a value that cannot be read, or is out of range, is the default. What an older page kept beside them is left out. */
export function readDictationSettings(raw: string | null): DictationSettings {
	let saved: unknown = null;
	try {
		saved = raw === null ? null : JSON.parse(raw);
	} catch {
		saved = null;
	}
	const { quietSeconds, throughDesktop } = (typeof saved === "object" && saved !== null ? saved : {}) as Record<string, unknown>;
	const inRange = typeof quietSeconds === "number" && quietSeconds >= QUIET_MIN && quietSeconds <= QUIET_MAX;
	return {
		quietSeconds: inRange ? fiveDecimals(quietSeconds) : DEFAULT_DICTATION.quietSeconds,
		...(throughDesktop === true ? { throughDesktop } : {}),
	};
}

export const serializeDictationSettings = (settings: DictationSettings): string => JSON.stringify(settings);

/**
 * The quiet time a person typed in the box: a number is kept to five decimal places and, out of range, set to 0.5 or 10; text
 * that is not a number leaves the saved value as it was. A comma works as a decimal point.
 */
export function quietSecondsFrom(text: string, saved: number): number {
	const typed = text.trim().replace(",", ".");
	const number = typed === "" ? Number.NaN : Number(typed);
	if (!Number.isFinite(number)) return saved;
	return fiveDecimals(Math.min(QUIET_MAX, Math.max(QUIET_MIN, number)));
}

const secondsWords = (seconds: number): string => `${seconds} ${seconds === 1 ? "second" : "seconds"}`;

/** The line over the keys while listening. */
export const listeningLine = ({ quietSeconds }: DictationSettings): string =>
	`Listening. Stops after ${secondsWords(quietSeconds)} of quiet, or tap the microphone.`;
