import { join, resolve } from "node:path";
import { build } from "vite";
import { recordingConfig } from "../../scripts/record/vite";
import { appSources, cacheFolder, cachedBuild } from "./build-cache";

/*
 * The phone page as `bun run build:phone` makes it, built once for the test run
 * (./build-cache.ts) for the tests that serve it, and built again when what it
 * is made from changes. Delete node_modules/.cache/timber-test-phone-page to
 * build it again regardless.
 */

const config = resolve(import.meta.dirname, "../../vite.phone.config.ts");

/** The files the phone page's build reads, and this file, which says how it is built. */
export const phonePageInputs = (): string[] => [...appSources(), config, join(import.meta.dirname, "phone-page-build.ts")];

/** The folder of the built phone page: index.html, its assets, and phone-build.json. Only read it. */
export const phonePageFolder = cachedBuild({
	cacheRoot: cacheFolder("timber-test-phone-page"),
	inputs: phonePageInputs,
	marker: "phone-build.json",
	build: outDir => build(recordingConfig({ configFile: config, logLevel: "silent", build: { outDir, emptyOutDir: true } })),
});
