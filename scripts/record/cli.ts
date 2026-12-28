// What is done with recorded maps (docs/test-records.md):
//   bun scripts/record/cli.ts merge <out.json> <map.json or .json.gz>...   unite shards, or two recordings of a commit
//   bun scripts/record/cli.ts compare <map> <map>                         what two recordings differ in
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { testFiles } from "../test";
import { compareMaps, mergeMaps, summarize, withMissing, type TestMap } from "./format";

export function readMap(path: string): TestMap {
	const bytes = readFileSync(path);
	return JSON.parse((path.endsWith(".gz") ? Buffer.from(Bun.gunzipSync(new Uint8Array(bytes))) : bytes).toString()) as TestMap;
}

/** Write the map, gzipped beside it, and print its size and what it holds. Every test file of the project has a record. */
function merge(out: string, parts: string[]): void {
	const map = withMissing(mergeMaps(parts.map(readMap)), testFiles(resolve(import.meta.dirname, "../..")));
	const text = JSON.stringify(map);
	const packed = Bun.gzipSync(text);
	writeFileSync(out, out.endsWith(".gz") ? packed : text);
	console.log(JSON.stringify({ bytes: Buffer.byteLength(text), gzipped: packed.length, ...summarize(map) }, null, 2));
}

function compare(a: string, b: string): void {
	const differences = compareMaps(readMap(a), readMap(b));
	for (const { test, first, second } of differences) {
		console.log(test);
		for (const line of first) console.log(`  - ${line}`);
		for (const line of second) console.log(`  + ${line}`);
	}
	console.log(`${differences.length} test files differ.`);
}

const [command, ...rest] = process.argv.slice(2);
if (command === "merge" && rest.length >= 2) merge(rest[0]!, rest.slice(1));
else if (command === "compare" && rest.length === 2) compare(rest[0]!, rest[1]!);
else {
	console.error("Use: merge <out.json> <map>..., or compare <map> <map>.");
	process.exit(1);
}
