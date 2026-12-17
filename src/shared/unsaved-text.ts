/**
 * Why a phone may not take files away while text in them is not saved (issues 458 and 920), in one set of words for a
 * pick of an arena's attempt, Done, and Discard. `names` is what holds such text: attempts, worktrees, or files. Null
 * when nothing does.
 */

/** The text is in the desktop's window: the main process refuses the phone's request. */
export const unsavedOnDesktop = (names: readonly string[]): string | null =>
	names.length === 0 ? null : `The desktop has edits in ${names.join(", ")} that are not saved. Save or discard them there first.`;

/** The text is in the phone's own drafts (issue 823): its sheet says so and keeps its button off. */
export const unsavedOnPhone = (names: readonly string[]): string | null =>
	names.length === 0 ? null : `This phone has edits in ${names.join(", ")} that are not saved. Save or discard them first.`;
