import { expect, test } from "bun:test";
import { join, relative } from "node:path";
import { build } from "vite";

/*
 * What the desktop window loads at start: the window's script and every chunk
 * it imports outright. The mock engine and its sample data are only for a
 * plain browser tab, so they load from ./engine/browser.ts when a tab asks.
 * One plain import of them from the rest of the interface would put them back
 * in the window's script, over the build's chunk limit (issue 1697).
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

/** The source files in the first load of the window's build, from the project's root. */
async function firstLoadModules(): Promise<string[]> {
	const built = await build({ configFile: join(root, "vite.config.ts"), logLevel: "silent", build: { write: false } });
	const output = [built].flat().flatMap(each => ("output" in each ? (each.output as unknown as Chunk[]) : []));
	const chunks = new Map(output.filter(each => each.type === "chunk").map(each => [each.fileName, each]));
	const first = new Set<Chunk>([...chunks.values()].filter(each => each.isEntry && each.name === "index"));
	// A set's loop also visits what is added to it on the way.
	for (const chunk of first) for (const imported of chunk.imports) first.add(chunks.get(imported)!);
	return [...first].flatMap(chunk => chunk.moduleIds.map(id => relative(root, id).replaceAll("\\", "/")));
}

test("the window's first load has neither the mock engine nor its sample data", async () => {
	const modules = await firstLoadModules();
	expect(modules).toContain("src/mainview/engine/index.ts");
	expect(modules.filter(each => /^src\/mainview\/engine\/(mock|browser\.ts)/.test(each))).toEqual([]);
}, 60_000);
