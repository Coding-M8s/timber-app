import { type ReactNode, useEffect, useRef, useState } from "react";
import { BUILT_IN_THEMES } from "../../shared/builtin-themes";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { PullRequestList } from "../../shared/pull-requests";
import type { Repository } from "../../shared/model";
import { type CustomTagColor, type SidebarTags, type SidebarTagsResult, type Tag, type TagColor, isCustomTagColor, tagColorVariable } from "../../shared/worktree-tags";
import { ColorPicker } from "../../mainview/components/TagColorPicker";
import { TagSwatch } from "../../mainview/components/TagSwatch";
import { DEFAULT_CUSTOM_COLOR, customColorNotes } from "../../mainview/color-picker-format";
import { COLOR_SHEET_OFF, type HeaderChoice, type SheetChoice, colorSheet, headerName, headerTarget, saveOutcome, tagSheet } from "../color-sheet";
import { type PressedPart, movableOfPart } from "../press";
import { useBackCloses } from "../use-back-closes";
import type { TerminalSession } from "../../shared/terminal";
import type { ListPress } from "../use-list-press";
import { cleanUpOff } from "../clean-up";
import type { HeldDrafts } from "../use-held-edits";
import { useLaterScreens } from "../use-later-screens";
import { usePermissions } from "../use-permissions";
import { removeOff } from "../repository-words";
import type { PhonePermissions } from "../../shared/phone/settings";
import type { PhoneRemovalsView } from "../use-removals";
import { CleanUpHost, CleanUpMergedRow } from "./CleanUpSheet";
import { MoveOutcome, MoveRows, type MoveRowsProps } from "./MoveRows";

export interface ColorSheetProps {
	/** What was pressed, as the list has it now. */
	part: PressedPart;
	tags: readonly Tag[];
	sidebarTags: SidebarTags;
	/** The engine that saves the choice, or null while there is none. */
	engine: PhoneEngine | null;
	/** Whether the desktop can be asked now: no choice can be made without it, and the sheet says so. */
	connected: boolean;
	/** The list the thing is moved in, and the move that runs or did not happen (issue 913). */
	move: Pick<MoveRowsProps, "list" | "running" | "problem" | "onMove" | "onDismiss">;
	/** A repository's pull requests, which say what Clean up merged would take (issue 1263). */
	pullRequests: PullRequestList | undefined;
	/** Clean up merged was chosen in a repository's sheet. */
	onCleanUp: () => void;
	/** Remove repository was chosen in a repository's sheet (issue 914). */
	onRemove: () => void;
	/** Its confirm sheet, which the page loads after the first draw, did not load. */
	removeFailed?: boolean | undefined;
	onClose: () => void;
}

export const REMOVE_NOT_LOADED = "This did not load. Reload the page to get it.";

/**
 * The last row of a repository's sheet (issue 914), in the error color. While phones may not remove a repository, or the
 * desktop cannot be asked, it is off and says why. `aria-disabled`, not `disabled`, as the move rows above it.
 */
function RemoveRow({ permissions, connected, failed, busy, onRemove }: { permissions: PhonePermissions | null; connected: boolean; failed: boolean; busy: boolean; onRemove: () => void }) {
	const off = removeOff(permissions, connected) ?? (failed ? REMOVE_NOT_LOADED : null);
	const on = off === null && !busy;
	return (
		<div className="sheet-rows">
			<button type="button" className="row action-row remove-row" data-action="remove-repository" aria-disabled={!on} onClick={() => on && onRemove()}>
				<span className="row-text">
					<span className="row-name">Remove repository</span>
					{off !== null && <span className="row-detail" data-permission="repositories">{off}</span>}
				</span>
			</button>
		</div>
	);
}

/** What a repository's sheet needs for the two sheets it can turn into. */
interface TurnsInto {
	sessions: readonly TerminalSession[];
	drafts: HeldDrafts;
	/** What waits to be removed or is being removed, and Remove of Clean up merged (issue 1346). */
	removals: Pick<PhoneRemovalsView, "rows" | "start">;
	/** Read the repository and its pull requests again. */
	onReadAgain: (path: string) => void;
}

/**
 * The open sheet: a thing's own, or once Clean up merged or Remove repository was chosen in a repository's, that one. Its
 * thing is the one it was opened for, by path, as the list has it now; the key starts another thing's sheet afresh.
 */
function PressedSheet({ sessions, drafts, removals, onReadAgain, ...props }: Omit<ColorSheetProps, "onCleanUp" | "onRemove"> & TurnsInto) {
	const [chosen, setChosen] = useState<"clean-up" | "remove" | null>(null);
	// Remove repository's confirm sheet is not in the page's first load.
	const later = useLaterScreens();
	const { part, engine, connected, pullRequests, onClose } = props;
	// Clean up merged stays over a lost connection, which it has words for.
	if (chosen === "clean-up" && part.kind === "repository") return <CleanUpHost engine={connected ? engine : null} repository={part.repository} pullRequests={pullRequests} sessions={sessions} drafts={drafts} removals={removals.rows} onSend={removals.start} onReadAgain={() => onReadAgain(part.repository.path)} onClose={onClose} />;
	if (chosen === "remove" && part.kind === "repository" && engine !== null && typeof later !== "string") return <later.RemoveRepositoryHost engine={engine} repository={part.repository} sessions={sessions} onClose={onClose} />;
	return <ColorSheet {...props} removeFailed={later === "failed"} onCleanUp={() => setChosen("clean-up")} onRemove={() => setChosen("remove")} />;
}

/** The sheet while a row or header is pressed, and how a drag ended while no sheet is open to say it. */
export function ColorSheetHost({ press, pullRequests, ...props }: Omit<ColorSheetProps, "part" | "move" | "pullRequests" | "onCleanUp" | "onRemove" | "onClose"> & TurnsInto & { press: ListPress; pullRequests: Record<string, PullRequestList> }) {
	const { list, moves, part, close } = press;
	const { running, problem, said, step, dismiss } = moves;
	return (
		<>
			{part !== null && list !== null && <PressedSheet key={JSON.stringify(movableOfPart(part))} part={part} {...props} pullRequests={part.kind === "repository" ? pullRequests[part.repository.path] : undefined} move={{ list, running, problem, onMove: direction => void step(movableOfPart(part), direction), onDismiss: dismiss }} onClose={close} />}
			<MoveOutcome problem={part === null ? problem : null} said={said} onDismiss={dismiss} />
		</>
	);
}

/**
 * A bottom sheet over the Workspace list (issue 912) for what was pressed and held: a worktree's tag, or the color of
 * a repository's or group's header, with the desktop's own choices, and then its moves (issue 913). A choice saves at
 * once and closes the sheet; one the desktop refused, or that got no answer, stays here in the desktop's words. A move
 * leaves it open, for the next one. What shows follows the list, so a change made on the desktop while the sheet is
 * open shows in it. A repository's ends in Clean up merged (issue 1263) and Remove repository (issue 914).
 */
export function ColorSheet({ part, tags, sidebarTags, engine, connected, move, pullRequests, onCleanUp, onRemove, removeFailed, onClose }: ColorSheetProps) {
	const sheet = useRef<HTMLDivElement>(null);
	// The focus goes in, to the sheet itself, so a screen reader reads its name first, and the keyboard of a field that had it goes away.
	useEffect(() => sheet.current?.focus(), []);
	const saving = useSaving(engine, onClose);
	useBackCloses(true, () => {
		if (saving.busy) return false;
		onClose();
		return true;
	});
	const reachable = connected && engine !== null;
	const rows = (
		<>
			<MoveRows movable={movableOfPart(part)} connected={reachable} {...move} />
			{part.kind === "repository" && <RepositoryRows repository={part.repository} pullRequests={pullRequests} engine={engine} connected={connected} busy={saving.busy || move.running} onCleanUp={onCleanUp} onRemove={onRemove} removeFailed={removeFailed} />}
		</>
	);
	const body = { sidebarTags, saving, off: !reachable, rows };
	return (
		<div className="sheet-backdrop" data-sheet="color" onClick={event => {
			if (event.target === event.currentTarget && !saving.busy) onClose();
		}}>
			<div ref={sheet} className="sheet" role="dialog" aria-modal="true" tabIndex={-1} aria-label={sheetTitle(tags, sidebarTags, part)}>
				<Body part={part} tags={tags} {...body} />
				{saving.problem !== null && <p className="repository-problem" role="alert" data-problem="color">{saving.problem}</p>}
				<button type="button" className="button-second" data-action="cancel" disabled={saving.busy} onClick={onClose}>Close</button>
			</div>
		</div>
	);
}

/** The sheet's name: its title. */
function sheetTitle(tags: readonly Tag[], sidebarTags: SidebarTags, part: PressedPart): string {
	return part.kind === "worktree" ? tagSheet(tags, sidebarTags, part).title : colorSheet(sidebarTags, part).title;
}

/** A repository's own rows, after its moves: Clean up merged, which also says why it is off without an engine, and Remove repository. */
function RepositoryRows({ repository, pullRequests, engine, connected, busy, onCleanUp, onRemove, removeFailed = false }: Pick<ColorSheetProps, "pullRequests" | "engine" | "connected" | "onCleanUp" | "onRemove" | "removeFailed"> & { repository: Repository; busy: boolean }) {
	const permissions = usePermissions(engine, connected);
	return (
		<>
			<CleanUpMergedRow off={cleanUpOff(repository, pullRequests, permissions, connected && engine !== null)} busy={busy} onChoose={onCleanUp} />
			{engine !== null && <RemoveRow permissions={permissions} connected={connected} failed={removeFailed} busy={busy} onRemove={onRemove} />}
		</>
	);
}

/** Saving a choice: at once, one at a time. It closes the sheet when the desktop saved it, and keeps the desktop's words when it did not. */
function useSaving(engine: PhoneEngine | null, onClose: () => void) {
	const [busy, setBusy] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const save = async (what: "the tag" | "the color", run: (engine: PhoneEngine) => Promise<SidebarTagsResult>) => {
		if (engine === null || busy) return;
		setBusy(true);
		setProblem(null);
		const problem = await saveOutcome(what, () => run(engine));
		setBusy(false);
		if (problem === null) onClose();
		else setProblem(problem);
	};
	return { busy, problem, save };
}

interface BodyProps {
	sidebarTags: SidebarTags;
	saving: ReturnType<typeof useSaving>;
	/** The desktop cannot be asked now: no choice can be made, and the sheet says so. */
	off: boolean;
	/** The rows after its choices: the ones that move the thing, and a repository's Remove repository. */
	rows: ReactNode;
}

/** A worktree's tags, or a header's colors. */
function Body({ part, tags, ...body }: BodyProps & { part: PressedPart; tags: readonly Tag[] }) {
	return part.kind === "worktree" ? <TagBody part={part} tags={tags} {...body} /> : <ColorBody part={part} {...body} />;
}

/** A worktree's tags: its title, what it is now, and a chip for each saved tag. */
function TagBody({ part, tags, sidebarTags, saving, off, rows }: BodyProps & { part: Extract<PressedPart, { kind: "worktree" }>; tags: readonly Tag[] }) {
	const words = tagSheet(tags, sidebarTags, part);
	return (
		<>
			<h2 className="sheet-title">{words.title}</h2>
			<p className="sheet-note" data-note="now">{words.note}</p>
			{off && <p className="commit-blocker" data-blocker="sheet">{COLOR_SHEET_OFF}</p>}
			<Choices label="Tags" disabled={off || saving.busy} choices={words.choices} onChoose={tag => void saving.save("the tag", engine => engine.setWorktreeTag({ repository: part.repository.path, worktree: part.worktree.path, tag }))} />
			{rows}
		</>
	);
}

/** A header's colors: the five, Custom..., and No color, or the picker once Custom... was chosen. */
function ColorBody({ part, sidebarTags, saving, off, rows }: BodyProps & { part: Exclude<PressedPart, { kind: "worktree" }> }) {
	// The custom color being picked, or null while the choices show.
	const [picking, setPicking] = useState<CustomTagColor | null>(null);
	const words = colorSheet(sidebarTags, part);
	const set = (color: TagColor | null) => void saving.save("the color", engine => engine.setHeaderColor(headerTarget(part), color));
	return (
		<>
			<h2 className="sheet-title">{words.title}</h2>
			{picking === null && <p className="sheet-note" data-note="now">{words.note}</p>}
			{off && <p className="commit-blocker" data-blocker="sheet">{COLOR_SHEET_OFF}</p>}
			{picking === null
				? <Choices label="Colors" disabled={off || saving.busy} choices={words.choices} onChoose={(choice: HeaderChoice) => choice.kind === "custom" ? setPicking(isCustomTagColor(words.current) ? words.current : DEFAULT_CUSTOM_COLOR) : set(choice.color)} />
				: <CustomColor name={headerName(part)} color={picking} disabled={off || saving.busy} onChange={setPicking} onSave={() => set(picking)} onBack={() => setPicking(null)} />}
			{picking === null && rows}
		</>
	);
}

/** The choices as chips at least 44px high: the mark, then the words, the one now pressed. */
function Choices<Choice>({ label, choices, disabled, onChoose }: { label: string; choices: readonly SheetChoice<Choice>[]; disabled: boolean; onChoose: (choice: Choice) => void }) {
	return (
		<div className="chips color-chips" role="group" aria-label={label}>
			{choices.map(each => (
				<button
					key={each.id}
					type="button"
					className="chip"
					data-choice={each.id}
					aria-pressed={each.checked}
					disabled={disabled}
					style={each.checked && each.swatch !== null && each.swatch !== "none" ? { borderColor: tagColorVariable(each.swatch as TagColor) } : undefined}
					onClick={() => onChoose(each.choice)}
				>
					{each.swatch !== null && <TagSwatch color={each.swatch === "none" ? null : each.swatch} />}
					<span>{each.label}</span>
				</button>
			))}
		</div>
	);
}

/** The desktop's color picker in the sheet, with the notes on how the color shows in the built-in themes, and Save. */
function CustomColor({ name, color, disabled, onChange, onSave, onBack }: { name: string; color: CustomTagColor; disabled: boolean; onChange: (color: CustomTagColor) => void; onSave: () => void; onBack: () => void }) {
	const notes = customColorNotes(color, BUILT_IN_THEMES);
	return (
		<div className="color-custom" data-panel="custom-color">
			<ColorPicker value={color} onChange={onChange} label={`Custom color of ${name}`} />
			{notes.length > 0 && <p className="field-hint" role="status">{notes.join(" ")}</p>}
			<button type="button" className="button-main" data-action="save-color" disabled={disabled} onClick={onSave}>Save</button>
			<button type="button" className="button-second" data-action="back" disabled={disabled} onClick={onBack}>Back to the colors</button>
		</div>
	);
}
