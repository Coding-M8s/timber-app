import { useRef, useState } from "react";
import type { Repository, Worktree } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import type { PullConfirmSetting } from "../shared/pull-confirm-setting";
import { type SyncButton, type SyncOutcome, type SyncSheet, asksFirst, runSync, syncSheet } from "./commit-plan";

/** The pull setting when the desktop cannot say: ask first. */
const ASKING: PullConfirmSetting = { ask: true, skip: [] };

export interface SyncActionsInput {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	/** After any action, whatever it said: read the repository again. An action with no answer may still have run. */
	onChanged: () => void;
}

/**
 * What Pull and Push do on the phone, and what they said: whether one runs, the problem, the open sheet and how
 * the last one ended. The Commit screen and the Workspace list share it (issue 464), so a sheet runs, closes, and
 * says what happened the same way on both. A Push always opens its sheet; a Pull opens it unless the desktop's
 * Pull setting skips it for this repository.
 */
export function useSyncActions({ engine, repository, worktree, onChanged }: SyncActionsInput) {
	const [running, setRunning] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const [sheet, setSheet] = useState<SyncSheet | null>(null);
	const [outcome, setOutcome] = useState<SyncOutcome | null>(null);
	const setting = useRef<Promise<PullConfirmSetting> | null>(null);

	const begin = () => {
		setRunning(true);
		setProblem(null);
		setOutcome(null);
	};

	// Whatever happened, the list and the branch are read again: an action with no answer may still have run.
	const run = async (ready: SyncSheet) => {
		begin();
		const told = await runSync(engine, worktree, ready.request);
		setRunning(false);
		onChanged();
		setOutcome(told);
		if (told.tone === "done") setSheet(null);
	};

	const sync = async (button: SyncButton) => {
		const ready = syncSheet(button.action, repository.path, worktree, button.label);
		if (ready === null) return setProblem(`${button.label} has nothing to sync with.`);
		begin();
		setting.current ??= engine.readPullSetting().catch(() => ASKING);
		const asked = asksFirst(button.action, await setting.current, repository.path);
		setRunning(false);
		return asked ? setSheet(ready) : run(ready);
	};

	const closeSheet = () => {
		setSheet(null);
		setOutcome(null);
	};

	return { running, problem, sheet, outcome, begin, setRunning, setProblem, run, sync: (button: SyncButton) => void sync(button), closeSheet };
}
