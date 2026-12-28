/**
 * A page held still for the screenshot tests (issue 928), so two runs in a
 * row draw the same pixels: the clock stopped, random numbers and ids the
 * same each load, animations and transitions ended at once, the text caret
 * hidden, and the time zone, language, and light or dark setting fixed.
 * Opt in with `still: true` on the page openers in ./browser.ts; other
 * browser tests keep the real clock.
 *
 * Of the clocks, only `Date` is stopped. Timers and `performance.now()` keep running, so the
 * app still schedules its work: its clocks that tick each second or so read
 * the same `Date.now()` every time and draw the same text. The stopped `Date`
 * is a class, so `Date()` called without `new` throws, and
 * `Intl.DateTimeFormat().format()` with no date still reads the real clock;
 * the app does neither.
 */

/**
 * The instant `Date` is stopped at. It is after every fixed date in the mock
 * engine's sample data (src/mainview/engine/mock-*.ts, late 2026), so "ago"
 * texts are never negative: keep new sample dates before it.
 */
export const STILL_INSTANT = "2026-12-16T10:00:00.000Z";

/**
 * Chrome's flags for a page held still: no scrollbars (their look is Chrome's
 * own and changes with its version; a panel's scrollbar gutter is not tested
 * here), and text drawn without hinting or colored edges, in plain sRGB, so
 * it does not follow the machine's font settings. No partial raster: repainting
 * only the part of the page that changed leaves a round edge it cuts across,
 * such as the phone terminal's cursor ring, a few pixels off, so a screenshot
 * depended on how many frames the page was drawn in (issue 1478).
 */
export const STILL_FLAGS = ["--hide-scrollbars", "--font-render-hinting=none", "--disable-lcd-text", "--force-color-profile=srgb", "--disable-partial-raster"];

/**
 * The style that ends every animation and transition at once and hides the
 * caret. An animation runs to its end state at once rather than being taken
 * away, so an element that fades in shows as it ends, and a spinner stops
 * where it started.
 */
const STILL_STYLE = `*, *::before, *::after {
	animation-duration: 0s !important;
	animation-delay: 0s !important;
	animation-iteration-count: 1 !important;
	transition: none !important;
	caret-color: transparent !important;
}`;

/**
 * The script run before any of the page's own: `Date` stopped at
 * STILL_INSTANT; `Math.random`, `crypto.getRandomValues`, and
 * `crypto.randomUUID` drawn from one seeded sequence, so an id the mock engine
 * makes, such as an agent's conversation id in its command line, is the same
 * each load (a page that takes `randomUUID` away, as a phone's plain http page
 * does, still has it taken away); and STILL_STYLE added once the document has
 * a head.
 */
const STILL_SCRIPT = `(() => {
	let seed = 928;
	const next = () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
		return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
	};
	Math.random = next;
	Crypto.prototype.getRandomValues = function (array) {
		const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
		for (let at = 0; at < bytes.length; at++) bytes[at] = Math.floor(next() * 256);
		return array;
	};
	if ("randomUUID" in Crypto.prototype) {
		Crypto.prototype.randomUUID = function () {
			const hex = [...this.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, "0")).join("");
			return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-4" + hex.slice(13, 16) + "-a" + hex.slice(17, 20) + "-" + hex.slice(20, 32);
		};
	}
	const RealDate = Date;
	const frozen = RealDate.parse(${JSON.stringify(STILL_INSTANT)});
	class StillDate extends RealDate {
		constructor(...given) {
			if (given.length === 0) super(frozen);
			else super(...given);
		}
		static now() {
			return frozen;
		}
	}
	globalThis.Date = StillDate;
	const style = document.createElement("style");
	style.id = "timber-test-still";
	style.textContent = ${JSON.stringify(STILL_STYLE)};
	const add = () => (document.head ?? document.documentElement).append(style);
	if (document.readyState === "loading") document.addEventListener("readystatechange", add, { once: true });
	else add();
})();`;

type Send = (method: string, params?: Record<string, unknown>) => Promise<unknown>;

/**
 * Hold every page this tab loads from now on still. Light, not dark, since
 * the app follows `prefers-color-scheme`; reduced motion is left as it is,
 * since it changes the look of a few parts.
 */
export async function holdStill(send: Send): Promise<void> {
	await send("Page.addScriptToEvaluateOnNewDocument", { source: STILL_SCRIPT });
	await send("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
	await send("Emulation.setLocaleOverride", { locale: "en-US" });
	await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
}
