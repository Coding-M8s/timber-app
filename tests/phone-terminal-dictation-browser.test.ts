import { describe, expect, test } from "bun:test";
import { END_LIMIT_MS } from "../src/phone/recognizer-turns";
import { browserPath } from "./support/browser";
import { passClock, passTime } from "./support/page-clock";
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
		const problem = () => phone!.evaluate<string>(`document.querySelector(".terminal-input [role=status]")?.textContent ?? ""`);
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

		test("shows the words as they are heard, and types them once at the cursor after the quiet time, where they wait for Enter", async () => {
			const before = await listen();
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
		});

		test("tapping the microphone again stops listening, and the words go to the cursor with no Enter", async () => {
			const before = await listen({ settings: { quietSeconds: 10 } });
			await fire("result", [["not yet", false]]);
			await phone!.tap(".mic");
			await idle();
			await onlyTyped(before, ["not yet"], async () => expect((await calls())[0]).toEqual(["start", "abort"]));
		});

		test("while it listens the microphone stays in sight as the keys scroll, and a tap on it there stops it (issue 1157)", async () => {
			const before = await listen({ settings: { quietSeconds: 10 } });
			await fire("result", [["in sight", false]]);
			await phone!.evaluate(`document.querySelector(".key-row").scrollLeft = 10000`);
			const inSight = () => phone!.evaluate<boolean>(`(() => { const mic = document.querySelector(".mic").getBoundingClientRect(), row = document.querySelector(".key-row").getBoundingClientRect(); return mic.left >= row.left && mic.right <= row.right && document.elementFromPoint(mic.left + 22, mic.top + 22).closest(".mic") !== null; })()`);
			expect(await inSight()).toBe(true);
			await phone!.evaluate(`(() => { const mic = document.querySelector(".mic").getBoundingClientRect(); document.elementFromPoint(mic.left + 22, mic.top + 22).closest("button").click(); })()`);
			await idle();
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["in sight"]);
			expect(await inSight()).toBe(false);
		});

		describe("the second tap (issue 865)", () => {
			test("an abort that throws still leaves the button idle and the words kept", async () => {
				const before = await listen({ settings: { quietSeconds: 10 } });
				await fire("result", [["keep me", false]]);
				await phone!.evaluate(`window.abortThrows = true`);
				await phone!.tap(".mic");
				await idle();
				expect((await mic())[0]).toBe("Dictate");
				expect(await line()).toEqual([]);
				await onlyTyped(before, ["keep me"]);
			});

			test("an end that arrives late, after the abort, does not start listening again", async () => {
				await listen({ settings: { quietSeconds: 10 } });
				await fire("result", [["words", false]]);
				await phone!.tap(".mic");
				await idle();
				await passTime(phone!, 400);
				await fire("end");
				// Past the limit on a last end too, after which a start that waited would run.
				await passTime(phone!, END_LIMIT_MS + 300);
				expect(await phone!.evaluate(`window.recognizers.length`)).toBe(1);
				expect((await mic())[1]).toBe("false");
			});

			test("a start that throws while the previous recognition is ending leaves the button honest", async () => {
				const before = await listen({ settings: { quietSeconds: 10 } });
				await fire("result", [["one", false]]);
				await phone!.evaluate(`window.startThrows = true`);
				await fire("end");
				await idle();
				expect(await problem()).toBe("Dictation stopped. Try again.");
				expect((await typedUntil(before + 1)).slice(before)).toEqual(["one"]);
				// Starting again while the browser still refuses is told, and the button is idle.
				await phone!.tap(".mic");
				await phone!.until(`document.querySelector(".terminal-input [role=status]")?.textContent?.length > 0`, "the problem was told");
				expect((await mic())[1]).toBe("false");
				await phone!.evaluate(`window.startThrows = false`);
				await tapToListen();
			});

			test("two taps in the same instant start and stop once, with nothing sent", async () => {
				await openAgent(startBridge().link);
				await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
				const before = agent().typed.length;
				await phone!.evaluate(`(() => { const mic = document.querySelector(".mic"); mic.click(); mic.click(); })()`);
				await passTime(phone!, 300);
				expect((await mic())[1]).toBe("false");
				expect(await calls()).toEqual([["start", "abort"]]);
				await onlyTyped(before, []);
			});
		});

		test("Enter while listening sends the words once, and a result that arrives after it is dropped", async () => {
			const before = await listen();
			await fire("result", [["run it", true]]);
			await phone!.tap("[data-key=enter]");
			await typedUntil(before + 2);
			expect((await mic())[0]).toBe("Dictate");
			await fire("result", [["run it", true], [" late", true]]);
			await onlyTyped(before, ["run it", "\r"]);
		});

		test("typing by hand while listening stops it, and the letters go after the words", async () => {
			const before = await listen({ settings: { quietSeconds: 10 } });
			await fire("result", [["say", false]]);
			await heard("say");
			await showKeyboard();
			await phone!.type("!");
			await idle();
			await onlyTyped(before, ["say", "!"]);
		});

		test("starting to listen lets Ctrl go, and the words are never sent as a control byte", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			const before = agent().typed.length;
			await phone!.tap(`[data-key="ctrl"]`);
			expect(await phone!.evaluate(`document.querySelector('[data-key="ctrl"]').getAttribute("aria-pressed")`)).toBe("true");
			await phone!.tap(".mic");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "true"`, "listening");
			expect(await phone!.evaluate(`document.querySelector('[data-key="ctrl"]').getAttribute("aria-pressed")`)).toBe("false");
			await fire("result", [["d", false]]);
			await phone!.tap(".mic");
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["d"]);
		});

		test("an error says what to do and goes back to idle, and starting again clears it", async () => {
			await listen();
			await fire("error", "not-allowed");
			await idle();
			expect(await line()).toEqual(["The microphone is blocked for Timber in this phone's settings."]);
			expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-input [role=status]")).color`)).not.toBe(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-name")).color`));
			await tapToListen();
			expect(await line()).toEqual(["Listening. Stops after 1 second of quiet, or tap the microphone."]);
			await fire("error", "no-speech");
			expect((await mic())[1]).toBe("true");
		});

		test("when the recognizer ends by itself it is started again after the words so far, and the quiet time still runs out", async () => {
			const before = await listen();
			await fire("result", [["one", true]]);
			// Not at once: a recognition that ends as soon as it began is not begun again.
			await passClock(phone!, 350);
			await fire("end");
			await phone!.until(`window.recognizers.length === 2`, "a second recognition started");
			expect(await calls()).toEqual([["start"], ["start"]]);
			await fire("result", [["two", false]]);
			await onlyTyped(before, ["one two"]);
		});

		test("a recognizer that ends as soon as it began is not started again, and that is told, with nothing typed", async () => {
			const before = await listen();
			await fire("end");
			await idle();
			expect(await problem()).toBe("Dictation stopped. Try again.");
			expect(await calls()).toEqual([["start"]]);
			expect(agent().typed.length).toBe(before);
		});

		describe("again and again (issue 1358)", () => {
			test("works ten times in a row, ended by a pause, a tap, or Enter", async () => {
				await openAgent(startBridge().link);
				await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
				for (let turn = 0; turn < 10; turn += 1) {
					const by = (["pause", "tap", "enter"] as const)[turn % 3]!;
					const before = agent().typed.length;
					await tapToListen();
					await fire("result", [[`take ${turn}`, true]]);
					if (by === "tap") await phone!.tap(".mic");
					if (by === "enter") await phone!.tap("[data-key=enter]");
					await idle();
					const writes = by === "enter" ? [`take ${turn}`, "\r"] : [`take ${turn}`];
					expect(await wordsTyped(before, writes.length)).toEqual(writes);
				}
				expect(await recognizers()).toBe(10);
			});

			test("says it is starting until the microphone is heard, and waits for a last one that never ends", async () => {
				await listen({ settings: { quietSeconds: 10 } });
				await phone!.evaluate(`window.neverEnds = true; window.silentStart = true`);
				await phone!.tap(".mic");
				await idle();
				await phone!.tap(".mic");
				expect((await mic())[0]).toBe("Starting the microphone. Tap to stop");
				expect(await line()).toEqual(["Starting the microphone."]);
				expect(await recognizers()).toBe(1);
				// The limit passes with no end, and the next one starts.
				await phone!.until(`window.recognizers.length === 2`, "the next recognition started");
				expect((await mic())[0]).toBe("Starting the microphone. Tap to stop");
				await phone!.evaluate(`window.recognizers[1].onaudiostart()`);
				await listening();
			});

			test("putting the page away keeps the words, and it works on coming back", async () => {
				const before = await listen({ settings: { quietSeconds: 10 } });
				await fire("result", [["before the lock", false]]);
				await away(true);
				await idle();
				expect((await typedUntil(before + 1)).slice(before)).toEqual(["before the lock"]);
				await away(false);
				await tapToListen();
				await fire("result", [["after", false]]);
				await phone!.tap(".mic");
				expect(await wordsTyped(before + 1, 1)).toEqual(["after"]);
			});

			test("leaving the Terminal screen and opening it again works, also before the last one ended", async () => {
				await listen({ settings: { quietSeconds: 10 } });
				await phone!.evaluate(`window.neverEnds = true`);
				await reopen();
				expect((await mic())[1]).toBe("false");
				await phone!.tap(".mic");
				await listening();
				expect(await calls()).toEqual([["start", "abort"], ["start"]]);
			});

			test("dictating through the desktop, chosen while the phone listens, ends it, with the words typed once", async () => {
				const before = await listen({ settings: { quietSeconds: 10 } });
				await phone!.evaluate(`localStorage.setItem("timber-phone-dictation", JSON.stringify({ quietSeconds: 10, throughDesktop: true }))`);
				await fire("result", [["hello", false]]);
				await idle();
				await fire("result", [["hello world", false]]);
				expect(await calls()).toEqual([["start", "abort"]]);
				await onlyTyped(before, ["hello"]);
			});

			test("a start still waiting never happens once the page is put away, or the screen is left", async () => {
				await listen({ settings: { quietSeconds: 10 } });
				await phone!.evaluate(`window.neverEnds = true`);
				await phone!.tap(".mic");
				await idle();
				await phone!.tap(".mic");
				await away(true);
				await idle();
				await away(false);
				await phone!.tap(".mic");
				await reopen();
				// Past the limit on the last end, when the start that waited would have run.
				await passTime(phone!, END_LIMIT_MS + 300);
				expect(await recognizers()).toBe(1);
			});
		});

		test("a key of the row ends listening and goes after the words, and Stop interrupts before them", async () => {
			const before = await listen({ settings: { quietSeconds: 10 } });
			await fire("result", [["rm everything", true]]);
			await phone!.tap(`[data-key="esc"]`);
			await idle();
			await phone!.tap(".mic");
			await fire("result", [["again", true]]);
			await heard("again");
			await phone!.tap(".stop");
			await idle();
			await onlyTyped(before, ["rm everything", "\x1b", "\x03", "again"]);
		});
	});
});
