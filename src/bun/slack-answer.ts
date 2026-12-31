import type { AgentSetting } from "../shared/agent";
import type { AgentLookup } from "../shared/agent-lookup";
import type { AgentDefinition } from "../shared/agent-registry";
import { type BotList, type ListedBot, botAgent } from "../shared/bots";
import { messageOf } from "../shared/error-message";
import { SLACK_ANSWER_FAILED, SLACK_ANSWER_LATE, SLACK_ANSWER_MS, type ThreadLine, answerEnvironment, answerPrompt, cutAnswer, holdsSlackToken, noAnswerMode, noWatchAgentMode } from "../shared/slack-answer";
import type { SlackCall } from "../shared/slack-events";
import type { SlackReplyResult } from "../shared/slack-items";
import { findRowAgent } from "./agent-ask";
import { type RanOnce, agentRunEnvironment, runOnce } from "./run-agent";
import { type AgentChoice, readAgentChoice } from "./saved-agents";

/** What an answer bot's file says, as listed when its call was checked: the agent it names (null for the default agent rule) and its body. */
export interface AnswerBot {
	agent: string | null;
	instructions: string;
}

/**
 * What a bot's agent is for answer mode: `run`, with the command (the
 * executable found for the saved row, then the registry's `answer`
 * arguments, none of the row's) and the row; `no-mode`, when the row's
 * agent is one the registry does not know, a wrapper picked as an agent, or
 * an agent with no `answer`, so nothing may run; or `unresolved`, when no
 * agent can be picked or found now, with why. One rule for the run and for
 * the Bots list's invalid mark.
 */
export type AnswerAgent =
	| { kind: "run"; command: string[]; setting: AgentSetting; agent: AgentDefinition }
	| { kind: "no-mode"; name: string }
	| { kind: "unresolved"; message: string };

export function answerAgent(botName: string, bot: Pick<AnswerBot, "agent">, choice: AgentChoice, locate: (agent: AgentSetting) => AgentLookup): AnswerAgent {
	const picked = botAgent(botName, bot.agent, choice.saved, choice.locations, choice.pick);
	if (!picked.ok) return { kind: "unresolved", message: picked.message };
	const setting = picked.agent;
	const row = findRowAgent(setting, locate);
	// Not found, or its command cannot be read: nothing to run now.
	if (row === null && locate(setting).state !== "found") return { kind: "unresolved", message: `${setting.name} was not found.` };
	if (row === null || !row.own || row.agent.answer === null) return { kind: "no-mode", name: setting.name };
	return { kind: "run", command: [row.path, ...row.agent.answer.arguments], setting, agent: row.agent };
}

export interface SlackAnswersOptions {
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	/** The agents saved in Settings. */
	agents: () => Promise<readonly AgentSetting[]>;
	/** Where an agent's executable is, looked for as its session will look for it. */
	locate: (agent: AgentSetting) => AgentLookup;
	/** The agent a repository names as its default, or null. */
	repositoryAgent: (checkout: string) => Promise<string | null>;
	/**
	 * The call's thread before the call, oldest first, each message by its
	 * author's name; null when the bot no longer listens here (turned off,
	 * changed, or disconnected while the call waited), so nothing runs.
	 */
	thread: (call: SlackCall) => Promise<ThreadLine[] | null>;
	/** Post in the call's thread, as the bot, through the thread's bot limit. */
	reply: (call: SlackCall, text: string) => Promise<SlackReplyResult>;
	/** The app's environment, which the agent gets without anything of Slack's. */
	environment?: Record<string, string | undefined>;
	platform?: NodeJS.Platform;
	/** How long an answer may take. Tests shorten it. */
	timeoutMilliseconds?: number;
	log?: (line: string) => void;
}

export interface SlackAnswers {
	/** Answer a call in its thread, after any answer of the same bot that is waiting or under way. Never rejects. */
	answer(call: SlackCall, bot: AnswerBot): Promise<void>;
	/** Stop every answer under way, as the app quits. Those waiting run nothing. */
	stopAll(): void;
}

/** An answer is far shorter than this; one longer is not posted, since only its end is kept. */
const ANSWER_BYTES = 256 * 1024;
const ERROR_BYTES = 8 * 1024;

/**
 * Answer mode for Slack bots (issue 674): a call to an `answer` bot runs the
 * bot's agent once, without a pane, in the primary checkout, with the
 * registry's read-only arguments (`answerAgent`). The prompt
 * (`answerPrompt`) goes to its standard input; nothing is kept between runs,
 * so a follow-up mention asks again with the thread so far.
 *
 * - The agent is the one the bot names, or the default agent, as a bot's
 *   agent is picked (`botAgent`). One with no read-only mode replies
 *   `noAnswerMode`, and runs nothing.
 * - One answer per bot at a time; others wait in order. A bot that no
 *   longer listens here when its turn comes, or a repository no longer in
 *   the list, runs and posts nothing.
 * - Its environment holds no Slack variable and no token (`answerEnvironment`).
 * - It is stopped after `SLACK_ANSWER_MS`, which replies `SLACK_ANSWER_LATE`.
 * - What it printed is posted, cut at `SLACK_ANSWER_LIMIT` (`cutAnswer`).
 *   An answer that looks like it holds a Slack token is not.
 * - Every other failure replies `SLACK_ANSWER_FAILED`; why goes to the log
 *   only. Nothing given to it, or printed by it, is logged.
 */
export function createSlackAnswers(options: SlackAnswersOptions): SlackAnswers {
	const { isListed, agents, locate, repositoryAgent, thread, reply, environment = process.env, platform = process.platform, timeoutMilliseconds = SLACK_ANSWER_MS } = options;
	const log = options.log ?? (line => console.log(line));
	/** Each bot's last answer, waiting or under way, so the next one waits for it. */
	const queues = new Map<string, Promise<void>>();
	const kills = new Set<() => void>();
	let stopped = false;

	/** The reply for a call, or null to post nothing. */
	async function run(call: SlackCall, bot: AnswerBot): Promise<string | null> {
		if (!await isListed(call.repository)) {
			log(`Slack: ${call.bot} did not answer: ${call.repository} is no longer in the app's list.`);
			return null;
		}
		const choice = await readAgentChoice(agents, repositoryAgent, locate, call.repository);
		const found = choice.ok ? answerAgent(call.bot, bot, choice, locate) : { kind: "unresolved" as const, message: choice.message };
		if (found.kind === "no-mode") return noAnswerMode(found.name);
		if (found.kind === "unresolved") {
			log(`Slack: ${call.bot} could not answer: ${found.message}`);
			return SLACK_ANSWER_FAILED;
		}
		const lines = await thread(call).catch(error => {
			log(`Slack: ${call.bot} could not read its thread, so it answers the question alone: ${messageOf(error)}`);
			return [] as ThreadLine[];
		});
		if (lines === null) {
			log(`Slack: ${call.bot} no longer listens here, so a waiting call was not answered.`);
			return null;
		}
		if (stopped) return null;
		return ask(call, bot, found, lines);
	}

	async function ask(call: SlackCall, bot: AnswerBot, found: Extract<AnswerAgent, { kind: "run" }>, lines: ThreadLine[]): Promise<string | null> {
		const { command, setting, agent } = found;
		let kill: (() => void) | null = null;
		try {
			const ran = await runOnce({
				command, cwd: call.repository, env: answerEnvironment(agentRunEnvironment(environment, agent, setting.configFolder)), input: answerPrompt(bot.instructions, lines, call.text),
				outputBytes: ANSWER_BYTES, errorBytes: ERROR_BYTES, timeoutMilliseconds, platform,
				onStart: stop => {
					kill = stop;
					kills.add(stop);
					if (stopped) stop();
				},
			});
			return stopped ? null : replyOf(ran, `${setting.name} for ${call.bot}`);
		} finally {
			if (kill !== null) kills.delete(kill);
		}
	}

	/** The reply for what a run gave; `who` names the agent and bot in the log, which never holds what it printed. */
	function replyOf(ran: RanOnce, who: string): string {
		if (!ran.started) {
			log(`Slack: ${who} could not start: ${ran.message}`);
			return SLACK_ANSWER_FAILED;
		}
		if (ran.late) return SLACK_ANSWER_LATE;
		const text = ran.out.text.trim();
		if (ran.exitCode !== 0 || text === "" || ran.out.truncated) {
			log(`Slack: ${who} gave no answer to post (exit code ${ran.exitCode ?? "none"}${ran.out.truncated ? ", too long" : ""}).`);
			return SLACK_ANSWER_FAILED;
		}
		if (holdsSlackToken(text)) {
			log(`Slack: ${who} gave an answer that looked like it held a Slack token, so it was not posted.`);
			return SLACK_ANSWER_FAILED;
		}
		return cutAnswer(text);
	}

	async function answerNow(call: SlackCall, bot: AnswerBot): Promise<void> {
		if (stopped) return;
		try {
			const text = await run(call, bot).catch(error => {
				log(`Slack: ${call.bot} could not answer: ${messageOf(error)}`);
				return SLACK_ANSWER_FAILED;
			});
			if (text === null || stopped) return;
			const posted = await reply(call, text);
			if (posted.outcome === "failed") log(`Slack: ${call.bot} could not post its answer: ${posted.message}`);
		} catch (error) {
			log(`Slack: ${call.bot} could not post its answer: ${messageOf(error)}`);
		}
	}

	return {
		answer(call, bot) {
			const key = `${call.repository}\0${call.bot}`;
			const next = (queues.get(key) ?? Promise.resolve()).then(() => answerNow(call, bot));
			queues.set(key, next);
			void next.finally(() => {
				if (queues.get(key) === next) queues.delete(key);
			});
			return next;
		},
		stopAll() {
			stopped = true;
			for (const kill of kills) kill();
		},
	};
}

/** What to say of a bot that runs its agent read-only when it has no such mode, or null for a bot that runs none so. */
function readOnlyRefusal(bot: ListedBot): ((agent: string) => string) | null {
	if (bot.settings?.slack?.mode === "answer") return noAnswerMode;
	return Object.values(bot.settings?.watch?.jobs ?? {}).some(job => job.agent) ? noWatchAgentMode : null;
}

/**
 * A list of a repository's bots with each bot whose agent runs read-only,
 * an `answer` bot or a watch bot with an agent job, and has no read-only mode
 * (`answerAgent` gives `no-mode`) made invalid, with `noAnswerMode` or
 * `noWatchAgentMode` as its error: its row shows Invalid, it gets no Slack
 * socket, and no job of it runs. Its approval and switch are kept, so it runs
 * again once its agent changes. A list without such a bot reads no agents. The mark
 * follows this machine's saved agents, not the bot's file. An agent that
 * cannot be read or found now leaves the bot as it is: a call says why.
 */
export async function withAnswerModes(
	repository: string, list: BotList, agents: Pick<SlackAnswersOptions, "agents" | "locate" | "repositoryAgent">,
): Promise<BotList> {
	if (list.state !== "listed" || !list.bots.some(bot => readOnlyRefusal(bot) !== null)) return list;
	const choice = await readAgentChoice(agents.agents, agents.repositoryAgent, agents.locate, repository);
	if (!choice.ok) return list;
	const bots = list.bots.map((bot): ListedBot => {
		const refusal = readOnlyRefusal(bot);
		if (refusal === null) return bot;
		const found = answerAgent(bot.name, bot.settings!, choice, agents.locate);
		return found.kind === "no-mode" ? { ...bot, settings: null, error: refusal(found.name) } : bot;
	});
	return { ...list, bots };
}
