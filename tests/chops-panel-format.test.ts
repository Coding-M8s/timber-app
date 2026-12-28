import { describe, expect, test } from "bun:test";
import { chopListed, describeChopFrom, describeChopSound, describeNoMatch, listFailure, newNamedChopLabel, onlyKindLabel, panelChops, rowAfterArrow, searchFooterReason, searchPlaceholder } from "../src/mainview/chops-panel-format";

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

describe("the search box's words", () => {
	test("say how many chops there are, and how many of a kind its button shows", () => {
		expect(searchPlaceholder(12)).toBe("Search 12 chops");
		expect(onlyKindLabel("command", 9)).toBe("Only commands (9)");
		expect(onlyKindLabel("prompt", 1)).toBe("Only prompts (1)");
	});

	test("say what did not match", () => {
		expect(describeNoMatch(null)).toBe("No chop matches");
		expect(describeNoMatch("command")).toBe("No command matches");
		expect(describeNoMatch("prompt")).toBe("No prompt matches");
		expect(newNamedChopLabel(" lint ")).toBe("New chop “lint”");
	});

	test("say why the picked result cannot run, and nothing when it can", () => {
		const rows = [{ chop: { name: "A" }, blocked: null }, { chop: { name: "B" }, blocked: "Select a worktree first." }];
		expect(searchFooterReason(rows, "A")).toBeNull();
		expect(searchFooterReason(rows, "B")).toBe("Select a worktree first.");
		expect(searchFooterReason([], null)).toBeNull();
	});

	test("a chop shows when it is of the kind chosen and matches the text typed", () => {
		const chop = { name: "Test", kind: "command" as const, text: "bun test", description: "" };
		expect(chopListed(chop, { kind: null, query: "" })).toBe(true);
		expect(chopListed(chop, { kind: "command", query: "BUN" })).toBe(true);
		expect(chopListed(chop, { kind: "prompt", query: "" })).toBe(false);
		expect(chopListed(chop, { kind: null, query: "deploy" })).toBe(false);
	});
});

describe("the card's words", () => {
	test("each source says whose the chop is and for where", () => {
		expect(describeChopFrom("repository-file", "acme-shop")).toBe("Shared in .timber/chops.json");
		expect(describeChopFrom("personal-repository", "acme-shop")).toBe("Yours, for acme-shop");
		expect(describeChopFrom("personal-every", "acme-shop")).toBe("Yours, for every repository");
	});

	test("a sound is its name, and says when chop sounds are off", () => {
		expect(describeChopSound("Ping", true)).toBe("Ping");
		expect(describeChopSound("Ping", false)).toBe("Ping. Chop sounds are off in Settings, Chops.");
	});
});

describe("rowAfterArrow", () => {
	test("the arrows go one row, Home and End to the ends, and nothing goes past them", () => {
		expect(rowAfterArrow("ArrowDown", 0, 3)).toBe(1);
		expect(rowAfterArrow("ArrowUp", 2, 3)).toBe(1);
		expect(rowAfterArrow("Home", 2, 3)).toBe(0);
		expect(rowAfterArrow("End", 0, 3)).toBe(2);
		expect(rowAfterArrow("ArrowDown", 2, 3)).toBeNull();
		expect(rowAfterArrow("ArrowUp", 0, 3)).toBeNull();
		expect(rowAfterArrow("Enter", 1, 3)).toBeNull();
	});
});
