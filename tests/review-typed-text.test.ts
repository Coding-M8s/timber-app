import { expect, test } from "bun:test";
import { leavesGroup } from "../src/mainview/components/review-typed-text";

/**
 * When focus moving leaves a Review tab field's group, which saves its text
 * (issue 951). The clicks themselves are in tests/review-saves-browser.test.ts.
 */

test("focus leaves the group only for somewhere outside it, with the window focused and no press inside under way", () => {
	const inside = { name: "textarea" };
	const group = { contains: (node: unknown) => node === inside };
	const outside = { name: "body" };
	expect(leavesGroup(group, outside as never, false, true)).toBe(true);
	// Focus to nothing, as a click on a spot that takes none, leaves too.
	expect(leavesGroup(group, null, false, true)).toBe(true);
	expect(leavesGroup(group, inside as never, false, true)).toBe(false);
	// A press inside, on a radio or button WebKit on macOS does not focus.
	expect(leavesGroup(group, null, true, true)).toBe(false);
	// The person looked at another app.
	expect(leavesGroup(group, null, false, false)).toBe(false);
});
