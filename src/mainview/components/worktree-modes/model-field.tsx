import { type KeyboardEvent, type RefObject, useEffect, useId, useRef, useState } from "react";
import type { ArenaModel } from "../../../shared/arenas";
import { type ArenaModelSuggestions, type ModelListView, modelKeyAction, modelListView, modelNote } from "../../arena-models-format";
import { stepActive } from "../BranchField";
import { useListFocus } from "../list-focus";

interface ModelFieldProps {
	value: string;
	/** Called with the text as typed, or with the value of a picked model. */
	onChange: (value: string) => void;
	/** The tool's models from Timber, or undefined before they are asked for. */
	suggestions: ArenaModelSuggestions | undefined;
	/** The tool's agent, such as Codex, for the list's notes. */
	toolName: string;
	/** A preset or a manual attempt takes no model: nothing is offered. */
	disabled: boolean;
	placeholder: string;
	/** The field's name where it has no visible label, as in a row of the Dispatch table. */
	ariaLabel?: string;
	/** The note where nothing listed matches, when it is not the arena's. */
	unmatched?: string;
}

/** Keeps the open list, and the row an arrow key marked, in sight. */
function useListInView(list: RefObject<HTMLUListElement | null>, listId: string, open: boolean, active: number) {
	// The list opens under the group's fields, inside the dialog's scrolling body: show all of it.
	useEffect(() => {
		if (open) list.current?.scrollIntoView({ block: "nearest" });
	}, [list, open]);

	useEffect(() => {
		if (active >= 0) list.current?.querySelector(`[id="${listId}-${active}"]`)?.scrollIntoView({ block: "nearest" });
	}, [list, active, listId]);
}

/** The listbox of models under the field, with its notes. */
function ModelList({ listId, list, toolName, view: { matches, shown, note, active }, onPick }: {
	listId: string; list: RefObject<HTMLUListElement | null>; toolName: string; view: ModelListView; onPick: (model: ArenaModel) => void;
}) {
	return (
		<ul
			id={listId}
			ref={list}
			className="model-list"
			role="listbox"
			aria-label={`${toolName} models to pick from`}
			// Keeps the keyboard in the text field, so typing goes on after a pick or a press on a note.
			onMouseDown={event => event.preventDefault()}
		>
			{shown.map((model, index) => {
				const label = modelNote(model);
				return (
					<li
						key={model.value}
						id={`${listId}-${index}`}
						role="option"
						aria-selected={index === active}
						className={index === active ? "suggestion active" : "suggestion"}
						onClick={() => onPick(model)}
					>
						<span className="model-value">{model.value}</span>
						{label !== null && <span className="model-label">{label}</span>}
					</li>
				);
			})}
			{matches.length > shown.length && (
				<li role="presentation" className="model-note">{`${matches.length - shown.length} more. Type to narrow the list.`}</li>
			)}
			{note !== null && <li role="presentation" className="model-note">{note}</li>}
		</ul>
	);
}

/**
 * An arena group's Model field. While it has the keyboard, the models
 * Timber knows for the group's tool are listed under the group's fields, the
 * full width of the group (see .model-list in model-field.css), narrowed by
 * fuzzy search as the person types (see ../../arena-models-format.ts).
 * The list is only a help: whatever is typed goes to Timber as it is.
 * Nothing is marked until an arrow key moves there, so Enter on typed text
 * still submits. Enter takes the marked model, and Escape closes the list
 * without closing the dialog.
 */
export function ModelField({ value, onChange, suggestions, toolName, disabled, placeholder, ariaLabel, unmatched }: ModelFieldProps) {
	const inputId = useId();
	const listId = useId();
	const list = useRef<HTMLUListElement>(null);
	// Closed by Escape or a pick, until the text changes or an arrow key opens it again.
	const [closed, setClosed] = useState(false);
	const [marked, setMarked] = useState(-1);
	const { focused, onFocus, onBlur } = useListFocus(disabled, () => {
		setMarked(-1);
		setClosed(false);
	});
	const view = modelListView({ suggestions, toolName, value, focused, closed, disabled, marked, unmatched });
	const { shown, open, active } = view;

	useListInView(list, listId, open, active);

	const pick = (model: ArenaModel) => {
		if (disabled) return;
		onChange(model.value);
		setMarked(-1);
		setClosed(true);
	};

	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		const action = disabled ? null : modelKeyAction(event.key, view);
		if (action === null) return;
		// The list used the key: Enter does not submit, and Escape does not close the dialog.
		event.preventDefault();
		event.stopPropagation();
		if (action.kind === "pick") return pick(action.model);
		setClosed(action.kind === "close");
		const count = shown.length;
		// From the latest mark, so two quick presses move two steps.
		setMarked(current => action.kind === "close" ? -1 : stepActive(open && current < count ? current : -1, action.step, count));
	};

	return (
		<>
			<div className="field model-field">
				{ariaLabel === undefined && <label className="field-label" htmlFor={inputId}>Model</label>}
				<input
					id={inputId}
					className="field-input"
					aria-label={ariaLabel}
					role="combobox"
					aria-autocomplete="list"
					aria-expanded={open}
					aria-controls={open ? listId : undefined}
					aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
					autoComplete="off"
					autoCapitalize="off"
					spellCheck={false}
					value={value}
					disabled={disabled}
					placeholder={placeholder}
					onFocus={onFocus}
					// A press on the list keeps the keyboard here (see its onMouseDown), so this is Tab or a press elsewhere.
					onBlur={onBlur}
					onChange={event => {
						setMarked(-1);
						setClosed(false);
						onChange(event.target.value);
					}}
					onKeyDown={onKeyDown}
				/>
			</div>
			{open && <ModelList listId={listId} list={list} toolName={toolName} view={view} onPick={pick} />}
		</>
	);
}
