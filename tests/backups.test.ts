import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBackupCommands, readBackups } from "../src/bun/backups";
import { createRepositoryTurns } from "../src/bun/repository-turns";
import { windows } from "./support/runtime";
import { LEFTOVER, REAL_TIMBER_TIMEOUT_MS, fingerprint, git, isolatedEnvironment, makeLeftover, makeRepository, readyAt, realTimber, recordedBackup, removesLeftovers, standInResultTimber, standInTimber } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const ready = readyAt("0.1.2");

let root: string;
let folder: string;

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-backups-")));
	// The working directory has a space and non-ASCII characters in it.
	folder = join(root, "my repo zażółć");
	mkdirSync(folder);
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("readBackups, with a stand-in Timber", () => {
	test("runs timber backup list --json in the repository and reads the record", async () => {
		const timber = standInTimber(root, "list", recordedBackup.list.usable, 0);
		const list = await readBackups(timber.path, folder);
		expect(list.state).toBe("listed");
		expect(readFileSync(join(timber.folder, "arguments"), "utf8").trim()).toBe("backup list --json");
		expect(readFileSync(join(timber.folder, "cwd"), "utf8").trim()).toBe(folder);
	});

	test("a Timber that cannot be started is a failure with the reason", async () => {
		const list = await readBackups(join(root, "no-such-timber"), folder);
		expect(list.state).toBe("failed");
		if (list.state === "failed") expect(list.message).toStartWith(`Could not run timber backup list --json in ${folder}`);
	});
});

// Skipped on Windows: these check POSIX permission bits of the private folders, and that `C:\recovered` is
// refused as a relative name, which on Windows is a whole path.
describe.skipIf(windows)("BackupCommands, with stand-ins", () => {
	const listed = (path: string) => Promise.resolve(path === folder);

	test("lists only for a repository in the app's list, and only while Timber is ready", async () => {
		const timber = standInTimber(root, "list-guard", recordedBackup.list.usable, 0);
		const commands = createBackupCommands({ timber: async () => ready(timber.path), isListed: listed });
		expect(await commands.list(join(root, "elsewhere"))).toEqual({ state: "failed", message: `${join(root, "elsewhere")} is not a repository in the app's list.` });
		expect(await commands.list("")).toEqual({ state: "failed", message: "The request for backups names no repository." });
		const notFound = createBackupCommands({ timber: async () => ({ state: "not-found", source: "path", path: null }), isListed: listed });
		expect((await notFound.list(folder)).state).toBe("failed");
		expect((await commands.list(folder)).state).toBe("listed");
	});

	test("restore runs Timber with a result file and reads its record", async () => {
		const id = JSON.parse(recordedBackup.restore.restored).backupRestore.id as string;
		const scratch = join(root, "scratch-restore");
		mkdirSync(scratch);
		const timber = standInResultTimber(root, "restore", { result: recordedBackup.restore.restored });
		const commands = createBackupCommands({ timber: async () => ready(timber.path), isListed: listed, temporaryRoot: scratch });
		const result = await commands.restore({ repository: folder, id, destination: "/work/elsewhere" });
		expect(result).toMatchObject({ outcome: "restored", branch: `recovery/${id}` });
		const notes = timber.notes();
		expect(notes.arguments).toEqual(["backup", "restore", "--result-file", notes.resultFile!, "--", id, "/work/elsewhere"]);
		expect(notes.cwd).toBe(folder);
		expect(notes.resultFileExisted).toBe(false);
		expect(notes.folderMode).toBe(0o700);
	});

	test("restore refuses a folder that is not a whole path, and an incomplete request, before running anything", async () => {
		const timber = standInResultTimber(root, "restore-relative", { result: recordedBackup.restore.restored });
		const commands = createBackupCommands({ timber: async () => ready(timber.path), isListed: listed });
		const relative = await commands.restore({ repository: folder, id: "x", destination: "recovered" });
		expect(relative).toEqual({ outcome: "failed", ran: false, failure: { command: null, diagnostic: "The folder to restore into must be a whole path, such as /home/me/recovered, not recovered. Nothing was run.", output: null } });
		// A Windows path is a relative name here, and Timber would read it from the primary checkout.
		const drive = await commands.restore({ repository: folder, id: "x", destination: "C:\\recovered" });
		expect(drive).toMatchObject({ outcome: "failed", ran: false });
		const incomplete = await commands.restore({ repository: folder, id: "", destination: "/work/x" });
		expect(incomplete).toMatchObject({ outcome: "failed", ran: false });
		const notListed = await commands.restore({ repository: join(root, "elsewhere"), id: "x", destination: "/work/x" });
		expect(notListed).toMatchObject({ outcome: "failed", ran: false });
		expect(existsSync(join(root, "restore-relative", "notes.json"))).toBe(false);
	});

	test("delete passes the ID and the digest the person confirmed", async () => {
		const id = JSON.parse(recordedBackup.delete.deleted).backupDelete.id as string;
		const digest = "c".repeat(64);
		const timber = standInResultTimber(root, "delete", { result: recordedBackup.delete.deleted });
		const commands = createBackupCommands({ timber: async () => ready(timber.path), isListed: listed });
		expect(await commands.remove({ repository: folder, id, recordSha256: digest })).toEqual({ outcome: "deleted" });
		const notes = timber.notes();
		expect(notes.arguments).toEqual(["__app-backup", "delete", "--id", id, "--record-sha256", digest, "--result-file", notes.resultFile!]);
	});

	test("removing a leftover passes its name alone, and reads the record about its ID", async () => {
		const timber = standInResultTimber(root, "delete-leftover", { result: recordedBackup.delete.leftover });
		const commands = createBackupCommands({ timber: async () => ready(timber.path), isListed: listed });
		const name = `.incomplete-${JSON.parse(recordedBackup.delete.leftover).backupDelete.id as string}`;
		expect(await commands.remove({ repository: folder, name })).toEqual({ outcome: "deleted" });
		const notes = timber.notes();
		expect(notes.arguments).toEqual(["__app-backup", "delete", "--name", name, "--result-file", notes.resultFile!]);
		expect(notes.cwd).toBe(folder);
	});

	test("a delete that names both a backup and a leftover, or neither whole, runs nothing", async () => {
		const timber = standInResultTimber(root, "delete-both", { result: recordedBackup.delete.leftover });
		const commands = createBackupCommands({ timber: async () => ready(timber.path), isListed: listed });
		const digest = "c".repeat(64);
		const requests = [
			{ repository: folder, name: ".incomplete-x", id: "x" },
			{ repository: folder, name: ".incomplete-x", recordSha256: digest },
			{ repository: folder, name: "" },
			{ repository: folder, id: "x" },
			{ repository: folder },
			{ name: ".incomplete-x" },
		];
		for (const request of requests) expect(await commands.remove(request as never)).toMatchObject({ outcome: "failed", ran: false });
		expect(existsSync(join(root, "delete-both", "notes.json"))).toBe(false);
	});

	test("a delete that leaves no result is unknown, never deleted", async () => {
		const timber = standInResultTimber(root, "delete-none", { result: null, exitCode: 0, stdout: "Deleted backup.\n" });
		const commands = createBackupCommands({ timber: async () => ready(timber.path), isListed: listed });
		const result = await commands.remove({ repository: folder, id: "x", recordSha256: "c".repeat(64) });
		expect(result).toMatchObject({ outcome: "failed", ran: true });
		if (result.outcome === "failed") expect(result.failure.diagnostic).toContain("what it did is unknown");
	});

	test("restore waits for the turn of other commands of the repository", async () => {
		const turns = createRepositoryTurns();
		const timber = standInResultTimber(root, "restore-turn", { result: recordedBackup.restore.refused, exitCode: 1 });
		const commands = createBackupCommands({ timber: async () => ready(timber.path), isListed: listed, turns });
		let release!: () => void;
		const order: string[] = [];
		const earlier = turns.inTurn(folder, () => new Promise<void>(resolve => {
			release = () => {
				order.push("earlier");
				resolve();
			};
		}));
		const id = JSON.parse(recordedBackup.restore.refused).backupRestore.id as string;
		const restore = commands.restore({ repository: folder, id, destination: "/work/x" }).then(result => {
			order.push("restore");
			return result;
		});
		await new Promise(resolve => setTimeout(resolve, 50));
		expect(order).toEqual([]);
		release();
		await earlier;
		expect((await restore).outcome).toBe("refused");
		expect(order).toEqual(["earlier", "restore"]);
	});
});

describe("create, a backup of a paused rebase (issue 779), with a stand-in Timber", () => {
	const listed = (path: string) => Promise.resolve(path === folder);
	/** A worktree Timber lists for `folder`, whose folder is there. */
	const worktreePath = () => {
		const path = join(root, "paused wt");
		mkdirSync(path, { recursive: true });
		return path;
	};
	const findRepository = (worktree: string) => async (path: string) => path === folder
		? { path: folder, available: true, failure: null, worktrees: [{ path: folder, primary: true }, { path: worktree, primary: false }] } as never
		: null;
	const createdRecord = (worktree: string) => JSON.stringify({
		schemaVersion: 1, command: "backup-create", outcome: "succeeded", exitCode: 0,
		repository: { commonGitDir: join(folder, ".git"), primaryWorktreeRoot: folder, currentWorktreeRoot: folder },
		worktree: null, materialized: false, diagnostic: null,
		backupCreate: { result: "created", id: "20261211T000000Z-abcd1234", pausedRebase: true, worktree, branch: "feat", commit: "a".repeat(40) },
	});

	test("runs timber backup create --paused-rebase in the repository with the listed worktree after --, and reads the record", async () => {
		const worktree = worktreePath();
		const timber = standInResultTimber(root, "create", { result: createdRecord(worktree) });
		const commands = createBackupCommands({ timber: async () => ready(timber.path), isListed: listed, findRepository: findRepository(worktree) });
		expect(await commands.create({ repository: folder, worktree })).toEqual({ outcome: "created", id: "20261211T000000Z-abcd1234", branch: "feat", commit: "a".repeat(40), warning: null });
		const notes = timber.notes();
		expect(notes.arguments).toEqual(["backup", "create", "--paused-rebase", "--result-file", notes.resultFile!, "--", worktree]);
		expect(notes.cwd).toBe(folder);
	});

	test("a Timber without --paused-rebase is unsupported", async () => {
		const worktree = worktreePath();
		const timber = standInResultTimber(root, "create-old", { result: null, exitCode: 1, stderr: "error: unknown option '--paused-rebase'\n" });
		const commands = createBackupCommands({ timber: async () => ready(timber.path), isListed: listed, findRepository: findRepository(worktree) });
		expect(await commands.create({ repository: folder, worktree })).toMatchObject({ outcome: "unsupported" });
	});

	test("an incomplete request, no way to check the worktree, or a worktree Timber does not list runs nothing", async () => {
		const worktree = worktreePath();
		const timber = standInResultTimber(root, "create-refused", { result: createdRecord(worktree) });
		const checked = createBackupCommands({ timber: async () => ready(timber.path), isListed: listed, findRepository: findRepository(worktree) });
		expect(await checked.create({ repository: folder, worktree: "" })).toMatchObject({ outcome: "failed", ran: false });
		expect(await checked.create({ repository: folder, worktree: join(root, "elsewhere") })).toMatchObject({ outcome: "failed", ran: false });
		const unchecked = createBackupCommands({ timber: async () => ready(timber.path), isListed: listed });
		expect(await unchecked.create({ repository: folder, worktree })).toMatchObject({ outcome: "failed", ran: false });
		expect(existsSync(join(root, "create-refused", "notes.json"))).toBe(false);
	});
});

/** Whether a Timber has `backup list --json`, the first with everything the app uses for backups. */
function hasBackupList(timber: string | null): boolean {
	if (timber === null) return false;
	const probe = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-probe-")));
	try {
		const result = Bun.spawnSync([timber, "backup", "list", "--json"], { cwd: probe, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 10_000 });
		return result.stdout.toString().startsWith("{");
	} finally {
		rmSync(probe, { recursive: true, force: true });
	}
}

describe.skipIf(realTimber === null || hasBackupList(realTimber))("with an installed Timber that has no backup list", () => {
	test("the list is unsupported, so the section stays hidden", async () => {
		const repository = join(root, "old timber repo");
		git(root, "init", "-q", "-b", "main", repository);
		expect(await readBackups(realTimber!, repository)).toEqual({ state: "unsupported" });
	});
});

// The pinned Timber release cannot remove a leftover yet, so this runs with a Timber that can (see docs/architecture.md).
describe.skipIf(!removesLeftovers(realTimber))("with an installed Timber that removes leftovers, on a real repository", () => {
	test("the leftover is listed removable, and removing it removes only that folder", async () => {
		const work = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-leftover-")));
		try {
			const primary = makeRepository(work, "my sample");
			const leftover = makeLeftover(primary);
			const temporaryRoot = join(work, "temporary");
			mkdirSync(temporaryRoot);
			const commands = createBackupCommands({ timber: async () => ready(realTimber!), isListed: async path => path === primary, environment: isolatedEnvironment(work), temporaryRoot });
			const before = fingerprint(primary);
			const list = await commands.list(primary);
			expect(list).toMatchObject({ state: "listed", notUsable: [{ name: LEFTOVER, removable: true }] });
			expect(fingerprint(primary)).toBe(before);
			expect(await commands.remove({ repository: primary, name: LEFTOVER })).toEqual({ outcome: "deleted" });
			expect(existsSync(leftover)).toBe(false);
			expect(await commands.list(primary)).toMatchObject({ state: "listed", notUsable: [] });
			expect(readFileSync(join(primary, "tracked.txt"), "utf8")).toBe("one\n");
		} finally {
			rmSync(work, { recursive: true, force: true });
		}
	});
});

describe.skipIf(!hasBackupList(realTimber))("with an installed Timber that has backups, on a real repository", () => {
	let work: string;
	let primary: string;
	let feat: string;
	let environment: Record<string, string | undefined>;
	let commands: ReturnType<typeof createBackupCommands>;

	beforeAll(() => {
		work = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-backups-real-")));
		primary = join(work, "my sample");
		feat = join(work, "trees", "feat");
		environment = isolatedEnvironment(work);
		makeRepository(work, "my sample", { "a.txt": "one\n" });
		git(primary, "worktree", "add", "-b", "feat", feat);
		// A synthetic secret, ignored, which a backup copies.
		writeFileSync(join(feat, ".gitignore"), ".env\n");
		writeFileSync(join(feat, ".env"), "TOKEN=not-a-real-token\n");
		writeFileSync(join(feat, "a.txt"), "changed\n");
		const made = Bun.spawnSync([realTimber!, "backup", "create", "feat"], { cwd: primary, stdin: "ignore", stdout: "pipe", stderr: "pipe", env: environment });
		if (made.exitCode !== 0) throw new Error(`timber backup create failed: ${made.stderr.toString()}`);
		const temporaryRoot = join(work, "temporary");
		mkdirSync(temporaryRoot);
		commands = createBackupCommands({ timber: async () => ready(realTimber!), isListed: async path => path === primary, environment, temporaryRoot });
	});

	afterAll(() => {
		rmSync(work, { recursive: true, force: true });
	});

	test("listing changes no file or ref", async () => {
		const before = fingerprint(primary);
		const list = await commands.list(primary);
		expect(fingerprint(primary)).toBe(before);
		expect(list.state).toBe("listed");
		if (list.state === "listed") expect(list.backups.map(backup => backup.branch)).toEqual(["feat"]);
	});

	test("restore makes the recovery worktree with the backed-up files, and delete removes only that backup", async () => {
		const list = await commands.list(primary);
		if (list.state !== "listed") throw new Error(list.state);
		const [backup] = list.backups;
		const destination = join(work, "recovered");
		const restored = await commands.restore({ repository: primary, id: backup!.id, destination });
		expect(restored).toMatchObject({ outcome: "restored", worktree: destination, branch: `recovery/${backup!.id}` });
		expect(readFileSync(join(destination, "a.txt"), "utf8")).toBe("changed\n");
		expect(readFileSync(join(destination, ".env"), "utf8")).toBe("TOKEN=not-a-real-token\n");
		expect(readFileSync(join(feat, "a.txt"), "utf8")).toBe("changed\n");

		// A digest of another state is refused and keeps the backup.
		const refused = await commands.remove({ repository: primary, id: backup!.id, recordSha256: "0".repeat(64) });
		expect(refused.outcome).toBe("refused");
		expect((await commands.list(primary)).state === "listed").toBe(true);

		const deleted = await commands.remove({ repository: primary, id: backup!.id, recordSha256: backup!.recordSha256 });
		expect(deleted).toEqual({ outcome: "deleted" });
		const after = await commands.list(primary);
		expect(after).toMatchObject({ state: "listed", backups: [], unfinished: [], notUsable: [] });
		// The recovery worktree and the source are untouched.
		expect(readFileSync(join(destination, "a.txt"), "utf8")).toBe("changed\n");
		expect(git(primary, "for-each-ref", "--format=%(refname)", "refs/timber")).toBe("");
	});
});
