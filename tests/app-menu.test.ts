import { describe, expect, test } from "bun:test";
import { MAC_APP_MENU, installMacAppMenu, type AppMenuItem } from "../src/bun/app-menu";

function submenuOf(item: AppMenuItem | undefined): AppMenuItem[] {
	if (!item || item.type === "divider") return [];
	return item.submenu ?? [];
}

describe("the macOS menu bar", () => {
	test("has the app, Edit, and Window menus, and Quit is the quit role", () => {
		expect(MAC_APP_MENU.map(item => (item.type === "divider" ? undefined : item.label))).toEqual(["Timber", "Edit", "Window"]);
		const app = submenuOf(MAC_APP_MENU[0]);
		expect(app.some(item => item.type !== "divider" && item.role === "quit" && item.accelerator === "Command+Q")).toBe(true);
		const edit = submenuOf(MAC_APP_MENU[1]);
		expect(edit.flatMap(item => (item.type !== "divider" && item.role ? [item.role] : []))).toEqual(["undo", "redo", "cut", "copy", "paste", "selectAll"]);
		const windowMenu = submenuOf(MAC_APP_MENU[2]);
		expect(windowMenu.some(item => item.type !== "divider" && item.role === "close" && item.accelerator === "Command+W")).toBe(true);
		expect(windowMenu.some(item => item.type !== "divider" && item.role === "minimize" && item.accelerator === "Command+M")).toBe(true);
	});

	test("is set on macOS and not on Linux or Windows", () => {
		const seen: string[] = [];
		installMacAppMenu("darwin", () => seen.push("darwin"));
		installMacAppMenu("linux", () => seen.push("linux"));
		installMacAppMenu("win32", () => seen.push("win32"));
		expect(seen).toEqual(["darwin"]);
	});
});
