import type { AgentSetting } from "../../shared/agent";
import type { AgentRuleChoices } from "../../shared/agent-rules";
import { programByName, whyAppStartsNoAgent } from "../../shared/dispatch-offer";
import type { AgentLocation, RepositoryPick } from "../../shared/agent-lookup";
import {
	BOT_TEMPLATES, FIELD_PARTS_NOT_ASKED, type BotApprovals, type BotTracker, type BotCheck, type BotEntry, type BotIssue, type BotLevel, type BotRecordList, type BotSettings, type BotSkips, type BotTake, type BotVerify,
	type BotFinishResult, type BotPullRequestResult, type TakeBotOptions, type BotWorktree, type BotWorktrees, type IssueUpdate, type IssueUpdateResult, UNSUPPORTED_BOTS_MESSAGE, UNSUPPORTED_SLACK_TAKE_MESSAGE, botAgent, botApproval, botEventSent, botEventUpdate, botPrompt,
	botPullRequestRequest, botRecordsOf, isBotDigest, isBotOperand, isIssueUpdate, savedBot, withApprovals, withBotApproval, withBotEnabled, withBotSkip, withBotWorktree, withBotWorktreeDone,
	withBotWorktreePullRequest, withBotWorktreeStarted, withoutBotSkip,
} from "../../shared/bots";
import type { CreatePullRequestRequest, CreatePullRequestResult } from "../../shared/timber-pr";
import { type IssueCreateResult, isIssueCreateRequest } from "../../shared/issue-create";
import type { BotSlack } from "../../shared/slack";
import type { Engine } from "../../shared/engine";
import type { ListedIn } from "../../shared/listed-worktree";
import type { Repository, TimberStatus } from "../../shared/model";
import { type BotNotice, isBotNotice } from "../../shared/status-notices";
import { type OpenTerminalRequest, type OpenTerminalResult, pasteProblem } from "../../shared/terminal";
import type { BotWatch } from "../../shared/watch";

/** The part of the engine about bots. */
export type BotCapabilities = Pick<Engine, "listBots" | "checkBot" | "takeBot" | "createIssue" | "verifyBot" | "updateIssue" | "newBot" | "approveBot" | "setBotEnabled" | "botRecords" | "retryBotKey" | "startBotAgent" | "notifyBot" | "openBotPullRequest" | "finishBot">;

/** How an acted take ends when its bot is approved and on: as Timber would for a free issue, or one of its refusals. */
export const BOT_TAKE_ENDINGS = ["taken", "already-claimed", "stale-digest", "failed", "stopped"] as const;
export type BotTakeEnding = typeof BOT_TAKE_ENDINGS[number];

/** One call the mock was asked, oldest first, for tests: the method and what it was given. */
export interface BotCall {
	method: keyof BotCapabilities;
	repository: string;
	args: unknown[];
}

export interface BotControls {
	/** Decide what `timber __app-bot list` answers for a repository from now on, or null for the sample. */
	setBots(repository: string, list: BotRecordList | null): void;
	/** The approvals the mock keeps, by repository. */
	botApprovals(): BotApprovals;
	/** Decide the open issues a bot's check finds: candidates, or matches for a notify bot. A failed check instead, or null for none. */
	setBotIssues(repository: string, bot: string, issues: BotIssue[] | Extract<BotCheck, { outcome: "failed" }> | null): void;
	/** Decide how takes of approved bots end from now on. "taken" at the start. */
	endBotTakes(ending: BotTakeEnding): void;
	/** Decide whether a taken worktree has setup hooks the take did not run. False at the start. */
	setBotSetupSkipped(skipped: boolean): void;
	/** Decide what verifying a worktree answers, or null for not merged. */
	setBotVerify(repository: string, worktree: string, result: BotVerify | null): void;
	/**
	 * Decide whether the pretend Timber reads `slack` blocks, as 0.5.0 does
	 * (true at the start). Off, it acts out an older Timber: the list gives
	 * each bot file with a `slack` block, answer bots too, as invalid with
	 * 0.4.0's error for an unknown key and says `slack: false`, `take
	 * --slack` is unsupported, and so is `createIssue`.
	 */
	setSlackSupport(on: boolean): void;
	/** Decide what `createIssue` answers from now on, or null to make an issue numbered from 101 in the tracker asked, GitHub by default, with every part set. */
	setIssueCreates(result: IssueCreateResult | null): void;
	/** Decide what issue updates answer from now on, or null for one that worked. */
	setIssueUpdates(result: IssueUpdateResult | null): void;
	/** Decide how many commits a worktree has ahead of its base, or null to read its listed counts. */
	setBotCommitsAhead(worktree: string, ahead: number | null): void;
	/** Every bot call asked, oldest first. */
	botCalls(): BotCall[];
	/** The worktrees bots took and the skip lists, as the settings file would keep them. */
	botWorktrees(): { worktrees: BotWorktrees; skips: BotSkips };
	/** Every bot notice shown, oldest first. */
	botNotices(): BotNotice[];
}

interface MockBotOptions {
	/** The repository in the list with this primary checkout, there on disk, or undefined. */
	listed: (path: string) => Repository | undefined;
	/** The worktree the pretend Timber lists with its folder there, or the main process's refusal, ended by `consequence`. */
	listedWorktree: (repository: string, worktree: string, consequence: string) => ListedIn;
	timber: () => TimberStatus;
	/** Add a taken issue's worktree to the pretend disk, as Timber would. */
	addWorktree: (repository: string, path: string, branch: string) => void;
	/** How long a take takes. */
	delay: () => number;
	/** Put a bot's file on the pretend disk of the primary checkout, by its path relative to it, so a file tab and the approval can read it. */
	putFile?: (repository: string, path: string, text: string) => void;
	/** The agents saved now, where they were found, and the agent the repository names. Without it, no bot agent starts. */
	agents?: (repository: string) => Promise<{ agents: readonly AgentSetting[]; locations: readonly AgentLocation[]; pick: RepositoryPick }>;
	/** Start an agent with a prompt, as the pretend terminals start a prompt chop's. */
	openPrompt?: (request: OpenTerminalRequest, text: string) => Promise<OpenTerminalResult>;
	/** The provider rules' choices now. Without it, nothing is said about signing in or follow-ups. */
	agentRules?: () => AgentRuleChoices;
	/** Whether someone other than the bot's owner asked for an issue in Slack. */
	askedByTeammate?: (repository: string, bot: string, key: string) => Promise<boolean>;
	/** Open a pull request, as the pretend `timber pr` does. Without it, no bot opens one. */
	openPullRequest?: (request: CreatePullRequestRequest) => Promise<CreatePullRequestResult>;
}

const noEvent = () => ({ status: null, fields: {}, comment: null });
const events = () => ({ claimed: noEvent(), pr: noEvent(), done: noEvent() });

/** A bot's settings with Timber's defaults, for the sample and New bot. */
function settingsOf(name: string, level: BotLevel, trigger: Partial<NonNullable<BotSettings["trigger"]>>, instructions: string, change: Partial<BotSettings> = {}): BotSettings {
	return {
		name, level, trigger: { label: null, status: null, personField: null, ...trigger },
		claim: level === "notify" ? { kind: "none" } : { kind: "assignee" },
		agent: null, workflow: null, cap: 2, everyMs: 300_000, draft: true, tracker: null, events: events(), slack: null, instructions, ...change,
	};
}

/** An answer bot's settings as Timber lists one: no level or trigger, and Timber's defaults for the rest. */
function answerSettingsOf(name: string, slack: Omit<BotSlack, "mode">, instructions: string): BotSettings {
	return { ...settingsOf(name, "start", {}, instructions), level: null, trigger: null, claim: { kind: "none" }, slack: { mode: "answer", ...slack } };
}

/** A watch bot's settings as Timber lists one: no level or trigger, a `slack` block of mode watch, and its `watch` block. */
function watchSettingsOf(name: string, slack: Omit<BotSlack, "mode">, watch: BotWatch, instructions: string): BotSettings {
	return { ...settingsOf(name, "start", {}, instructions), level: null, trigger: null, claim: { kind: "none" }, slack: { mode: "watch", ...slack }, watch };
}

/** A `watch` block as a file writes it. */
function watchFileLines({ timezone, files, jobs }: BotWatch): string[] {
	const lines = ["watch:", `  timezone: ${timezone}`, "  files:", ...files.map(file => `    - ${file}`), "  jobs:"];
	for (const [name, job] of Object.entries(jobs)) {
		lines.push(`    ${name}:`, `      cron: "${job.cron}"`, `      run: [${job.run.join(", ")}]`, ...(job.agent ? ["      agent: true"] : []), `      post: [${job.post.join(", ")}]`);
	}
	return lines;
}

const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const everyDay = { days: numbers(1, 31), months: numbers(1, 12) };

/** The sample's watch bot, its Slack app held on this machine (see ./mock-slack.ts), so only approving and turning it on is left. */
export const SAMPLE_WATCH_APP = { bot: "vulnerability-watch", app: "A0MOCKWATCH", owner: "U0MOCK0001" } as const;
const SAMPLE_WATCH_SCRIPT = "scripts/vulnerabilities.ts";
const SAMPLE_WATCH: BotWatch = {
	timezone: "America/Chicago",
	files: [SAMPLE_WATCH_SCRIPT],
	jobs: {
		daily: { cron: "0 9 * * 1-5", minutes: [0], hours: [9], ...everyDay, weekdays: numbers(1, 5), run: ["bun", SAMPLE_WATCH_SCRIPT], agent: false, post: ["channel"] },
		urgent: { cron: "0 * * * *", minutes: [0], hours: numbers(0, 23), ...everyDay, weekdays: numbers(0, 6), run: ["bun", SAMPLE_WATCH_SCRIPT, "--urgent"], agent: true, post: ["owner"] },
	},
};

/** A `slack` block written one key per line, as Connect Slack needs it. */
function slackLines(slack: BotSlack): string[] {
	const lines = ["slack:", `  mode: ${slack.mode}`];
	if (slack.app !== null) lines.push(`  app: ${slack.app}`);
	if (slack.owner !== null) lines.push(`  owner: ${slack.owner}`);
	if (slack.channels !== null) lines.push(`  channels: [${slack.channels.join(", ")}]`);
	if (!slack.direct) lines.push("  direct: false");
	lines.push("  callers:", ...slack.callers.map(caller => `    - ${caller}`));
	return lines;
}

/** A pretend digest: the same text gives the same digest, so a sample stays approved across a reload of its list. */
function digestOf(text: string): string {
	let hash = 0x811c9dc5;
	const parts: string[] = [];
	for (let round = 0; round < 8; round += 1) {
		for (const character of `${round}:${text}`) hash = Math.imul(hash ^ character.charCodeAt(0), 0x01000193) >>> 0;
		parts.push(hash.toString(16).padStart(8, "0"));
	}
	return parts.join("");
}

const WORKFLOW_DIGEST = digestOf("workflow");

/** A bot's file as Timber's templates write one: settings in front matter, then the instructions. */
export function botFileText(settings: BotSettings): string {
	// An answer or watch bot has no level or trigger: only its agent, its blocks, and its instructions come from the file.
	const lines = settings.level === null || settings.trigger === null ? optionalLines(settings, "agent") : watchingLines({ ...settings, level: settings.level, trigger: settings.trigger });
	if (settings.watch !== undefined) lines.push(...watchFileLines(settings.watch));
	if (settings.slack !== null) lines.push(...slackLines(settings.slack));
	return ["---", ...lines, "---", settings.instructions, ""].join("\n");
}

/** The settings of a file that are written only when set, such as `agent: <name>`. */
const optionalLines = (settings: BotSettings, ...names: ("agent" | "workflow")[]) => names.flatMap(name => settings[name] === null ? [] : [`${name}: ${settings[name]}`]);

/** The settings of a bot that watches the tracker: its level, trigger, claim, and the rest. */
function watchingLines(settings: BotSettings & { level: BotLevel; trigger: NonNullable<BotSettings["trigger"]> }): string[] {
	const { trigger, claim } = settings;
	const lines = [`level: ${settings.level}`, "trigger:"];
	if (trigger.label !== null) lines.push(`  label: ${trigger.label}`);
	if (trigger.status !== null) lines.push(`  column: ${trigger.status}`);
	if (trigger.personField !== null) lines.push(`  field: { ${trigger.personField.name}: me }`);
	lines.push(`claim: ${claim.kind === "label" ? `{ label: ${claim.label} }` : claim.kind === "field" ? `{ field: ${claim.field} }` : claim.kind}`);
	lines.push(...optionalLines(settings, "agent", "workflow"), `cap: ${settings.cap}`, `every: ${settings.everyMs / 60_000}m`);
	if (settings.level === "pr") lines.push(`draft: ${settings.draft}`);
	return lines;
}

/** The sample's invalid file, with the misspelled key Timber names in its error. */
const BROKEN_TEXT = "---\nlevel: start\ntrigger:\n  label: bot:docs\ncolum: Ready\n---\nFix the docs.\n";

function entryOf(repository: string, settings: BotSettings): BotEntry {
	return { name: settings.name, path: `${repository}/.timber/bots/${settings.name}.md`, digest: digestOf(JSON.stringify(settings)), workflowDigest: WORKFLOW_DIGEST, settings, error: null };
}

/** What each template writes, as Timber's table gives it. */
const TEMPLATES: Record<string, (name: string) => BotSettings> = {
	"bug-fixer": name => settingsOf(name, "start", { label: "bot:bug" }, "You fix small bugs. Reproduce with a failing test first, make the smallest fix, and stop if it does not reproduce."),
	"security-fixer": name => settingsOf(name, "start", { label: "bot:security" }, "Patch the vulnerability or bump to a safe version, test it, and cite the CVE."),
	"dependency-bump": name => settingsOf(name, "pr", { label: "bot:deps" }, "Bump the dependency, fix what breaks, and run the tests."),
	"docs-fixer": name => settingsOf(name, "pr", { label: "bot:docs" }, "Fix the docs only. Change no code."),
	planner: name => settingsOf(name, "stage", { label: "bot:plan" }, "Write PLAN.md in the worktree. Write no code."),
	"review-watcher": name => settingsOf(name, "notify", { status: "In Review", personField: { name: "Initial Reviewer" } }, ""),
	"column-picker": name => settingsOf(name, "start", { status: "Ready for dev" }, "You fix small bugs. Reproduce with a failing test first, make the smallest fix, and stop if it does not reproduce."),
};

/** The pretend Slack app of the sample's `slack-fixer`, held on this machine (see ./mock-slack.ts), so it lists as connected. */
export const SAMPLE_SLACK_APP = { bot: "slack-fixer", app: "A0MOCKFIX1", owner: "U0MOCK0001" } as const;

/** The sample billing repository's `pr` bot, on Bitbucket with Jira issues, whose pull request is opened and whose merge is checked there (issue 763). */
export const SAMPLE_BITBUCKET_BOT = "invoice-fixer";

/**
 * The sample Timber repository has a valid start bot, a notify bot, a file
 * Timber refuses, and a bot in each Slack state the file decides:
 * `slack-triage` (issue mode, no app yet: not connected), `slack-fixer`
 * (issue mode, its app held here: connected), `slack-teammate` (issue mode,
 * a teammate's app: owned elsewhere), and `slack-helper` (answer mode),
 * and a watch bot, `vulnerability-watch`, whose app is held here.
 * Billing, on Bitbucket, has one `pr` bot. The others have none.
 */
export function sampleBots(repository: string): BotRecordList {
	if (repository === "/work/billing") {
		const invoiceFixer = settingsOf(SAMPLE_BITBUCKET_BOT, "pr", { label: "bot:invoice" }, "Fix small invoice bugs. Reproduce with a failing test first.", {
			tracker: "jira",
			events: { claimed: noEvent(), pr: { status: "In Review", fields: {}, comment: "Pull request {pr.url} by {bot}." }, done: { status: "Done", fields: {}, comment: "Merged in {pr.url}." } },
		});
		return { state: "listed", bots: [entryOf(repository, invoiceFixer)], slack: true };
	}
	if (repository !== "/work/timber") return { state: "listed", bots: [], slack: true };
	const broken: BotEntry = {
		name: "broken", path: `${repository}/.timber/bots/broken.md`, digest: digestOf("broken"), workflowDigest: "", settings: null,
		error: "Unknown key \"colum\" in the settings. Use level, trigger, claim, agent, workflow, cap, every, draft, tracker, columns, fields, comment.",
	};
	const bugFixer = settingsOf("bug-fixer", "start", { label: "bot:bug" }, "You fix small bugs. Reproduce with a failing test first.", {
		claim: { kind: "label", label: "bot:taken" },
		events: { claimed: { status: "In Progress", fields: {}, comment: "Picked up by {bot} on {machine}." }, pr: noEvent(), done: { status: "Done", fields: {}, comment: "Merged in {pr.url}." } },
	});
	const watcher = settingsOf("review-watcher", "notify", { status: "In Review" }, "", { everyMs: 600_000 });
	const callers = ["U0MOCK0001", "U0MOCK0002"];
	const issueBot = (name: string, label: string, app: string | null, owner: string | null) =>
		settingsOf(name, "start", { label }, "Fix what the Slack message reports. Reproduce it first.", { slack: { mode: "issue", app, owner, channels: null, direct: true, callers } });
	const slackBots = [
		issueBot(SAMPLE_SLACK_APP.bot, "bot:slack-fix", SAMPLE_SLACK_APP.app, SAMPLE_SLACK_APP.owner),
		answerSettingsOf("slack-helper", { app: null, owner: null, channels: ["C0MOCKHELP"], direct: true, callers }, "Answer questions about this repository. Change nothing."),
		issueBot("slack-teammate", "bot:slack-team", "A0MOCKTEAM", "U0MOCK0009"),
		issueBot("slack-triage", "bot:slack", null, null),
		watchSettingsOf(SAMPLE_WATCH_APP.bot, { app: SAMPLE_WATCH_APP.app, owner: SAMPLE_WATCH_APP.owner, channels: ["C0MOCKSEC0"], direct: false, callers: [] }, SAMPLE_WATCH,
			"Keep the findings that reach code this repository runs. Answer with their IDs."),
	];
	return { state: "listed", bots: [broken, entryOf(repository, bugFixer), entryOf(repository, watcher), ...slackBots.map(settings => entryOf(repository, settings))], slack: true };
}

/** What Timber 0.4.0 says of a bot file with a `slack` block (its src/bots/file.ts): it knows no such key. */
export const OLD_TIMBER_SLACK_ERROR = "Unknown key \"slack\" in the settings. Use level, trigger, claim, agent, workflow, cap, every, draft, tracker, columns, fields, comment.";

/** A list as a Timber older than `slack` blocks gives it: each bot file with one is invalid, answer bots too, and `slack: false`. */
function withoutSlack(list: BotRecordList): BotRecordList {
	if (list.state !== "listed") return list;
	const bots = list.bots.map((bot): BotEntry => bot.settings?.slack == null ? bot : { ...bot, settings: null, error: OLD_TIMBER_SLACK_ERROR });
	return { state: "listed", bots, slack: false };
}

/** The key and link of the `number`th issue the pretend tracker made, as the sample issues have them. */
function madeIssue(tracker: BotTracker, number: number): { key: string; url: string } {
	if (tracker === "jira") return { key: `TIM-${number}`, url: `https://example.atlassian.net/browse/TIM-${number}` };
	if (tracker === "linear") return { key: `API-${number}`, url: `https://linear.app/example/issue/API-${number}` };
	return { key: String(number), url: `https://github.com/example/timber/issues/${number}` };
}

/**
 * Bots acted out in memory, for the browser build and tests. As the main
 * process does, a repository must be in the list and Timber must be ready,
 * a take runs only for a bot that is on and approved here, and nothing is
 * written to a tracker.
 */
export function createMockBots(options: MockBotOptions): BotCapabilities & BotControls & { writeSlack(repository: string, bot: string, change: (slack: BotSlack) => Partial<Pick<BotSlack, "app" | "owner" | "callers">>): void; isWatch(repository: string, bot: string): boolean } {
	const { listed, listedWorktree, timber, addWorktree, delay } = options;
	const lists = new Map<string, BotRecordList>();
	const issues = new Map<string, BotIssue[] | Extract<BotCheck, { outcome: "failed" }>>();
	const verifies = new Map<string, BotVerify>();
	const calls: BotCall[] = [];
	let approvals: BotApprovals = {};
	let takeEnding: BotTakeEnding = "taken";
	let updates: IssueUpdateResult | null = null;
	let slackSupport = true;
	let creates: IssueCreateResult | null = null;
	let created = 100;
	let taken = 0;
	let setupSkipped = false;
	let links: BotWorktrees = {};
	let skips: BotSkips = {};
	const notices: BotNotice[] = [];
	const ahead = new Map<string, number>();
	/** The issues each bot's last check offered, as the main process keeps them for a take. */
	const offered = new Map<string, Map<string, BotIssue>>();
	/** The keys taken, by repository, which a check counts as claimed from then on, as a linked worktree is for Timber. */
	const claimed = new Map<string, Set<string>>();

	/** Put each listed bot's file on the pretend disk, as it would be in the primary checkout. */
	const putFiles = (repository: string, list: BotRecordList) => {
		if (list.state !== "listed" || options.putFile === undefined) return;
		for (const bot of list.bots) {
			if (!bot.path.startsWith(`${repository}/`)) continue;
			options.putFile(repository, bot.path.slice(repository.length + 1), bot.settings === null ? (bot.name === "broken" ? BROKEN_TEXT : "---\nlevel: start\n---\n") : botFileText(bot.settings));
			for (const file of bot.settings?.watch?.files ?? []) options.putFile(repository, file, "// Prints what it found as JSON.\n");
		}
	};
	const listOf = (repository: string): BotRecordList => {
		if (!lists.has(repository)) {
			const sample = sampleBots(repository);
			lists.set(repository, sample);
			putFiles(repository, sample);
		}
		return lists.get(repository)!;
	};
	const entryNamed = (repository: string, name: string): BotEntry | null => {
		const list = listOf(repository);
		return list.state === "listed" ? list.bots.find(bot => bot.name === name) ?? null : null;
	};
	const note = (method: keyof BotCapabilities, repository: string, ...args: unknown[]) => void calls.push({ method, repository, args: structuredClone(args) });
	const problemOf = (repository: string): { reason: "not-listed" | "timber-not-ready" | "unsupported"; message: string } | null => {
		if (!listed(repository)) return { reason: "not-listed", message: `${repository} is not a repository in the app's list.` };
		if (timber().state !== "ready") return { reason: "timber-not-ready", message: "Timber is not ready." };
		return listOf(repository).state === "unsupported" ? { reason: "unsupported", message: UNSUPPORTED_BOTS_MESSAGE } : null;
	};
	const wait = async () => {
		const milliseconds = delay();
		if (milliseconds > 0) await new Promise(resolve => setTimeout(resolve, milliseconds));
	};
	/** An update that changed nothing but what it asked for: its tracker (GitHub by default), a comment it carried, and its assignee. The engine sets the board's other fields (./mock-issue-fields.ts). */
	const doneUpdate = (key: string, update?: IssueUpdate): IssueUpdateResult => ({
		outcome: "updated", key, tracker: update?.tracker ?? "github", status: { outcome: "not-asked", name: null }, labels: { added: [], removed: [] }, comment: typeof update?.comment === "string" ? "added" : "not-asked", fields: [],
		assignee: typeof update?.assignee === "string" ? { outcome: "set", id: update.assignee === "none" ? null : update.assignee } : { outcome: "not-asked", id: null },
		...FIELD_PARTS_NOT_ASKED,
	});

	/** The `pr` bot that took a worktree, on and approved, as the main process requires one before its own pull request and done. */
	function prBotOf(repository: string, worktree: string, consequence: string): { ok: true; link: BotWorktree; settings: BotSettings } | { ok: false; message: string } {
		const problem = problemOf(repository);
		if (problem) return { ok: false, message: `${problem.message} ${consequence}` };
		const link = botRecordsOf(links, skips, repository).worktrees.find(each => each.worktree === worktree);
		if (link === undefined) return { ok: false, message: `${worktree} is not a worktree a bot took here. ${consequence}` };
		const entry = entryNamed(repository, link.bot);
		if (entry?.settings == null) return { ok: false, message: `${link.bot} is not a valid bot listed for this repository now. ${consequence}` };
		if (botApproval(approvals, repository, link.bot, entry.digest, entry.workflowDigest) !== "approved") return { ok: false, message: `${link.bot} changed since it was approved. Approve it again in the Bots view, then turn it on again. ${consequence}` };
		if (!(savedBot(approvals, repository, link.bot)?.on ?? false)) return { ok: false, message: `${link.bot} is off on this machine. ${consequence}` };
		if (entry.settings.level !== "pr") return { ok: false, message: `${link.bot} is ${entry.settings.level === null ? entry.settings.watch === undefined ? "an answer" : "a watch" : `a ${entry.settings.level}`} bot, and only a pr bot opens pull requests and marks its issue done. ${consequence}` };
		return { ok: true, link, settings: entry.settings };
	}

	/** Send a bot's `pr` or `done` event as the main process does, with the mock's host name. */
	async function sendEvent(repository: string, link: BotWorktree, settings: BotSettings, event: "pr" | "done", prUrl: string): Promise<IssueUpdateResult | null> {
		const update = botEventUpdate(settings, link, event, { prUrl, machine: "mock-machine" });
		if (update === null) return null;
		note("updateIssue", repository, link.key, update);
		return structuredClone(updates ?? doneUpdate(link.key));
	}

	/** A take as Timber would end it, before the main process keeps what it left. With `slack`, as `take --slack`: the trigger is not asked about, and only an issue-mode bot may. */
	async function take(repository: string, name: string, key: string, slack: boolean): Promise<BotTake> {
		const failed = (reason: Extract<BotTake, { outcome: "failed" }>["reason"], message: string): BotTake => ({ outcome: "failed", reason, message, worktree: null, released: false, update: null });
		const problem = problemOf(repository);
		if (problem) return failed(problem.reason, problem.message);
		const saved = savedBot(approvals, repository, name);
		if (saved === null || !saved.on || saved.approved === null) return { outcome: "not-approved", message: `${name} is ${saved?.on ? "not approved" : "off"} on this machine. Nothing was run.` };
		// Commander refuses an option an older Timber lacks before anything else.
		if (slack && !slackSupport) return failed("unsupported", UNSUPPORTED_SLACK_TAKE_MESSAGE);
		await wait();
		const entry = entryNamed(repository, name);
		const refusal = refusalOf(entry, slack);
		if (refusal !== null) return failed("failed", `timber __app-bot take ${name} ${key} failed: ${refusal}`);
		if (entry === null || entry.digest !== saved.approved.digest || entry.workflowDigest !== saved.approved.workflowDigest) {
			return { outcome: "stale-digest", bot: name, key, message: "The bot file or its workflow settings changed since they were approved; approve them again. Nothing was read or written." };
		}
		return ended(repository, name, key);
	}

	/** Why Timber refuses a take for this bot before anything else, or null: `--slack` for a bot not in issue mode, or a notify bot. */
	function refusalOf(entry: BotEntry | null, slack: boolean): string | null {
		if (slack && entry?.settings?.slack?.mode !== "issue") return "take --slack needs a bot with slack mode issue.";
		return entry?.settings?.level === "notify" ? "A notify bot only alerts; it takes no issue." : null;
	}

	/** How a take that Timber would go on with ends, as `endBotTakes` says. */
	function ended(repository: string, name: string, key: string): BotTake {
		switch (takeEnding) {
			case "already-claimed": return { outcome: "already-claimed", bot: name, key };
			case "stale-digest": return { outcome: "stale-digest", bot: name, key, message: "The bot file or its workflow settings changed since they were approved; approve them again. Nothing was read or written." };
			case "failed": return { outcome: "failed", reason: "failed", message: `timber __app-bot take ${name} ${key} failed: A branch named ${key}-issue already exists. The claim was removed again.`, worktree: null, released: true, update: null };
			case "stopped": return { outcome: "failed", reason: "stopped", message: `timber __app-bot take ${name} ${key} in ${repository} was stopped before it finished. The issue may be claimed; put it on the skip list.`, worktree: null, released: false, update: null };
			default: {
				taken += 1;
				const branch = `${key.toLowerCase()}-issue-${taken}`;
				const path = `${repository}-worktrees/${branch}`;
				addWorktree(repository, path, branch);
				if (!claimed.has(repository)) claimed.set(repository, new Set());
				claimed.get(repository)!.add(key);
				return { outcome: "taken", bot: name, key, worktree: { path, branch }, setupSkipped, update: doneUpdate(key) };
			}
		}
	}

	return {
		async createIssue(repository, request) {
			note("createIssue", repository, request);
			if (!listed(repository)) return { outcome: "failed", reason: "failed", message: `${repository} is not a repository in the app's list. No issue was made.` };
			if (timber().state !== "ready") return { outcome: "failed", reason: "failed", message: "Timber is not ready. No issue was made." };
			if (!isIssueCreateRequest(request)) return { outcome: "failed", reason: "refused", message: "The request to make an issue is not complete. No issue was made." };
			if (!slackSupport) return { outcome: "unsupported" };
			await wait();
			if (creates !== null) return structuredClone(creates);
			created += 1;
			const title = request.title.split("\n").map(line => line.trim()).find(line => line !== "")!;
			return { outcome: "created", ...madeIssue(request.tracker ?? "github", created), title, bodyCut: false, labels: [...request.labels ?? []], notSet: [], problem: null };
		},

		async listBots(repository) {
			note("listBots", repository);
			if (!listed(repository)) return { state: "failed", message: `${repository} is not a repository in the app's list.` };
			if (timber().state !== "ready") return { state: "failed", message: "Timber is not ready." };
			const list = slackSupport ? listOf(repository) : withoutSlack(listOf(repository));
			if (list.state !== "listed") return structuredClone(list);
			return { state: "listed", bots: withApprovals(list.bots, approvals, repository), slack: list.slack };
		},

		async checkBot(repository, name, skip) {
			note("checkBot", repository, name, skip);
			const problem = problemOf(repository);
			if (problem) return { outcome: "failed", ...problem };
			const entry = entryNamed(repository, name);
			if (entry?.settings == null) return { outcome: "failed", reason: "failed", message: `timber __app-bot check ${name} failed: No valid bot named ${name} is in .timber/bots.` };
			const found = issues.get(`${repository}\0${name}`) ?? [];
			if (!Array.isArray(found)) return structuredClone(found);
			// The saved skip list counts too, as in the main process.
			skip = [...new Set([...skip, ...botRecordsOf(links, skips, repository).skip[name] ?? []])];
			const notify = entry.settings.level === "notify";
			const taken = claimed.get(repository) ?? new Set<string>();
			const reasonOf = (key: string) => !notify && taken.has(key) ? "claimed" as const : skip.includes(key) ? "skip-list" as const : null;
			const open = found.filter(issue => reasonOf(issue.key) === null);
			offered.set(`${repository}\0${name}`, new Map(open.map(issue => [issue.key, structuredClone(issue)])));
			return {
				outcome: open.length > 0 ? "found" : "none", bot: name, digest: entry.digest, workflowDigest: entry.workflowDigest,
				candidates: notify ? [] : structuredClone(open), matches: notify ? structuredClone(open) : [],
				skipped: found.flatMap(issue => {
					const reason = reasonOf(issue.key);
					return reason === null ? [] : [{ key: issue.key, reason }];
				}),
				truncated: false,
				approval: botApproval(approvals, repository, name, entry.digest, entry.workflowDigest),
				on: savedBot(approvals, repository, name)?.on ?? false,
			};
		},

		async takeBot(repository, name, key, options?: TakeBotOptions): Promise<BotTake> {
			note("takeBot", repository, name, key, ...(options === undefined ? [] : [options]));
			const took = await take(repository, name, key, options?.slack === true);
			// As the main process keeps them: the worktree a take made, and a failed issue on the skip list.
			const worktree = took.outcome === "taken" || took.outcome === "failed" ? took.worktree : null;
			if (worktree !== null) {
				const issue = offered.get(`${repository}\0${name}`)?.get(key) ?? options?.issue;
				const link: BotWorktree = { worktree: worktree.path, branch: worktree.branch, bot: name, key, title: issue?.title ?? "", url: issue?.url ?? "", started: false };
				links = withBotWorktree(links, repository, link);
			}
			if (took.outcome === "failed" && took.reason !== "not-listed" && took.reason !== "timber-not-ready") skips = withBotSkip(skips, repository, { bot: name, key });
			return took;
		},

		async botRecords(repository) {
			note("botRecords", repository);
			return listed(repository) ? structuredClone(botRecordsOf(links, skips, repository)) : { worktrees: [], skip: {} };
		},

		async retryBotKey(repository, name, key) {
			note("retryBotKey", repository, name, key);
			if (!listed(repository)) return { ok: false, message: `${repository} is not a repository in the app's list.` };
			skips = withoutBotSkip(skips, repository, { bot: name, key });
			return { ok: true };
		},

		async startBotAgent(request) {
			note("startBotAgent", request.repository, structuredClone(request));
			if (options.agents === undefined || options.openPrompt === undefined) return { outcome: "unsupported", message: "Bot agents cannot start here. Nothing was started." };
			if (!isBotOperand(request.repository) || !isBotOperand(request.worktree)) return { outcome: "failed", message: "The request to start a bot's agent is not complete. Nothing was started." };
			const { repository, worktree } = request;
			const link = botRecordsOf(links, skips, repository).worktrees.find(each => each.worktree === worktree);
			if (link === undefined) return { outcome: "failed", message: `${worktree} is not a worktree a bot took here. Nothing was started.` };
			const entry = entryNamed(repository, link.bot);
			if (entry?.settings == null) return { outcome: "failed", message: `${link.bot} is not a valid bot listed for this repository now. Nothing was started.` };
			if (botApproval(approvals, repository, link.bot, entry.digest, entry.workflowDigest) !== "approved") {
				return { outcome: "failed", message: `${link.bot} changed since it was approved. Approve it again in the Bots view, then start its agent. Nothing was started.` };
			}
			const { agents, locations, pick } = await options.agents(repository);
			const agent = botAgent(link.bot, entry.settings.agent, agents, locations, pick);
			if (!agent.ok) return { outcome: "not-configured", message: agent.message };
			if (request.byPerson !== true) {
				const why = whyAppStartsNoAgent(agent.agent, programByName, options.agentRules?.() ?? { agentFollowUpsOff: [], agentSignInKinds: {} }, await options.askedByTeammate?.(repository, link.bot, link.key) ?? false);
				if (why !== null) return { outcome: "failed", message: why };
			}
			const text = botPrompt(entry.settings, { key: link.key, title: link.title, url: link.url });
			const problem = pasteProblem(text);
			if (problem !== null) return { outcome: "failed", message: `The prompt of ${link.bot} cannot be sent to an agent: ${problem} Nothing was started.` };
			const opened = await options.openPrompt({ repository, worktree, cols: request.cols, rows: request.rows, agent: agent.agent.name }, text);
			if (opened.outcome === "opened") links = withBotWorktreeStarted(links, repository, worktree);
			return opened;
		},

		async openBotPullRequest(request): Promise<BotPullRequestResult> {
			note("openBotPullRequest", request.repository, structuredClone(request));
			const consequence = "No pull request was opened.";
			if (options.openPullRequest === undefined) return { outcome: "failed", message: `Bots cannot open pull requests here. ${consequence}` };
			const found = prBotOf(request.repository, request.worktree, consequence);
			if (!found.ok) return { outcome: "failed", message: found.message };
			const { link, settings } = found;
			if (link.pullRequest !== undefined) return { outcome: "failed", message: `${link.worktree} already has the pull request ${link.pullRequest}. ${consequence}` };
			const there = listedWorktree(request.repository, link.worktree, consequence);
			if (!there.ok) return { outcome: "failed", message: there.message };
			const counts = there.worktree.baseCounts;
			const commits = ahead.get(link.worktree) ?? (counts?.kind === "counted" ? counts.ahead : null);
			if (commits === 0) return { outcome: "no-commits", message: `${link.branch} has no commits ahead of its base, so no pull request was opened.` };
			const opened = await options.openPullRequest(botPullRequestRequest(request.repository, link, settings));
			if (opened.outcome !== "created" && opened.outcome !== "exists") return { outcome: "failed", message: opened.failure.diagnostic };
			links = withBotWorktreePullRequest(links, request.repository, link.worktree, opened.url);
			const update = await sendEvent(request.repository, link, settings, "pr", opened.url);
			return { outcome: "opened", pullRequest: { number: opened.number, url: opened.url }, created: opened.outcome === "created", update };
		},

		async finishBot(request): Promise<BotFinishResult> {
			note("finishBot", request.repository, structuredClone(request));
			const consequence = "Nothing was written.";
			const found = prBotOf(request.repository, request.worktree, consequence);
			if (!found.ok) return { outcome: "failed", message: found.message };
			const { link, settings } = found;
			if (link.done === true) return { outcome: "failed", message: `${link.key} is already done. ${consequence}` };
			if (link.pullRequest === undefined) return { outcome: "failed", message: `${link.worktree} has no pull request kept for ${link.bot}. ${consequence}` };
			const verified: BotVerify = structuredClone(verifies.get(`${request.repository}\0${link.worktree}`) ?? { outcome: "not-merged", pullRequest: null });
			if (verified.outcome === "not-merged") return { outcome: "not-merged" };
			if (verified.outcome === "failed") return { outcome: "failed", message: verified.message };
			if (verified.pullRequest.url !== link.pullRequest) {
				return { outcome: "failed", message: `Timber found the pull request ${verified.pullRequest.url}, not ${link.pullRequest} that ${link.bot} opened. ${consequence}` };
			}
			if (verified.outcome === "mismatch") return { outcome: "mismatch", pullRequest: verified.pullRequest, mismatched: verified.mismatched };
			const update = await sendEvent(request.repository, link, settings, "done", verified.pullRequest.url);
			if (botEventSent(update)) links = withBotWorktreeDone(links, request.repository, link.worktree);
			return { outcome: "done", pullRequest: verified.pullRequest, update };
		},

		async notifyBot(notice) {
			if (isBotNotice(notice)) notices.push(structuredClone(notice));
		},
		async verifyBot(repository, name, worktree) {
			note("verifyBot", repository, name, worktree);
			const problem = problemOf(repository);
			if (problem) return { outcome: "failed", ...problem, pullRequest: null };
			return structuredClone(verifies.get(`${repository}\0${worktree}`) ?? { outcome: "not-merged", pullRequest: null });
		},

		async updateIssue(repository, key, update) {
			note("updateIssue", repository, key, update);
			const problem = problemOf(repository);
			if (problem) return { outcome: "failed", ...problem, detail: null };
			if (!isIssueUpdate(update)) return { outcome: "failed", reason: "refused", message: "The request to update an issue is not complete. Nothing was written.", detail: null };
			return structuredClone(updates ?? doneUpdate(key, update));
		},

		async newBot(repository, template, name) {
			note("newBot", repository, template, name);
			const problem = problemOf(repository);
			if (problem) return { ok: false, message: problem.message };
			const make = (BOT_TEMPLATES as readonly string[]).includes(template) ? TEMPLATES[template] : undefined;
			if (make === undefined) return { ok: false, message: `Unknown bot template. Use ${BOT_TEMPLATES.join(", ")}. No bot was written.` };
			const list = listOf(repository);
			if (list.state !== "listed") return { ok: false, message: list.state === "failed" ? list.message : UNSUPPORTED_BOTS_MESSAGE };
			if (list.bots.some(bot => bot.name.toLowerCase() === name.toLowerCase())) return { ok: false, message: `A bot named ${name} already exists in .timber/bots. No bot was written.` };
			const entry = entryOf(repository, make(name));
			lists.set(repository, { ...list, bots: [...list.bots, entry].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0) });
			putFiles(repository, { state: "listed", bots: [entry], slack: list.slack });
			return { ok: true, path: entry.path };
		},

		async approveBot(repository, name, digest, workflowDigest) {
			note("approveBot", repository, name, digest, workflowDigest);
			if (!listed(repository)) return { ok: false, message: `${repository} is not a repository in the app's list.` };
			if (!isBotDigest(digest) || !isBotDigest(workflowDigest)) return { ok: false, message: `Timber gave no digest to approve for ${name}. Nothing was saved.` };
			approvals = withBotApproval(approvals, repository, name, { digest, workflowDigest });
			return { ok: true };
		},

		async setBotEnabled(repository, name, on) {
			note("setBotEnabled", repository, name, on);
			if (!listed(repository)) return { ok: false, message: `${repository} is not a repository in the app's list.` };
			approvals = withBotEnabled(approvals, repository, name, on);
			return { ok: true };
		},

		/**
		 * Write a connected app and its owner into a bot's `slack` block, as
		 * Connect Slack's finish does (./mock-slack.ts): the file changes, so
		 * its digest does, and a bot whose old pair was approved is approved
		 * with the new one. A bot with no `slack` block is left as it is.
		 */
		isWatch: (repository, bot) => entryNamed(repository, bot)?.settings?.watch !== undefined,
		writeSlack(repository, bot, change) {
			const list = listOf(repository);
			const entry = entryNamed(repository, bot);
			if (list.state !== "listed" || entry?.settings?.slack == null) return;
			const changed = entryOf(repository, { ...entry.settings, slack: { ...entry.settings.slack, ...change(entry.settings.slack) } });
			if (botApproval(approvals, repository, bot, entry.digest, entry.workflowDigest) === "approved") approvals = withBotApproval(approvals, repository, bot, { digest: changed.digest, workflowDigest: changed.workflowDigest });
			lists.set(repository, { ...list, bots: list.bots.map(each => each.name === bot ? changed : each) });
			putFiles(repository, { state: "listed", bots: [changed], slack: list.slack });
		},

		setSlackSupport(on) {
			slackSupport = on;
		},

		setIssueCreates(result) {
			creates = result === null ? null : structuredClone(result);
		},

		setBots(repository, list) {
			if (list === null) lists.delete(repository);
			else {
				lists.set(repository, structuredClone(list));
				putFiles(repository, list);
			}
		},
		botApprovals: () => structuredClone(approvals),
		setBotIssues(repository, bot, found) {
			if (found === null) issues.delete(`${repository}\0${bot}`);
			else issues.set(`${repository}\0${bot}`, structuredClone(found));
		},
		endBotTakes(ending) {
			takeEnding = ending;
		},
		setBotSetupSkipped(skipped) {
			setupSkipped = skipped;
		},
		setBotVerify(repository, worktree, result) {
			if (result === null) verifies.delete(`${repository}\0${worktree}`);
			else verifies.set(`${repository}\0${worktree}`, structuredClone(result));
		},
		setIssueUpdates(result) {
			updates = structuredClone(result);
		},
		setBotCommitsAhead(worktree, commits) {
			if (commits === null) ahead.delete(worktree);
			else ahead.set(worktree, commits);
		},
		botCalls: () => structuredClone(calls),
		botWorktrees: () => structuredClone({ worktrees: links, skips }),
		botNotices: () => structuredClone(notices),
	};
}
