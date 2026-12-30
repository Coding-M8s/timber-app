import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { pressPlan } from "../src/phone/plan-send";
import { MergeAdded, MergeLine, MergeTick } from "../src/mainview/components/MergeControls";
import { MERGE_TEXT, type MergeCard, whyNoMerging } from "../src/shared/crew-merge";

/* What the plan card and a worker's card say of merging when ready (issue 1554), the same on the desktop and the phone. */

const nothing = () => {};
const tick = (change: Partial<Parameters<typeof MergeTick>[0]> = {}) =>
	renderToStaticMarkup(<MergeTick checked={false} disabled={false} unavailable={undefined} noteClass="note" onChange={nothing} {...change} />);
const card: MergeCard = { worker: "GH-12", worktree: "/w", words: MERGE_TEXT.next, needsYou: false, held: false, merged: false };
const line = (change: Partial<MergeCard> = {}) =>
	renderToStaticMarkup(<MergeLine card={{ ...card, ...change }} name="GH-12-port" disabled={false} noteClass="note" commandClass="command" onHold={nothing} />);

describe("the plan's tick", () => {
	test("is off at first and says in plain words what it does", () => {
		expect(tick()).toContain(MERGE_TEXT.tick);
		expect(tick()).toContain("No agent can turn it on.");
		expect(tick()).not.toContain("checked");
		expect(tick({ checked: true })).toContain("checked");
	});

	test("is not offered where the app cannot merge, which the card says", () => {
		const why = whyNoMerging("bitbucket")!;
		expect(tick({ unavailable: why })).toContain(why);
		expect(tick({ unavailable: why })).not.toContain("checkbox");
		// One that is on can still be turned off.
		expect(tick({ unavailable: why, checked: true })).toContain("checkbox");
		expect(whyNoMerging("github")).toBeNull();
	});
});

describe("a worker's line", () => {
	test("says where it stands, with Do not merge this one", () => {
		expect(line()).toContain(MERGE_TEXT.next);
		expect(line()).toContain(`aria-label="${MERGE_TEXT.hold}: GH-12-port"`);
		expect(line({ held: true, words: MERGE_TEXT.held })).toContain("checked");
	});

	test("shows the command, and offers nothing on a merged one", () => {
		expect(line({ command: "gh pr merge x" })).toContain('<code class="command">gh pr merge x</code>');
		expect(line({ merged: true, words: MERGE_TEXT.merged })).not.toContain("checkbox");
	});
});

test("adding a running worker to a plan that merges says so, with the tick to keep it back", () => {
	const one = renderToStaticMarkup(<MergeAdded held={false} noteClass="note" onHold={nothing} />);
	expect(one).toContain(MERGE_TEXT.added);
	expect(one).toContain(MERGE_TEXT.hold);
	expect(renderToStaticMarkup(<MergeAdded many held noteClass="note" onHold={nothing} />)).toContain(MERGE_TEXT.addedMany);
});

test("a press on the phone says what went wrong and reads the plan again", async () => {
	const seen: (string | null)[] = [];
	const board = { tell: (message: string | null) => void seen.push(message), rereadPlan: async () => void seen.push("read") };
	await pressPlan(board, async () => ({ outcome: "done" }));
	await pressPlan(board, async () => ({ outcome: "refused", message: "No." }));
	expect(seen).toEqual([null, "read", null, "No.", "read"]);
});
