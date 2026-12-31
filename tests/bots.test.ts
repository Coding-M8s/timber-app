import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBotCommands } from "../src/bun/bots";
import { createRepositoryTurns } from "../src/bun/repository-turns";
import {
	BOT_APPROVAL_LIMIT, type BotApprovals, type BotEntry, type BotSkips, type BotWorktree, type BotWorktrees, botApproval, botRecordsOf, fillPlaceholders, UNSUPPORTED_ASSIGNEE_MESSAGE, UNSUPPORTED_FIELDS_MESSAGE, UNSUPPORTED_SLACK_TAKE_MESSAGE, isIssueUpdate, issueUpdateArguments, issueUpdateCommand, readBotApprovals, readBotCheck, readBotList, readBotNew,
	readBotTake, readBotVerify, readIssueUpdate, withApprovals, withBotApproval, withBotEnabled, withBotSkip, withBotWorktree, withBotWorktreeDone, withBotWorktreePullRequest, withBotWorktreeStarted, withoutBotSkip,
} from "../src/shared/bots";
import type { CreatePullRequestRequest, CreatePullRequestResult } from "../src/shared/timber-pr";
import { parseSettings, serializeSettings } from "../src/shared/settings";
import { createMockEngine } from "../src/mainview/engine/mock";
import { OLD_TIMBER_SLACK_ERROR } from "../src/mainview/engine/mock-bots";
import { bunStandIn, readyAt } from "./support/timber";
import type { AgentId } from "../src/shared/agent-registry";
import { type AgentSignInKinds, TEAMMATE_ASKED } from "../src/shared/agent-rules";
import { programByName } from "../src/shared/dispatch-offer";

/**
 * Records in tests/fixtures/timber-app-bot. Recorded from Timber's main branch
 * at 7ea937e (2026-11-29), run in a new repository with three bot files and no
 * tracker configured, with `/work/repo` in place of its path: `list.json`,
 * `list-outside.json` (run in a folder that is no repository), `new-created`,
 * `new-exists`, `new-unknown-template`, `check-not-configured`,
 * `verify-no-remote`, `take-stale-digest` (all-zero digests), and
 * `issue-update-not-configured`. The `.stderr` files are what the released
 * Timber 0.2.0 prints for `__app-bot list` and `__app-issue-update`. The
 * others need a tracker or GitHub and were written by hand to the contract
 * ("Bots for app consumers" in Timber's docs/ide-contract.md): `check-found`,
 * `check-none`, `check-notify`, `take-taken`, `take-already-claimed`,
 * `take-failed-released`, `verify-verified`, `verify-mismatch`,
 * `verify-not-merged`, `issue-update-updated`, and `issue-update-failed`.
 * For assigning (issue 633), `issue-update-assignee-bad-id.json` is Timber's
 * main branch at d0a4b64 refusing `--assignee=-bad-` before any request, and
 * `unknown-assignee-option-0.4.0.stderr` what the released 0.4.0 prints for
 * `--assignee=me`; `issue-update-assignee-set` and
 * `issue-update-assignee-unknown` were written by hand to the contract.
 * For priority, sprint, and milestone (issue 634),
 * `issue-update-sprint-bad`, `issue-update-milestone-bad-id`, and
 * `issue-update-priority-not-configured` are the released Timber 0.5.0
 * refusing before any login is read or tracker contacted;
 * `issue-update-fields-set`, `issue-update-priority-unknown`, and
 * `unknown-priority-option-0.4.0.stderr` were written by hand to the
 * contract and to Commander's words in the 0.4.0 fixture above.
 * For Slack (issue 670), `list-features.json` (plain) and
 * `list-answer-bots.json` (`--with-answer-bots`) are Timber's main branch at
 * b18731a (the released 0.5.0) in a new repository with a trigger bot, an
 * issue-mode bot, and an answer bot, and `take-slack-refused.json` the same
 * Timber refusing `take --slack` for the answer bot (all-zero digests).
 * `list.json` above is from before `slack` blocks and `features`.
 * `list-watch-bots.json` (`--with-answer-bots --with-watch-bots`, issue 1553)
 * is Timber's main branch at 971037d (0.5.10 plus watch bots, before their release) in a
 * new repository with a trigger bot, an answer bot, and a watch bot. The
 * unknown-option words for `--with-watch-bots` are the released 0.5.10's.
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-bot", name), "utf8");
const json = (name: string) => JSON.parse(fixture(name)) as Record<string, unknown>;
const text = (value: unknown) => `${JSON.stringify(value)}\n`;

const DIGEST = "244c12a785573aad639059b1576d7cfb5ef68293a034bea57c33bae9396ac0dd";
const WORKFLOW = "00ed78419056f60fa098d4030811babb5c1c348081a66559a58c43cd88f66d75";
const OTHER = "1".repeat(64);
const UPDATE_COMMAND = "timber __app-issue-update -- 12";

/** Every reader, with each fixture it must accept and the outcome it gives, and how it exited. */
const READERS = {
	list: (stdout: string, exitCode: number) => readBotList(stdout, "", exitCode),
	new: (stdout: string, exitCode: number) => readBotNew(stdout, "", exitCode, "planner", "my-planner"),
	check: (stdout: string, exitCode: number, bot = "bug-fixer") => readBotCheck(stdout, "", exitCode, bot),
	take: (stdout: string, exitCode: number) => readBotTake(stdout, "", exitCode, "bug-fixer", "12"),
	verify: (stdout: string, exitCode: number) => readBotVerify(stdout, "", exitCode, "bug-fixer", "main"),
	update: (stdout: string, exitCode: number) => readIssueUpdate(stdout, "", exitCode, UPDATE_COMMAND),
};

/** What a reader answered, in one word, to compare across readers. */
function outcomeOf(answer: unknown): string {
	const fields = answer as Record<string, unknown>;
	if ("state" in fields) return String(fields.state);
	if ("ok" in fields) return fields.ok ? "created" : "failed";
	return String(fields.outcome);
}

const ACCEPTED: [reader: keyof typeof READERS, file: string, exitCode: number, outcome: string, bot?: string][] = [
	["list", "list.json", 0, "listed"],
	["list", "list-outside.json", 1, "failed"],
	["list", "list-features.json", 0, "listed"],
	["list", "list-answer-bots.json", 0, "listed"],
	["new", "new-created.json", 0, "created"],
	["new", "new-exists.json", 1, "failed"],
	["new", "new-unknown-template.json", 1, "failed"],
	["check", "check-found.json", 0, "found"],
	["check", "check-none.json", 0, "none"],
	["check", "check-notify.json", 0, "found", "review-watcher"],
	["check", "check-not-configured.json", 1, "failed"],
	["take", "take-taken.json", 0, "taken"],
	["take", "take-already-claimed.json", 0, "already-claimed"],
	["take", "take-stale-digest.json", 0, "stale-digest"],
	["take", "take-failed-released.json", 1, "failed"],
	["verify", "verify-verified.json", 0, "verified"],
	["verify", "verify-mismatch.json", 0, "mismatch"],
	["verify", "verify-not-merged.json", 0, "not-merged"],
	["verify", "verify-no-remote.json", 1, "failed"],
	["update", "issue-update-updated.json", 0, "updated"],
	["update", "issue-update-failed.json", 1, "failed"],
	["update", "issue-update-not-configured.json", 1, "failed"],
	["update", "issue-update-assignee-set.json", 0, "updated"],
	["update", "issue-update-assignee-unknown.json", 1, "failed"],
	["update", "issue-update-assignee-bad-id.json", 1, "failed"],
	["update", "issue-update-fields-set.json", 0, "updated"],
	["update", "issue-update-priority-unknown.json", 1, "failed"],
	["update", "issue-update-priority-not-configured.json", 1, "failed"],
	["update", "issue-update-sprint-bad.json", 1, "failed"],
	["update", "issue-update-milestone-bad-id.json", 1, "failed"],
];

const read = (reader: keyof typeof READERS, stdout: string, exitCode: number, bot?: string) =>
	reader === "check" ? READERS.check(stdout, exitCode, bot) : READERS[reader](stdout, exitCode);

describe("bot record readers", () => {
	for (const [reader, file, exitCode, outcome, bot] of ACCEPTED) {
		test(`${reader} accepts ${file} as ${outcome}`, () => {
			expect(outcomeOf(read(reader, fixture(file), exitCode, bot))).toBe(outcome);
		});

		test(`${reader} refuses ${file} at another schema version`, () => {
			const answer = read(reader, text({ ...json(file), schemaVersion: 2 }), exitCode, bot) as Record<string, unknown>;
			expect(outcomeOf(answer)).toBe("failed");
			expect(String(answer.message)).toContain("schema version 2");
		});
	}

	test("list reads each valid bot's settings and each invalid one's error", () => {
		const list = readBotList(fixture("list.json"), "", 0);
		if (list.state !== "listed") throw new Error(list.state);
		expect(list.bots.map(bot => [bot.name, bot.error === null])).toEqual([["broken", false], ["bug-fixer", true], ["review-watcher", true]]);
		const bug = list.bots[1]!;
		expect(bug.settings).toMatchObject({ level: "start", trigger: { label: "bot:bug", status: null }, claim: { kind: "label", label: "bot:taken" }, cap: 2, everyMs: 300_000 });
		expect(bug.settings?.events.claimed).toEqual({ status: "In Progress", fields: {}, comment: "Picked up by {bot} on {machine}." });
		expect(bug.settings?.instructions).toBe("You fix small bugs. Reproduce with a failing test first.");
		expect(list.bots[0]).toMatchObject({ settings: null, workflowDigest: "", error: expect.stringContaining("colum") });
	});

	test("a list from before slack blocks says so, and no bot has one", () => {
		const list = readBotList(fixture("list.json"), "", 0);
		if (list.state !== "listed") throw new Error(list.state);
		expect(list.slack).toBe(false);
		expect(list.bots.every(bot => bot.settings === null || bot.settings.slack === null)).toBe(true);
	});

	test("a list with answer bots reads an answer bot with no level or trigger, and each slack block", () => {
		const plain = readBotList(fixture("list-features.json"), "", 0);
		expect(plain).toMatchObject({ state: "listed", slack: true });
		expect(plain.state === "listed" && plain.bots.map(bot => bot.name)).toEqual(["bug-fixer", "slack-triage"]);
		const list = readBotList(fixture("list-answer-bots.json"), "", 0, "timber __app-bot list --with-answer-bots");
		if (list.state !== "listed") throw new Error(list.state);
		expect(list.slack).toBe(true);
		const [bug, helper, triage] = list.bots.map(bot => bot.settings);
		expect(bug?.slack).toBeNull();
		expect(helper).toMatchObject({ level: null, trigger: null, claim: { kind: "none" }, instructions: "Answer questions about this repository. Change nothing." });
		expect(helper?.slack).toEqual({ mode: "answer", app: null, owner: null, channels: null, direct: false, callers: ["U012ABCDE"] });
		expect(triage).toMatchObject({ level: "start", trigger: { label: "bot:slack" } });
		expect(triage?.slack).toEqual({ mode: "issue", app: "A0456KLMN", owner: "U012ABCDE", channels: ["C0123SECD"], direct: true, callers: ["U012ABCDE", "B034FGHIJ"] });
	});

	test("a bot whose level, trigger, and slack mode disagree is unreadable", () => {
		const record = json("list-answer-bots.json");
		const bots = record.bots as { settings: Record<string, unknown> }[];
		const [bug, helper] = bots;
		const withBot = (index: number, settings: Record<string, unknown>) => text({ ...record, bots: bots.map((bot, at) => at === index ? { ...bot, settings: { ...bot.settings, ...settings } } : bot) });
		for (const listed of [
			withBot(1, { level: "start" }),
			withBot(1, { trigger: (bug!.settings).trigger }),
			withBot(0, { level: null, trigger: null }),
			withBot(1, { slack: { ...(helper!.settings.slack as object), mode: "chat" } }),
			withBot(1, { slack: { ...(helper!.settings.slack as object), callers: "U012ABCDE" } }),
			text({ ...record, features: "slack" }),
		]) {
			expect(readBotList(listed, "", 0)).toMatchObject({ state: "failed", message: expect.stringContaining("did not answer with a record this app can read") });
		}
	});

	test("take reads Timber refusing --slack for a bot not in issue mode", () => {
		expect(readBotTake(fixture("take-slack-refused.json"), "", 1, "slack-helper", "12")).toMatchObject({ outcome: "failed", reason: "failed", message: expect.stringContaining("take --slack needs a bot with slack mode issue") });
	});

	test("check, take, verify, and update read the parts that matter", () => {
		const check = READERS.check(fixture("check-found.json"), 0);
		expect(check).toMatchObject({ candidates: [{ key: "14" }, { key: "12" }], skipped: [{ key: "13", reason: "claimed" }, { key: "11", reason: "skip-list" }], truncated: false });
		expect(READERS.check(fixture("check-not-configured.json"), 1)).toMatchObject({ outcome: "failed", reason: "not-configured" });
		expect(READERS.take(fixture("take-taken.json"), 0)).toMatchObject({
			worktree: { path: "/work/repo-worktrees/12-wrong-total", branch: "12-wrong-total" }, setupSkipped: true,
			update: { outcome: "updated", status: { outcome: "moved", name: "In Progress" }, labels: { added: ["bot:taken"] } },
		});
		expect(READERS.take(fixture("take-failed-released.json"), 1)).toMatchObject({ outcome: "failed", reason: "failed", released: true, worktree: null });
		expect(READERS.verify(fixture("verify-mismatch.json"), 0)).toMatchObject({ mismatched: [{ path: "src/a.ts", expected: "content" }, { path: "src/old.ts", expected: "deleted" }] });
		expect(READERS.update(fixture("issue-update-failed.json"), 1)).toMatchObject({ outcome: "failed", reason: "offline", detail: { status: { outcome: "moved" }, comment: "not-attempted" } });
	});

	test("an update reads its assignee part, and one from a Timber without it was not asked to assign", () => {
		expect(READERS.update(fixture("issue-update-assignee-set.json"), 0)).toMatchObject({ outcome: "updated", assignee: { outcome: "set", id: "jo-park" } });
		expect(READERS.update(fixture("issue-update-assignee-unknown.json"), 1)).toMatchObject({ outcome: "failed", reason: "failed", detail: { assignee: { outcome: "unknown-person", id: "5b10ac8d82e05b22cc7d4ef5" } } });
		expect(READERS.update(fixture("issue-update-assignee-bad-id.json"), 1)).toMatchObject({ outcome: "failed", detail: { assignee: { outcome: "not-attempted", id: null } } });
		expect(READERS.update(fixture("issue-update-updated.json"), 0)).toMatchObject({ outcome: "updated", assignee: { outcome: "not-asked", id: null } });
		const record = json("issue-update-assignee-set.json");
		expect(READERS.update(text({ ...record, assignee: { outcome: "taken", id: null } }), 0)).toMatchObject({ outcome: "failed", reason: "unreadable" });
		expect(READERS.update(text({ ...record, assignee: { outcome: "set", id: 7 } }), 0)).toMatchObject({ outcome: "failed", reason: "unreadable" });
	});

	test("an update reads its priority, sprint, and milestone parts, and one from a Timber without them was not asked", () => {
		expect(READERS.update(fixture("issue-update-fields-set.json"), 0)).toMatchObject({
			outcome: "updated", priority: { outcome: "set", name: "High" }, sprint: { outcome: "set", name: "ENG Sprint 14" }, milestone: { outcome: "set", id: "10042", name: "v1.2" },
		});
		expect(READERS.update(fixture("issue-update-priority-unknown.json"), 1)).toMatchObject({ outcome: "failed", reason: "failed", detail: { priority: { outcome: "unknown-priority", name: "Blocker" } } });
		expect(READERS.update(fixture("issue-update-priority-not-configured.json"), 1)).toMatchObject({ outcome: "failed", reason: "not-configured", detail: { priority: { outcome: "not-attempted", name: "High" } } });
		expect(READERS.update(fixture("issue-update-sprint-bad.json"), 1)).toMatchObject({ outcome: "failed", detail: { sprint: { outcome: "not-attempted", name: null } } });
		expect(READERS.update(fixture("issue-update-milestone-bad-id.json"), 1)).toMatchObject({ outcome: "failed", detail: { milestone: { outcome: "not-attempted", id: null, name: null } } });
		const older = json("issue-update-updated.json");
		const { priority: _p, sprint: _s, milestone: _m, ...withoutParts } = older;
		expect(READERS.update(text(withoutParts), 0)).toMatchObject({ outcome: "updated", priority: { outcome: "not-asked", name: null }, sprint: { outcome: "not-asked", name: null }, milestone: { outcome: "not-asked", id: null, name: null } });
		const record = json("issue-update-fields-set.json");
		expect(READERS.update(text({ ...record, priority: { outcome: "picked", name: "High" } }), 0)).toMatchObject({ outcome: "failed", reason: "unreadable" });
		expect(READERS.update(text({ ...record, sprint: { outcome: "set", name: 14 } }), 0)).toMatchObject({ outcome: "failed", reason: "unreadable" });
		expect(READERS.update(text({ ...record, milestone: { outcome: "set", id: "10042" } }), 0)).toMatchObject({ outcome: "failed", reason: "unreadable" });
	});

	test("a Timber without --priority, --sprint, and --milestone, such as 0.4.0, says what it needs", () => {
		const answer = readIssueUpdate("", fixture("unknown-priority-option-0.4.0.stderr"), 1, "timber __app-issue-update --priority=High -- 12");
		expect(answer).toEqual({ outcome: "failed", reason: "unsupported", message: UNSUPPORTED_FIELDS_MESSAGE, detail: null });
		for (const option of ["--sprint=current", "--milestone=3"]) {
			expect(readIssueUpdate("", `error: unknown option '${option}'\n`, 1, `timber __app-issue-update ${option} -- 12`)).toMatchObject({ reason: "unsupported", message: UNSUPPORTED_FIELDS_MESSAGE });
		}
	});

	test("a Timber without --assignee, such as 0.4.0, cannot assign, and says what it needs", () => {
		const answer = readIssueUpdate("", fixture("unknown-assignee-option-0.4.0.stderr"), 1, "timber __app-issue-update --assignee=me -- 12");
		expect(answer).toEqual({ outcome: "failed", reason: "unsupported", message: UNSUPPORTED_ASSIGNEE_MESSAGE, detail: null });
	});

	const DISAGREEING: [what: string, reader: keyof typeof READERS, record: Record<string, unknown>, exitCode: number, bot?: string][] = [
		["a list that failed with exit 0", "list", json("list-outside.json"), 0],
		["a list that says found with a diagnostic", "list", { ...json("list.json"), diagnostic: "broken" }, 0],
		["a list entry with settings and an error", "list", { ...json("list.json"), bots: [{ ...(json("list.json").bots as object[])[1], error: "both" }] }, 0],
		["a new bot created without a path", "new", { ...json("new-created.json"), path: null }, 0],
		["a check found with no issues", "check", { ...json("check-none.json"), outcome: "found" }, 0],
		["a check none with candidates", "check", { ...json("check-found.json"), outcome: "none" }, 0],
		["a check failed with no reason", "check", { ...json("check-not-configured.json"), reason: null }, 1],
		["a check about another bot", "check", json("check-found.json"), 0, "review-watcher"],
		["a take taken without a worktree", "take", { ...json("take-taken.json"), worktree: null }, 0],
		["a take already claimed with a worktree", "take", { ...json("take-already-claimed.json"), worktree: { path: "/work/x", branch: "x" } }, 0],
		["a take already claimed with a released claim", "take", { ...json("take-already-claimed.json"), released: true }, 0],
		["a take that failed with exit 0", "take", json("take-failed-released.json"), 0],
		["a stale take without a reason", "take", { ...json("take-stale-digest.json"), diagnostic: null }, 0],
		["a verify mismatch with no paths", "verify", { ...json("verify-mismatch.json"), mismatched: [] }, 0],
		["a verify verified without a merge commit", "verify", { ...json("verify-verified.json"), pullRequest: { number: 40, url: "https://github.com/example/repo/pull/40", mergeCommit: null } }, 0],
		["a verify not merged with a merge commit", "verify", { ...json("verify-verified.json"), outcome: "not-merged" }, 0],
		["an update updated with exit 1", "update", json("issue-update-updated.json"), 1],
		["an update failed with no reason", "update", { ...json("issue-update-failed.json"), reason: null }, 1],
	];

	for (const [what, reader, record, exitCode, bot] of DISAGREEING) {
		test(`refuses ${what}`, () => {
			const answer = read(reader, text(record), exitCode, bot) as Record<string, unknown>;
			expect(outcomeOf(answer)).toBe("failed");
			expect(String(answer.message)).toContain("did not answer with a record this app can read");
		});
	}

	test("a take's nested update at another schema version makes the take unreadable", () => {
		const taken = json("take-taken.json");
		const answer = READERS.take(text({ ...taken, update: { ...(taken.update as object), schemaVersion: 2 } }), 0);
		expect(answer).toMatchObject({ outcome: "failed", reason: "unreadable" });
	});

	test("an issue link that is not a web address is refused", () => {
		const found = json("check-found.json");
		const candidates = found.candidates as { url: string }[];
		const answer = READERS.check(text({ ...found, candidates: [{ ...candidates[0], url: "javascript:alert(1)" }] }), 0);
		expect(answer).toMatchObject({ outcome: "failed", reason: "unreadable" });
	});

	test("the released Timber 0.2.0 has no bots for apps", () => {
		expect(readBotList("", fixture("unknown-command-0.2.0.stderr"), 1)).toEqual({ state: "unsupported" });
		expect(readIssueUpdate("", fixture("unknown-issue-update-0.2.0.stderr"), 1, UPDATE_COMMAND)).toMatchObject({ outcome: "failed", reason: "unsupported" });
		expect(readBotTake("", "error: unknown option '--digest=abc'\n", 1, "bug-fixer", "12")).toMatchObject({ outcome: "failed", reason: "unsupported" });
	});
});

describe("fillPlaceholders", () => {
	const values = { bot: "bug-fixer", issueKey: "ENG-12", branch: "eng-12-fix", prUrl: "https://github.com/example/repo/pull/40", machine: "desk" };

	test("fills the bot, the machine, and the pull request", () => {
		expect(fillPlaceholders("{bot} on {machine}: {pr.url}", values)).toBe("bug-fixer on desk: https://github.com/example/repo/pull/40");
	});

	test("a placeholder with no value, or one Timber does not know, becomes empty", () => {
		expect(fillPlaceholders("PR {pr.url} for {issue.key} on {worktree.branch} {foo}", { ...values, prUrl: null, branch: null })).toBe("PR  for ENG-12 on  ");
	});

	test("fills in one pass: a value holding a placeholder stays as it is, and lone braces are plain text", () => {
		expect(fillPlaceholders("{bot} { } {\n}", { ...values, bot: "{machine}" })).toBe("{machine}  {\n}");
	});
});

describe("bot approvals", () => {
	const repo = "/work/repo";
	const approved = withBotEnabled(withBotApproval({}, repo, "bug-fixer", { digest: DIGEST, workflowDigest: WORKFLOW }), repo, "bug-fixer", true);

	test("an approval stops matching when the workflow digest changes, as it does when the workflow agent's arguments change", () => {
		expect(botApproval(approved, repo, "bug-fixer", DIGEST, WORKFLOW)).toBe("approved");
		// Timber's workflowDigest covers the fallback agent's command and arguments: another digest is another agent.
		expect(botApproval(approved, repo, "bug-fixer", DIGEST, OTHER)).toBe("needs-approval");
		expect(botApproval(approved, repo, "bug-fixer", OTHER, WORKFLOW)).toBe("needs-approval");
		expect(botApproval(approved, "/work/other", "bug-fixer", DIGEST, WORKFLOW)).toBe("needs-approval");
		expect(botApproval(approved, repo, "bug-fixer", DIGEST, "")).toBe("cannot-approve");
	});

	test("on and the approval change apart, and a bot neither on nor approved is dropped", () => {
		const off = withBotEnabled(approved, repo, "bug-fixer", false);
		expect(off[repo]).toEqual([{ bot: "bug-fixer", on: false, approved: { digest: DIGEST, workflowDigest: WORKFLOW } }]);
		expect(withBotEnabled({}, repo, "x", false)).toEqual({});
		expect(withBotEnabled({}, repo, "x", true)[repo]).toEqual([{ bot: "x", on: true, approved: null }]);
	});

	test("keeps at most the limit per repository, the most recently changed last", () => {
		let approvals: BotApprovals = {};
		for (let index = 0; index <= BOT_APPROVAL_LIMIT; index += 1) approvals = withBotEnabled(approvals, repo, `bot-${index}`, true);
		expect(approvals[repo]).toHaveLength(BOT_APPROVAL_LIMIT);
		expect(approvals[repo]![0]!.bot).toBe("bot-1");
		approvals = withBotApproval(approvals, repo, "bot-1", { digest: DIGEST, workflowDigest: WORKFLOW });
		expect(approvals[repo]!.at(-1)!.bot).toBe("bot-1");
	});

	test("list entries carry whether they are approved and on", () => {
		const list = readBotList(fixture("list.json"), "", 0) as { bots: BotEntry[] };
		expect(withApprovals(list.bots, approved, repo).map(bot => [bot.name, bot.approval, bot.on])).toEqual([
			["broken", "cannot-approve", false], ["bug-fixer", "approved", true], ["review-watcher", "needs-approval", false],
		]);
	});

	test("are kept in the settings file, and what cannot be read is dropped on its own", () => {
		const saved = parseSettings(serializeSettings({ repositories: [], botApprovals: approved }));
		expect(saved?.botApprovals).toEqual(approved);
		expect(readBotApprovals({
			[repo]: [
				{ bot: "a", on: true, approved: { digest: "short", workflowDigest: WORKFLOW } },
				{ bot: "b", on: "yes", approved: null },
				{ bot: "c", on: false, approved: null },
				{ bot: "d", on: true, approved: null },
			],
			"": [{ bot: "e", on: true, approved: null }],
		})).toEqual({ [repo]: [{ bot: "d", on: true, approved: null }] });
		expect(parseSettings(serializeSettings({ repositories: [] }))?.botApprovals).toBeUndefined();
	});
});

describe("issue update arguments", () => {
	const update = { tracker: "jira" as const, status: "Done", close: true, addLabels: ["-a"], removeLabels: ["bot:taken"], fields: { Changes: "--x=1", Reviewer: "me" }, comment: "-- done" };

	test("join every value to its option and put the key after --, so nothing reads as an option", () => {
		expect(issueUpdateArguments("-12", update)).toEqual([
			"__app-issue-update", "--tracker=jira", "--status=Done", "--close", "--add-label=-a", "--remove-label=bot:taken",
			"--field=Changes=--x=1", "--field=Reviewer=me", "--comment=-- done", "--", "-12",
		]);
	});

	test("priority, sprint, and milestone are passed and shown after the assignee, as Timber writes them", () => {
		expect(issueUpdateArguments("ENG-4", { tracker: "jira", priority: "No priority", sprint: "current", milestone: "10042" }))
			.toEqual(["__app-issue-update", "--tracker=jira", "--priority=No priority", "--sprint=current", "--milestone=10042", "--", "ENG-4"]);
		expect(issueUpdateCommand("12", { tracker: "github", assignee: "me", milestone: "none" })).toBe("timber __app-issue-update --tracker=github --assignee=me --milestone=none -- 12");
		expect(issueUpdateCommand("12", { tracker: "github", addLabels: ["ui"], removeLabels: ["bug"] })).toBe("timber __app-issue-update --tracker=github --add-label=ui --remove-label=bug -- 12");
		expect(isIssueUpdate({ priority: "High", sprint: "none", milestone: "3" })).toBe(true);
		expect(isIssueUpdate({ sprint: "later" })).toBe(false);
		expect(isIssueUpdate({ priority: "" })).toBe(false);
		expect(isIssueUpdate({ milestone: 3 })).toBe(false);
		expect(isIssueUpdate({ priority: "a\0b" })).toBe(false);
	});

	test("an assignee is passed and shown as given: me, none, or a person's ID", () => {
		expect(issueUpdateArguments("12", { tracker: "github", assignee: "-jo" })).toEqual(["__app-issue-update", "--tracker=github", "--assignee=-jo", "--", "12"]);
		expect(issueUpdateCommand("ENG-4", { tracker: "jira", assignee: "none" })).toBe("timber __app-issue-update --tracker=jira --assignee=none -- ENG-4");
		expect(isIssueUpdate({ assignee: "me" })).toBe(true);
		expect(isIssueUpdate({ assignee: "" })).toBe(false);
		expect(isIssueUpdate({ assignee: null })).toBe(false);
		expect(isIssueUpdate({ assignee: "a\0b" })).toBe(false);
	});

	test("the command shown leaves out comment and field values", () => {
		const shown = issueUpdateCommand("12", update);
		expect(shown).toBe("timber __app-issue-update --tracker=jira --status=Done --close --add-label=-a --remove-label=bot:taken --field=Changes=<value> --field=Reviewer=<value> --comment=<comment> -- 12");
		expect(shown).not.toContain("done");
	});
});

describe("BotCommands, with a stand-in Timber", () => {
	let root: string;
	let folder: string;

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-bots-")));
		folder = join(root, "my repo");
		mkdirSync(folder);
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	/** Prints the planned record for the action, after an optional wait, and notes every run. */
	const STAND_IN = `
const { appendFileSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const plan = JSON.parse(readFileSync(join(folder, "plan.json"), "utf8"));
const given = process.argv.slice(2);
appendFileSync(join(folder, "runs.jsonl"), JSON.stringify({ arguments: given, cwd: process.cwd() }) + "\\n");
const step = plan[given[0] === "__app-issue-update" ? "update" : given.includes("--with-watch-bots") && plan.watchList ? "watchList" : given.includes("--with-answer-bots") && plan.answerList ? "answerList" : given[1]];
const finish = () => {
	if (step.stdout) writeFileSync(1, step.stdout);
	if (step.stderr) writeFileSync(2, step.stderr);
	process.exit(step.exitCode ?? 0);
};
if (step.waitMs) setTimeout(finish, step.waitMs); else finish();
`;

	interface Step { stdout?: string; stderr?: string; exitCode?: number; waitMs?: number }
	let made = 0;
	function standIn(plan: Partial<Record<"list" | "watchList" | "answerList" | "check" | "take" | "verify" | "new" | "update", Step>>) {
		const here = join(root, `timber-${made += 1}`);
		mkdirSync(here);
		writeFileSync(join(here, "plan.json"), JSON.stringify(plan));
		const path = bunStandIn(here, STAND_IN);
		const log = join(here, "runs.jsonl");
		return { path, runs: () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line) as { arguments: string[]; cwd: string }) : [] };
	}

	function commandsWith(path: string, saved: BotApprovals = {}, change: Partial<Parameters<typeof createBotCommands>[0]> = {}) {
		let approvals = saved;
		const commands = createBotCommands({
			// What holds a bot back from starting an agent by itself: nothing, unless a test says otherwise.
			programOf: programByName,
			agentRules: async () => ({ agentFollowUpsOff: [], agentSignInKinds: {} }),
			askedByTeammate: async () => false,
			timber: async () => readyAt("0.2.1")(path),
			isListed: async repository => repository === folder,
			approvals: async () => approvals,
			approve: async (repository, bot, digests) => void (approvals = withBotApproval(approvals, repository, bot, digests)),
			setEnabled: async (repository, bot, on, whyNot) => {
				const refused = whyNot?.() ?? null;
				if (refused === null) approvals = withBotEnabled(approvals, repository, bot, on);
				return refused;
			},
			...change,
		});
		return { commands, approvals: () => approvals };
	}

	const approvedHere = () => withBotEnabled(withBotApproval({}, folder, "bug-fixer", { digest: DIGEST, workflowDigest: WORKFLOW }), folder, "bug-fixer", true);

	test("list runs timber __app-bot list in the repository and adds the approvals", async () => {
		const timber = standIn({ list: { stdout: fixture("list.json") } });
		const { commands } = commandsWith(timber.path, approvedHere());
		const list = await commands.list(folder);
		if (list.state !== "listed") throw new Error(list.state);
		expect(list.bots.map(bot => [bot.name, bot.approval, bot.on])).toEqual([["broken", "cannot-approve", false], ["bug-fixer", "approved", true], ["review-watcher", "needs-approval", false]]);
		expect(timber.runs()).toEqual([{ arguments: ["__app-bot", "list", "--with-answer-bots", "--with-watch-bots"], cwd: folder }]);
	});

	test("list asks for watch bots, and reads one as Timber lists it", async () => {
		const timber = standIn({ watchList: { stdout: fixture("list-watch-bots.json") } });
		const list = await commandsWith(timber.path).commands.list(folder);
		if (list.state !== "listed") throw new Error(list.state);
		const watcher = list.bots.find(bot => bot.name === "vulnerability-watch")!;
		expect(watcher.error).toBeNull();
		expect(watcher.settings).toMatchObject({
			level: null, trigger: null, slack: { mode: "watch", channels: ["C0123SECRT"], direct: false, callers: [] },
			watch: {
				timezone: "America/New_York", files: [".timber/watch/vulnerabilities.ts"],
				jobs: {
					"early-warning": { cron: "*/15 8-19 * * 1-5", agent: false, post: ["channel", "owner"], run: ["bun", ".timber/watch/vulnerabilities.ts", "early-warning"] },
					hourly: { agent: true, post: ["owner"] },
				},
			},
		});
		expect(timber.runs().map(run => run.arguments)).toEqual([["__app-bot", "list", "--with-answer-bots", "--with-watch-bots"]]);

		const older = standIn({ watchList: { stderr: "error: unknown option '--with-watch-bots'\n", exitCode: 1 }, answerList: { stdout: fixture("list-answer-bots.json") } });
		const without = await commandsWith(older.path).commands.list(folder);
		expect(without.state === "listed" && without.bots.map(bot => bot.name)).toEqual(["bug-fixer", "slack-helper", "slack-triage"]);
		expect(older.runs().map(run => run.arguments)).toEqual([["__app-bot", "list", "--with-answer-bots", "--with-watch-bots"], ["__app-bot", "list", "--with-answer-bots"]]);
	});

	test("list asks for answer bots, and a Timber older than the flag lists again without it", async () => {
		const timber = standIn({ answerList: { stdout: fixture("list-answer-bots.json") } });
		const list = await commandsWith(timber.path).commands.list(folder);
		expect(list).toMatchObject({ state: "listed", slack: true });
		expect(list.state === "listed" && list.bots.map(bot => bot.name)).toEqual(["bug-fixer", "slack-helper", "slack-triage"]);
		expect(timber.runs().map(run => run.arguments)).toEqual([["__app-bot", "list", "--with-answer-bots", "--with-watch-bots"]]);

		const older = standIn({ answerList: { stderr: "error: unknown option '--with-answer-bots'\n", exitCode: 1 }, list: { stdout: fixture("list.json") } });
		expect(await commandsWith(older.path).commands.list(folder)).toMatchObject({ state: "listed", slack: false });
		expect(older.runs().map(run => run.arguments)).toEqual([["__app-bot", "list", "--with-answer-bots", "--with-watch-bots"], ["__app-bot", "list"]]);

		// A Timber with no bots at all refuses the command, not the flag, and runs once.
		const none = standIn({ answerList: { stderr: fixture("unknown-command-0.2.0.stderr"), exitCode: 1 } });
		expect(await commandsWith(none.path).commands.list(folder)).toEqual({ state: "unsupported" });
		expect(none.runs()).toHaveLength(1);
	});

	test("takeBot with slack passes --slack and keeps the issue given, as no check offered it", async () => {
		const timber = standIn({ take: { stdout: fixture("take-taken.json") } });
		const saved = savedRecords();
		const { commands } = commandsWith(timber.path, approvedHere(), { records: saved.records });
		const issue = { title: "Wrong total", url: "https://github.com/example/repo/issues/12" };
		expect(await commands.take(folder, "bug-fixer", "12", { slack: true, issue })).toMatchObject({ outcome: "taken" });
		expect(timber.runs()[0]!.arguments).toEqual(["__app-bot", "take", `--digest=${DIGEST}`, `--workflow-digest=${WORKFLOW}`, "--slack", "--", "bug-fixer", "12"]);
		expect(saved.links()).toMatchObject([{ key: "12", ...issue }]);
		expect(await commands.take(folder, "bug-fixer", "12", { slack: "yes" } as never)).toMatchObject({ outcome: "failed", reason: "refused" });
		expect(timber.runs()).toHaveLength(1);
	});

	test("a Timber without take --slack says what it needs, and the issue stays off the skip list", async () => {
		const timber = standIn({ take: { stderr: "error: unknown option '--slack'\n", exitCode: 1 } });
		const saved = savedRecords();
		const { commands } = commandsWith(timber.path, approvedHere(), { records: saved.records });
		expect(await commands.take(folder, "bug-fixer", "12", { slack: true })).toEqual({ outcome: "failed", reason: "unsupported", message: UNSUPPORTED_SLACK_TAKE_MESSAGE, worktree: null, released: false, update: null });
		expect(saved.skips()).toEqual([]);
	});

	test("takeBot on an unapproved bot runs nothing", async () => {
		const timber = standIn({ take: { stdout: fixture("take-taken.json") } });
		const never = commandsWith(timber.path).commands;
		expect(await never.take(folder, "bug-fixer", "12")).toMatchObject({ outcome: "not-approved" });
		// On, but never approved.
		const onOnly = commandsWith(timber.path, withBotEnabled({}, folder, "bug-fixer", true)).commands;
		expect(await onOnly.take(folder, "bug-fixer", "12")).toMatchObject({ outcome: "not-approved", message: expect.stringContaining("not approved") });
		// Approved, but off.
		const off = commandsWith(timber.path, withBotEnabled(approvedHere(), folder, "bug-fixer", false)).commands;
		expect(await off.take(folder, "bug-fixer", "12")).toMatchObject({ outcome: "not-approved", message: expect.stringContaining("off") });
		expect(timber.runs()).toEqual([]);
	});

	test("takeBot passes the approved digests, in the repository's turn", async () => {
		const timber = standIn({ take: { stdout: fixture("take-taken.json") } });
		const turns = createRepositoryTurns();
		const order: string[] = [];
		const { commands } = commandsWith(timber.path, approvedHere(), { turns });
		const earlier = turns.inTurn(folder, async () => {
			await new Promise(resolve => setTimeout(resolve, 100));
			order.push("earlier");
		});
		const taking = commands.take(folder, "bug-fixer", "12").then(result => (order.push("take"), result));
		await earlier;
		expect(await taking).toMatchObject({ outcome: "taken", worktree: { branch: "12-wrong-total" } });
		expect(order).toEqual(["earlier", "take"]);
		expect(timber.runs()).toEqual([{ arguments: ["__app-bot", "take", `--digest=${DIGEST}`, `--workflow-digest=${WORKFLOW}`, "--", "bug-fixer", "12"], cwd: folder }]);
	});

	test("a bot turned off while its take waited for the turn runs nothing", async () => {
		const timber = standIn({ take: { stdout: fixture("take-taken.json") } });
		const turns = createRepositoryTurns();
		const { commands } = commandsWith(timber.path, approvedHere(), { turns });
		let release!: () => void;
		const earlier = turns.inTurn(folder, () => new Promise<void>(resolve => release = resolve));
		const taking = commands.take(folder, "bug-fixer", "12");
		await commands.setEnabled(folder, "bug-fixer", false);
		release();
		await earlier;
		expect(await taking).toMatchObject({ outcome: "not-approved" });
		expect(timber.runs()).toEqual([]);
	});

	test("a take Timber stopped at the time limit says the claim may remain", async () => {
		const timber = standIn({ take: { stdout: fixture("take-taken.json"), waitMs: 5_000 } });
		const { commands } = commandsWith(timber.path, approvedHere(), { timeouts: { take: 300 } });
		expect(await commands.take(folder, "bug-fixer", "12")).toMatchObject({ outcome: "failed", reason: "stopped", message: expect.stringContaining("skip list") });
	});

	test("check passes the skip list and adds whether the bot as checked is approved", async () => {
		const timber = standIn({ check: { stdout: fixture("check-found.json") } });
		const { commands } = commandsWith(timber.path, approvedHere());
		expect(await commands.check(folder, "bug-fixer", ["11", "-x"])).toMatchObject({ outcome: "found", approval: "approved", on: true });
		expect(timber.runs()[0]!.arguments).toEqual(["__app-bot", "check", "--skip=11", "--skip=-x", "--", "bug-fixer"]);
	});

	test("verify, update, and new run with their operands after --", async () => {
		const timber = standIn({ verify: { stdout: fixture("verify-verified.json") }, update: { stdout: fixture("issue-update-updated.json") }, new: { stdout: fixture("new-created.json") } });
		const { commands } = commandsWith(timber.path);
		expect(await commands.verify(folder, "bug-fixer", "/work/repo-worktrees/12")).toMatchObject({ outcome: "verified" });
		expect(await commands.updateIssue(folder, "12", { status: "Done", comment: "Merged." })).toMatchObject({ outcome: "updated" });
		expect(await commands.create(folder, "planner", "my-planner")).toEqual({ ok: true, path: "/work/repo/.timber/bots/my-planner.md" });
		expect(timber.runs().map(run => run.arguments)).toEqual([
			["__app-bot", "verify", "--", "bug-fixer", "/work/repo-worktrees/12"],
			["__app-issue-update", "--status=Done", "--comment=Merged.", "--", "12"],
			["__app-bot", "new", "--", "planner", "my-planner"],
		]);
	});

	test("the board's priority, sprint, and milestone run as options before the key, and a Timber without them says what it needs (issue 634)", async () => {
		const timber = standIn({ update: { stdout: fixture("issue-update-fields-set.json") } });
		const { commands } = commandsWith(timber.path);
		expect(await commands.updateIssue(folder, "ENG-4", { tracker: "jira", priority: "High", sprint: "current", milestone: "10042" }))
			.toMatchObject({ outcome: "updated", priority: { outcome: "set", name: "High" }, sprint: { outcome: "set", name: "ENG Sprint 14" }, milestone: { outcome: "set", id: "10042", name: "v1.2" } });
		expect(timber.runs()[0]!.arguments).toEqual(["__app-issue-update", "--tracker=jira", "--priority=High", "--sprint=current", "--milestone=10042", "--", "ENG-4"]);
		const older = standIn({ update: { stderr: fixture("unknown-priority-option-0.4.0.stderr"), exitCode: 1 } });
		expect(await commandsWith(older.path).commands.updateIssue(folder, "12", { priority: "High" })).toEqual({ outcome: "failed", reason: "unsupported", message: UNSUPPORTED_FIELDS_MESSAGE, detail: null });
		expect(await commands.updateIssue(folder, "12", { sprint: "later" } as never)).toMatchObject({ outcome: "failed", reason: "refused" });
		expect(timber.runs()).toHaveLength(1);
	});

		test("nothing runs for a repository not in the list, or while Timber is not ready", async () => {
		const timber = standIn({ check: { stdout: fixture("check-found.json") } });
		const { commands } = commandsWith(timber.path);
		expect(await commands.check(join(root, "elsewhere"), "bug-fixer", [])).toMatchObject({ outcome: "failed", reason: "not-listed" });
		const missing = commandsWith(timber.path, {}, { timber: async () => ({ state: "not-found", searched: [] }) as never }).commands;
		expect(await missing.check(folder, "bug-fixer", [])).toMatchObject({ outcome: "failed", reason: "timber-not-ready" });
		expect(timber.runs()).toEqual([]);
	});

	test("approve refuses a pair that is not two digests", async () => {
		const { commands, approvals } = commandsWith(standIn({}).path);
		expect(await commands.approve(folder, "broken", DIGEST, "")).toMatchObject({ ok: false });
		expect(await commands.approve(folder, "bug-fixer", DIGEST, WORKFLOW)).toEqual({ ok: true });
		expect(approvals()[folder]).toEqual([{ bot: "bug-fixer", on: false, approved: { digest: DIGEST, workflowDigest: WORKFLOW } }]);
	});

	test("an incomplete request runs nothing and is refused", async () => {
		const timber = standIn({ check: { stdout: fixture("check-found.json") }, take: { stdout: fixture("take-taken.json") }, verify: { stdout: fixture("verify-verified.json") }, update: { stdout: fixture("issue-update-updated.json") } });
		const { commands } = commandsWith(timber.path, approvedHere());
		expect(await commands.check(folder, "", [])).toMatchObject({ outcome: "failed", reason: "refused" });
		expect(await commands.check(folder, "bug-fixer", ["1\0"])).toMatchObject({ outcome: "failed", reason: "refused" });
		expect(await commands.take(folder, "bug-fixer", "")).toMatchObject({ outcome: "failed", reason: "refused" });
		expect(await commands.verify(folder, "bug-fixer", "a\0b")).toMatchObject({ outcome: "failed", reason: "refused" });
		for (const update of [null, { status: 3 }, { fields: { "a=b": "c" } }, { comment: "x\0" }, { addLabels: [""] }]) {
			expect(await commands.updateIssue(folder, "12", update as never)).toMatchObject({ outcome: "failed", reason: "refused" });
		}
		expect(timber.runs()).toEqual([]);
	});

	test("an update Timber stopped at the time limit says what it changed is unknown", async () => {
		const timber = standIn({ update: { stdout: fixture("issue-update-updated.json"), waitMs: 5_000 } });
		const { commands } = commandsWith(timber.path, {}, { timeouts: { update: 300 } });
		expect(await commands.updateIssue(folder, "12", { comment: "x" })).toMatchObject({ outcome: "failed", reason: "stopped", message: expect.stringContaining("What it changed is unknown") });
	});

	test("a Timber without bots answers unsupported through the commands", async () => {
		const stderr = fixture("unknown-command-0.2.0.stderr");
		const timber = standIn({ list: { stderr, exitCode: 1 }, new: { stderr, exitCode: 1 }, take: { stderr, exitCode: 1 } });
		const { commands } = commandsWith(timber.path, approvedHere());
		expect(await commands.list(folder)).toEqual({ state: "unsupported" });
		expect(await commands.create(folder, "planner", "x")).toEqual({ ok: false, message: expect.stringContaining("no bots for apps") });
		expect(await commands.take(folder, "bug-fixer", "12")).toMatchObject({ outcome: "failed", reason: "unsupported" });
	});

	/** The settings file's bot records, in memory. */
	function savedRecords() {
		let links: BotWorktrees = {};
		let skips: BotSkips = {};
		return {
			records: {
				load: async (repository: string) => botRecordsOf(links, skips, repository),
				link: async (repository: string, link: BotWorktree) => void (links = withBotWorktree(links, repository, link)),
				started: async (repository: string, worktree: string) => void (links = withBotWorktreeStarted(links, repository, worktree)),
				skip: async (repository: string, skip: { bot: string; key: string }, skipped: boolean) => void (skips = skipped ? withBotSkip(skips, repository, skip) : withoutBotSkip(skips, repository, skip)),
				pulled: async (repository: string, worktree: string, url: string) => void (links = withBotWorktreePullRequest(links, repository, worktree, url)),
				done: async (repository: string, worktree: string) => void (links = withBotWorktreeDone(links, repository, worktree)),
			},
			links: () => links[folder] ?? [],
			skips: () => skips[folder] ?? [],
		};
	}

	test("a take keeps its worktree linked to the bot, with the issue as the check read it", async () => {
		const timber = standIn({ check: { stdout: fixture("check-found.json") }, take: { stdout: fixture("take-taken.json") } });
		const saved = savedRecords();
		const { commands } = commandsWith(timber.path, approvedHere(), { records: saved.records });
		await commands.check(folder, "bug-fixer", []);
		await commands.take(folder, "bug-fixer", "12");
		expect(saved.links()).toEqual([{ worktree: "/work/repo-worktrees/12-wrong-total", branch: "12-wrong-total", bot: "bug-fixer", key: "12", title: "Wrong total", url: "https://github.com/example/repo/issues/12", started: false }]);
		expect(await commands.records(folder)).toEqual({ worktrees: [...saved.links()], skip: {} });
		expect(await commands.records(join(root, "elsewhere"))).toEqual({ worktrees: [], skip: {} });
	});

	test("a failed take puts the issue on the saved skip list, which later checks pass, until Retry", async () => {
		const timber = standIn({ check: { stdout: fixture("check-found.json") }, take: { stdout: fixture("take-failed-released.json"), exitCode: 1 } });
		const saved = savedRecords();
		const { commands } = commandsWith(timber.path, approvedHere(), { records: saved.records });
		expect(await commands.take(folder, "bug-fixer", "12")).toMatchObject({ outcome: "failed" });
		expect(saved.skips()).toEqual([{ bot: "bug-fixer", key: "12" }]);
		expect(saved.links()).toEqual([]);
		await commands.check(folder, "bug-fixer", ["11"]);
		expect(timber.runs().at(-1)!.arguments).toEqual(["__app-bot", "check", "--skip=11", "--skip=12", "--", "bug-fixer"]);
		expect(await commands.retry(folder, "bug-fixer", "12")).toEqual({ ok: true });
		expect(saved.skips()).toEqual([]);
	});

	test("an approved bot's agent starts in its worktree with the prompt read here, and the start is kept", async () => {
		const timber = standIn({ list: { stdout: fixture("list.json") }, check: { stdout: fixture("check-found.json") }, take: { stdout: fixture("take-taken.json") } });
		const saved = savedRecords();
		const opened: { request: unknown; text: string }[] = [];
		const agents = [{ name: "Claude Code", command: "claude" }, { name: "Codex", command: "codex" }];
		const { commands } = commandsWith(timber.path, approvedHere(), {
			records: saved.records,
			agents: async () => agents,
			locate: () => ({ state: "found", path: "/usr/bin/agent" }),
			openTerminal: async (request, chop) => {
				opened.push({ request, text: chop.text });
				return { outcome: "opened", session: { id: "s1" } } as never;
			},
		});
		await commands.check(folder, "bug-fixer", []);
		await commands.take(folder, "bug-fixer", "12");
		const worktree = "/work/repo-worktrees/12-wrong-total";
		expect(await commands.startAgent({ repository: folder, worktree, cols: 100, rows: 30 })).toMatchObject({ outcome: "opened" });
		expect(opened).toEqual([{
			request: { repository: folder, worktree, cols: 100, rows: 30, agent: "Claude Code" },
			text: "You fix small bugs. Reproduce with a failing test first.\n\n12: Wrong total\nhttps://github.com/example/repo/issues/12",
		}]);
		expect(saved.links()[0]!.started).toBe(true);
		// Only into a worktree a bot took here.
		expect(await commands.startAgent({ repository: folder, worktree: "/work/repo", cols: 80, rows: 24 })).toMatchObject({ outcome: "failed", message: expect.stringContaining("not a worktree a bot took") });
		expect(opened).toHaveLength(1);
	});

	test("a bot's agent does not start when its file changed since it was approved, or when the agent it names is not saved", async () => {
		const timber = standIn({ list: { stdout: fixture("list.json") }, check: { stdout: fixture("check-found.json") }, take: { stdout: fixture("take-taken.json") } });
		const saved = savedRecords();
		const opened: unknown[] = [];
		const worktree = "/work/repo-worktrees/12-wrong-total";
		const deps = {
			records: saved.records,
			agents: async () => [{ name: "Claude Code", command: "claude" }],
			locate: () => ({ state: "found", path: "/usr/bin/agent" }) as const,
			openTerminal: async (request: unknown) => (opened.push(request), { outcome: "opened", session: { id: "s1" } } as never),
		};
		const { commands } = commandsWith(timber.path, approvedHere(), deps);
		await commands.check(folder, "bug-fixer", []);
		await commands.take(folder, "bug-fixer", "12");
		const stale = commandsWith(timber.path, withBotApproval(approvedHere(), folder, "bug-fixer", { digest: "1".repeat(64), workflowDigest: WORKFLOW }), deps).commands;
		expect(await stale.startAgent({ repository: folder, worktree, cols: 80, rows: 24 })).toMatchObject({ outcome: "failed", message: expect.stringContaining("changed since it was approved") });
		const listed = JSON.parse(fixture("list.json"));
		for (const bot of listed.bots) if (bot.name === "bug-fixer") bot.settings.agent = "Nobody";
		const named = standIn({ list: { stdout: JSON.stringify(listed) } });
		const missing = commandsWith(named.path, approvedHere(), deps).commands;
		// Instructions a terminal cannot take are never typed.
		const odd = JSON.parse(fixture("list.json"));
		for (const bot of odd.bots) if (bot.name === "bug-fixer") bot.settings.instructions = "Run this\r\nnow";
		const carriage = commandsWith(standIn({ list: { stdout: JSON.stringify(odd) } }).path, approvedHere(), deps).commands;
		expect(await carriage.startAgent({ repository: folder, worktree, cols: 80, rows: 24 })).toMatchObject({ outcome: "failed", message: expect.stringContaining("cannot be sent to an agent") });
		expect(await missing.startAgent({ repository: folder, worktree, cols: 80, rows: 24 })).toEqual({ outcome: "not-configured", message: "bug-fixer names the agent Nobody, which is not in Settings, Agents. No agent started." });
		expect(opened).toEqual([]);
	});

	test("a bot starts no agent that is by hand, not offered, barred, or asked for by a teammate; the person's Start agent does", async () => {
		const timber = standIn({ list: { stdout: fixture("list.json") }, check: { stdout: fixture("check-found.json") }, take: { stdout: fixture("take-taken.json") } });
		const saved = savedRecords();
		const opened: string[] = [];
		const worktree = "/work/repo-worktrees/12-wrong-total";
		let command = "claude";
		let picked: AgentId | undefined;
		let kinds: AgentSignInKinds = {};
		let teammate = false;
		const listed = JSON.parse(fixture("list.json"));
		for (const bot of listed.bots) if (bot.name === "bug-fixer") bot.settings.agent = "Mine";
		const named = standIn({ list: { stdout: JSON.stringify(listed) } });
		const deps: Partial<Parameters<typeof createBotCommands>[0]> = {
			records: saved.records,
			agents: async () => [{ name: "Mine", command, ...(picked === undefined ? {} : { agent: picked }) }],
			locate: () => ({ state: "found", path: "/usr/bin/agent" }),
			openTerminal: async request => (opened.push(request.worktree), { outcome: "opened", session: { id: "s1" } } as never),
			agentRules: async () => ({ agentFollowUpsOff: ["claude"], agentSignInKinds: kinds }),
			askedByTeammate: async (repository, bot, key) => teammate && repository === folder && bot === "bug-fixer" && key === "12",
		};
		const first = commandsWith(timber.path, approvedHere(), deps).commands;
		await first.check(folder, "bug-fixer", []);
		await first.take(folder, "bug-fixer", "12");
		const { commands } = commandsWith(named.path, approvedHere(), deps);
		const start = (byPerson?: true) => commands.startAgent({ repository: folder, worktree, cols: 80, rows: 24, ...(byPerson ? { byPerson } : {}) });
		const refused = async (program: string, why: string, pick?: AgentId) => {
			command = program;
			picked = pick;
			expect(await start()).toEqual({ outcome: "failed", message: expect.stringContaining(why) });
			expect(opened).toEqual([]);
			expect(await start(true)).toMatchObject({ outcome: "opened" });
			opened.length = 0;
		};
		await refused("grok", "Timber cannot start Mine by itself.");
		await refused("cursor-agent", "Timber cannot start Mine by itself.");
		await refused("cursor-agent", "Timber cannot start Mine by itself.", "claude");
		await refused("my-wrapper", "No terms are recorded for it.");
		await refused("opencode", "Timber cannot start Mine by itself.");
		kinds = { opencode: "claude" };
		await refused("opencode", "Anthropic bars a Claude Pro or Max login");
		teammate = true;
		await refused("claude", TEAMMATE_ASKED);
		// A barred agent says its lasting reason, whoever asked.
		await refused("grok", "Timber cannot start Mine by itself.");
		teammate = false;
		// A wrapper picked as an agent is judged as that agent, and follow-ups off stops no start.
		kinds = { opencode: "own" };
		for (const [program, pick] of [["claude", undefined], ["my-wrapper", "claude"], ["opencode", undefined]] as const) {
			command = program;
			picked = pick;
			expect(await start()).toMatchObject({ outcome: "opened" });
		}
		expect(opened).toHaveLength(3);
	});

	test("a bot starts no agent by itself while what would hold it back cannot be read, or is not there", async () => {
		const timber = standIn({ list: { stdout: fixture("list.json") }, check: { stdout: fixture("check-found.json") }, take: { stdout: fixture("take-taken.json") } });
		const saved = savedRecords();
		const opened: unknown[] = [];
		const worktree = "/work/repo-worktrees/12-wrong-total";
		const fails = async () => {
			throw new Error("broken");
		};
		const deps: Partial<Parameters<typeof createBotCommands>[0]> = {
			records: saved.records,
			agents: async () => [{ name: "Claude Code", command: "claude" }],
			locate: () => ({ state: "found", path: "/usr/bin/agent" }),
			openTerminal: async request => (opened.push(request), { outcome: "opened", session: { id: "s1" } } as never),
		};
		const first = commandsWith(timber.path, approvedHere(), deps).commands;
		await first.check(folder, "bug-fixer", []);
		await first.take(folder, "bug-fixer", "12");
		const request = { repository: folder, worktree, cols: 80, rows: 24 };
		for (const change of [{ agentRules: fails }, { askedByTeammate: fails }]) {
			const { commands } = commandsWith(timber.path, approvedHere(), { ...deps, ...change });
			expect(await commands.startAgent(request)).toEqual({ outcome: "failed", message: "Whether bug-fixer may start an agent by itself could not be read: broken. Nothing was started." });
		}
		// One left unwired, as a new host of these commands might.
		for (const change of [{ programOf: undefined }, { agentRules: undefined }, { askedByTeammate: undefined }] as unknown as typeof deps[]) {
			const { commands } = commandsWith(timber.path, approvedHere(), { ...deps, ...change });
			expect(await commands.startAgent(request)).toMatchObject({ outcome: "unsupported" });
		}
		expect(opened).toEqual([]);
	});

	test("approve and turning on refuse a repository not in the list, and save nothing", async () => {
		const { commands, approvals } = commandsWith(standIn({}).path);
		const elsewhere = join(root, "elsewhere");
		expect(await commands.approve(elsewhere, "bug-fixer", DIGEST, WORKFLOW)).toMatchObject({ ok: false });
		expect(await commands.setEnabled(elsewhere, "bug-fixer", true)).toMatchObject({ ok: false });
		expect(approvals()).toEqual({});
		// A reason given right before the save stops it, and is the answer (issue 917).
		expect(await commands.setEnabled(folder, "bug-fixer", true, () => "The phone is gone.")).toEqual({ ok: false, message: "The phone is gone." });
		expect(approvals()).toEqual({});
	});

	/** The list with bug-fixer at the pr level and a pr event; the digests stay Timber's, so the approval holds. */
	const prList = () => {
		const list = JSON.parse(fixture("list.json"));
		for (const bot of list.bots) {
			if (bot.name !== "bug-fixer") continue;
			bot.settings.level = "pr";
			bot.settings.events.pr = { status: "In Review", fields: { Notes: "{bot} on {machine}" }, comment: "Draft PR {pr.url}" };
		}
		return JSON.stringify(list);
	};

	/** A pr bot's worktree, linked as a take keeps it, with a folder on disk and the commits ahead its listing gives. */
	function prBotWorktree(ahead: number | null, change: Partial<BotWorktree> = {}) {
		const worktree = join(root, `pr-worktree-${made += 1}`);
		mkdirSync(worktree);
		const saved = savedRecords();
		void saved.records.link(folder, { worktree, branch: "12-wrong-total", bot: "bug-fixer", key: "12", title: "Wrong total", url: "https://github.com/example/repo/issues/12", started: true, ...change });
		const repository = { path: folder, available: true, failure: null, worktrees: [{ path: worktree, baseCounts: ahead === null ? null : { kind: "counted", ahead, behind: 0 } }] };
		const asked: CreatePullRequestRequest[] = [];
		let answer: CreatePullRequestResult = { outcome: "created", number: 40, url: "https://github.com/example/repo/pull/40", base: "main", published: true, reviewers: [] };
		const extra = {
			records: saved.records,
			findRepository: async () => repository as never,
			pullRequest: async (request: CreatePullRequestRequest) => {
				asked.push(request);
				return answer;
			},
			machine: () => "my-laptop",
		};
		return { worktree, saved, asked, extra, answerWith: (next: CreatePullRequestResult) => void (answer = next) };
	}

	test("a pr bot's pull request is titled with the issue, links it, names the bot, is a draft, and its pr event follows", async () => {
		const timber = standIn({ list: { stdout: prList() }, update: { stdout: fixture("issue-update-updated.json") } });
		const { worktree, saved, asked, extra } = prBotWorktree(2);
		const { commands } = commandsWith(timber.path, approvedHere(), extra);
		expect(await commands.openPullRequest({ repository: folder, worktree })).toMatchObject({ outcome: "opened", pullRequest: { number: 40, url: "https://github.com/example/repo/pull/40" }, created: true, update: { outcome: "updated" } });
		expect(asked).toEqual([{
			repository: folder, worktree, title: "12: Wrong total", base: null, draft: true, reviewers: [],
			body: "Issue 12: https://github.com/example/repo/issues/12\n\nOpened by the Timber bot bug-fixer.",
		}]);
		expect(timber.runs().map(run => run.arguments)).toEqual([
			["__app-bot", "list", "--with-answer-bots", "--with-watch-bots"],
			["__app-issue-update", "--status=In Review", "--field=Notes=bug-fixer on my-laptop", "--comment=Draft PR https://github.com/example/repo/pull/40", "--", "12"],
		]);
		expect(saved.links()[0]!.pullRequest).toBe("https://github.com/example/repo/pull/40");
		// Once kept, it is never opened again.
		expect(await commands.openPullRequest({ repository: folder, worktree })).toMatchObject({ outcome: "failed", message: expect.stringContaining("already has the pull request") });
		expect(asked).toHaveLength(1);
	});

	test("with no commits ahead no pull request is asked for; a bot that is off, or not a pr bot, opens none", async () => {
		const timber = standIn({ list: { stdout: prList() } });
		const none = prBotWorktree(0);
		const { commands } = commandsWith(timber.path, approvedHere(), none.extra);
		expect(await commands.openPullRequest({ repository: folder, worktree: none.worktree })).toEqual({ outcome: "no-commits", message: "12-wrong-total has no commits ahead of its base, so no pull request was opened." });
		expect(none.asked).toEqual([]);
		const off = prBotWorktree(2);
		const offCommands = commandsWith(timber.path, withBotEnabled(approvedHere(), folder, "bug-fixer", false), off.extra).commands;
		expect(await offCommands.openPullRequest({ repository: folder, worktree: off.worktree })).toMatchObject({ outcome: "failed", message: expect.stringContaining("is off on this machine") });
		const start = prBotWorktree(2);
		const startCommands = commandsWith(standIn({ list: { stdout: fixture("list.json") } }).path, approvedHere(), start.extra).commands;
		expect(await startCommands.openPullRequest({ repository: folder, worktree: start.worktree })).toMatchObject({ outcome: "failed", message: expect.stringContaining("is a start bot") });
		expect([...off.asked, ...start.asked]).toEqual([]);
		expect(off.saved.links()[0]!.pullRequest).toBeUndefined();
	});

	test("a pull request Timber refuses is a failure, and nothing is kept or sent", async () => {
		const timber = standIn({ list: { stdout: prList() } });
		const refused = prBotWorktree(null);
		refused.answerWith({ outcome: "refused", failure: { command: null, diagnostic: "The remote branch moved on.", output: null } });
		const { commands } = commandsWith(timber.path, approvedHere(), refused.extra);
		expect(await commands.openPullRequest({ repository: folder, worktree: refused.worktree })).toEqual({ outcome: "failed", message: "The remote branch moved on." });
		expect(refused.saved.links()[0]!.pullRequest).toBeUndefined();
		expect(timber.runs().map(run => run.arguments[0])).toEqual(["__app-bot"]);
	});

	test("a verified merge sends the done event, which closes a GitHub issue, and is kept as done", async () => {
		const timber = standIn({ list: { stdout: prList() }, verify: { stdout: fixture("verify-verified.json") }, update: { stdout: fixture("issue-update-updated.json") } });
		const done = prBotWorktree(2, { pullRequest: "https://github.com/example/repo/pull/40" });
		const { commands } = commandsWith(timber.path, approvedHere(), done.extra);
		expect(await commands.finish({ repository: folder, worktree: done.worktree })).toMatchObject({ outcome: "done", pullRequest: { number: 40 }, update: { outcome: "updated" } });
		expect(timber.runs().map(run => run.arguments)).toEqual([
			["__app-bot", "list", "--with-answer-bots", "--with-watch-bots"],
			["__app-bot", "verify", "--", "bug-fixer", done.worktree],
			["__app-issue-update", "--status=Done", "--close", "--comment=Merged in https://github.com/example/repo/pull/40.", "--", "12"],
		]);
		expect(done.saved.links()[0]!.done).toBe(true);
		expect(await commands.finish({ repository: folder, worktree: done.worktree })).toMatchObject({ outcome: "failed", message: expect.stringContaining("already done") });
	});

	test("a mismatch, or another pull request than the one kept, writes nothing", async () => {
		const mismatch = standIn({ list: { stdout: prList() }, verify: { stdout: fixture("verify-mismatch.json") } });
		const one = prBotWorktree(2, { pullRequest: "https://github.com/example/repo/pull/40" });
		const first = commandsWith(mismatch.path, approvedHere(), one.extra).commands;
		expect(await first.finish({ repository: folder, worktree: one.worktree })).toMatchObject({ outcome: "mismatch", mismatched: [{ path: "src/a.ts", expected: "content" }, { path: "src/old.ts", expected: "deleted" }] });
		expect(mismatch.runs().map(run => run.arguments[0])).toEqual(["__app-bot", "__app-bot"]);
		expect(one.saved.links()[0]!.done).toBeUndefined();
		const other = standIn({ list: { stdout: prList() }, verify: { stdout: fixture("verify-verified.json") } });
		const older = prBotWorktree(2, { pullRequest: "https://github.com/example/repo/pull/7" });
		const second = commandsWith(other.path, approvedHere(), older.extra).commands;
		expect(await second.finish({ repository: folder, worktree: older.worktree })).toMatchObject({ outcome: "failed", message: expect.stringContaining("not https://github.com/example/repo/pull/7") });
		expect(other.runs().map(run => run.arguments[0])).toEqual(["__app-bot", "__app-bot"]);
	});

	test("finish refuses a worktree with no pull request kept, a bot not approved, and an incomplete request, running no verify", async () => {
		const timber = standIn({ list: { stdout: prList() }, verify: { stdout: fixture("verify-verified.json") } });
		const none = prBotWorktree(2);
		const { commands } = commandsWith(timber.path, approvedHere(), none.extra);
		expect(await commands.finish({ repository: folder, worktree: none.worktree })).toMatchObject({ outcome: "failed", message: expect.stringContaining("has no pull request kept") });
		const unapproved = prBotWorktree(2, { pullRequest: "https://github.com/example/repo/pull/40" });
		const onOnly = commandsWith(timber.path, withBotEnabled({}, folder, "bug-fixer", true), unapproved.extra).commands;
		expect(await onOnly.finish({ repository: folder, worktree: unapproved.worktree })).toMatchObject({ outcome: "failed", message: expect.stringContaining("changed since it was approved") });
		expect(await commands.finish({ repository: folder } as never)).toMatchObject({ outcome: "failed", message: expect.stringContaining("not complete") });
		expect(await commands.openPullRequest(null as never)).toMatchObject({ outcome: "failed", message: expect.stringContaining("not complete") });
		expect(timber.runs().map(run => run.arguments[1])).not.toContain("verify");
	});

	test("a pull request that could not be kept sends no pr event; one for a bot turned off meanwhile sends none either", async () => {
		const timber = standIn({ list: { stdout: prList() }, update: { stdout: fixture("issue-update-updated.json") } });
		const unsaved = prBotWorktree(2);
		const broken = { ...unsaved.extra, records: { ...unsaved.saved.records, pulled: async () => { throw new Error("disk full"); } } };
		const first = commandsWith(timber.path, approvedHere(), broken).commands;
		expect(await first.openPullRequest({ repository: folder, worktree: unsaved.worktree })).toMatchObject({ outcome: "failed", message: expect.stringContaining("could not be saved: disk full") });
		const turnedOff = prBotWorktree(2);
		let approvals = approvedHere();
		const second = commandsWith(timber.path, approvals, {
			...turnedOff.extra,
			approvals: async () => approvals,
			pullRequest: async request => {
				turnedOff.asked.push(request);
				approvals = withBotEnabled(approvals, folder, "bug-fixer", false);
				return { outcome: "created", number: 41, url: "https://github.com/example/repo/pull/41", base: "main", published: true, reviewers: [] };
			},
		}).commands;
		expect(await second.openPullRequest({ repository: folder, worktree: turnedOff.worktree })).toMatchObject({ outcome: "opened", update: { outcome: "failed", message: expect.stringContaining("so its pr event was not sent") } });
		expect(timber.runs().map(run => run.arguments[0])).not.toContain("__app-issue-update");
	});

	test("a done event that failed is kept as done once a part of it ran, and not when nothing was written", async () => {
		const partly = standIn({ list: { stdout: prList() }, verify: { stdout: fixture("verify-verified.json") }, update: { stdout: fixture("issue-update-failed.json"), exitCode: 1 } });
		const moved = prBotWorktree(2, { pullRequest: "https://github.com/example/repo/pull/40" });
		expect(await commandsWith(partly.path, approvedHere(), moved.extra).commands.finish({ repository: folder, worktree: moved.worktree })).toMatchObject({ outcome: "done", update: { outcome: "failed" } });
		expect(moved.saved.links()[0]!.done).toBe(true);
		const nothing = JSON.stringify({ ...JSON.parse(fixture("issue-update-failed.json")), status: { outcome: "not-attempted", name: "Done" }, labels: { added: [], removed: [] } });
		const clean = standIn({ list: { stdout: prList() }, verify: { stdout: fixture("verify-verified.json") }, update: { stdout: nothing, exitCode: 1 } });
		const untouched = prBotWorktree(2, { pullRequest: "https://github.com/example/repo/pull/40" });
		expect(await commandsWith(clean.path, approvedHere(), untouched.extra).commands.finish({ repository: folder, worktree: untouched.worktree })).toMatchObject({ outcome: "done", update: { outcome: "failed" } });
		expect(untouched.saved.links()[0]!.done).toBeUndefined();
	});
});

describe("the mock engine's bots", () => {
	test("lists the sample bots, takes only for an approved bot that is on, and lists the new worktree", async () => {
		const engine = createMockEngine();
		const list = await engine.listBots("/work/timber");
		if (list.state !== "listed") throw new Error(list.state);
		expect(list.bots.map(bot => [bot.name, bot.approval])).toEqual([["broken", "cannot-approve"], ["bug-fixer", "needs-approval"], ["review-watcher", "needs-approval"], ["slack-fixer", "needs-approval"], ["slack-helper", "needs-approval"], ["slack-teammate", "needs-approval"], ["slack-triage", "needs-approval"], ["vulnerability-watch", "needs-approval"]]);
		expect(await engine.takeBot("/work/timber", "bug-fixer", "12")).toMatchObject({ outcome: "not-approved" });

		const bug = list.bots[1]!;
		await engine.approveBot("/work/timber", "bug-fixer", bug.digest, bug.workflowDigest);
		await engine.setBotEnabled("/work/timber", "bug-fixer", true);
		expect(engine.botApprovals()["/work/timber"]).toEqual([{ bot: "bug-fixer", on: true, approved: { digest: bug.digest, workflowDigest: bug.workflowDigest } }]);
		engine.setBotIssues("/work/timber", "bug-fixer", [{ key: "12", title: "Wrong total", url: "https://github.com/example/repo/issues/12" }]);
		expect(await engine.checkBot("/work/timber", "bug-fixer", [])).toMatchObject({ outcome: "found", candidates: [{ key: "12" }], approval: "approved", on: true });
		const taken = await engine.takeBot("/work/timber", "bug-fixer", "12");
		if (taken.outcome !== "taken") throw new Error(taken.outcome);
		const repository = (await engine.listRepositories()).find(candidate => candidate.path === "/work/timber");
		expect(repository?.worktrees.some(worktree => worktree.path === taken.worktree.path)).toBe(true);
	});

	test("New bot adds a bot from a template, and an unsupported Timber lists none", async () => {
		const engine = createMockEngine();
		expect(await engine.newBot("/work/timber", "planner", "my-planner")).toEqual({ ok: true, path: "/work/timber/.timber/bots/my-planner.md" });
		expect(await engine.newBot("/work/timber", "planner", "My-Planner")).toMatchObject({ ok: false });
		const list = await engine.listBots("/work/timber");
		expect(list.state === "listed" && list.bots.find(bot => bot.name === "my-planner")?.settings?.level).toBe("stage");
		engine.setBots("/work/timber", { state: "unsupported" });
		expect(await engine.listBots("/work/timber")).toEqual({ state: "unsupported" });
	});

	/** A mock engine whose sample bug-fixer is approved and on, with two open issues. */
	async function approvedMock() {
		const engine = createMockEngine();
		const list = await engine.listBots("/work/timber");
		const bug = list.state === "listed" ? list.bots.find(bot => bot.name === "bug-fixer")! : null;
		await engine.approveBot("/work/timber", "bug-fixer", bug!.digest, bug!.workflowDigest);
		await engine.setBotEnabled("/work/timber", "bug-fixer", true);
		engine.setBotIssues("/work/timber", "bug-fixer", [
			{ key: "14", title: "Crash", url: "https://github.com/example/repo/issues/14" },
			{ key: "12", title: "Wrong total", url: "https://github.com/example/repo/issues/12" },
		]);
		return engine;
	}

	test("a taken issue counts as claimed in later checks, and setup can be skipped", async () => {
		const engine = await approvedMock();
		engine.setBotSetupSkipped(true);
		expect(await engine.takeBot("/work/timber", "bug-fixer", "12")).toMatchObject({ outcome: "taken", setupSkipped: true });
		expect(await engine.checkBot("/work/timber", "bug-fixer", ["14"])).toMatchObject({
			outcome: "none", candidates: [], skipped: [{ key: "14", reason: "skip-list" }, { key: "12", reason: "claimed" }],
		});
	});

	test("takes end as set, a notify bot takes nothing, and a changed file is stale", async () => {
		const engine = await approvedMock();
		for (const ending of ["already-claimed", "stale-digest", "failed", "stopped"] as const) {
			engine.endBotTakes(ending);
			const taken = await engine.takeBot("/work/timber", "bug-fixer", "12");
			expect(taken.outcome).toBe(ending === "stopped" ? "failed" : ending);
			if (ending === "stopped") expect(taken).toMatchObject({ reason: "stopped" });
			if (ending === "failed") expect(taken).toMatchObject({ reason: "failed", released: true });
		}
		engine.endBotTakes("taken");
		const list = await engine.listBots("/work/timber");
		const watcher = list.state === "listed" ? list.bots.find(bot => bot.name === "review-watcher")! : null;
		await engine.approveBot("/work/timber", "review-watcher", watcher!.digest, watcher!.workflowDigest);
		await engine.setBotEnabled("/work/timber", "review-watcher", true);
		expect(await engine.takeBot("/work/timber", "review-watcher", "12")).toMatchObject({ outcome: "failed", reason: "failed" });
		// The file changes: Timber lists another digest, and the saved approval no longer matches it.
		const bug = list.state === "listed" ? list.bots.find(bot => bot.name === "bug-fixer")! : null;
		const { approval: _approval, on: _on, ...entry } = bug!;
		engine.setBots("/work/timber", { state: "listed", slack: true, bots: [{ ...entry, digest: "2".repeat(64) } as BotEntry] });
		expect(await engine.takeBot("/work/timber", "bug-fixer", "12")).toMatchObject({ outcome: "stale-digest" });
	});

	test("the sample has a bot in each Slack state the file decides, and a Timber without slack blocks refuses each file with one", async () => {
		const engine = createMockEngine();
		const list = await engine.listBots("/work/timber");
		if (list.state !== "listed") throw new Error(list.state);
		expect(list.slack).toBe(true);
		const slackOf = (name: string) => list.bots.find(bot => bot.name === name)!.settings!.slack!;
		const states = await Promise.all(["slack-triage", "slack-fixer", "slack-teammate"].map(async name => (await engine.slackState("/work/timber", name, slackOf(name).app, slackOf(name).owner)).state));
		expect(states).toEqual(["not-connected", "connected", "owned-elsewhere"]);
		expect(list.bots.find(bot => bot.name === "slack-helper")!.settings).toMatchObject({ level: null, trigger: null, slack: { mode: "answer" } });
		engine.setSlackSupport(false);
		const older = await engine.listBots("/work/timber");
		if (older.state !== "listed") throw new Error(older.state);
		expect(older.slack).toBe(false);
		// Timber 0.4.0 knows no `slack` key, so it lists each such file as invalid, the answer bot too.
		const refused = older.bots.filter(bot => bot.error === OLD_TIMBER_SLACK_ERROR).map(bot => bot.name).sort();
		expect(refused).toEqual(["slack-fixer", "slack-helper", "slack-teammate", "slack-triage", "vulnerability-watch"]);
		expect(older.bots.filter(bot => refused.includes(bot.name)).every(bot => bot.settings === null)).toBe(true);
		expect(older.bots.every(bot => bot.settings?.slack == null)).toBe(true);
		expect(await engine.createIssue("/work/timber", { tracker: null, title: "Build is broken", body: "" })).toEqual({ outcome: "unsupported" });
	});

	test("Connect Slack writes the app and owner into the bot's file, which stays approved", async () => {
		const engine = createMockEngine();
		engine.setSlackConfigSaved(true);
		const before = await engine.listBots("/work/timber");
		const triage = before.state === "listed" ? before.bots.find(bot => bot.name === "slack-triage")! : null;
		await engine.approveBot("/work/timber", "slack-triage", triage!.digest, triage!.workflowDigest);
		const started = await engine.slackConnectStart("/work/timber", "slack-triage");
		if (started.outcome !== "created") throw new Error(started.outcome);
		expect(await engine.slackConnectFinish("/work/timber", "slack-triage", "xoxb-1-2-abc", "xapp-1-A-3-def")).toMatchObject({ outcome: "connected" });
		const after = await engine.listBots("/work/timber");
		const listed = after.state === "listed" ? after.bots.find(bot => bot.name === "slack-triage")! : null;
		expect(listed!.settings!.slack).toMatchObject({ app: started.app, owner: "U0MOCK0001" });
		expect(listed!.digest).not.toBe(triage!.digest);
		expect(listed!.approval).toBe("approved");
	});

	test("take --slack takes only for an issue-mode bot, and a Timber without it is unsupported", async () => {
		const engine = createMockEngine();
		const list = await engine.listBots("/work/timber");
		for (const name of ["slack-triage", "slack-helper"]) {
			const bot = list.state === "listed" ? list.bots.find(each => each.name === name)! : null;
			await engine.approveBot("/work/timber", name, bot!.digest, bot!.workflowDigest);
			await engine.setBotEnabled("/work/timber", name, true);
		}
		const issue = { title: "Build is broken", url: "https://github.com/example/timber/issues/101" };
		expect(await engine.takeBot("/work/timber", "slack-helper", "101", { slack: true })).toMatchObject({ outcome: "failed", reason: "failed", message: expect.stringContaining("slack mode issue") });
		expect(await engine.takeBot("/work/timber", "slack-triage", "101", { slack: true, issue })).toMatchObject({ outcome: "taken" });
		expect((await engine.botRecords("/work/timber")).worktrees).toMatchObject([{ bot: "slack-triage", key: "101", ...issue }]);
		engine.setSlackSupport(false);
		expect(await engine.takeBot("/work/timber", "slack-triage", "102", { slack: true })).toMatchObject({ outcome: "failed", reason: "unsupported" });
	});

	test("createIssue makes a GitHub issue, or answers as set", async () => {
		const engine = createMockEngine();
		expect(await engine.createIssue("/work/timber", { tracker: null, title: "Build is broken", body: "Steps" })).toEqual({ outcome: "created", key: "101", url: "https://github.com/example/timber/issues/101", title: "Build is broken", bodyCut: false, labels: [], notSet: [], problem: null });
		expect(await engine.createIssue("/work/timber", { tracker: null, title: " ", body: "" })).toMatchObject({ outcome: "failed", reason: "refused" });
		engine.setIssueCreates({ outcome: "failed", reason: "offline", message: "Offline." });
		expect(await engine.createIssue("/work/timber", { tracker: "jira", title: "Build", body: "" })).toEqual({ outcome: "failed", reason: "offline", message: "Offline." });
		expect(await engine.createIssue("/work/nowhere", { tracker: null, title: "Build", body: "" })).toMatchObject({ outcome: "failed" });
	});

	test("verify and update answer as set, and every call is logged", async () => {
		const engine = createMockEngine();
		expect(await engine.verifyBot("/work/timber", "bug-fixer", "/w")).toEqual({ outcome: "not-merged", pullRequest: null });
		const verified = { outcome: "verified" as const, pullRequest: { number: 40, url: "https://github.com/example/repo/pull/40", mergeCommit: "1".repeat(40) } };
		engine.setBotVerify("/work/timber", "/w", verified);
		expect(await engine.verifyBot("/work/timber", "bug-fixer", "/w")).toEqual(verified);
		expect(await engine.updateIssue("/work/timber", "12", { status: "Done" })).toMatchObject({ outcome: "updated", key: "12" });
		engine.setIssueUpdates({ outcome: "failed", reason: "offline", message: "Offline.", detail: null });
		expect(await engine.updateIssue("/work/timber", "12", { status: "Done" })).toMatchObject({ outcome: "failed", reason: "offline" });
		expect(engine.botCalls().map(call => call.method)).toEqual(["verifyBot", "verifyBot", "updateIssue", "updateIssue"]);
		expect(engine.botCalls()[2]).toEqual({ method: "updateIssue", repository: "/work/timber", args: ["12", { status: "Done" }] });
	});
});
