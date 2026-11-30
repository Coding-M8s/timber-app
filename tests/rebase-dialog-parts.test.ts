import { describe, expect, test } from "bun:test";
import { rebaseFailureWords } from "../src/mainview/components/rebase-dialog-parts";
import { REBASE_FAILED_NOTE, REBASE_FAILED_TITLE, REBASE_NOT_RUN_TITLE, REBASE_REFUSED_NOTE, REBASE_REFUSED_TITLE } from "../src/mainview/rebase-format";

describe("the words above a rebase's failure", () => {
	test("a refusal says nothing was changed", () => {
		expect(rebaseFailureWords("refused")).toEqual({ title: REBASE_REFUSED_TITLE, note: REBASE_REFUSED_NOTE });
	});

	test("a failure says what to look at", () => {
		expect(rebaseFailureWords("failed")).toEqual({ title: REBASE_FAILED_TITLE, note: REBASE_FAILED_NOTE });
	});

	test("a rebase that did not run has no note", () => {
		expect(rebaseFailureWords("not-run")).toEqual({ title: REBASE_NOT_RUN_TITLE, note: null });
	});

	test("before any failure the title is the failed one, with no note", () => {
		expect(rebaseFailureWords(null)).toEqual({ title: REBASE_FAILED_TITLE, note: null });
	});
});
