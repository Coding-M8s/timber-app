// Packages, pins, and build settings (issue 1509; docs/test-change.md): what a change of package.json or
// bun.lock reaches, and the changes after which every test runs.
import { type Choosing, Tier } from "./choice";

/** The keys of package.json whose change reaches only what reads them: every other one runs everything. */
const NARROW_KEYS = new Set(["scripts", "name", "version", "description", "license", "private", "dependencies", "devDependencies", "optionalDependencies", "overrides"]);
/** The keys whose values the app and its builds read. */
const READ_KEYS = ["name", "version", "description"];

type Json = Record<string, unknown>;

/** An object's JSON, trailing commas allowed, as bun.lock has them. Null when it is not one. */
function object(text: string | null): Json | null {
	try {
		const value = JSON.parse((text ?? "{}").replace(/,(\s*[}\]])/g, "$1")) as unknown;
		return typeof value === "object" && value !== null ? (value as Json) : null;
	} catch {
		return null;
	}
}

const differing = (before: Json, after: Json): string[] =>
	[...new Set([...Object.keys(before), ...Object.keys(after)])].filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]));

const versions = (choosing: Choosing, path: string): [Json | null, Json | null] => {
	const { tree } = choosing.project;
	return [object(tree.before(path)), object(tree.after(path))];
};

/** Why every test runs for this change, or null. */
export function wholeSuite(choosing: Choosing): string | null {
	for (const { path } of choosing.input.changes) {
		if (path === ".bun-version") return "the pinned Bun changed (.bun-version)";
		if (path !== "package.json" && path !== "bun.lock") continue;
		const [before, after] = versions(choosing, path);
		if (!before || !after) return `${path} could not be read`;
		const other = path === "package.json" ? differing(before, after).find(key => !NARROW_KEYS.has(key)) : undefined;
		if (other !== undefined) return `package.json changed "${other}"`;
	}
	return null;
}

/** The scripts that changed, as a test would name one to run it. */
function changedScripts(before: Json, after: Json): string[] {
	const [old, next] = [(before.scripts ?? {}) as Json, (after.scripts ?? {}) as Json];
	return differing(old, next);
}

/** What of package.json changed: the tests that name it or a changed script, and what reads its own values. */
export function packageChange(choosing: Choosing): void {
	const [before, after] = versions(choosing, "package.json");
	if (!before || !after) return;
	const scripts = changedScripts(before, after).map(name => new RegExp(`\\brun["', ]+${name.replace(/[^\w:-]/g, "")}(?![\\w:-])`));
	for (const test of choosing.input.tests) {
		const text = choosing.text(test);
		if (text.includes("package.json") || scripts.some(script => script.test(text))) choosing.add(test, Tier.direct, "names package.json or a changed script");
	}
	if (!differing(before, after).some(key => READ_KEYS.includes(key))) return;
	choosing.exported.push(["package.json", "*"]);
	// A build writes them into its pages.
	for (const build of choosing.records.builds(entry => entry.files.includes("package.json"))) {
		choosing.add(choosing.records.using(build), Tier.broad, `the ${build} build reads package.json`);
	}
}

/** The packages whose locked version or content differs. */
function changedPackages(before: Json, after: Json): string[] {
	const [old, next] = [(before.packages ?? {}) as Json, (after.packages ?? {}) as Json];
	// A key is a path of packages, as "a/@scope/b": the last one is what changed.
	return [...new Set(differing(old, next).map(key => key.match(/(@[^/]+\/)?[^/]+$/)![0]))];
}

export function lockedChange(choosing: Choosing): void {
	const [before, after] = versions(choosing, "bun.lock");
	if (!before || !after) return;
	for (const name of changedPackages(before, after)) {
		choosing.add(choosing.records.naming("packages", name), Tier.direct, `reads the package ${name}, which changed`);
		for (const build of choosing.records.builds(entry => entry.packages.includes(name))) {
			choosing.add(choosing.records.using(build), Tier.broad, `the package ${name} changed (the ${build} build)`);
		}
	}
}
