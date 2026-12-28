import { readdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { build } from "vite";
import { recordingConfig } from "../../scripts/record/vite";
import { appSources, cacheFolder, cachedBuild } from "./build-cache";

/**
 * The browser tests' pages, built once and kept, instead of each test file
 * starting a Vite dev server that builds the app from source on its first
 * load. The build is kept in node_modules/.cache/timber-test-pages under a
 * hash of everything it is built from, and shared by Bun's parallel workers
 * (./build-cache.ts).
 */

const projectRoot = resolve(import.meta.dirname, "../..");

/** The pages a browser test can open: each `*-page.tsx` in this folder. */
const PAGES = readdirSync(import.meta.dirname).filter(name => name.endsWith("-page.tsx")).sort();

/**
 * What the build reads: the app's sources, the pages and what they share,
 * this file, Vite's config, and the devkit's package.json. The devkit's other
 * files are left out, so delete the cache after changing those.
 */
const inputs = (): string[] => [
	...appSources(),
	...[...PAGES, "mount-test-app.tsx"].map(file => join(import.meta.dirname, file)),
	import.meta.filename,
	...["vite.config.ts", ".hutch/devkit/package.json"].map(file => join(projectRoot, file)),
];

/** The scripts and stylesheets each page loads, from Vite's manifest, by page file name. */
export type PageAssets = Record<string, { script: string; styles: string[] }>;

export interface ManifestChunk { file: string; css?: string[]; imports?: string[]; isEntry?: boolean; src?: string }

/** The stylesheets a chunk needs, its own and those of the chunks it imports, each once, in the order Vite would link them. */
export function stylesOf(manifest: Record<string, ManifestChunk>, chunk: ManifestChunk, seen = new Set<ManifestChunk>()): string[] {
	if (seen.has(chunk)) return [];
	seen.add(chunk);
	const imported = (chunk.imports ?? []).flatMap(key => manifest[key] ? stylesOf(manifest, manifest[key], seen) : []);
	return [...new Set([...imported, ...(chunk.css ?? [])])];
}

async function buildPages(outDir: string): Promise<void> {
	await build(recordingConfig({
		configFile: join(projectRoot, "vite.config.ts"),
		logLevel: "silent",
		// React's development build, as the dev server served, so StrictMode and React's checks still run.
		mode: "development",
		// The phone's pages (phone-demo-page.tsx, phone-keep-page.tsx) are the demo, as `bun run dev:phone` defines it; no other page reads these.
		define: { "process.env.NODE_ENV": JSON.stringify("development"), __PHONE_DEMO__: "true", __PHONE_BUILD__: JSON.stringify("test") },
		build: {
			outDir,
			emptyOutDir: true,
			manifest: "manifest.json",
			minify: false,
			sourcemap: false,
			reportCompressedSize: false,
			rollupOptions: { input: Object.fromEntries(PAGES.map(page => [page.replace(/\.tsx$/, ""), join(import.meta.dirname, page)])) },
		},
	}));
	const manifest = JSON.parse(await readFile(join(outDir, "manifest.json"), "utf8")) as Record<string, ManifestChunk>;
	const assets: PageAssets = {};
	for (const chunk of Object.values(manifest)) {
		const page = PAGES.find(name => chunk.isEntry && chunk.src?.endsWith(`tests/support/${name}`));
		if (page) assets[page] = { script: `/${chunk.file}`, styles: stylesOf(manifest, chunk).map(file => `/${file}`) };
	}
	if (Object.keys(assets).length !== PAGES.length) throw new Error(`The test page build is missing a page: ${PAGES.filter(page => !assets[page]).join(", ")}`);
	await writeFile(join(outDir, "pages.json"), JSON.stringify(assets));
}

const built = cachedBuild({ cacheRoot: cacheFolder("timber-test-pages"), inputs, marker: "pages.json", build: buildPages });

/**
 * The folder of the built pages and what each loads, building them first when
 * the sources changed since the last build. Delete
 * node_modules/.cache/timber-test-pages to build them again regardless.
 */
export async function testPages(): Promise<{ folder: string; assets: PageAssets }> {
	const folder = await built();
	return { folder, assets: JSON.parse(await readFile(join(folder, "pages.json"), "utf8")) as PageAssets };
}
