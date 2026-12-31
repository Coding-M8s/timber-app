import { afterEach, describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { until } from "./support/runtime";

const repository = sampleRepositories.find(candidate => candidate.available && candidate.worktrees.some(worktree => worktree.pathExists))!;
const worktree = repository.worktrees.find(candidate => candidate.pathExists)!;
const engine = createMockEngine(sampleRepositories);
const wait = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));
const listed = async () => {
	const answer = await engine.readFileChanges({ repository: repository.path, worktree: worktree.path, compare: "uncommitted" });
	if (answer.outcome !== "read") throw new Error(answer.message);
	return answer.files.map(file => file.path);
};

afterEach(() => engine.announceChangesEvery(repository.path, null));

describe("the mock engine acting out an agent writing files", () => {
	test("reports a change of the repository at the set rate, and stops when asked", async () => {
		const heard: string[] = [];
		const stop = engine.onRepositoryChanged(path => heard.push(path));
		const started = performance.now();
		engine.announceChangesEvery(repository.path, 10);
		// A busy machine, Windows above all, runs a 10 ms timer late: the test waits for the reports it needs instead of
		// counting them after a fixed time (issue 1710).
		expect(await until(() => heard.length >= 2)).toBe(true);
		const took = performance.now() - started;
		engine.announceChangesEvery(repository.path, null);
		const counted = heard.length;
		// Two reports 10 ms apart take about 20 ms at least; a timer may fire a little early.
		expect(took).toBeGreaterThanOrEqual(15);
		expect(new Set(heard)).toEqual(new Set([repository.path]));
		await wait(30);
		expect(heard.length).toBe(counted);
		stop();
	});

	test("adds a file each time when asked to, and only reports when not", async () => {
		const heard: string[] = [];
		const stop = engine.onRepositoryChanged(path => heard.push(path));
		const before = await listed();
		engine.announceChangesEvery(repository.path, 10);
		expect(await until(() => heard.length >= 2)).toBe(true);
		expect(await listed()).toEqual(before);
		engine.announceChangesEvery(repository.path, 10, true);
		expect(await until(async () => (await listed()).length > before.length)).toBe(true);
		engine.announceChangesEvery(repository.path, null);
		stop();
		const added = (await listed()).filter(path => !before.includes(path));
		expect(added.length).toBeGreaterThanOrEqual(1);
		expect(added.every(path => /^src\/agent-\d+\.ts$/.test(path))).toBe(true);
	});

	test("a rate that is not above zero reports nothing", async () => {
		const heard: string[] = [];
		const stop = engine.onRepositoryChanged(path => heard.push(path));
		engine.announceChangesEvery(repository.path, 0);
		await wait(30);
		expect(heard).toEqual([]);
		stop();
	});
});
