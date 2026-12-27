import { useState } from "react";
import { addableKeys, footKeyName, footKeySign } from "../key-row";
import type { TextSizeStore } from "../platform";
import type { FootKey } from "../terminal-keys";
import { type KeyRowChanges, useFocusAfter, useKeyRow } from "../use-key-row";
import { ClearIcon } from "./parts";

export const KEY_ROW_TEXT = {
	title: "Rearrange the key row",
	note: "Hold a key under the terminal to move, remove, and add keys, or change them here. The row stays on this phone.",
	none: "Every key is in the row.",
	reset: "The default row is back.",
} as const;

/**
 * "Rearrange the key row" (issue 1158) on the Settings screen: whether the Terminal's key row can be arranged, on until
 * turned off, and while it is on, the row as a list, which needs no hold and no dragging.
 */
export function KeyRowRow({ store }: { store: TextSizeStore }) {
	const changes = useKeyRow(store);
	const [open, setOpen] = useState(false);
	const { on } = changes.row;
	return (
		<section className="push-row" data-key-row-switch={on ? "on" : "off"}>
			<div className="push-line">
				<div className="push-text">
					<span className="push-title" id="key-row-title">{KEY_ROW_TEXT.title}</span>
					<span className="push-note" id="key-row-note">{KEY_ROW_TEXT.note}</span>
				</div>
				<button type="button" role="switch" className="bot-switch" aria-labelledby="key-row-title" aria-describedby="key-row-note" aria-checked={on} onClick={() => changes.turn(!on)}>
					<span className="switch" data-on={on} aria-hidden="true" />
				</button>
			</div>
			{on && <button type="button" className="button-second key-list-open" data-action="change-keys" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide the keys" : "Change the keys"}</button>}
			{on && open && <KeyList changes={changes} />}
		</section>
	);
}

/** The row from its left end down, each key with Up, Down, and Remove, then the keys that can be added, and Reset. */
export function KeyList({ changes }: { changes: KeyRowChanges }) {
	const { keys } = changes.row;
	const [said, setSaid] = useState("");
	const focusAfter = useFocusAfter();
	const step = (key: FootKey, by: -1 | 1) => {
		changes.step(key, by);
		focusAfter(`[data-listed="${key}"] [data-step="${by}"]`);
		setSaid(`${footKeyName(key)} is number ${keys.indexOf(key) + by + 1} of ${keys.length}.`);
	};
	const remove = (key: FootKey) => {
		changes.remove(key, keys);
		focusAfter(`[data-listed="${keys[keys.indexOf(key) + 1] ?? keys.at(-2)}"] [data-action="remove-key"]`);
		setSaid(`${footKeyName(key)} removed.`);
	};
	const add = (key: FootKey) => {
		changes.add(key);
		setSaid(`${footKeyName(key)} added.`);
	};
	return (
		<>
			<ol className="key-list" aria-label="Keys in the row, from the left">
				{keys.map((key, at) => <ListedKey key={key} id={key} first={at === 0} last={at === keys.length - 1} step={by => step(key, by)} remove={() => remove(key)} />)}
			</ol>
			<h2 className="push-title key-list-title">Add a key</h2>
			<KeyChips keys={addableKeys(keys)} add={add} />
			<button type="button" className="button-second key-list-open" data-action="reset-keys" onClick={() => {
				changes.reset();
				setSaid(KEY_ROW_TEXT.reset);
			}}>Reset to the default row</button>
			<p className="visually-hidden" role="status">{said}</p>
		</>
	);
}

/** One key of the list. A button that can do nothing stays focusable, so the focus is not lost at an end. */
function ListedKey({ id, first, last, step, remove }: { id: FootKey; first: boolean; last: boolean; step: (by: -1 | 1) => void; remove: () => void }) {
	const name = footKeyName(id);
	const only = first && last;
	return (
		<li className="key-listed" data-listed={id}>
			<KeyWords id={id} />
			<button type="button" className="key-step" data-step="-1" aria-label={`Move ${name} up`} aria-disabled={first} onClick={() => first || step(-1)}>↑</button>
			<button type="button" className="key-step" data-step="1" aria-label={`Move ${name} down`} aria-disabled={last} onClick={() => last || step(1)}>↓</button>
			<button type="button" className="key-step" data-action="remove-key" aria-label={`Remove ${name}`} aria-disabled={only} onClick={() => only || remove()}><ClearIcon /></button>
		</li>
	);
}

/** A key's name, and the sign on it where the name does not say it. */
function KeyWords({ id }: { id: FootKey }) {
	const sign = footKeySign(id);
	return <span className="key-words">{footKeyName(id)}{sign !== null && <span className="key-sign">{sign}</span>}</span>;
}

/** The keys that can be added, one tap each. */
export function KeyChips({ keys, add }: { keys: readonly FootKey[]; add: (key: FootKey) => void }) {
	if (keys.length === 0) return <p className="push-note">{KEY_ROW_TEXT.none}</p>;
	return (
		<div className="chips" role="group" aria-label="Keys to add">
			{keys.map(key => <button key={key} type="button" className="chip" data-add={key} aria-label={`Add ${footKeyName(key)}`} onClick={() => add(key)}><KeyWords id={key} /></button>)}
		</div>
	);
}
