import { describe, expect, test } from "bun:test";
import { OPEN_CACHE, OPEN_REQUEST, noticeFor, pushStep, sessionOf, tapStep, withSession } from "../src/phone/push-notice";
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
	});
});
