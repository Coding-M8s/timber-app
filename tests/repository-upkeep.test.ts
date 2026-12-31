import { describe, expect, spyOn, test } from "bun:test";
import type { RepositoryUpkeep, RepositoryUpkeepOptions } from "../src/bun/repository-upkeep";
import type { RepositoryWatcherOptions, WatchTarget } from "../src/bun/repository-watcher";
import type { ForcePushMark, StaleMark } from "../src/shared/git-fetch";
import type { RemoveRepositoryResult, Repository, Worktree } from "../src/shared/model";
import { quietUpkeep, quietWatcher } from "./support/upkeep";

const mark: ForcePushMark = { upstream: "refs/remotes/origin/feat", upstreamName: "origin/feat", object: "a".repeat(40), branchObject: "b".repeat(40), at: 5 };

/** A repository whose one worktree is on `feat`, behind its upstream unless `behind` is 0. */
function repository(path: string, { behind = 1, failure = null }: { behind?: number; failure?: string | null } = {}): Repository {
	const worktree: Worktree = {
		id: path, path, canonicalPath: path, branch: "feat", head: "c".repeat(40), primary: true, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, baseCounts: null,
		sync: { kind: "tracking", upstream: "origin/feat", ahead: 0, behind },
	};
	return { path, name: path, available: true, failure, setup: "none", fallbackBase: null, remotes: [], worktrees: [worktree] };
}

const target = (path: string): WatchTarget => ({ path, commonDir: `${path}/.git` });
const forcePushedOf = (read: Repository) => read.worktrees[0]!.sync?.kind === "tracking" ? read.worktrees[0]!.sync.forcePushed : undefined;

/** An upkeep over parts that write what they are asked into `log`. */
function logged(given: Partial<RepositoryUpkeepOptions> = {}) {
	const log: string[] = [];
	const state = {
		listed: [repository("/one"), repository("/two")],
		marks: {} as Record<string, Record<string, ForcePushMark>>,
		removed: { outcome: "removed" } as RemoveRepositoryResult,
		stale: [] as StaleMark[],
		/** What runs while a list is read. */
		reading: () => {},
	};
	const repositories: RepositoryUpkeepOptions["repositories"] = {
		list: async () => {
			log.push("list");
			state.reading();
			return state.listed;
		},
		reload: async path => {
			log.push(`reload ${path}`);
			state.reading();
			return state.listed.find(each => each.path === path) ?? null;
		},
		add: async () => ({ outcome: "added", path: "/new" }) as never,
		addPrimary: async (folder, whyNot) => {
			const why = whyNot();
			log.push(`addPrimary ${folder} ${why}`);
			return why === null ? ({ outcome: "added", path: folder } as never) : { outcome: "failed", message: why };
		},
		remove: async (path, whyNot) => {
			log.push(`remove ${path} ${whyNot?.() ?? null}`);
			return state.removed;
		},
		watchTargets: async () => {
			log.push("watchTargets");
			return state.listed.map(each => target(each.path));
		},
	};
	const upkeep = quietUpkeep({
		repositories,
		hostFolders: { locate: async path => ({ outcome: "located", path, home: false }) },
		listings: { forget: path => void log.push(`listings.forget ${path}`) },
		fetcher: {
			sync: targets => void log.push(`fetcher.sync ${targets.map(each => each.path)}`),
			marks: path => (log.push(`fetcher.marks ${path}`), state.marks[path] ?? {}),
			allMarks: () => (log.push("fetcher.allMarks"), structuredClone(state.marks)),
			forget: (path, stale) => (state.stale.push(...stale), log.push(`fetcher.forget ${path}`), true),
			remove: path => void log.push(`fetcher.remove ${path}`),
		},
		chopsWatcher: { sync: paths => void log.push(`chops.sync ${paths}`) },
		sidebarTags: {
			mark: () => (log.push("tags.mark"), 3),
			forgetRemoved: async (repositories, since) => void log.push(`tags.forgetRemoved ${repositories.map(each => each.path)} ${since}`),
		},
		reviewsSeen: { mark: read => read, remove: path => void log.push(`reviews.remove ${path}`) },
		workers: {
			mark: () => (log.push("workers.mark"), 7),
			forgetRemoved: async (repositories, since) => (log.push(`workers.forgetRemoved ${repositories.map(each => each.path)} ${since}`), ["gone"]),
		},
		slackBots: { forget: path => void log.push(`slack.forget ${path}`) },
		watchRunner: { forget: path => void log.push(`watch.forget ${path}`) },
		botOverviews: { forget: path => void log.push(`bots.forget ${path}`) },
		orchestration: () => ({
			listed: (repositories, forgotten) => void log.push(`orchestration.listed ${repositories.map(each => each.path)} ${forgotten}`),
			repositoryRemoved: path => void log.push(`orchestration.removed ${path}`),
		}),
		announce: path => void log.push(`announce ${path}`),
		...given,
	});
	return { upkeep, log, state };
}

const watchSync = (paths: string) => ["watchTargets", `chops.sync ${paths}`, `fetcher.sync ${paths}`];

describe("listing repositories", () => {
	test("takes the force-push, tag, and worker marks before it reads, and forgets what is gone before it answers", async () => {
		const { upkeep, log } = logged();
		await upkeep.list();
		expect(log).toEqual([
			"fetcher.allMarks", "tags.mark", "workers.mark", "list",
			"tags.forgetRemoved /one,/two 3", "workers.forgetRemoved /one,/two 7", "orchestration.listed /one,/two gone",
		]);
	});

	test("reading one again does the same for that one", async () => {
		const { upkeep, log } = logged();
		await upkeep.load("/two");
		expect(log).toEqual([
			"fetcher.marks /two", "tags.mark", "workers.mark", "reload /two",
			"tags.forgetRemoved /two 3", "workers.forgetRemoved /two 7", "orchestration.listed /two gone",
		]);
	});

	test("a repository that is not listed answers null and forgets nothing", async () => {
		const { upkeep, log } = logged();
		expect(await upkeep.load("/other")).toBeNull();
		expect(log).toEqual(["fetcher.marks /other", "tags.mark", "workers.mark", "reload /other"]);
	});

	test("the runners hear only the repositories that were read, while the workers are checked against every one", async () => {
		const { upkeep, log, state } = logged();
		state.listed = [repository("/one"), repository("/broken", { failure: "No." })];
		await upkeep.list();
		expect(log).toContain("workers.forgetRemoved /one,/broken 7");
		expect(log).toContain("orchestration.listed /one gone");
	});

	test("marks a branch force-pushed, and leaves a mark made while Git answered to the next read", async () => {
		const { upkeep, state } = logged();
		state.reading = () => (state.marks = { "/one": { feat: mark } });
		expect(forcePushedOf((await upkeep.list())[0]!)).toBeUndefined();
		state.reading = () => {};
		expect(forcePushedOf((await upkeep.list())[0]!)).toEqual({ at: 5 });
		expect(forcePushedOf((await upkeep.load("/one"))!)).toEqual({ at: 5 });
	});

	test("forgets a mark that no longer holds", async () => {
		const { upkeep, state } = logged();
		state.listed = [repository("/one", { behind: 0 })];
		state.marks = { "/one": { feat: mark } };
		expect(forcePushedOf((await upkeep.list())[0]!)).toBeUndefined();
		expect(state.stale).toEqual([{ branch: "feat", at: 5 }]);
	});
});

describe("adding and removing", () => {
	test("a removal forgets the repository everywhere, then watches what is left", async () => {
		const { upkeep, log, state } = logged();
		state.listed = [repository("/two")];
		expect(await upkeep.remove("/one")).toEqual({ outcome: "removed" });
		expect(log).toEqual([
			"remove /one null",
			"fetcher.remove /one", "reviews.remove /one", "slack.forget /one",
			"watch.forget /one", "bots.forget /one", "orchestration.removed /one",
			...watchSync("/two"),
		]);
	});

	test("a removal that failed forgets nothing, and still watches the list again", async () => {
		const { upkeep, log, state } = logged();
		state.removed = { outcome: "failed", message: "Unsaved." };
		expect(await upkeep.remove("/one", () => "Unsaved.")).toEqual({ outcome: "failed", message: "Unsaved." });
		expect(log).toEqual(["remove /one Unsaved.", ...watchSync("/one,/two")]);
	});

	test("adding watches the list again", async () => {
		const { upkeep, log } = logged();
		await upkeep.add();
		expect(log).toEqual(watchSync("/one,/two"));
	});

	test("adding a phone's folder watches only when it was added, and asks why not", async () => {
		const { upkeep, log } = logged();
		expect(await upkeep.addFolder("/new", () => "Not now.")).toEqual({ outcome: "failed", message: "Not now." });
		expect(log).toEqual(["addPrimary /new Not now."]);
		log.length = 0;
		await upkeep.addFolder("/new");
		expect(log).toEqual(["addPrimary /new null", ...watchSync("/one,/two")]);
	});
});

describe("changes heard", () => {
	test("a change heard forgets the listing and tells the window; one passed on keeps it", () => {
		const { upkeep, log } = logged();
		upkeep.heard("/one");
		expect(log).toEqual(["listings.forget /one", "announce /one"]);
		log.length = 0;
		upkeep.passOn("/two");
		expect(log).toEqual(["announce /two"]);
	});

	test("what the watcher hears goes the same way", () => {
		let watcher: RepositoryWatcherOptions | undefined;
		const { log } = logged({ createWatcher: options => (watcher = options, quietWatcher()) });
		watcher!.onChange("/one");
		expect(log).toEqual(["listings.forget /one", "announce /one"]);
	});

	test("a change held back by the pace goes through the policy, so a window hidden meanwhile is not told", async () => {
		const { upkeep, log } = logged();
		await upkeep.listing("/one", async () => {
			// Held because it comes during a read. The read is short, so the hold is too.
			await Bun.sleep(0);
			upkeep.passOn("/one");
		});
		expect(log).toEqual([]);
		upkeep.attend({ visible: false, focused: false, selected: null, session: null });
		await Bun.sleep(150);
		expect(log).toEqual([]);
		upkeep.attend({ visible: true, focused: false, selected: null, session: null });
		// A slow machine holds it longer, and it is then told once its time is over.
		for (let waited = 0; log.length === 0 && waited < 5_000; waited += 10) await Bun.sleep(10);
		expect(log).toEqual(["announce /one"]);
		upkeep.stop();
	});

	test("the window coming back watches the list again", async () => {
		const { upkeep, log } = logged();
		upkeep.attend({ visible: false, focused: false, selected: null, session: null });
		upkeep.attend({ visible: true, focused: true, selected: null, session: null });
		await upkeep.watch();
		expect(log.filter(line => line === "watchTargets")).toHaveLength(2);
		upkeep.stop();
	});
});

describe("watching", () => {
	/** An upkeep whose reads of the targets are answered by the test, one at a time. */
	function held() {
		const answers: { resolve(targets: WatchTarget[]): void; reject(error: Error): void }[] = [];
		const synced: string[][] = [];
		const made: RepositoryUpkeep = quietUpkeep({
			repositories: { watchTargets: () => new Promise((resolve, reject) => answers.push({ resolve, reject })) } as RepositoryUpkeepOptions["repositories"],
			createWatcher: () => ({ ...quietWatcher(), sync: targets => void synced.push(targets.map(each => each.path)) }),
		});
		return { upkeep: made, answers, synced };
	}

	test("one watch sync runs at a time, so the newest list stays", async () => {
		const { upkeep, answers, synced } = held();
		const first = upkeep.watch();
		const second = upkeep.watch();
		await Bun.sleep(0);
		expect(answers).toHaveLength(1);
		answers[0]!.resolve([target("/old")]);
		await first;
		await Bun.sleep(0);
		expect(answers).toHaveLength(2);
		answers[1]!.resolve([target("/new")]);
		await second;
		expect(synced).toEqual([["/old"], ["/new"]]);
		expect(upkeep.targets()).toEqual([target("/new")]);
	});

	test("a list that cannot be read is warned about, and the next sync runs", async () => {
		const warn = spyOn(console, "warn").mockImplementation(() => {});
		const { upkeep, answers, synced } = held();
		const first = upkeep.watch();
		const second = upkeep.watch();
		await Bun.sleep(0);
		answers[0]!.reject(new Error("No file."));
		await first;
		await Bun.sleep(0);
		answers[1]!.resolve([target("/one")]);
		await second;
		expect(synced).toEqual([["/one"]]);
		expect(warn).toHaveBeenCalledWith("Could not read which repositories to watch: No file.");
		warn.mockRestore();
	});

	test("stopping stops the watches and passes nothing on", () => {
		let stopped = false;
		const { upkeep, log } = logged({ createWatcher: () => ({ ...quietWatcher(), stop: () => void (stopped = true) }) });
		upkeep.stop();
		upkeep.passOn("/one");
		expect(stopped).toBe(true);
		expect(log).toEqual([]);
	});
});
