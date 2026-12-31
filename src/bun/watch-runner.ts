import type { AgentSetting } from "../shared/agent";
import type { AgentLookup } from "../shared/agent-lookup";
import type { AgentRuleChoices } from "../shared/agent-rules";
import { type BotApprovals, type BotList, type BotSettingResult, type ListedBot, UNSUPPORTED_BOTS_MESSAGE, botApproval, isBotOperand, savedBot } from "../shared/bots";
import { type ProgramOf, whyAppStartsNoAgent } from "../shared/dispatch-offer";
import { messageOf } from "../shared/error-message";
import { answerEnvironment } from "../shared/slack-answer";
import {
	type BotWatch, OWNER_DESTINATION, UNRUN_JOB, type WatchBotRecord, type WatchFinding, type WatchJob, type WatchJobRecord, type WatchJobs, type WatchJobState, type WatchOutput, type WatchRemember,
	destinationsOf, freshFindings, named, noWatchJob, readKeptIds, readWatchOutput, reportedOf, watchAgentPrompt, watchInput, watchMessages, watchRefusal, watchRunRefused, watchText, withRemembered, WATCH_NOT_LISTED,
} from "../shared/watch";
import { nextRun } from "../shared/watch-schedule";
import { type RanOnce, agentRunEnvironment, runOnce } from "./run-agent";
import { readAgentChoice } from "./saved-agents";
import { answerAgent } from "./slack-answer";
import { type SlackApi, SlackError } from "./slack-api";
import type { SlackTokens } from "./slack-tokens";
import type { SavedWatchRecords } from "./watch-records";

/**
 * The jobs of watch bots (issue 1553; see docs/architecture.md, "Watch
 * bots"). A bot runs on this machine only while Timber lists it on, approved
 * as it is now, and this machine holds its Slack app's bot token, so a
 * teammate without it runs nothing. Each list of a repository's bots says
 * which those are, and right before each run the list is read again, so a
 * file or script that changed since it was approved runs nothing.
 *
 * A job is due once its schedule matched since the time used up (`since`),
 * however often it did: one run catches up. One job of a bot runs at a time.
 * Turning a bot off forgets its `since`, so turning it on catches up
 * nothing; a bot that is only unlisted, changed, or not connected keeps it.
 *
 * Nothing here logs findings, messages, or what a command or agent printed.
 */

/** How long a command, or an agent job's agent, may run. */
export const WATCH_RUN_MS = 5 * 60_000;
/** The longest wait between looks at the schedule, so a machine that slept or a clock that moved is caught up soon. */
const WATCH_TICK_MS = 30_000;
/** How long after a list that failed the job is tried again. */
export const WATCH_RETRY_MS = 60_000;
/**
 * How soon a repository is listed again while a bot of it that was scheduled
 * cannot be followed. Each try that still cannot doubles the wait, up to the
 * longest, so a bot deleted for good costs little.
 */
export const WATCH_RELIST_MS = 5 * 60_000;
const WATCH_RELIST_LONGEST_MS = 60 * 60_000;
const OUTPUT_BYTES = 1024 * 1024;
const ERROR_BYTES = 8 * 1024;

export interface WatchRunnerOptions {
	/** The repository's bots as they are now; the same list is handed to `sync`. */
	listBots: (repository: string) => Promise<BotList>;
	isListed: (repository: string) => Promise<boolean>;
	approvals: () => Promise<BotApprovals>;
	tokens: Pick<SlackTokens, "bot">;
	api: Pick<SlackApi, "post">;
	records: SavedWatchRecords;
	/** The agents saved in Settings. */
	agents: () => Promise<readonly AgentSetting[]>;
	/** Where an agent's executable is, looked for as its session will look for it. */
	locate: (agent: AgentSetting) => AgentLookup;
	repositoryAgent: (checkout: string) => Promise<string | null>;
	/** The registry agent a command runs, and what the person chose in Settings, for the provider rules. */
	programOf: ProgramOf;
	agentRules: () => Promise<AgentRuleChoices>;
	/** A repository's job states changed. */
	changed: (repository: string) => void;
	/** A bot turned out to need approval: its row should be read again. */
	outdated: (repository: string) => void;
	environment?: Record<string, string | undefined>;
	platform?: NodeJS.Platform;
	now?: () => number;
	/** Run `task` after `milliseconds`, returning what calls it off. */
	schedule?: (task: () => void, milliseconds: number) => () => void;
	/** How long a command or agent may run. Tests shorten it. */
	timeoutMilliseconds?: number;
	log?: (line: string) => void;
}

export interface WatchRunner {
	/** A repository's bots were listed. A list that failed changes nothing. */
	sync(repository: string, list: BotList): void;
	/** A bot was turned off or disconnected: stop what it runs, and catch up nothing later. */
	drop(repository: string, bot: string): void;
	/** A repository left the list. */
	forget(repository: string): void;
	/** Stop everything, at quit. What was due runs when the app opens again. */
	stopAll(): void;
	jobs(repository: string): Promise<WatchJobs>;
	/** Run one job now, or after the bot's job that runs. */
	runNow(repository: string, bot: string, job: string): Promise<BotSettingResult>;
}

/** What a bot needs to run, from a list that said it may. */
interface Listed {
	watch: BotWatch;
	channels: readonly string[];
	agent: string | null;
	instructions: string;
	app: string;
	digest: string;
	workflowDigest: string;
}

interface Running {
	job: string;
	kills: Set<() => void>;
	stopped: boolean;
}

interface Entry extends Listed {
	repository: string;
	name: string;
	/** Whether the last list said it may run. */
	ready: boolean;
	/** The records were read, so the schedule can be looked at. */
	record: WatchBotRecord | null;
	/** When each job was last refused, in memory only, so it waits for its next time and its saved `since` still catches up later. */
	refusedAt: Map<string, number>;
	/** Not before this, after a list that failed. */
	retryAt: number;
	/** Jobs the person asked to run. */
	asked: Set<string>;
	running: Running | null;
	/** Each job's next time after a given one, so it is worked out once. */
	next: Map<string, { from: number; at: number | null }>;
}

/** Why a bot may not run now, or what it runs with. */
type Gate = { ok: true; listed: Listed; botToken: string; owner: string | null } | { ok: false; why: string; outdated?: true };

/** How one run ended, for the job's record. */
interface Ended {
	failure: string | null;
	failedSources: string[];
}

const NO_OWNER = "The bot has no owner to send to. Connect Slack again.";
const keyOf = (repository: string, bot: string) => `${repository}\0${bot}`;
const ended = (failure: string | null, failedSources: string[] = []): Ended => ({ failure, failedSources });

/** Why a command or agent gave nothing to read, or null. Never what it printed. */
function runProblem(ran: RanOnce, who: string): string | null {
	if (!ran.started) return `${who} could not start: ${ran.message}`;
	if (ran.late) return `${who} was stopped after ${WATCH_RUN_MS / 60_000} minutes.`;
	if (ran.exitCode !== 0) return ran.exitCode === null ? `${who} was ended by a signal.` : `${who} exited with code ${ran.exitCode}.`;
	return ran.out.truncated ? `${who} printed more than ${OUTPUT_BYTES / 1024 / 1024} MiB.` : null;
}

/** The record with one job changed. */
const withJob = (record: WatchBotRecord, job: string, change: Partial<WatchJobRecord>): WatchBotRecord =>
	({ ...record, jobs: { ...record.jobs, [job]: { ...UNRUN_JOB, ...named(record.jobs, job), ...change } } });

/** A record with no job scheduled. The same record when none was. */
function unscheduled(record: WatchBotRecord): WatchBotRecord {
	if (Object.values(record.jobs).every(job => job.since === null)) return record;
	return { ...record, jobs: Object.fromEntries(Object.entries(record.jobs).map(([name, job]) => [name, { ...job, since: null }])) };
}

export function createWatchRunner(options: WatchRunnerOptions): WatchRunner {
	const { listBots, isListed, approvals, tokens, api, records, changed, outdated } = options;
	const environment = options.environment ?? process.env;
	const platform = options.platform ?? process.platform;
	const now = options.now ?? Date.now;
	const log = options.log ?? (line => console.log(line));
	const timeoutMilliseconds = options.timeoutMilliseconds ?? WATCH_RUN_MS;
	const schedule = options.schedule ?? ((task, milliseconds) => {
		const timer = setTimeout(task, milliseconds);
		return () => clearTimeout(timer);
	});
	const entries = new Map<string, Entry>();
	/**
	 * Repositories with a bot that was scheduled here and is not followed now,
	 * as after a start on a branch without its file or with it changed, and
	 * when to list each again and how long it waited. Nothing else may list them
	 * while their bots are out of sight.
	 */
	const relist = new Map<string, { at: number; wait: number }>();
	/** The repositories listed successfully since the app started. */
	const seenLists = new Set<string>();
	let cancel: (() => void) | null = null;
	let quitting = false;

	// ---------------------------------------------------------------------------
	// The schedule

	/** When a job is next due, or null for one that never matches or whose records are not read yet. */
	function dueAt(entry: Entry, name: string): number | null {
		const job = entry.watch.jobs[name]!;
		const since = named(entry.record?.jobs, name)?.since ?? null;
		if (since === null) return null;
		const from = Math.max(since, entry.refusedAt.get(name) ?? since);
		let next = entry.next.get(name);
		if (next?.from !== from) {
			let at: number | null = null;
			try {
				at = nextRun(job, entry.watch.timezone, from);
			} catch {
				log(`Watch: ${entry.name} has a time zone this machine does not know, so ${name} never runs.`);
			}
			next = { from, at };
			entry.next.set(name, next);
		}
		return next.at === null ? null : Math.max(next.at, entry.retryAt);
	}

	/** Schedule each job seen for the first time from now, and pull back a `since` the clock moved behind. */
	function scheduleNew(entry: Entry): void {
		const time = now();
		for (const name of Object.keys(entry.watch.jobs)) {
			const since = named(entry.record!.jobs, name)?.since ?? null;
			if (since !== null && since <= time) continue;
			entry.record = withJob(entry.record!, name, { since: time });
			void records.change(entry.repository, entry.name, record => withJob(record, name, { since: time }));
		}
	}

	/** The job to run now: one the person asked for, else the one due longest. */
	function pick(entry: Entry): string | null {
		const [asked] = entry.asked;
		if (asked !== undefined) return asked;
		const time = now();
		let best: { name: string; at: number } | null = null;
		for (const name of Object.keys(entry.watch.jobs)) {
			const at = dueAt(entry, name);
			if (at !== null && at <= time && (best === null || at < best.at)) best = { name, at };
		}
		return best?.name ?? null;
	}

	/** List again each repository whose time has come, which tells `sync` what may run again. How long until the next. */
	function listAgain(): number {
		let wait = Infinity;
		for (const [repository, next] of relist) {
			if (next.at <= now()) {
				next.wait = Math.min(next.wait * 2, WATCH_RELIST_LONGEST_MS);
				next.at = now() + next.wait;
				void listBots(repository).catch(error => log(`Watch: could not list the bots again: ${messageOf(error)}`));
			}
			wait = Math.min(wait, Math.max(1000, next.at - now()));
		}
		return wait;
	}

	/** Start what is due, and set the timer for what comes next. */
	function tick(): void {
		cancel?.();
		cancel = null;
		if (quitting || (entries.size === 0 && relist.size === 0)) return;
		let wait = Math.min(WATCH_TICK_MS, listAgain());
		for (const entry of entries.values()) {
			if (entry.running !== null || entry.record === null) continue;
			scheduleNew(entry);
			const name = pick(entry);
			if (name !== null) {
				void run(entry, name);
				continue;
			}
			for (const job of Object.keys(entry.watch.jobs)) {
				const at = dueAt(entry, job);
				if (at !== null) wait = Math.min(wait, Math.max(1000, at - now()));
			}
		}
		cancel = schedule(tick, wait);
	}

	// ---------------------------------------------------------------------------
	// Whether a bot may run

	/** What a listed bot runs with, when it may run on this machine. */
	function gateOf(repository: string, name: string, bot: ListedBot | undefined): Gate {
		const slack = bot?.settings?.slack ?? null;
		const held = tokens.bot(repository, name);
		const connected = held !== null && held.botToken !== null && held.app === slack?.app;
		const why = watchRefusal(name, bot, connected);
		if (why !== null) return { ok: false, why, ...(bot?.settings?.watch !== undefined && bot.on && bot.approval !== "approved" ? { outdated: true as const } : {}) };
		const { settings, digest, workflowDigest } = bot!;
		const listed: Listed = { watch: settings!.watch!, channels: slack!.channels ?? [], agent: settings!.agent, instructions: settings!.instructions, app: held!.app, digest, workflowDigest };
		return { ok: true, listed, botToken: held!.botToken!, owner: held!.owner ?? slack!.owner };
	}

	/**
	 * Why another checkout posts for the bot's Slack app, or null: one app, one
	 * poster, so nothing is posted twice. A checkout whose record shows it ran
	 * for the app keeps it while its bot may run, and until its repository is
	 * first listed, so a restart does not change who posts; else the first by
	 * path. A bot renamed, deleted, or changed gives it up, or nothing could
	 * ever post for it again.
	 */
	async function sharedApp(entry: Entry): Promise<string | null> {
		const claims: { repository: string; name: string }[] = [];
		for (const [repository, bots] of Object.entries(await records.all())) {
			for (const [name, record] of Object.entries(bots)) {
				const jobs = Object.values(record.jobs);
				const ran = record.app === entry.app && jobs.some(job => job.since !== null) && jobs.some(job => job.lastRunAt !== null);
				const holds = ran && (entries.get(keyOf(repository, name))?.ready === true || !seenLists.has(repository));
				if (holds && await isListed(repository)) claims.push({ repository, name });
			}
		}
		const candidates = claims.length > 0 ? claims : [...entries.values()].filter(each => each.ready && each.app === entry.app);
		const [first] = candidates.map(each => ({ repository: each.repository, name: each.name, key: keyOf(each.repository, each.name) })).sort((a, b) => a.key < b.key ? -1 : 1);
		if (first === undefined || first.key === keyOf(entry.repository, entry.name)) return null;
		return `${first.name} in ${first.repository} already posts for this Slack app on this machine.`;
	}

	/** Whether the bot is still on, approved as it was run, and connected: read right before posting. */
	async function stillRunnable(entry: Entry, running: Running): Promise<boolean> {
		if (running.stopped || !await isListed(entry.repository)) return false;
		const saved = await approvals();
		if (savedBot(saved, entry.repository, entry.name)?.on !== true || botApproval(saved, entry.repository, entry.name, entry.digest, entry.workflowDigest) !== "approved") return false;
		const held = tokens.bot(entry.repository, entry.name);
		return !running.stopped && held?.botToken != null && held.app === entry.app;
	}

	// ---------------------------------------------------------------------------
	// A run

	async function remember(entry: Entry, change: WatchRemember): Promise<void> {
		if (change.findings.length === 0) return;
		await records.change(entry.repository, entry.name, record => ({ ...record, seen: withRemembered(record.seen, change) }));
	}

	/** Run a program in the primary checkout, without any Slack token, killed when the run is stopped. */
	async function inCheckout(entry: Entry, running: Running, command: readonly string[], env: Record<string, string | undefined>, input: string): Promise<RanOnce> {
		let started: (() => void) | undefined;
		try {
			return await runOnce({
				command, cwd: entry.repository, env: answerEnvironment(env), input, outputBytes: OUTPUT_BYTES, errorBytes: ERROR_BYTES, timeoutMilliseconds, platform,
				onStart: kill => {
					started = kill;
					running.kills.add(kill);
					if (running.stopped) kill();
				},
			});
		} finally {
			// An ended program's process group is never signalled again: the system may have given its number away.
			if (started !== undefined) running.kills.delete(started);
		}
	}

	/** Which of the new findings the job's read-only agent keeps, or why it gave none. */
	async function ask(entry: Entry, running: Running, findings: readonly WatchFinding[]): Promise<{ ok: true; ids: string[] } | { ok: false; why: string }> {
		const failed = (why: string) => ({ ok: false as const, why });
		const choice = await readAgentChoice(options.agents, options.repositoryAgent, options.locate, entry.repository);
		if (!choice.ok) return failed(choice.message);
		const found = answerAgent(entry.name, { agent: entry.agent }, choice, options.locate);
		if (found.kind === "no-mode") return failed(`${found.name} has no read-only mode Timber knows, so no agent ran.`);
		if (found.kind === "unresolved") return failed(found.message);
		// The same check as a bot's own start of an agent.
		const refused = whyAppStartsNoAgent(found.setting, options.programOf, await options.agentRules(), false);
		if (refused !== null) return failed(refused);
		if (running.stopped) return failed("The run was stopped.");
		const ran = await inCheckout(entry, running, found.command, agentRunEnvironment(environment, found.agent, found.setting.configFolder), watchAgentPrompt(entry.instructions, findings));
		const problem = runProblem(ran, "The agent");
		if (problem !== null || !ran.started) return failed(problem ?? "The agent could not start.");
		const ids = readKeptIds(ran.out.text, findings);
		return ids === null ? failed("The agent's answer was not a JSON list of IDs.") : { ok: true, ids };
	}

	/** Post one destination's messages, remembering each once Slack accepted it. Why it stopped, or null. */
	async function postTo(entry: Entry, running: Running, gate: Extract<Gate, { ok: true }>, destination: string, items: readonly { id: string; revision: string; text: string }[]): Promise<string | null> {
		const channel = destination === OWNER_DESTINATION ? gate.owner : destination;
		if (channel === null) return NO_OWNER;
		// After one post that failed, the rest of this destination waits for the next run.
		for (const message of watchMessages(items)) {
			if (!await stillRunnable(entry, running)) return "The bot was turned off or changed, so nothing more was posted.";
			try {
				await api.post(gate.botToken, { channel, text: message.text });
			} catch (error) {
				const invite = error instanceof SlackError && error.code === "not_in_channel" ? " Invite the bot to the channel." : "";
				return `Could not post to ${destination === OWNER_DESTINATION ? "the owner" : destination}: ${messageOf(error)}${invite}`;
			}
			await remember(entry, { kind: "posted", destination, findings: message.items });
		}
		return null;
	}

	/** Post what is new, each destination on its own. The first reason one failed, or null. */
	async function post(entry: Entry, running: Running, gate: Extract<Gate, { ok: true }>, fresh: readonly { finding: WatchFinding; to: string[] }[]): Promise<string | null> {
		let withheld = 0;
		const items = fresh.flatMap(({ finding, to }) => {
			const text = watchText(finding.text);
			if (text === null) withheld += 1;
			return text === null ? [] : [{ id: finding.id, revision: finding.revision, text, to }];
		});
		let failure: string | null = null;
		for (const destination of new Set(items.flatMap(item => item.to))) {
			const problem = await postTo(entry, running, gate, destination, items.filter(item => item.to.includes(destination)));
			failure ??= problem;
		}
		if (withheld === 0) return failure;
		log(`Watch: ${entry.name} had findings that looked like they held a Slack token, so they were not posted.`);
		return failure ?? `${withheld} of the findings looked like they held a Slack token, so they were not posted.`;
	}

	/** Post the output's summary to every destination of the job: there was nothing new. */
	async function postSummary(entry: Entry, running: Running, gate: Extract<Gate, { ok: true }>, job: WatchJob, summary: string): Promise<string | null> {
		const text = watchText(summary);
		if (text === null) return "The summary looked like it held a Slack token, so it was not posted.";
		let failure: string | null = null;
		for (const destination of destinationsOf(job.post, entry.channels)) {
			const channel = destination === OWNER_DESTINATION ? gate.owner : destination;
			if (channel === null) {
				failure ??= NO_OWNER;
				continue;
			}
			if (!await stillRunnable(entry, running)) continue;
			try {
				await api.post(gate.botToken, { channel, text });
			} catch (error) {
				failure ??= `Could not post the summary: ${messageOf(error)}`;
			}
		}
		return failure;
	}

	/** Report a command's output: ask the agent about what is new, post it, or post the summary when nothing is. */
	async function report(entry: Entry, running: Running, gate: Extract<Gate, { ok: true }>, name: string, job: WatchJob, output: WatchOutput): Promise<Ended> {
		await remember(entry, { kind: "seen", findings: output.findings });
		const record = await records.read(entry.repository, entry.name);
		let fresh = freshFindings(record.seen, name, output.findings, finding => destinationsOf(job.post, entry.channels, finding.to));
		if (job.agent && fresh.length > 0) {
			const answer = await ask(entry, running, fresh.map(each => each.finding));
			if (!answer.ok) return ended(answer.why, output.failedSources);
			await remember(entry, { kind: "dropped", job: name, findings: fresh.filter(each => !answer.ids.includes(each.finding.id)).map(each => each.finding) });
			fresh = fresh.filter(each => answer.ids.includes(each.finding.id));
		}
		if (fresh.length > 0) return ended(await post(entry, running, gate, fresh), output.failedSources);
		return ended(output.summary === null ? null : await postSummary(entry, running, gate, job, output.summary), output.failedSources);
	}

	/** Run a job's command and report what it printed. */
	async function work(entry: Entry, running: Running, gate: Extract<Gate, { ok: true }>, name: string): Promise<Ended> {
		const job = entry.watch.jobs[name]!;
		const pair = `${entry.digest} ${entry.workflowDigest}`;
		// New instructions judge old findings again.
		await records.change(entry.repository, entry.name, record => record.approved === pair && record.app === entry.app ? record : {
			...record, approved: pair, app: entry.app,
			seen: record.approved === pair ? record.seen : record.seen.map(seen => ({ ...seen, dropped: {} })),
		});
		const record = await records.read(entry.repository, entry.name);
		const input = watchInput(named(record.jobs, name)?.lastSuccessAt ?? null, reportedOf(record.seen, destinationsOf(job.post, entry.channels)));
		if (running.stopped) return ended(null);
		const ran = await inCheckout(entry, running, job.run, agentRunEnvironment(environment, null, undefined), input);
		const problem = runProblem(ran, "The command");
		if (problem !== null || !ran.started) return ended(problem ?? "The command could not start.");
		const read = readWatchOutput(ran.out.text);
		return read.ok ? report(entry, running, gate, name, job, read.output) : ended(`The output could not be read: ${read.why}.`);
	}

	/** Note that a job ran: its schedule is used up to where it started. */
	async function finished(entry: Entry, name: string, started: number, { failure, failedSources }: Ended): Promise<void> {
		log(`Watch: ${entry.name} ran ${name}${failure === null ? "" : ", which failed"}.`);
		await records.change(entry.repository, entry.name, record => withJob(record, name, {
			since: started, lastRunAt: started, failure, failedSources,
			...(failure === null ? { lastSuccessAt: started } : {}),
		}));
	}

	/** Read the bot's list again and say whether the job may run now. Null when it was stopped or the list failed. */
	async function checked(entry: Entry, running: Running, name: string, byPerson: boolean): Promise<Extract<Gate, { ok: true }> | null> {
		const list = await listBots(entry.repository);
		if (running.stopped) return null;
		if (list.state !== "listed") {
			entry.retryAt = now() + WATCH_RETRY_MS;
			log(`Watch: ${entry.name} did not run ${name}: its file could not be checked.`);
			// The person was told the job started, so its row says why it did not.
			if (byPerson) await records.change(entry.repository, entry.name, record => withJob(record, name, { failure: "The bot's file could not be checked, so nothing was run." }));
			return null;
		}
		let gate = gateOf(entry.repository, entry.name, list.bots.find(bot => bot.name === entry.name));
		const shared = gate.ok ? await sharedApp(entry) : null;
		if (shared !== null) gate = { ok: false, why: shared };
		if (gate.ok) {
			// The job may be gone from a file approved again since.
			return named(gate.listed.watch.jobs, name) === undefined ? null : gate;
		}
		const { why } = gate;
		entry.refusedAt.set(name, now());
		log(`Watch: ${entry.name} did not run ${name}: ${why}`);
		if (gate.outdated) outdated(entry.repository);
		if (byPerson) await records.change(entry.repository, entry.name, record => withJob(record, name, { failure: why }));
		return null;
	}

	async function run(entry: Entry, name: string): Promise<void> {
		const running: Running = { job: name, kills: new Set(), stopped: false };
		entry.running = running;
		const byPerson = entry.asked.delete(name);
		const started = now();
		changed(entry.repository);
		try {
			const gate = await checked(entry, running, name, byPerson);
			if (gate !== null) {
				// A list during the run brings the entry up to date: the run keeps to what was checked.
				const result = await work({ ...entry, ...gate.listed }, running, gate, name);
				// A run stopped by turning the bot off, or at quit, is not noted: nothing of it counts.
				if (!running.stopped) await finished(entry, name, started, result);
			}
		} catch (error) {
			log(`Watch: ${entry.name} could not run ${name}: ${messageOf(error)}`);
			if (!running.stopped) await finished(entry, name, started, ended("The run failed. The app's log says why."));
		} finally {
			entry.record = await records.read(entry.repository, entry.name);
			entry.running = null;
			changed(entry.repository);
			tick();
		}
	}

	// ---------------------------------------------------------------------------
	// The bots

	function stop(entry: Entry): void {
		if (entry.running !== null) {
			entry.running.stopped = true;
			for (const kill of entry.running.kills) kill();
		}
		entry.asked.clear();
	}

	function remove(repository: string, name: string): void {
		const key = keyOf(repository, name);
		const entry = entries.get(key);
		if (entry === undefined) return;
		stop(entry);
		entries.delete(key);
	}

	/** Turned off: nothing is caught up when it is turned on again. */
	function off(repository: string, name: string): void {
		remove(repository, name);
		void records.change(repository, name, unscheduled);
	}

	/** Take a list's word about one bot that may run: start following it, or bring it up to date. */
	function follow(repository: string, name: string, listed: Listed): void {
		const key = keyOf(repository, name);
		const entry = entries.get(key);
		if (entry !== undefined) {
			// The same pair of digests is the same file and scripts, so each next time worked out still holds.
			if (entry.digest !== listed.digest || entry.workflowDigest !== listed.workflowDigest) entry.next.clear();
			Object.assign(entry, listed, { ready: true });
			return;
		}
		const fresh: Entry = { ...listed, repository, name, ready: true, record: null, refusedAt: new Map(), retryAt: 0, asked: new Set(), running: null, next: new Map() };
		entries.set(key, fresh);
		void records.read(repository, name).then(record => {
			fresh.record = record;
			tick();
		});
	}

	function sync(repository: string, list: BotList): void {
		if (quitting || list.state !== "listed") return;
		seenLists.add(repository);
		for (const bot of list.bots) {
			if (!bot.on) {
				off(repository, bot.name);
				continue;
			}
			const gate = gateOf(repository, bot.name, bot);
			if (gate.ok) follow(repository, bot.name, gate.listed);
		}
		// A bot that may not run now keeps its schedule, and is checked again at its next time.
		for (const entry of entries.values()) {
			if (entry.repository !== repository) continue;
			entry.ready = gateOf(repository, entry.name, list.bots.find(bot => bot.name === entry.name)).ok;
		}
		void lookForUnfollowed(repository);
		tick();
	}

	/** Whether the repository has a bot that was scheduled here and is not followed now, so it is listed again later. */
	async function lookForUnfollowed(repository: string): Promise<void> {
		const saved = await records.load(repository);
		const unfollowed = Object.entries(saved).some(([name, record]) => !entries.has(keyOf(repository, name)) && Object.values(record.jobs).some(job => job.since !== null));
		if (!unfollowed || quitting) relist.delete(repository);
		else if (!relist.has(repository)) relist.set(repository, { at: now() + WATCH_RELIST_MS, wait: WATCH_RELIST_MS });
		tick();
	}

	function stateOf(entry: Entry | undefined, name: string, record: WatchJobRecord | undefined): WatchJobState {
		const { lastRunAt, failure, failedSources } = record ?? UNRUN_JOB;
		const scheduled = entry !== undefined && entry.ready && named(entry.watch.jobs, name) !== undefined;
		return {
			lastRunAt, failure, failedSources: [...failedSources],
			nextRunAt: scheduled ? dueAt(entry, name) : null,
			running: entry?.running?.job === name || entry?.asked.has(name) === true,
		};
	}

	return {
		sync,
		drop: off,
		forget(repository) {
			relist.delete(repository);
			for (const entry of [...entries.values()]) if (entry.repository === repository) remove(repository, entry.name);
		},
		stopAll() {
			quitting = true;
			relist.clear();
			cancel?.();
			cancel = null;
			for (const entry of entries.values()) stop(entry);
		},
		async jobs(repository) {
			if (!isBotOperand(repository) || !await isListed(repository)) return {};
			const saved = await records.load(repository);
			const names = new Set([...Object.keys(saved), ...[...entries.values()].filter(entry => entry.repository === repository).map(entry => entry.name)]);
			return Object.fromEntries([...names].map(bot => {
				const entry = entries.get(keyOf(repository, bot));
				const jobs = named(saved, bot)?.jobs ?? {};
				const all = new Set([...Object.keys(jobs), ...Object.keys(entry?.watch.jobs ?? {})]);
				return [bot, Object.fromEntries([...all].map(name => [name, stateOf(entry, name, named(jobs, name))]))];
			}));
		},
		async runNow(repository, bot, job) {
			if (!isBotOperand(repository) || !isBotOperand(bot) || !isBotOperand(job) || !await isListed(repository)) return watchRunRefused(WATCH_NOT_LISTED);
			const list = await listBots(repository);
			if (list.state !== "listed") return watchRunRefused(list.state === "failed" ? list.message : UNSUPPORTED_BOTS_MESSAGE);
			const gate = gateOf(repository, bot, list.bots.find(each => each.name === bot));
			if (!gate.ok) return watchRunRefused(gate.why);
			const entry = entries.get(keyOf(repository, bot));
			if (entry === undefined || named(entry.watch.jobs, job) === undefined) return watchRunRefused(noWatchJob(bot, job));
			const shared = await sharedApp(entry);
			if (shared !== null) return watchRunRefused(shared);
			// A job already waiting is not queued twice.
			if (entry.running?.job !== job) entry.asked.add(job);
			changed(repository);
			tick();
			return { ok: true };
		},
	};
}
