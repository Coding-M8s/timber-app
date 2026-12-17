import { type ReactNode, useEffect, useRef } from "react";
import type { TerminalSelectionView } from "../use-terminal-selection";

/**
 * What shows over the key row while text is selected in the terminal (issue
 * 810): that output waits, Cancel, and Copy, or "Copied" for a moment after
 * it. It lies over the keys, so the terminal above never changes size.
 */
export function SelectionBar({ copied, onCancel, onCopy }: { copied: boolean; onCancel: () => void; onCopy: () => void }) {
	if (copied) {
		return (
			<div className="selection-bar" data-selection="copied">
				<p className="selection-note" role="status">Copied</p>
			</div>
		);
	}
	return (
		<div className="selection-bar" data-selection="bar">
			<p className="selection-note">Output waits while you select</p>
			<button type="button" className="button-second selection-button" data-action="cancel" onClick={onCancel}>Cancel</button>
			<button type="button" className="button-main selection-button" data-action="copy" onClick={onCopy}>Copy</button>
		</div>
	);
}

/** The text of a selection, or of the connection log, in a box, for a browser that does not let the page copy: press and hold it. */
export function CopyByHand({ text, label = "Selected text", onClose }: { text: string; label?: string; onClose: () => void }) {
	const box = useRef<HTMLTextAreaElement>(null);
	useEffect(() => {
		box.current?.focus({ preventScroll: true });
		box.current?.select();
	}, []);
	return (
		<div className="sheet-backdrop" data-sheet="copy-by-hand">
			<div className="sheet" role="dialog" aria-label="Copy by hand">
				<h2 className="sheet-title">Copy by hand</h2>
				<p className="sheet-note">This browser does not let the page copy, so press and hold the text to copy it.</p>
				<textarea ref={box} id="copy-box" className="copy-box" data-copy-box="true" readOnly value={text} rows={6} aria-label={label} />
				<button type="button" className="button-main" data-action="close" onClick={onClose}>Close</button>
			</div>
		</div>
	);
}

/** The Terminal screen's foot: the keys, which go inert while text is selected, with the bar over them, and the box. */
export function SelectionFoot({ selection, children }: { selection: TerminalSelectionView; children: ReactNode }) {
	return (
		<>
			<div className="terminal-foot">
				<div inert={selection.selecting}>{children}</div>
				{(selection.selecting || selection.copied) && <SelectionBar copied={selection.copied} onCancel={selection.cancel} onCopy={selection.copy} />}
			</div>
			{selection.byHand !== null && <CopyByHand text={selection.byHand} onClose={selection.close} />}
		</>
	);
}
