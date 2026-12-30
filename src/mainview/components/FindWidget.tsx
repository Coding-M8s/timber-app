import type { KeyboardEvent, ReactNode, Ref } from "react";
import { type FindSwitch, findSwitchKey } from "../find-options";
import { isMac } from "../platform";
import { ReplaceArrow } from "./ReplaceArrow";

/*
 * The editor's find and replace while that setting is on (issue 1661), as VS
 * Code's: a box floating at the top right, the two fields one under the other
 * with their switches inside, and small icon buttons beside them. A file tab
 * and its Uncommitted diff draw the same one.
 */

const icon = (path: ReactNode) => (
	<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{path}</svg>
);

export const REPLACE_ICON = icon(<path d="M3 3.5h6a3 3 0 0 1 3 3V11M9 8.5l3 3 3-3" />);
export const REPLACE_ALL_ICON = icon(<path d="M3 2.5h6a3 3 0 0 1 3 3v7M9 6l3 3 3-3M9 10l3 3 3-3" />);
const PREVIOUS_ICON = icon(<path d="M8 13V3M4 7l4-4 4 4" />);
const NEXT_ICON = icon(<path d="M8 3v10M4 9l4 4 4-4" />);
const CLOSE_ICON = icon(<path d="M4 4l8 8M12 4l-8 8" />);
const SELECTION_ICON = icon(<path d="M3 4h10M3 8h7M3 12h10" />);

/** A switch inside a search field, such as Match case. */
export function FieldToggle({ label, title = label, pressed, onToggle, children }: { label: string; title?: string; pressed: boolean; onToggle: (pressed: boolean) => void; children: ReactNode }) {
	return (
		<button type="button" className="field-toggle" aria-label={label} title={title} aria-pressed={pressed} onClick={() => onToggle(!pressed)}>{children}</button>
	);
}

function Action({ label, title = label, disabled = false, pressed, onClick, children }: { label: string; title?: string; disabled?: boolean; pressed?: boolean; onClick: () => void; children: ReactNode }) {
	return (
		<button type="button" className="icon-button find-action" aria-label={label} title={title} disabled={disabled} aria-pressed={pressed} onClick={onClick}>{children}</button>
	);
}

export interface FindWidgetProps {
	/** A class of its own beside the widget's. */
	className?: string;
	label: string;
	field: Ref<HTMLInputElement>;
	/** CodeMirror gives this field the keyboard when Ctrl+F is pressed with its panel open. */
	mainField?: boolean;
	query: string;
	onQuery: (query: string) => void;
	onKey: (event: KeyboardEvent<HTMLInputElement>) => void;
	switches: { caseSensitive: boolean; wholeWord: boolean; regex: boolean };
	onSwitch: (name: "caseSensitive" | "wholeWord" | "regex", on: boolean) => void;
	/** "3 of 12", and whether there is a match to step to. */
	matches: string;
	found: boolean;
	onStep: (backwards: boolean) => void;
	onClose: () => void;
	/** Find in selection, or null where there is no text to select in. */
	scope: { on: boolean; disabled: boolean; toggle: () => void } | null;
	/** The replace row, or null where nothing can be replaced. */
	replace: {
		shown: boolean;
		onShow: (shown: boolean) => void;
		value: string;
		onChange: (value: string) => void;
		onKey: (event: KeyboardEvent<HTMLInputElement>) => void;
		preserveCase: boolean;
		onPreserveCase: (on: boolean) => void;
		onOne: () => void;
		onAll: () => void;
		disabled: boolean;
	} | null;
}

/** What each switch's key turns, where the widget has it. */
function turn(props: FindWidgetProps, name: FindSwitch) {
	if (name === "scope") return void (props.scope?.disabled === false && props.scope.toggle());
	if (name === "preserveCase") return void props.replace?.onPreserveCase(!props.replace.preserveCase);
	props.onSwitch(name, !props.switches[name]);
}

/** A field's keys: the switches' own, else the field's. */
function fieldKeys(props: FindWidgetProps, rest: (event: KeyboardEvent<HTMLInputElement>) => void) {
	return (event: KeyboardEvent<HTMLInputElement>) => {
		const name = findSwitchKey(event.nativeEvent);
		if (name === null) return rest(event);
		event.preventDefault();
		turn(props, name);
	};
}

function FindBox(props: FindWidgetProps) {
	const { field, mainField = false, query, onQuery, switches, onSwitch } = props;
	const alt = isMac() ? "Option" : "Alt";
	return (
		<div className="find-box">
			<input ref={field} {...(mainField ? { "main-field": "true" } : {})} type="search" className="text-editor-find-field" aria-label="Find" placeholder="Find" value={query} spellCheck={false} onKeyDown={fieldKeys(props, props.onKey)} onChange={event => onQuery(event.target.value)} />
			<FieldToggle label="Match case" title={`Match case (${alt}+C)`} pressed={switches.caseSensitive} onToggle={on => onSwitch("caseSensitive", on)}>Aa</FieldToggle>
			<FieldToggle label="Whole word" title={`Whole word (${alt}+W)`} pressed={switches.wholeWord} onToggle={on => onSwitch("wholeWord", on)}><span className="field-toggle-word">ab</span></FieldToggle>
			<FieldToggle label="Use regular expression" title={`Use regular expression (${alt}+R)`} pressed={switches.regex} onToggle={on => onSwitch("regex", on)}>.*</FieldToggle>
		</div>
	);
}

function FindActions({ matches, found, onStep, onClose, scope }: FindWidgetProps) {
	return (
		<div className="find-actions">
			<span className="text-editor-find-count" role="status">{matches}</span>
			<Action label="Previous match" title="Previous match (Shift+Enter)" disabled={!found} onClick={() => onStep(true)}>{PREVIOUS_ICON}</Action>
			<Action label="Next match" title="Next match (Enter)" disabled={!found} onClick={() => onStep(false)}>{NEXT_ICON}</Action>
			{scope !== null && <Action label="Find in selection" title={`Find in selection (${isMac() ? "Option" : "Alt"}+L)`} pressed={scope.on} disabled={scope.disabled} onClick={scope.toggle}>{SELECTION_ICON}</Action>}
			<Action label="Close" title="Close (Escape)" onClick={onClose}>{CLOSE_ICON}</Action>
		</div>
	);
}

function ReplaceFields(props: FindWidgetProps & { replace: NonNullable<FindWidgetProps["replace"]> }) {
	const { replace } = props;
	return (
		<>
			<div className="find-box text-editor-replace-row">
				<input type="text" className="text-editor-find-field" aria-label="Replace" placeholder="Replace" value={replace.value} spellCheck={false} onKeyDown={fieldKeys(props, replace.onKey)} onChange={event => replace.onChange(event.target.value)} />
				<FieldToggle label="Preserve case" title={`Preserve case (${isMac() ? "Option" : "Alt"}+P)`} pressed={replace.preserveCase} onToggle={replace.onPreserveCase}>AB</FieldToggle>
			</div>
			<div className="find-actions">
				<Action label="Replace" title="Replace (Enter)" disabled={replace.disabled} onClick={replace.onOne}>{REPLACE_ICON}</Action>
				<Action label="Replace all" title={props.scope?.on ? "Replace every match in the selection" : "Replace every match in the file"} disabled={replace.disabled} onClick={replace.onAll}>{REPLACE_ALL_ICON}</Action>
			</div>
		</>
	);
}

/** The box floats over the top right of the text, which keeps its full height. */
export function FindWidget(props: FindWidgetProps) {
	const { className = "", label, replace } = props;
	return (
		<div className="find-anchor">
			<div className={`text-editor-find-bar find-widget ${className}`.trim()} role="search" aria-label={label}>
				{replace !== null && <ReplaceArrow shown={replace.shown} onToggle={() => replace.onShow(!replace.shown)} />}
				<FindBox {...props} />
				<FindActions {...props} />
				{replace?.shown && <ReplaceFields {...props} replace={replace} />}
			</div>
		</div>
	);
}
