import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ThemeSectionView, type ThemeSectionViewProps, deleteInUseNote, importRefusedTitle, keptImport } from "../src/mainview/components/settings/ThemeSection";
import { availableThemes, findTheme } from "../src/shared/theme";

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

describe("your themes, a card each (issue 591)", () => {
	const mine = { ...findTheme("nord"), id: "custom-mine", name: "Mine" };
	const other = { ...findTheme("nord"), id: "custom-other", name: "Other" };
	const custom = [mine, other];
	const props: ThemeSectionViewProps = {
		choice: { mode: "fixed", theme: "custom-mine" },
		saved: { mode: "fixed", theme: "custom-mine" },
		themes: availableThemes(custom),
		custom,
		save: { state: "idle" },
		busy: false,
		notice: null,
		confirming: null,
		onChoose: () => {},
		onSave: () => {},
		onNew: () => {},
		onEdit: () => {},
		onExport: () => {},
		onImport: () => {},
		onDelete: () => {},
		onConfirmDelete: () => {},
	};
	const render = (changes: Partial<ThemeSectionViewProps>) => renderToStaticMarkup(createElement(ThemeSectionView, { ...props, ...changes }));

	test("Delete asks in the theme's own card, and the other card keeps its actions", () => {
		const markup = render({ confirming: "custom-mine" });
		const cards = markup.split('<li class="settings-card">').slice(1);
		expect(cards).toHaveLength(2);
		expect(cards[0]).toContain("Delete Mine? It is in use, so the app goes back to Timber Dark.");
		expect(cards[0]).toContain(">Delete theme</button>");
		expect(cards[0]).not.toContain('aria-label="Export Mine"');
		expect(cards[1]).toContain('aria-label="Export Other"');
	});

	test("what an action came to shows under New theme and Import, above the cards", () => {
		const done = render({ notice: { kind: "done", text: "Exported Mine to Downloads/mine.timber-theme.json" } });
		expect(done).toMatch(/>Import a theme file<\/button><\/div><p class="settings-section-status" role="status">Exported Mine to Downloads\/mine.timber-theme.json<\/p><ul class="settings-cards custom-theme-cards"/);
		const failed = render({ notice: { kind: "failed", title: "Could not import nord.json", text: "Not a theme." } });
		expect(failed.indexOf("Could not import nord.json")).toBeLessThan(failed.indexOf("settings-cards"));
		expect(failed).toContain("Nothing was changed.");
	});
});
