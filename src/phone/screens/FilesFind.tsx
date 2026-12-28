import { memo, useMemo } from "react";
import type { QuickOpenRow } from "../../mainview/find-files";
import { searchFilesCutNote } from "../../mainview/text-matches";
import { textQueryProblem } from "../../shared/worktree-text-search";
import { type OpenTarget, nameOrder, textOrder } from "../../mainview/file-order";
import { type SearchView } from "../files-format";
import { INTERRUPTED, type TextState } from "../text-search-state";
import { type MatchGroup, describeMatches, groupMatches } from "../text-results";
import type { FindMode } from "../use-files";
import type { IconLookup } from "../use-file-icons";
import { RowIcon } from "./RowIcon";

/** Names or Text, and for Text a Whole word toggle: what the bar over the tree is replaced by while the search is open. */
export function FindChoice({ mode, wholeWord, onMode, onWholeWord }: { mode: FindMode; wholeWord: boolean; onMode: (mode: FindMode) => void; onWholeWord: (wholeWord: boolean) => void }) {
	return (
		<div className="find-choice" role="group" aria-label="Search in">
			<div className="compare-choices find-modes">
				<button type="button" className="compare-choice" data-mode="names" aria-pressed={mode === "names"} onClick={() => onMode("names")}>Names</button>
				<button type="button" className="compare-choice" data-mode="text" aria-pressed={mode === "text"} onClick={() => onMode("text")}>Text</button>
			</div>
			{mode === "text" && <button type="button" className="find-whole compare-choice" data-toggle="whole-word" aria-pressed={wholeWord} onClick={() => onWholeWord(!wholeWord)}>Whole word</button>}
		</div>
	);
}

export type OpenFile = (target: OpenTarget, order: readonly OpenTarget[]) => void;

/** The files that match a name, or the recent ones while nothing is typed. */
export function Names({ view, icons, onOpen }: { view: SearchView; icons: IconLookup; onOpen: OpenFile }) {
	const order = useMemo(() => nameOrder(view.rows), [view.rows]);
	return (
		<div data-list="matches">
			{view.heading !== null && <h2 className="list-heading">{view.heading}</h2>}
			{view.line !== null && <p className={view.failed ? "repository-problem" : "empty"} role={view.failed ? "alert" : "status"}>{view.line}</p>}
			{view.rows.map(row => <MatchRow key={row.path} row={row} icon={icons(row.name, "file", false)} onOpen={path => onOpen({ path, line: null }, order)} />)}
			{view.note !== null && <p className="note">{view.note}</p>}
		</div>
	);
}

function MatchRow({ row, icon, onOpen }: { row: QuickOpenRow; icon: string | null; onOpen: (path: string) => void }) {
	return (
		<button type="button" className={`row file-row match-row${row.ignored ? " ignored" : ""}`} data-file-path={row.path} data-ignored={row.ignored ? "true" : undefined} onClick={() => onOpen(row.path)}>
			<RowIcon icon={icon} />
			<span className="file-text">
				<span className="file-name">{row.name}</span>
				{row.folder !== "" && <span className="file-folder">{row.folder}</span>}
			</span>
			{row.ignored && <span className="ignored-mark">ignored</span>}
		</button>
	);
}

/** What the count line over the text results says. */
function countLine(state: TextState, groups: readonly MatchGroup[]): string | null {
	if (state.searching) return "Searching…";
	return state.found === null ? null : groups.length === 0 ? null : describeMatches(groups);
}

/** The text of every file: the count line, then each file with its matching lines. The old rows stay while a newer search runs. */
export function TextResults({ state, query, icons, onOpen }: { state: TextState; query: string; icons: IconLookup; onOpen: OpenFile }) {
	const { found } = state;
	const groups = useMemo(() => found === null ? [] : groupMatches(found.matches, found.query, found.wholeWord), [found]);
	const order = useMemo(() => textOrder(groups.flatMap(group => group.lines)), [groups]);
	const problem = textQueryProblem(query);
	const count = countLine(state, groups);
	const cut = found === null ? null : searchFilesCutNote(found.cut);
	return (
		<div data-list="text">
			{problem !== null && <p className="empty" role="status">{problem}</p>}
			{problem === null && count !== null && <p className="note text-count" role="status" data-label="count">{count}</p>}
			{problem === null && state.problem !== null && <p className="repository-problem" role="alert">{state.problem}</p>}
			{problem === null && state.interrupted && <p className="note" role="status" data-label="interrupted">{INTERRUPTED}</p>}
			{problem === null && !state.searching && found !== null && groups.length === 0 && state.problem === null && !state.interrupted && <p className="empty" role="status">{`No file holds "${found.query}"${found.wholeWord ? " as a whole word" : ""}.`}</p>}
			{problem === null && groups.map(group => <TextGroup key={group.path} group={group} icon={icons(group.name, "file", false)} order={order} onOpen={onOpen} />)}
			{problem === null && cut !== null && <p className="note">{cut}</p>}
		</div>
	);
}

const TextGroup = memo(function TextGroup({ group, icon, order, onOpen }: { group: MatchGroup; icon: string | null; order: readonly OpenTarget[]; onOpen: OpenFile }) {
	return (
		<section className="text-group" data-text-file={group.path}>
			<button type="button" className="row file-row text-file" onClick={() => onOpen({ path: group.path, line: group.lines[0]?.line ?? null }, order)}>
				<RowIcon icon={icon} />
				<span className="file-text">
					<span className="file-name">{group.name}</span>
					{group.folder !== "" && <span className="file-folder">{group.folder}</span>}
				</span>
				<span className="text-count-badge">{group.lines.length}</span>
			</button>
			{group.lines.map(line => (
				<button key={line.key} type="button" className="row text-line" data-text-line={line.line} onClick={() => onOpen({ path: group.path, line: line.line }, order)}>
					<span className="text-line-no">{line.line}</span>
					<span className="text-line-text">{line.runs.map((run, index) => run.marked ? <mark key={index}>{run.text}</mark> : run.text)}</span>
				</button>
			))}
		</section>
	);
});
