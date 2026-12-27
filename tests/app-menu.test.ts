import { describe, expect, test } from "bun:test";
import { MAC_APP_MENU, installMacAppMenu } from "../src/bun/app-menu";

describe("the macOS menu bar", () => {
	test("has the app, Edit, and Window menus, and Quit is the quit role", () => {
		expect(MAC_APP_MENU.map(item => item.label)).toEqual(["Timber", "Edit", "Window"]);
		const app = MAC_APP_MENU[0]?.submenu ?? [];
		expect(app.some(item => item.role === "quit" && item.accelerator === "Command+Q")).toBe(true);
		const edit = MAC_APP_MENU[1]?.submenu ?? [];
		expect(edit.filter(item => item.role).map(item => item.role)).toEqual(["undo", "redo", "cut", "copy", "paste", "selectAll"]);
		const windowMenu = MAC_APP_MENU[2]?.submenu ?? [];
		expect(windowMenu.some(item => item.role === "close" && item.accelerator === "Command+W")).toBe(true);
		expect(windowMenu.some(item => item.role === "minimize" && item.accelerator === "Command+M")).toBe(true);
	});

	test("is set on macOS and not on Linux or Windows", () => {
		const seen: string[] = [];
		installMacAppMenu("darwin", () => seen.push("darwin"));
		installMacAppMenu("linux", () => seen.push("linux"));
		installMacAppMenu("win32", () => seen.push("win32"));
		expect(seen).toEqual(["darwin"]);
	});
});
