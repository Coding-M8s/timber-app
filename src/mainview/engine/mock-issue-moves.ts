import type { Engine } from "../../shared/engine";
import { FIELD_PARTS_NOT_ASKED, FORWARD_ONLY_MESSAGE, type IssueUpdate, type IssueUpdateResult } from "../../shared/bots";
import type { AllowedStatus } from "../../shared/issue-statuses";
import type { MoveSupport, MoveSupportResult } from "../../shared/issue-moves";
import type { SuggestedIssue } from "../../shared/issue-search";
import type { IssueStatusCategory } from "../../shared/issues";
import type { IssueTracker, Repository, TimberStatus } from "../../shared/model";
import { timberNotReady } from "./mock-timber-ready";

/** The part of the engine about which moves the issues board makes. */
export type MoveSupportCapabilities = Pick<Engine, "readMoveSupport">;

export interface IssueMoveControls {
	/** Act out a Timber that moves both ways (the default), only forward, or not at all; or decide what the read answers, such as a failure. */
	setMoveSupport(support: MoveSupport | MoveSupportResult): void;
	/** Decide what every move answers from now on, such as a failure; null acts the tracker out. */
	setMoveResult(result: IssueUpdateResult | null): void;
	/** How long each move takes to answer from now on, in milliseconds. */
	setMoveDelay(milliseconds: number): void;
	/** Every move that reached Timber, in order. */
	issueMoves(): { repository: string; key: string; update: IssueUpdate }[];
	/** Every read of which moves Timber makes, in order. */
	moveSupportReads(): { repository: string; tracker: IssueTracker }[];
}

/** What the mock tracker does with moves: it answers them, and the lists read after show them. */
export interface MockTrackerMoves {
	/** Answer one update that asks for a status, as Timber would; the issue's status changes when it moved. */
	move(repository: string, key: string, update: IssueUpdate): Promise<IssueUpdateResult>;
	/** An issue as listed, with the status the moves gave it. Each one listed is remembered, so a move knows where it is. */
	listed(issue: SuggestedIssue): SuggestedIssue;
}

const RANK: Record<IssueStatusCategory, number> = { "open": 0, "in-progress": 1, "closed": 2 };

/**
 * Moves acted out as Timber and the tracker would make them: a status the
 * issue's tracker has moves it, both ways only with `--any-direction`; a
 * Timber without the option rejects it; a lower category without it is
 * `already-further`. The statuses are those `statuses` gives for the
 * tracker and repository, as the details read lists them.
 */
export function createMockIssueMoves(
	listedRepository: (path: string) => Repository | undefined,
	timber: () => TimberStatus,
	statuses: (repository: string, tracker: IssueTracker) => readonly AllowedStatus[],
): MoveSupportCapabilities & IssueMoveControls & MockTrackerMoves {
	let support: MoveSupportResult = { ok: true, support: "any-direction" };
	let chosen: IssueUpdateResult | null = null;
	let delay = 0;
	const moves: { repository: string; key: string; update: IssueUpdate }[] = [];
	const reads: { repository: string; tracker: IssueTracker }[] = [];
	/** Each issue's status as moved, by tracker and key: the tracker's status, and for GitHub the Project's. */
	const moved = new Map<string, AllowedStatus>();
	/** Each issue as last listed, by tracker and key. */
	const seen = new Map<string, SuggestedIssue>();
	const idOf = (tracker: IssueTracker, key: string) => `${tracker}\0${tracker === "github" ? key : key.toUpperCase()}`;
	const refusal = (repository: string): string | null => listedRepository(repository) ? timberNotReady(timber()) : `${repository} is not a repository in the app's list.`;

	function answer(key: string, tracker: IssueTracker, outcome: "moved" | "already-there" | "already-further" | "no-transition", name: string): IssueUpdateResult {
		const detail = { key, tracker, status: { outcome, name }, labels: { added: [], removed: [] }, comment: "not-asked" as const, fields: [], assignee: { outcome: "not-asked" as const, id: null }, ...FIELD_PARTS_NOT_ASKED };
		if (outcome !== "no-transition") return { outcome: "updated", ...detail };
		return { outcome: "failed", reason: "failed", message: `timber __app-issue-update failed: No transition of ${key} reaches ${name}.`, detail };
	}

	/** Where one issue goes for a status, by Timber's rules. */
	function decide(repository: string, key: string, tracker: IssueTracker, update: IssueUpdate & { status: string }): IssueUpdateResult {
		const target = statuses(repository, tracker).find(status => status.name.toLowerCase() === update.status.toLowerCase());
		if (target === undefined) return answer(key, tracker, "no-transition", update.status);
		const issue = seen.get(idOf(tracker, key));
		const now = issue === undefined ? null : tracker === "github" ? issue.projectStatus : issue.status.name;
		if (now !== null && now.toLowerCase() === target.name.toLowerCase()) return answer(key, tracker, "already-there", target.name);
		const closed = issue?.status.category === "closed";
		const backward = issue !== undefined && (tracker === "github" ? closed : RANK[target.category] < RANK[issue.status.category]);
		if (backward && update.anyDirection !== true) return answer(key, tracker, "already-further", target.name);
		moved.set(idOf(tracker, key), target);
		return answer(key, tracker, "moved", target.name);
	}

	return {
		async readMoveSupport(repository, tracker) {
			const refused = refusal(repository);
			if (refused !== null) return { ok: false, message: refused };
			reads.push({ repository, tracker });
			return structuredClone(support);
		},
		async move(repository, key, update) {
			if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
			const refused = refusal(repository);
			if (refused !== null) return { outcome: "failed", reason: "timber-not-ready", message: refused, detail: null };
			moves.push({ repository, key, update: structuredClone(update) });
			if (support.ok && support.support === "unsupported") return { outcome: "failed", reason: "unsupported", message: "The Timber found has no bots for apps. Install a newer Timber.", detail: null };
			if (support.ok && support.support === "forward-only" && update.anyDirection === true) return { outcome: "failed", reason: "unsupported", message: `${FORWARD_ONLY_MESSAGE} Nothing was written.`, detail: null };
			if (chosen !== null) return structuredClone(chosen);
			return decide(repository, key, update.tracker ?? "github", update as IssueUpdate & { status: string });
		},
		listed(issue) {
			const status = moved.get(idOf(issue.tracker, issue.key));
			let shown = issue;
			if (status !== undefined && issue.tracker === "github") {
				// Moved back from closed, Timber reopened it, so the card and the issue agree.
				shown = { ...issue, projectStatus: status.name, status: status.category === "closed" || issue.status.category !== "closed" ? issue.status : { name: "Open", category: "open" } };
			} else if (status !== undefined) shown = { ...issue, status: { name: status.name, category: status.category } };
			seen.set(idOf(issue.tracker, issue.key), shown);
			return shown;
		},
		setMoveSupport(value) {
			support = typeof value === "string" ? { ok: true, support: value } : structuredClone(value);
		},
		setMoveResult(result) {
			chosen = result === null ? null : structuredClone(result);
		},
		setMoveDelay(milliseconds) {
			delay = Math.max(0, milliseconds);
		},
		issueMoves: () => structuredClone(moves),
		moveSupportReads: () => structuredClone(reads),
	};
}
