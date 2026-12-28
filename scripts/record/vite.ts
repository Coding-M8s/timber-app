// The page builds of a recording: the sources instrumented, the style sheets not minified, and a note of what each
// built sheet came from (docs/test-records.md). Outside a recording a build is left as it is.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import type { InlineConfig, Plugin } from "vite";
import { cssImports, cssRules } from "./css";
import { instrument } from "./functions";
import { RECORD_VARIABLE, ROOT_VARIABLE } from "./journal";
import type { BuildSheets } from "./page";

/** What a build says of itself, beside its folder. */
export interface BuildNotes extends BuildSheets {
	instrumented: string[];
}

/** The path of a file in the project, with forward slashes on every system. */
const inProject = (root: string, path: string): string => relative(root, path).replaceAll("\\", "/");

/** The folders whose code a build instruments: the app's, and the test pages'. */
const INSTRUMENTED = /^(src|tests\/support)\//;

/** A style sheet and every one it imports, as paths. A package's import is left to the package. */
function withImports(sheet: string, found = new Set<string>()): Set<string> {
	if (found.has(sheet) || !existsSync(sheet)) return found;
	found.add(sheet);
	for (const imported of cssImports(readFileSync(sheet, "utf8"))) {
		if (imported.startsWith(".")) withImports(resolve(dirname(sheet), imported), found);
	}
	return found;
}

interface Chunk {
	type: string;
	name?: string;
	fileName: string;
	moduleIds?: string[];
	imports?: string[];
	viteMetadata?: { importedCss?: Set<string> };
}

/** The modules of a chunk and of the chunks it imports. */
function modulesOf(bundle: Record<string, Chunk>, chunk: Chunk, seen = new Set<Chunk>()): string[] {
	if (seen.has(chunk)) return [];
	seen.add(chunk);
	return [...chunk.moduleIds ?? [], ...(chunk.imports ?? []).flatMap(name => (bundle[name] ? modulesOf(bundle, bundle[name], seen) : []))];
}

const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** The source style sheets a chunk was made from, with those they import. */
function sheetsOf(chunk: Chunk): string[] {
	const sources = (chunk.moduleIds ?? []).map(id => id.split("?")[0]!).filter(id => id.endsWith(".css"));
	return [...new Set(sources.flatMap(sheet => [...withImports(sheet)]))];
}

/** The built sheets of each chunk and the sources of each, and the rules of every source sheet. */
function sheetNotes(root: string, bundle: Record<string, Chunk>): BuildSheets {
	const sheets: Record<string, string[]> = {};
	const used = new Set<string>();
	for (const chunk of Object.values(bundle)) {
		const built = [...chunk.viteMetadata?.importedCss ?? []];
		const all = sheetsOf(chunk);
		// A chunk that only passes on another's sheet has no source of its own for it.
		if (built.length === 0 || all.length === 0) continue;
		const own = all.map(sheet => inProject(root, sheet)).filter(sheet => !sheet.includes("node_modules"));
		for (const file of built) sheets[baseName(file)] = [...new Set([...sheets[baseName(file)] ?? [], ...own])].sort();
		for (const sheet of all) used.add(sheet);
	}
	const keys = (inPackage: boolean) => [...new Set([...used]
		.filter(sheet => inProject(root, sheet).includes("node_modules") === inPackage)
		.flatMap(sheet => cssRules(readFileSync(sheet, "utf8")).map(rule => rule.key)))];
	return { sheets, rules: keys(false), others: keys(true) };
}

/** Fail for a built sheet whose sources were not found: its rules could not be traced to them. */
function allTraced(bundle: Record<string, Chunk>, sheets: BuildSheets["sheets"]): void {
	const lost = Object.values(bundle).filter(file => file.fileName.endsWith(".css") && !sheets[baseName(file.fileName)]).map(file => file.fileName);
	if (lost.length > 0) throw new Error(`No source was found for the built style sheets ${lost.join(", ")}.`);
}

/**
 * The plugin that instruments a build. A service worker has a global of its
 * own, where nothing counts what runs, so what it is made of is not named as
 * instrumented, and so is read as a whole.
 */
export function recordPlugin(root: string): Plugin {
	const instrumented = new Set<string>();
	return {
		name: "timber-record",
		enforce: "pre",
		transform(code, id) {
			const file = inProject(root, id);
			if (id.includes("?") || !INSTRUMENTED.test(file)) return null;
			const done = instrument(code, file);
			if (!done) return null;
			instrumented.add(file);
			return { code: done.code, map: null };
		},
		// Before Vite takes the chunks that hold only styles out of the bundle.
		generateBundle(options, output) {
			const bundle = output as unknown as Record<string, Chunk>;
			const worker = Object.values(bundle).find(chunk => chunk.type === "chunk" && chunk.name === "sw");
			for (const id of worker ? modulesOf(bundle, worker) : []) instrumented.delete(inProject(root, id));
			const notes: BuildNotes = { ...sheetNotes(root, bundle), instrumented: [...instrumented].sort() };
			const folder = options.dir!.replace(/[/\\]$/, "");
			mkdirSync(dirname(folder), { recursive: true });
			writeFileSync(`${folder}.json`, JSON.stringify(notes));
		},
		writeBundle(options, output) {
			const notes = JSON.parse(readFileSync(`${options.dir!.replace(/[/\\]$/, "")}.json`, "utf8")) as BuildNotes;
			allTraced(output as unknown as Record<string, Chunk>, notes.sheets);
		},
	};
}

/** `config` as it is, or in a recording, with what records the build. */
export function recordingConfig(config: InlineConfig): InlineConfig {
	const run = process.env[RECORD_VARIABLE];
	const root = process.env[ROOT_VARIABLE];
	if (!run || !root) return config;
	// Chrome's rules are matched with the source by their text, which minifying rewrites.
	return { ...config, plugins: [...config.plugins ?? [], recordPlugin(root)], build: { ...config.build, cssMinify: false } };
}
