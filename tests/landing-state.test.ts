// A landing that is stopped, outlives the app, or is approved (issue 1537), on real repositories.
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Landing, addLandingStep } from "../src/shared/landing";
import { type World, approval, harness, makeWorld } from "./support/landing";
import { until, windows } from "./support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, git, realTimber } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const worlds: World[] = [];
const world = () => {
	const made = makeWorld();
	worlds.push(made);
	made.branch("one", { "one.txt": "x\n" });
	made.branch("two", { "two.txt": "x\n" });
	return made;
};
afterEach(() => worlds.splice(0).forEach(made => made.remove()));

/** A check that hangs until `go` is there, so that it can be stopped while it runs. */
const waits = (made: World) => `[ -f '${join(made.root, "go")}' ] || sleep 600`;
const checking = (landing: Landing) => landing.steps.at(-1)?.text.startsWith("Running the check") === true;

/** `.timber.toml` with one setup script, kept out of Git as `timber setup` leaves it. */
function setupScript(made: World, script: string): void {
	writeFileSync(join(made.repository, ".timber.toml"), `[hooks]\npost_create = [${JSON.stringify(script)}]\n`);
	appendFileSync(join(made.repository, ".git", "info", "exclude"), "/.timber.toml\n/set-up\n");
}

/** From now on the remote answers only after `release`; `asked` resolves once it is asked. */
function slowRemote(made: World): { asked: () => Promise<boolean>; release: () => void } {
	const [asked, go, script] = ["remote-asked", "remote-go", "upload-pack"].map(name => join(made.root, name)) as [string, string, string];
	writeFileSync(script, `#!/bin/sh\ntouch '${asked}'\nwhile [ ! -f '${go}' ]; do sleep 0.02; done\nexec git-upload-pack "$@"\n`, { mode: 0o755 });
	git(made.repository, "config", "remote.origin.uploadpack", script);
	return { asked: () => until(() => existsSync(asked)), release: () => writeFileSync(go, "") };
}

describe.skipIf(realTimber === null || windows)("a landing's state", () => {
	test("stops while the check runs, and goes on from what was done", async () => {
		const made = world();
		let stopped = false;
		const { landings, start, finished } = harness(made, {
			watch: (landing, runner) => {
				if (stopped || !checking(landing)) return;
				stopped = true;
				void runner.change({ repository: landing.repository, id: landing.id, action: "stop" });
			},
		});
		await start(["one", "two"], waits(made));
		const landing = await finished();
		expect(landing).toMatchObject({ phase: "stopped", commit: null });
		expect(landing.landed).toHaveLength(2);
		writeFileSync(join(made.root, "go"), "");
		expect(await landings.change({ repository: made.repository, id: landing.id, action: "continue" })).toMatchObject({ outcome: "done" });
		const after = await finished();
		expect(after.phase).toBe("ready");
		expect(after.landed).toEqual(landing.landed);
	});

	test("outlives the app: closed or killed midway, it says so and goes on", async () => {
		const made = world();
		const store = join(made.root, "landings.json");
		let closed: Promise<void> | null = null;
		const first = harness(made, { store, watch: (landing, runner) => { if (checking(landing)) closed ??= runner.close(); } });
		await first.start(["one", "two"], waits(made));
		await first.finished();
		await closed;
		const [record] = JSON.parse(readFileSync(store, "utf8"));
		expect(record.landing).toMatchObject({ phase: "stopped", message: "The app closed while it was running the check. Continue to go on." });
		// A killed app leaves the phase it was in.
		writeFileSync(store, JSON.stringify([{ ...record, landing: { ...record.landing, phase: "combining" } }]));

		const second = harness(made, { store });
		const found = (await second.landings.read(made.repository))!;
		expect(found).toMatchObject({ phase: "stopped", message: "The app closed while it was combining the branches. Continue to go on." });
		writeFileSync(join(made.root, "go"), "");
		await second.landings.change({ repository: made.repository, id: found.id, action: "continue" });
		expect((await second.finished()).phase).toBe("ready");
	});

	test("opens one pull request for the commit that was checked, and only while nothing moved", async () => {
		const made = world();
		const { landings, asked, start, finished } = harness(made);
		await start(["one", "two"], "true");
		const landing = await finished();
		const request = approval(landing);
		expect(await landings.approve({ ...request, commit: landing.main.commit })).toMatchObject({ outcome: "refused" });
		expect(await landings.approve({ ...request, command: "timber pr" })).toMatchObject({ outcome: "refused" });
		writeFileSync(join(landing.worktree!, "one.txt"), "edited\n");
		expect(await landings.approve(request)).toMatchObject({ outcome: "refused", message: expect.stringContaining("one.txt") });
		git(landing.worktree!, "checkout", "--quiet", "one.txt");

		made.branch("two", { "two.txt": "more\n" });
		expect(await landings.approve(request)).toMatchObject({ outcome: "moved", moved: ["two"] });
		git(made.repository, "update-ref", "refs/heads/two", "two~1");
		made.advanceMain({ "main.txt": "moved\n" });
		// The remote is asked where main is: the cached ref is no answer.
		git(made.repository, "update-ref", "refs/remotes/origin/main", landing.main.commit);
		expect(await landings.approve(request)).toMatchObject({ outcome: "moved", moved: ["origin/main"] });
		expect(asked).toEqual([]);
		expect((await landings.read(made.repository))!.phase).toBe("ready");

		git(made.remote, "update-ref", "refs/heads/main", landing.main.commit);
		const [opened, twice] = await Promise.all([landings.approve(request), landings.approve(request)]);
		expect(twice).toMatchObject({ outcome: "refused" });
		expect(opened).toMatchObject({ outcome: "done", landing: { phase: "opened", pullRequest: { number: 7 } } });
		expect(asked).toEqual([{ repository: made.repository, worktree: landing.worktree!, title: "Land", body: "Body", base: "origin/main", draft: false, reviewers: [] }]);
	});

	test("opens nothing when the landing worktree got a commit while the remote was asked", async () => {
		const made = world();
		const { landings, asked, start, finished } = harness(made);
		await start(["one"], "true");
		const landing = await finished();
		const remote = slowRemote(made);
		const answer = landings.approve(approval(landing));
		await remote.asked();
		git(landing.worktree!, "commit", "--quiet", "--allow-empty", "-m", "Not tested");
		remote.release();
		expect(await answer).toMatchObject({ outcome: "refused", message: expect.stringContaining("moved since the mass-merge left it") });
		expect(asked).toEqual([]);
	});

	test("does not go on when it is forgotten while the remote is asked", async () => {
		const made = world();
		let stopped = false;
		const { landings, told, start, finished } = harness(made, {
			watch: (landing, runner) => {
				if (stopped || !checking(landing)) return;
				stopped = true;
				void runner.change({ repository: landing.repository, id: landing.id, action: "stop" });
			},
		});
		await start(["one"], waits(made));
		const { id } = await finished();
		const remote = slowRemote(made);
		const goingOn = landings.change({ repository: made.repository, id, action: "continue" });
		await remote.asked();
		expect(await landings.change({ repository: made.repository, id, action: "forget" })).toEqual({ outcome: "done", landing: null });
		remote.release();
		expect(await goingOn).toEqual({ outcome: "refused", message: "This mass-merge is not there any more." });
		await landings.settled(made.repository);
		expect(await landings.read(made.repository)).toBeNull();
		expect(told.at(-1)).toBeNull();
	});

	test("does not approve what was not tested", async () => {
		const made = world();
		const { landings, asked, start, finished } = harness(made);
		await start(["one"], "");
		const landing = await finished();
		expect(await landings.approve(approval(landing))).toEqual({ outcome: "refused", message: "Nothing was tested, so this mass-merge cannot be approved. Mass-merge again with a check." });
		expect(asked).toEqual([]);
		expect((await landings.read(made.repository))!.phase).toBe("ready");
	});

	test("heeds a stop asked while Timber makes the worktree once Timber is done", async () => {
		const made = world();
		const asked = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const { landings, start, finished } = harness(made, {
			beforeCreate: () => {
				asked.resolve();
				return release.promise;
			},
		});
		await start(["one"], "true");
		await asked.promise;
		const { id } = (await landings.read(made.repository))!;
		expect(await landings.change({ repository: made.repository, id, action: "stop" })).toMatchObject({ outcome: "done" });
		release.resolve();
		const stopped = await finished();
		expect(stopped).toMatchObject({ phase: "stopped", landed: [] });
		expect(existsSync(join(stopped.worktree!, "shared.txt"))).toBe(true);
		await landings.change({ repository: made.repository, id, action: "continue" });
		expect((await finished()).phase).toBe("ready");
	});

	test("does not go on once a branch moved while it was stopped", async () => {
		const made = world();
		let stopped = false;
		const { landings, start, finished } = harness(made, {
			watch: (landing, runner) => {
				if (stopped || !checking(landing)) return;
				stopped = true;
				void runner.change({ repository: landing.repository, id: landing.id, action: "stop" });
			},
		});
		await start(["one", "two"], waits(made));
		const landing = await finished();
		made.branch("one", { "one.txt": "more\n" });
		expect(await landings.change({ repository: made.repository, id: landing.id, action: "continue" })).toMatchObject({ outcome: "moved", moved: ["one"] });
		expect((await landings.read(made.repository))!.phase).toBe("stopped");
	});

	test("lands the same branches again on a new branch once main moved", async () => {
		const made = world();
		const { landings, start, finished } = harness(made);
		await start(["one"], "true");
		const landing = await finished();
		made.advanceMain({ "main.txt": "moved\n" });
		await landings.change({ repository: made.repository, id: landing.id, action: "again" });
		const again = await finished();
		expect(again).toMatchObject({ phase: "ready", branch: `${landing.branch}-2` });
		expect(again.main.commit).toBe(git(made.repository, "rev-parse", "main").trim());
		expect(existsSync(join(again.worktree!, "main.txt"))).toBe(true);
	});

	test("runs the setup scripts in the landing worktree before the check", async () => {
		const made = world();
		setupScript(made, "pwd > set-up");
		const { start, finished } = harness(made, { setUp: true });
		await start(["one"], "test -f set-up");
		const landing = await finished();
		expect(landing.phase).toBe("ready");
		expect(readFileSync(join(landing.worktree!, "set-up"), "utf8").trim()).toBe(landing.worktree!);
		expect(landing.steps.find(step => step.text === "Running the setup scripts")?.command).toContain("timber open --setup");
	});

	test("fails and says so when a setup script fails", async () => {
		const made = world();
		setupScript(made, "exit 7");
		const { start, finished } = harness(made, { setUp: true });
		await start(["one"], "true");
		const landing = await finished();
		expect(landing).toMatchObject({ phase: "failed", landed: [], commit: null });
		expect(landing.message).toStartWith("Setting up the worktree failed: ");
	});

	test("fails when the check changes a tracked file, naming it and discarding nothing", async () => {
		const made = world();
		const { start, finished } = harness(made);
		await start(["one"], "echo checked >> shared.txt");
		const landing = await finished();
		expect(landing).toMatchObject({ phase: "failed", commit: null });
		expect(landing.message).toContain("shared.txt");
		expect(readFileSync(join(landing.worktree!, "shared.txt"), "utf8")).toEndWith("checked\n");
	});

	test("refuses a second landing, a command that is not the one shown, and a repository not in the list", async () => {
		const made = world();
		const { landings, start, finished } = harness(made);
		expect(await landings.plan({ repository: made.root, branches: ["one"] })).toMatchObject({ outcome: "failed" });
		const answer = await landings.plan({ repository: made.repository, branches: ["one", "missing"] });
		if (answer.outcome !== "planned") throw new Error(answer.message);
		const { branches, main, branch, command, setAside } = answer.plan;
		expect(setAside).toMatchObject([{ branch: "missing", reason: { kind: "unreadable" } }]);
		const request = { repository: made.repository, branches, main, branch, check: "true", command };
		expect(await landings.start({ ...request, command: "timber new x" })).toMatchObject({ outcome: "refused" });
		expect(await landings.start({ ...request, main: { ...main, commit: "0".repeat(40) } })).toMatchObject({ outcome: "refused" });

		const landing = await start(["one"], "").then(finished);
		expect(landing).toMatchObject({ phase: "ready", message: expect.stringContaining("not tested") });
		expect(await landings.start(request)).toMatchObject({ outcome: "refused" });
		expect(await landings.change({ repository: made.repository, id: landing.id, action: "forget" })).toEqual({ outcome: "done", landing: null });
		expect(await landings.read(made.repository)).toBeNull();
		expect(existsSync(landing.worktree!)).toBe(true);
	});
});

describe("the steps of a landing", () => {
	const step = (seconds: number) => ({ at: new Date(seconds * 1000).toISOString(), text: `${seconds}` });
	const empty = (): Pick<Landing, "steps" | "ran"> => ({ steps: [], ran: 0 });

	test("each step ends when the next begins, and a resting one at once", () => {
		const landing = empty();
		addLandingStep(landing, step(1));
		addLandingStep(landing, step(4));
		addLandingStep(landing, step(9), { rests: true });
		addLandingStep(landing, step(100));
		expect(landing.steps.map(entry => entry.took)).toEqual([3000, 5000, 0, undefined]);
		expect(landing.ran).toBe(8000);
	});

	test("does not count the time the app was closed", () => {
		const landing = empty();
		addLandingStep(landing, step(1));
		addLandingStep(landing, step(500), { rests: true, counted: false });
		expect(landing.steps.map(entry => entry.took)).toEqual([0, 0]);
		expect(landing.ran).toBe(0);
	});

	test("keeps the newest 500 steps, and the time of those it dropped", () => {
		const landing = empty();
		for (let second = 0; second <= 500; second++) addLandingStep(landing, step(second));
		expect(landing.steps).toHaveLength(500);
		expect(landing.steps[0]!.text).toBe("1");
		expect(landing.ran).toBe(500_000);
	});
});
