import { useEffect, useMemo, useState } from "react";
import type { Repository } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import { type Tag, WORK_TAG_ID, tagColorVariable } from "../../shared/worktree-tags";
import { type NewWorktreeInput, type NewWorktreeProgress, type NewWorktreeRun, type StartChoice, SETUP_NOTE, hasName, defaultStart, newWorktreeCommand, runNewWorktree, setupCommandFor, startChoices, startKey, startLabel, startNote } from "../action-plan";
import { ConnectionStatus, Chevron, type Status } from "./parts";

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

/** The agents saved in Settings, Agents and found on the desktop, by name. Empty while they are read, and when they cannot be. */
function useAgents(engine: PhoneEngine): string[] | null {
	const [agents, setAgents] = useState<string[] | null>(null);
	useEffect(() => {
		let alive = true;
		engine.listStartableAgents().then(found => alive && setAgents(found), () => alive && setAgents([]));
		return () => {
			alive = false;
		};
	}, [engine]);
	return agents;
}

/** Create worktree: the step it is on while it runs, and how it ended when it stopped. Done goes on, with the notes. */
function useCreate(engine: PhoneEngine, input: NewWorktreeInput, onChanged: () => void, onDone: (run: NewWorktreeRun) => void) {
	const [step, setStep] = useState<NewWorktreeProgress | null>(null);
	const [ended, setEnded] = useState<NewWorktreeRun | null>(null);
	const create = async () => {
		setEnded(null);
		setStep("creating");
		const run = await runNewWorktree(engine, input, setStep);
		setStep(null);
		if (run.changed) onChanged();
		if (run.problem === null) return onDone(run);
		setEnded(run);
	};
	return { step, ended, create };
}

/** New worktree in one repository: Name, Tag, Start, Run setup scripts, the commands it will run on the desktop, and Create worktree. */
export function NewWorktreeScreen({ engine, repository, tags, status, onBack, onChanged, onDone }: NewWorktreeScreenProps) {
	const agents = useAgents(engine);
	const [name, setName] = useState("");
	const [tag, setTag] = useState(WORK_TAG_ID);
	const [chosen, setChosen] = useState<StartChoice | null>(null);
	const [setup, setSetup] = useState(true);
	const start = chosen ?? defaultStart(agents ?? []);
	const { step, ended, create } = useCreate(engine, { repository: repository.path, name, tag, start, setup }, onChanged, onDone);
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
			<div className="scroller commit-body">
				<h2 className="commit-title">New worktree in {repository.name}</h2>
				<div className="field">
					<label htmlFor="worktree-name">Name</label>
					<input id="worktree-name" value={name} disabled={running} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={event => setName(event.target.value)} />
					{ended?.problem != null && <p className="field-error" role="alert" data-problem="name">{ended.problem}</p>}
				</div>
				<TagChips tags={tags} chosen={tag} disabled={running} onChoose={setTag} />
				<StartChips choices={startChoices(agents ?? [])} chosen={start} disabled={running} onChoose={setChosen} />
				<label className="switch-row" data-switch="setup">
					<input type="checkbox" checked={setup} disabled={running} onChange={event => setSetup(event.target.checked)} />
					<span>Run setup scripts</span>
				</label>
				<Commands repository={repository.path} name={name} start={start} setup={setup} />
				{ended !== null && ended.notes.map((note, index) => <p key={index} className="commit-blocker" data-note="new-worktree">{note}</p>)}
				<button type="button" className="button-main" data-action="create" disabled={running || !hasName(name)} onClick={() => void create()}>{running ? PROGRESS[step] : "Create worktree"}</button>
				<button type="button" className="button-second" data-action="cancel" disabled={running} onClick={onBack}>Cancel</button>
			</div>
		</main>
	);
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

/** Runs on the desktop: `timber new` as typed, then setup's command when Run setup scripts is on, then what starts. */
function Commands({ repository, name, start, setup }: { repository: string; name: string; start: StartChoice; setup: boolean }) {
	const shown = useMemo(() => newWorktreeCommand(repository, name), [repository, name]);
	const started = startNote(start, setup);
	return (
		<>
			<div className="commit-label">Runs on the desktop</div>
			<pre className="commands" data-commands="new">{shown}</pre>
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
