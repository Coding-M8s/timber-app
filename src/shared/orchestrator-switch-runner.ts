import { type AgentSetting, findAgent } from "./agent";
import { type ModelChoice, choiceOf } from "./agent-model";
import type { UsedAccount } from "./agent-rules";
import type { CrewQuestion } from "./crew";
import type { CrewPlanRunner } from "./crew-plan-runner";
import { type CrewRole, roleFor } from "./crews";
import type { ProgramOf } from "./dispatch-offer";
import type { DispatchClock, DispatchParts } from "./dispatch-runner";
import type { SavedDispatches } from "./dispatch-queue";
import { messageOf } from "./error-message";
import type { FollowUpSession } from "./follow-up";
import { type LeadAnswer, PICK_BLOCKS, PICK_CHANGED, PICK_LOCKED, isBriefed, leadsRepository, pickMessage } from "./orchestrator";
import { type PickOrchestratorAnswer, type PickOrchestratorRequest, readPick } from "./orchestrator-pick";
import {
	type LeadRecord, type LedBy, type OrchestratorChangeAnswer, type OrchestratorChangeRequest, type OrchestratorSwitch, type OrchestratorSwitchView,
	chosenModel, orchestratorHandover, readOrchestratorChange, switchPrompt, whyNotLeading,
} from "./orchestrator-switch";
import type { LowPlan, PlanReading } from "./plan-hold";
import { lowLimit, planRoom } from "./plan-room";
import type { Preferences } from "./preferences";
import { createRunnerCycle } from "./runner-cycle";
import { createTakeovers, whyUnfinished, withoutSwitch } from "./takeover";
import { type OpenTerminalRequest, type OpenTerminalResult, type TerminalSession, pasteProblem } from "./terminal";
import { type Candidate, type OfferSources, offerOf, offerSources, stoppedBy, workedOn } from "./worker-limit";

/**
 * Switches a repository's orchestrator to another agent, and notices one that
 * stopped at its plan limit (issue 1249). The main process and the mock engine
 * run this same code over their own parts.
 *
 * - Only a person's press switches: the app never does by itself.
 * - A switch is a takeover (./takeover.ts), closed and started in the crew
 *   plan's turn, so none of the old one's commands lands after what the new one
 *   is told.
 * - Only the orchestrator's session is closed. No worker is touched.
 */
export interface OrchestratorSwitchParts {
	saved: DispatchParts["saved"];
	crewPlans: Pick<CrewPlanRunner, "inTurn" | "facts" | "underWay" | "waiting" | "handOn" | "decisionsTold">;
	repositories(): Promise<readonly string[]>;
	includes(repository: string): Promise<boolean>;
	preferences(): Promise<Pick<Preferences, "agents" | "agentSignInKinds" | "crews" | "showOrchestration">>;
	programOf: ProgramOf;
	/** Whether the agent's program is there to start. */
	installed(setting: AgentSetting): boolean;
	planFor(row: AgentSetting): Promise<PlanReading | null>;
	accountFor(row: AgentSetting): string | null;
	/** The repository's running orchestrator, or null. */
	orchestrator(repository: string): Promise<FollowUpSession | null>;
	/** Whether the orchestrator of the primary checkout sleeps. */
	asleep(repository: string): Promise<boolean>;
	close(session: string): Promise<void>;
	open(request: OpenTerminalRequest, brief: string): Promise<OpenTerminalResult>;
	/** A session there is now, by its id, or null. */
	chat(session: string): TerminalSession | null;
	/** Make a running chat the orchestrator, sending it `message` first when there is one (issue 1557). */
	lead(session: string, repository: string, message: string | null): Promise<LeadAnswer>;
	/** Start a chat picked as the orchestrator, sending it `message` when there is one. */
	openPicked(request: OpenTerminalRequest, message: string | null): Promise<OpenTerminalResult>;
	/** Take the mark from the sleeping chats of the repository's primary checkout. */
	unleadSleeping(repository: string): Promise<void>;
	/** The `timber crew ask` questions that have no answer. */
	questions(): readonly CrewQuestion[];
	/** Resolves once what the closed session's folder held is saved. */
	leftSaved(): Promise<void>;
	ready(): boolean;
	elsewhere(): string | null;
	tell(view: OrchestratorSwitchView): void;
	clock?: DispatchClock;
}

export interface OrchestratorSwitchRunner {
	/** Where the orchestrator stands, with who can take over when `offers`, or null for a repository not in the list. */
	read(repository: string, offers: boolean): Promise<OrchestratorSwitchView | null>;
	change(request: unknown): Promise<OrchestratorChangeAnswer>;
	/**
	 * Make another chat of the main checkout the orchestrator (issue 1557).
	 * Nothing is closed, and nothing changes unless all of it can.
	 */
	pick(request: unknown): Promise<PickOrchestratorAnswer>;
	/** Look again and tell. */
	look(repository: string): Promise<void>;
	lookAll(): void;
	/** The repository was removed. */
	forget(repository: string): void;
	/** Whether a switch of the repository's orchestrator is under way. */
	switching(repository: string): boolean;
}

const DONE: OrchestratorChangeAnswer = { outcome: "done" };
const refused = (message: string): OrchestratorChangeAnswer => ({ outcome: "refused", message });

const CHANGED = "The orchestrator changed meanwhile. Look at its tile again.";
const ASLEEP = "The orchestrator sleeps. Press Start to wake it, or Stop to close it, then switch.";
const NOTHING = "There is no orchestrator to switch.";
const NO_OFFER = "No other saved agent can take over now.";
const SWITCHING = "Another agent is taking over. Wait until it has.";

const noPick = (message: string): PickOrchestratorAnswer => ({ outcome: "refused", message });

type Settings = Awaited<ReturnType<OrchestratorSwitchParts["preferences"]>>;

/** What one repository's orchestrator is judged from. */
interface Judged {
	repository: string;
	saved: SavedDispatches;
	settings: Settings;
	sources: OfferSources;
	session: FollowUpSession | null;
}

/** Whether there is anything a new orchestrator would go on with. */
function hasRun({ crewPlan, workers }: SavedDispatches): boolean {
	return crewPlan?.proposed !== undefined || crewPlan?.approved !== undefined || (crewPlan?.asks.length ?? 0) > 0 || workers.some(worker => worker.delegated !== undefined);
}

const withLead = ({ lead: _lead, ...saved }: SavedDispatches, lead: LeadRecord | null): SavedDispatches => lead === null ? saved : { ...saved, lead };

const roleOf = ({ repository, settings }: Judged): CrewRole | null => roleFor(settings.crews, repository, "orchestrator");

/** The model and effort an agent takes over with: the crew's, where the crew names it. */
function choiceFor(of: Judged, name: string): ModelChoice {
	const role = roleOf(of);
	const named = [role, role?.fallback].find(each => each?.agent === name);
	return named ? choiceOf(named) : {};
}

/** The record once an agent leads: another than the last one was started by hand, which begins it again. */
function caughtUp(record: LeadRecord | undefined, session: FollowUpSession, sources: OfferSources): LeadRecord {
	const name = session.name!;
	const last = record?.history.at(-1);
	const entry: LedBy = { ...workedOn(name, sources), ...chosenModel(session) };
	// The switch started this agent and its save never landed: it goes after the others, whose accounts stay.
	if (record?.pending?.to === name && last?.agent !== name) return { history: [...record.history, entry], session: session.id };
	if (record === undefined || last?.agent !== name) return { history: [entry], session: session.id };
	const kept = withoutSwitch(record);
	return { ...kept, history: [...kept.history.slice(0, -1), { ...entry, ...(last.out ? { out: true as const } : {}) }], session: session.id };
}

/** What is shown of it, whatever stands in the way. */
function shownOf(record: LeadRecord | undefined, session: FollowUpSession | null): OrchestratorSwitch {
	const history = record?.history ?? [];
	return {
		session: session?.id ?? null, from: session?.name ?? history.at(-1)?.agent ?? null, offers: [],
		led: history.length > 1 ? history.map(one => one.agent) : [],
		...(record?.handover === undefined ? {} : { handover: record.handover }),
	};
}

export function createOrchestratorSwitchRunner(parts: OrchestratorSwitchParts): OrchestratorSwitchRunner {
	/** The switches this run makes, by repository. */
	const takeovers = createTakeovers();
	const cycle = createRunnerCycle({ parts, view: repository => viewOf(repository, false), empty: repository => ({ repository, lead: null }) });
	const { turn } = cycle;

	const enabled = async () => (await parts.preferences()).showOrchestration;

	async function judged(repository: string): Promise<Judged> {
		const [saved, settings, session] = await Promise.all([parts.saved.read(repository), parts.preferences(), parts.orchestrator(repository)]);
		return { repository, saved, settings, sources: offerSources(settings, parts), session };
	}

	/** Whether anything is left on a saved agent's account, for the model chosen. */
	const roomOf = (setting: AgentSetting, model: string | undefined) => planRoom(parts, { purpose: "used up", row: setting, model });

	/** The limit that stopped the running orchestrator, or null. The plan is read only once it stopped. */
	async function atLimit({ session, settings }: Judged): Promise<LowPlan | null> {
		if (session === null || session.name === null || stoppedBy({ session, pull: null, reported: false }) === null) return null;
		const setting = findAgent(settings.agents, session.name);
		if (setting === null) return null;
		return lowLimit(await roomOf(setting, session.model));
	}

	/** Whether the account that led is used up, or its limit cannot be read. */
	async function isSpent({ settings }: Judged, entry: LedBy): Promise<boolean> {
		if (entry.out) return true;
		if (entry.provider === null) return false;
		const setting = findAgent(settings.agents, entry.agent);
		if (setting === null) return true;
		return (await roomOf(setting, entry.model)).state !== "ok";
	}

	/** Those that led, with the one that runs now, also before a look has kept it. */
	const ledBy = ({ saved, session, sources }: Judged): LedBy[] => session === null || session.name === null ? saved.lead?.history ?? [] : caughtUp(saved.lead, session, sources).history;

	async function spentBy(of: Judged): Promise<UsedAccount[]> {
		const history = ledBy(of);
		const spent = await Promise.all(history.map(entry => isSpent(of, entry)));
		return history.filter((_, at) => spent[at]);
	}

	async function candidate(of: Judged, setting: AgentSetting): Promise<Candidate> {
		const choice = choiceFor(of, setting.name);
		return { setting, choice, plan: lowLimit(await roomOf(setting, choice.model)) };
	}

	/** Every saved agent but the one that runs that may take over, the crew's fallback first. */
	async function offers(of: Judged) {
		const spent = await spentBy(of);
		const fallback = roleOf(of)?.fallback?.agent;
		const others = of.settings.agents.filter(setting => setting.name !== of.session?.name);
		const found = await Promise.all(others.map(async setting => {
			const one = await candidate(of, setting);
			return whyNotLeading(one, spent, of.sources) === null ? offerOf(one, of.sources, setting.name === fallback) : null;
		}));
		const offered = found.filter(offer => offer !== null);
		return [...offered.filter(offer => offer.fallback), ...offered.filter(offer => !offer.fallback)];
	}

	/** How it stands, before who can take over is looked up. Null with nothing to switch. */
	async function standing(of: Judged): Promise<OrchestratorSwitch | null> {
		const { repository, saved, session } = of;
		const record = saved.lead;
		const lead = shownOf(record, session);
		const to = takeovers.to(repository);
		if (to !== undefined) return { ...lead, switching: to };
		if (session !== null) return { ...lead, ...(session.state === "working" ? { working: true as const } : {}) };
		if (await parts.asleep(repository)) return { ...lead, asleep: true };
		if (record?.pending !== undefined) return { ...lead, unfinished: { to: record.pending.to, why: whyUnfinished(record) } };
		return hasRun(saved) ? lead : null;
	}

	async function viewOf(repository: string, wanted: boolean): Promise<OrchestratorSwitchView> {
		if (!await enabled() || !parts.ready()) return { repository, lead: null };
		const of = await judged(repository);
		const lead = await standing(of);
		if (lead === null || lead.switching !== undefined || lead.asleep) return { repository, lead };
		const low = await atLimit(of);
		const stopped = low === null ? {} : { stopped: { why: `${lead.from}'s ${low.label} limit${low.model === null ? "" : ` for ${low.model}`} is used up.`, resetsAt: low.resetsAt } };
		if (!wanted && low === null && lead.unfinished === undefined) return { repository, lead };
		const offered = await offers(of);
		return { repository, lead: { ...lead, ...stopped, offers: offered, ...(offered.length > 0 ? {} : { noOffer: NO_OFFER }) } };
	}

	async function save(repository: string, next: (lead: LeadRecord | undefined) => LeadRecord | null): Promise<void> {
		await parts.saved.change(repository, saved => withLead(saved, next(saved.lead)));
	}

	/** Keep who leads, and that it was stopped, as the record says it. */
	async function observe(repository: string): Promise<void> {
		const of = await judged(repository);
		const { session, sources } = of;
		if (session === null || session.name === null || takeovers.to(repository) !== undefined) return;
		const low = await atLimit(of);
		const next = caughtUp(of.saved.lead, session, sources);
		if (low !== null) next.history[next.history.length - 1] = { ...next.history.at(-1)!, out: true };
		if (JSON.stringify(next) !== JSON.stringify(of.saved.lead)) await save(repository, () => next);
	}

	async function tell(repository: string): Promise<void> {
		const view = await cycle.tell(repository);
		// A stopped one is looked at again, also with nothing else happening.
		if (view !== null) cycle.wake(repository, view.lead?.stopped === undefined ? [] : [Date.parse(view.lead.stopped.resetsAt ?? "")], () => void look(repository));
	}

	async function lookNow(repository: string): Promise<void> {
		// What could not be read or saved is tried again at the next change.
		if (parts.ready() && parts.elsewhere() === null) await enabled().then(on => on ? observe(repository) : undefined).catch(() => {});
		await tell(repository).catch(() => {});
	}

	const look = (repository: string) => turn(repository, () => lookNow(repository));

	/** Why nothing is switched at all, or null. */
	async function whyNot(): Promise<string | null> {
		if (!parts.ready()) return "Timber is still looking for its sessions.";
		return parts.elsewhere() ?? (await enabled() ? null : "Orchestration is off.");
	}

	/** Everything that can refuse a switch, asked before anything is closed. */
	async function preflight(of: Judged, { session }: OrchestratorChangeRequest, agent: string): Promise<{ refusal: string } | { lead: OrchestratorSwitch; to: ModelChoice }> {
		const lead = await standing(of);
		if (lead === null) return { refusal: NOTHING };
		if (lead.session !== session) return { refusal: CHANGED };
		// Also beside a running one: a marked chip may sleep while another runs, and nothing is closed for a switch that would not start.
		if (await parts.asleep(of.repository)) return { refusal: ASLEEP };
		const setting = findAgent(of.settings.agents, agent);
		if (setting === null) return { refusal: `There is no agent named ${agent} in Settings, Agents.` };
		if (of.session?.name === agent) return { refusal: `${agent} leads already.` };
		const one = await candidate(of, setting);
		const why = whyNotLeading(one, await spentBy(of), of.sources);
		return why === null ? { lead, to: choiceOf(one.choice) } : { refusal: why };
	}

	/** What a switch is made of, once nothing refuses it. */
	interface Switch {
		agent: string;
		choice: ModelChoice;
		/** The session of the orchestrator that runs, or null. */
		session: string | null;
		/** The session of the one that led last, whose unread decisions the new one is told. */
		left: string | null;
		from: string | null;
		stopped: boolean;
		questions: string[];
	}

	/** Close the old orchestrator, or answer why nothing was closed. */
	async function closeOld(repository: string, { session }: Switch): Promise<string | null> {
		const running = await parts.orchestrator(repository);
		if ((running?.id ?? null) !== session) return CHANGED;
		if (running !== null) await parts.close(running.id);
		return null;
	}

	/** What the new orchestrator is sent, once the closed one's folder is saved. */
	async function promptAfter(repository: string, one: Switch): Promise<string> {
		await parts.leftSaved();
		return switchPrompt(orchestratorHandover(one, await parts.crewPlans.facts(repository, one.left)));
	}

	async function openNew(repository: string, { agent, choice }: Switch, brief: string): Promise<string | null> {
		const why = pasteProblem(brief) ?? await whyNot() ?? (await parts.asleep(repository) ? ASLEEP : null);
		if (why !== null) return why;
		const request: OpenTerminalRequest = { repository, worktree: repository, cols: 80, rows: 24, agent, ...choice, orchestrator: {} };
		const result = await parts.open(request, brief);
		return result.outcome === "opened" ? null : result.message;
	}

	async function switchOf(of: Judged, { session }: OrchestratorChangeRequest, agent: string, checked: { lead: OrchestratorSwitch; to: ModelChoice }): Promise<Switch> {
		const record = of.saved.lead;
		return {
			agent, choice: checked.to, session, from: checked.lead.from,
			left: session ?? record?.session ?? null,
			// What runs is judged as it is now; only a closed one is known by what was kept of it.
			stopped: session === null ? record?.history.at(-1)?.out === true : await atLimit(of) !== null,
			questions: session === null ? record?.pending?.questions ?? [] : parts.questions().filter(question => question.session === session).map(question => question.text),
		};
	}

	async function switchTo(of: Judged, request: OrchestratorChangeRequest, agent: string): Promise<OrchestratorChangeAnswer> {
		const checked = await preflight(of, request, agent);
		if ("refusal" in checked) return refused(checked.refusal);
		const { repository, sources } = of;
		const record = of.saved.lead;
		const one = await switchOf(of, request, agent, checked);
		const history = record?.history ?? [];
		const why = await takeovers.run<LeadRecord>({
			key: repository,
			to: agent,
			before: record ?? null,
			pending: { history, ...(one.left === null ? {} : { session: one.left }), pending: { to: agent, questions: one.questions } },
			save: next => save(repository, () => next),
			// The new session's id is kept at the look that follows.
			done: handover => ({ history: [...history, { ...workedOn(agent, sources), ...chosenModel(one.choice) }], handover }),
			around: run => parts.crewPlans.inTurn(repository, run),
			close: () => closeOld(repository, one),
			handover: () => promptAfter(repository, one),
			start: brief => openNew(repository, one, brief),
			tell: () => tell(repository),
		});
		if (why !== null) return refused(why);
		// What was decided for a chat that never heard it went with the handover (issue 1557).
		await parts.crewPlans.decisionsTold(repository);
		return DONE;
	}

	async function applied({ change, ...request }: OrchestratorChangeRequest): Promise<OrchestratorChangeAnswer> {
		const { repository } = request;
		if (change.kind === "dismiss") {
			await save(repository, record => {
				if (record === undefined) return null;
				const kept = withoutSwitch(record);
				return kept.history.length === 0 ? null : kept;
			});
			return DONE;
		}
		await observe(repository);
		return switchTo(await judged(repository), { ...request, change }, change.agent);
	}

	/** A chat took over: the sleeping ones lead no more, who led begins again, and a plan that waits is its to propose. */
	async function leads(repository: string, session: TerminalSession): Promise<PickOrchestratorAnswer> {
		// The mark has moved: what fails from here is no refusal, and stops none of the rest.
		for (const step of [() => parts.unleadSleeping(repository), () => save(repository, () => null), () => parts.crewPlans.handOn(repository, session.id)]) {
			await step().catch((error: unknown) => console.warn(`After another chat was picked as the orchestrator: ${messageOf(error)}`));
		}
		return { outcome: "picked", session };
	}

	/** Pick a chat that runs. */
	async function pickRunning(repository: string, id: string, message: string | null): Promise<PickOrchestratorAnswer> {
		const chat = parts.chat(id);
		if (chat === null) return noPick(PICK_BLOCKS.gone);
		// The one that orchestrates already, and was told how: there is nothing to do.
		if (leadsRepository(chat) && isBriefed(chat)) return { outcome: "picked", session: chat };
		if (pickMessage(isBriefed(chat), await parts.crewPlans.waiting(repository)) !== message) return noPick(PICK_CHANGED);
		const led = await parts.lead(id, repository, message);
		return led.ok ? leads(repository, led.session) : noPick(led.message);
	}

	/** Pick a chat to start: a sleeping one, or a new one. */
	async function pickStarting(repository: string, request: OpenTerminalRequest, message: string | null): Promise<PickOrchestratorAnswer> {
		const briefed = request.briefed === true && request.resume !== undefined;
		if (pickMessage(briefed, await parts.crewPlans.waiting(repository)) !== message) return noPick(PICK_CHANGED);
		const result = await parts.openPicked(request, message);
		if (result.outcome !== "opened") return noPick(result.message);
		// Another start of the same saved chat may have answered, without the mark.
		return result.session.orchestrator ? leads(repository, result.session) : noPick(PICK_CHANGED);
	}

	async function picked({ repository, chat, message }: PickOrchestratorRequest): Promise<PickOrchestratorAnswer> {
		if (takeovers.to(repository) !== undefined) return noPick(SWITCHING);
		if (await parts.crewPlans.underWay(repository)) return noPick(PICK_LOCKED);
		return "session" in chat ? pickRunning(repository, chat.session, message) : pickStarting(repository, chat.open, message);
	}

	async function pick(asked: unknown): Promise<PickOrchestratorAnswer> {
		const request = readPick(asked);
		if (request === null) return noPick("The request names no chat to pick.");
		const { repository } = request;
		if (!await parts.includes(repository)) return noPick("That repository is not in this app's list.");
		const why = await whyNot() ?? (takeovers.to(repository) === undefined ? null : SWITCHING);
		if (why !== null) return noPick(why);
		return turn(repository, async () => {
			const answer = await parts.crewPlans.inTurn(repository, () => picked(request)).catch((error: unknown) => noPick(messageOf(error)));
			await lookNow(repository);
			return answer;
		});
	}

	return {
		pick,
		async read(repository, offers) {
			return await parts.includes(repository) ? viewOf(repository, offers) : null;
		},
		async change(asked) {
			const request = readOrchestratorChange(asked);
			if (request === null) return refused("The request names no change to an orchestrator this app knows.");
			if (!await parts.includes(request.repository)) return refused("That repository is not in this app's list.");
			const why = await whyNot();
			if (why !== null) return refused(why);
			return turn(request.repository, async () => {
				const answer = await applied(request).catch((error: unknown) => refused(messageOf(error)));
				await lookNow(request.repository);
				return answer;
			});
		},
		switching: repository => takeovers.to(repository) !== undefined,
		look,
		lookAll: () => cycle.lookAll(look),
		forget: cycle.forget,
	};
}
