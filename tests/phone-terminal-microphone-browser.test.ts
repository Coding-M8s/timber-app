import { describe, expect, test } from "bun:test";
import { createPhoneClips } from "../src/bun/phone-clips";
import type { DictationSettings } from "../src/phone/dictation";
import { type SpeechStatus, clipBytes } from "../src/shared/speech";
import { browserPath } from "./support/browser";
import { repository, agentId, bridge, phone, startBridge, onScreen, agent, typedUntil, QUIET, pairToWorkspace, openSettings, openAgent, setUpPhoneTerminal } from "./support/phone-terminal";

/* The phone's Terminal screen: dictation, in the browser's settings and through the desktop. What it runs on: ./support/phone-terminal.ts. */

setUpPhoneTerminal();

describe.skipIf(browserPath === null)("a terminal on the phone", () => {
	// The two dictation tests that need no recognizer are here, so the dictation file stays short enough for a CI shard.
	describe("dictation", () => {
		test("over plain http there is no microphone and no dictation settings, though the browser has a recognizer", async () => {
			const { link, port } = startBridge();
			// The offer names its own address, and the page reads it against the address bar's: both say timber.test.
			const payload = JSON.parse(Buffer.from(link.split("#")[1]!, "base64url").toString("utf8"));
			const named = `timber.test:${port}`;
			const offer = Buffer.from(JSON.stringify({ ...payload, endpoint: named })).toString("base64url");
			await pairToWorkspace(`http://${named}/#${offer}`, { settings: { ...QUIET, throughDesktop: true }, flags: ["--host-resolver-rules=MAP timber.test 127.0.0.1"] });
			expect(await phone!.evaluate(`[isSecureContext, location.protocol, typeof webkitSpeechRecognition]`)).toEqual([false, "http:", "function"]);
			expect(await phone!.evaluate(`location.port`)).toBe(String(port));
			await openSettings();
			expect(await phone!.evaluate(`document.querySelectorAll("[data-dictation]").length`)).toBe(0);
			await phone!.tap("button.back");
			await onScreen("workspace");
			const row = `button[data-path="${repository.worktrees[1]!.path}"]`;
			await phone!.until(`document.querySelector(${JSON.stringify(row)})`, "the worktrees showed");
			await phone!.tap(row);
			await onScreen("worktree");
			await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
			await phone!.tap(`[data-session="${agentId}"]`);
			await onScreen("terminal");
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			expect(await phone!.evaluate(`document.querySelectorAll(".mic").length`)).toBe(0);
			expect(await phone!.evaluate(`[...document.querySelectorAll(".key-row button")].slice(0, 3).map(button => button.dataset.key ?? button.className)`)).toEqual(["attach", "enter", "ctrl"]);
		});

		test("the Settings rows save the phone's choice of pause, by the slider and the box", async () => {
			await pairToWorkspace(startBridge().link, { settings: null });
			await openSettings();
			const saved = () => phone!.evaluate<{ quietSeconds: number }>(`JSON.parse(localStorage.getItem("timber-phone-dictation"))`);
			const box = () => phone!.evaluate<string>(`document.querySelector("#dictation-seconds").value`);
			await phone!.until(`document.querySelector("[data-dictation=settings]")`, "the dictation rows showed");
			expect(await phone!.evaluate(`localStorage.getItem("timber-phone-dictation")`)).toBeNull();
			expect(await phone!.evaluate(`[document.querySelector("#dictation-send-title"), document.querySelector("label[for=dictation-slider]").textContent, document.querySelector(".dictation-unit").textContent]`))
				.toEqual([null, "Pause before listening stops", "seconds"]);
			expect(await box()).toBe("2");

			await phone!.evaluate(`(() => {
				const slider = document.querySelector("#dictation-slider");
				Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(slider, "5");
				slider.dispatchEvent(new Event("input", { bubbles: true }));
			})()`);
			expect(await saved()).toEqual({ quietSeconds: 5 });
			expect(await box()).toBe("5");

			const enterBox = async (text: string) => {
				await phone!.tap("#dictation-seconds");
				await phone!.evaluate(`document.querySelector("#dictation-seconds").select()`);
				await phone!.type(text);
				await phone!.evaluate(`document.querySelector("#dictation-seconds").blur()`);
			};
			await enterBox("3.775");
			expect((await saved()).quietSeconds).toBe(3.775);
			expect(await box()).toBe("3.775");
			await enterBox("abc");
			expect((await saved()).quietSeconds).toBe(3.775);
			expect(await box()).toBe("3.775");
			await enterBox("99");
			expect((await saved()).quietSeconds).toBe(10);
			expect(await box()).toBe("10");
			await phone!.tap("#dictation-seconds");
			await phone!.evaluate(`document.querySelector("#dictation-seconds").select()`);
			await phone!.type("1.5");
			await phone!.evaluate(`document.querySelector("#dictation-seconds").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))`);
			expect((await saved()).quietSeconds).toBe(1.5);
			expect(await phone!.evaluate(`document.querySelector("#dictation-seconds").value`)).toBe("1.5");
		});
	});

	describe("dictation through the desktop (issue 829)", () => {
		const THROUGH: DictationSettings = { ...QUIET, throughDesktop: true };
		const mic = () => phone!.evaluate<[string | null, string | null]>(`(() => { const mic = document.querySelector(".mic"); return [mic.getAttribute("aria-label"), mic.getAttribute("aria-pressed")]; })()`);
		const lineIs = (text: string) => phone!.until(`document.querySelector(".dictation-line")?.textContent === ${JSON.stringify(text)}`, `the line said ${text}`);
		const hear = (seconds: number, level: number) => phone!.evaluate(`window.hear(${seconds}, ${level})`);
		const live = () => phone!.evaluate<number>(`window.microphone.live`);

		/** A desktop whose speech to text stands at `status` and answers each clip with `words`, once `go` is called when it is held. */
		function desktop(status: SpeechStatus = { kind: "ready" }, held = false) {
			const clips: number[] = [];
			const asked = Promise.withResolvers<void>();
			const cancelled = Promise.withResolvers<void>();
			let go = () => {};
			const waits = held ? new Promise<void>(resolve => { go = resolve; }) : Promise.resolve();
			const { link } = startBridge({
				handlers: { speechStatus: async () => status },
				clips: createPhoneClips({
					status: async () => status,
					transcribe: async ({ audio }) => {
						clips.push(clipBytes(audio));
						asked.resolve();
						await waits;
						return { outcome: "words", text: "run the tests" };
					},
					cancel: () => cancelled.resolve(),
				}),
			});
			return { link, clips, asked: asked.promise, cancelled: cancelled.promise, go: () => go() };
		}

		async function open(link: string, settings: DictationSettings = THROUGH): Promise<number> {
			await openAgent(link, { settings });
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			return agent().typed.length;
		}

		/** Taps the microphone and says something: half a second of the room, then a second of a voice. */
		async function speak(): Promise<void> {
			await phone!.tap(".mic");
			await phone!.until(`window.microphone.node !== undefined && window.microphone.live === 1`, "the microphone opened");
			await hear(0.5, 0.001);
			await hear(1, 0.1);
			await lineIs("Listening. Stops after 1 second of quiet, or tap the microphone.");
			expect(await mic()).toEqual(["Recording. Tap to stop", "true"]);
		}

		test("records, sends the clip to the desktop after the quiet time, and the words are typed once and wait for Enter", async () => {
			const { link, clips } = desktop();
			const before = await open(link);
			await speak();
			await hear(1.1, 0.001);
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["run the tests"]);
			expect(clips).toEqual([2.6 * 32_000]);
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-label") === "Dictate"`, "the microphone went idle");
			expect([await live(), await phone!.evaluate(`window.recognizers.length`), agent().typed.length]).toEqual([0, 0, before + 1]);
			await phone!.tap("[data-key=enter]");
			expect((await typedUntil(before + 2)).slice(before + 1)).toEqual(["\r"]);
		});

		test("stopped by a second tap, the words come too", async () => {
			const { link } = desktop();
			const before = await open(link);
			await speak();
			await phone!.tap(".mic");
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["run the tests"]);
			expect(await live()).toBe(0);
		});

		test("while the desktop works the button is not red and says so, and Enter waits for the words", async () => {
			const { link, go } = desktop({ kind: "ready" }, true);
			const before = await open(link);
			await speak();
			await phone!.tap("[data-key=enter]");
			await lineIs("The desktop is turning what you said into words. Tap the microphone to cancel.");
			expect(await mic()).toEqual(["Turning speech into words. Tap to cancel", "false"]);
			expect(agent().typed.length).toBe(before);
			go();
			expect((await typedUntil(before + 2)).slice(before)).toEqual(["run the tests", "\r"]);
		});

		test("a tap while the desktop works, or leaving the screen, stops the work there", async () => {
			const { link, asked, cancelled } = desktop({ kind: "ready" }, true);
			await open(link);
			await speak();
			await phone!.tap(".mic");
			await lineIs("The desktop is turning what you said into words. Tap the microphone to cancel.");
			await asked;
			await phone!.tap(".mic");
			await cancelled;
			expect((await mic())[0]).toBe("Dictate");
			await speak();
			await phone!.tap("button.back");
			await onScreen("worktree");
			expect(await live()).toBe(0);
		});

		test("a page put away lets the microphone go, and what was said is typed with no Enter", async () => {
			const { link } = desktop();
			const before = await open(link);
			await speak();
			await phone!.evaluate(`Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange"))`);
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["run the tests"]);
			expect(await live()).toBe(0);
		});

		test("with the desktop's speech to text off, a tap says why and never opens the microphone; a blocked microphone says so", async () => {
			const { link } = desktop({ kind: "off", model: false });
			await open(link);
			await phone!.tap(".mic");
			await lineIs("Speech to text is off on the desktop. Turn it on there in Settings, Speech.");
			expect([await mic(), await phone!.evaluate(`window.microphone.opened`)]).toEqual([["Dictate", "false"], 0]);
			await phone!.close();
			bridge?.stop();
			await open(desktop().link);
			await phone!.evaluate(`window.microphoneBlocked = true`);
			await phone!.tap(".mic");
			await lineIs("The microphone is blocked for Timber in this phone's settings.");
		});

		test("the switch is off at first and the phone keeps it; off, the microphone listens as before", async () => {
			await pairToWorkspace(desktop().link, { settings: null });
			await openSettings();
			const desktopSwitch = "[data-dictation=desktop] .switch";
			await phone!.until(`document.querySelector("${desktopSwitch}")?.getAttribute("aria-checked") === "false"`, "the switch showed, off");
			await phone!.tap(desktopSwitch);
			const saved = () => phone!.evaluate<unknown>(`JSON.parse(localStorage.getItem("timber-phone-dictation"))`);
			expect(await saved()).toEqual({ quietSeconds: 2, throughDesktop: true });
			await phone!.tap(desktopSwitch);
			expect(await saved()).toEqual({ quietSeconds: 2 });
			expect(await phone!.evaluate(`document.documentElement.scrollWidth <= innerWidth`)).toBe(true);
		});
	});
});
