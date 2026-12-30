// Closing a landed branch's own pull request with the GitHub CLI (issue 1552). The only command of finishing a
// landing that is not Timber's. What it prints is never logged.
const CLOSE_MILLISECONDS = 60_000;
const WHY_LIMIT = 300;

/** Runs `gh` with `args` in the repository's folder; null when it worked, else why not in a sentence. */
export async function closeWithGh(repository: string, args: string[], environment: Record<string, string | undefined> = process.env): Promise<string | null> {
	try {
		const child = Bun.spawn(["gh", ...args], {
			cwd: repository,
			stdin: "ignore",
			stdout: "ignore",
			stderr: "pipe",
			env: { ...environment, GH_PROMPT_DISABLED: "1" },
			timeout: CLOSE_MILLISECONDS,
		});
		const [said, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);
		if (code === 0) return null;
		if (child.signalCode !== null) return "gh did not finish in time and was stopped. Look on GitHub whether the pull request is closed.";
		return said.trim().slice(0, WHY_LIMIT) || `gh exited with code ${code}.`;
	} catch (error) {
		return `The GitHub CLI, gh, could not be run: ${error instanceof Error ? error.message : String(error)}`;
	}
}
