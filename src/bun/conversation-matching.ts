/**
 * Telling apart the conversations of several sessions of one agent in one
 * worktree and folder by when each started (issue 952), for an agent that
 * cannot be given the id of a new conversation and keeps no record of the
 * process a conversation belongs to. Codex is one: its terminals talk to a
 * shared app server, which writes every terminal's session files.
 *
 * Pure: the caller reads the conversations (see ./agent-conversations.ts).
 */

/** One session's start window: from `since` to `until` (ms), the time its conversation began if it is its first. */
export interface StartWindow {
	key: string;
	since: number;
	until: number;
}

/** A conversation and when it started (ms). */
export interface Started {
	id: string;
	startedAt: number;
}

/**
 * Each session's conversation, by its key, when the starts tell them
 * apart: `conversations` must be every conversation that began in the
 * folder from the earliest `since` on, as many as there are sessions; each
 * must lie in exactly one session's window, and each window must hold
 * exactly one. An agent's conversation never begins before the agent
 * started, so when every session has exactly one conversation, the only
 * pairing that fits is the true one. Otherwise (a session with no
 * conversation yet, one that went to a new one, a rival, two sessions
 * started close together) the count or the windows almost always do not
 * fit, and none is given. One case fits and is wrong, and starts cannot
 * show it: a session with no conversation yet, and another that began a
 * second one inside its window, which is then given to the first.
 */
export function matchByStart(windows: readonly StartWindow[], conversations: readonly Started[]): Map<string, string> {
	const none = new Map<string, string>();
	if (windows.length === 0 || conversations.length !== windows.length) return none;
	const matched = new Map<string, string>();
	for (const conversation of conversations) {
		const holders = windows.filter(window => conversation.startedAt >= window.since && conversation.startedAt <= window.until);
		if (holders.length !== 1 || matched.has(holders[0]!.key)) return none;
		matched.set(holders[0]!.key, conversation.id);
	}
	return matched.size === windows.length ? matched : none;
}
