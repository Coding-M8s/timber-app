import { isAgentId } from "../shared/agent-registry";
import type { KeptSession } from "./kept-sessions";

/**
 * A session the host kept, with every agent id this version does not know
 * taken out: one an earlier version knew and this one dropped, such as
 * Gemini CLI's (issue 1061), runs on as a session with no agent and no
 * mark. The host keeps such ids as they came, for an app that knows them, so
 * they are dropped here, as the app takes the session over. Pure.
 */
export function withKnownAgents(item: KeptSession): KeptSession {
	const session = { ...item.session };
	if (session.program !== undefined && !isAgentId(session.program)) delete session.program;
	if (session.typed !== undefined && !isAgentId(session.typed.program)) delete session.typed;
	if (session.endedAgent !== undefined) {
		const ended = session.endedAgent;
		session.endedAgent = { ...ended, program: isAgentId(ended.program) ? ended.program : null, resumable: isAgentId(ended.resumable) ? ended.resumable : null };
	}
	const carry = item.carry === null ? null : {
		...item.carry,
		resumable: isAgentId(item.carry.resumable) ? item.carry.resumable : null,
		typed: item.carry.typed !== null && isAgentId(item.carry.typed.program) ? item.carry.typed : null,
	};
	return { ...item, session, carry };
}
