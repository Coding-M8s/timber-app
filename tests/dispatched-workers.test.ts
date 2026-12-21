import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDispatchedWorkers } from "../src/bun/dispatched-workers";
import { createSettingsHolder } from "../src/bun/settings";
import type { DispatchedWorker } from "../src/shared/dispatch";
import type { Repository } from "../src/shared/model";

/** The dispatched workers in the settings file (issue 1091), over a real file. */

const REPOSITORY = "/work/timber";
const worker = (key: string, change: Partial<DispatchedWorker> = {}): DispatchedWorker => ({ worktree: `/w/${key}`, tracker: "github", key, workflow: "implement", agent: null, ...change });
const listing = (paths: string[], change: Partial<Repository> = {}) => [{ path: REPOSITORY, available: true, failure: null, worktrees: paths.map(path => ({ path })), ...change }] as unknown as Repository[];

describe("the saved dispatched workers", () => {
	let folder: string;
	let file: string;
	const open = (environment = {}) => createDispatchedWorkers(createSettingsHolder(file), environment);
	beforeEach(() => {
		folder = mkdtempSync(join(tmpdir(), "timber-dispatched-"));
		file = join(folder, "settings.json");
		writeFileSync(file, JSON.stringify({ version: 1, repositories: [{ path: REPOSITORY, commonDir: `${REPOSITORY}/.git` }] }));
	});
	afterEach(() => rmSync(folder, { recursive: true, force: true }));
	const saved = () => JSON.parse(readFileSync(file, "utf8")).repositories[0];

	test("are there after a restart, with their workflow and agent", async () => {
		await open().add(REPOSITORY, worker("51"));
		await open().add(REPOSITORY, worker("52", { workflow: null, agent: "Codex" }));
		expect(await open().load(REPOSITORY)).toEqual([worker("51"), worker("52", { workflow: null, agent: "Codex" })]);
	});

	test("go once a good listing no longer has their worktree, but not one added since it began", async () => {
		const workers = open();
		await workers.add(REPOSITORY, worker("51"));
		await workers.forgetRemoved(listing([], { failure: "Not read" } as Partial<Repository>), workers.mark());
		expect(await workers.load(REPOSITORY)).toHaveLength(1);
		expect(saved().dispatched).toEqual([worker("51")]);
		const mark = workers.mark();
		await workers.add(REPOSITORY, worker("52"));
		expect(await workers.forgetRemoved(listing(["/w/51"]), mark)).toEqual([]);
		expect(await workers.load(REPOSITORY)).toHaveLength(2);
		expect(await workers.forgetRemoved(listing([]), workers.mark())).toEqual([listing([])[0]!.path]);
		expect(saved()).toEqual({ path: REPOSITORY, commonDir: `${REPOSITORY}/.git` });
	});

	test("one that cannot be read is dropped on its own", async () => {
		writeFileSync(file, JSON.stringify({ version: 1, repositories: [{ path: REPOSITORY, commonDir: `${REPOSITORY}/.git`, dispatched: [worker("51"), { ...worker("52"), tracker: "trello" }, "x", { ...worker("53"), worktree: 5 }] }] }));
		expect(await open().load(REPOSITORY)).toEqual([worker("51")]);
	});

	test("while TIMBER_APP_REPOS names the list, they last as long as the app and the file is left alone", async () => {
		const before = readFileSync(file, "utf8");
		const workers = open({ TIMBER_APP_REPOS: REPOSITORY });
		await workers.add(REPOSITORY, worker("51"));
		expect(await workers.load(REPOSITORY)).toEqual([worker("51")]);
		expect(readFileSync(file, "utf8")).toBe(before);
	});
});
