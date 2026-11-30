import { describe, expect, test } from "bun:test";
import { chopFormName, chopFormTitle } from "../src/mainview/components/ChopEditor";

describe("the chop form's heading", () => {
	test("a new chop is named by its kind", () => {
		expect(chopFormTitle("new", { kind: "command", name: "Lint" })).toBe("New command");
		expect(chopFormTitle("new", { kind: "prompt", name: "" })).toBe("New prompt");
	});

	test("a chop being changed is named by its trimmed name, or as a chop while it has none", () => {
		expect(chopFormTitle("edit", { kind: "command", name: "  Lint " })).toBe("Edit Lint");
		expect(chopFormTitle("edit", { kind: "prompt", name: "   " })).toBe("Edit chop");
		expect(chopFormName({ name: " Ask" })).toBe("Ask");
		expect(chopFormName({ name: "" })).toBe("chop");
	});
});
