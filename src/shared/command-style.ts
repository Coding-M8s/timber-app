/**
 * How the app writes the commands it shows: as a POSIX shell reads them, or
 * as PowerShell does (src/shared/powershell-line.ts). It is the desktop's,
 * never the browser's: the main process and the desktop window set it when
 * they start, and a phone takes it from the desktop's welcome. Until it is
 * set it is POSIX, as in the browser build and the tests.
 *
 * It is one value for the process, not an argument, because the text is
 * compared: the desktop refuses a start whose command is no longer the one
 * the window or the phone showed (`stillShown` in open-request.ts), so every
 * caller must write it the same way. It never changes how a command runs.
 */
export type CommandStyle = "posix" | "powershell";

let style: CommandStyle = "posix";

export const commandStyle = (): CommandStyle => style;

export function setCommandStyle(next: CommandStyle): void {
	style = next;
}

/** The style of an operating system, as `process.platform` names it. */
export const commandStyleOn = (platform: string): CommandStyle => (platform === "win32" ? "powershell" : "posix");
