import { describe, expect, test } from "bun:test";
import { END_LIMIT_MS } from "../src/phone/recognizer-turns";
import { browserPath } from "./support/browser";
import { passTime } from "./support/page-clock";
import { phone, startBridge, agent, agentId, onScreen, showKeyboard, typedUntil, type OpenOptions, openAgent, setUpPhoneTerminal } from "./support/phone-terminal";

/* The phone's Terminal screen: dictation with the phone's own recognizer. What it runs on: ./support/phone-terminal.ts. */

setUpPhoneTerminal();

/** Longer than the longest quiet time a test here sets, so whatever waited on it has run. */
const PAST_QUIET_MS = 10_500;

describe.skipIf(browserPath === null)("a terminal on the phone", () => {
	describe("dictation", () => {
		const mic = () => phone!.evaluate<[string | null, string | null, string]>(`(() => { const mic = document.querySelector(".mic"); return [mic.getAttribute("aria-label"), mic.getAttribute("aria-pressed"), mic.className]; })()`);
		const line = () => phone!.evaluate<string[]>(`[...document.querySelectorAll(".terminal-input .dictation-line:not(.direct-heard)")].map(each => each.textContent)`);
		const fire = (kind: "result" | "error" | "end", detail?: unknown) => phone!.evaluate(`window.fire(${JSON.stringify(kind)}, ${JSON.stringify(detail ?? null)})`);
		const calls = () => phone!.evaluate<string[][]>(`window.recognizers.map(each => each.calls)`);
		const heard = (text: string) => phone!.until(`document.querySelector(".direct-heard")?.textContent === ${JSON.stringify(text)}`, `the line over the keys showed ${text}`);
		const idle = () => phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "false"`, "the microphone went idle");
		/** Waits until the stand-in was typed `write` since `before`, and answers all that was typed since. */
		const typedSince = async (before: number, write: string) => {
			for (let round = 0; round < 200 && !agent().typed.includes(write, before); round += 1) await Bun.sleep(10);
			return agent().typed.slice(before);
		};
		/**
		 * Waits for these writes since `before`, and that nothing follows them, not even once the page's timers are past
		 * the quiet time. A Tab then marks the end: what the page sent before it arrives before it. A Tab also ends a
		 * listening that wrongly went on, so what the page shows, `checks` too, is looked at first.
		 */
		const onlyTyped = async (before: number, writes: string[], checks: () => Promise<void> = async () => {}) => {
			await typedUntil(before + writes.length);
			await passTime(phone!, PAST_QUIET_MS);
			expect((await mic()).slice(0, 2)).toEqual(["Dictate", "false"]);
			await checks();
			await phone!.tap("[data-key=tab]");
			expect(await typedSince(before, "\t")).toEqual([...writes, "\t"]);
		};
		/** Opens the session, waits for the keys, and taps the microphone. */
		async function listen(options: OpenOptions = {}): Promise<number> {
			await openAgent(startBridge().link, options);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			const before = agent().typed.length;
			await tapToListen();
			return before;
		}
		/** Taps the microphone, and waits until the recognizer is heard. */
		async function tapToListen(): Promise<void> {
			await phone!.tap(".mic");
			await listening();
		}
		const listening = () => phone!.until(`document.querySelector(".mic").getAttribute("aria-label") === "Recording. Tap to stop"`, "the microphone showed listening");
		const recognizers = () => phone!.evaluate<number>(`window.recognizers.length`);
		/** The page is put away, as when the phone is locked or another app opens, or comes back. */
		const away = (hidden: boolean) => phone!.evaluate(`(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => ${hidden} }); document.dispatchEvent(new Event("visibilitychange")); })()`);
		/** What was typed since `before`, without the space that parts dictated words from the ones already at the cursor. */
		const wordsTyped = async (before: number, count: number) => (await typedUntil(before + count)).slice(before).map(each => each.trim() || each);
		/** Back to the sessions, and into the same one again. */
		async function reopen(leaving: () => Promise<unknown> = async () => {}): Promise<void> {
			await phone!.tap(".back");
			await onScreen("worktree");
			await leaving();
			await phone!.tap(`[data-session="${agentId}"]`);
			await onScreen("terminal");
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
		}

		/** The quiet time of the next listening: each one reads it as it starts. */
		const quiet = (seconds: number, more = "") => phone!.evaluate(`localStorage.setItem("timber-phone-dictation", '{"quietSeconds":${seconds}${more}}')`);
		/** Sends what is at the cursor, so the next words start a line of their own, and answers how much was typed by then. */
		async function enter(): Promise<number> {
			const sent = agent().typed.length;
			await phone!.tap("[data-key=enter]");
			await typedUntil(sent + 1);
			return agent().typed.length;
		}
		const ctrl = () => phone!.evaluate<string>(`document.querySelector('[data-key="ctrl"]').getAttribute("aria-pressed")`);

		test("shows the words as they are heard and types them once at the cursor: after the quiet time, or a second tap, in sight as the keys scroll; an error is told", async () => {
			let before = await listen();
			expect(await mic()).toEqual(["Recording. Tap to stop", "true", "mic"]);
			expect(await line()).toEqual(["Listening. Stops after 1 second of quiet, or tap the microphone."]);
			expect(await calls()).toEqual([["start"]]);

			await fire("result", [["hello wor", false]]);
			await fire("result", [["hello world", true]]);
			await fire("result", [["hello world", true], [" again", false]]);
			await typedUntil(before + 1);
			await passTime(phone!, PAST_QUIET_MS);
			expect((await mic()).slice(0, 2)).toEqual(["Dictate", "false"]);
			expect(await phone!.evaluate(`document.querySelectorAll(".terminal-input [role=status]").length`)).toBe(0);
			expect((await calls())[0]).toEqual(["start", "abort"]);
			// The Enter also marks the end of what was typed, as the Tab does in `onlyTyped`.
			await phone!.tap("[data-key=enter]");
			expect(await typedSince(before, "\r")).toEqual(["hello world again", "\r"]);

			// Tapping the microphone again stops listening, and the words go to the cursor with no Enter.
			await quiet(10);
			before = agent().typed.length;
			await tapToListen();
			await fire("result", [["not yet", false]]);
			await phone!.tap(".mic");
			await idle();
			await onlyTyped(before, ["not yet"], async () => expect((await calls()).at(-1)).toEqual(["start", "abort"]));

			// While it listens the microphone stays in sight as the keys scroll, and a tap on it there stops it (issue 1157).
			before = await enter();
			await tapToListen();
			await fire("result", [["in sight", false]]);
			await phone!.evaluate(`document.querySelector(".key-row").scrollLeft = 10000`);
			const inSight = () => phone!.evaluate<boolean>(`(() => { const mic = document.querySelector(".mic").getBoundingClientRect(), row = document.querySelector(".key-row").getBoundingClientRect(); return mic.left >= row.left && mic.right <= row.right && document.elementFromPoint(mic.left + 22, mic.top + 22).closest(".mic") !== null; })()`);
			expect(await inSight()).toBe(true);
			await phone!.evaluate(`(() => { const mic = document.querySelector(".mic").getBoundingClientRect(); document.elementFromPoint(mic.left + 22, mic.top + 22).closest("button").click(); })()`);
			await idle();
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["in sight"]);
			expect(await inSight()).toBe(false);

			// Two taps in the same instant start and stop once, with nothing sent (issue 865).
			before = await enter();
			const made = await recognizers();
			await phone!.evaluate(`(() => { const mic = document.querySelector(".mic"); mic.click(); mic.click(); })()`);
			await passTime(phone!, 300);
			expect((await mic())[1]).toBe("false");
			expect(await recognizers()).toBe(made + 1);
			expect((await calls()).at(-1)).toEqual(["start", "abort"]);
			await onlyTyped(before, []);

			// An error says what to do and goes back to idle, and starting again clears it.
			await quiet(1);
			await tapToListen();
			await fire("error", "not-allowed");
			await idle();
			expect(await line()).toEqual(["The microphone is blocked for Timber in this phone's settings."]);
			expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-input [role=status]")).color`)).not.toBe(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-name")).color`));
			await tapToListen();
			expect(await line()).toEqual(["Listening. Stops after 1 second of quiet, or tap the microphone."]);
			await fire("error", "no-speech");
			expect((await mic())[1]).toBe("true");
		});

		test("Enter, a key of the row, Stop, and typing by hand end listening, with the words first, and Ctrl is let go", async () => {
			let before = await listen({ settings: { quietSeconds: 10 } });
			// Enter while listening sends the words once, and a result that arrives after it is dropped.
			await fire("result", [["run it", true]]);
			await phone!.tap("[data-key=enter]");
			await typedUntil(before + 2);
			expect((await mic())[0]).toBe("Dictate");
			await fire("result", [["run it", true], [" late", true]]);
			await onlyTyped(before, ["run it", "\r"]);

			// Starting to listen lets Ctrl go, and the words are never sent as a control byte.
			before = await enter();
			await phone!.tap(`[data-key="ctrl"]`);
			expect(await ctrl()).toBe("true");
			// The button is pressed already while it starts, and words said then are heard by nothing.
			await tapToListen();
			expect(await mic()).toEqual(["Recording. Tap to stop", "true", "mic"]);
			expect(await ctrl()).toBe("false");
			await fire("result", [["d", false]]);
			await phone!.tap(".mic");
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["d"]);

			// A key of the row ends listening and goes after the words, and Stop interrupts before them.
			before = await enter();
			await tapToListen();
			await fire("result", [["rm everything", true]]);
			await phone!.tap(`[data-key="esc"]`);
			await idle();
			await tapToListen();
			await fire("result", [["again", true]]);
			await heard("again");
			await phone!.tap(".stop");
			await idle();
			await onlyTyped(before, ["rm everything", "\x1b", "\x03", "again"]);

			// Typing by hand while listening stops it, and the letters go after the words.
			before = await enter();
			await tapToListen();
			await fire("result", [["say", false]]);
			await heard("say");
			await showKeyboard();
			await phone!.type("!");
			await idle();
			await onlyTyped(before, ["say", "!"]);
		});

		test("putting the page away, leaving the screen, and dictating through the desktop end listening, and a start still waiting then never happens (issue 1358)", async () => {
			let before = await listen({ settings: { quietSeconds: 10 } });
			await fire("result", [["before the lock", false]]);
			await away(true);
			await idle();
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["before the lock"]);
			await away(false);
			await tapToListen();
			await fire("result", [["after", false]]);
			await phone!.tap(".mic");
			expect(await wordsTyped(before + 1, 1)).toEqual(["after"]);

			// Leaving the Terminal screen and opening it again works, also before the last one ended.
			await tapToListen();
			await phone!.evaluate(`window.neverEnds = true`);
			await reopen();
			expect((await mic())[1]).toBe("false");
			await phone!.tap(".mic");
			// The new one waits for the last one's end, which never comes, only so long.
			await passTime(phone!, END_LIMIT_MS);
			await listening();
			expect((await calls()).slice(-2)).toEqual([["start", "abort"], ["start"]]);

			// A start still waiting never happens once the page is put away, or the screen is left.
			const heardBefore = await recognizers();
			await phone!.tap(".mic");
			await idle();
			await phone!.tap(".mic");
			expect((await mic())[0]).toBe("Starting the microphone. Tap to stop");
			await away(true);
			await idle();
			await away(false);
			await phone!.tap(".mic");
			await reopen();
			// Past the limit on the last end, when the start that waited would have run.
			await passTime(phone!, END_LIMIT_MS + 300);
			expect(await recognizers()).toBe(heardBefore);

			// Last, since the screen then stays with the desktop: dictating through it, chosen while the phone listens, ends it, with the words typed once.
			await phone!.evaluate(`window.neverEnds = false`);
			before = await enter();
			await tapToListen();
			await quiet(10, `,"throughDesktop":true`);
			await fire("result", [["hello", false]]);
			await idle();
			await fire("result", [["hello world", false]]);
			expect((await calls()).at(-1)).toEqual(["start", "abort"]);
			await onlyTyped(before, ["hello"]);
		});
	});
});
