import { type AgentSetting, findAgent } from "./agent";
import { type ModelChoice, choiceOf, commandModels } from "./agent-model";
import type { UsedAccount } from "./agent-rules";
import { modelsApart } from "./agent-usage";
import type { CrewQuestion } from "./crew";
import type { CrewPlanRunner } from "./crew-plan-runner";
import { type CrewRole, roleFor } from "./crews";
import { type ProgramOf, savedCommand } from "./dispatch-offer";
import { type DispatchClock, type DispatchParts, SYSTEM_CLOCK } from "./dispatch-runner";
import type { SavedDispatches } from "./dispatch-queue";
import { messageOf } from "./error-message";
import type { FollowUpSession } from "./follow-up";
import {
	type LeadRecord, type LedBy, type OrchestratorChangeAnswer, type OrchestratorChangeRequest, type OrchestratorSwitch, type OrchestratorSwitchView,
	chosenModel, orchestratorHandover, readOrchestratorChange, switchPrompt, whyNotLeading,
} from "./orchestrator-switch";
import { type LowPlan, type PlanReading, judgePlan } from "./plan-hold";
import type { Preferences } from "./preferences";
import { type OpenTerminalRequest, type OpenTerminalResult, pasteProblem } from "./terminal";
import { createTurns } from "./turns";
import { CUT_SHORT, type Candidate, type OfferSources, offerOf, offerSources, stoppedBy, usedUp, workedOn } from "./worker-limit";

/**
 * Switches a repository's orchestrator to another agent, and notices one that
 * stopped at its plan limit (issue 1249). The main process and the mock engine
 * run this same code over their own parts.
 *
 * - Only a person's press switches: the app never does by itself.
 * - The old orchestrator is closed before the new one starts, in the crew
 *   plan's turn, so none of its commands lands after what the new one is told.
 * - Only the orchestrator's session is closed. No worker is touched.
 */
export interface OrchestratorSwitchParts {
	saved: DispatchParts["saved"];
	crewPlans: Pick<CrewPlanRunner, "inTurn" | "facts">;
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
	/** Look again and tell. */
	look(repository: string): Promise<void>;
	lookAll(): void;
}

/** How often a stopped orchestrator is looked at again, at most: as often as a client may be asked. */
const RECHECK_MILLISECONDS = 5 * 60_000;

const DONE: OrchestratorChangeAnswer = { outcome: "done" };
const refused = (message: string): OrchestratorChangeAnswer => ({ outcome: "refused", message });

const CHANGED = "The orchestrator changed meanwhile. Look at its tile again.";
const ASLEEP = "The orchestrator sleeps. Press Start to wake it, or Stop to close it, then switch.";
const NOTHING = "There is no orchestrator to switch.";
const NO_OFFER = "No other saved agent can take over now.";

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

/** The model the command sets, or the one chosen, or null for the agent's own. */
function modelOf(setting: AgentSetting, chosen: string | undefined): string | null {
	const command = savedCommand(setting);
	return chosen ?? (command === null ? null : commandModels(command.executable, command.arguments, command.chosen)?.fixedModel ?? null);
}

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
	const { pending: _pending, failed: _failed, ...kept } = record;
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
	const clock = parts.clock ?? SYSTEM_CLOCK;
	const turn = createTurns();
	const switching = new Map<string, string>();
	const told = new Map<string, string>();
	/** Calls off the timer of each repository that looks again. */
	const wakes = new Map<string, () => void>();

	const enabled = async () => (await parts.preferences()).showOrchestration;

	async function judged(repository: string): Promise<Judged> {
		const [saved, settings, session] = await Promise.all([parts.saved.read(repository), parts.preferences(), parts.orchestrator(repository)]);
		return { repository, saved, settings, sources: offerSources(settings, parts), session };
	}

	const planOf = (setting: AgentSetting) => parts.planFor(setting).catch(() => null);

	/** The limit that stopped the running orchestrator, or null. The plan is read only once it stopped. */
	async function atLimit({ session, settings }: Judged): Promise<LowPlan | null> {
		if (session === null || session.name === null || stoppedBy({ session, pull: null, reported: false }) === null) return null;
		const setting = findAgent(settings.agents, session.name);
		if (setting === null) return null;
		const plan = await planOf(setting);
		return usedUp(plan, modelOf(setting, session.model), plan !== null && modelsApart(plan.agent), clock.now());
	}

	/** Whether the account that led is used up, or its limit cannot be read. */
	async function isSpent({ settings }: Judged, entry: LedBy): Promise<boolean> {
		if (entry.out) return true;
		if (entry.provider === null) return false;
		const setting = findAgent(settings.agents, entry.agent);
		if (setting === null) return true;
		const plan = await planOf(setting);
		const apart = plan !== null && modelsApart(plan.agent);
		return judgePlan(plan, { model: modelOf(setting, entry.model), apart, floor: 1, reserve: 0 }, clock.now()).state !== "ok";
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
		const plan = await planOf(setting);
		const low = usedUp(plan, modelOf(setting, choice.model), plan !== null && modelsApart(plan.agent), clock.now());
		return { setting, choice, plan: low };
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
		const to = switching.get(repository);
		if (to !== undefined) return { ...lead, switching: to };
		if (session !== null) return { ...lead, ...(session.state === "working" ? { working: true as const } : {}) };
		if (await parts.asleep(repository)) return { ...lead, asleep: true };
		if (record?.pending !== undefined) return { ...lead, unfinished: { to: record.pending.to, why: record.failed ?? CUT_SHORT } };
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
		if (session === null || session.name === null || switching.has(repository)) return;
		const low = await atLimit(of);
		const next = caughtUp(of.saved.lead, session, sources);
		if (low !== null) next.history[next.history.length - 1] = { ...next.history.at(-1)!, out: true };
		if (JSON.stringify(next) !== JSON.stringify(of.saved.lead)) await save(repository, () => next);
	}

	/** Look again while it is stopped: at the reset, and no later than in 5 minutes. */
	function setWake({ repository, lead }: OrchestratorSwitchView): void {
		wakes.get(repository)?.();
		wakes.delete(repository);
		if (lead?.stopped === undefined) return;
		const now = clock.now();
		const reset = Date.parse(lead.stopped.resetsAt ?? "");
		const next = Math.min(now + RECHECK_MILLISECONDS, reset > now ? reset : Infinity);
		wakes.set(repository, clock.later(next - now, () => {
			wakes.delete(repository);
			void look(repository);
		}));
	}

	async function tell(repository: string): Promise<void> {
		if (!await parts.includes(repository)) return;
		const view = await viewOf(repository, false);
		setWake(view);
		const text = JSON.stringify(view);
		if (text === (told.get(repository) ?? JSON.stringify({ repository, lead: null }))) return;
		told.set(repository, text);
		parts.tell(view);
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

	/** How a switch went: the new agent runs with `brief`, none started (`failed`), or nothing was closed (`kept`). */
	type Outcome = { brief: string } | { failed: string } | { kept: string };

	/** Close the old orchestrator and start the new one. Runs in the crew plan's turn. */
	async function handOver(repository: string, one: Switch): Promise<Outcome> {
		const running = await parts.orchestrator(repository);
		if ((running?.id ?? null) !== one.session) return { kept: CHANGED };
		if (running !== null) await parts.close(running.id);
		await parts.leftSaved();
		const facts = await parts.crewPlans.facts(repository, one.left);
		const brief = switchPrompt(orchestratorHandover(one, facts));
		const why = pasteProblem(brief) ?? await whyNot() ?? (await parts.asleep(repository) ? ASLEEP : null);
		if (why !== null) return { failed: why };
		const request: OpenTerminalRequest = { repository, worktree: repository, cols: 80, rows: 24, agent: one.agent, ...one.choice, orchestrator: {} };
		const result = await parts.open(request, brief);
		return result.outcome === "opened" ? { brief } : { failed: result.message };
	}

	async function settled(of: Judged, one: Switch, outcome: Outcome): Promise<OrchestratorChangeAnswer> {
		const { repository, sources } = of;
		if ("kept" in outcome) {
			await save(repository, () => of.saved.lead ?? null).catch(() => {});
			return refused(outcome.kept);
		}
		if ("failed" in outcome) {
			await save(repository, record => record === undefined ? null : { ...record, failed: outcome.failed }).catch(() => {});
			return refused(outcome.failed);
		}
		const entry: LedBy = { ...workedOn(one.agent, sources), ...chosenModel(one.choice) };
		// The new session's id is kept at the look that follows.
		await save(repository, record => ({ history: [...record?.history ?? [], entry], handover: outcome.brief })).catch(() => {});
		return DONE;
	}

	async function switchTo(of: Judged, request: OrchestratorChangeRequest, agent: string): Promise<OrchestratorChangeAnswer> {
		const checked = await preflight(of, request, agent);
		if ("refusal" in checked) return refused(checked.refusal);
		const { repository } = of;
		const record = of.saved.lead;
		const one: Switch = {
			agent, choice: checked.to, session: request.session, from: checked.lead.from,
			left: request.session ?? record?.session ?? null,
			// What runs is judged as it is now; only a closed one is known by what was kept of it.
			stopped: request.session === null ? record?.history.at(-1)?.out === true : await atLimit(of) !== null,
			questions: request.session === null ? record?.pending?.questions ?? [] : parts.questions().filter(question => question.session === request.session).map(question => question.text),
		};
		const pending = { to: agent, questions: one.questions };
		try {
			await save(repository, kept => ({ history: kept?.history ?? [], ...(one.left === null ? {} : { session: one.left }), pending }));
		} catch (error) {
			return refused(`The switch could not be saved (${messageOf(error)}).`);
		}
		switching.set(repository, agent);
		await tell(repository).catch(() => {});
		try {
			const outcome = await parts.crewPlans.inTurn(repository, () => handOver(repository, one))
				.catch((error: unknown): Outcome => ({ failed: messageOf(error) }));
			return await settled(of, one, outcome);
		} finally {
			switching.delete(repository);
		}
	}

	async function applied({ change, ...request }: OrchestratorChangeRequest): Promise<OrchestratorChangeAnswer> {
		const { repository } = request;
		if (change.kind === "dismiss") {
			await save(repository, record => {
				if (record === undefined) return null;
				const { pending: _pending, failed: _failed, ...kept } = record;
				return kept.history.length === 0 ? null : kept;
			});
			return DONE;
		}
		await observe(repository);
		return switchTo(await judged(repository), { ...request, change }, change.agent);
	}

	return {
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
		look,
		lookAll() {
			void parts.repositories().then(all => Promise.all(all.map(look))).catch(() => {});
		},
	};
}
