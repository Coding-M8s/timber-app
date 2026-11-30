import { describe, expect, test } from "bun:test";
import { returnFocusToOpener } from "../src/mainview/components/OperationDialog";

/** What opened a dialog, counting how often it was given the keyboard. */
function opener(isConnected: boolean) {
	return { isConnected, focused: 0, focus() { this.focused += 1; } };
}

describe("giving the keyboard back when a dialog closes", () => {
	const body = { name: "body" };

	test("the opener gets it when closing left it on the body", () => {
		const row = opener(true);
		returnFocusToOpener(row, { activeElement: body, body });
		expect(row.focused).toBe(1);
	});

	test("the opener gets it when closing left it nowhere", () => {
		const row = opener(true);
		returnFocusToOpener(row, { activeElement: null, body });
		expect(row.focused).toBe(1);
	});

	test("something else that has it keeps it", () => {
		const row = opener(true);
		returnFocusToOpener(row, { activeElement: { name: "terminal" }, body });
		expect(row.focused).toBe(0);
	});

	test("an opener that left the page is not given it", () => {
		const row = opener(false);
		returnFocusToOpener(row, { activeElement: body, body });
		expect(row.focused).toBe(0);
	});
});
