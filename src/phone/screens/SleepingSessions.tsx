import { AgentIcon } from "../../mainview/components/AgentIcon";
import type { SleepingSession } from "../../shared/sleeping-sessions";
import { ASLEEP_HEADING, sleepingDetail, wakeSheet } from "../sleeping-plan";
import { type UseSleepingOptions, useSleeping } from "../use-sleeping";
import { ActionSheet } from "./ActionSheet";
import { Chevron, ShellIcon, UnbrandedAgentIcon } from "./parts";

/** The mark of the agent that comes back, or a shell's. */
function SleepingIcon({ asleep: { agent, program } }: { asleep: SleepingSession }) {
	if (program !== null) return <AgentIcon brand={program} size={20} />;
	return agent === null ? <ShellIcon /> : <UnbrandedAgentIcon />;
}

/** The sleeping sessions, while Settings, Phone on the desktop allows waking them. Nothing is asked of the desktop otherwise. */
export function SleepingSessions({ allowed, ...options }: UseSleepingOptions & { allowed: boolean }) {
	return allowed ? <SleepingList {...options} /> : null;
}

/**
 * The sleeping sessions of a worktree, under the ones that run (issue 1164), each opening a sheet with its command and
 * Start. Nothing at all when none sleep.
 */
function SleepingList(props: UseSleepingOptions) {
	const { asleep, problem, asking, running, outcome, open, close, start } = useSleeping(props);
	return (
		<>
			{problem !== null && <p className="repository-problem" role="alert" data-problem="asleep">{`The sleeping sessions could not be read: ${problem}`}</p>}
			{asleep.length > 0 && <div className="group-name" data-group="asleep">{ASLEEP_HEADING}</div>}
			{asleep.map(session => (
				<button key={session.index} type="button" className="row session asleep" data-asleep={session.index} onClick={() => open(session.index)}>
					<SleepingIcon asleep={session} />
					<span className="row-text">
						<span className="row-name">{session.name}</span>
						<span className="row-detail">{sleepingDetail(session)}</span>
					</span>
					<Chevron />
				</button>
			))}
			{/* Another command is another sheet, so a tap meant for the one before comes too soon for it. */}
			{asking !== null && <ActionSheet key={asking.key} name="wake" {...wakeSheet(asking, props.connected)} outcome={outcome} running={running} runLabel="Start" runningLabel="Starting…" onRun={() => void start(asking)} onCancel={close} />}
		</>
	);
}
