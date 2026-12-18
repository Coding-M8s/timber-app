import { describe, expect, test } from "bun:test";
import { BASE_COUNTS_UNREADABLE, describeBaseCounts, describeInvalidBase, describeRowTitle, describeSavedBase } from "../src/mainview/base-format";
import { actOutNew } from "../src/mainview/engine/mock-commands";
import { describeRowMarkers } from "../src/mainview/format";
import { browserSampleRepositories, sampleRepositories, sampleStatesRepository } from "../src/mainview/engine/mock";
import { MOCK_BRANCH_POINT, derivedFileChanges, mockBase } from "../src/mainview/engine/mock-file-changes";
import type { SavedBase } from "../src/shared/model";
import { baseArgument, initialOnto, pickedBase, rebaseBases, savedBaseArgument, typedBase } from "../src/shared/rebase-command";

const remote: SavedBase = { kind: "assigned", ref: "refs/remotes/origin/main" };
const local: SavedBase = { kind: "assigned", ref: "refs/heads/main" };
const none: SavedBase = { kind: "unassigned" };
const stale: SavedBase = { kind: "invalid", reason: "stale" };
const commit: SavedBase = { kind: "commit", commit: "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432" };

const REMOTES = ["origin"];

describe("savedBaseArgument", () => {
	test("a remote-tracking ref is given as remote and branch, which Timber takes for --base", () => {
		expect(savedBaseArgument(remote)).toBe("origin/main");
		expect(savedBaseArgument({ kind: "assigned", ref: "refs/remotes/fork/feat/x y" })).toBe("fork/feat/x y");
	});

	test("a local branch is given by its full ref, because Timber reads a plain name as a branch on a remote", () => {
		expect(savedBaseArgument(local)).toBe("refs/heads/main");
	});

	test("any other ref is left as it is, a commit is its full hash, and no base is empty", () => {
		expect(savedBaseArgument({ kind: "assigned", ref: "refs/tags/v1" })).toBe("refs/tags/v1");
		expect(savedBaseArgument({ kind: "assigned", ref: "refs/remotes/" })).toBe("refs/remotes/");
		expect(savedBaseArgument(commit)).toBe(commit.commit);
		expect(savedBaseArgument(none)).toBe("");
	});

	test("it is the form the Onto picker offers for the same branch", () => {
		const offered = rebaseBases([{ selector: "main", kind: "local" }, { selector: "origin/main", kind: "remote" }], REMOTES).map(branch => branch.selector);
		expect(offered).toEqual([savedBaseArgument(local), savedBaseArgument(remote)]);
	});
});

describe("describeSavedBase", () => {
	test("a saved base is named", () => {
		expect(describeSavedBase(remote)).toEqual({ text: "Base origin/main", sentence: "Timber rebases this worktree onto origin/main, the base saved for it.", warning: false });
		expect(describeSavedBase(local)?.text).toBe("Base main");
		expect(describeSavedBase(local, null, REMOTES)?.sentence).toBe("Timber rebases this worktree onto main, the base saved for it.");
	});

	test("a local base is named by its branch, unless that name could be read as a remote branch", () => {
		expect(describeSavedBase({ kind: "assigned", ref: "refs/heads/release/2.4" }, null, REMOTES)?.text).toBe("Base release/2.4");
		expect(describeSavedBase({ kind: "assigned", ref: "refs/heads/origin/main" }, null, REMOTES)?.text).toBe("Base refs/heads/origin/main");
		// With the remotes unknown, any name with a slash could be one.
		expect(describeSavedBase({ kind: "assigned", ref: "refs/heads/release/2.4" })?.text).toBe("Base refs/heads/release/2.4");
	});

	test("the header's form names a local base by its branch beside the counts", () => {
		expect(describeSavedBase(local, { kind: "counted", ahead: 2, behind: 1 }, REMOTES)).toEqual({
			text: "Base main · 2 ahead, 1 behind",
			sentence: "Timber rebases this worktree onto main, the base saved for it. 2 commits ahead of main and 1 behind.",
			warning: false,
		});
	});

	test("a commit base is named by the first seven characters of its hash", () => {
		expect(describeSavedBase(commit)).toEqual({ text: "Base 9f8e7d6", sentence: "Timber rebases this worktree onto commit 9f8e7d6, the base saved for it.", warning: false });
	});

	test("no saved base is said in those words", () => {
		expect(describeSavedBase(none)).toEqual({ text: "No saved base", sentence: "Timber has no base saved for this worktree.", warning: false });
	});

	test("invalid metadata is a warning with its reason, and never reads as no base or as a base", () => {
		for (const reason of ["malformed", "stale", "unreadable"] as const) {
			const described = describeSavedBase({ kind: "invalid", reason })!;
			expect(described.warning).toBe(true);
			expect(described.text).toBe("Base unknown");
			expect(described.sentence).toBe(describeInvalidBase(reason));
			expect(described.sentence).toContain("does not guess");
			expect(described.sentence).not.toContain("origin");
		}
		expect(new Set((["malformed", "stale", "unreadable"] as const).map(describeInvalidBase)).size).toBe(3);
	});

	test("a Timber that does not report bases gets nothing shown", () => {
		expect(describeSavedBase(null)).toBeNull();
	});
});

describe("describeRowTitle", () => {
	test("the row's tooltip is its path, then the base when Timber reported one", () => {
		expect(describeRowTitle({ path: "/work/app-worktrees/feat-x", base: remote })).toBe("/work/app-worktrees/feat-x (Base origin/main)");
		expect(describeRowTitle({ path: "/work/app", base: none })).toBe("/work/app (No saved base)");
		expect(describeRowTitle({ path: "/work/app-worktrees/odd", base: stale })).toBe("/work/app-worktrees/odd (Base unknown)");
		expect(describeRowTitle({ path: "/work/app", base: null })).toBe("/work/app");
		expect(describeRowTitle({ path: "/work/app-worktrees/hotfix", base: commit })).toBe("/work/app-worktrees/hotfix (Base 9f8e7d6)");
		expect(describeRowTitle({ path: "/work/app-worktrees/local", base: local }, null, REMOTES)).toBe("/work/app-worktrees/local (Base main)");
	});
});

describe("the Rebase dialog's start", () => {
	test("Onto starts as a saved remote base, as Timber takes it", () => {
		expect(initialOnto(remote, REMOTES)).toEqual({ text: "origin/main", local: null });
	});

	test("Onto starts as a saved local base by its name, marked local, and Timber gets its full ref", () => {
		expect(initialOnto(local, REMOTES)).toEqual({ text: "main", local: "refs/heads/main" });
		expect(baseArgument(initialOnto(local, REMOTES))).toBe("refs/heads/main");
		// A name that could be misread shows its full ref, still marked local.
		expect(initialOnto({ kind: "assigned", ref: "refs/heads/origin/main" }, REMOTES)).toEqual({ text: "refs/heads/origin/main", local: "refs/heads/origin/main" });
	});

	test("Onto starts as a commit base's full hash, because Timber refuses an abbreviated one", () => {
		expect(initialOnto(commit)).toEqual({ text: "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432", local: null });
	});

	test("Onto starts empty without a saved base, with invalid metadata, and on a Timber that reports none", () => {
		expect(initialOnto(none)).toEqual({ text: "", local: null });
		expect(initialOnto(stale)).toEqual({ text: "", local: null });
		expect(initialOnto(null)).toEqual({ text: "", local: null });
	});
});

describe("a base field", () => {
	const [main, originMain] = rebaseBases([{ selector: "main", kind: "local" }, { selector: "origin/main", kind: "remote" }], REMOTES);

	test("lists a local branch by its name, given to Timber by its full ref, and a remote one as remote and branch", () => {
		expect(main).toEqual({ selector: "refs/heads/main", name: "main", kind: "local" });
		expect(originMain).toEqual({ selector: "origin/main", name: "origin/main", kind: "remote" });
	});

	test("lists a local branch whose name could be read as a remote branch by its full ref", () => {
		expect(rebaseBases([{ selector: "origin/main", kind: "local" }], REMOTES)).toEqual([{ selector: "refs/heads/origin/main", name: "refs/heads/origin/main", kind: "local" }]);
	});

	test("picking local main shows main, marked local, and passes refs/heads/main", () => {
		const picked = pickedBase(main!);
		expect(picked).toEqual({ text: "main", local: "refs/heads/main" });
		expect(baseArgument(picked)).toBe("refs/heads/main");
	});

	test("picking a remote branch holds its text, with no marker", () => {
		expect(pickedBase(originMain!)).toEqual({ text: "origin/main", local: null });
	});

	test("typed text is what Timber gets: a plain main means the remote branch, and refs/heads/main still works", () => {
		expect(baseArgument(typedBase(" main "))).toBe("main");
		expect(baseArgument(typedBase("refs/heads/main"))).toBe("refs/heads/main");
		expect(baseArgument(typedBase("  "))).toBeNull();
	});
});

describe("the pretend Timber", () => {
	test("saves a full commit hash given as the base as a commit base, in lowercase, and a branch as a ref", () => {
		const repository = sampleRepositories[0]!;
		const created = (base: string | null) => actOutNew(repository, { repository: repository.path, name: "feat/from-commit", base }, "succeeds").created?.base;
		expect(created("9F8E7D6C5B4A39281706F5E4D3C2B1A098765432")).toEqual({ kind: "commit", commit: "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432" });
		expect(created("origin/develop")).toEqual({ kind: "assigned", ref: "refs/remotes/origin/develop" });
	});

	test("compares a worktree based on a commit with that commit, as the main process would", () => {
		const hotfix = sampleStatesRepository.worktrees.find(worktree => worktree.base?.kind === "commit")!;
		expect(mockBase(hotfix)).toEqual({ usable: true, ref: "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432", name: "9f8e7d6", commit: MOCK_BRANCH_POINT });
		expect(derivedFileChanges(hotfix).map(({ change }) => `${change.area} ${change.path}`)).toContain("base README.md");
	});
});

describe("sample data", () => {
	test("the browser build has every kind of saved base, and a worktree without the field", () => {
		const bases = browserSampleRepositories.flatMap(repository => repository.worktrees).map(worktree => worktree.base);
		expect(new Set(bases.map(base => base?.kind ?? "not reported"))).toEqual(new Set(["assigned", "commit", "unassigned", "invalid", "not reported"]));
		expect(bases).toContainEqual(local);
	});
});

describe("how far a worktree is from its base", () => {
	const counted = (ahead: number, behind: number) => ({ kind: "counted", ahead, behind }) as const;
	// The flag's spaces do not break within a part, so it wraps only after its comma.
	const plain = (text: string | undefined) => text?.replaceAll(" ", " ");

	test("the row's flag says ahead, behind, or both, in words", () => {
		expect(plain(describeBaseCounts(remote, counted(4, 1))?.flag)).toBe("4 ahead, 1 behind base");
		expect(plain(describeBaseCounts(remote, counted(1, 0))?.flag)).toBe("1 ahead of base");
		expect(plain(describeBaseCounts(remote, counted(0, 3))?.flag)).toBe("3 behind base");
		expect(describeBaseCounts(remote, counted(4, 1))?.flag).toBe("4 ahead, 1 behind base");
	});

	test("the sentence names the base, and says a remote-tracking base is as of the last fetch", () => {
		expect(describeBaseCounts(remote, counted(4, 1))?.sentence).toBe("4 commits ahead of origin/main and 1 behind, as of the last fetch.");
		expect(describeBaseCounts(remote, counted(1, 0))?.sentence).toBe("1 commit ahead of origin/main, as of the last fetch.");
		expect(describeBaseCounts(local, counted(0, 1))?.sentence).toBe("1 commit behind main.");
		expect(describeBaseCounts({ kind: "assigned", ref: "refs/heads/origin/main" }, counted(0, 1), ["origin"])?.sentence).toBe("1 commit behind refs/heads/origin/main.");
		expect(describeBaseCounts(commit, counted(2, 5))?.sentence).toBe("2 commits ahead of commit 9f8e7d6 and 5 behind.");
	});

	test("the row's flag names a local base by its branch in its tooltip, with the repository's remotes", () => {
		const worktree = { ...sampleRepositories[0]!.worktrees[1]!, base: local, baseCounts: counted(0, 2) };
		const flag = describeRowMarkers(worktree, null, null, undefined, ["origin"]).find(marker => marker.kind === "base-counts");
		expect(flag?.tooltip).toBe("2 commits behind main.");
	});

	test("level with the base, counts Git could not read, or no base to count against show nothing", () => {
		expect(describeBaseCounts(remote, counted(0, 0))).toBeNull();
		expect(describeBaseCounts(remote, { kind: "unreadable" })).toBeNull();
		expect(describeBaseCounts(remote, null)).toBeNull();
		expect(describeBaseCounts(none, counted(1, 1))).toBeNull();
		expect(describeBaseCounts(stale, counted(1, 1))).toBeNull();
		expect(describeBaseCounts(null, counted(1, 1))).toBeNull();
	});

	test("the header adds the counts after the base, and says when they could not be read", () => {
		expect(describeSavedBase(remote, counted(4, 1))).toEqual({
			text: "Base origin/main · 4 ahead, 1 behind",
			sentence: "Timber rebases this worktree onto origin/main, the base saved for it. 4 commits ahead of origin/main and 1 behind, as of the last fetch.",
			warning: false,
		});
		expect(describeSavedBase(commit, counted(0, 2))?.text).toBe("Base 9f8e7d6 · 2 behind");
		expect(describeSavedBase(remote, counted(0, 0))).toEqual(describeSavedBase(remote));
		expect(describeSavedBase(remote, { kind: "unreadable" })).toEqual({ ...describeSavedBase(remote)!, sentence: `Timber rebases this worktree onto origin/main, the base saved for it. ${BASE_COUNTS_UNREADABLE}` });
		// No counts at all: the header is as it was.
		expect(describeSavedBase(none, null)).toEqual(describeSavedBase(none));
		expect(describeSavedBase(stale, null)).toEqual(describeSavedBase(stale));
	});

	test("the mock samples count against a base Git can compare with, and a new worktree starts level with its base", () => {
		for (const worktree of [...sampleRepositories, sampleStatesRepository].flatMap(repository => repository.worktrees)) {
			const comparable = worktree.base?.kind === "assigned" || worktree.base?.kind === "commit";
			expect(worktree.baseCounts === null).toBe(!comparable);
		}
		const { created } = actOutNew(sampleRepositories[0]!, { repository: "/work/timber", name: "feat/new", base: null }, "succeeds");
		expect(created?.baseCounts).toEqual(counted(0, 0));
	});
});
