/**
 * Answer mode for Slack bots (issue 674): the pure part. A call to an
 * `answer` bot runs its agent once in the primary checkout, with the
 * registry's read-only arguments (`AgentDefinition.answer`), and posts what
 * it printed in the call's thread (src/bun/slack-answer.ts).
 */

/** How long one answer may take before the agent is stopped. */
export const SLACK_ANSWER_MS = 5 * 60_000;

/** The reply when the agent took longer than `SLACK_ANSWER_MS`. */
export const SLACK_ANSWER_LATE = "I ran out of time on this one.";

/** The longest reply posted, the note included. Slack shows about 4,000 characters of a message before cutting it itself. */
export const SLACK_ANSWER_LIMIT = 3900;

/** The note that ends an answer that was cut. */
export const SLACK_ANSWER_CUT = "(cut: the full answer was longer)";

/** The reply when the agent failed, printed nothing, or there is no agent to run. Why is in the app's log only. */
export const SLACK_ANSWER_FAILED = "I could not answer this one.";

/** Why a bot cannot answer: the agent it runs has no read-only mode in the registry. Its row shows invalid with these words. */
export const noAnswerMode = (agent: string) => `${agent} cannot answer from Slack: it has no read-only mode Timber knows`;
/** Why a watch bot with an agent job is invalid on this machine (issue 1553). */
export const noWatchAgentMode = (agent: string) => `${agent} cannot pick a watch bot's findings: it has no read-only mode Timber knows`;

// Built so this file's text never names a token kind literally, as in ./slack.ts: any Slack token, and an app-level one.
const SLACK_TOKEN = new RegExp(`${["xo", "x"].join("")}[a-z]-|${["xa", "pp-"].join("")}`, "u");

/** One message of a thread, before the question, as the prompt names it. */
export interface ThreadLine {
	who: string;
	text: string;
}

/**
 * What the agent is sent: the bot's body (its instructions) when it has
 * one, then the thread so far, oldest first, one "<name>: <text>" per
 * message, then the question. Each part is separated by a blank line.
 */
export function answerPrompt(instructions: string, thread: readonly ThreadLine[], question: string): string {
	const parts: string[] = [];
	// Exactly as Timber gave them, as a bot's prompt for an issue sends them.
	if (instructions.trim() !== "") parts.push(instructions);
	if (thread.length > 0) parts.push(thread.map(line => `${line.who}: ${line.text}`).join("\n"));
	parts.push(question);
	return parts.join("\n\n");
}

/**
 * A text with `<!channel>`, `<!here>`, `<!everyone>`, and a user group's
 * `<!subteam^...>` written as plain words, so it never notifies a whole
 * channel or group; with `members`, `<@U...>` mentions too.
 */
export function plainMentions(text: string, { members = false } = {}): string {
	const said = text
		.replace(/<!(channel|here|everyone)(?:\|[^>]*)?>/gu, "@$1")
		.replace(/<!subteam\^[A-Z0-9]+(?:\|@?([^>]*))?>/gu, (_, name: string | undefined) => `@${name ?? "group"}`);
	return members ? said.replace(/<@([A-Z0-9]+)(?:\|[^>]*)?>/gu, "@$1") : said;
}

/**
 * The reply for what the agent printed: as it is up to `SLACK_ANSWER_LIMIT`
 * characters; past it, cut so that a blank line and `SLACK_ANSWER_CUT` fit
 * within the limit, never in the middle of a character or of a `<...>`
 * Slack reads as one, such as a mention. Mentions are kept, so an answer
 * can call another bot; `<!channel>`, `<!here>`, `<!everyone>`, and a user
 * group's `<!subteam^...>` are written as plain words, so an answer never
 * notifies a whole channel or group.
 */
export function cutAnswer(text: string): string {
	const said = plainMentions(text);
	if (said.length <= SLACK_ANSWER_LIMIT) return said;
	let kept = said.slice(0, SLACK_ANSWER_LIMIT - SLACK_ANSWER_CUT.length - 2);
	// A high surrogate at the end is half a character.
	if (/[\uD800-\uDBFF]$/u.test(kept)) kept = kept.slice(0, -1);
	// A mention, channel, or link whose `>` was cut away; any other `<`, as in `a < b`, stays.
	kept = kept.replace(/<(?:[@#!]|https?:|mailto:)[^<>]*$/u, "");
	return `${kept.trimEnd()}\n\n${SLACK_ANSWER_CUT}`;
}

/** Whether a text holds something that looks like a Slack token, which is never posted. */
export const holdsSlackToken = (text: string) => SLACK_TOKEN.test(text);

/**
 * The environment the agent runs with: the given one without any variable
 * whose name holds `SLACK`, in any case, or whose value holds a Slack bot or
 * app-level token, so no prompt can have it post or read Slack itself.
 */
export function answerEnvironment(environment: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
	return Object.fromEntries(Object.entries(environment).filter(([name, value]) => !/slack/iu.test(name) && (value === undefined || !SLACK_TOKEN.test(value))));
}
