// Measures how long printing a large file takes with no multiplexer, in tmux, and in Zellij (issue 846), in whatever
// terminal it is run in, and prints a table. Run it in a Timber session and again in another terminal to compare them.
// It asserts nothing: speed depends on the machine, so it is run by hand and its numbers are recorded in
// docs/verification/846-tmux-output-speed.md.
//   bun scripts/measure-multiplexers.ts [--runs 3] [--megabytes 20] [--zellij <path>] [--out <file>]
// The time runs from the first pane's `cat` starting to the last one's ending, so it is how long a build waits for its
// output to be taken, not when the last line is drawn. The cases take turns, so other work on the machine falls on all
// of them. tmux and Zellij run with empty settings, on a server and in folders of their own: the person's sessions and
// settings are left alone. One that is not installed is left out. Needs `sh`, `cat`, and `date` with %N, as on Linux.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({
	options: {
		runs: { type: "string", default: "3" },
		megabytes: { type: "string", default: "20" },
		zellij: { type: "string", default: "zellij" },
		out: { type: "string" },
	},
});
if (!process.stdout.isTTY) {
	console.error("Run this in a terminal: it times the terminal it is run in.");
	process.exit(2);
}
const SETTLE_SECONDS = 0.5;
const MOST_PANES = 4;
const LONGEST_RUN_MILLISECONDS = 120_000;

interface Case {
	name: string;
	panes: number;
	/** The command that prints the file in every pane, so twice as much with two, and ends when they all have. */
	argv: string[];
}

// Zellij's socket path has a short limit, so the folder is directly in the temporary one.
const folder = mkdtempSync(join(tmpdir(), "t846-"));
const socket = `t846-${process.pid}`;
const pane = (index: number) => join(folder, `pane-${index}.sh`);
const timesOf = (index: number) => join(folder, `times-${index}`);

function writeText(megabytes: number): string {
	const file = join(folder, "large.txt");
	const line = (index: number) => `line ${String(index).padStart(7, "0")} compiling src/module_${index % 977}/file_${index % 313}.ts -> build/out_${index % 89}.js ok\n`;
	const lines: string[] = [];
	for (let size = 0, index = 0; size < megabytes * 1024 * 1024; index++) {
		lines.push(line(index));
		size += lines[index]!.length;
	}
	writeFileSync(file, lines.join(""));
	return file;
}

/**
 * Each pane, given how many there are, waits until all are open, notes when its `cat` starts and ends, and stays open
 * until all have ended: a pane that closed early would leave its neighbour the full width.
 */
function writePanes(file: string): void {
	const all = (what: string) => `while [ "$(ls '${folder}' | grep -c '^${what}-')" -lt "$1" ]; do sleep 0.05; done`;
	for (let index = 0; index < MOST_PANES; index++) {
		writeFileSync(pane(index), [
			`touch '${join(folder, `ready-${index}`)}'`, all("ready"), `sleep ${SETTLE_SECONDS}`,
			"start=$(date +%s.%N)", `cat '${file}'`, "end=$(date +%s.%N)",
			`echo "$start $end" > '${timesOf(index)}'`, all("times"), "",
		].join("\n"));
	}
}

const tmux = ["tmux", "-L", socket, "-f", "/dev/null"];

/** `steps` are tmux's own commands after the first pane opened. "+" stands for a new pane's program. */
function tmuxCase(name: string, panes: number, steps: string[][]): Case {
	let opened = 0;
	const program = () => `sh ${pane(opened++)} ${panes}`;
	const first = program();
	const more = steps.flatMap(step => [";", ...step.map(word => word === "+" ? program() : word)]);
	return { name: `tmux, ${name}`, panes, argv: [...tmux, "new-session", first, ...more] };
}

/** `rows` are the numbers of panes side by side in each row. */
function zellijCase(name: string, rows: number[]): Case {
	const panes = rows.reduce((sum, count) => sum + count, 0);
	let opened = 0;
	const program = () => `pane command="sh" close_on_exit=true { args "${pane(opened++)}" "${panes}"; }`;
	const drawn = rows.map(count => `pane split_direction="vertical" {\n${Array.from({ length: count }, program).join("\n")}\n}`);
	const layout = join(folder, `layout-${rows.join("-")}.kdl`);
	writeFileSync(layout, `layout {\n${drawn.join("\n")}\n}\n`);
	return { name: `Zellij, ${name}`, panes, argv: [options.zellij, "--config-dir", join(folder, "config"), "--session", socket, "--new-session-with-layout", layout] };
}

function installed(executable: string, versionFlag: string): boolean {
	const result = spawnSync(executable, [versionFlag], { encoding: "utf8" });
	if (result.status !== 0) return false;
	versions.push(result.stdout.trim());
	return true;
}

/** Runs one case in this terminal and gives its seconds, or null when a pane never finished. */
function timeOf({ panes, argv }: Case): number | null {
	for (let index = 0; index < panes; index++) {
		rmSync(timesOf(index), { force: true });
		rmSync(join(folder, `ready-${index}`), { force: true });
	}
	const { TMUX: _tmux, TMUX_PANE: _pane, ZELLIJ: _zellij, ZELLIJ_SESSION_NAME: _name, ...environment } = process.env;
	const own = { ZELLIJ_SOCKET_DIR: join(folder, "s"), XDG_CACHE_HOME: join(folder, "cache"), XDG_DATA_HOME: join(folder, "data") };
	spawnSync(argv[0]!, argv.slice(1), { stdio: "inherit", env: { ...environment, ...own }, timeout: LONGEST_RUN_MILLISECONDS });
	// The program run is only a client: one that was stopped leaves its server printing into the next case.
	spawnSync("tmux", ["-L", socket, "kill-server"]);
	spawnSync(options.zellij, ["delete-session", "--force", socket], { env: { ...environment, ...own } });
	try {
		const times = Array.from({ length: panes }, (_, index) => readFileSync(timesOf(index), "utf8").trim().split(" ").map(Number));
		return Math.max(...times.map(time => time[1]!)) - Math.min(...times.map(time => time[0]!));
	} catch {
		return null;
	}
}

const shown = (seconds: number | null) => seconds === null ? "failed" : seconds.toFixed(2);
const versions: string[] = [];
const lines: string[] = [];

try {
	const file = writeText(Number(options.megabytes));
	writePanes(file);
	mkdirSync(join(folder, "config"));
	writeFileSync(join(folder, "config", "config.kdl"), "show_startup_tips false\nshow_release_notes false\n");
	const cases: Case[] = [{ name: "no multiplexer", panes: 1, argv: ["sh", pane(0), "1"] }];
	if (installed("tmux", "-V")) cases.push(
		tmuxCase("1 pane", 1, []),
		tmuxCase("2 stacked", 2, [["split-window", "-v", "+"]]),
		tmuxCase("2 side by side", 2, [["split-window", "-h", "+"]]),
		tmuxCase("2, one zoomed", 2, [["split-window", "-h", "+"], ["resize-pane", "-Z"]]),
		tmuxCase("2 windows", 2, [["new-window", "+"]]),
		tmuxCase("4 in a grid", 4, [["split-window", "-h", "+"], ["split-window", "-v", "+"], ["select-pane", "-L"], ["split-window", "-v", "+"]]),
	);
	if (installed(options.zellij, "--version")) cases.push(
		zellijCase("1 pane", [1]),
		zellijCase("2 stacked", [1, 1]),
		zellijCase("2 side by side", [2]),
		zellijCase("4 in a grid", [2, 2]),
	);
	const results = cases.map(() => [] as (number | null)[]);
	const loads: string[] = [];
	for (let run = 0; run < Number(options.runs); run++) {
		loads.push(loadavg()[0]!.toFixed(1));
		cases.forEach((one, index) => results[index]!.push(timeOf(one)));
	}
	lines.push(`${process.stdout.columns}x${process.stdout.rows}, ${options.megabytes} MB in each pane, ${versions.join(", ")}, load ${loads.join(" ")}`);
	cases.forEach((one, index) => lines.push(`${one.name.padEnd(24)} ${results[index]!.map(shown).join("  ")}`));
} finally {
	rmSync(folder, { recursive: true, force: true });
}
console.log(lines.join("\n"));
if (options.out !== undefined) writeFileSync(options.out, `${lines.join("\n")}\n`);
