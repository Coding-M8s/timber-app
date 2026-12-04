import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A /proc/<pid>/stat line: state, parent, group, session, terminal, foreground group, then filler up to the start time (the 20th field). */
export function statLine(pid: number, name: string, parent: number, group: number, foreground: number, ticks: number): string {
	const fields = ["S", parent, group, group, 34816, foreground, 4194560, 0, 0, 0, 0, 1, 1, 0, 0, 20, 0, 1, 0, ticks, 1000];
	return `${pid} (${name}) ${fields.join(" ")}\n`;
}

export interface FakeProcess {
	name?: string;
	parent?: number;
	group: number;
	foreground?: number;
	ticks?: number;
	argv?: string[];
	exe?: string | null;
	cwd?: string | null;
	environ?: string | null;
}

/** A fake /proc in a new temporary folder, with only its boot time. The caller removes it. */
export function makeFakeProc(): string {
	const proc = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-foreground-")));
	writeFileSync(join(proc, "stat"), "cpu  1 2 3\nbtime 1700000000\nprocesses 99\n");
	return proc;
}

/** One process folder of a fake /proc. Made again, as when a process runs another program, what it names is written over. */
export function makeProcess(proc: string, pid: number, made: FakeProcess): void {
	const folder = join(proc, String(pid));
	mkdirSync(folder, { recursive: true });
	const { name = "prog", parent = 1, group, foreground = group, ticks = 12345 } = made;
	writeFileSync(join(folder, "stat"), statLine(pid, name, parent, group, foreground, ticks));
	if (made.argv !== undefined) writeFileSync(join(folder, "cmdline"), `${made.argv.join("\0")}\0`);
	for (const link of ["exe", "cwd"] as const) {
		const target = made[link];
		if (typeof target !== "string") continue;
		rmSync(join(folder, link), { force: true });
		symlinkSync(target, join(folder, link));
	}
	if (typeof made.environ === "string") writeFileSync(join(folder, "environ"), made.environ);
}
