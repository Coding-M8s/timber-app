import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { build } from "vite";

/*
 * What a phone loads before its first screen draws: the page's script and
 * every chunk it imports outright. One plain import of a screen or of the demo
 * from that part of the page would put it back there, with no warning from the
 * build (issue 1354).
 */

const root = join(import.meta.dir, "..");

interface Chunk {
	type: string;
	name: string;
	fileName: string;
	isEntry: boolean;
	imports: string[];
	moduleIds: string[];
}

/** The source files in the first load of the phone page's build, from the project's root. */
async function firstLoadModules(): Promise<string[]> {
	const built = await build({ configFile: join(root, "vite.phone.config.ts"), logLevel: "silent", build: { write: false } });
	const output = [built].flat().flatMap(each => ("output" in each ? (each.output as unknown as Chunk[]) : []));
	const chunks = new Map(output.filter(each => each.type === "chunk").map(each => [each.fileName, each]));
	const first = new Set<Chunk>([...chunks.values()].filter(each => each.isEntry && each.name === "index"));
	// A set's loop also visits what is added to it on the way.
	for (const chunk of first) for (const imported of chunk.imports) first.add(chunks.get(imported)!);
	return [...first].flatMap(chunk => chunk.moduleIds.map(id => relative(root, id).replaceAll("\\", "/")));
}

test("the phone's first load has neither the screens loaded later nor the demo", async () => {
	const modules = await firstLoadModules();
	expect(modules).toContain("src/phone/screens/WorkspaceScreen.tsx");
	// IssuesScreen comes with AllowedIssuesScreen, which is what ./later-screens.ts names.
	const names = [...readFileSync(join(root, "src/phone/later-screens.ts"), "utf8").matchAll(/from "\.\/screens\/(\w+)"/g)].map(match => match[1]!);
	expect(names).toContain("WorktreeScreen");
	const later = [...names, "IssuesScreen"].map(name => `src/phone/screens/${name}.tsx`);
	expect(modules.filter(each => later.includes(each) || /^src\/(phone\/demo-|mainview\/engine\/mock)/.test(each))).toEqual([]);
}, 60_000);
