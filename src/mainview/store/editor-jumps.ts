import type { WorktreeTextSearchResult } from "../../shared/worktree-text-search";
import { definitionStep } from "../definition-patterns";
import { type FileJump, type JumpPlace, withJump } from "../jump-history";
import { type AppState, type SearchFilesStart, shownDoc } from "./state";

/**
 * The store's side of finding a name from the text editor (issue 754): go
 * to definition in other files, find references, and go back. The editor
 * looks in its own file first (../definition-lookup.ts); here a whole-word
 * search of the worktree is read, and the places jumped from are kept, a
 * short list per worktree, while the app runs.
 */

/** What a lookup of a definition elsewhere came to, for the editor's status line. */
export type DefinitionAnswer =
	/** A file opened at it, or search in files shows the places: nothing to say. */
	| { kind: "shown" }
	/** Nothing found, or the search failed: the caret stays, and this says why. */
	| { kind: "said"; message: string };

/**
 * A name to find the definition of: its language's name, as CodeMirror's
 * language data gives it, `from`, the caret, which go back returns to, and
 * `asked`, where the name was looked up, the caret or a Ctrl+click, whose
 * line is not taken as the definition. `asked` is `from` when left out.
 */
export interface DefinitionRequest {
	name: string;
	language: string | null;
	from: JumpPlace;
	asked?: JumpPlace;
}

/** Where go back leads: a place in the file shown, for the editor to move to, a file opening, or nowhere. */
export type BackStep = { kind: "here"; place: JumpPlace } | { kind: "opening" } | { kind: "none" };

export interface EditorJumps {
	/** Keep `place`, where the caret was, before a jump within its file. */
	jumped(worktreeId: string, place: JumpPlace): void;
	/** A file opened, maybe by a jump: keep where it was jumped from, or take the place gone back to. */
	opened(worktreeId: string, jump: FileJump | undefined): void;
	goBack(worktreeId: string, shownPath: string | null): BackStep;
	findDefinitionElsewhere(worktreeId: string, request: DefinitionRequest): Promise<DefinitionAnswer>;
}

export interface EditorJumpsDependencies {
	getState: () => AppState;
	openFile: (worktreeId: string, path: string, at: { line: number; column: number }, jump: FileJump) => void;
	searchWorktreeText: (worktreeId: string, query: string, wholeWord: boolean) => Promise<WorktreeTextSearchResult>;
	openSearchFiles: (start: SearchFilesStart) => void;
}

export function createEditorJumps({ getState, openFile, searchWorktreeText, openSearchFiles }: EditorJumpsDependencies): EditorJumps {
	const lists = new Map<string, JumpPlace[]>();
	const jumped = (worktreeId: string, place: JumpPlace) => lists.set(worktreeId, withJump(lists.get(worktreeId) ?? [], place));

	/** Whether the file a lookup started in still shows, with no dialog over it, so a late answer acts only where it was asked. */
	const stillThere = (worktreeId: string, path: string) => {
		const state = getState();
		const shown = shownDoc(state, worktreeId);
		return state.dialog === null && state.selection?.worktree === worktreeId && state.tab === "workspace" && shown?.kind === "file" && shown.view.path === path;
	};

	return {
		jumped,
		opened(worktreeId, jump) {
			if (jump?.kind === "from") jumped(worktreeId, jump.place);
			else if (jump?.kind === "back") lists.get(worktreeId)?.pop();
		},
		goBack(worktreeId, shownPath) {
			const list = lists.get(worktreeId) ?? [];
			const place = list.at(-1);
			if (place === undefined) return { kind: "none" };
			if (place.path === shownPath) {
				list.pop();
				return { kind: "here", place };
			}
			// Taken once the file opens: a question about unsaved edits answered Keep leaves it.
			openFile(worktreeId, place.path, { line: place.line, column: place.column }, { kind: "back" });
			return { kind: "opening" };
		},
		async findDefinitionElsewhere(worktreeId, { name, language, from, asked = from }) {
			const result = await searchWorktreeText(worktreeId, name, true);
			if (!stillThere(worktreeId, from.path)) return { kind: "shown" };
			// Stopped by a newer search, as a second F12: that one answers.
			if (result.outcome === "stopped") return { kind: "shown" };
			if (result.outcome !== "found") return { kind: "said", message: result.message };
			const step = definitionStep(language, name, result, asked);
			if (step.kind === "none") return { kind: "said", message: step.message };
			if (step.kind === "open") openFile(worktreeId, step.match.path, { line: step.match.line, column: step.match.column }, { kind: "from", place: from });
			else openSearchFiles({ query: name, wholeWord: true, from, preset: { matches: step.matches, about: step.about } });
			return { kind: "shown" };
		},
	};
}
