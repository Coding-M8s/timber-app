import { type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import { type BaseEntry, initialOnto, savedBaseArgument } from "../../shared/rebase-command";
import type { TerminalSession } from "../../shared/terminal";
import { BaseField } from "../../mainview/components/BaseField";
import { type ActionOutcome, initialTitle, openSetup, pullRequestBase, pullRequestBlocker, pullRequestCommand, pullRequestRequest, rebaseSheet, rebaseTitle, runPullRequest, runRebase, setupSheet, shownRebaseTitle } from "../action-plan";
import { useReadOnce } from "../use-start-sources";
import { ActionSheet, type ShellState } from "./ActionSheet";

interface SheetProps {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	/** After a run: read the repository again, since a run with no answer may still have changed it. */
	onChanged: () => void;
	onCancel: () => void;
	/** Told whether an action runs in the sheet, which the phone's back gesture waits for. False again when the sheet closes. */
	onRunning?: ((running: boolean) => void) | undefined;
}

/** Runs an action, keeping whether it runs and how it ended, and telling the sheet's owner whether it runs. `clear` forgets how it ended, once the fields changed. */
function useRun(onChanged: () => void, onRunning: ((running: boolean) => void) | undefined) {
	const [running, setRunning] = useState(false);
	const report = useRef(onRunning);
	report.current = onRunning;
	useEffect(() => {
		report.current?.(running);
		return () => report.current?.(false);
	}, [running]);
	const [outcome, setOutcome] = useState<ActionOutcome | null>(null);
	const run = async (action: () => Promise<ActionOutcome>) => {
		setRunning(true);
		setOutcome(null);
		const told = await action();
		setRunning(false);
		setOutcome(told);
		onChanged();
	};
	const clear = useCallback(() => setOutcome(null), []);
	return { running, outcome, run, clear };
}

/** A tap on a listed branch puts the phone's keyboard away: the field keeps it otherwise, over the command and Run. */
function dropKeyboard(event: MouseEvent): void {
	if ((event.target as Element).closest("[role=option]") !== null && document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/**
 * The Rebase sheet: the desktop's Onto field with the same branches, starting as the saved base, and its notes, then how
 * it ended (issue 820). A conflict says what to do next and offers a shell. The worktree is read again under the open
 * sheet: what Onto holds stays, and the title follows the branch until Run is pressed (see `shownRebaseTitle`).
 */
export function RebaseSheet({ engine, repository, worktree, onChanged, onCancel, onRunning, onShell, shell }: SheetProps & { onShell: () => void; shell?: ShellState }) {
	const live = rebaseTitle(worktree);
	const [atRun, setAtRun] = useState(live);
	const [onto, setOnto] = useState(() => initialOnto(worktree.base, repository.remotes));
	const branches = useReadOnce(true, () => engine.listBranches(repository.path), () => null);
	const sheet = rebaseSheet(repository.path, worktree, onto, branches, repository.remotes);
	const { running, outcome, run, clear } = useRun(onChanged, onRunning);
	const entered = (next: BaseEntry) => {
		setOnto(next);
		clear();
	};
	const start = () => {
		setAtRun(live);
		void run(() => runRebase(engine, worktree, sheet.request, repository.remotes));
	};
	// Once it worked, the words about what it would do are over.
	const done = outcome?.tone === "done";
	const fields = (
		<fieldset className="sheet-fields" data-field="onto" disabled={running || done} onClick={dropKeyboard}>
			<BaseField label="Onto" entry={onto} onEntry={entered} bases={sheet.bases} disabled={running || done} autoFocus={false} browse={{ savedBase: savedBaseArgument(worktree.base) }} />
			{!done && sheet.ontoNotes.map(note => <p key={note} className="sheet-note">{note}</p>)}
		</fieldset>
	);
	return <ActionSheet name="rebase" title={shownRebaseTitle(live, atRun, running, outcome)} notes={done ? [] : sheet.notes} fields={fields} command={sheet.command} blocker={sheet.blocker} outcome={outcome} running={running} onRun={start} onCancel={onCancel} onShell={onShell} shell={shell} />;
}

/** The Run setup sheet: the setup command, and Run, which starts setup in a terminal and opens it. */
export function SetupSheet({ engine, repository, worktree, onChanged, onCancel, onRunning, onOpened }: SheetProps & { onOpened: (session: TerminalSession) => void }) {
	const sheet = useMemo(() => setupSheet(worktree), [worktree]);
	const { running, outcome, run } = useRun(onChanged, onRunning);
	const start = async (): Promise<ActionOutcome> => {
		const opened = await openSetup(engine, repository.path, worktree.path);
		if (opened.outcome === "opened") {
			onOpened(opened.session);
			return { tone: "done", title: null, text: "Setup started in a terminal.", files: [], link: null, shell: false };
		}
		return { tone: "failed", title: null, text: opened.message, files: [], link: null, shell: false };
	};
	return <ActionSheet name="setup" title={sheet.title} notes={[sheet.note]} command={sheet.command} blocker={sheet.blocker} outcome={outcome} running={running} onRun={() => void run(start)} onCancel={onCancel} />;
}

/** The title the sheet starts with, read from the worktree's last commit: null until it is read, and when it cannot be. */
function useHeadSubject(engine: PhoneEngine, repository: Repository, worktree: Worktree) {
	const [subject, setSubject] = useState<string | null>(null);
	useEffect(() => {
		let alive = true;
		engine.readHeadSubject({ repository: repository.path, worktree: worktree.path }).then(read => alive && setSubject(read), () => undefined);
		return () => {
			alive = false;
		};
	}, [engine, repository.path, worktree.path]);
	return subject;
}

/** The Open pull request sheet: Title from the last commit, Body, and Draft, then the command and Run. The new pull request's link opens in a new tab. */
export function PullRequestSheet({ engine, repository, worktree, onChanged, onCancel, onRunning }: SheetProps) {
	const subject = useHeadSubject(engine, repository, worktree);
	const [typedTitle, setTypedTitle] = useState<string | null>(null);
	const [body, setBody] = useState("");
	const [draft, setDraft] = useState(false);
	const { running, outcome, run } = useRun(onChanged, onRunning);
	const title = typedTitle ?? initialTitle(subject, worktree);
	const request = pullRequestRequest(repository.path, worktree, { title, body, draft });
	const base = pullRequestBase(worktree);
	const fields = (
		<>
			<label className="commit-label" htmlFor="pr-title">Title</label>
			<input id="pr-title" className="sheet-input" value={title} disabled={running} onChange={event => setTypedTitle(event.target.value)} />
			<label className="commit-label" htmlFor="pr-body">Description</label>
			<textarea id="pr-body" className="commit-message" value={body} disabled={running} onChange={event => setBody(event.target.value)} />
			<label className="switch-row" data-switch="draft">
				<input type="checkbox" checked={draft} disabled={running} onChange={event => setDraft(event.target.checked)} />
				<span>Draft</span>
			</label>
			{base !== null && <p className="sheet-note" data-base="pull-request">Opens into {base}, the base Timber saved for this worktree.</p>}
		</>
	);
	return <ActionSheet name="pull-request" title="Open a pull request" notes={[]} fields={fields} command={pullRequestCommand(request)} blocker={pullRequestBlocker(worktree, request)} outcome={outcome} running={running} onRun={() => void run(() => runPullRequest(engine, request))} onCancel={onCancel} />;
}
