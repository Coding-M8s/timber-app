import { AgentIcon } from "../../mainview/components/AgentIcon";
import type { SleepingSession } from "../../shared/sleeping-sessions";
import { ASLEEP_HEADING, WAKE_OFF, sleepingDetail } from "../sleeping-plan";
import { type UseSleepingOptions, useSleeping } from "../use-sleeping";
import { ShellIcon, UnbrandedAgentIcon } from "./parts";

/** The mark of the agent that comes back, or a shell's. */
function SleepingIcon({ asleep: { agent, program } }: { asleep: SleepingSession }) {
	if (program !== null) return <AgentIcon brand={program} size={20} />;
	return agent === null ? <ShellIcon /> : <UnbrandedAgentIcon />;
}

/** One sleeping session: a tap starts it, so it shows the command that runs and whether its conversation is gone. */
export function SleepingRow({ session, starting, busy, connected, failure, onWake, onFresh }: { session: SleepingSession; starting: boolean; busy: boolean; connected: boolean; failure: string | undefined; onWake: () => void; onFresh: () => void }) {
	const why = session.problem ?? failure;
	return (
		<div className="asleep-item">
			<button type="button" className="row session asleep" data-asleep={session.index} disabled={busy || !connected || session.problem !== null} onClick={onWake}>
				<SleepingIcon asleep={session} />
				<span className="row-text">
					<span className="row-name">{session.name}</span>
					<span className="row-detail">{starting ? "Starting…" : sleepingDetail(session)}</span>
					{session.lost && <span className="row-detail asleep-lost">{session.note}</span>}
					{session.command !== null && <code className="asleep-command">{session.command}</code>}
				</span>
			</button>
			{why !== undefined && (
				<div className="asleep-problem">
					<p role="alert">{why}</p>
					<button type="button" className="button-second button-small" disabled={!connected} onClick={onFresh}>Start fresh</button>
				</div>
			)}
		</div>
	);
}

/**
 * The sleeping sessions of a worktree, under the ones that run (issue 1164), each started by one tap (issue 1221). In a
 * snoozed worktree, Wake starts them all. Nothing at all when none sleep. `onFresh` offers a new session in place of one
 * that cannot come back.
 */
export function SleepingSessions({ snoozed, onFresh, ...options }: UseSleepingOptions & { snoozed: boolean; onFresh: () => void }) {
	const { asleep, problem, starting, waking, failures, wake, wakeAll } = useSleeping(options);
	const { connected } = options;
	return (
		<>
			{problem !== null && <p className="repository-problem" role="alert" data-problem="asleep">{`The sleeping sessions could not be read: ${problem}`}</p>}
			{asleep.length > 0 && (
				<div className="sessions-head">
					<div className="group-name" data-group="asleep">{snoozed ? `${ASLEEP_HEADING}, snoozed` : ASLEEP_HEADING}</div>
					{(snoozed || waking) && <button type="button" className="button-second button-small" data-wake-all disabled={!connected || starting !== null} onClick={wakeAll}>{waking ? "Waking…" : "Wake"}</button>}
				</div>
			)}
			{asleep.length > 0 && !connected && <p className="note">{WAKE_OFF}</p>}
			{asleep.map(session => (
				<SleepingRow key={`${session.index}:${session.key}`} session={session} starting={starting === session.index} busy={starting !== null} connected={connected} failure={failures[session.index]} onWake={() => wake(session)} onFresh={onFresh} />
			))}
		</>
	);
}
