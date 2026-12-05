import { describe, expect, test } from "bun:test";
import { OPEN_CACHE, OPEN_REQUEST, noticeFor, sessionOf, tapStep } from "../src/phone/push-notice";
import type { PhonePushPayload } from "../src/shared/phone/push";

const payload = (change: Partial<PhonePushPayload> = {}): string => JSON.stringify({ v: 1, title: "Claude Code", body: "needs you in timber", session: "s1", ...change });

describe("a push's notification", () => {
	test("shows the desktop's title and body, tagged and carrying its session", () => {
		expect(noticeFor(payload())).toEqual({ title: "Claude Code", options: { body: "needs you in timber", tag: "s1", renotify: true, data: { session: "s1" }, icon: "./icon-192.png" } });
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
