import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { NOT_ALLOWED_REASON, NO_OFFER_REASON, REMOVED_REASON, USED_REASON } from "../src/phone/app-parts";
import { formatCheck } from "../src/shared/phone/check";
import type { PhoneAsks } from "../src/shared/phone/settings";
import { APP_EMPTY_NOTE, APP_LOST_REASON, BROWSER_EMPTY_NOTE, LEFT_NOTE, UNREADABLE_REASON } from "../src/phone/home-screen";
import { browserPath, openPhonePage } from "./support/browser";
import { EMPTY, disconnectFromSettings, onScreen, pairWith, phone, reasonShown, root, savedDesktop, setUpPhonePage, startBridge, usePhone } from "./support/phone-page";

/*
 * The home-screen app on an iPhone (issue 860): the page as it ships, the real bridge, and headless Chrome with an
 * iPhone's user agent. A second browser with storage of its own, whose navigator.standalone is true, stands in for the
 * app, opened at the start_url of the manifest the paired tab made. Whether iOS itself honors that manifest is not
 * something Chrome can show; docs/verification.md has what a real iPhone did.
 */

setUpPhonePage();

const STANDALONE = `Object.defineProperty(navigator, "standalone", { value: true });`;
const live = () => phone!.until(`document.querySelector("[data-connection]")?.textContent === "Live"`, "the page connected");
const noteShown = () => phone!.evaluate<string | null>(`document.querySelector("[data-note=no-pairing]")?.textContent ?? null`);

/** The address the app made from the paired tab would open at. */
async function appStart(): Promise<string> {
	await phone!.until(`document.querySelector("[data-home-hint=ready]")`, "the hint showed");
	const manifests = await phone!.evaluate<string[]>(`[...document.querySelectorAll("link[rel=manifest]")].map(link => link.href)`);
	expect(manifests).toHaveLength(1);
	expect(manifests[0]).toStartWith("data:application/manifest+json,");
	return (JSON.parse(decodeURIComponent(manifests[0]!.slice(manifests[0]!.indexOf(",") + 1))) as { start_url: string }).start_url;
}

describe.skipIf(browserPath === null)("the home-screen app", () => {
	test("scan once in the tab, and the app opens paired with no code and no Confirm, stays so, and each is revoked on its own", async () => {
		const { bridge, pairing, origin, link } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		await live();
		const start = await appStart();
		expect(start).toStartWith(`${origin}/#app=`);
		expect(await phone!.evaluate(`document.querySelector("[data-home-hint]").textContent`)).toContain("tap Share, then Add to Home Screen");
		const tab = phone!;

		const app = await openPhonePage(start, { before: STANDALONE });
		try {
			usePhone(app);
			await onScreen("workspace");
			await live();
			expect(await app.evaluate(`location.href`)).toBe(`${origin}/`);
			expect(await app.evaluate(`document.querySelector("[data-home-hint]")`)).toBeNull();
			expect(pairing.list().map(each => each.name)).toEqual(["iPhone", "iPhone app"]);

			// The icon opens at the same address every time: the app is paired, so the spent code changes nothing.
			await app.open("about:blank");
			await app.open(start);
			await onScreen("workspace");
			await live();
			expect(pairing.list()).toHaveLength(2);

			// Revoke the tab: the app stays. Its storage gone, the app says why it is unpaired.
			bridge.revoke(pairing.list()[0]!.id);
			await tab.until(`document.querySelector("[data-screen=welcome]")`, "the tab was removed");
			expect(bridge.connectedIds().size).toBe(1);
			await app.evaluate(`localStorage.clear()`);
			await app.open("about:blank");
			await app.open(start);
			await app.until(`document.querySelector("#pairing-reason")`, "the app said why");
			expect(await reasonShown()).toBe(APP_LOST_REASON);
		} finally {
			usePhone(tab);
			await app.close();
		}
	});

	test("an app removed on the desktop says so on every later opening, though its icon keeps the spent code", async () => {
		const { bridge, pairing, link } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		const start = await appStart();
		await phone!.close();
		usePhone(await openPhonePage(start, { before: STANDALONE }));
		await onScreen("workspace");
		await live();
		bridge.revoke(pairing.list()[1]!.id);
		await phone!.until(`document.querySelector("#pairing-reason")`, "the app was removed");
		await phone!.open("about:blank");
		await phone!.open(start);
		await phone!.until(`document.querySelector("#pairing-reason")`, "the app said why again");
		expect(await reasonShown()).toBe(REMOVED_REASON);
	});

	test("once the code runs out the hint asks to load the page again, and Reload brings a new one", async () => {
		const { link } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		const first = await appStart();
		await phone!.evaluate(`(() => { const now = Date.now; Date.now = () => now() + 11 * 60_000; document.dispatchEvent(new Event("visibilitychange")); })()`);
		await phone!.until(`document.querySelector("[data-home-hint=expired]")`, "the code ran out");
		await phone!.tap("[data-home-hint] .button-small");
		expect(await appStart()).not.toBe(first);
	});

	test("with no code from the desktop the page has the plain manifest and no hint", async () => {
		const pairing = { ...createPhonePairing({ file: join(root, "no-code.json"), desktopName: "Test desktop" }), newHandover: () => null };
		const { origin, link } = startBridge({ handlers: EMPTY, pairing });
		await pairWith(link());
		await onScreen("workspace");
		await live();
		await phone!.until(`document.querySelector("link[rel=manifest]")`, "the manifest was linked");
		expect(await phone!.evaluate(`document.querySelector("link[rel=manifest]").href`)).toBe(`${origin}/manifest.webmanifest`);
		expect(await phone!.evaluate(`document.querySelector("[data-home-hint]")`)).toBeNull();
	});

	test("Disconnect loads the page without the app's code, and Welcome says the phone was disconnected", async () => {
		const { origin, link } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		await appStart();
		await disconnectFromSettings();
		await phone!.until(`document.querySelector("[data-note=no-pairing]")`, "Welcome said why");
		expect(await noteShown()).toBe(LEFT_NOTE);
		expect(await phone!.evaluate(`document.querySelector("link[rel=manifest]").href`)).toBe(`${origin}/manifest.webmanifest`);
	});

	test("the hint closes for good", async () => {
		const { origin, link } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		await appStart();
		await phone!.tap(`[aria-label="Close the Home Screen hint"]`);
		await phone!.until(`!document.querySelector("[data-home-hint]")`, "the hint went");
		await phone!.open(`${origin}/`);
		await live();
		await phone!.until(`document.querySelector("link[rel=manifest]")`, "the manifest was linked");
		expect(await phone!.evaluate(`document.querySelector("[data-home-hint]")`)).toBeNull();
	});

	test("an app added from an unpaired page has the plain manifest, says it has no pairing, and pairs with one Allow", async () => {
		let asks: PhoneAsks["asks"] = [];
		const { bridge, pairing, origin } = startBridge({ handlers: EMPTY, onAsks: next => (asks = next.asks) });
		usePhone(await openPhonePage(`${origin}/`));
		await phone!.until(`document.querySelector("[data-note=no-pairing]")`, "the note showed");
		expect(await noteShown()).toBe(BROWSER_EMPTY_NOTE);
		expect(await phone!.evaluate(`document.querySelector("link[rel=manifest]").href`)).toBe(`${origin}/manifest.webmanifest`);
		await phone!.close();

		usePhone(await openPhonePage(`${origin}/`, { before: STANDALONE }));
		await phone!.until(`document.querySelector("[data-note=no-pairing]")`, "the note showed");
		expect(await noteShown()).toBe(APP_EMPTY_NOTE);
		// The desktop takes no phones yet, and the page says what to do there.
		await phone!.tap(".button-main");
		await phone!.until(`document.querySelector("#pairing-reason")`, "the page said why");
		expect(await reasonShown()).toBe(NO_OFFER_REASON);

		bridge.newOffer();
		await phone!.tap(".button-main");
		await phone!.until(`document.querySelector("[data-field=check]")`, "the digits showed");
		expect(await phone!.evaluate(`document.querySelector("[data-field=check]").textContent`)).toBe(formatCheck(asks[0]!.check));
		expect(pairing.list()).toEqual([]);

		bridge.answerAsk(asks[0]!.id, false);
		await phone!.until(`document.querySelector("[data-screen=check] .field-error")`, "the no was said");
		expect(await phone!.evaluate(`document.querySelector("[data-screen=check] .field-error").textContent`)).toBe(NOT_ALLOWED_REASON);
		expect(await savedDesktop()).toBeNull();
		expect(pairing.list()).toEqual([]);

		// Cancel while Connect again is still reading the computer: nothing is asked when the answer comes.
		await phone!.evaluate(`(() => { const real = window.fetch; window.fetch = (...args) => new Promise(done => { window.answerOffer = async () => { window.fetch = real; done(await real(...args)); }; }); })()`);
		await phone!.tap(".button-main");
		await phone!.until(`window.answerOffer && document.querySelector("[data-screen=check] .check-note")`, "the computer was being read");
		await phone!.tap("[data-screen=check] .button-second");
		await onScreen("welcome");
		await phone!.evaluate(`window.answerOffer()`);
		await phone!.until(`document.querySelector("[data-screen=welcome] .button-main:not(:disabled)")`, "the page was free again");
		await Bun.sleep(300);
		expect(await phone!.evaluate(`document.querySelector("[data-screen=welcome]") !== null`)).toBe(true);
		expect(asks).toEqual([]);

		await phone!.tap(".button-main");
		await phone!.until(`document.querySelector("[data-field=check]")`, "the digits showed again");
		bridge.answerAsk(asks[0]!.id, true);
		await onScreen("workspace");
		await live();
		expect(pairing.list().map(each => each.name)).toEqual(["iPhone app"]);
		// Paired: it connects again as any paired phone, with no row to allow.
		await phone!.open("about:blank");
		await phone!.open(`${origin}/`);
		await live();
		expect(asks).toEqual([]);
	});

	test("a paired phone that tries a used code keeps its pairing", async () => {
		const { link } = startBridge({ handlers: EMPTY });
		await pairWith(link());
		await onScreen("workspace");
		await live();
		const saved = await savedDesktop();
		const voided = link();
		link();
		await phone!.open(voided);
		await onScreen("confirm");
		await phone!.tap(".button-main");
		await phone!.until(`document.querySelector(".field-error")`, "the refusal was named");
		expect(await phone!.evaluate(`document.querySelector(".field-error").textContent`)).toBe(USED_REASON);
		expect(await savedDesktop()).toBe(saved);
		await phone!.tap(".button-second");
		await onScreen("workspace");
		await live();
	});

	test("a saved pairing that cannot be read is said to be so", async () => {
		const { origin } = startBridge({ handlers: EMPTY });
		usePhone(await openPhonePage(`${origin}/`));
		await onScreen("welcome");
		await phone!.evaluate(`localStorage.setItem("timber-phone-desktop", "{")`);
		await phone!.open("about:blank");
		await phone!.open(`${origin}/`);
		await phone!.until(`document.querySelector("#pairing-reason")`, "the reason showed");
		expect(await reasonShown()).toBe(UNREADABLE_REASON);
	});
});
