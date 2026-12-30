// The nightly look (issue 1559; .github/workflows/record-nightly.yml): record the test map of main again when
// something merged since the last one, or when GitHub is about to delete it. It starts record.yml rather than
// skipping inside it, so that every successful run of record.yml on main has a map.
import { git, run } from "./test-change/git";
import { newestRecording, type Recording } from "./test-change/map";

/** record.yml keeps a map 14 days: this leaves two nights to record it again. */
export const RECORD_AGAIN_DAYS = 12;

/** Why main at `head` is to be recorded, or null when the last recording will do. */
export function whyRecord(head: string, last: Recording | undefined, now: number): string | null {
	if (!last) return "no recording on main has a map";
	if (last.headSha !== head) return `main moved since the last map, of ${last.headSha}`;
	const days = (now - Date.parse(last.createdAt)) / (24 * 60 * 60 * 1000);
	return days >= RECORD_AGAIN_DAYS ? `the last map is ${Math.floor(days)} days old and will be deleted` : null;
}

/** Start a recording when one is due, and answer the exit code. */
export function nightly(root: string, runner: typeof run = run, now = Date.now(), print: (line: string) => void = console.log): number {
	const last = newestRecording(root, runner);
	if (typeof last === "string") {
		print(last);
		return 1;
	}
	const why = whyRecord(git(root, "rev-parse", "HEAD").trim(), last, now);
	if (why === null) {
		print("Nothing to record: nothing merged since the last map.");
		return 0;
	}
	print(`Recording: ${why}.`);
	const started = runner(root, ["gh", "workflow", "run", "record.yml", "--ref", "main"]);
	if (started.code !== 0) print(`gh could not start the recording: ${started.stderr.trim()}`);
	return started.code === 0 ? 0 : 1;
}

if (import.meta.main) process.exitCode = nightly(process.cwd());
