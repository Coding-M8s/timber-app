import { baseName } from "./base-name";
import type { BranchSuggestion, SavedBase } from "./model";

/**
 * What the base fields of Rebase, Set base, Set up with Timber, and Start
 * from offer, hold, and pass as the base. Pure. The command itself is built by
 * `rebaseResultArguments` in ./timber-rebase.ts and its kin.
 */

/** What was typed as the base: the spaces around it are left off, and nothing at all means the saved base. */
export function ontoFromText(text: string): string | null {
	const onto = text.trim();
	return onto === "" ? null : onto;
}

/**
 * A branch a base field offers: `selector` in the form Timber takes for
 * `--base`, and `name` as the list shows it. Timber reads a plain name as a
 * branch on a remote, so a local branch is given by its full ref,
 * `refs/heads/<name>`, and shown by its name (`baseName`), marked local. A
 * remote-tracking branch is both given and shown as `<remote>/<branch>`,
 * which Timber fetches before it rebases.
 */
export interface BaseSuggestion extends BranchSuggestion {
	name: string;
}

/**
 * What a base field holds: the text it shows, and `local`, the full ref of
 * the local branch that was picked or filled in, or null when the text is
 * what Timber gets. Any edit to the text drops `local`, so what a typed
 * `main` means is up to whoever reads it: the remote branch for Rebase and
 * Set base, as Timber reads it there, and the local one for Start from
 * (`readBaseText` in ./base-ref.ts, and Timber's arena).
 */
export interface BaseEntry {
	text: string;
	local: string | null;
}

/** A field holding what was typed. */
export const typedBase = (text: string): BaseEntry => ({ text, local: null });

/** The empty field. */
export const NO_BASE: BaseEntry = typedBase("");

/** What Timber gets as the base: the picked local branch's full ref, else the typed text, or null for nothing typed. */
export function baseArgument(entry: BaseEntry): string | null {
	return entry.local ?? ontoFromText(entry.text);
}

/** The field once a listed branch is picked: a local one by its name with its full ref held, a remote one as its text. */
export function pickedBase(branch: BaseSuggestion): BaseEntry {
	return branch.kind === "local" ? { text: branch.name, local: branch.selector } : typedBase(branch.selector);
}

/**
 * The branches to offer as a base (see `BaseSuggestion`). `remotes` is the
 * repository's remote names, for telling when a local branch's name could be
 * read as a remote one and is shown by its full ref.
 */
export function rebaseBases(branches: readonly BranchSuggestion[], remotes?: readonly string[]): BaseSuggestion[] {
	return branches.map(branch => {
		if (branch.kind === "remote") return { ...branch, name: branch.selector };
		const selector = `refs/heads/${branch.selector}`;
		return { ...branch, selector, name: baseName(selector, remotes) };
	});
}

const REMOTE_REF = "refs/remotes/";

/**
 * A saved base ref in the form Timber takes for `--base`: a remote-tracking
 * ref `refs/remotes/<remote>/<branch>` as `<remote>/<branch>`, and anything
 * else, a local branch's full ref included, as it is.
 */
function savedBaseSelector(ref: string): string {
	return ref.startsWith(REMOTE_REF) && ref.length > REMOTE_REF.length ? ref.slice(REMOTE_REF.length) : ref;
}

/**
 * What a base field starts as: the saved base, or nothing. Only a base
 * Timber reported as assigned or as a commit is ever filled in: a local
 * branch by its name with its full ref held (as `pickedBase` does), a remote
 * one as `<remote>/<branch>`, a commit by its full hash, since Timber refuses
 * an abbreviated one. No saved base, unusable metadata, and a Timber that
 * does not report bases all leave the field empty.
 */
export function initialOnto(base: SavedBase | null, remotes?: readonly string[]): BaseEntry {
	if (base?.kind === "commit") return typedBase(base.commit);
	if (base?.kind !== "assigned") return NO_BASE;
	const selector = savedBaseSelector(base.ref);
	return base.ref.startsWith("refs/heads/") ? { text: baseName(base.ref, remotes), local: base.ref } : typedBase(selector);
}

/** The saved base in the form Timber takes, as the base lists give it, or empty when there is none to fill in. */
export function savedBaseArgument(base: SavedBase | null): string {
	return baseArgument(initialOnto(base)) ?? "";
}
