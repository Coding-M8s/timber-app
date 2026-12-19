import { type ReactNode, useEffect, useRef, useState } from "react";
import { BUILT_IN_THEMES } from "../../shared/builtin-themes";
import type { PhoneEngine } from "../../shared/phone/methods";
import { type CustomTagColor, type SidebarTags, type SidebarTagsResult, type Tag, type TagColor, isCustomTagColor, tagColorVariable } from "../../shared/worktree-tags";
import { ColorPicker } from "../../mainview/components/TagColorPicker";
import { TagSwatch } from "../../mainview/components/TagSwatch";
import { DEFAULT_CUSTOM_COLOR, customColorNotes } from "../../mainview/color-picker-format";
import { COLOR_SHEET_OFF, type HeaderChoice, type SheetChoice, colorSheet, headerName, headerTarget, saveOutcome, tagSheet } from "../color-sheet";
import { type PressedPart, movableOfPart } from "../press";
import { useBackCloses } from "../use-back-closes";
import type { TerminalSession } from "../../shared/terminal";
import type { ListPress } from "../use-list-press";
import { MoveOutcome, MoveRows, type MoveRowsProps } from "./MoveRows";
import { RemoveRepositoryHost, RemoveRow } from "./RemoveRepositorySheet";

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
	/** Remove repository was chosen in a repository's sheet (issue 914). */
	onRemove: () => void;
	onClose: () => void;
}

/**
 * The open sheet: a thing's own, or once Remove repository was chosen in a repository's, the one that asks first. Its
 * thing is the one it was opened for, by path, as the list has it now; the key starts another thing's sheet afresh.
 */
function PressedSheet({ sessions, ...props }: Omit<ColorSheetProps, "onRemove"> & { sessions: readonly TerminalSession[] }) {
	const [removing, setRemoving] = useState(false);
	const { part, engine, onClose } = props;
	if (removing && part.kind === "repository" && engine !== null) return <RemoveRepositoryHost engine={engine} repository={part.repository} sessions={sessions} onClose={onClose} />;
	return <ColorSheet {...props} onRemove={() => setRemoving(true)} />;
}

/** The sheet while a row or header is pressed, and how a drag ended while no sheet is open to say it. */
export function ColorSheetHost({ press, ...props }: Omit<ColorSheetProps, "part" | "move" | "onRemove" | "onClose"> & { press: ListPress; sessions: readonly TerminalSession[] }) {
	const { list, moves, part, close } = press;
	const { running, problem, said, step, dismiss } = moves;
	return (
		<>
			{part !== null && list !== null && <PressedSheet key={JSON.stringify(movableOfPart(part))} part={part} {...props} move={{ list, running, problem, onMove: direction => void step(movableOfPart(part), direction), onDismiss: dismiss }} onClose={close} />}
			<MoveOutcome problem={part === null ? problem : null} said={said} onDismiss={dismiss} />
		</>
	);
}

/**
 * A bottom sheet over the Workspace list (issue 912) for what was pressed and held: a worktree's tag, or the color of
 * a repository's or group's header, with the desktop's own choices, and then its moves (issue 913). A choice saves at
 * once and closes the sheet; one the desktop refused, or that got no answer, stays here in the desktop's words. A move
 * leaves it open, for the next one. What shows follows the list, so a change made on the desktop while the sheet is
 * open shows in it. A repository's ends in Remove repository (issue 914).
 */
export function ColorSheet({ part, tags, sidebarTags, engine, connected, move, onRemove, onClose }: ColorSheetProps) {
	const sheet = useRef<HTMLDivElement>(null);
	// The focus goes in, to the sheet itself, so a screen reader reads its name first, and the keyboard of a field that had it goes away.
	useEffect(() => sheet.current?.focus(), []);
	const saving = useSaving(engine, onClose);
	useBackCloses(true, () => {
		if (saving.busy) return false;
		onClose();
		return true;
	});
	const rows = (
		<>
			<MoveRows movable={movableOfPart(part)} connected={connected && engine !== null} {...move} />
			{part.kind === "repository" && engine !== null && <RemoveRow engine={engine} connected={connected} busy={saving.busy || move.running} onRemove={onRemove} />}
		</>
	);
	const body = { sidebarTags, saving, off: !connected || engine === null, rows };
	return (
		<div className="sheet-backdrop" data-sheet="color" onClick={event => {
			if (event.target === event.currentTarget && !saving.busy) onClose();
		}}>
			<div ref={sheet} className="sheet" role="dialog" aria-modal="true" tabIndex={-1} aria-label={part.kind === "worktree" ? tagSheet(tags, sidebarTags, part).title : colorSheet(sidebarTags, part).title}>
				{part.kind === "worktree" ? <TagBody part={part} tags={tags} {...body} /> : <ColorBody part={part} {...body} />}
				{saving.problem !== null && <p className="repository-problem" role="alert" data-problem="color">{saving.problem}</p>}
				<button type="button" className="button-second" data-action="cancel" disabled={saving.busy} onClick={onClose}>Close</button>
			</div>
		</div>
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
