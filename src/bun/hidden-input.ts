/**
 * Whether the program in a terminal hides what is typed, as for a password (issue 1165). Such a program turns the
 * terminal's echo off and leaves its line mode on. A shell at its prompt and a full-screen program turn both off, since
 * they draw the letters themselves. `stty` reads the settings of the terminal that the session's leading process has,
 * and changes nothing. A program behind `ssh` or a multiplexer cannot be told, nor anything on Windows: the answer
 * is no there, and the phone looks at the words before the cursor too.
 *
 * On Windows a ConPTY session's console input mode can be read from outside without changing it, but it does not
 * tell a hidden prompt (issue 1598): programs there read keys one at a time and draw them, or not, themselves, so
 * password prompts read the same modes as prompts and menus that show what is typed, and an agent's mode changes from
 * screen to screen. See docs/verification/1598-windows-hidden-input.md.
 */

/** Whether `stty -a` says that a line is read with its letters not shown. */
export function hiddenIn(settings: string): boolean {
	const words = settings.split(/[\s;]+/);
	return words.includes("icanon") && words.includes("-echo");
}

const TIME_LIMIT_MS = 2_000;

/** What a command prints, or "" when it fails. */
async function printed(command: readonly string[]): Promise<string> {
	try {
		const child = Bun.spawn([...command], { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: TIME_LIMIT_MS });
		const text = await new Response(child.stdout).text();
		return await child.exited === 0 ? text : "";
	} catch {
		return "";
	}
}

/** The command that reads the settings of a process's terminal, or null where there is none. */
async function sttyFor(pid: number, platform: NodeJS.Platform): Promise<string[] | null> {
	if (platform === "linux") return ["stty", "-a", "-F", `/proc/${pid}/fd/0`];
	if (platform !== "darwin") return null;
	const name = (await printed(["ps", "-o", "tty=", "-p", String(pid)])).trim();
	return /^ttys?\w+$/.test(name) ? ["stty", "-a", "-f", `/dev/${name}`] : null;
}

/** Whether the terminal of a session's leading process hides what is typed now. False when it cannot be told. */
export async function hidesInput(pid: number | undefined, platform: NodeJS.Platform = process.platform): Promise<boolean> {
	if (pid === undefined || pid <= 0) return false;
	const command = await sttyFor(pid, platform);
	return command !== null && hiddenIn(await printed(command));
}
