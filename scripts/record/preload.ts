// Loaded by every Bun process of a test being recorded, through BUN_INSPECT_PRELOAD (docs/test-records.md). It makes
// Bun load the sources under src from the run's instrumented copies, and tells which folders of the project Bun code
// lists. It does nothing in a process that is not being recorded.
import { plugin } from "bun";
import { mock } from "bun:test";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { HIT, JOURNAL_VARIABLE, note, RECORD_VARIABLE, ROOT_VARIABLE } from "./journal";

const run = process.env[RECORD_VARIABLE];
const root = process.env[ROOT_VARIABLE];
if (run && root && process.env[JOURNAL_VARIABLE]) {
	countHits();
	serveInstrumented(root, join(run, "mirror"));
	tellListings(root);
	tellWorkers();
	note("told", process.pid);
}

function countHits(): void {
	const seen = new Set<string>();
	(globalThis as unknown as Record<string, (file: string, number: number) => void>)[HIT] = (file, number) => {
		const key = `${file}#${number}`;
		if (seen.has(key)) return;
		seen.add(key);
		note("ran", file, number);
	};
}

/**
 * Serve each source under `src` from its instrumented copy, so that Bun does
 * not open the file itself and an open of it in the trace is a read of it as
 * data. A file with no copy is read as it is, and so is followed as a whole.
 * A style sheet means nothing to Bun, so it is answered without being read.
 */
function serveInstrumented(root: string, mirror: string): void {
	const sources = join(root, "src");
	const escaped = sources.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	plugin({
		name: "timber-record",
		setup(build) {
			build.onLoad({ filter: new RegExp(`^${escaped}/.*\\.[cm]?[jt]sx?$`) }, ({ path }) => {
				const copy = join(mirror, relative(root, path));
				const loader = path.endsWith("x") ? (path.endsWith(".tsx") ? "tsx" : "jsx") : /\.[cm]?ts$/.test(path) ? "ts" : "js";
				return { contents: readFileSync(existsSync(copy) ? copy : path, "utf8"), loader };
			});
			// What Bun itself answers for a style sheet.
			build.onLoad({ filter: new RegExp(`^${escaped}/.*\\.css$`) }, () => ({ exports: { default: {} }, loader: "object" }));
		},
	});
}

/** The module with each of these functions telling the folder it was asked to list, when it is in the project. */
function listing<Module extends object>(module: Module, names: string[], tell: (path: unknown) => void): Module {
	const real = module as Record<string, unknown>;
	const copy: Record<string, unknown> = { ...real };
	for (const name of names) {
		const list = real[name];
		if (typeof list !== "function") continue;
		copy[name] = (path: unknown, ...rest: unknown[]) => {
			tell(path);
			return (list as (...args: unknown[]) => unknown)(path, ...rest);
		};
	}
	return { ...copy, default: copy } as Module;
}

/** The part of a pattern before its first wildcard, which names the folder it looks in. */
const folderOf = (pattern: string): string => pattern.split("/").slice(0, pattern.split("/").findIndex(part => /[*?[{]/.test(part))).join("/");

/**
 * Tell each folder of the project that Bun code lists. The names a module
 * imports from node:fs are bound when it is loaded, so the module itself is
 * replaced, before any test file loads.
 */
function tellListings(root: string): void {
	const tell = (path: unknown) => {
		const named = resolve(String(path instanceof URL ? path.pathname : path));
		// Where a link leads is what is listed.
		const full = existsSync(named) ? realpathSync(named) : named;
		const within = relative(root, full);
		if (!within.startsWith("..") && !within.split("/").includes("node_modules")) note("listed", within || ".");
	};
	const pattern = (value: unknown) => {
		for (const each of [value].flat()) tell(folderOf(String(each)) || ".");
	};
	const promises = listing({ ...fsp }, ["readdir", "opendir", "cp", "watch"], tell);
	const sync = listing(listing({ ...fs }, ["readdirSync", "readdir", "opendirSync", "opendir", "cpSync", "cp", "watch"], tell), ["globSync", "glob"], pattern);
	const whole = { ...sync, promises, default: { ...sync, promises } };
	for (const name of ["node:fs", "fs"]) mock.module(name, () => whole);
	for (const name of ["node:fs/promises", "fs/promises"]) mock.module(name, () => promises);

	const glob = Bun.Glob.prototype as unknown as Record<string, (this: unknown, options?: string | { cwd?: string }) => unknown>;
	for (const name of ["scan", "scanSync"]) {
		const scan = glob[name]!;
		glob[name] = function (options) {
			tell((typeof options === "string" ? options : options?.cwd) ?? process.cwd());
			return scan.call(this, options);
		};
	}
}

/** A worker has a global of its own, where nothing counts what runs. */
function tellWorkers(): void {
	const Real = globalThis.Worker;
	globalThis.Worker = class extends Real {
		constructor(...args: ConstructorParameters<typeof Worker>) {
			note("unknown", "started a Worker, which the recorder cannot follow");
			super(...args);
		}
	};
}
