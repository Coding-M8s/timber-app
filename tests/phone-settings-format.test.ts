import { describe, expect, test } from "bun:test";
import { describeLastSeen, describePhoneState, qrPath } from "../src/mainview/phone-settings-format";

const NOW = Date.UTC(2026, 5, 15, 12, 0, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;

describe("describeLastSeen", () => {
	test("tells never, just now, minutes, hours, yesterday, then the date", () => {
		expect(describeLastSeen(null, NOW)).toBe("never");
		expect(describeLastSeen(NOW - 30_000, NOW)).toBe("just now");
		expect(describeLastSeen(NOW - 5 * MIN, NOW)).toBe("5 minutes ago");
		expect(describeLastSeen(NOW - 3 * HOUR, NOW)).toBe("3 hours ago");
		expect(describeLastSeen(NOW - 30 * HOUR, NOW)).toBe("yesterday");
		expect(describeLastSeen(NOW - 5 * 24 * HOUR, NOW)).toBe(new Date(NOW - 5 * 24 * HOUR).toLocaleDateString(undefined, { dateStyle: "medium" }));
	});
	test("a moment in the future reads as just now", () => {
		expect(describeLastSeen(NOW + HOUR, NOW)).toBe("just now");
	});
});

describe("describePhoneState", () => {
	test("says connected now or last seen", () => {
		expect(describePhoneState({ connected: true, lastSeen: null }, NOW)).toBe("connected now");
		expect(describePhoneState({ connected: false, lastSeen: NOW - 2 * HOUR }, NOW)).toBe("last seen 2 hours ago");
		expect(describePhoneState({ connected: false, lastSeen: null }, NOW)).toBe("last seen never");
	});
});

describe("qrPath", () => {
	test("draws squares inside a quiet zone", () => {
		const { path, size } = qrPath("http://192.168.1.24:7420/#abc");
		expect(size).toBeGreaterThan(8);
		expect(path.startsWith("M")).toBe(true);
		const coords = [...path.matchAll(/M(\d+) (\d+)h/g)].map(match => [Number(match[1]), Number(match[2])]);
		for (const [x, y] of coords) {
			expect(x).toBeGreaterThanOrEqual(4);
			expect(y).toBeGreaterThanOrEqual(4);
			expect(x).toBeLessThan(size - 4);
			expect(y).toBeLessThan(size - 4);
		}
	});
});
