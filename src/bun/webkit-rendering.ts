import { FFIType, dlopen } from "bun:ffi";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { type RenderingChoices, type RenderingStatus, decideRendering } from "../shared/rendering";
import { defaultPreferences } from "../shared/preferences";
import { parseSettings } from "../shared/settings";
import { messageOf } from "../shared/error-message";

/**
 * The PCI vendor ids of the graphics devices Linux lists as render nodes
 * (renderD128 and on). Empty when none can be read.
 */
export function readGraphicsVendors(drm = "/sys/class/drm"): string[] {
	try {
		return readdirSync(drm)
			.filter(name => /^renderD\d+$/.test(name))
			.sort()
			.flatMap(name => {
				try {
					return [readFileSync(join(drm, name, "device", "vendor"), "utf8").trim()];
				} catch {
					return [];
				}
			});
	} catch {
		return [];
	}
}

/**
 * The rendering choices in the settings file, read at once because WebKitGTK
 * reads its variables before anything else could. A missing or damaged file,
 * or a choice missing from it, gives the default; damage is reported by the
 * usual settings reader later.
 */
export function readSavedRendering(file: string): RenderingChoices {
	const { dmabuf, compositing } = defaultPreferences();
	try {
		const saved = parseSettings(readFileSync(file, "utf8"))?.preferences;
		return { dmabuf: saved?.dmabuf ?? dmabuf, compositing: saved?.compositing ?? compositing };
	} catch {
		return { dmabuf, compositing };
	}
}

/**
 * Writes the variables into the process's C environment, where WebKitGTK
 * reads them with getenv. Setting process.env is not enough: Bun keeps it
 * apart from the C environment. The web processes WebKitGTK starts inherit
 * the C environment; terminals the app starts get process.env, so they do
 * not. Call before the first web view is made. Linux only.
 */
export function applyWebkitRendering(variables: Record<string, string>): void {
	const names = Object.keys(variables);
	if (names.length === 0) return;
	const libc = dlopen("libc.so.6", {
		setenv: { args: [FFIType.cstring, FFIType.cstring, FFIType.i32], returns: FFIType.i32 },
	});
	try {
		for (const name of names) {
			// Overwrite off: a value already in the C environment wins.
			libc.symbols.setenv(Buffer.from(`${name}\0`), Buffer.from(`${variables[name]}\0`), 0);
		}
	} finally {
		libc.close();
	}
}

/** Decide the renderer from the environment, the settings file, and the graphics found, and apply it. Never throws. */
export function setUpRendering(settingsFile: string, environment = process.env, platform = process.platform): RenderingStatus {
	try {
		const choices = platform === "linux" ? readSavedRendering(settingsFile) : defaultPreferences();
		const { status, variables } = decideRendering(platform, environment, choices, () => readGraphicsVendors());
		applyWebkitRendering(variables);
		return status;
	} catch (error) {
		console.warn(`Could not choose how WebKitGTK draws: ${messageOf(error)}`);
		return { applies: false };
	}
}
