import { fileExtensions, fileNames, folderNames, light } from "material-icon-theme/dist/material-icons.json";
import type { Appearance } from "../shared/theme";
import { FILE, FOLDER, iconIdsOf, iconMaps, opened } from "./file-icon-theme";

/*
 * The icon before each name in the Files panel and the Changes list, from Material Icon Theme
 * (the `material-icon-theme` package, MIT, notice in
 * licenses/material-icon-theme.txt). The lookup is pure, so it is tested
 * without a window. The icons themselves are the package's SVG files, which
 * ../../vite.file-icons.ts copies into the app's assets; each one loads only when a
 * row shows it.
 */

export type IconKind = "file" | "folder";

const { dark: DARK, light: LIGHT } = iconMaps({ fileNames, fileExtensions, folderNames, light });

/** A light theme's drawing of the icon, where the theme has one. */
function pick(key: string, dark: ReadonlyMap<string, string>, lightTable: ReadonlyMap<string, string>, appearance: Appearance): string | undefined {
	return (appearance === "light" ? lightTable.get(key) : undefined) ?? dark.get(key);
}

/**
 * The icon of a row: a file by its exact name first, then by its extension,
 * longest first (`.test.ts` before `.ts`); a folder by its name, open or
 * closed. Anything else gets the generic file or folder icon.
 */
export function iconFor(name: string, kind: IconKind, open: boolean, appearance: Appearance = "dark"): string {
	const key = name.toLowerCase();
	if (kind === "folder") {
		const closed = pick(key, DARK.folders, LIGHT.folders, appearance) ?? FOLDER;
		return open ? opened(closed) : closed;
	}
	const named = pick(key, DARK.names, LIGHT.names, appearance);
	if (named !== undefined) return named;
	for (let dot = key.indexOf("."); dot !== -1; dot = key.indexOf(".", dot + 1)) {
		const extension = key.slice(dot + 1);
		if (extension === "") break;
		const icon = pick(extension, DARK.extensions, LIGHT.extensions, appearance);
		if (icon !== undefined) return icon;
	}
	return FILE;
}

/** Every icon the lookup can give, for the tests to check against what the build copies. */
export function iconIds(): string[] {
	return iconIdsOf({ fileNames, fileExtensions, folderNames, light });
}
