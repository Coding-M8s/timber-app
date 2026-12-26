import { type CSSProperties, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { addableKeys, footKeyName, moveKey, usableKeys } from "../key-row";
import { AT_THE_END, AT_THE_START, type HeldAt, type KeyDrag, createKeyDrag, createKeyHold, onOutside, scrollFor } from "../key-touch";
import type { TextSizeStore } from "../platform";
import { type FootKey, ROW_KEY_LABELS } from "../terminal-keys";
import { useBackCloses } from "../use-back-closes";
import { type KeyRowChanges, useFocusAfter, useKeyRow } from "../use-key-row";
import { PaperclipIcon } from "./Attachments";
import { KeyBar, keepFocus } from "./KeyBar";
import { KEY_ROW_TEXT, KeyChips } from "./KeyRowRow";
import { GearIcon, KeyboardIcon, MicrophoneIcon } from "./parts";

export interface ArrangedKeyBarProps {
	store: TextSizeStore | undefined;
	/** Whether the page can dictate. Where it cannot, the voice key is not drawn. */
	dictates: boolean;
	disabled: boolean;
	/** The keys begin to be arranged. */
	begin: () => void;
	draw: (key: FootKey) => ReactNode;
}

/**
 * The key row (issue 1157) as this phone's person arranged it (issue 1158). With the Settings switch off it is the
 * default row. With it on, a hold on a key draws the row again as tiles that jiggle, take no taps as keys, and can be
 * dragged, removed, and added to.
 */
export function ArrangedKeyBar({ store, dictates, disabled, begin, draw }: ArrangedKeyBarProps) {
	const changes = useKeyRow(store, keys => usableKeys(keys, dictates).keys);
	const [from, setFrom] = useState<HeldAt | null>(null);
	const bar = useRef<HTMLDivElement>(null);
	const { on, keys } = changes.row;
	const arranging = on && from !== null;
	useHold(bar, on && !arranging && !disabled, at => {
		begin();
		setFrom(at);
	});
	if (!on) return <KeyBar draw={draw} />;
	const { shown } = usableKeys(keys, dictates);
	if (arranging) return <Arranging changes={changes} shown={shown} dictates={dictates} from={from} done={() => setFrom(null)} />;
	return <KeyBar keys={shown} draw={draw} bar={bar} />;
}

function useHold(bar: RefObject<HTMLDivElement | null>, on: boolean, held: (at: HeldAt) => void): void {
	const latest = useRef(held);
	latest.current = held;
	useEffect(() => {
		const element = bar.current;
		if (!on || element === null) return;
		return createKeyHold(element, at => latest.current(at));
	}, [bar, on]);
}

interface ArrangingProps {
	changes: KeyRowChanges;
	shown: readonly FootKey[];
	dictates: boolean;
	/** Where the row was when it was held. */
	from: HeldAt;
	done: () => void;
}

function Arranging({ changes, shown, dictates, from, done }: ArrangingProps) {
	const row = useRef<HTMLDivElement>(null);
	const [adding, setAdding] = useState(false);
	const [said, setSaid] = useState("The keys can be moved, removed, and added.");
	const drag = useDrag(row, changes);
	const focusAfter = useFocusAfter();
	const scrollTo = useScrolled(row, from);
	useOutside(done);
	useBackCloses(adding, () => {
		setAdding(false);
		return true;
	});
	const order = drag === null ? shown : moveKey(shown, drag.key, drag.before);
	const remove = (key: FootKey) => {
		const next = shown[shown.indexOf(key) + 1] ?? shown.at(-2);
		if (document.activeElement?.closest("[data-tile]") != null && next !== undefined) focusAfter(`[data-tile="${next}"] button`);
		changes.remove(key, shown);
		setSaid(`${footKeyName(key)} removed.`);
	};
	const add = (key: FootKey) => {
		changes.add(key);
		scrollTo(AT_THE_END);
		setSaid(`${footKeyName(key)} added.`);
	};
	const reset = () => {
		changes.reset();
		scrollTo(AT_THE_START);
		setSaid(KEY_ROW_TEXT.reset);
	};
	return (
		<div className="key-bar" data-arranging="true">
			<div className="key-row" role="group" aria-label="Arrange the keys" ref={row}>
				{shown.map(key => (
					<KeyTile key={key} id={key} lifted={drag?.key === key} order={order.indexOf(key)} last={shown.length === 1} remove={() => remove(key)} />
				))}
			</div>
			<button type="button" className="key key-add" aria-label="Add a key" onPointerDown={keepFocus} onClick={() => setAdding(true)}>+</button>
			<button type="button" className="key key-done" data-action="done" onPointerDown={keepFocus} onClick={done}>Done</button>
			<p className="visually-hidden" role="status">{said}</p>
			{adding && <AddSheet keys={addableKeys(shown).filter(key => dictates || key !== "voice")} add={add} reset={reset} close={() => setAdding(false)} />}
		</div>
	);
}

/** Follows a finger that drags a key. The order in the page stays as it is until the key is let go, and only `order` shows where it goes. */
function useDrag(row: RefObject<HTMLDivElement | null>, changes: KeyRowChanges) {
	const [drag, setDrag] = useState<{ key: FootKey; before: FootKey | null } | null>(null);
	const latest = useRef(changes);
	latest.current = changes;
	const touch = useRef<KeyDrag | null>(null);
	useEffect(() => {
		if (row.current === null) return;
		const made = createKeyDrag({ row: row.current, onDrag: setDrag, onDrop: (key, before) => latest.current.move(key, before) });
		touch.current = made;
		return () => made.detach();
	}, [row]);
	useLayoutEffect(() => touch.current?.place());
	return drag;
}

/** Scrolls the row once it is drawn: first to where it was held, and then to each place asked for. */
function useScrolled(row: RefObject<HTMLDivElement | null>, from: HeldAt): (to: HeldAt) => void {
	const next = useRef<HeldAt | null>(from);
	useLayoutEffect(() => {
		if (next.current !== null && row.current !== null) row.current.scrollLeft = scrollFor(next.current, row.current.clientWidth);
		next.current = null;
	});
	return to => void (next.current = to);
}

function useOutside(act: () => void): void {
	const latest = useRef(act);
	latest.current = act;
	useEffect(() => onOutside(() => latest.current()), []);
}

const ICONS: Partial<Record<FootKey, ReactNode>> = { attach: <PaperclipIcon />, voice: <MicrophoneIcon />, keyboard: <KeyboardIcon open={false} />, settings: <GearIcon /> };

/** A tap on a key does nothing here. It is heard all the same, or a phone gives a tap near the minus to the minus. */
const nothing = () => {};

/** A key while the row is arranged: it looks as it does in the row, sends nothing, and has a minus. The only key left has none. */
export function KeyTile({ id, lifted, order, last, remove }: { id: FootKey; lifted: boolean; order: number; last: boolean; remove: () => void }) {
	const label = ({ ...ROW_KEY_LABELS, ...ICONS } as Partial<Record<FootKey, ReactNode>>)[id] ?? footKeyName(id);
	return (
		<div className="key-tile" data-tile={id} data-lifted={lifted || undefined} style={{ order } satisfies CSSProperties}>
			<div className="key-shake">
				<span className="key" onClick={nothing}>{label}</span>
				{!last && <button type="button" className="key-minus" aria-label={`Remove ${footKeyName(id)}`} onPointerDown={keepFocus} onClick={remove}><span aria-hidden="true">−</span></button>}
			</div>
		</div>
	);
}

/** The keys that can be added, and the way back to the default row. It stays open, so several can be added. */
export function AddSheet({ keys, add, reset, close }: { keys: readonly FootKey[]; add: (key: FootKey) => void; reset: () => void; close: () => void }) {
	return (
		<div className="sheet-backdrop" data-sheet="add-key">
			<div className="sheet" role="dialog" aria-label="Add a key">
				<h2 className="sheet-title">Add a key</h2>
				<KeyChips keys={keys} add={add} />
				<button type="button" className="button-second" data-action="reset-keys" onClick={() => {
					reset();
					close();
				}}>Reset to the default row</button>
				<button type="button" className="button-second" data-action="close" onClick={close}>Close</button>
			</div>
		</div>
	);
}
