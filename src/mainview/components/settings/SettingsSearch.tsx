import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	SEARCH_BLOCKED_WORDS, type SettingsSearchResult, applySearchKey, markedParts, placeWords, resultCountWords, searchKeyHint, settingsSearch,
} from "../../settings-search-format";
import { SettingsSectionIcon } from "./SettingsIcons";

/**
 * The search at the top of the Settings list (issue 660): the field, and
 * in place of the list while something is typed, what it found. The
 * dialog keeps the text and picks a result; see ../SettingsDialog.tsx.
 */

/**
 * The search's state: the field, what is typed, what it found (null while
 * nothing is typed), and the active result, which a new text puts back on
 * the first.
 */
export function useSettingsSearch() {
	const input = useRef<HTMLInputElement>(null);
	const [text, setText] = useState("");
	const [active, setActive] = useState(0);
	const results = useMemo(() => settingsSearch(text), [text]);
	const change = useCallback((next: string) => {
		setText(next);
		setActive(0);
	}, []);
	return { input, text, active, setActive, results, change };
}

interface SearchFieldProps {
	inputRef: RefObject<HTMLInputElement | null>;
	idPrefix: string;
	text: string;
	results: readonly SettingsSearchResult[] | null;
	active: number;
	mac: boolean;
	onText(text: string): void;
	onActive(active: number): void;
	onPick(result: SettingsSearchResult): void;
}

export const resultId = (idPrefix: string, result: SettingsSearchResult) => `${idPrefix}-result-${result.key}`;
export const resultsId = (idPrefix: string) => `${idPrefix}-results`;

/** The field: a combobox over the results, with the key that focuses or clears it at its end. */
export function SettingsSearchField({ inputRef, idPrefix, text, results, active, mac, onText, onActive, onPick }: SearchFieldProps) {
	const shown = results !== null && results.length > 0;
	const activeResult = shown ? results[active] : undefined;
	return (
		<div className="settings-search">
			<svg className="settings-search-icon" aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
				<circle cx="11" cy="11" r="6.5" />
				<path d="m16 16 4.5 4.5" />
			</svg>
			<input
				ref={inputRef}
				type="text"
				className="settings-search-input"
				placeholder="Search settings"
				aria-label="Search settings"
				role="combobox"
				aria-autocomplete="list"
				aria-expanded={shown}
				aria-controls={shown ? resultsId(idPrefix) : undefined}
				aria-activedescendant={activeResult === undefined ? undefined : resultId(idPrefix, activeResult)}
				aria-keyshortcuts={mac ? "Meta+F" : "Control+F"}
				spellCheck={false}
				autoComplete="off"
				value={text}
				onChange={event => onText(event.target.value)}
				onKeyDown={event => {
					const pick = () => activeResult && onPick(activeResult);
					if (!applySearchKey(event.key, { text, active, count: results?.length ?? 0 }, { move: onActive, clear: () => onText(""), pick })) return;
					event.preventDefault();
					// Escape is the field's while it holds text: kept from the dialog, whose cancel is the key's default, so it does not close.
					event.stopPropagation();
				}}
			/>
			<kbd className="settings-search-key" aria-hidden="true">{searchKeyHint(text, mac)}</kbd>
			{/* Always there, so a screen reader hears how many match as soon as something is typed. */}
			<span className="visually-hidden" role="status">{results === null ? "" : resultCountWords(results.length)}</span>
		</div>
	);
}

interface SearchResultsProps {
	idPrefix: string;
	results: readonly SettingsSearchResult[];
	active: number;
	/** Whether picking a result does nothing now: one in another section while a section saves. */
	blocked(result: SettingsSearchResult): boolean;
	onActive(active: number): void;
	onPick(result: SettingsSearchResult): void;
}

/** What the search found, in place of the list: how many, then a row each, or that nothing matches. */
export function SettingsSearchResults({ idPrefix, results, active, blocked, onActive, onPick }: SearchResultsProps) {
	const list = useRef<HTMLDivElement>(null);
	// The active result stays in sight as Down and Up move it.
	useEffect(() => {
		list.current?.children[active]?.scrollIntoView?.({ block: "nearest" });
	}, [active]);
	return (
		<div className="settings-search-results">
			{/* The field's status says the same to a screen reader. */}
			<p className={results.length === 0 ? "settings-search-empty" : "settings-search-count"} aria-hidden="true">{resultCountWords(results.length)}</p>
			{results.length > 0 && (
				<div ref={list} id={resultsId(idPrefix)} role="listbox" aria-label="Settings found">
					{results.map((result, index) => (
						<div
							key={result.key}
							id={resultId(idPrefix, result)}
							role="option"
							className={index === active ? "settings-search-result active" : "settings-search-result"}
							aria-selected={index === active}
							aria-disabled={blocked(result) || undefined}
							title={blocked(result) ? SEARCH_BLOCKED_WORDS : undefined}
							// The keyboard stays in the field, so typing goes on.
							onMouseDown={event => event.preventDefault()}
							onMouseMove={() => { if (index !== active) onActive(index); }}
							onClick={() => onPick(result)}
						>
							<SettingsSectionIcon section={result.section} />
							<span className="settings-search-text">
								<span className="settings-search-label">
									{markedParts(result.label, result.marks).map((part, at) => part.marked ? <mark key={at} className="settings-search-mark">{part.text}</mark> : part.text)}
								</span>
								{result.place.length > 0 && <span className="settings-search-place">{placeWords(result.place)}</span>}
							</span>
						</div>
					))}
				</div>
			)}
		</div>
	);
}
