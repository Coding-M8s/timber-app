import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Terminal } from "@xterm/xterm";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import type { Repository } from "../src/shared/model";
import { until } from "./support/runtime";

/**
 * A command chop in a real bash, and the screen it leaves (issue 1470). Bash
 * highlights a paste, and where the prompt and the command wrap, Enter alone
 * can leave parts of the text highlighted.
 */

const bash = Bun.which("bash");
const PROMPT = String.raw`PS1='GH-1455-chops-panel-show-which-chops-are-running \[\e[3m\]GH-1455-chops-panel-show-which-chops-are-running\[\e[0m\] > '`;
const CHOP = `if gh pr checks --watch --interval 30; then ci="CI passed"; else ci="CI failed, or has no checks yet"; fi
echo "$ci: $(git branch --show-current)"
if command -v notify-send >/dev/null; then notify-send "$ci" "$(git branch --show-current)"; fi
echo ran >> ran; echo "last-$((40 + 2))"`;

let cleanUp: (() => Promise<void>)[] = [];
afterEach(async () => {
	for (const clean of cleanUp) await clean();
	cleanUp = [];
});

/** Run the chop in a new session whose bash starts with these lines, and answer what it left. */
async function runInBash(cols: number, startup = "") {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-chop-screen-")));
	const bin = join(home, "bin");
	mkdirSync(bin);
	// Neither the network nor a notification of the desktop is part of the check.
	for (const name of ["gh", "git", "notify-send"]) writeFileSync(join(bin, name), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
	writeFileSync(join(home, ".inputrc"), "set enable-bracketed-paste on\nset enable-active-region on\n");
	writeFileSync(join(home, ".bashrc"), `${PROMPT}\nHISTFILE=${home}/history\nHISTCONTROL=\n${startup}\n`);
	const worktree = { path: home, pathExists: true, primary: true, branch: "main", id: "w" };
	const repository = { path: home, name: "repo", available: true, failure: null, worktrees: [worktree] } as unknown as Repository;
	const terminal = new Terminal({ cols, rows: 40, allowProposedApi: true });
	let printed = "";
	const sessions: TerminalSessions = createTerminalSessions({
		findRepository: async () => repository,
		onOutput: output => {
			printed += output.data;
			terminal.write(output.data);
		},
		onChange: () => {},
		environment: { PATH: `${bin}:/usr/bin:/bin`, HOME: home, SHELL: bash!, LANG: "C.UTF-8", INPUTRC: join(home, ".inputrc") },
		closeMilliseconds: 500,
	});
	cleanUp.push(async () => {
		for (const { id } of sessions.list()) await sessions.close(id);
		terminal.dispose();
		rmSync(home, { recursive: true, force: true });
	});
	const opened = await sessions.open({ repository: home, worktree: home, cols, rows: 40 }, { kind: "command", name: "CI", text: CHOP });
	if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
	const { id } = opened.session;
	// The command's output, then the next prompt.
	if (!await until(() => /last-42\r\n[^]*\x1b\[\?2004h/.test(printed), 8000)) throw new Error(`The chop did not end. Printed: ${JSON.stringify(printed)}`);
	await new Promise<void>(done => terminal.write("", done));
	const { highlighted, text } = drawn(terminal);
	const history = join(home, "history");
	sessions.write(id, "history -w; echo saved-$((1 + 1))\r");
	if (!await until(() => printed.includes("saved-2"), 4000)) throw new Error(`No history. Printed: ${JSON.stringify(printed)}`);
	return { highlighted, text, runs: readFileSync(join(home, "ran"), "utf8"), history: existsSync(history) ? readFileSync(history, "utf8") : "" };
}

/** What the terminal shows, with wrapped lines and blanks left out of account, and the text of every cell drawn in reverse video. */
function drawn(terminal: Terminal): { highlighted: string; text: string } {
	const buffer = terminal.buffer.active;
	let highlighted = "";
	let text = "";
	for (let row = 0; row < buffer.length; row += 1) {
		for (let col = 0; col < terminal.cols; col += 1) {
			const cell = buffer.getLine(row)?.getCell(col);
			if (cell?.isInverse()) highlighted += cell.getChars() || " ";
			text += cell?.getChars() ?? "";
		}
	}
	return { highlighted, text: withoutBlanks(text) };
}

const withoutBlanks = (text: string) => text.replace(/\s/g, "");

/** Nothing is highlighted, and the whole command is shown with its output under it. */
function expectDrawnWhole(left: Awaited<ReturnType<typeof runInBash>>): void {
	expect(left.highlighted).toBe("");
	expect(left.text).toContain(withoutBlanks(`${CHOP}CI failed, or has no checks yet: last-42`));
}

/** Ran once, and kept in the history as it was written, with nothing typed into it. */
function expectRanUnchanged(left: Awaited<ReturnType<typeof runInBash>>): void {
	expect(left.runs).toBe("ran\n");
	expect(left.history.startsWith(`${CHOP}\nhistory -w`)).toBe(true);
}

describe.skipIf(bash === null || process.platform !== "linux")("a command chop in a real bash (issue 1470)", () => {
	for (const cols of [36, 40, 44, 45, 48]) {
		test(`leaves nothing highlighted at ${cols} columns, and runs once as written`, async () => {
			const left = await runInBash(cols);
			expectDrawnWhole(left);
			expectRanUnchanged(left);
		});
	}

	test("in vi mode too, where Ctrl+L alone would be typed into the command", async () => {
		const left = await runInBash(45, "set -o vi");
		expectDrawnWhole(left);
		expectRanUnchanged(left);
	});

	for (const [what, startup] of [
		["Ctrl+L is unbound", String.raw`bind -r '\C-l'`],
		["Ctrl+L is unbound in vi mode", String.raw`set -o vi; bind -m vi-command -r '\C-l'; bind -m vi-insert -r '\C-l'`],
	] as const) {
		test(`runs once as written when ${what}`, async () => {
			expectRanUnchanged(await runInBash(45, startup));
		});
	}
});
