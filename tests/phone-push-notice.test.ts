import { describe, expect, test } from "bun:test";
import { BADGE_REQUEST, OPEN_CACHE, OPEN_REQUEST, PUSH_TTL, badgeStep, noticeFor, pushStep, sessionOf, tapStep, tappedSession, withSession } from "../src/phone/push-notice";
import type { PhonePushPayload } from "../src/shared/phone/push";

const payload = (change: Partial<PhonePushPayload> = {}): string => JSON.stringify({ v: 1, title: "Claude Code", body: "needs you in timber", session: "s1", ...change });

describe("a push's notification", () => {
	test("shows the desktop's title and body, tagged and carrying its session", () => {
		expect(noticeFor(payload())).toEqual({ title: "Claude Code", options: { body: "needs you in timber", tag: "s1", renotify: true, data: { session: "s1" }, icon: "./icon-192.png" } });
	});

	test("a bell has its own tag, so it never replaces a Needs you for the same session, and a tap still opens the plain session (issue 825)", () => {
		const bell = noticeFor(payload({ kind: "bell", title: "Terminal rang its bell", body: "In timber: Terminal bell" }));
		expect(bell.options).toEqual({ body: "In timber: Terminal bell", tag: "s1:bell", renotify: true, data: { session: "s1" }, icon: "./icon-192.png" });
		expect(noticeFor(payload()).options.tag).toBe("s1");
		expect(sessionOf(bell.options.data)).toBe("s1");
	});

	test("an unknown or malformed kind is read as absent", () => {
		for (const kind of ["done", "", 3, null, { kind: "bell" }, "BELL"]) {
			expect(noticeFor(JSON.stringify({ v: 1, title: "t", body: "b", session: "s1", kind })).options.tag).toBe("s1");
		}
	});

	test("a bell with no session is a test notification", () => {
		expect(noticeFor(payload({ kind: "bell", session: null })).options.tag).toBe("timber-test");
	});

	test("a test push has no session and the test tag", () => {
		const { options } = noticeFor(payload({ session: null }));
		expect(options.tag).toBe("timber-test");
		expect(options.data).toEqual({ session: null });
	});

	test("always shows something, even for data it cannot read", () => {
		for (const text of [null, "", "not json", "null", "[]", JSON.stringify({ v: 2, title: "t", body: "b", session: null }), JSON.stringify({ v: 1, title: 4, body: "b", session: null }), JSON.stringify({ v: 1, title: "t", body: "b", session: 7 })]) {
			const notice = noticeFor(text);
			expect(notice.title).toBe("Timber");
			expect(notice.options.body).toBe("An agent needs you.");
			expect(notice.options.data).toEqual({ session: null });
		}
	});

	test("an empty title reads as Timber, and an empty session as none", () => {
		const notice = noticeFor(payload({ title: "", session: "" }));
		expect(notice.title).toBe("Timber");
		expect(notice.options.data).toEqual({ session: null });
	});
});

describe("a push that takes a notification back (issue 827)", () => {
	test("a readable clear for a session closes that session's notifications and shows nothing", () => {
		expect(pushStep(payload({ clear: true } as Partial<PhonePushPayload>))).toEqual({ kind: "clear", session: "s1" });
	});

	test("anything else still shows a notification, as before", () => {
		for (const text of [payload(), payload({ session: null }), payload({ clear: false } as never), payload({ clear: "true" } as never), payload({ clear: 1 } as never), null, "", "not json", "null"]) {
			expect(pushStep(text)).toEqual({ kind: "show", notice: noticeFor(text) });
		}
	});

	test("a clear with no session, an empty one, or one that is not text shows the generic notice, never nothing", () => {
		for (const session of [null, "", 7]) {
			const step = pushStep(payload({ clear: true, session } as never));
			expect(step.kind).toBe("show");
		}
		expect(pushStep(JSON.stringify({ v: 2, title: "t", body: "b", session: "s1", clear: true })).kind).toBe("show");
		expect(pushStep(JSON.stringify({ v: 1, clear: true, session: "s1" })).kind).toBe("show");
	});

	test("only the notifications of that session are picked to close", () => {
		const shown = [{ data: { session: "s1" } }, { data: { session: "s2" } }, { data: { session: null } }, { data: null }, { data: { session: "" } }, { data: { session: "s1" } }];
		expect(withSession(shown, "s1")).toEqual([shown[0]!, shown[5]!]);
		expect(withSession(shown, "s3")).toEqual([]);
	});
});

describe("a tap", () => {
	test("reads the session from the notification's data", () => {
		expect(sessionOf({ session: "s1" })).toBe("s1");
		for (const data of [null, undefined, {}, { session: "" }, { session: 3 }, "s1"]) expect(sessionOf(data)).toBeNull();
	});

	test("tells an open window, else opens one", () => {
		expect(tapStep(0)).toBe("open");
		expect(tapStep(1)).toBe("focus");
		expect(tapStep(3)).toBe("focus");
	});

	test("the worker and the page save and read the session in the same place", async () => {
		const { readFileSync } = await import("node:fs");
		const platform = readFileSync(new URL("../src/phone/platform.ts", import.meta.url), "utf8");
		expect(platform).toContain(`const OPEN_CACHE = "${OPEN_CACHE}";`);
		expect(platform).toContain(`const OPEN_REQUEST = "${OPEN_REQUEST}";`);
		const badge = readFileSync(new URL("../src/phone/badge.ts", import.meta.url), "utf8");
		expect(badge).toContain(`const BADGE_CACHE = "${OPEN_CACHE}";`);
		expect(badge).toContain(`const BADGE_REQUEST = "${BADGE_REQUEST}";`);
	});
});

describe("the icon's badge from a push (issue 828)", () => {
	const HOUR = PUSH_TTL;
	const T = 1_700_000_000_000;
	const counted = (badge: unknown, at: unknown = T) => payload({ badge, at } as never);

	test("a readable count is set, and 0 is a count that clears", () => {
		expect(badgeStep(counted(3), null)).toEqual({ kind: "set", count: 3, at: T });
		expect(badgeStep(counted(0), null)).toEqual({ kind: "set", count: 0, at: T });
		expect(badgeStep(payload({ clear: true, badge: 2, at: T } as never), null)).toEqual({ kind: "set", count: 2, at: T });
		expect(badgeStep(payload({ session: null, badge: 1, at: T } as never), null)).toEqual({ kind: "set", count: 1, at: T });
	});

	test("anything but a nonnegative whole number and a finite time leaves the icon alone, and the notification is still shown", () => {
		for (const badge of [-1, 1.5, NaN, Infinity, "3", null, undefined, {}, [], 2 ** 53]) expect(badgeStep(counted(badge), null)).toEqual({ kind: "leave" });
		for (const at of [NaN, Infinity, "5", null]) expect(badgeStep(counted(2, at), null)).toEqual({ kind: "leave" });
		expect(badgeStep(payload({ badge: 2 } as never), null)).toEqual({ kind: "leave" });
		for (const text of [null, "", "not json", "null", payload()]) expect(badgeStep(text, null)).toEqual({ kind: "leave" });
		expect(pushStep(counted(-4))).toEqual({ kind: "show", notice: noticeFor(counted(-4)) });
		expect(noticeFor(counted("x")).options.tag).toBe("s1");
		expect(pushStep(payload({ clear: true, badge: "x" } as never))).toEqual({ kind: "clear", session: "s1" });
	});

	test("a push older than the last one applied is skipped, an equal or newer one is applied", () => {
		expect(badgeStep(counted(4, T - 1), T)).toEqual({ kind: "leave" });
		expect(badgeStep(counted(4, T - 1000), T)).toEqual({ kind: "leave" });
		expect(badgeStep(counted(4, T), T)).toEqual({ kind: "set", count: 4, at: T });
		expect(badgeStep(counted(4, T + 1), T)).toEqual({ kind: "set", count: 4, at: T + 1 });
	});

	test("a kept stamp more than the push's hour newer means the desktop's clock was set back, so the push is applied", () => {
		expect(badgeStep(counted(4, T - HOUR), T)).toEqual({ kind: "leave" });
		expect(badgeStep(counted(4, T - HOUR - 1), T)).toEqual({ kind: "set", count: 4, at: T - HOUR - 1 });
		expect(badgeStep(counted(0, T - 5 * HOUR), T)).toEqual({ kind: "set", count: 0, at: T - 5 * HOUR });
	});
});

test("a crew notice's tap opens the orchestrator's session, and is taken back by its own id (issue 1514)", () => {
	const notice = noticeFor(payload({ session: "crew:1", open: "orch" }));
	expect(notice.options.data).toEqual({ session: "crew:1", open: "orch" });
	expect(tappedSession(notice.options.data)).toBe("orch");
	expect(sessionOf(notice.options.data)).toBe("crew:1");
	expect(tappedSession({ session: "s1" })).toBe("s1");
	expect(tappedSession(null)).toBeNull();
});
