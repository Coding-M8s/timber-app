// The process a merge under test runs in (issue 1537). It is told one file at a time over IPC and knows
// nothing of cases, so a merge cannot look its answer up by one. What it prints goes nowhere.
import type { MergeFile, MergeInput } from "../../src/shared/landing";

async function load(path: string): Promise<MergeFile | string> {
	try {
		const module = await import(path) as { mergeFile?: unknown };
		return typeof module.mergeFile === "function" ? module.mergeFile as MergeFile : "the module exports no mergeFile";
	} catch (error) {
		return `the module did not load: ${String(error)}`;
	}
}

const merge = await load(process.argv[2]!);

process.on("message", (line: string) => {
	const { n, input } = JSON.parse(line) as { n: number; input: MergeInput };
	try {
		if (typeof merge === "string") throw new Error(merge);
		process.send!(JSON.stringify({ n, answer: merge(input) }));
	} catch (error) {
		process.send!(JSON.stringify({ n, thrown: String(error) }));
	}
});
process.send!(JSON.stringify({ ready: true }));
