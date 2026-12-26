import { NotStartedGlyph, StatusGlyph } from "../../mainview/components/StatusGlyph";
import { ASKS_WORDS } from "../../mainview/orchestration-format";
import { ORCHESTRATOR_TEXT } from "../../mainview/orchestrator-format";
import type { CrewQuestion } from "../../shared/crew";
import { ORCHESTRATOR_NAME } from "../../shared/orchestrator";
import type { OrchestratorOffer } from "../../shared/orchestrator-start";
import { ORCHESTRATOR_CARD_KEY, type PhoneOrchestrator } from "../orchestration";
import type { LineScreen } from "../screen-pool";
import { type CardAsking, CardScreen } from "./CardQuestions";

/** What the card says where it has no screen. */
export const ORCHESTRATOR_CARD_TEXT = {
	wake: "Its agent is asleep. Open the main checkout to wake it, then press Plan.",
	noWake: "Its agent is asleep. Allow waking sessions in Settings, Phone, at the desktop, or start it there.",
	start: "Press Plan to start it with a plan.",
	reading: "Reading what would start.",
	unread: "What would start could not be read.",
} as const;

export interface OrchestratorCardProps {
	orchestrator: PhoneOrchestrator;
	offer: OrchestratorOffer | null | undefined;
	questions: readonly CrewQuestion[];
	lines: string | undefined;
	drawing: LineScreen | null;
	asking: CardAsking;
	/** Whether this phone may wake a sleeping session. */
	wakes: boolean;
	onOpen: (worktreeId: string, to: { session: string } | { tab: "sessions" }) => void;
	onPlan: () => void;
}

/** Why the card has no screen. */
function noteOf({ orchestrator, offer, wakes }: OrchestratorCardProps): string {
	if (orchestrator.asleep) return wakes ? ORCHESTRATOR_CARD_TEXT.wake : ORCHESTRATOR_CARD_TEXT.noWake;
	if (offer === undefined) return ORCHESTRATOR_CARD_TEXT.reading;
	if (offer === null) return ORCHESTRATOR_CARD_TEXT.unread;
	return offer.why ?? offer.start?.note ?? ORCHESTRATOR_CARD_TEXT.start;
}

/** Whether a plan can be sent now: to the running one, or to one that can start. */
function plans({ orchestrator: { running, asleep }, offer, asking }: OrchestratorCardProps): boolean {
	if (asking.engine === null || asleep) return false;
	return running !== null ? running.session.prompt?.state !== "pending" : offer?.start != null;
}

function State({ orchestrator: { status, seen, words }, asks }: { orchestrator: PhoneOrchestrator; asks: boolean }) {
	if (asks) return <span className="arena-status status-needs-you"><StatusGlyph status={{ kind: "needs-you", reason: null }} seen={false} />{ASKS_WORDS}</span>;
	if (status === null) return <span className="arena-status">{words === ORCHESTRATOR_TEXT.notStarted && <NotStartedGlyph />}{words}</span>;
	return <span className={`arena-status status-${status.kind}${seen ? " seen" : ""}`}><StatusGlyph status={status} seen={seen} />{words}</span>;
}

/** The orchestrator, first on the board (issue 1243): its state, the last lines of its screen, or what it asks, Plan, and Open. */
export function OrchestratorCard(props: OrchestratorCardProps) {
	const { orchestrator, questions, lines, drawing, asking, onOpen, onPlan } = props;
	const { running, asleep, agent, worktree, status } = orchestrator;
	const asks = questions.length > 0;
	const open = worktree === null ? null : running !== null ? { session: running.session.id } : asleep ? { tab: "sessions" as const } : null;
	return (
		<section className="worker-group" data-worker-group="orchestrator" aria-labelledby="workers-orchestrator">
			<h2 id="workers-orchestrator" className="worker-group-name">{ORCHESTRATOR_NAME}</h2>
			<ul className="worker-cards">
				<li className={asks || status?.kind === "needs-you" ? "worker-card highlighted" : "worker-card"} data-card={ORCHESTRATOR_CARD_KEY} aria-label={`${ORCHESTRATOR_NAME}: ${asks ? ASKS_WORDS : orchestrator.words}`}>
					<div className="worker-head">
						<State orchestrator={orchestrator} asks={asks} />
						<span className="worker-detail">{[agent, ORCHESTRATOR_TEXT.mainCheckout].filter(Boolean).join(" \u00b7 ")}</span>
					</div>
					<CardScreen session={running?.session ?? null} questions={questions} note={noteOf(props)} issue={ORCHESTRATOR_NAME} lines={lines} drawing={drawing} asking={asking} />
					<div className="worker-foot">
						<span className="worker-foot-text" />
						<button type="button" className="button-small" data-orchestrator-plan="true" disabled={!plans(props)} onClick={onPlan}>{ORCHESTRATOR_TEXT.plan}</button>
						{open !== null && <button type="button" className="button-small" data-orchestrator-open="true" aria-label="Open the orchestrator" onClick={() => onOpen(worktree!, open)}>{ORCHESTRATOR_TEXT.open}</button>}
					</div>
				</li>
			</ul>
		</section>
	);
}
