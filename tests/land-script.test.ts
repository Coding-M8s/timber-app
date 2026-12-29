// `bun scripts/land.ts` from a terminal (issue 1537): one whole landing with the installed Timber.
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { USAGE, readArguments } from "../scripts/land";
import { makeWorld } from "./support/landing";
import { windows } from "./support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, git, realTimber } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const SCRIPT = join(import.meta.dir, "..", "scripts", "land.ts");

describe("scripts/land.ts", () => {
	test("reads its arguments, and refuses what it cannot use", () => {
		expect(readArguments(["repo", "a", "b", "--check", "make test", "--no-setup"])).toEqual({ repository: "repo", branches: ["a", "b"], check: "make test", merge: null, name: null, setup: false });
		for (const wrong of [[], ["repo"], ["repo", "a", "--what"], ["repo", "a", "--name=-x"]]) expect(readArguments(wrong)).toBeNull();
		expect(Bun.spawnSync([process.execPath, SCRIPT], { stdout: "pipe" }).stdout.toString().trim()).toBe(USAGE);
	});

	test.skipIf(realTimber === null || windows)("lands branches, prints each step, and pushes nothing", () => {
		const made = makeWorld();
		try {
			made.branch("good", { "good.txt": "x\n" });
			made.branch("bad", { "bad.flag": "x\n" });
			const refs = git(made.remote, "for-each-ref");
			const environment = { ...made.environment, PATH: process.env.PATH };
			const ran = Bun.spawnSync([process.execPath, SCRIPT, made.repository, "good", "bad", "--check", "[ ! -f bad.flag ]", "--name", "landing/test"], { env: environment, stdout: "pipe", stderr: "pipe" });
			const printed = ran.stdout.toString();
			expect(printed).toContain("Order: good, bad");
			expect(printed).toContain("  $ timber new --base refs/remotes/origin/main --no-setup");
			expect(printed).toContain("The check passed.\nBranch: landing/test\n");
			expect(printed).toContain("Set aside bad: The check fails with this branch alone on main\nNot pushed.");
			expect(ran.exitCode).toBe(0);
			expect(git(made.remote, "for-each-ref")).toBe(refs);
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
			expect(await printed).toMatch(/Not landed\. Stopped\..*\n(.*\n)*Worktree: .*landing-.*\nNot pushed\./);
			expect(() => process.kill(check, 0)).toThrow();
		} finally {
			made.remove();
		}
	});
});
