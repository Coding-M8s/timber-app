import { useEffect, useId, useRef, useState } from "react";
import { MERGED_NAME_COLORS, MERGED_NAME_COLOR_LABELS, type MergedNameColor } from "../../../shared/merged-name";
import { WORKTREE_COLORS, WORKTREE_COLORS_LABELS, WORKTREE_COLORS_TITLE } from "../../../shared/worktree-colors";
import { MAX_TAG_NAME, MAX_TAGS, type Tag, WORK_TAG_ID } from "../../../shared/worktree-tags";
import { useAppState } from "../../store/react";
import { MERGED_GROUP_DESCRIPTION, MERGED_NAME_HINT, REMOVE_TAG_NOTE, TAGS_GROUP_DESCRIPTION, TAGS_SECTION_DESCRIPTION, type TagDraft, type TagsChoices, WORKTREE_COLORS_HINT, WORKTREE_COLORS_LEGEND, WORK_KEPT_NOTE, addTagDraft, editTagDraft, removeTagDraft, tagDraftsOf, tagsDraftModel, tagsSectionChange } from "../../tags-settings-format";
import { TagColorChoice } from "../TagColorPicker";
import { type SectionSave, SettingsCard, SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";

export interface TagsSectionViewProps {
	drafts: readonly TagDraft[];
	saved: readonly Tag[];
	save: SectionSave;
	onChange: (drafts: TagDraft[]) => void;
	/** The merged worktree's name color and how tags and header colors are drawn, as chosen, and as saved. */
	choices: TagsChoices;
	savedChoices: TagsChoices;
	onChoose: (change: Partial<TagsChoices>) => void;
	onSave: () => void;
}

/**
 * One tag in the section, in a card: its color, its name, and Remove, then
 * for Work the note that it is the default. The note sits outside the row,
 * so the color picker, which takes a line of its own in the row, comes
 * before it. A tag just added takes the keyboard in its name, which brings
 * its card into view under the others.
 */
function TagCard({ draft, problem, focusName, onEdit, onRemove }: { draft: TagDraft; problem: string | undefined; focusName: boolean; onEdit: (change: Partial<TagDraft>) => void; onRemove: () => void }) {
	const name = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (focusName) name.current?.focus();
	}, [focusName]);
	const nameId = useId();
	const problemId = useId();
	const noteId = useId();
	const work = draft.id === WORK_TAG_ID;
	const label = draft.name.trim() === "" ? "the new tag" : draft.name.trim();
	const describedBy = [problem === undefined ? null : problemId, work ? noteId : null].filter(id => id !== null).join(" ");
	const fields = (
		<>
			<div className="tag-row">
				<TagColorChoice color={draft.color} label={label} onChange={color => color !== null && onEdit({ color })} />
				<input
					ref={name}
					id={nameId}
					className="field-input tag-name"
					aria-label={work ? "Name of the default tag" : `Name of ${label}`}
					aria-invalid={problem !== undefined}
					aria-describedby={describedBy === "" ? undefined : describedBy}
					value={draft.name}
					maxLength={MAX_TAG_NAME}
					autoComplete="off"
					spellCheck={false}
					onChange={event => onEdit({ name: event.target.value })}
				/>
				{work
					? <span className="field-hint tag-default">Default</span>
					: <button type="button" className="button quiet" aria-label={`Remove ${label}`} onClick={onRemove}>Remove</button>}
				{problem !== undefined && <span id={problemId} className="field-hint error tag-problem" role="alert">{problem}</span>}
			</div>
			{work && <span id={noteId} className="field-hint">{WORK_KEPT_NOTE}</span>}
		</>
	);
	return <SettingsCard fields={fields} />;
}

/** The Tags section as drawn from its data, so it can be tested without a window. */
export function TagsSectionView({ drafts, saved, save, onChange, choices, savedChoices, onChoose, onSave }: TagsSectionViewProps) {
	const model = tagsDraftModel(drafts, saved);
	const added = addTagDraft(drafts, saved);
	const mergedId = useId();
	const mergedHintId = useId();
	const mostId = useId();
	const colorsHintId = useId();
	// The tag Add tag added last, whose name takes the keyboard.
	const [addedId, setAddedId] = useState<string | null>(null);
	const add = () => {
		if (added === null) return;
		setAddedId(added.at(-1)!.id);
		onChange(added);
	};
	const canSave = tagsSectionChange(drafts, saved, choices, savedChoices) !== null;
	return (
		<SettingsSection title="Tags" description={TAGS_SECTION_DESCRIPTION} save={save} canSave={canSave} onSave={onSave}>
			<SettingsGroup title="Tags" description={TAGS_GROUP_DESCRIPTION}>
				<div className="tag-actions">
					<button type="button" className="button" disabled={added === null} aria-describedby={added === null ? mostId : undefined} onClick={add}>Add tag</button>
					{added === null && <span id={mostId} className="field-hint">{`There can be at most ${MAX_TAGS} tags.`}</span>}
				</div>
				<ul className="settings-cards tag-cards" aria-label="Tags">
					{drafts.map(draft => (
						<TagCard
							key={draft.id}
							draft={draft}
							problem={model.problems[draft.id]}
							focusName={draft.id === addedId}
							onEdit={change => onChange(editTagDraft(drafts, draft.id, change))}
							onRemove={() => onChange(removeTagDraft(drafts, draft.id))}
						/>
					))}
				</ul>
				{model.removed.length > 0 && <p className="dialog-note" role="status">{`${REMOVE_TAG_NOTE} Removed: ${model.removed.join(", ")}.`}</p>}
			</SettingsGroup>
			<SettingsGroup title={WORKTREE_COLORS_TITLE}>
				<SettingsRows>
					<div className="field">
						<fieldset className="settings-choice" aria-describedby={colorsHintId}>
							<legend className="field-label">{WORKTREE_COLORS_LEGEND}</legend>
							{WORKTREE_COLORS.map(colors => (
								<label key={colors} className="check">
									<input type="radio" name="worktree-colors" value={colors} checked={choices.worktreeColors === colors} onChange={() => onChoose({ worktreeColors: colors })} />
									<span className="check-text">{WORKTREE_COLORS_LABELS[colors]}</span>
								</label>
							))}
						</fieldset>
						<span id={colorsHintId} className="field-hint">{WORKTREE_COLORS_HINT}</span>
					</div>
				</SettingsRows>
			</SettingsGroup>
			<SettingsGroup title="Merged worktrees" description={MERGED_GROUP_DESCRIPTION}>
				<SettingsRows>
					<div className="field">
						<label className="field-label" htmlFor={mergedId}>Merged worktree name</label>
						<select id={mergedId} className="field-input" aria-describedby={mergedHintId} value={choices.mergedName} onChange={event => onChoose({ mergedName: event.target.value as MergedNameColor })}>
							{MERGED_NAME_COLORS.map(color => <option key={color} value={color}>{MERGED_NAME_COLOR_LABELS[color]}</option>)}
						</select>
						<span id={mergedHintId} className="field-hint">{MERGED_NAME_HINT}</span>
					</div>
				</SettingsRows>
			</SettingsGroup>
		</SettingsSection>
	);
}

/** The Tags section of Settings: the tags, Work first, saved with their own Save. */
export function TagsSection() {
	const { tags: saved, mergedName, worktreeColors } = useAppState().preferences;
	const { draft, save, change, commit, reset } = useDraftSection(tagDraftsOf(saved));
	// What the person picked. The rest follows what is saved.
	const [chosen, setChosen] = useState<Partial<TagsChoices>>({});
	const savedChoices: TagsChoices = { mergedName, worktreeColors };
	const choices = { ...savedChoices, ...chosen };
	const onChoose = (next: Partial<TagsChoices>) => {
		setChosen({ ...chosen, ...next });
		reset();
	};
	const onSave = async () => {
		const change = tagsSectionChange(draft, saved, choices, savedChoices);
		if (change !== null) await commit(change, () => setChosen({}));
	};
	return <TagsSectionView drafts={draft} saved={saved} save={save} onChange={change} choices={choices} savedChoices={savedChoices} onChoose={onChoose} onSave={() => void onSave()} />;
}
