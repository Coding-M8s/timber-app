import { describe, expect, test } from "bun:test";
import { chopsPanelRow, listFailure, panelChops } from "../src/mainview/chops-panel-format";
import type { ListedChop } from "../src/shared/chops";

const chop = (more: Partial<ListedChop> = {}): ListedChop => ({ name: "test", kind: "command", text: "bun test", description: "", agent: null, source: "repository-file", sound: null, ...more }) as ListedChop;

describe("panelChops", () => {
	const offered = { repository: "/work/app", list: null };

	test("with no worktree selected, the chops last read stay listed", () => {
		expect(panelChops(offered, null)).toBe(offered);
		expect(panelChops(undefined, null)).toBeUndefined();
	});

	test("with one selected, only its repository's are listed", () => {
		expect(panelChops(offered, "/work/app")).toBe(offered);
		expect(panelChops(offered, "/work/other")).toBeNull();
		expect(panelChops(undefined, "/work/app")).toBeNull();
	});
});

describe("listFailure", () => {
	test("is the message of a list that was not listed, else null", () => {
		expect(listFailure(null)).toBeNull();
		expect(listFailure({ outcome: "failed", message: "Cannot read." })).toBe("Cannot read.");
		expect(listFailure({ outcome: "not-listed", message: "Gone." })).toBe("Gone.");
		expect(listFailure({ outcome: "listed" } as never)).toBeNull();
	});
});

describe("chopsPanelRow", () => {
	test("a chop with no sound has no sound words", () => {
		expect(chopsPanelRow({ chop: chop(), favorite: false }, "run", true)).toMatchObject({ source: ".timber", sound: null, soundTitle: null, word: "Run", favorite: false });
	});

	test("a chop with a sound names it, and says when chop sounds are off", () => {
		const loud = chop({ sound: { kind: "system" } as never });
		expect(chopsPanelRow({ chop: loud, favorite: true }, "copy", true)).toMatchObject({ sound: "System sound", soundTitle: "Plays System sound when it starts", word: "Copy", favorite: true });
		expect(chopsPanelRow({ chop: loud, favorite: true }, "send", false).soundTitle).toBe("Sound: System sound. Chop sounds are off in Settings, Chops.");
	});
});
