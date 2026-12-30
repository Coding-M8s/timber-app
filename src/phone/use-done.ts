import { useEffect, useMemo, useRef, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import type { DonePreview } from "../shared/timber-done";
import { type DoneChoices, NO_DONE_CHOICES, doneNotice, runApply, runPreview } from "./done-format";

/**
 * Where the Done sheet stands (issue 458). A preview can be applied once: after an apply that did not remove the
 * worktree, or a preview that did not come, the only way on is a new preview.
 */
export type DoneState =
	| { kind: "previewing" }
	/** No preview was made, so nothing could be approved. */
	| { kind: "refused"; problem: string }
	| { kind: "ready"; id: string; preview: DonePreview }
	| { kind: "applying"; id: string; preview: DonePreview }
	/** The apply did not remove the worktree. Its preview is spent. */
	| { kind: "stopped"; problem: string; preview: DonePreview }
	| { kind: "removed" };

export interface DoneTarget {
	engine: Pick<PhoneEngine, "previewDone" | "applyDone">;
	repository: string;
	path: string;
	/** The worktree's name in the list, for what is told of its review. */
	label: string;
	/** Whether the sheet shows the switch for deleting the review, which starts on. */
	reviewOffered: boolean;
	/** The worktree is gone: the page leaves its screens, reads the repository again, and says `notice`, of a review not deleted. */
	onRemoved: (notice: string | null) => void;
	/** Whether the desktop can be asked now. */
	connected: boolean;
	/** Told whether the apply runs, which the phone's back gesture waits for. False again when the sheet closes. */
	onRunning: (running: boolean) => void;
}

/** What the sheet draws: the keep choices and where the removal stands. */
export interface DoneSnapshot {
	choices: DoneChoices;
	state: DoneState;
}

export interface DoneControllerOptions {
	repository: string;
	path: string;
	label: string;
	reviewOffered: boolean;
	/** The engine and the removal callback as they are now: read at each use, so a new render's are the ones used. */
	latest: () => Pick<DoneTarget, "engine" | "onRemoved">;
	changed: (snapshot: DoneSnapshot) => void;
}

/**
 * The plain core of one Done sheet, without React. It asks for a preview when started and whenever a keep box changes
 * or Preview again is pressed; an answer to an earlier ask is dropped. Apply sends the id of the preview on screen, once.
 */
export function createDoneController({ repository, path, label, reviewOffered, latest, changed }: DoneControllerOptions) {
	let choices: DoneChoices = { ...NO_DONE_CHOICES, deleteReview: reviewOffered };
	let state: DoneState = { kind: "previewing" };
	let ticket = 0;
	let open = true;
	const show = (next: DoneState): void => {
		state = next;
		if (open) changed({ choices, state });
	};

	const preview = async (asked: DoneChoices): Promise<void> => {
		const mine = ++ticket;
		show({ kind: "previewing" });
		const answer = await runPreview(latest().engine, repository, path, asked);
		if (mine !== ticket) return;
		show(answer.outcome === "previewed" ? { kind: "ready", id: answer.id, preview: answer.preview } : { kind: "refused", problem: answer.problem });
	};

	const choose = (change: Partial<DoneChoices>): void => {
		choices = { ...choices, ...change };
		void preview(choices);
	};

	const apply = async (): Promise<void> => {
		if (state.kind !== "ready") return;
		const { id, preview: shown } = state;
		const mine = ++ticket;
		show({ kind: "applying", id, preview: shown });
		const end = await runApply(latest().engine, repository, path, id);
		// Said also when the sheet is gone: the list can lose the worktree, and its screen with it, before this answer comes.
		if (end.outcome === "removed") {
			show({ kind: "removed" });
			latest().onRemoved(doneNotice(label, shown, end.review));
		} else if (mine === ticket) show({ kind: "stopped", problem: end.problem, preview: shown });
	};

	return {
		/** Asks for a preview, as the sheet opens and each time the connection goes or comes. A removal that runs, or that ended, is left as it is. */
		start: (): void => {
			open = true;
			if (state.kind === "previewing" || state.kind === "ready" || state.kind === "refused") void preview(choices);
		},
		keepBranch: (keepBranch: boolean): void => choose({ keepBranch }),
		keepIgnored: (keepIgnored: boolean): void => choose({ keepIgnored }),
		deleteReview: (deleteReview: boolean): void => choose({ deleteReview: reviewOffered && deleteReview }),
		again: (): void => void preview(choices),
		apply: (): void => void apply(),
		/** A sheet that is gone hears no answer. */
		dispose: (): void => {
			open = false;
			ticket += 1;
		},
	};
}

/**
 * The state of one Done sheet: `createDoneController`, drawn. When the connection goes, the preview on screen is asked
 * for again and refused at once, so nothing can be removed; when it comes back, a new one takes its place.
 */
export function useDone({ engine, repository, path, label, reviewOffered, connected, onRemoved, onRunning }: DoneTarget) {
	const [snapshot, setSnapshot] = useState<DoneSnapshot>({ choices: { ...NO_DONE_CHOICES, deleteReview: reviewOffered }, state: { kind: "previewing" } });
	// As the sheet opened: the worktree's name and pull request can change under it.
	const [opened] = useState({ label, reviewOffered });
	const latest = useRef({ engine, onRemoved, onRunning });
	latest.current = { engine, onRemoved, onRunning };
	const controller = useMemo(() => createDoneController({ repository, path, ...opened, latest: () => latest.current, changed: setSnapshot }), [repository, path, opened]);
	useEffect(() => controller.start(), [controller, connected, engine]);
	useEffect(() => controller.dispose, [controller]);

	const running = snapshot.state.kind === "applying";
	useEffect(() => {
		latest.current.onRunning(running);
		return () => latest.current.onRunning(false);
	}, [running]);

	return { ...snapshot, reviewOffered: opened.reviewOffered, keepBranch: controller.keepBranch, keepIgnored: controller.keepIgnored, deleteReview: controller.deleteReview, again: controller.again, apply: controller.apply };
}
