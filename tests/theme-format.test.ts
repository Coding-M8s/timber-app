import { describe, expect, test } from "bun:test";
import { draftNameError, readColors } from "../src/mainview/theme-format";
import type { Theme } from "../src/shared/theme";

const theme = (id: string, name: string) => ({ id, name }) as Theme;

describe("a theme draft's colors", () => {
	test("keep each color that reads, and stand in the start's for one that does not, naming it", () => {
		const unreadable: string[] = ["ui.text"];
		const colors = readColors("terminal", { red: "#ff0000", blue: "not a color" }, { red: "#111111", blue: "#0000ff" }, unreadable);
		expect(colors.blue).toBe("#0000ff");
		expect(colors.red).not.toBe("#111111");
		expect(unreadable).toEqual(["ui.text", "terminal.blue"]);
	});
});

describe("a theme draft's name", () => {
	const themes = [theme("one", "Forest"), theme("two", "Ocean")];

	test("must be there, short enough, and not another theme's", () => {
		expect(draftNameError("", themes, null)).toBe("A theme needs a name.");
		expect(draftNameError("x".repeat(81), themes, null)).toBe("A name can be at most 80 characters long.");
		expect(draftNameError("x".repeat(80), themes, null)).toBeNull();
		expect(draftNameError("ocean", themes, null)).toBe("There is a theme called ocean already.");
	});

	test("may stay the name of the theme it edits", () => {
		expect(draftNameError("Ocean", themes, "two")).toBeNull();
	});
});
