import { type AgentSetting } from "../shared/agent";
import type { TypedMark } from "../shared/terminal";
import { type ForegroundProcess, typedAgent } from "../shared/typed-agent";

/**
 * Watches the Terminal chips for an agent the person typed, so the chip can
 * show its mark while it runs and `>_` again once it ends. Each check gets
 * the foreground of every shell from `foreground`, which the app gives as
 * `createForegroundWatch` (see ./foreground.ts): it reads only the shells'
 * own stat files while nothing changed in front of them. It decides with
 * `typedAgent` and tells only what changed since the last check. Nothing
 * names an agent here.
 */
export interface TypedWatchDependencies {
	/** The shells of the running Terminal chips. */
	sessions: () => readonly { id: string; pid: number }[];
	/** The programs in front of each shell, by the shell's process id. */
	foreground: (leaders: readonly number[]) => ReadonlyMap<number, readonly ForegroundProcess[]>;
	/** The agent rows in Settings as last read. */
	agents: () => readonly AgentSetting[];
	/** Called when a chip's typed agent changed: the agent, or null once none runs. */
	mark: (id: string, typed: TypedMark | null) => void;
}

export interface TypedWatch {
	/** Read every shell's foreground and mark the chips whose agent changed. */
	check(): void;
	/** Check now and then, every `intervalMs`, until the returned function is called. */
	start(intervalMs?: number): () => void;
}

/** The same agent typed as the same name. */
function same(one: TypedMark | null, other: TypedMark | null): boolean {
	return one?.program === other?.program && one?.executable === other?.executable;
}

/** The agent in front of a shell, if its foreground is one. */
function markOf(processes: readonly ForegroundProcess[], rows: readonly AgentSetting[]): TypedMark | null {
	const found = processes.length === 0 ? null : typedAgent(processes, rows);
	return found === null ? null : { program: found.program, executable: found.executable };
}

export function createTypedWatch(deps: TypedWatchDependencies): TypedWatch {
	/** What each chip was last marked as, by session id. A chip with no agent is not kept. */
	const marked = new Map<string, TypedMark>();

	/** Forget the chips whose shell is gone. */
	function forget(sessions: readonly { id: string }[]): void {
		const seen = new Set(sessions.map(session => session.id));
		for (const id of [...marked.keys()]) if (!seen.has(id)) marked.delete(id);
	}

	/** Mark a chip, only when its agent changed. */
	function update(id: string, typed: TypedMark | null): void {
		if (same(typed, marked.get(id) ?? null)) return;
		if (typed === null) marked.delete(id);
		else marked.set(id, typed);
		deps.mark(id, typed);
	}

	function check(): void {
		const sessions = deps.sessions();
		forget(sessions);
		if (sessions.length === 0) return;
		const programs = deps.foreground(sessions.map(session => session.pid));
		const rows = deps.agents();
		for (const session of sessions) update(session.id, markOf(programs.get(session.pid) ?? [], rows));
	}

	function start(intervalMs = 1500): () => void {
		const timer = setInterval(check, intervalMs);
		timer.unref?.();
		return () => clearInterval(timer);
	}

	return { check, start };
}
