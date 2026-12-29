// What Bun's JUnit report says of a run, for the recorder and for the reuse of results.

const NAMED = { quot: "\"", apos: "'", lt: "<", gt: ">", amp: "&" };
const unescaped = (text: string): string => text.replace(/&(quot|apos|lt|gt|amp);/g, (_, name: keyof typeof NAMED) => NAMED[name]);
const attribute = (tag: string, name: string): string | undefined => {
	const found = new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1];
	return found === undefined ? undefined : unescaped(found);
};

/** The test cases a report says were skipped, and the file of each. */
function skippedCases(report: string): { file: string; name: string }[] {
	return [...report.matchAll(/<testcase [^>]*?(?<!\/)>\s*<skipped/g)]
		.map(([tag]) => ({ file: attribute(tag, "file") ?? "", name: attribute(tag, "name") ?? "" }));
}

/** The names of the tests a JUnit report says were skipped. */
export const skippedTests = (report: string): string[] => skippedCases(report).map(({ name }) => name);

/** How one test file did. */
export interface FileResult {
	failures: number;
	skipped: string[];
	/** Its tests' durations together, in milliseconds. */
	duration: number;
}

/**
 * Each test file of a report, by its path. A file that threw while it loaded
 * is not in Bun's report at all.
 */
export function fileResults(report: string): Map<string, FileResult> {
	const files = new Map<string, FileResult>();
	for (const [tag] of report.matchAll(/<testsuite [^>]*>/g)) {
		const file = attribute(tag, "file");
		if (file === undefined) continue;
		const known = files.get(file) ?? { failures: 0, skipped: [], duration: 0 };
		// A file's own suite comes first and holds what the suites inside it count again.
		known.failures = Math.max(known.failures, Number(attribute(tag, "failures") ?? 0));
		known.duration = Math.max(known.duration, Math.round(Number(attribute(tag, "time") ?? 0) * 1000));
		files.set(file, known);
	}
	for (const { file, name } of skippedCases(report)) files.get(file)?.skipped.push(name);
	return files;
}
