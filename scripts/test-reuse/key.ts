// The key of a test file's result (issue 1510; docs/test-change.md): a hash of everything the result depends on.
// Two worktrees with the same key for a file would run the same test on the same code.
//
// A record was made at the map's commit, and code changed since may use what it does not name. So the key holds
// every file of the working tree, ignored ones too, and beside it what the record names that the tree does not:
// installed packages, programs, and files outside the project.
import { join } from "node:path";
import type { TestMap, TestRecord } from "../record/format";
import { git } from "../test-change/git";
import { hashOf, namesUnder, stateOf } from "./files";
import { type Machine, machineState } from "./machine";
import { packagesOf } from "./packages";

/** Changed when what a key holds changes, so that no older result is taken for a newer key's. */
const KEY_VERSION = 1;

/** A file's key, or why its result is not reused. */
export type Key = { key: string } | { refused: string };

/** Programs whose version a key holds for every test. */
const VERSIONED = new Set(["bun", "git", "timber", "chrome", "chrome-pinned"]);

function memo<Value>(make: (name: string) => Value): (name: string) => Value {
	const known = new Map<string, Value>();
	return name => {
		if (!known.has(name)) known.set(name, make(name));
		return known.get(name)!;
	};
}

/**
 * Ignored folders that tools write for themselves and no test reads: with them no two worktrees would match.
 * Of `.hutch`, the Electrobun devkit is read all the same, and added back.
 */
const TOOL_FOLDERS = /(^|\/)(node_modules|\.fallow|coverage)\/$|^(\.superpowers|docs\/superpowers|\.hutch|\.cottontail-tmp|\.claude|vendor)\//;

const listedBy = (root: string, ...args: string[]): string[] => git(root, "ls-files", "-z", ...args, "--exclude-standard").split("\0").filter(Boolean);

/** The devkit the test pages are built from where it is there (vite.config.ts). */
const DEVKIT = ".hutch/devkit";

const filesIn = (root: string, folder: string): string[] =>
	namesUnder(join(root, folder)).filter(name => !name.endsWith("/")).map(name => `${folder.replace(/\/$/, "")}/${name}`);

/** The files Git ignores, which a test may read all the same: a build's output, say. */
function ignored(root: string): string[] {
	const listed = listedBy(root, "--others", "--ignored", "--directory")
		.filter(path => !TOOL_FOLDERS.test(path))
		.flatMap(path => (path.endsWith("/") ? filesIn(root, path) : [path]));
	return [...listed, ...filesIn(root, DEVKIT)];
}

/**
 * Every file of the working tree, ignored ones too, with what it holds. `nested` is a repository inside
 * this one, a submodule among them, whose files Git does not list: what it holds is in no key.
 */
function treeState(root: string, state: (path: string) => string): { hash: string; nested: string | undefined } {
	const files = [...new Set([...listedBy(root, "--cached", "--others"), ...ignored(root)])].sort();
	const states = files.map(path => [path, state(path)] as const);
	return { hash: hashOf(states.flat().join("\0")), nested: states.find(([, what]) => what === "folder")?.[0] };
}

/**
 * The keys of a project as it is now: what is read is read once. A second call reads it all again, to see
 * whether anything changed while the tests ran.
 */
export function keys(root: string, map: TestMap, machine: Machine): (test: string) => Key {
	const state = memo(path => stateOf(join(root, path)));
	const outside = memo(path => stateOf(path.replace(/^~/, machine.home)));
	const listed = memo(folder => hashOf(namesUnder(join(root, folder)).join("\0")));
	const program = memo(name => {
		const found = machine.which(name);
		return found ? stateOf(found) : "missing";
	});
	const packages = packagesOf(root);
	const tree = treeState(root, state);
	const shared = hashOf(JSON.stringify([KEY_VERSION, machineState(root, machine), tree.hash, packages.all]));

	/** What a record and the builds it uses name. */
	function named(test: string, record: TestRecord): unknown {
		const builds = (record.builds ?? []).map(name => map.builds[name]);
		if (builds.includes(undefined)) return null;
		const all = (field: "files" | "packages" | "absent" | "listed"): string[] =>
			[...new Set([...(record[field] ?? []), ...builds.flatMap(build => build![field])])].sort();
		const files = [...new Set([test, ...Object.keys(record.ran ?? {}), ...(record.sheets ?? []), ...(record.checked ?? []), ...all("files"), ...all("absent")])].sort();
		return {
			files: files.map(path => [path, state(path)]),
			listed: all("listed").map(folder => [folder, listed(folder)]),
			packages: all("packages").map(name => [name, packages.content(name)]),
			programs: (record.programs ?? []).filter(name => !VERSIONED.has(name)).map(name => [name, program(name)]),
			outside: (record.outside ?? []).filter(path => !writtenByPrograms(path)).map(path => [path, outside(path)]),
		};
	}

	return test => {
		if (tree.nested !== undefined) return { refused: `the tree holds a repository of its own, ${tree.nested}` };
		const record = map.tests[test];
		if (!record) return { refused: "it has no record" };
		if (record.unknown?.length) return { refused: `its record is unknown: ${record.unknown.join("; ")}` };
		const held = named(test, record) as { outside: [string, string][] } | null;
		if (held === null) return { refused: "its record names a page build the map lacks" };
		const unread = held.outside.find(([, what]) => what === "other" || what === "folder");
		if (unread) return { refused: `it uses ${unread[0]}, which is no file` };
		return { key: hashOf(JSON.stringify([shared, test, held])) };
	};
}

/**
 * Files under the home folder that a program writes for itself as it runs, and no result depends on: Chrome's
 * crash reporter and certificate store, and gh's device id. With them no browser test would ever be reused.
 */
export function writtenByPrograms(path: string): boolean {
	return /^~\/(\.config\/google-chrome[^/]*\/Crash Reports\/|\.local\/share\/pki\/|\.local\/state\/gh\/)/.test(path);
}
