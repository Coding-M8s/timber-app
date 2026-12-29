// The landing engine's shared shapes (issue 1537): what lands finished branches as one tested stack. Pure.

/** One conflicted file, as a merge is handed it. null: there is no file on that side. */
export interface MergeInput {
	path: string;
	base: string | null;
	ours: string | null;
	theirs: string | null;
}

/** The merged file (null: it is removed) and the rules that decided it, or why the merge would not decide. */
export type MergeAnswer = { ok: true; text: string | null; rules: string[] } | { ok: false; reason: string };

/** A merge of one file. It is pure, and refuses instead of throwing. */
export type MergeFile = (input: MergeInput) => MergeAnswer;
