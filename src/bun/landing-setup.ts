// The setup scripts of a new landing worktree (issue 1537), run without a terminal: the landing waits for them.

import { messageOf } from "../shared/error-message";
import type { TimberStatus } from "../shared/model";
import { worktreeSetupArguments } from "../shared/worktree-commands";
import { runOnce } from "./run-agent";
import { describeTimberStatus } from "./timber";

/** A real setup takes as long as it takes, so this is the longest wait a timer can hold. A stop ends it. */
const NO_TIME_LIMIT = 2_147_483_647;
const KEPT_BYTES = 8192;

export interface LandingSetUpOptions {
	timber: () => Promise<TimberStatus>;
	environment?: Record<string, string | undefined>;
}

/** `setUp` of the landing runner (./landing.ts): `timber open --setup` in the worktree. Answers why it failed, or null. */
export function createLandingSetUp({ timber, environment = process.env }: LandingSetUpOptions) {
	return async (_repository: string, worktree: string, signal: AbortSignal): Promise<string | null> => {
		const status = await timber();
		if (status.state !== "ready") return `${describeTimberStatus(status)}.`;
		if (signal.aborted) return "Setup was stopped before it ran.";
		let kill = () => {};
		const stop = () => kill();
		signal.addEventListener("abort", stop, { once: true });
		try {
			const run = await runOnce({
				command: [status.path, ...worktreeSetupArguments(worktree)],
				cwd: worktree,
				env: environment,
				input: null,
				outputBytes: KEPT_BYTES,
				errorBytes: KEPT_BYTES,
				timeoutMilliseconds: NO_TIME_LIMIT,
				platform: process.platform,
				onStart: started => {
					kill = started;
					if (signal.aborted) started();
				},
			});
			if (!run.started) return `Setup could not start: ${run.message}.`;
			if (signal.aborted) return "Setup was stopped.";
			if (run.exitCode === 0) return null;
			// What setup printed is private: it is shown with the landing and never logged.
			const printed = run.err.text.trim() || run.out.text.trim();
			return `Setup failed${run.exitCode === null ? "" : ` with exit code ${run.exitCode}`}.${printed === "" ? "" : ` ${printed}`}`;
		} catch (error) {
			return `Setup could not run: ${messageOf(error)}.`;
		} finally {
			signal.removeEventListener("abort", stop);
		}
	};
}
