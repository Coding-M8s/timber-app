// Whole landings on real repositories (issue 1537): what lands, what is set aside, and that the original branches
// are never written. The installed Timber makes each landing worktree.
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { MergeFile } from "../src/shared/landing";
import { LINES, type World, harness, landedLog, makeWorld } from "./support/landing";
import { windows } from "./support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, realTimber } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const worlds: World[] = [];
const world = () => {
	const made = makeWorld();
	worlds.push(made);
	return made;
};
afterEach(() => worlds.splice(0).forEach(made => made.remove()));

/** Line `index` of the shared file replaced. */
const changed = (index: number, text: string) => ({ "shared.txt": LINES.replace(`line ${index}\n`, `${text}\n`) });
const objects = (repository: string) => readdirSync(join(repository, ".git", "objects"), { recursive: true }).map(String).sort();
// Without the objects' times: Git marks an object it would have written again as fresh, also in an alternate.
const unchanged = (repository: string) => fingerprint(repository).split("\n").filter(line => !line.includes("/.git/objects/")).join("\n");
/** The files of a folder and what Git says is not committed there, without the refs other folders share. */
const folderState = (folder: string) => [...fingerprint(folder).split("\n").filter(line => line.startsWith(folder)), git(folder, "status", "--porcelain")].join("\n");

describe.skipIf(realTimber === null || windows)("a landing", () => {
	test("plans 20 branches without changing anything, lands those that merge, and leaves them as they were", async () => {
		const made = world();
		const names = Array.from({ length: 20 }, (_, index) => `feat/${index}`);
		for (const [index, name] of names.entries()) made.branch(name, index < 3 ? changed(5, `from ${name}`) : { [`file-${index}.txt`]: `${index}\n` });
		const before = { print: unchanged(made.repository), objects: objects(made.repository) };
		const { landings, start, finished } = harness(made);
		const answer = await landings.plan({ repository: made.repository, branches: names });
		expect({ print: unchanged(made.repository), objects: objects(made.repository) }).toEqual(before);
		if (answer.outcome !== "planned") throw new Error(answer.message);
		expect(answer.plan.conflicts.map(conflict => `${conflict.branch}+${conflict.with} ${conflict.files}`)).toEqual(["feat/1+feat/0 shared.txt", "feat/2+feat/0 shared.txt", "feat/2+feat/1 shared.txt"]);
		expect(answer.plan.order).toEqual(names);
		expect(answer.plan.main.ref).toBe("refs/remotes/origin/main");
		expect(answer.plan.command).toContain(`timber new --base refs/remotes/origin/main --no-setup`);

		const originals = made.originals();
		await start(names, "test -f file-3.txt");
		const landing = await finished();
		expect(landing).toMatchObject({ phase: "ready", output: null });
		expect(landing.landed).toHaveLength(18);
		expect(landing.setAside.map(entry => `${entry.branch} ${entry.reason.kind}`)).toEqual(["feat/1 refused", "feat/2 refused"]);
		expect(git(landing.worktree!, "rev-parse", "HEAD").trim()).toBe(landing.commit!);
		expect(git(landing.worktree!, "rev-list", "--count", `${landing.main.commit}..HEAD`).trim()).toBe("18");
		expect(made.originals()).toBe(originals);
	});

	test("names both branches of a pair that merges cleanly and fails together", async () => {
		const made = world();
		made.branch("one", { "one.flag": "x\n" });
		made.branch("between", { "between.txt": "x\n" });
		made.branch("two", { "two.flag": "x\n" });
		made.branch("broken", { "broken.flag": "x\n" });
		const originals = made.originals();
		const { start, finished } = harness(made);
		await start(["one", "between", "two", "broken"], "[ ! -f broken.flag ] && { [ ! -f one.flag ] || [ ! -f two.flag ]; }");
		const landing = await finished();
		expect(landing.phase).toBe("ready");
		expect(landing.setAside).toEqual([
			{ branch: "two", reason: { kind: "breaks-together", with: ["one"] } },
			{ branch: "broken", reason: { kind: "breaks-alone" } },
		]);
		expect(landing.landed.map(entry => entry.branch)).toEqual(["one", "between"]);
		expect(existsSync(join(landing.worktree!, "two.flag"))).toBe(false);
		expect(made.originals()).toBe(originals);
	});

	test("blames nobody for a failure that happens once", async () => {
		const made = world();
		made.branch("one", { "one.txt": "x\n" });
		const counter = join(made.root, "failed-once");
		const { start, finished } = harness(made);
		await start(["one"], `[ -f '${counter}' ] || { touch '${counter}'; exit 1; }`);
		const landing = await finished();
		expect(landing).toMatchObject({ phase: "ready", setAside: [], output: null });
		expect(landing.steps.map(step => step.text)).toContain("It passed the second time: the failure was not the branches'.");
	});

	test("blames nobody when main itself fails the check", async () => {
		const made = world();
		made.branch("one", { "one.txt": "x\n" });
		const { start, finished } = harness(made);
		await start(["one"], "echo nothing works; exit 1");
		const landing = await finished();
		expect(landing).toMatchObject({ phase: "failed", setAside: [], commit: null, output: "nothing works\n" });
		expect(landing.message).toContain("main itself");
	});

	test("keeps dependent branches in order, and sets aside those built on a refused one", async () => {
		const made = world();
		made.advanceMain(changed(2, "main's own"));
		git(made.repository, "branch", "old", "HEAD~1");
		made.branch("refused", changed(2, "another"), "old");
		made.branch("on-refused", { "on-refused.txt": "x\n" }, "refused");
		made.branch("first", { "first.txt": "1\n" });
		made.branch("second", { "first.txt": "2\n" }, "first");
		const originals = made.originals();
		const { start, finished } = harness(made);
		const plan = await start(["second", "on-refused", "refused", "first"], "test -f first.txt");
		expect(plan.order.indexOf("first")).toBeLessThan(plan.order.indexOf("second"));
		const landing = await finished();
		expect(landing.landed.map(entry => entry.branch)).toEqual(["first", "second"]);
		expect(landing.setAside).toEqual([
			{ branch: "refused", reason: { kind: "refused", file: "shared.txt", why: expect.any(String) } },
			{ branch: "on-refused", reason: { kind: "needs", branch: "refused" } },
		]);
		expect(readFileSync(join(landing.worktree!, "first.txt"), "utf8")).toBe("2\n");
		expect(made.originals()).toBe(originals);
	});

	test("keeps what main did after a stacked branch merged it, and the branch's author", async () => {
		const made = world();
		const as = (name: string, ...args: string[]) => git(made.repository, "-c", `user.name=${name}`, "-c", `user.email=${name.toLowerCase()}@example.invalid`, ...args);
		const commitAs = (name: string, message: string, files: Record<string, string>) => {
			for (const [file, text] of Object.entries(files)) writeFileSync(join(made.repository, file), text);
			git(made.repository, "add", "-A");
			as(name, "commit", "--quiet", "-m", message);
		};
		made.branch("below", { "below.txt": "x\n" });
		commitAs("Mel", "Main changes line 5", changed(5, "main's own"));
		commitAs("Mel", "Main adds a file", { "main.txt": "x\n" });
		git(made.repository, "checkout", "--quiet", "-b", "stacked", "below");
		as("Ann", "merge", "--quiet", "--no-edit", "main");
		commitAs("Ann", "Ann's own change", { "stacked.txt": "x\n" });
		git(made.repository, "checkout", "--quiet", "main");
		made.advanceMain({ "shared.txt": LINES });
		const { start, finished } = harness(made);
		await start(["stacked", "below"], "true");
		const landing = await finished();
		expect(landing).toMatchObject({ phase: "ready", setAside: [] });
		expect(landing.landed.map(entry => entry.branch)).toEqual(["below", "stacked"]);
		expect(readFileSync(join(landing.worktree!, "shared.txt"), "utf8")).toBe(LINES);
		expect(existsSync(join(landing.worktree!, "stacked.txt"))).toBe(true);
		expect(landedLog(landing)).toEqual(["Ann's own change|Ann", "Change on below|Timber Test"]);
		expect(git(landing.worktree!, "log", "-1", "--format=%B").trim()).toBe("Ann's own change");
	});

	test("lands a stacked branch when main changed the same line again after the merge", async () => {
		const made = world();
		made.branch("below", { "below.txt": "x\n" });
		made.advanceMain(changed(5, "main once"));
		git(made.repository, "checkout", "--quiet", "-b", "stacked", "below");
		git(made.repository, "merge", "--quiet", "--no-edit", "main");
		git(made.repository, "checkout", "--quiet", "main");
		made.branch("stacked", { "stacked.txt": "x\n" });
		made.advanceMain(changed(5, "main twice"));
		const { start, finished } = harness(made);
		await start(["below", "stacked"], "true");
		const landing = await finished();
		expect(landing).toMatchObject({ phase: "ready", setAside: [] });
		expect(readFileSync(join(landing.worktree!, "shared.txt"), "utf8")).toContain("main twice\n");
	});

	test("tries a refused branch again, with those built on it, once the one it met is set aside", async () => {
		const made = world();
		made.branch("bad", { ...changed(3, "bad"), "bad.flag": "x\n" });
		// With one built on it too, landing it first costs no more than landing the others first.
		made.branch("on-bad", { "on-bad.txt": "x\n" }, "bad");
		made.branch("good", changed(3, "good"));
		made.branch("on-good", { "on-good.txt": "x\n" }, "good");
		const { start, finished } = harness(made);
		await start(["bad", "on-bad", "good", "on-good"], "[ ! -f bad.flag ]");
		const landing = await finished();
		expect(landing.phase).toBe("ready");
		expect(landing.setAside).toEqual([{ branch: "bad", reason: { kind: "breaks-alone" } }, { branch: "on-bad", reason: { kind: "needs", branch: "bad" } }]);
		expect(landing.landed.map(entry => entry.branch)).toEqual(["good", "on-good"]);
		const said = landing.steps.map(step => step.text);
		expect(said).toContain("good lands after all");
		expect(said.filter(text => text.startsWith("Set aside good"))).toHaveLength(1);
	});

	test("lands a branch whose change was in one that is set aside later, and does not blame the one built on it", async () => {
		const made = world();
		made.branch("bad", { "same.txt": "x\n", "bad.flag": "x\n" });
		made.branch("same", { "same.txt": "x\n" });
		made.branch("on-same", { "on-same.txt": "x\n" }, "same");
		const { start, finished } = harness(made);
		// What is built on `same` fails without it, and must not be blamed for that.
		await start(["bad", "same", "on-same"], "[ ! -f bad.flag ] && { [ ! -f on-same.txt ] || [ -f same.txt ]; }");
		const landing = await finished();
		expect(landing.phase).toBe("ready");
		expect(landing.setAside).toEqual([{ branch: "bad", reason: { kind: "breaks-alone" } }]);
		expect(landing.landed.map(entry => entry.branch)).toEqual(["same", "on-same"]);
	});

	test("merges a conflicted file with the merge it was given, and records its rules", async () => {
		const made = world();
		made.branch("one", changed(3, "one"));
		git(made.repository, "-c", "user.name=Ann", "checkout", "--quiet", "-b", "two", "main");
		writeFileSync(join(made.repository, "shared.txt"), LINES.replace("line 3\n", "two\n"));
		git(made.repository, "commit", "--quiet", "--author=Ann <ann@example.invalid>", "-am", "Two's change");
		git(made.repository, "checkout", "--quiet", "main");
		const merge: MergeFile = ({ ours, theirs }) => ({ ok: true, text: `${ours}${theirs}`, rules: ["both"] });
		const { start, finished } = harness(made, { merge });
		await start(["one", "two"], "grep -q two shared.txt");
		const landing = await finished();
		expect(landing.phase).toBe("ready");
		expect(landing.landed[1]).toMatchObject({ branch: "two", merged: [{ path: "shared.txt", rules: ["both"] }] });
		expect(landedLog(landing)).toEqual(["Two's change|Ann", "Change on one|Timber Test"]);
	});

	test("sets aside binary, rename, and mode conflicts with the file named, and goes on", async () => {
		const made = world();
		made.advanceMain({ "data.bin": "a\0b\n" });
		for (const side of ["one", "two"]) {
			made.branch(`binary-${side}`, { "data.bin": `a\0${side}\n` });
			git(made.repository, "checkout", "--quiet", "-b", `rename-${side}`, "main");
			git(made.repository, "mv", "shared.txt", `${side}.txt`);
			git(made.repository, "commit", "--quiet", "-m", `Rename on ${side}`);
			git(made.repository, "checkout", "--quiet", "-b", `mode-${side}`, "main");
			writeFileSync(join(made.repository, "tool.sh"), `echo ${side}\n`);
			chmodSync(join(made.repository, "tool.sh"), side === "one" ? 0o755 : 0o644);
			git(made.repository, "add", "tool.sh");
			git(made.repository, "commit", "--quiet", "-m", `Tool on ${side}`);
			git(made.repository, "checkout", "--quiet", "main");
		}
		made.branch("fine", { "fine.txt": "x\n" });
		const { start, finished } = harness(made);
		await start(["binary-one", "binary-two", "rename-one", "rename-two", "mode-one", "mode-two", "fine"], "true");
		const landing = await finished();
		expect(landing.phase).toBe("ready");
		expect(landing.landed.map(entry => entry.branch)).toEqual(["binary-one", "rename-one", "mode-one", "fine"]);
		expect(landing.setAside.map(({ branch, reason }) => (reason.kind === "refused" ? `${branch} ${reason.file}: ${reason.why}` : branch))).toEqual([
			"binary-two data.bin: It is not a text file",
			"rename-two shared.txt: Git reports (rename/rename)",
			"mode-two tool.sh: Both sides changed whether it can be run",
		]);
	});

	test("refuses a branch with uncommitted changes and touches nothing in its worktree", async () => {
		const made = world();
		made.branch("busy", { "busy.txt": "x\n" });
		made.branch("fine", { "fine.txt": "x\n" });
		const folder = join(made.root, "busy-worktree");
		git(made.repository, "worktree", "add", "--quiet", folder, "busy");
		writeFileSync(join(folder, "untracked.txt"), "not committed\n");
		const before = folderState(folder);
		const { start, finished } = harness(made);
		await start(["busy", "fine"], "true");
		const landing = await finished();
		expect(landing.setAside).toEqual([{ branch: "busy", reason: { kind: "uncommitted", worktree: folder } }]);
		expect(landing.landed.map(entry => entry.branch)).toEqual(["fine"]);
		expect(folderState(folder)).toBe(before);
	});
});
