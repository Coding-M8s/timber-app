/*
 * The tables Material Icon Theme's manifest holds, and every icon they can
 * name. It imports nothing, so the Vite configs can read it: they parse the
 * manifest themselves (../../vite.file-icons.ts), since Node's own loader
 * gives a JSON module no named exports, and a default import of the manifest
 * would put all of it in the app's bundle (./file-icons.ts).
 */

export const FILE = "file";
export const FOLDER = "folder";

/** The manifest's tables that say which icon a name gets. */
export interface IconTables {
	fileNames: Readonly<Record<string, string>>;
	fileExtensions: Readonly<Record<string, string>>;
	folderNames: Readonly<Record<string, string>>;
}

export interface IconTheme extends IconTables {
	/** The names that get another icon under a light appearance. */
	light: IconTables;
}

/** The theme spells some names in capitals (`CLAUDE.md`, `PKGBUILD`); names match whatever their case. */
function lowered(table: Readonly<Record<string, string>>): ReadonlyMap<string, string> {
	const map = new Map<string, string>();
	for (const [key, icon] of Object.entries(table)) {
		// A key with a slash names a path, such as `.github/FUNDING.yml`; a row matches by its own name only.
		if (!key.includes("/")) map.set(key.toLowerCase(), icon);
	}
	return map;
}

function loweredTables(tables: IconTables) {
	return { names: lowered(tables.fileNames), extensions: lowered(tables.fileExtensions), folders: lowered(tables.folderNames) };
}

/** The theme's tables, ready to look a lower-cased name up in. */
export function iconMaps(theme: IconTheme) {
	return { dark: loweredTables(theme), light: loweredTables(theme.light) };
}

/** The theme names an open folder's icon after the closed one: `folder-src-open`, `folder-idea-open_light`. */
export function opened(icon: string): string {
	return icon.endsWith("_light") ? `${icon.slice(0, -"_light".length)}-open_light` : `${icon}-open`;
}

/** Every icon the lookup can give, for the build to copy and the tests to check. */
export function iconIdsOf(theme: IconTheme): string[] {
	const { dark, light } = iconMaps(theme);
	const ids = new Set<string>([FILE, FOLDER, opened(FOLDER)]);
	for (const map of [dark.names, dark.extensions, light.names, light.extensions]) for (const icon of map.values()) ids.add(icon);
	for (const map of [dark.folders, light.folders]) {
		for (const icon of map.values()) {
			ids.add(icon);
			ids.add(opened(icon));
		}
	}
	return [...ids].sort();
}
