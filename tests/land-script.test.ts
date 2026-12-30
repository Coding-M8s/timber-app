// `bun scripts/land.ts` from a terminal (issue 1537): one whole landing with the installed Timber.
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { USAGE, main, readArguments, timeLines } from "../scripts/land";
import { type World, makeWorld } from "./support/landing";
import { windows } from "./support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, git, realTimber } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const SCRIPT = join(import.meta.dir, "..", "scripts", "land.ts");

/** The script's own `main`, in this process, with the world's environment: the exit code and what it printed. */
async function land(world: World, ...args: string[]): Promise<{ code: number; printed: string }> {
	const lines: string[] = [];
	const code = await main([world.repository, ...args], line => lines.push(line), { ...world.environment, PATH: process.env.PATH });
	return { code, printed: lines.join("\n") };
}

describe("scripts/land.ts", () => {
	test("ends with how long it ran, and each step of a second or more", () => {
		const at = "2026-01-01T00:00:00.000Z";
		const steps = [{ at, text: "Combining the branches", took: 400 }, { at, text: "Running the check on abc", took: 61_250 }, { at, text: "The check passed", took: 0 }];
		expect(timeLines({ steps, ran: 61_650 })).toEqual(["Ran 61.6 s.", "    61.3 s  Running the check on abc"]);
	});

	test("reads its arguments, and refuses what it cannot use", () => {
		expect(readArguments(["repo", "a", "b", "--check", "make test", "--no-setup"])).toEqual({ repository: "repo", branches: ["a", "b"], check: "make test", merge: null, name: null, setup: false });
		for (const wrong of [[], ["repo"], ["repo", "a", "--what"], ["repo", "a", "--name=-x"]]) expect(readArguments(wrong)).toBeNull();
		expect(Bun.spawnSync([process.execPath, SCRIPT], { stdout: "pipe" }).stdout.toString().trim()).toBe(USAGE);
	});

	test.skipIf(realTimber === null || windows)("lands branches, prints each step, and pushes nothing", async () => {
		const made = makeWorld();
		try {
			made.branch("good", { "good.txt": "x\n" });
			made.branch("bad", { "bad.flag": "x\n" });
			const refs = git(made.remote, "for-each-ref");
			const { code, printed } = await land(made, "good", "bad", "--check", "[ ! -f bad.flag ]", "--name", "landing/test");
			expect(printed).toContain("Order: good, bad");
			expect(printed).toContain("  $ timber new --base refs/remotes/origin/main --no-setup");
			expect(printed).toContain("The check passed.\nBranch: landing/test\n");
			expect(printed).toContain("Set aside bad: The check fails with this branch alone on main\nNot pushed.");
			expect(code).toBe(0);
			expect(git(made.remote, "for-each-ref")).toBe(refs);
		} finally {
			made.remove();
		}
	});

	test.skipIf(realTimber === null || windows)("says when nothing was tested, and takes a merge", async () => {
		const made = makeWorld({ "shared.txt": "base\n" });
		try {
			made.branch("left", { "shared.txt": "left\n" });
			made.branch("right", { "shared.txt": "right\n" });
			const module = join(made.root, "merge.ts");
			writeFileSync(module, 'export const mergeFile = ({ ours, theirs }) => ({ ok: true, text: ours + theirs, rules: ["both"] });\n');
			const { code, printed } = await land(made, "left", "right", "--merge", module, "--no-setup");
			expect(printed).toContain("  right with left: shared.txt");
			expect(printed).toContain("Nothing was tested: no --check was given, so this is not a tested mass-merge.");
			expect(printed).not.toContain("Set aside");
			expect(code).toBe(0);
		} finally {
			made.remove();
		}
	});

	test.skipIf(realTimber === null || windows)("merges by structure without --merge", async () => {
		const list = (...names: string[]) => `export const names = [\n${names.map(name => `\t"${name}",\n`).join("")}];\n`;
		const made = makeWorld({ "list.ts": list("a") });
		try {
			made.branch("left", { "list.ts": list("a", "b") });
			made.branch("right", { "list.ts": list("a", "c") });
			const { code, printed } = await land(made, "left", "right", "--check", `grep -q '"b"' list.ts && grep -q '"c"' list.ts || [ "$(grep -c '"' list.ts)" -lt 3 ]`, "--no-setup");
			expect(printed).toContain("  right with left: list.ts");
			expect(printed).toContain("The check passed.");
			expect(printed).not.toContain("Set aside");
			expect(code).toBe(0);
		} finally {
			made.remove();
		}
	});

	test.skipIf(realTimber === null || windows)("ends with 1 when nothing can land, and shows what the check printed", async () => {
		const made = makeWorld();
		try {
			made.branch("good", { "good.txt": "x\n" });
			const missing = await land(made, "missing");
			expect(missing.printed).toContain("Set aside missing: There is no local branch of this name");
			expect(missing.printed).toEndWith("Nothing to merge. Not pushed.");
			expect(missing.code).toBe(1);
			const failing = await land(made, "good", "--check", "echo broken; exit 1");
			expect(failing.printed).toContain("Not merged. The check fails on main itself, so no branch is to blame.\nThe check printed:\nbroken\n");
			expect(failing.code).toBe(1);
		} finally {
			made.remove();
		}
	});

	test.skipIf(realTimber === null || windows)("stops on Ctrl+C, ends the check, and says where things are", async () => {
		const made = makeWorld();
		try {
			made.branch("good", { "good.txt": "x\n" });
			// The check says it runs, with its process, and then waits: opening the pipe to read waits for it.
			const pipe = join(made.root, "started");
			Bun.spawnSync(["mkfifo", pipe]);
			const environment = { ...made.environment, PATH: process.env.PATH };
			const ran = Bun.spawn([process.execPath, SCRIPT, made.repository, "good", "--check", `echo $$ > '${pipe}'; exec sleep 600`], { env: environment, stdout: "pipe", stderr: "pipe" });
			const printed = new Response(ran.stdout).text();
			const reading = Bun.spawn(["cat", pipe], { stdout: "pipe" });
			const check = Number(await Promise.race([new Response(reading.stdout).text(), ran.exited.then(() => "")]));
			reading.kill();
			expect(check).toBeGreaterThan(0);
			ran.kill("SIGINT");
			expect(await ran.exited).toBe(1);
			expect(await printed).toMatch(/Not merged\. Stopped\..*\n(.*\n)*Worktree: .*landing-.*\nNot pushed\./);
			expect(() => process.kill(check, 0)).toThrow();
		} finally {
			made.remove();
		}
	});
});
