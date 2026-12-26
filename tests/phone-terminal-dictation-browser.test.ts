import { describe, expect, test } from "bun:test";
import { browserPath } from "./support/browser";
import { phone, startBridge, agent, showKeyboard, typedUntil, type OpenOptions, openAgent, setUpPhoneTerminal } from "./support/phone-terminal";

/* The phone's Terminal screen: dictation with the phone's own recognizer. What it runs on: ./support/phone-terminal.ts. */

setUpPhoneTerminal();

describe.skipIf(browserPath === null)("a terminal on the phone", () => {
	describe("dictation", () => {
		const mic = () => phone!.evaluate<[string | null, string | null, string]>(`(() => { const mic = document.querySelector(".mic"); return [mic.getAttribute("aria-label"), mic.getAttribute("aria-pressed"), mic.className]; })()`);
		const line = () => phone!.evaluate<string[]>(`[...document.querySelectorAll(".terminal-input .dictation-line:not(.direct-heard)")].map(each => each.textContent)`);
		const fire = (kind: "result" | "error" | "end", detail?: unknown) => phone!.evaluate(`window.fire(${JSON.stringify(kind)}, ${JSON.stringify(detail ?? null)})`);
		const calls = () => phone!.evaluate<string[][]>(`window.recognizers.map(each => each.calls)`);
		const heard = (text: string) => phone!.until(`document.querySelector(".direct-heard")?.textContent === ${JSON.stringify(text)}`, `the line over the keys showed ${text}`);
		const idle = () => phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "false"`, "the microphone went idle");
		/** Waits for these writes since `before`, and that nothing follows them, not even after the quiet time. */
		const onlyTyped = async (before: number, writes: string[]) => {
			await typedUntil(before + writes.length);
			await Bun.sleep(1500);
			expect(agent().typed.slice(before)).toEqual(writes);
		};
		/** Opens the session, waits for the keys, and taps the microphone. */
		async function listen(options: OpenOptions = {}): Promise<number> {
			await openAgent(startBridge().link, options);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			const before = agent().typed.length;
			await phone!.tap(".mic");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "true"`, "the microphone showed listening");
			return before;
		}

		test("shows the words as they are heard, and types them once at the cursor after the quiet time, where they wait for Enter", async () => {
			const before = await listen();
			expect(await mic()).toEqual(["Recording. Tap to stop", "true", "mic"]);
			expect(await line()).toEqual(["Listening. Stops after 1 second of quiet, or tap the microphone."]);
			expect(await calls()).toEqual([["start"]]);

			await fire("result", [["hello wor", false]]);
			await fire("result", [["hello world", true]]);
			await fire("result", [["hello world", true], [" again", false]]);
			await onlyTyped(before, ["hello world again"]);
			expect((await mic()).slice(0, 2)).toEqual(["Dictate", "false"]);
			expect(await phone!.evaluate(`document.querySelectorAll(".terminal-input [role=status]").length`)).toBe(0);
			expect((await calls())[0]).toEqual(["start", "abort"]);
			await phone!.tap("[data-key=enter]");
			expect((await typedUntil(before + 2)).slice(before + 1)).toEqual(["\r"]);
		});

		test("tapping the microphone again stops listening, and the words go to the cursor with no Enter", async () => {
			const before = await listen({ settings: { quietSeconds: 10 } });
			await fire("result", [["not yet", false]]);
			await phone!.tap(".mic");
			await idle();
			await onlyTyped(before, ["not yet"]);
			expect((await calls())[0]).toEqual(["start", "abort"]);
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
				await Bun.sleep(400);
				await fire("end");
				await Bun.sleep(300);
				expect(await phone!.evaluate(`window.recognizers.length`)).toBe(1);
				expect((await mic())[1]).toBe("false");
			});

			test("a start that throws while the previous recognition is ending leaves the button honest", async () => {
				const before = await listen({ settings: { quietSeconds: 10 } });
				await fire("result", [["one", false]]);
				await Bun.sleep(350);
				await phone!.evaluate(`window.startThrows = true`);
				await fire("end");
				await Bun.sleep(200);
				// Still listening, as the quiet timer will end it; a tap stops it and keeps the words.
				expect((await mic())[1]).toBe("true");
				await phone!.tap(".mic");
				await idle();
				expect((await typedUntil(before + 1)).slice(before)).toEqual(["one"]);
				// Starting again while the browser still refuses is told, and the button is idle.
				await phone!.tap(".mic");
				await phone!.until(`document.querySelector(".terminal-input [role=status]")?.textContent?.length > 0`, "the problem was told");
				expect((await mic())[1]).toBe("false");
			});

			test("two taps in the same instant start and stop once, with nothing sent", async () => {
				await openAgent(startBridge().link);
				await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
				const before = agent().typed.length;
				await phone!.evaluate(`(() => { const mic = document.querySelector(".mic"); mic.click(); mic.click(); })()`);
				await Bun.sleep(300);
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
			await phone!.tap(".mic");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "true"`, "listening again");
			expect(await line()).toEqual(["Listening. Stops after 1 second of quiet, or tap the microphone."]);
			await fire("error", "no-speech");
			expect((await mic())[1]).toBe("true");
		});

		test("when the recognizer ends by itself it is started again after the words so far, and the quiet time still runs out", async () => {
			const before = await listen();
			await fire("result", [["one", true]]);
			// Not at once: a recognition that ends as soon as it began is not begun again.
			await Bun.sleep(350);
			await fire("end");
			await phone!.until(`window.recognizers.length === 2`, "a second recognition started");
			expect(await calls()).toEqual([["start"], ["start"]]);
			await fire("result", [["two", false]]);
			await onlyTyped(before, ["one two"]);
		});

		test("a recognizer that ends as soon as it began is not started again, and silence types nothing", async () => {
			const before = await listen();
			await fire("end");
			// Past the quiet time of 1 second, it still waits for a first word.
			await Bun.sleep(1500);
			expect((await mic())[1]).toBe("true");
			// The wait for a first word is 8 seconds: then listening ends.
			await Bun.sleep(7000);
			expect((await mic())[1]).toBe("false");
			expect(await calls()).toEqual([["start", "abort"]]);
			expect(agent().typed.length).toBe(before);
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
