import { describe, expect, test } from "bun:test";
import { deleteInUseNote, importRefusedTitle, keptImport } from "../src/mainview/components/settings/ThemeSection";
import { findTheme } from "../src/shared/theme";

describe("what Delete says about a custom theme in use", () => {
	test("nothing when the theme is not in use", () => {
		expect(deleteInUseNote({ mode: "fixed", theme: "timber-dark" }, { id: "mine", appearance: "dark" })).toBe("");
	});

	test("names the app's own theme of the same appearance", () => {
		expect(deleteInUseNote({ mode: "fixed", theme: "mine" }, { id: "mine", appearance: "dark" })).toBe(" It is in use, so the app goes back to Timber Dark.");
		expect(deleteInUseNote({ mode: "system", light: "mine", dark: "timber-dark" }, { id: "mine", appearance: "light" })).toBe(" It is in use, so the app goes back to Timber Light.");
	});
});

describe("importing a theme", () => {
	const { id: _, ...dark } = findTheme("timber-dark");
	const mine = { ...dark, name: "Nord" };

	test("a refused file is named when there is one", () => {
		expect(importRefusedTitle("")).toBe("Could not import a theme");
		expect(importRefusedTitle("nord.json")).toBe("Could not import nord.json");
	});

	test("keeps its own name when it is free", () => {
		const { theme, done } = keptImport(mine, []);
		expect(theme).toEqual({ ...mine, id: "custom-nord", name: "Nord" });
		expect(done).toBe("Imported Nord. It shows now; Save to keep using it.");
	});

	test("takes a free name and id when its own are taken, and says so", () => {
		const { theme, done } = keptImport(mine, [{ ...mine, id: "custom-nord" }]);
		expect(theme.name).toBe("Nord 2");
		expect(theme.id).toBe("custom-nord-2");
		expect(done).toBe("Imported Nord, as Nord 2 because that name was taken. It shows now; Save to keep using it.");
	});
});
