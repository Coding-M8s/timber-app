// The installed packages as they are on disk: a worktree whose `bun install` is behind differs from one
// whose is not, whatever bun.lock says.
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { hashOf, stateOf } from "./files";

interface Installed {
	name: string;
	version: string;
	folder: string;
}

/** The folders in a `node_modules` that hold a package, a scope's packages among them. */
function packageFolders(modules: string): string[] {
	let names: string[];
	try {
		names = readdirSync(modules).filter(name => !name.startsWith("."));
	} catch {
		return [];
	}
	return names.sort().flatMap(name => (name.startsWith("@") ? packageFolders(join(modules, name)) : [join(modules, name)]));
}

function versionOf(folder: string): string {
	try {
		return String((JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as { version?: unknown }).version);
	} catch {
		return "unknown";
	}
}

const nameOf = (folder: string): string => folder.slice(folder.lastIndexOf("node_modules/") + "node_modules/".length);

function installedIn(modules: string): Installed[] {
	return packageFolders(modules).flatMap(folder => [
		{ name: nameOf(folder), version: versionOf(folder), folder },
		...installedIn(join(folder, "node_modules")),
	]);
}

/** Every file of a package, without the packages inside it. */
function contentOf(folder: string): string {
	const names = readdirSync(folder, { withFileTypes: true }).filter(entry => entry.name !== "node_modules").sort((a, b) => (a.name < b.name ? -1 : 1));
	return hashOf(names.map(entry => {
		const path = join(folder, entry.name);
		return `${entry.name}\0${entry.isDirectory() ? contentOf(path) : stateOf(path)}`;
	}).join("\0"));
}

/** The packages of a project: every one with its version, and the content of the named ones. */
export function packagesOf(root: string): { all: string[]; content: (name: string) => string[] } {
	const modules = join(root, "node_modules");
	const installed = existsSync(modules) ? installedIn(realpathSync(modules)) : [];
	const hashed = new Map<string, string[]>();
	return {
		all: installed.map(({ name, version }) => `${name}@${version}`).sort(),
		content(name) {
			let found = hashed.get(name);
			if (!found) hashed.set(name, found = installed.filter(one => one.name === name).map(one => contentOf(one.folder)).sort());
			return found;
		},
	};
}
