/**
 * What the mock shell's `sample` prints, and what the theme maker's terminal
 * shows: a box, shaded blocks, the sixteen colors, text styles, and wide
 * characters. It is for looking at how a terminal draws: the box must join
 * with no gaps, and the right edges of the wide rows must line up.
 */
export function terminalSample(): string {
	const colors = (base: number) => Array.from({ length: 8 }, (_, index) => `\x1b[${base + index}m\u2588\u2588\u2588`).join("") + "\x1b[0m";
	return [
		"\u250c\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u252c\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2510  \u256d\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u256e",
		"\u2502 box      \u2502 drawing  \u2502  \u2502 round  \u2502",
		"\u251c\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u253c\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2524  \u2502 \u2591\u2592\u2593\u2588\u2593\u2592 \u2502",
		"\u2502 \u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2588 \u2502 \u2581\u2582\u2583\u2584\u2585\u2586\u2587\u2588 \u2502  \u2502 \u2588\u2588\u2588\u2588\u2588\u2588 \u2502",
		"\u2502 \u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2588 \u2502 \u2588\u2587\u2586\u2585\u2584\u2583\u2582\u2581 \u2502  \u2502 \u2588\u2588\u2588\u2588\u2588\u2588 \u2502",
		"\u2514\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2534\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2518  \u2570\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u256f",
		colors(30),
		colors(90),
		"plain \x1b[1mbold\x1b[0m \x1b[2mdim\x1b[0m \x1b[3mitalic\x1b[0m \x1b[4munderline\x1b[0m \x1b[7mreverse\x1b[0m \x1b[9mstrike\x1b[0m",
		"\u2502 wide \u6f22\u5b57 \u2502",
		"\u2502 wide \ud83d\ude80\ud83c\udf32 \u2502",
		"\u2502 wide abcd \u2502",
		"\ue0a0 main \uf07c ~/code \ue0b0 prompt symbols",
		"",
	].join("\r\n");
}

/**
 * A line and a long path under it as Claude Code draws them in a terminal
 * `cols` wide, which the mock shell's `screenshot` prints: each row starts
 * past a two column indent by moving the cursor, not by writing spaces, and
 * the path is cut wherever a row is full and goes on, after the indent, on a
 * row of its own, so the terminal never marks the rows as wrapped.
 */
export function agentWrappedPath(lead: string, path: string, cols: number): string {
	const room = Math.max(1, cols - 2);
	const rows = [`\x1b[2C${lead}`];
	for (let at = 0; at < path.length; at += room) rows.push(`\x1b[2C${path.slice(at, at + room)}`);
	return `${rows.join("\r\n")}\r\n`;
}

/**
 * What the mock shell's `tests` prints: failures as a test runner reports
 * them, by file name alone with a line, as PHPUnit and Pest do. One name is
 * one file of the pretend worktree, one is two, and one is none (issue 535).
 */
export function testFailures(): string {
	return [
		"FAIL  signup.test.ts:2",
		"FAIL  login.test.ts:3",
		"FAIL  missing.test.ts:1",
		"",
	].join("\r\n");
}

/** What a shell set up for it prints to say its current folder is `folder`: OSC 7 with the folder as a file address. */
export function currentFolderReport(folder: string): string {
	return `\x1b]7;file://localhost${encodeURI(folder)}\x07`;
}
