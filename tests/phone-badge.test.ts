import { afterEach, describe, expect, test } from "bun:test";
import { browserBadge } from "../src/phone/badge";
import { type BadgeFacts, badgeAction } from "../src/phone/badge-state";
import type { PushRow } from "../src/phone/push-state";
import type { TerminalSession } from "../src/shared/terminal";

const status = (state: "working" | "done" | "blocked") => ({ state, kind: null, progress: null, app: null, title: null, message: null });
const session = (id: string, state: "working" | "done" | "blocked"): TerminalSession => ({
	id, kind: "agent", name: "Claude Code", repository: "/r", worktree: "w", path: "/r", shell: "/bin/sh", command: "claude", state: { kind: "running" }, status: status(state), children: [],
});
const ON: PushRow = { kind: "switch", on: true, ready: true };
const facts = (change: Partial<BadgeFacts> = {}): BadgeFacts => ({ connected: true, demo: false, read: true, row: ON, sessions: [session("a", "blocked"), session("b", "blocked"), session("c", "done"), session("d", "working")], ...change });

describe("what the page does with the icon's badge (issue 828)", () => {
	test("a connected phone with notifications on, after reading the sessions, shows how many need the person", () => {
		expect(badgeAction(facts())).toEqual({ kind: "set", count: 2 });
		expect(badgeAction(facts({ sessions: [session("c", "done")] }))).toEqual({ kind: "set", count: 0 });
	});

	test("it leaves the icon alone in the demo, while not connected, and before the sessions were read since this connect", () => {
		expect(badgeAction(facts({ demo: true }))).toEqual({ kind: "leave" });
		expect(badgeAction(facts({ connected: false }))).toEqual({ kind: "leave" });
		expect(badgeAction(facts({ read: false }))).toEqual({ kind: "leave" });
	});

	test("it leaves the icon alone while the row is not ready, where notifications are unavailable, and with no row", () => {
		expect(badgeAction(facts({ row: { kind: "switch", on: false, ready: false } }))).toEqual({ kind: "leave" });
		expect(badgeAction(facts({ row: { kind: "switch", on: true, ready: false } }))).toEqual({ kind: "leave" });
		expect(badgeAction(facts({ row: { kind: "unavailable", reason: "x", steps: [] } }))).toEqual({ kind: "leave" });
		expect(badgeAction(facts({ row: null }))).toEqual({ kind: "leave" });
	});

	test("it clears the icon when this phone's notifications are off, or the desktop's are, since nothing could correct it while Timber is closed", () => {
		expect(badgeAction(facts({ row: { kind: "switch", on: false, ready: true } }))).toEqual({ kind: "set", count: 0 });
		expect(badgeAction(facts({ row: { kind: "desktop-off", reason: "x", steps: [] } }))).toEqual({ kind: "set", count: 0 });
	});
});

type Fake = Record<string, unknown>;
const globals = globalThis as unknown as Fake;
const saved = { navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"), caches: globals.caches, document: globals.document };
afterEach(() => {
	if (saved.navigator) Object.defineProperty(globalThis, "navigator", saved.navigator);
	globals.caches = saved.caches;
	globals.document = saved.document;
});
const withNavigator = (value: unknown) => Object.defineProperty(globalThis, "navigator", { value, configurable: true, writable: true });

describe("the browser's badge", () => {
	test("sets the count, and 0 clears", () => {
		const calls: string[] = [];
		withNavigator({ setAppBadge: async (count: number) => void calls.push(`set ${count}`), clearAppBadge: async () => void calls.push("clear") });
		const badge = browserBadge();
		badge.set(3);
		badge.set(0);
		expect(calls).toEqual(["set 3", "clear"]);
	});

	test("with no badge API it does nothing and does not throw", () => {
		withNavigator({});
		const badge = browserBadge();
		expect(() => (badge.set(2), badge.set(0), badge.forget())).not.toThrow();
		expect(badge.onPushed(() => undefined)()).toBeUndefined();
	});

	test("an API that throws or rejects is swallowed, with no unhandled rejection", async () => {
		const seen: unknown[] = [];
		const onRejection = (reason: unknown) => void seen.push(reason);
		process.on("unhandledRejection", onRejection);
		try {
			withNavigator({ setAppBadge: async () => Promise.reject(new Error("refused")), clearAppBadge: () => { throw new Error("thrown"); } });
			const badge = browserBadge();
			expect(() => (badge.set(2), badge.set(0))).not.toThrow();
			await new Promise(done => setTimeout(done, 20));
			expect(seen).toEqual([]);
		} finally {
			process.off("unhandledRejection", onRejection);
		}
	});

	test("forgetting clears the icon and drops the worker's kept time", async () => {
		const calls: string[] = [];
		withNavigator({ clearAppBadge: async () => void calls.push("clear") });
		globals.document = { baseURI: "https://desk.example/app/" };
		globals.caches = { open: async (name: string) => ({ delete: async (request: string) => void calls.push(`delete ${name} ${request}`) }) };
		browserBadge().forget();
		await new Promise(done => setTimeout(done, 10));
		expect(calls).toEqual(["clear", "delete timber-push https://desk.example/app/badge-stamp"]);
	});

	test("hears only the worker's badge message, and stops when told", () => {
		let heard: ((event: unknown) => void) | null = null;
		withNavigator({ serviceWorker: { addEventListener: (_: string, listener: (event: unknown) => void) => void (heard = listener), removeEventListener: () => void (heard = null) } });
		let times = 0;
		const stop = browserBadge().onPushed(() => void (times += 1));
		heard!({ data: { t: "open-session", session: "s" } });
		heard!({ data: null });
		heard!({ data: { t: "badge" } });
		expect(times).toBe(1);
		stop();
		expect(heard).toBeNull();
	});
});
