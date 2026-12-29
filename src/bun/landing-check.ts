// Running the check command (issue 1537): in the landing worktree, in a process group of its own, so that
// stopping it stops all it started.
import { OUTPUT_LIMIT_BYTES } from "../shared/captured-output";
import { agentRunEnvironment, runOnce } from "./run-agent";

/** The longest a timer can wait. A check is stopped by the person, not by a clock. */
const NO_LIMIT = 2 ** 31 - 1;

export interface CheckRun {
	passed: boolean;
	/** The end of what it printed. */
	output: string;
}

export async function runCheck(check: string, cwd: string, environment: Record<string, string | undefined>, signal: AbortSignal): Promise<CheckRun> {
	const platform = process.platform;
	const command = platform === "win32" ? ["cmd", "/d", "/s", "/c", check] : ["sh", "-c", `exec 2>&1\n${check}`];
	let kill = () => {};
	const stop = () => kill();
	signal.addEventListener("abort", stop, { once: true });
	try {
		const ran = await runOnce({
			command,
			cwd,
			env: agentRunEnvironment(environment, null, ""),
			input: null,
			outputBytes: OUTPUT_LIMIT_BYTES,
			errorBytes: OUTPUT_LIMIT_BYTES,
			timeoutMilliseconds: NO_LIMIT,
			platform,
			onStart: killer => {
				kill = killer;
				if (signal.aborted) killer();
			},
		});
		if (!ran.started) return { passed: false, output: ran.message };
		return { passed: ran.exitCode === 0, output: `${ran.out.text}${ran.err.text}`.slice(-OUTPUT_LIMIT_BYTES) };
	} finally {
		signal.removeEventListener("abort", stop);
	}
}
