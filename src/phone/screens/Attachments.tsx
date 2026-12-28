import { type ChangeEvent, type RefObject, useEffect, useRef } from "react";
import { type Attachment, canRetry, stateWords } from "../attachments";
import type { Attachments } from "../use-attachments";

/**
 * The Terminal screen's attachments (issue 866, see docs/phone.md): the button in the key row, the
 * sheet it opens with the three ways to add a file, the file inputs behind them, and the tray over the key row that
 * shows each file with its progress, Remove, and Retry. On an iPhone or iPad the button opens the phone's own menu
 * and there is no sheet (issue 1494). The logic is in `attachments.ts` and `use-attachments.ts`; these only draw it.
 */

/** The three ways to add, each its own file input: the camera, the photo library, and any file. */
const CHOICES = [
	{ name: "camera", label: "Take photo" },
	{ name: "library", label: "Photo library" },
	{ name: "files", label: "Files" },
] as const;

type Choice = (typeof CHOICES)[number]["name"];

/** A paperclip, 20px, in the button's text color. */
export function PaperclipIcon() {
	return (
		<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9" />
		</svg>
	);
}

/** A page with a folded corner, 20px, for a file with no thumbnail. */
function FileIcon() {
	return (
		<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
			<path d="M14 3v5h5" />
		</svg>
	);
}

function CloseIcon() {
	return (
		<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d="M6 6l12 12M18 6L6 18" />
		</svg>
	);
}

/** The key row's paperclip. `open` shows the sheet, or on an iPhone or iPad the phone's own menu. */
export function AttachButton({ files, disabled, open }: { files: Attachments; disabled: boolean; open: () => void }) {
	return (
		<button type="button" className="attach" data-action="attach" aria-label="Attach files or a photo" disabled={disabled || files.sending} onPointerDown={event => event.preventDefault()} onClick={open}>
			<PaperclipIcon />
		</button>
	);
}

/**
 * The three file inputs, always mounted and never disabled, so the phone's picker opens from the tap on a sheet
 * button or on the paperclip, and the sheet. A pick is copied out of the input, which is then emptied so the same
 * file can be picked again.
 */
export function AttachmentPicker({ files }: { files: Attachments }) {
	const inputs = { camera: useRef<HTMLInputElement>(null), library: useRef<HTMLInputElement>(null), files: files.anyFile } satisfies Record<Choice, RefObject<HTMLInputElement | null>>;
	const { pick } = files;
	// React tells of a file input's `cancel` on dialogs only.
	useEffect(() => {
		const made = [inputs.camera.current, inputs.library.current, inputs.files.current];
		const closed = () => pick(false);
		for (const input of made) input?.addEventListener("cancel", closed);
		return () => {
			for (const input of made) input?.removeEventListener("cancel", closed);
		};
	}, [pick]);
	const picked = (event: ChangeEvent<HTMLInputElement>) => {
		const list = Array.from(event.target.files ?? []);
		event.target.value = "";
		files.pick(false);
		if (list.length > 0) files.add(list);
	};
	const open = (name: Choice) => {
		inputs[name].current?.click();
		files.pick(true);
		files.choose(false);
	};
	return (
		<>
			<input ref={inputs.camera} type="file" hidden accept="image/*" capture="environment" data-attach-input="camera" tabIndex={-1} onChange={picked} />
			<input ref={inputs.library} type="file" hidden accept="image/*" multiple data-attach-input="library" tabIndex={-1} onChange={picked} />
			<input ref={inputs.files} type="file" hidden multiple data-attach-input="files" tabIndex={-1} onChange={picked} />
			{files.choosing && (
				<div className="sheet-backdrop" data-sheet="attach" onClick={event => { if (event.target === event.currentTarget) files.choose(false); }}>
					<div className="sheet" role="dialog" aria-label="Attach">
						<h2 className="sheet-title">Attach</h2>
						{CHOICES.map(({ name, label }) => <button key={name} type="button" className="button-main" data-attach-choice={name} onClick={() => open(name)}>{label}</button>)}
						<button type="button" className="button-second" data-action="cancel" onClick={() => files.choose(false)}>Cancel</button>
					</div>
				</div>
			)}
		</>
	);
}

/** The files over the key row, and what the last send or pick said. Scrolls inside itself when there are many. */
export function AttachmentTray({ files }: { files: Attachments }) {
	if (files.items.length === 0 && files.note === null) return null;
	return (
		<div className="attach-area">
			{files.items.length > 0 && (
				<ul className="attach-tray" data-attachments="tray" aria-label="Attached files">
					{files.items.map(item => <AttachmentRow key={item.key} item={item} live={files.live} locked={files.sending} onRemove={files.remove} onRetry={files.retry} />)}
				</ul>
			)}
			{files.note !== null && <p className="attach-note" data-attachments="note" role="status">{files.note}</p>}
		</div>
	);
}

interface RowProps {
	item: Attachment;
	live: boolean;
	locked: boolean;
	onRemove: (key: number) => void;
	onRetry: (key: number) => void;
}

/** One file: its thumbnail or an icon, its name and what it is doing, Retry when it failed, and Remove. */
export function AttachmentRow({ item, live, locked, onRemove, onRetry }: RowProps) {
	const problem = item.state === "failed" || item.state === "refused";
	return (
		<li className="attach-item" data-attachment={item.key} data-attachment-name={item.name} data-state={item.state}>
			<span className="attach-thumb">{item.preview === null ? <FileIcon /> : <img src={item.preview} alt="" />}</span>
			<span className="attach-text">
				<span className="attach-name">{item.name}</span>
				<span className={problem ? "attach-state attach-problem" : "attach-state"} data-attachment-state="words">{stateWords(item, live)}</span>
			</span>
			{canRetry(item) && <button type="button" className="attach-retry" data-action="retry-attachment" aria-label={`Retry ${item.name}`} disabled={locked} onClick={() => onRetry(item.key)}>Retry</button>}
			<button type="button" className="attach-remove" data-action="remove-attachment" aria-label={`Remove ${item.name}`} disabled={locked} onClick={() => onRemove(item.key)}><CloseIcon /></button>
		</li>
	);
}
