import type { Terminal } from "@xterm/xterm";

/**
 * Count the cells of emoji as the desktop's terminals do while its setting is
 * on (issue 1124). The table loads the first time, so a phone whose desktop
 * has it off never loads it. Where it cannot load, the terminal counts as before.
 */
export async function countEmoji(terminal: Terminal): Promise<void> {
	try {
		(await import("../mainview/terminal-graphemes")).countGraphemes(terminal);
	} catch (error) {
		console.warn("The widths of emoji could not be loaded.", error);
	}
}
