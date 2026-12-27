import { terminalFontStack, type TerminalAppearance } from "../shared/terminal-appearance";
import { terminalAppearance } from "./terminal-look";

/** How long a terminal waits for its font before it draws with whatever is there. */
const FONT_WAIT_MILLISECONDS = 1500;

/**
 * Resolves once the terminal's font is loaded, or after a short wait. xterm
 * measures a cell when it opens: measured with a stand-in font, every cell is
 * the wrong width and the text looks cut. Never rejects.
 */
export function terminalFontReady(appearance: TerminalAppearance = terminalAppearance()): Promise<void> {
	const fonts = typeof document === "undefined" ? undefined : document.fonts;
	if (!fonts) return Promise.resolve();
	const family = terminalFontStack(appearance.fontFamily);
	const size = appearance.fontSize;
	const loaded = Promise.all([fonts.load(`${size}px ${family}`), fonts.load(`600 ${size}px ${family}`)]).then(() => {}, () => {});
	return Promise.race([loaded, new Promise<void>(resolve => setTimeout(resolve, FONT_WAIT_MILLISECONDS))]);
}
