import { useEffect, useId, useRef, useState } from "react";
import { groupLabel } from "../../shared/repository-groups";
import { type HeaderTarget, type TagColor, headerColor, isCustomTagColor } from "../../shared/worktree-tags";
import { DEFAULT_CUSTOM_COLOR } from "../color-picker-format";
import { useAppState, useStore } from "../store/react";
import { TagColorChoice } from "./TagColorPicker";
import { useDialogDismiss } from "./dialog-dismiss";

export interface HeaderColorDialogViewProps {
	/** The repository's or the group's name, as the sidebar shows it. */
	name: string;
	/** The color chosen in the dialog, not saved yet, or null for none. */
	color: TagColor | null;
	/** Whether the color chosen is the one saved, so there is nothing to save. */
	saved: boolean;
	busy: boolean;
	onChange: (color: TagColor | null) => void;
	onSave: () => void;
	onClose: () => void;
}

/** What the color dialog shows for a given state. It holds no state of its own (see `HeaderColorDialog` below). */
export function HeaderColorDialogView({ name, color, saved, busy, onChange, onSave, onClose }: HeaderColorDialogViewProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	const titleId = useId();
	useEffect(() => {
		const element = dialog.current;
		if (element && !element.open) element.showModal();
		// The dialog opens on the picker, so the keyboard starts in its square, not on the first swatch.
		element?.querySelector<HTMLElement>(".color-picker-square")?.focus();
		return () => element?.close();
	}, []);
	const dismiss = useDialogDismiss(onClose, { busy });
	return (
		<dialog ref={dialog} className="dialog header-color-dialog" aria-labelledby={titleId} {...dismiss}>
			<form
				className="dialog-form"
				onSubmit={event => {
					event.preventDefault();
					if (!busy && !saved) onSave();
				}}
			>
				<header className="dialog-head">
					<h2 id={titleId} className="dialog-title">{`Color of ${name}`}</h2>
				</header>
				<TagColorChoice color={color} onChange={onChange} label={`the header of ${name}`} allowNone startOpen />
				<footer className="dialog-foot">
					<div className="dialog-buttons">
						<button type="button" className="button quiet" onClick={onClose}>Cancel</button>
						<button type="submit" className="button primary" disabled={busy || saved}>{busy ? "Saving..." : "Save"}</button>
					</div>
				</footer>
			</form>
		</dialog>
	);
}

/**
 * The color dialog of a repository's or a group's header (issue 531), from
 * Custom... in its Color menu: the same choice as Settings, Tags, with the
 * color picker open. Save saves the color and closes; a refusal or a failure
 * is said in a toast and changes nothing. It closes itself when its repository or
 * group leaves the list.
 */
export function HeaderColorDialog({ target }: { target: HeaderTarget }) {
	const store = useStore();
	const state = useAppState();
	const current = headerColor(state.sidebarTags, target);
	// It opens from Custom..., so it starts on a color of one's own: the header's, or the picker's first.
	const [color, setColor] = useState<TagColor | null>(isCustomTagColor(current) ? current : DEFAULT_CUSTOM_COLOR);
	const [busy, setBusy] = useState(false);

	const repository = target.kind === "repository" ? state.repositories.find(candidate => candidate.path === target.path) : undefined;
	const group = target.kind === "group" ? state.repositoryGroups.groups.find(candidate => candidate.id === target.id) : undefined;
	const gone = target.kind === "repository" ? !repository : !group;
	useEffect(() => {
		if (gone && state.loaded) store.closeDialog();
	}, [gone, state.loaded, store]);
	if (gone) return null;
	const name = target.kind === "repository" ? repository!.name : groupLabel(state.repositoryGroups.groups, target.id);

	const save = () => {
		setBusy(true);
		// A refusal or a failure is said in a toast, and the dialog stays with the color picked.
		void store.setHeaderColor(target, color).then(result => {
			setBusy(false);
			if (result.outcome === "saved") store.closeDialog();
		});
	};
	return (
		<HeaderColorDialogView
			name={name}
			color={color}
			saved={color === current}
			busy={busy}
			onChange={setColor}
			onSave={save}
			onClose={() => store.closeDialog()}
		/>
	);
}
