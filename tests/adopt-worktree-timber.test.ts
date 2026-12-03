import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRepositoryList } from "../src/bun/repository-list";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { createWorktreeCommands } from "../src/bun/worktree-commands";
import type { TimberStatus } from "../src/shared/model";
import { satisfiesTimberVersion } from "../src/shared/timber-version";
import { notFromTimber } from "../src/shared/worktree-origin";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, isolatedEnvironment, makeRepository, readyAt, realTimber } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const ready = readyAt("0.1.4");
const recentTimber = realTimber !== null && satisfiesTimberVersion(Bun.spawnSync([realTimber, "--version"]).stdout.toString().trim().split(/\s+/).at(-1) ?? "", "0.1.4");

/**
 * Which worktrees are marked as not created with Timber (issue 324), as the
 * app lists them through the installed Timber, in a real repository: one
 * added with plain `git worktree add`, one made with `timber new`, and the
 * primary checkout. Saving a base for the hand-made one, as Set up with
 * Timber does first, takes the mark away and leaves files and refs alone.
 */
describe.skipIf(!recentTimber)("Not from Timber, with the installed Timber", () => {
	let work: string;
	let primary: string;
	let hand: string;
	let list: ReturnType<typeof createRepositoryList>;
	let commands: ReturnType<typeof createWorktreeCommands>;
	const marked = async () => (await list.find(primary))!.worktrees.filter(notFromTimber).map(worktree => worktree.path);

	beforeAll(async () => {
		work = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-adopt-")));
		primary = join(work, "sample");
		const scratch = join(work, "temporary");
		mkdirSync(scratch);
		const environment = isolatedEnvironment(work);
		makeRepository(work, "sample");
		hand = join(work, "trees", "hand");
		git(primary, "worktree", "add", "-b", "hand", hand);
		const made = Bun.spawnSync([realTimber!, "new", "--base", "refs/heads/main", "--no-setup", "--no-editor", "--no-agent", "--", "made"], { cwd: primary, env: environment });
		expect(made.exitCode).toBe(0);

		const timber = async (): Promise<TimberStatus> => ready(realTimber!);
		list = createRepositoryList({
			settingsFile: join(work, "config", "timber-app", "settings.json"),
			pickFolder: async () => null,
			reader: createRepositoryReader(timber, environment),
			environment: {},
			warn: () => {},
		});
		expect((await list.addFolder(primary)).outcome).toBe("added");
		commands = createWorktreeCommands({ timber, isListed: path => list.includes(path), findRepository: path => list.find(path), environment, temporaryRoot: scratch });
	});

	afterAll(() => {
		rmSync(work, { recursive: true, force: true });
	});

	test("only the worktree from git worktree add is marked: not the one from timber new, nor the primary checkout", async () => {
		const listed = (await list.find(primary))!.worktrees;
		expect(listed).toHaveLength(3);
		expect(await marked()).toEqual([hand]);
	});

	test("saving a base takes the mark away at the next listing, and leaves the files and the refs alone", async () => {
		// Timber writes only its own record under .git, so the worktree's files and the refs are what must not change.
		const before = { hand: fingerprint(hand), refs: git(primary, "for-each-ref") };
		expect((await commands.setBase({ repository: primary, worktree: hand, base: "refs/heads/main" })).outcome).toBe("set");
		expect(await marked()).toEqual([]);
		expect({ hand: fingerprint(hand), refs: git(primary, "for-each-ref") }).toEqual(before);
	});
});
