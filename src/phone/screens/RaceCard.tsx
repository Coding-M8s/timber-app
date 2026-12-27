import { StatusGlyph } from "../../mainview/components/StatusGlyph";
import { RACE_CARD_TEXT, type RaceCard as Race, type WorkerTile, describeWorkerIssue } from "../../mainview/orchestration-format";
import { workerCardKey } from "../orchestration";
import { type CardAsking, CardScreen } from "./CardQuestions";

/** Open a member's session, or its worktree's sessions when it has none. */
type OpenMember = (worktreeId: string, to: { session: string } | { tab: "sessions" }) => void;

export interface RaceCardProps {
	/** The race's one tile, as the desktop's board has it. */
	worker: WorkerTile;
	race: Race;
	asking: CardAsking;
	onOpen: OpenMember;
	onOpenArena: (arena: string) => void;
}

/**
 * A race's one card (issue 1324), as the desktop's board has it (issue 1244):
 * each agent's state and what it asks, what the orchestrator recommends, and
 * its arena, where the person picks.
 */
export function RaceCard({ worker, race, asking, onOpen, onOpenArena }: RaceCardProps) {
	const issue = describeWorkerIssue(worker);
	const { words, status } = worker;
	return (
		<li className={worker.group === "needs-you" ? "worker-card race-card highlighted" : "worker-card race-card"} data-card={workerCardKey(worker)} data-race={race.arena} aria-label={`${issue}: ${words}`}>
			<div className="worker-head">
				<span className="worker-issue">{issue}</span>
				<span className={status === null ? "arena-status" : `arena-status status-${status.kind}`}>{status !== null && <StatusGlyph status={status} seen={false} />}{words}</span>
				<span className="worker-detail">{worker.name}</span>
			</div>
			<div className="race-body">
				<ul className="race-members">{race.members.map(member => <Member key={member.label} {...member} asking={asking} onOpen={onOpen} />)}</ul>
				{race.recommended !== null && <p className="race-recommended" data-recommended={race.recommended.label}>{RACE_CARD_TEXT.recommends(race.recommended)}</p>}
			</div>
			<div className="worker-foot">
				<span className="worker-foot-text" />
				<button type="button" className="button-small" data-open-arena={race.arena} aria-label={`${RACE_CARD_TEXT.open}: ${issue}`} onClick={() => onOpenArena(race.arena)}>{RACE_CARD_TEXT.open}</button>
			</div>
		</li>
	);
}

/** One agent of the race: its attempt, its state, a way to it, and the questions it asked. */
function Member({ label, worker, asking, onOpen }: Race["members"][number] & { asking: CardAsking; onOpen: OpenMember }) {
	const { worktree, session, words, status, seen, questions } = worker;
	return (
		<li className="race-member" data-racer={label}>
			<div className="race-member-line">
				<span className="race-member-name">{[label, worker.agent].filter(Boolean).join(" \u00b7 ")}</span>
				<span className={status === null ? "arena-status" : `arena-status status-${status.kind}${seen ? " seen" : ""}`}>{status !== null && <StatusGlyph status={status} seen={seen} />}{words}</span>
				<button type="button" className="button-small" data-open-worker={worktree.path} aria-label={`Open ${label} of ${worker.key}`} onClick={() => onOpen(worktree.id, session === null ? { tab: "sessions" } : { session: session.id })}>Open</button>
			</div>
			{questions.length > 0 && <CardScreen session={null} questions={questions} note={null} issue={`${describeWorkerIssue(worker)}, ${label}`} lines={undefined} drawing={null} asking={asking} />}
		</li>
	);
}
