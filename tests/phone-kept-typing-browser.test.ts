import { describe, expect, test } from "bun:test";
import { browserPath } from "./support/browser";
import { agentId, bridge, hasKeyboard, hiddenAsked, hideInput, keysOn, onScreen, openSession, phone, placeOf, setUpDirectTyping, shellId, startBridge, tapAt, typed, wrote } from "./support/phone-direct";

/* Issue 1165 end to end: typing while the phone is not connected. What it runs on: ./support/phone-direct.ts. */

setUpDirectTyping();

const KEEPS_NOTHING = `localStorage.setItem("timber-phone-terminal-keep-typing", "off");`;
const kept = () => phone!.evaluate<string | null>(`document.querySelector(".kept-words")?.textContent ?? null`);
const keptIs = (words: string) => phone!.until(`document.querySelector(".kept-words")?.textContent === ${JSON.stringify(words)}`, `it kept: ${words}`);
const stored = () => phone!.evaluate<string[]>(`Object.keys(localStorage).filter(key => key.startsWith("timber-phone-kept-typing:"))`);
const fieldOff = () => phone!.evaluate<boolean>(`document.querySelector("#terminal-typing").disabled`);

/** The page loads again, and comes back to the session. */
async function reloaded(): Promise<void> {
	await phone!.evaluate(`window.beforeReload = true; setTimeout(() => location.reload(), 0)`);
	await phone!.until(`window.beforeReload === undefined && document.readyState === "complete"`, "the page loaded again");
	await onScreen("terminal");
	await keysOn();
}

/** On a session, then the connection is lost with the keyboard up. */
async function loseConnection(session: string): Promise<ReturnType<typeof startBridge>> {
	const started = startBridge();
	await openSession(started.link, session);
	// The answer goes out before the socket closes, so the page has it first.
	for (let round = 0; round < 300 && hiddenAsked === 0; round += 1) await Bun.sleep(20);
	await Bun.sleep(20);
	await tapAt(await placeOf(null));
	bridge!.stop();
	await phone!.until(`document.querySelector(".stop:disabled")`, "the connection was lost");
	return started;
}

describe.skipIf(browserPath === null)("typing while not connected (issue 1165)", () => {
	test("is kept through a reload, for its session only, and one tap types it once, without Enter", async () => {
		const { port, pairing } = await loseConnection(agentId);
		expect([await hasKeyboard(), await fieldOff()]).toEqual([true, false]);
		await phone!.type("fix the");
		await phone!.press("Enter");
		await phone!.type(" tesst");
		await phone!.press("Backspace");
		await phone!.press("Backspace");
		await phone!.type("t");
		await keptIs("fix the test");
		expect(await phone!.evaluate(`document.querySelector("[data-kept=send]")`)).toBeNull();
		startBridge({ port, pairing });
		await phone!.until(`document.querySelector("[data-kept=send]")`, "Send showed");
		expect([typed[0], await kept()]).toEqual([[], "fix the test"]);

		await reloaded();
		await keptIs("fix the test");
		// Another session shows nothing of it.
		await phone!.tap(".terminal-header .back");
		await onScreen("worktree");
		await phone!.tap(`[data-session="${shellId}"]`);
		await onScreen("terminal");
		await keysOn();
		expect(await kept()).toBeNull();
		await phone!.tap(".terminal-header .back");
		await onScreen("worktree");
		await phone!.tap(`[data-session="${agentId}"]`);
		await onScreen("terminal");
		await keysOn();
		await phone!.tap("[data-kept=send]");
		await wrote(0, "\x1b[200~fix the test\x1b[201~");
		expect([typed[1], await kept(), await stored()]).toEqual([[], null, []]);
		await reloaded();
		expect([typed[0]!.length, await kept()]).toEqual([1, null]);
	});

	test("Discard throws it away, its buttons are 44px upright and sideways, and typing after the reconnect goes to the terminal", async () => {
		const { port, pairing } = await loseConnection(shellId);
		await phone!.type("rm");
		await keptIs("rm");
		startBridge({ port, pairing });
		await phone!.until(`document.querySelector("[data-kept=send]")`, "Send showed");
		expect(await hasKeyboard()).toBe(true);
		await phone!.type("x");
		await wrote(1, "x");
		for (const way of ["upright", "sideways"] as const) {
			await phone!.turn(way);
			expect(await phone!.evaluate(`[...document.querySelectorAll(".kept-line button")].map(each => each.getBoundingClientRect()).every(({ width, height, right }) => width >= 44 && height >= 44 && right <= innerWidth) && document.documentElement.scrollHeight <= innerHeight`)).toBe(true);
		}
		await phone!.tap("[data-kept=discard]");
		expect([typed[1], await kept(), await stored()]).toEqual([["x"], null, []]);
	});

	test("nothing is kept while the program hides its input", async () => {
		hideInput();
		await loseConnection(shellId);
		expect(await fieldOff()).toBe(true);
		await phone!.type("hunter2");
		expect([await kept(), await stored()]).toEqual([null, []]);
	});

	test("a removed phone has nothing left of it", async () => {
		const { port, pairing } = await loseConnection(agentId);
		await phone!.type("secret plan");
		await keptIs("secret plan");
		for (const device of pairing.list()) pairing.revoke(device.id);
		startBridge({ port, pairing });
		await onScreen("welcome");
		expect(await stored()).toEqual([]);
	});

	test("with the switch off the field is off, and the desktop is asked nothing", async () => {
		await openSession(startBridge().link, agentId, KEEPS_NOTHING);
		await tapAt(await placeOf(null));
		bridge!.stop();
		await phone!.until(`document.querySelector(".stop:disabled")`, "the connection was lost");
		expect([await fieldOff(), await phone!.evaluate(`document.querySelector(".keyboard-toggle").disabled`), await kept(), hiddenAsked]).toEqual([true, true, null, 0]);
	});
});
