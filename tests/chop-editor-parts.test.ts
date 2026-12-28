import { describe, expect, test } from "bun:test";
import { chopFormName, chopFormTitle, chopTextLabel } from "../src/mainview/components/ChopEditor";

describe("the words of a chop's form", () => {
	test("its title says what it is for", () => {
		expect(["new", "edit", "view"].map(mode => chopFormTitle(mode as "new"))).toEqual(["New chop", "Edit chop", "View chop"]);
	});

	test("the text is what to run, or what to ask the agent", () => {
		expect(chopTextLabel("command")).toBe("What to run");
		expect(chopTextLabel("prompt")).toBe("What to ask the agent");
	});

	test("its buttons name the chop by its trimmed name, or as a chop while it has none", () => {
		expect(chopFormName({ name: " Ask" })).toBe("Ask");
		expect(chopFormName({ name: "" })).toBe("chop");
	});
});
