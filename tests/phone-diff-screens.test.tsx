import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type DiffLine, type DiffSection, type FileChange, MAX_DIFF_LINES } from "../src/shared/file-changes";
import type { PhoneEngine } from "../src/shared/phone/methods";
import { createMockEngine } from "../src/mainview/engine/mock";
import { OPEN_AT_A_TIME, TOO_MANY_LINES } from "../src/phone/diff-fold";
import { DiffPane } from "../src/phone/screens/DiffPane";
import { DiffScreen } from "../src/phone/screens/DiffScreen";

/**
 * The diff screen and its pane as they first draw, in Bun, so the functions
 * the browser tests run in Chrome are measured too (see docs/architecture.md,
 * "Test coverage for Fallow"). What a tap does is in phone-diff-browser.test.ts.
 */

const ignore = () => {};
const file = (path: string): FileChange => ({ area: "unstaged", kind: "modified", path, previousPath: null, added: 1, removed: 1, version: "" });
const context = (at: number): DiffLine => ({ kind: "context", text: `line ${at}`, oldLine: at, newLine: at });
/** A 20-line file whose line 10 changed. */
const section: DiffSection = {
	header: [],
	hunks: [{
		header: "@@ -7,7 +7,7 @@",
		lines: [
			context(7), context(8), context(9),
			{ kind: "removed", text: "old 10", oldLine: 10, newLine: null }, { kind: "added", text: "line 10", oldLine: null, newLine: 10 },
			context(11), context(12), context(13),
		],
	}],
};
const lines = Array.from({ length: 20 }, (_, at) => `line ${at + 1}`);
const pane = (props: Partial<Parameters<typeof DiffPane>[0]> = {}) =>
	renderToStaticMarkup(<DiffPane path="a.ts" sections={[section]} foldable unchanged={{ lines: null, opened: {}, reading: null, problem: null, open: ignore }} {...props} />);

describe("the diff pane as it first draws", () => {
	test("a row stands for the lines before the hunk and for the rest of the file", () => {
		const markup = pane();
		expect(markup.match(/data-gap="\d"/g)).toEqual(['data-gap="0"', 'data-gap="1"']);
		expect(markup).toContain("Show the rest of the file");
		expect(markup).not.toContain("line 6");
	});

	test("an opened gap shows the file's own lines in place of its row", () => {
		const markup = pane({ unchanged: { lines, opened: { 0: 6 }, reading: null, problem: null, open: ignore } });
		expect(markup).toContain("line 1<");
		expect(markup).toContain("line 6<");
		expect(markup).not.toContain("line 14<");
		expect(markup.match(/data-gap="\d"/g)).toEqual(['data-gap="1"']);
	});

	test("a gap opened in part says how many lines are left, and with no room every row is off and says why", () => {
		const late: DiffSection = { header: [], hunks: [{ header: "@@ -5997,7 +5997,7 @@", lines: [context(5997), context(5998), context(5999), context(6000), context(6001), context(6002), context(6003)] }] };
		const long = Array.from({ length: 6010 }, (_, at) => `line ${at + 1}`);
		const rows = (opened: number) => pane({ sections: [late], unchanged: { lines: long, opened: { 0: opened }, reading: null, problem: null, open: ignore } })
			.match(/<button[^>]*class="diff-gap"[^>]*>.*?<\/button>/g)!
			.map(row => [row.replace(/<[^>]*>/g, ""), row.includes('disabled=""')]);
		expect(rows(OPEN_AT_A_TIME)).toEqual([[`Show ${5996 - OPEN_AT_A_TIME} more unchanged lines`, false], ["Show 7 unchanged lines", false]]);
		expect(rows(MAX_DIFF_LINES - late.hunks[0]!.lines.length)).toEqual([[TOO_MANY_LINES, true], [TOO_MANY_LINES, true]]);
	});

	test("a diff that cannot be unfolded has no rows", () => {
		expect(pane({ foldable: false })).not.toContain("data-gap");
	});
});

describe("the diff screen as it first draws", () => {
	test("the path, where the file is in the list, and that the diff is being read", () => {
		const markup = renderToStaticMarkup(
			<DiffScreen engine={createMockEngine() as unknown as PhoneEngine} request={{ repository: "/r", worktree: "/w", compare: "uncommitted" }} target={file("a.ts")} listed={[file("a.ts"), file("b.ts")]} onBack={ignore} onStep={ignore} onGone={ignore} status="connected" reloadTick={0} />,
		);
		expect(markup).toContain('data-screen="diff"');
		expect(markup).toContain("a.ts");
		expect(markup).toContain("diff-position");
		expect(markup).toContain("Reading diff…");
	});
});
