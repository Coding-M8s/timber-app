import { describe, expect, test } from "bun:test";
import type { PhoneHandlers } from "../src/bun/phone-bridge";
import type { Repository } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import { browserPath, openPhonePage } from "./support/browser";
import { otherReads } from "./support/phone";
import { connectionShown, onScreen, openSettings, phone, setUpPhonePage, startBridge, usePhone } from "./support/phone-page";

/*
 * Issue 828 end to end: the phone page as it ships, the real bridge, and a phone that has the badge API and a held push
 * subscription, both faked in the page before it loads (no product code is changed for it, and nothing is sent to a
 * push service). The page turns "Notify this phone" on in Settings, and the number on the icon follows the sessions
 * that need the person, is put right when the worker says a push set it, and after a reconnect is never a number from
 * before the connection was lost.
 */

setUpPhonePage();

/** A phone with the badge API (what the page asks of it goes to window.__badge, as "clear" or "set N") and a service worker whose registration holds the subscription the page makes. */
const FAKE_PHONE = `(() => {
	window.__badge = [];
	navigator.setAppBadge = async count => void window.__badge.push("set " + count);
	navigator.clearAppBadge = async () => void window.__badge.push("clear");
	Object.defineProperty(window, "Notification", { configurable: true, value: { permission: "granted", requestPermission: async () => "granted" } });
	let held = null;
	const bytes = (length, first) => Uint8Array.from({ length }, (_, at) => at === 0 ? first : 7).buffer;
	const subscription = key => ({
		endpoint: "https://push.example/x",
		options: { applicationServerKey: key },
		getKey: name => name === "p256dh" ? bytes(65, 4) : bytes(16, 9),
		unsubscribe: async () => void (held = null),
	});
	const registration = {
		getNotifications: async () => [],
		pushManager: {
			getSubscription: async () => held,
			subscribe: async ({ applicationServerKey }) => (held = subscription(new Uint8Array(applicationServerKey).slice().buffer)),
		},
	};
	const worker = new EventTarget();
	worker.getRegistration = async () => registration;
	worker.register = async () => registration;
	worker.ready = Promise.resolve(registration);
	Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: worker });
})()`;

const SAMPLE = "/work/sample";
const repository: Repository = {
	path: SAMPLE, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
	worktrees: [{
		id: `id:${SAMPLE}`, path: SAMPLE, canonicalPath: SAMPLE, branch: "main", head: "abc", primary: true, detached: false, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	}],
};
const session = (id: string, state: "working" | "blocked"): TerminalSession => ({
	id, kind: "agent", name: "Prober", repository: SAMPLE, worktree: `id:${SAMPLE}`, path: SAMPLE, shell: "/bin/sh", command: "prober",
	state: { kind: "running" }, status: { state, kind: null, progress: null, app: null, title: null, message: null }, children: [],
});

const written = () => phone!.evaluate<string[]>(`window.__badge`);
const lastWrite = () => phone!.evaluate<string | null>(`window.__badge.at(-1) ?? null`);
const lastIs = (value: string) => phone!.until(`window.__badge.at(-1) === ${JSON.stringify(value)}`, `the badge was ${value}`);

describe.skipIf(browserPath === null)("the badge on the app icon in the phone page", () => {
	test("shows how many sessions need you, follows them, is put right after a late push, and never shows an old number after a reconnect", async () => {
		let sessions = [session("a", "blocked"), session("b", "blocked"), session("c", "working")];
		const handlers: PhoneHandlers = { ...otherReads, listRepositories: async () => [repository], listTerminals: async () => sessions };
		const first = startBridge({ handlers });
		first.pairing.setEnabled(true);
		first.pairing.setNotify(true);
		usePhone(await openPhonePage(first.link(), { before: FAKE_PHONE }));
		await onScreen("confirm");
		await phone!.tap(".button-main");
		await phone!.until(`document.querySelector("[data-worktree-path='${SAMPLE}']")`, "the worktree showed");

		// Notifications are not on yet for this phone, so the icon is taken off, never a number.
		await lastIs("clear");
		expect(await written()).not.toContain("set 2");

		// Turn on Notify this phone in Settings: the two that need you are on the icon.
		await openSettings();
		await phone!.until(`document.querySelector("[data-screen=settings] [data-push] [role=switch]:not([disabled])")`, "the switch was ready");
		await phone!.tap("[data-screen=settings] [data-push] [role=switch]");
		await lastIs("set 2");
		await phone!.tap(`button[aria-label^="Back"]`);
		await onScreen("workspace");

		// One is answered: it goes down to 1.
		first.bridge.send("terminalChanged", { id: "a", session: session("a", "working") });
		await lastIs("set 1");

		// Opening the one that still needs you, without answering, leaves it at 1.
		const before = (await written()).length;
		await phone!.tap(`[data-worktree-path="${SAMPLE}"] .row-agent-button[data-session="b"]`);
		await onScreen("terminal");
		await Bun.sleep(300);
		expect((await written()).slice(before).filter(write => write !== "set 1")).toEqual([]);
		await phone!.tap(`button[aria-label="Back to sample"]`);
		await phone!.tap(`button[aria-label="Back to Workspace"]`);
		await onScreen("workspace");

		// A push the worker set late puts a wrong number on the icon, and the worker's message makes the page put its own back.
		await phone!.evaluate(`navigator.setAppBadge(9)`);
		await lastIs("set 9");
		await phone!.evaluate(`navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { t: "badge" } }))`);
		await lastIs("set 1");

		// The connection is lost, and meanwhile nothing waits any more.
		const { port, pairing } = first;
		first.bridge.stop();
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Not connected"`, "the page lost the desktop");
		const lost = (await written()).length;
		sessions = [session("a", "working"), session("b", "working"), session("c", "working")];
		startBridge({ handlers, port, pairing });
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await phone!.until(`document.querySelector("[data-connection]").textContent === "Live"`, "the page connected again");
		await lastIs("clear");
		// Nothing was written while the connection was lost, and no old number after it.
		const after = (await written()).slice(lost);
		expect(after.length).toBeGreaterThan(0);
		expect(after.every(write => write === "clear")).toBe(true);
		expect(await lastWrite()).toBe("clear");
		expect(await connectionShown()).toBe("Live");
	});
});
