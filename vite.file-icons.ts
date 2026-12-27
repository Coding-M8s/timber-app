import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";
import { FILE_ICONS_PATH } from "./src/shared/file-icons-path.ts";
import { type IconTheme, iconIdsOf } from "./src/mainview/file-icon-theme.ts";

/**
 * The Files panel's icons (see src/mainview/file-icons.ts), used by the desktop build and the phone build: the dev server
 * serves each SVG from the material-icon-theme package, and the build copies
 * them into its assets, so they travel with the app and each loads only
 * when a row shows it. They are files, never inlined in the bundle.
 */
export function fileIcons(): Plugin {
	const packageRoot = resolve(import.meta.dirname, "node_modules/material-icon-theme");
	const manifest = JSON.parse(readFileSync(resolve(packageRoot, "dist/material-icons.json"), "utf8")) as IconTheme & { iconDefinitions: Record<string, { iconPath: string }> };
	const ids = new Set(iconIdsOf(manifest));
	const fileOf = (id: string): string | null => {
		const definition = ids.has(id) ? manifest.iconDefinitions[id] : undefined;
		return definition ? resolve(packageRoot, "dist", definition.iconPath) : null;
	};
	return {
		name: "timber-file-icons",
		configureServer(server) {
			server.middlewares.use(`/${FILE_ICONS_PATH}/`, (request, response, next) => {
				const match = /^\/([^/?]+)\.svg(?:\?.*)?$/.exec(request.url ?? "");
				const file = match ? fileOf(decodeURIComponent(match[1]!)) : null;
				if (file === null) return next();
				response.setHeader("Content-Type", "image/svg+xml");
				response.end(readFileSync(file));
			});
		},
		generateBundle() {
			for (const id of ids) {
				const file = fileOf(id);
				if (file === null) throw new Error(`The icon ${id} has no file in material-icon-theme.`);
				this.emitFile({ type: "asset", fileName: `${FILE_ICONS_PATH}/${id}.svg`, source: readFileSync(file) });
			}
		},
	};
}
