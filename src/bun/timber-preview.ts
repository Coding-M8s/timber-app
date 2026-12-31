import { createOutputCapture } from "../shared/captured-output";
import { messageOf } from "../shared/error-message";
import type { TimberFailure } from "../shared/model";
import { describeTimberCommand } from "../shared/timber-result";

/** A preview only reads the repository, so anything this slow is stuck. */
export const PREVIEW_TIMEOUT_MS = 30_000;

export interface TimberPreviewRun {
	executable: string;
	/** Everything after `timber`. */
	arguments: string[];
	folder: string;
	environment: Record<string, string | undefined>;
	/** What did not happen, as a message ends: "Nothing was removed." */
	unchanged: string;
	/** `PREVIEW_TIMEOUT_MS` by default. */
	timeoutMs?: number;
}

/**
 * Run one of Timber's preview commands, which print what they would do on
 * standard output and change nothing: what it printed, or why there is no
 * preview. Timber is run as an executable plus an argument array, never
 * through a shell, with standard input closed. Nothing it printed is logged.
 */
export async function runTimberPreview(run: TimberPreviewRun): Promise<{ ok: true; printed: string } | { ok: false; failure: TimberFailure }> {
	const { folder, unchanged, timeoutMs = PREVIEW_TIMEOUT_MS } = run;
	const command = describeTimberCommand(run.arguments);
	const failed = (diagnostic: string, output: TimberFailure["output"]) => ({ ok: false as const, failure: { command, diagnostic, output } });

	// Standard output is the preview. Standard error is Timber's diagnostic when it refuses.
	let printed: string;
	let exitCode: number | null;
	let stopped: boolean;
	const errors = createOutputCapture();
	try {
		const child = Bun.spawn([run.executable, ...run.arguments], {
			cwd: folder,
			stdin: "ignore",
			stdout: "pipe",
			stderr: "pipe",
			env: run.environment,
			timeout: timeoutMs,
		});
		const collect = async (stream: ReadableStream<Uint8Array>) => {
			for await (const chunk of stream) errors.add(chunk);
		};
		[printed] = await Promise.all([new Response(child.stdout).text(), collect(child.stderr), child.exited]);
		exitCode = child.exitCode;
		stopped = child.signalCode !== null;
	} catch (error) {
		return failed(`Could not run the preview in ${folder}: ${messageOf(error)}`, null);
	}

	const output = errors.finish();
	if (stopped) return failed(`The preview was stopped before it finished. The app waits ${timeoutMs / 1000} seconds for it. ${unchanged}`, output);
	if (exitCode !== 0) {
		// Timber says why on one line of standard error. That line is shown as it is, not interpreted, and leaves no details to show beside it.
		const said = output.text.trim();
		if (said !== "" && !said.includes("\n") && !output.truncated) return failed(said.replace(/^error: /, ""), null);
		return failed(`The preview exited with code ${exitCode} and gave no preview. The details below show what it printed. ${unchanged}`, output);
	}
	return { ok: true, printed };
}
