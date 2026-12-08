import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createReviewsSeen } from "../src/bun/reviews-seen";
import { createSettingsHolder } from "../src/bun/settings";
import type { Repository, ReviewRound, Worktree } from "../src/shared/model";
import { parseSettings, serializeSettings } from "../src/shared/settings";

const one = { path: "/work/app", commonDir: "/work/app/.git" };

function worktree(branch: string, review: ReviewRound | null): Worktree {
	return {
		id: `id-${branch}`, path: `/work/app-${branch}`, canonicalPath: null, branch, head: "a".repeat(40), primary: false, detached: false, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null, review,
	};
}

const listed = (...worktrees: Worktree[]): Repository => ({ path: one.path, name: "app", available: true, failure: null, setup: "none", fallbackBase: null, worktrees });

describe("the seen review rounds part of the settings file", () => {
	test("round-trips, and is left out when there are none", () => {
		const settings = { repositories: [one], reviewsSeen: { [one.path]: { main: 3 } } };
		expect(parseSettings(serializeSettings(settings))).toEqual(settings);
		expect(serializeSettings({ repositories: [one], reviewsSeen: {} })).not.toContain("reviewsSeen");
	});

	test("a damaged part is dropped and never costs the repository list", () => {
		for (const reviewsSeen of [null, "x", [], { [one.path]: { main: "3" } }]) {
			expect(parseSettings(JSON.stringify({ version: 1, repositories: [one], reviewsSeen }))).toEqual({ repositories: [one] });
		}
	});
});

describe("createReviewsSeen", () => {
	let root: string;
	let file: string;
	beforeEach(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-reviews-seen-")));
		file = join(root, "settings.json");
	});
	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("marks a round until it is seen, keeps what was seen across a restart, and never lowers it", async () => {
		const settings = createSettingsHolder(file);
		await settings.save({ repositories: [one] });
		const seen = createReviewsSeen(settings, {});
		const read = listed(worktree("feature", { round: 2, by: "alice" }));
		expect(seen.mark(read).worktrees[0]!.newReview).toEqual({ round: 2, by: "alice" });

		expect(seen.see(one.path, "feature", 2)).toBe(true);
		expect(seen.see(one.path, "feature", 2)).toBe(false);
		expect(seen.see(one.path, "feature", 1)).toBe(false);
		expect(seen.mark(read).worktrees[0]!.newReview).toBeUndefined();
		await settings.inTurn(async () => {});
		expect(JSON.parse(readFileSync(file, "utf8")).reviewsSeen).toEqual({ [one.path]: { feature: 2 } });

		// After a restart, from what was saved.
		const again = createReviewsSeen(createSettingsHolder(file), (await createSettingsHolder(file).current()).reviewsSeen ?? {});
		expect(again.mark(read).worktrees[0]!.newReview).toBeUndefined();
		expect(again.mark(listed(worktree("feature", { round: 3, by: "bob" }))).worktrees[0]!.newReview).toEqual({ round: 3, by: "bob" });
	});

	test("forgets a branch whose review went, and a repository that left the list, in the file too", async () => {
		const settings = createSettingsHolder(file);
		await settings.save({ repositories: [one] });
		const seen = createReviewsSeen(settings, { [one.path]: { feature: 2, other: 1 } });
		seen.mark(listed(worktree("feature", null)));
		await settings.inTurn(async () => {});
		expect(JSON.parse(readFileSync(file, "utf8")).reviewsSeen).toEqual({ [one.path]: { other: 1 } });
		seen.remove(one.path);
		await settings.inTurn(async () => {});
		expect(JSON.parse(readFileSync(file, "utf8")).reviewsSeen).toBeUndefined();
	});

	test("refuses a round that cannot be one", () => {
		const seen = createReviewsSeen(createSettingsHolder(file), {});
		expect(seen.see(one.path, "feature", 0)).toBe(false);
		expect(seen.see(one.path, "feature", 1.5)).toBe(false);
		expect(seen.see("", "feature", 1)).toBe(false);
		expect(seen.see(one.path, "", 1)).toBe(false);
		expect(seen.see("__proto__", "feature", 1)).toBe(false);
		expect(seen.see(one.path, "constructor", 1)).toBe(true);
		expect(Object.getPrototypeOf({})).toBe(Object.prototype);
	});

	test("a save that fails is a warning without branch names", async () => {
		const warnings: string[] = [];
		const settings = createSettingsHolder(join(root, "missing", "\0", "settings.json"), () => {});
		const seen = createReviewsSeen(settings, {}, message => warnings.push(message));
		seen.see(one.path, "secret-branch", 1);
		await settings.inTurn(async () => {});
		expect(warnings.length).toBe(1);
		expect(warnings[0]).toContain("review rounds");
		expect(warnings[0]).not.toContain("secret-branch");
	});
});
