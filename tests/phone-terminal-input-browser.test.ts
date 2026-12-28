import { afterEach, describe, expect, test } from "bun:test";
import { FOOT_KEYS } from "../src/phone/terminal-keys";
import { browserPath } from "./support/browser";
import { repository, terminals, standIns, phone, stopBridge, startBridge, showing, agent, showKeyboard, typedUntil, openAgent, setUpPhoneTerminal } from "./support/phone-terminal";

/* The phone's Terminal screen: the key row, Enter, and the keyboard button. The dictation settings and dictation through the desktop are in ./phone-terminal-microphone-browser.test.ts. What it runs on: ./support/phone-terminal.ts. */

setUpPhoneTerminal();

describe.skipIf(browserPath === null)("a terminal on the phone", () => {
	describe("the key row (issue 809)", () => {
		const pressed = (key: string) => phone!.evaluate<string | null>(`document.querySelector('[data-key="${key}"]').getAttribute("aria-pressed")`);

		test("holds File, Enter, voice and every key, each at least 44 by 44, which scroll sideways in a row beside the keyboard button", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			const boxes = await phone!.evaluate<{ key: string | null; width: number; height: number; name: string | null }[]>(`[...document.querySelectorAll(".key-row button")].map(key => { const box = key.getBoundingClientRect(); return { key: key.dataset.key ?? key.className, width: box.width, height: box.height, name: key.getAttribute("aria-label") }; })`);
			expect(boxes.map(box => box.key)).toEqual(FOOT_KEYS.slice(0, -1).map(key => key === "voice" ? "mic" : key));
			// The three that were beside the text box show without scrolling (issue 1157).
			expect(await phone!.evaluate(`[...document.querySelectorAll(".attach, [data-key=enter], .mic")].every(key => key.getBoundingClientRect().right <= document.querySelector(".key-row").getBoundingClientRect().right)`)).toBe(true);
			for (const box of boxes) {
				expect([box.key, box.width >= 44, box.height >= 44, (box.name?.length ?? 0) > 0]).toEqual([box.key, true, true, true]);
			}
			const row = await phone!.evaluate<{ scrolls: boolean; toggleOutside: boolean; toggle: number[] }>(`(() => {
				const row = document.querySelector(".key-row"), toggle = document.querySelector(".keyboard-toggle").getBoundingClientRect(), box = row.getBoundingClientRect();
				return { scrolls: row.scrollWidth > row.clientWidth, toggleOutside: !row.contains(document.querySelector(".keyboard-toggle")) && toggle.left >= box.right - 0.5, toggle: [toggle.width, toggle.height, toggle.right] };
			})()`);
			expect(row.scrolls).toBe(true);
			expect(row.toggleOutside).toBe(true);
			expect(row.toggle[0]).toBeGreaterThanOrEqual(44);
			expect(row.toggle[1]).toBeGreaterThanOrEqual(44);
			expect(row.toggle[2]).toBeLessThanOrEqual(390);
			// The row scrolls sideways under a finger.
			await phone!.evaluate(`document.querySelector(".key-row").scrollLeft = 10000`);
			expect(await phone!.evaluate(`document.querySelector(".key-row").scrollLeft`)).toBeGreaterThan(0);
		});

		test("the new keys type straight into the terminal, and Alt is held like Ctrl", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			// An earlier test left application cursor keys on in the shared stand-in agent.
			agent().print("\x1b[?1lcursor-keys-normal\r\n");
			await showing("cursor-keys-normal");
			const before = agent().typed.length;
			const tapKeys = async (keys: string[]) => {
				for (const key of keys) {
					await phone!.evaluate(`document.querySelector('[data-key="${key}"]').scrollIntoView({ inline: "center" })`);
					await phone!.tap(`[data-key="${key}"]`);
				}
			};
			await tapKeys(["shift-tab", "page-up", "page-down", "home", "end", "pipe", "tilde", "slash", "hyphen", "enter", "space", "backspace", "delete", "ctrl-d", "ctrl-z", "ctrl-r", "ctrl-a", "ctrl-e", "ctrl-w", "ctrl-u", "ctrl-l"]);
			expect((await typedUntil(before + 21)).slice(before)).toEqual(["\x1b[Z", "\x1b[5~", "\x1b[6~", "\x1b[H", "\x1b[F", "|", "~", "/", "-", "\r", " ", "\x7f", "\x1b[3~", "\x04", "\x1a", "\x12", "\x01", "\x05", "\x17", "\x15", "\x0c"]);

			// Alt held, then one character typed: ESC and the character.
			await tapKeys(["alt"]);
			expect(await pressed("alt")).toBe("true");
			await showKeyboard();
			await phone!.type("f");
			expect((await typedUntil(before + 22)).slice(before + 21)).toEqual(["\x1bf"]);
			expect(await pressed("alt")).toBe("false");
			// A character the key does not allow goes as it is, and Alt lets go.
			await tapKeys(["alt"]);
			await phone!.type("é");
			expect((await typedUntil(before + 23)).slice(before + 22)).toEqual(["é"]);
			expect(await pressed("alt")).toBe("false");
			// Alt and a row key: ESC and its byte. Ctrl lets Alt go and the reverse; a held one lets go when pressed again.
			await tapKeys(["alt", "pipe"]);
			expect((await typedUntil(before + 24)).slice(before + 23)).toEqual(["\x1b|"]);
			await tapKeys(["alt", "ctrl"]);
			expect([await pressed("alt"), await pressed("ctrl")]).toEqual(["false", "true"]);
			await tapKeys(["alt"]);
			expect([await pressed("alt"), await pressed("ctrl")]).toEqual(["true", "false"]);
			await tapKeys(["alt"]);
			expect(await pressed("alt")).toBe("false");
			// Any other key lets Alt go and acts as usual.
			await tapKeys(["alt", "up"]);
			expect(await pressed("alt")).toBe("false");
			expect((await typedUntil(before + 25)).slice(before + 24)).toEqual(["\x1b[A"]);
			// Alt and Enter is a line break to an agent, and lets Alt go.
			await tapKeys(["alt", "enter"]);
			expect(await pressed("alt")).toBe("false");
			expect((await typedUntil(before + 26)).slice(before + 25)).toEqual(["\x1b\r"]);
		});
	});

	describe("Enter reaches an agent as Enter (issue 865)", () => {
		/** What the stand-in agent has been sent since `before`, after the late carriage return had its pause. */
		const sentSince = async (before: number, count: number) => {
			const writes = (await typedUntil(before + count)).slice(before);
			await Bun.sleep(250);
			return { writes, extra: agent().typed.length - before - count };
		};
		const bracketing = (on: boolean) => agent().print(on ? "\x1b[?2004hbracketed-on\r\n" : "\x1b[?2004lbracketed-off\r\n");
		/** Turns the mode off again when each test ends: the stand-in agent is shared. */
		afterEach(() => bracketing(false));
		const ready = async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			bracketing(true);
			await showing("bracketed-on");
		};
		const typeAndEnter = async (text: string) => {
			await phone!.evaluate(`document.querySelector("#terminal-typing").focus()`);
			await phone!.type(text);
			await phone!.tap("[data-key=enter]");
		};

		test("long text is one bracketed paste, and the carriage return is a write after it", async () => {
			await ready();
			const before = agent().typed.length;
			await typeAndEnter("fix the bug");
			expect(await sentSince(before, 2)).toEqual({ writes: ["\x1b[200~fix the bug\x1b[201~", "\r"], extra: 0 });
		});

		test("one character is a key, and then the carriage return", async () => {
			await ready();
			const before = agent().typed.length;
			await typeAndEnter("1");
			expect(await sentSince(before, 2)).toEqual({ writes: ["1", "\r"], extra: 0 });
		});

		test("with nothing typed it is the carriage return alone", async () => {
			await ready();
			const before = agent().typed.length;
			await phone!.tap("[data-key=enter]");
			expect(await sentSince(before, 1)).toEqual({ writes: ["\r"], extra: 0 });
		});

		test("is the same after a reconnect, which draws the mode again from the snapshot", async () => {
			const first = startBridge();
			await openAgent(first.link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			bracketing(true);
			await showing("bracketed-on");
			stopBridge();
			await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the screen said it lost the desktop");
			startBridge({ port: first.port, pairing: first.pairing });
			await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on again");
			const before = agent().typed.length;
			await typeAndEnter("after the reconnect");
			expect(await sentSince(before, 2)).toEqual({ writes: ["\x1b[200~after the reconnect\x1b[201~", "\r"], extra: 0 });
		});

		test("a shell with bracketed paste on gets what is typed as it is typed, not as a paste", async () => {
			const shell = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 80, rows: 24 });
			if (shell.outcome !== "opened") throw new Error("no shell");
			const standIn = standIns.at(-1)!;
			await openAgent(startBridge().link, {}, shell.session.id);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			standIn.print("\x1b[?2004hshell-bracketed\r\n");
			await showing("shell-bracketed");
			await typeAndEnter("ls -la");
			await typeAndEnter("y");
			for (let round = 0; round < 200 && standIn.typed.length < 4; round += 1) await Bun.sleep(10);
			await Bun.sleep(250);
			expect(standIn.typed).toEqual(["ls -la", "\r", "y", "\r"]);
		});
	});

	describe("the keyboard button, the gap, and Clear (issue 865)", () => {
		const bottoms = () => phone!.evaluate<{ gap: number; padding: string; open: string | undefined }>(`(() => {
			const key = document.querySelector(".key").getBoundingClientRect();
			return { gap: visualViewport.height - key.bottom, padding: getComputedStyle(document.querySelector(".terminal-input")).paddingBottom, open: document.querySelector("[data-screen=terminal]").dataset.keyboard };
		})()`);
		const keyboardOpen = async (pixels: number) => {
			await phone!.keyboard(pixels);
			await phone!.until(`(document.querySelector("[data-screen=terminal]").dataset.keyboard === "open") === ${pixels > 0}`, "the screen knew the keyboard state");
		};
		const toggle = () => phone!.evaluate<{ label: string | null; disabled: boolean; width: number; height: number; svg: string }>(`(() => { const button = document.querySelector(".keyboard-toggle"), box = button.getBoundingClientRect(); return { label: button.getAttribute("aria-label"), disabled: button.disabled, width: box.width, height: box.height, svg: button.querySelector("svg path:last-child").getAttribute("d") }; })()`);

		test("with the keyboard open the keys sit within 8px of the visible bottom, and the home bar's padding returns when it closes", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			await phone!.turn("upright");
			expect((await bottoms()).padding).toBe("34px");
			await keyboardOpen(300);
			const open = await bottoms();
			expect(open.padding).toBe("0px");
			expect(open.gap).toBeGreaterThanOrEqual(0);
			expect(open.gap).toBeLessThanOrEqual(8);
			await keyboardOpen(0);
			const closed = await bottoms();
			expect(closed.padding).toBe("34px");
			expect(closed.gap - 34).toBeLessThanOrEqual(8);
		});

		test("the keyboard button shows or hides the keyboard from the keyboard's state, never from focus, and the page does not scroll", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			await phone!.turn("upright");
			const closed = await toggle();
			expect(closed).toMatchObject({ label: "Show keyboard", disabled: false });
			expect(closed.width).toBeGreaterThanOrEqual(44);
			expect(closed.height).toBeGreaterThanOrEqual(44);
			const focused = () => phone!.evaluate<boolean>(`document.activeElement === document.querySelector("#terminal-typing")`);
			// Show: focus inside the tap.
			await phone!.tap(".keyboard-toggle");
			expect(await focused()).toBe(true);
			expect(await phone!.evaluate(`[scrollX, scrollY]`)).toEqual([0, 0]);
			await keyboardOpen(300);
			const open = await toggle();
			expect(open.label).toBe("Hide keyboard");
			expect(open.svg).not.toBe(closed.svg);
			// Hide: blur.
			await phone!.tap(".keyboard-toggle");
			expect(await focused()).toBe(false);
			await keyboardOpen(0);
			// Focus kept with the keyboard hidden (Android's back button): the button still says Show, and a tap makes the field take focus again.
			await phone!.evaluate(`document.querySelector("#terminal-typing").focus()`);
			expect((await toggle()).label).toBe("Show keyboard");
			await phone!.evaluate(`window.focusEvents = 0; document.querySelector("#terminal-typing").addEventListener("focus", () => window.focusEvents += 1)`);
			await phone!.tap(".keyboard-toggle");
			expect(await phone!.evaluate(`window.focusEvents`)).toBe(1);
			expect(await focused()).toBe(true);
			expect(await phone!.evaluate(`[scrollX, scrollY]`)).toEqual([0, 0]);
		});

		test("is off with the keys when the desktop is not connected and what is typed is not kept", async () => {
			const first = startBridge();
			await openAgent(first.link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			// With the switch of issue 1165 on, the button stays on (tests/phone-kept-typing-browser.test.ts).
			await phone!.evaluate(`localStorage.setItem("timber-phone-terminal-keep-typing", "off")`);
			stopBridge();
			await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the screen said it lost the desktop");
			expect((await toggle()).disabled).toBe(true);
			expect(await phone!.evaluate(`[...document.querySelectorAll(".key")].every(key => key.disabled)`)).toBe(true);
		});

		test("Clear while listening stops listening and drops the words", async () => {
			await openAgent(startBridge().link, { settings: { quietSeconds: 10 } });
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			const before = agent().typed.length;
			await phone!.tap(".mic");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "true"`, "listening");
			await phone!.evaluate(`window.fire("result", [["say this", false]])`);
			await phone!.until(`document.querySelector(".direct-heard")?.textContent === "say this"`, "the words showed");
			await phone!.tap("[data-key=clear]");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "false"`, "listening stopped");
			await Bun.sleep(1400);
			// Only Clear's own bytes, which empty the prompt.
			expect(agent().typed.slice(before)).toEqual(["\x05\x15"]);
		});

		test("the microphone is filled with the error color while recording, and its label says so", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			const look = () => phone!.evaluate<string[]>(`(() => { const mic = document.querySelector(".mic"), style = getComputedStyle(mic); return [mic.getAttribute("aria-label"), style.backgroundColor, style.color]; })()`);
			const idle = await look();
			expect(idle[0]).toBe("Dictate");
			await phone!.tap(".mic");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-label") === "Recording. Tap to stop"`, "listening");
			const recording = await look();
			expect(recording[0]).toBe("Recording. Tap to stop");
			expect(recording[1]).toBe(await phone!.evaluate(`(() => { const probe = document.createElement("i"); probe.style.color = "var(--error)"; document.body.append(probe); const color = getComputedStyle(probe).color; probe.remove(); return color; })()`));
			expect(recording[1]).not.toBe(idle[1]);
		});
	});
});
