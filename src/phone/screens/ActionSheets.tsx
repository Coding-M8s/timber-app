import { useEffect, useMemo, useRef, useState } from "react";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { type ActionOutcome, initialTitle, openSetup, pullRequestBase, pullRequestBlocker, pullRequestCommand, pullRequestRequest, rebaseSheet, runPullRequest, runRebase, setupSheet } from "../action-plan";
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

/** Runs an action, keeping whether it runs and how it ended, and telling the sheet's owner whether it runs. */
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
	return { running, outcome, run };
}

/** The Rebase sheet: onto the worktree's saved base, with the desktop's notes, then how it ended. A conflict offers a shell. */
export function RebaseSheet({ engine, repository, worktree, onChanged, onCancel, onRunning, onShell, shell }: SheetProps & { onShell: () => void; shell?: ShellState }) {
	const sheet = useMemo(() => rebaseSheet(repository.path, worktree, repository.remotes), [repository.path, repository.remotes, worktree]);
	const { running, outcome, run } = useRun(onChanged, onRunning);
	return <ActionSheet name="rebase" title={sheet.title} notes={sheet.notes} command={sheet.command} blocker={sheet.blocker} outcome={outcome} running={running} onRun={() => void run(() => runRebase(engine, worktree, sheet.request, repository.remotes))} onCancel={onCancel} onShell={onShell} shell={shell} />;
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
