import { describe, expect, test } from "bun:test";
import { browserPath } from "./support/browser";
import { EMPTY, connectionShown, onScreen, pairWith, phone, savedDesktop, setUpPhonePage, startBridge } from "./support/phone-page";

/*
 * The connection log on the phone page as it ships (issue 824), over the real bridge in headless Chrome: opened from
 * the connection label, over the screen it was opened from, copied, and read on Welcome after the phone was removed.
 */

setUpPhonePage();

const events = () => phone!.evaluate<string[]>(`[...document.querySelectorAll(".log-line")].map(line => line.dataset.event + " " + line.dataset.reason)`);
const gone = () => phone!.until(`!document.querySelector("[data-screen=connection-log]")`, "the log closed");

describe.skipIf(browserPath === null)("the phone's connection log", () => {
	test("opens from the connection label, says how the desktop was lost, copies, and holds no key or token", async () => {
		const { bridge, link } = startBridge({ handlers: EMPTY });
		const offered = link();
		await pairWith(offered);
		await onScreen("workspace");
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Live"`, "the phone connected");
		// The label is 44px to tap, and stays inside the header.
		const label = await phone!.evaluate<{ width: number; height: number; header: number }>(`(() => {
			const box = document.querySelector("[data-connection]").getBoundingClientRect();
			return { width: box.width, height: box.height, header: document.querySelector(".header").getBoundingClientRect().height };
		})()`);
		expect(label.width).toBeGreaterThanOrEqual(44);
		expect(label.height).toBe(44);

		bridge.stop();
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Not connected"`, "the page lost the desktop");
		expect(await phone!.evaluate(`document.querySelector(".header").getBoundingClientRect().height`)).toBe(label.header);
		await phone!.tap("[data-connection]");
		await onScreen("connection-log");
		await phone!.until(`document.querySelector(".log-line[data-event=retry]")`, "a try that failed showed while the log is open");
		const shown = await events();
		expect(shown.at(-1)).toBe("connect connected");
		expect(shown.at(-2)).toBe("lost closed");
		expect(shown[0]).toBe("retry noSocket");
		// The screen under it is still there, and the page itself does not scroll.
		expect(await phone!.evaluate(`document.querySelector("[data-screen=workspace]") !== null`)).toBe(true);
		expect(await phone!.evaluate(`document.documentElement.scrollHeight === window.innerHeight`)).toBe(true);

		// The page's clipboard write, caught: headless Chrome asks for a permission no test can give.
		await phone!.evaluate(`void Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async text => { window.copiedText = text; } } })`);
		await phone!.tap("[data-action=copy-log]");
		await phone!.until(`document.querySelector("[data-action=copy-log]").textContent === "Copied"`, "Copy said so");
		const copied = await phone!.evaluate<string>(`window.copiedText`);
		expect(copied).toStartWith("Timber phone connection log\nPage build: ");
		expect(copied).toContain(" lost: The connection closed.");

		const kept = await phone!.evaluate<string>(`localStorage.getItem("timber-phone-connection-log")`);
		const saved = JSON.parse((await savedDesktop())!) as Record<string, string>;
		for (const secret of [saved.deviceToken!, saved.phoneSecretKey!, saved.desktopKey!, saved.deviceId!, new URL(offered).hash.slice(1), new URL(offered).host]) {
			expect(kept).not.toContain(secret);
			expect(copied).not.toContain(secret);
		}

		await phone!.tap("[data-screen=connection-log] .back");
		await gone();
		// The phone's back gesture closes it too, and stays on the page.
		await phone!.tap("[data-connection]");
		await onScreen("connection-log");
		await Bun.sleep(100);
		await phone!.evaluate(`history.back()`);
		await gone();
		await onScreen("workspace");
	});

	test("a long log scrolls inside itself", async () => {
		const { link } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		await phone!.evaluate(`localStorage.setItem("timber-phone-connection-log", JSON.stringify(Array.from({ length: 100 }, (_, at) => ({ at, until: at, times: 1, reason: at % 2 ? "closed" : "connected" }))))`);
		await phone!.tap("[data-connection]");
		await onScreen("connection-log");
		expect(await phone!.evaluate(`document.querySelectorAll(".log-line").length`)).toBe(100);
		expect(await phone!.evaluate(`(() => { const list = document.querySelector(".log-lines"); return list.scrollHeight > list.clientHeight; })()`)).toBe(true);
		for (const way of ["upright", "sideways"] as const) {
			await phone!.turn(way);
			expect(await phone!.evaluate(`document.documentElement.scrollHeight === window.innerHeight`)).toBe(true);
		}
	});

	test("a removed phone reads why on Welcome, where there is no connection label", async () => {
		const { bridge, link } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		// A tab on an iPhone loads once more after pairing (issue 860), so Workspace can show before it is connected again.
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Live"`, "the phone connected");
		expect(await connectionShown()).toBe("Live");
		bridge.revoke(JSON.parse((await savedDesktop())!).deviceId as string);
		await onScreen("welcome");
		// Sideways the button fits beside Try the demo: Welcome still shows everything without scrolling.
		await phone!.turn("sideways");
		expect(await phone!.evaluate(`(() => { const screen = document.querySelector("[data-screen=welcome]"); return screen.scrollHeight <= screen.clientHeight; })()`)).toBe(true);
		await phone!.turn("upright");
		await phone!.tap("[data-open=connection-log]");
		await onScreen("connection-log");
		expect(await events()).toEqual(["revoked removed", "connect connected"]);
	});
});
