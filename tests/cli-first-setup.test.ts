import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import { createTimberSettings } from "../src/bun/timber-settings";
import type { Repository } from "../src/shared/model";
import { setupWaitOf, waitsForSetup } from "../src/shared/setup-wait";
import type { TerminalChange } from "../src/shared/terminal";
import { REPOSITORY_CONFIG_FILE } from "../src/shared/timber-config";
import { showsSetupPrompt } from "../src/shared/timber-setup";
import { until } from "./support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, gitIdentity, isolatedEnvironment, makeRepository, readyAt, realTimber } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

/**
 * A repository first used with the installed Timber CLI, then opened in the
 * app (issue 527). Its `.timber.toml` is a copy of what `timber setup` saved
 * with every choice left as it was (recorded by hand in docs/verification.md,
 * since `timber setup` needs an interactive terminal; a change in what it
 * writes is not caught here), with setup scripts, a
 * workflow, and `wait_for_setup` added, as a person would add them. Timber
 * then creates worktrees from the command line as a person would.
 */
const SAVED_BY_TIMBER_SETUP = `# Timber settings. Keep credentials in the private user store or environment, never this file.
# CLI options > repository settings > machine defaults > built-in defaults.
# Relative worktree_dir paths resolve from the primary repository checkout.
`;
const ADDED = `
[hooks]
post_create = ["pwd > hook-ran"]

[agent]
command = "codex"
args = []
enabled = false
wait_for_setup = true

[workflows.review]
post_create = ["pwd > review-ran"]

[workflows.review.agent]
command = "claude"
args = []
`;

const posix = process.platform !== "win32";

describe.skipIf(realTimber === null)("a repository set up with the installed Timber CLI, opened in the app", () => {
	let root: string;
	let primary: string;
	let environment: Record<string, string | undefined>;
	const ready = readyAt("0.3.0");

	const timber = (cwd: string, ...args: string[]) => {
		const run = Bun.spawnSync([realTimber!, ...args], { cwd, env: environment, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		if (run.exitCode !== 0) throw new Error(`timber ${args.join(" ")} failed: ${run.stderr.toString()}`);
		return run.stdout.toString();
	};

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-cli-first-")));
		environment = { ...isolatedEnvironment(root), ...gitIdentity };
		primary = makeRepository(root, "cli repo", { "README.md": "hello\n" });
		writeFileSync(join(primary, REPOSITORY_CONFIG_FILE), SAVED_BY_TIMBER_SETUP + ADDED);
		// As `timber setup` leaves it: the file is kept out of Git.
		appendFileSync(join(primary, ".git", "info", "exclude"), `/${REPOSITORY_CONFIG_FILE}\n`);
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("it shows no setup prompt, and reading it leaves files and refs as they were", async () => {
		const reader = createRepositoryReader(async () => ready(realTimber!), environment);
		const before = fingerprint(primary);
		const repository = await reader.reload(primary) as Repository;
		expect(repository.failure).toBeNull();
		expect(repository.setup).toBe("repository");
		expect(showsSetupPrompt(repository, [])).toBe(false);
		expect(fingerprint(primary)).toBe(before);
	});

	test("a save from the app keeps its setup scripts and workflows, and the agent's wait_for_setup is read as it applies", async () => {
		const temporary = join(root, "settings");
		mkdirSync(temporary, { recursive: true });
		const settings = createTimberSettings({ timber: async () => ready(realTimber!), isListed: async candidate => candidate === primary, environment, temporaryRoot: temporary, machineFolder: join(root, "home") });
		const read = await settings.read({ scope: "repository", repository: primary });
		if (read.outcome !== "read") throw new Error(`Not read: ${JSON.stringify(read)}`);
		const rule = setupWaitOf(read.settings.effective);
		expect(waitsForSetup(rule)).toBe(true);
		// The review workflow's agent table has no wait_for_setup of its own, and a table replaces a table whole.
		expect(waitsForSetup(rule, "review")).toBe(false);
		// Save the agent group as Settings does: the values as read, one key changed, workflows left to Timber.
		const { workflows: _kept, ...values } = read.settings.values;
		if (typeof values.agent !== "object") throw new Error("No agent table was read");
		const saved = await settings.save({ scope: "repository", repository: primary, revision: read.settings.revision, values: { ...values, agent: { ...values.agent, args: ["--quiet"] } }, editTracked: false });
		expect(saved.outcome).toBe("saved");
		const again = await settings.read({ scope: "repository", repository: primary });
		if (again.outcome !== "read") throw new Error(`Not read: ${JSON.stringify(again)}`);
		expect(again.settings.values.hooks).toEqual({ post_create: ["pwd > hook-ran"] });
		expect(again.settings.values.workflows).toEqual(read.settings.values.workflows);
		expect(again.settings.values.agent).toMatchObject({ args: ["--quiet"], wait_for_setup: true });
	});

	test("timber new in a terminal runs the setup scripts in the new worktree, not in the primary checkout", () => {
		timber(primary, "new", "feat/cli", "--no-editor", "--no-agent");
		const worktree = join(root, "cli repo-worktrees", "feat-cli");
		// On Windows the scripts run in Git's shell, whose `pwd` names the temporary folder `/tmp`, so the path is compared from this test's own folder on.
		const ran = readFileSync(join(worktree, "hook-ran"), "utf8").trim();
		if (posix) expect(ran).toBe(worktree);
		else expect(ran).toEndWith(`/${basename(root)}/cli repo-worktrees/feat-cli`);
		expect(existsSync(join(primary, "hook-ran"))).toBe(false);
	});

	describe.skipIf(!posix)("the app's Setup session", () => {
		let sessions: TerminalSessions;
		const changes: TerminalChange[] = [];
		afterAll(() => sessions?.killAll());

		test("runs the scripts timber new --no-setup left, with the workflow picked, in that worktree", async () => {
			timber(primary, "new", "feat/later", "--no-editor", "--no-agent", "--no-setup");
			const worktree = join(root, "cli repo-worktrees", "feat-later");
			expect(existsSync(join(worktree, "hook-ran"))).toBe(false);
			const reader = createRepositoryReader(async () => ready(realTimber!), environment);
			sessions = createTerminalSessions({
				findRepository: path => reader.reload(path),
				onOutput: () => {},
				onChange: change => changes.push(change),
				timber: async () => ready(realTimber!),
				environment: { ...environment, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
				closeMilliseconds: 500,
			});
			const before = fingerprint(primary);
			const result = await sessions.open({ repository: primary, worktree, cols: 100, rows: 30, timberWorktreeSetup: { workflow: "review" } });
			if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
			expect(result.session.path).toBe(worktree);
			// Setup ends by itself, and the session goes on as a shell that keeps how it ended (issue 885).
			const ended = () => changes.find(change => change.id === result.session.id && change.session?.endedSetup !== undefined)?.session ?? null;
			expect(await until(() => ended() !== null, 20000)).toBe(true);
			expect(ended()!.endedSetup).toMatchObject({ exitCode: 0, signal: null });
			expect(readFileSync(join(worktree, "hook-ran"), "utf8").trim()).toBe(worktree);
			expect(readFileSync(join(worktree, "review-ran"), "utf8").trim()).toBe(worktree);
			// Setup touched only the linked worktree's own files: the primary checkout, its refs, and its index are as they were.
			expect(fingerprint(primary)).toBe(before);
		}, 40000);
	});
});
