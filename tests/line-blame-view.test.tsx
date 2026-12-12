import { describe, expect, test } from "bun:test";
import { Text } from "@codemirror/state";
import { renderToStaticMarkup } from "react-dom/server";
import { type LineAnswer, LineBlame, LineBlameView, answerFor, askAfterPause } from "../src/mainview/components/LineBlame";
import { createMockEngine } from "../src/mainview/engine/mock";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";
import type { LineBlameResult } from "../src/shared/line-blame";

/** Who last changed the cursor's line, as the status line draws it and keeps it, without a window (issue 856). */

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-12T12:00:00Z");
const HASH = "1cfe712a9b3c4d5e6f708192a3b4c5d6e7f80912";
const committed: LineBlameResult = { outcome: "committed", commit: { hash: HASH, author: "Rafal", at: NOW - 22 * DAY, subject: "Fix <it>" } };
const draw = (result: LineBlameResult | null) => renderToStaticMarkup(<LineBlameView answer={result && { result, now: NOW }} onCopy={() => {}} />);
const EMPTY = `<span class="text-editor-blame"></span>`;

describe("what the status line draws", () => {
	test("a commit is a button with its details on hover, and the hash apart from the subject", () => {
		const markup = draw(committed);
		expect(markup).toContain(`title="${HASH}\nRafal\n`);
		expect(markup).toContain(`<span class="text-editor-blame-summary">Rafal, 3 weeks ago: Fix &lt;it&gt;</span> <span>(1cfe712)</span>`);
	});

	test("a line no commit holds says so, and anything else keeps an empty place", () => {
		expect(draw({ outcome: "uncommitted" })).toBe(`<span class="text-editor-blame">Not committed yet</span>`);
		for (const result of [null, { outcome: "stopped" }, { outcome: "unknown", message: "Git failed." }] as const) expect(draw(result)).toBe(EMPTY);
	});

	test("is empty until the first answer", () => {
		const store = createAppStore(createMockEngine(), () => () => {});
		const markup = renderToStaticMarkup(<StoreProvider store={store}><LineBlame fileId="doc-1" doc={Text.of(["a"])} line={1} head={null} say={() => {}} /></StoreProvider>);
		expect(markup).toBe(EMPTY);
	});
});

describe("which answer counts", () => {
	test("only one for the same text, line, and commit", () => {
		const doc = Text.of(["a", "b"]);
		const answer: LineAnswer = { doc, line: 1, head: "c1", result: committed, now: NOW };
		expect(answerFor(answer, { doc, line: 1, head: "c1" })).toBe(answer);
		expect(answerFor(answer, { doc, line: 2, head: "c1" })).toBeNull();
		expect(answerFor(answer, { doc, line: 1, head: "c2" })).toBeNull();
		expect(answerFor(answer, { doc: Text.of(["a", "c"]), line: 1, head: "c1" })).toBeNull();
		expect(answerFor(null, { doc, line: 1, head: "c1" })).toBeNull();
	});

	test("asks once the pause is over, never when stopped before, and drops an answer that comes after a stop", async () => {
		const answers: LineBlameResult[] = [];
		let asked = 0;
		const held = Promise.withResolvers<LineBlameResult>();
		const ask = (answer: Promise<LineBlameResult>) => askAfterPause(() => (asked++, answer), result => answers.push(result), 5);
		ask(Promise.resolve(committed))();
		await Bun.sleep(20);
		expect(asked).toBe(0);
		const stop = ask(held.promise);
		ask(Promise.resolve({ outcome: "uncommitted" }));
		await Bun.sleep(30);
		expect(asked).toBe(2);
		stop();
		held.resolve(committed);
		await Bun.sleep(5);
		expect(answers).toEqual([{ outcome: "uncommitted" }]);
	});
});
