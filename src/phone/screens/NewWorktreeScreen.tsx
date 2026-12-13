import { useEffect, useRef, useState } from "react";
import type { Repository } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import { type Tag, WORK_TAG_ID, tagColorVariable } from "../../shared/worktree-tags";
import { ModeSwitch } from "../../mainview/components/worktree-modes/ModeSwitch";
import { NameField } from "../../mainview/components/worktree-modes/name-field";
import { TrackerField } from "../../mainview/components/worktree-modes/tracker-choice";
import { type NewWorktreeInput, type NewWorktreeProgress, type NewWorktreeRun, type StartChoice, SETUP_NOTE, defaultStart, keptStart, runNewWorktree, setupCommandFor, startChoices, startKey, startLabel, startNote } from "../action-plan";
import { START_MODES, type StartFrom } from "../start-from";
import { createLabel, newWorktreeInput, targetCommand, targetOf } from "../start-target";
import { type StartFromSources, useStartFrom } from "../use-start-from";
import { BranchPicker } from "./BranchPicker";
import { ConnectionStatus, Chevron, FormScroller, type Status } from "./parts";

export interface NewWorktreeScreenProps {
	engine: PhoneEngine;
	repository: Repository;
	tags: readonly Tag[];
	status: Status;
	onBack: () => void;
	/** The worktree is made (or may be): read the repository again. */
	onChanged: () => void;
	/** Everything ended well: back to Workspace, with what did not start and any agent still waiting for setup. */
	onDone: (run: NewWorktreeRun) => void;
}

const PROGRESS: Record<NewWorktreeProgress, string> = {
	creating: "Creating…",
	tagging: "Setting the tag…",
	setup: "Starting setup…",
	starting: "Starting…",
};

/**
 * The agents saved in Settings, Agents and found on the desktop, by name. Empty while they are read, and when they
 * cannot be. Read again when the desktop says the saved agents changed (issue 867), and the newest read wins.
 */
function useAgents(engine: PhoneEngine): string[] | null {
	const [agents, setAgents] = useState<string[] | null>(null);
	useEffect(() => {
		let alive = true;
		let latest = 0;
		const read = () => {
			latest += 1;
			const mine = latest;
			engine.listStartableAgents().then(found => alive && latest === mine && setAgents(found), () => alive && latest === mine && setAgents([]));
		};
		read();
		const stop = engine.onAgentsChanged(read);
		return () => {
			alive = false;
			stop();
		};
	}, [engine]);
	return agents;
}

/** The start the person chose, kept while the agents allow it, and otherwise the default; with every choice to show. */
function useStartChoice(agents: string[] | null) {
	const [chosen, choose] = useState<StartChoice | null>(null);
	const found = agents ?? [];
	return { start: keptStart(chosen, found) ?? defaultStart(found), choices: startChoices(found), choose };
}

/** Create worktree: the step it is on while it runs, and how it ended when it stopped. Done goes on, with the notes. */
function useCreate(engine: PhoneEngine, from: StartFrom, input: NewWorktreeInput, onChanged: () => void, onDone: (run: NewWorktreeRun) => void) {
	const [step, setStep] = useState<NewWorktreeProgress | null>(null);
	const [ended, setEnded] = useState<{ from: StartFrom; run: NewWorktreeRun } | null>(null);
	const create = async () => {
		setEnded(null);
		setStep("creating");
		const run = await runNewWorktree(engine, input, setStep);
		setStep(null);
		if (run.changed) onChanged();
		if (run.problem === null) return onDone(run);
		setEnded({ from, run });
	};
	// How a run ended is said only with the mode it started in, never under another mode's field.
	return { step, ended: ended?.from === from ? ended.run : null, create };
}

/** The Name's words on the phone: the desktop's, without its list of issue forms, which the list under the field shows. */
const NAME_HINT = "A branch name, a sentence, or an issue.";

/** Put the phone's keyboard away when it is in `box`. A field elsewhere keeps it. */
function dropKeyboard(box: HTMLElement | null): void {
	box?.querySelector<HTMLElement>(":focus")?.blur();
}

/**
 * Name, with the desktop's issue suggestions floating under it. The list
 * closes when Name loses the keyboard, and a tap outside the field takes the
 * keyboard away, since a phone's browser leaves it on a tap on plain space.
 * A pick fills Name with the issue and puts the keyboard away.
 */
function NameBox({ sources, disabled, problem }: { sources: StartFromSources; disabled: boolean; problem: string | null }) {
	const box = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const away = (event: PointerEvent) => {
			if (!box.current?.contains(event.target as Node)) dropKeyboard(box.current);
		};
		document.addEventListener("pointerdown", away);
		return () => document.removeEventListener("pointerdown", away);
	}, []);
	const picked = (name: string) => {
		sources.setName(name);
		dropKeyboard(box.current);
	};
	return (
		<div ref={box} data-field="name">
			<NameField value={sources.picks.name} suggestions={sources.suggestions} disabled={disabled} hint={NAME_HINT} onChange={sources.setName} onPick={picked} />
			{problem !== null && <p className="field-error" role="alert" data-problem="name">{problem}</p>}
		</div>
	);
}

/** The field of the mode chosen: Name for New branch, or Branch for Existing branch. Only that field is drawn, so a problem shows under it. */
function SourceField({ sources, disabled, problem }: { sources: StartFromSources; disabled: boolean; problem: string | null }) {
	const { picks } = sources;
	if (picks.from === "name") return <NameBox sources={sources} disabled={disabled} problem={problem} />;
	return <BranchPicker text={sources.branchText} listed={sources.listed} open={sources.listOpen} picked={picks.branch} disabled={disabled} problem={problem} onText={sources.setBranchText} onPick={sources.pickBranch} onFocus={() => picks.branch === null && sources.openList()} />;
}

/** The bar at the bottom: Cancel, and Create worktree with its step while it runs. */
function FormFoot({ label, running, ready, onCancel, onCreate }: { label: string; running: boolean; ready: boolean; onCancel: () => void; onCreate: () => void }) {
	return (
		<div className="form-foot">
			<button type="button" className="button-second" data-action="cancel" disabled={running} onClick={onCancel}>Cancel</button>
			<button type="button" className="button-main" data-action="create" disabled={running || !ready} onClick={onCreate}>{label}</button>
		</div>
	);
}

/** New worktree in one repository: the mode (New branch or Existing branch) and its field, Tag, Tracker, Start, Run setup scripts, the command it will run on the desktop, and Cancel and Create worktree in a bar at the bottom. */
export function NewWorktreeScreen({ engine, repository, tags, status, onBack, onChanged, onDone }: NewWorktreeScreenProps) {
	const agents = useAgents(engine);
	const [tag, setTag] = useState(WORK_TAG_ID);
	const { start, choices, choose } = useStartChoice(agents);
	const [setup, setSetup] = useState(true);
	const sources = useStartFrom(engine, repository.path);
	const { picks } = sources;
	const target = targetOf(picks);
	const { step, ended, create } = useCreate(engine, picks.from, newWorktreeInput(repository.path, target, { tag, start, setup }), onChanged, onDone);
	const running = step !== null;

	return (
		<main className="screen" data-screen="new-worktree">
			<header className="header diff-header">
				<button type="button" className="back" aria-label="Back" onClick={onBack} disabled={running}>
					<Chevron back size={20} />
				</button>
				<div className="worktree-title">
					<h1>New worktree</h1>
					<span className="row-detail">{repository.name}</span>
				</div>
				<ConnectionStatus status={status} />
			</header>
			<FormScroller>
				<ModeSwitch labels={START_MODES.map(each => each.label)} selected={START_MODES.findIndex(each => each.id === picks.from)} disabled={running} onSelect={index => sources.setFrom(START_MODES[index]!.id)} />
				<SourceField sources={sources} disabled={running} problem={ended?.problem ?? null} />
				<TagChips tags={tags} chosen={tag} disabled={running} onChoose={setTag} />
				{picks.from === "name" && <TrackerField options={sources.trackers} chosen={picks.tracker} disabled={running} onPick={sources.setTracker} />}
				<StartChips choices={choices} chosen={start} disabled={running} onChoose={choose} />
				<SetupSwitch checked={setup} disabled={running} onChange={setSetup} />
				<Commands command={targetCommand(repository.path, picks)} from={picks.from} start={start} setup={setup} />
				<Notes ended={ended} />
			</FormScroller>
			<FormFoot label={step === null ? createLabel(picks.from) : PROGRESS[step]} running={running} ready={target !== null} onCancel={onBack} onCreate={() => void create()} />
		</main>
	);
}

function SetupSwitch({ checked, disabled, onChange }: { checked: boolean; disabled: boolean; onChange: (checked: boolean) => void }) {
	return (
		<label className="switch-row" data-switch="setup">
			<input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
			<span>Run setup scripts</span>
		</label>
	);
}

/** What did not go as hoped when the worktree was made, one line each. */
function Notes({ ended }: { ended: NewWorktreeRun | null }) {
	return <>{(ended?.notes ?? []).map((note, index) => <p key={index} className="commit-blocker" data-note="new-worktree">{note}</p>)}</>;
}

function TagChips({ tags, chosen, disabled, onChoose }: { tags: readonly Tag[]; chosen: string; disabled: boolean; onChoose: (id: string) => void }) {
	return (
		<div className="field" data-field="tag">
			<div className="commit-label">Tag</div>
			<div className="chips">
				{tags.map(each => (
					<button key={each.id} type="button" className="chip" data-tag={each.id} aria-pressed={each.id === chosen} disabled={disabled} style={each.id === chosen ? { borderColor: tagColorVariable(each.color) } : undefined} onClick={() => onChoose(each.id)}>
						<span className="chip-dot" aria-hidden="true" style={{ background: tagColorVariable(each.color) }} />
						{each.name}
					</button>
				))}
			</div>
		</div>
	);
}

function StartChips({ choices, chosen, disabled, onChoose }: { choices: StartChoice[]; chosen: StartChoice; disabled: boolean; onChoose: (choice: StartChoice) => void }) {
	return (
		<div className="field" data-field="start">
			<div className="commit-label">Start</div>
			<div className="chips">
				{choices.map(choice => (
					<button key={startKey(choice)} type="button" className="chip chip-start" data-start={startKey(choice)} aria-pressed={startKey(choice) === startKey(chosen)} disabled={disabled} onClick={() => onChoose(choice)}>{startLabel(choice)}</button>
				))}
			</div>
		</div>
	);
}

/** Runs on the desktop: `timber new` as sent, or `timber open` for the branch; then setup's command when Run setup scripts is on, then what starts. */
function Commands({ command, from, start, setup }: { command: string | null; from: StartFrom; start: StartChoice; setup: boolean }) {
	const started = startNote(start, setup);
	return (
		<>
			<div className="commit-label">Runs on the desktop</div>
			{command === null ? <p className="sheet-note" data-note="no-command">Pick a branch to see the command.</p> : <pre className="commands" data-commands={from === "branch" ? "open" : "new"}>{command}</pre>}
			{setup && (
				<>
					<p className="sheet-note">{SETUP_NOTE}</p>
					<pre className="commands" data-commands="setup">{setupCommandFor(null)}</pre>
				</>
			)}
			{started !== null && <p className="sheet-note" data-note="start">{started}</p>}
		</>
	);
}
