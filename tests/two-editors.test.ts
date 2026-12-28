import { describe, expect, test } from "bun:test";
import { EditorState, Text, type TransactionSpec } from "@codemirror/state";
import { history, undoDepth } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { type DraftLink, createCommitter, followDraft } from "../src/mainview/components/text-editor-core";
import { createFileEditMemory } from "../src/mainview/text-editor-format";

/** A file open in its tab and in its diff at once (issue 1213): two editors, one draft. */

/** An editor of the file, as much of it as following the draft uses, over a store that holds `draft`. */
function editorOf(text: string, files: Record<string, { draft: string | null }>) {
	const link = { store: { getState: () => ({ files }), changeDraft: (id: string, draft: string) => void (files[id] = { draft }) }, fileId: "f", latest: { current: { baseText: Text.of(["base"]), editable: true } } } as unknown as DraftLink;
	const committer = createCommitter(link, createFileEditMemory("a.ts"));
	const editor = {
		state: EditorState.create({ doc: text, extensions: history() }),
		dispatch(spec: TransactionSpec) {
			this.state = this.state.update(spec).state;
		},
	};
	committer.settle(editor.state.doc);
	return { editor, view: editor as unknown as EditorView, committer, link };
}

describe("an editor beside another of the same file", () => {
	test("takes the draft the other gave the store, in place, and undo here does not take it back", () => {
		const files = { f: { draft: "one\ntwo!\n" } };
		const { editor, view, committer, link } = editorOf("one\ntwo\n", files);
		editor.state = editor.state.update({ selection: { anchor: 2 } }).state;
		followDraft(view, link, committer);
		expect(editor.state.doc.toString()).toBe("one\ntwo!\n");
		expect(editor.state.selection.main.head).toBe(2);
		expect(undoDepth(editor.state)).toBe(0);
	});

	test("keeps what was typed in it since it last gave the store its text", () => {
		const files: Record<string, { draft: string | null }> = { f: { draft: "theirs\n" } };
		const { editor, view, committer, link } = editorOf("one\n", files);
		editor.dispatch({ changes: { from: 0, insert: "mine " } });
		followDraft(view, link, committer);
		expect(editor.state.doc.toString()).toBe("mine one\n");
		committer.commit(view);
		expect(files.f!.draft).toBe("mine one\n");
	});

	test("changes nothing when the store holds its text already, no draft, or no such file", () => {
		for (const files of [{ f: { draft: "one\n" } }, { f: { draft: null } }, {}] as Record<string, { draft: string | null }>[]) {
			const { editor, view, committer, link } = editorOf("one\n", files);
			const before = editor.state;
			followDraft(view, link, committer);
			expect(editor.state).toBe(before);
		}
	});
});
