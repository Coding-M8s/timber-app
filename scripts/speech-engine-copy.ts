// What electrobun.config.ts copies for the speech engine (issue 922): sherpa-onnx's JavaScript and this platform's
// prebuilt files, beside the main process's bundle, where speech-worker.js requires them. See docs/architecture.md,
// "Speech to text".
import { existsSync } from "node:fs";
import { join } from "node:path";
import { SPEECH_ENGINE_PACKAGE, speechEnginePackage } from "../src/bun/speech-engine-package";

/**
 * The copy entries, or none when the platform has no prebuilt files installed: the app then says the engine is missing.
 * With `required`, as in a release, that is an error instead.
 */
export function speechEngineCopy(root: string, platform: string, arch: string, required: boolean): Record<string, string> {
	const folders = [SPEECH_ENGINE_PACKAGE, speechEnginePackage(platform, arch)].map(name => `node_modules/${name}`);
	const missing = folders.find(folder => !existsSync(join(root, folder)));
	if (missing !== undefined) {
		if (required) throw new Error(`${missing} is missing, so this release would have no speech engine. Run bun install first.`);
		return {};
	}
	return Object.fromEntries(folders.map(folder => [folder, `bun/${folder}`]));
}
