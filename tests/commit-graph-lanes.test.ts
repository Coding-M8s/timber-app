import { describe, expect, test } from "bun:test";
import type { CommitRef, CommitSummary } from "../src/shared/commit-history";
import { NO_LANES, type RefColor, layOutPage } from "../src/mainview/commit-graph-lanes";

const commit = (hash: string, parents: string[], refs: CommitRef[] = []): CommitSummary => ({ hash, parents, author: "Ada", at: 0, subject: hash, refs });
/** Every commit keeps the lane's color, and a lane that starts is "other". */
const plain: RefColor = () => null;
/** HEAD's commit makes its lane "head". */
const headColor: RefColor = commit => (commit.refs.some(ref => ref.kind === "head") ? "head" : null);

describe("the graph's lanes (issue 836)", () => {
	test("a straight history is one lane, joined from row to row", () => {
		const { rows, lanes } = layOutPage(NO_LANES, [commit("c", ["b"]), commit("b", ["a"]), commit("a", [])], plain);
		expect(rows.map(row => row.lane)).toEqual([0, 0, 0]);
		expect(rows[0]).toMatchObject({ into: [], out: [{ from: 0, to: 0 }], through: [], width: 1 });
		expect(rows[1]).toMatchObject({ into: [{ from: 0, to: 0 }], out: [{ from: 0, to: 0 }] });
		// The root commit ends its lane, and none is left open.
		expect(rows[2]).toMatchObject({ into: [{ from: 0, to: 0 }], out: [] });
		expect(lanes.open).toEqual([]);
	});

	test("a merge opens a lane for its second parent, which comes back where that parent is", () => {
		// m merges f into b; f's parent is a, as is b's.
		const { rows } = layOutPage(NO_LANES, [commit("m", ["b", "f"]), commit("f", ["a"]), commit("b", ["a"]), commit("a", [])], plain);
		expect(rows[0]).toMatchObject({ lane: 0, out: [{ from: 0, to: 0 }, { from: 0, to: 1, color: "other" }], width: 2 });
		expect(rows[1]).toMatchObject({ lane: 1, into: [{ from: 1, to: 1 }], through: [{ from: 0, to: 0 }] });
		expect(rows[2]).toMatchObject({ lane: 0, through: [{ from: 1, to: 1 }] });
		// Both lanes wait for a: they meet on its row.
		expect(rows[3]).toMatchObject({ lane: 0, into: [{ from: 0, to: 0 }, { from: 1, to: 0 }], out: [], width: 2 });
	});

	test("two branches from one commit start lanes of their own and join it", () => {
		const { rows } = layOutPage(NO_LANES, [commit("x", ["a"]), commit("y", ["a"]), commit("a", [])], plain);
		expect(rows.map(row => row.lane)).toEqual([0, 1, 0]);
		expect(rows[1]!.through).toEqual([{ from: 0, to: 0, color: "other" }]);
		expect(rows[2]!.into.map(line => line.from)).toEqual([0, 1]);
	});

	test("a merge whose second parent a lane already waits for draws its line to that lane", () => {
		// y's lane waits for a, which m also merges.
		const { rows } = layOutPage(NO_LANES, [commit("y", ["a"]), commit("m", ["b", "a"]), commit("b", ["a"]), commit("a", [])], plain);
		expect(rows[1]).toMatchObject({ lane: 1, out: [{ from: 1, to: 1 }, { from: 1, to: 0 }] });
	});

	test("the next page goes on from the lanes the page before left open", () => {
		const all = [commit("m", ["b", "f"]), commit("f", ["a"]), commit("b", ["a"]), commit("a", [])];
		const whole = layOutPage(NO_LANES, all, plain).rows;
		const first = layOutPage(NO_LANES, all.slice(0, 2), plain);
		const second = layOutPage(first.lanes, all.slice(2), plain);
		expect([...first.rows, ...second.rows]).toEqual(whole);
	});

	test("a parent Git printed before its child opens no lane that would never end", () => {
		// Clock skew: a is printed before b, whose parent it is.
		const { rows, lanes } = layOutPage(NO_LANES, [commit("a", []), commit("b", ["a"])], plain);
		expect(rows[1]).toMatchObject({ lane: 0, out: [] });
		expect(lanes.open).toEqual([]);
	});

	test("a ref's color carries down its lane until another ref changes it", () => {
		const { rows } = layOutPage(NO_LANES, [commit("c", ["b"], [{ kind: "head" }]), commit("b", ["a"]), commit("a", [])], headColor);
		expect(rows.map(row => row.color)).toEqual(["head", "head", "head"]);
		expect(rows[2]!.into[0]!.color).toBe("head");
	});
});
