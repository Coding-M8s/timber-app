import type { ListedBot } from "../../shared/bots";
import type { WorktreeFileResult } from "../../shared/worktree-files";
import { describeBotFileUnread, describeCannotApprove } from "../bots-format";

/** Why a bot, as listed now (null when it is not), cannot be shown for approval; null when it can. */
export function approvalRefusal(bot: ListedBot | null, name: string): string | null {
	if (bot === null) return `No bot called ${name} is listed for this repository now.`;
	if (bot.settings === null) return `${name} is not a valid bot, so it cannot be approved: ${bot.error}`;
	if (bot.approval === "cannot-approve") return describeCannotApprove(bot.settings);
	return null;
}

/** The text a read of a bot's file at `relative` shows in the approval dialog, or why it shows none. */
export function botFileText(relative: string, read: WorktreeFileResult): { text: string | null; problem: string | null } {
	if (read.outcome !== "read") return { text: null, problem: describeBotFileUnread(relative, read.message) };
	if (read.content.kind !== "text") return { text: null, problem: describeBotFileUnread(relative, read.content.kind === "too-large" ? "it is too large to show." : "it is not text.") };
	return { text: read.content.text, problem: null };
}

/** Whether a bot is listed with the same pair of digests as before, so its file did not change between the two reads. */
export function sameBotDigests(after: ListedBot | null, before: ListedBot): after is ListedBot {
	return after !== null && after.digest === before.digest && after.workflowDigest === before.workflowDigest;
}
