import { describe, expect, test } from "bun:test";
import { openIssuesRecord } from "../src/shared/issue-search";

describe("openIssuesRecord", () => {
	const unsupported = "No such command here.";

	test("opens a version 1 record", () => {
		const record = { schemaVersion: 1, query: "search" };
		expect(openIssuesRecord(JSON.stringify(record), "", 0, unsupported)).toEqual({ ok: true, record });
	});

	test("says a Timber without the command is unsupported, in the words given", () => {
		expect(openIssuesRecord("", "error: unknown command '__app-issues'\n", 1, unsupported)).toEqual({ ok: false, unsupported: true, message: unsupported });
	});

	test("explains a crash in Timber's own words", () => {
		expect(openIssuesRecord("", "error: boom\n", 2, unsupported)).toEqual({ ok: false, unsupported: false, message: "timber __app-issues exited with code 2: boom" });
	});

	test("says output it cannot read is not a record", () => {
		expect(openIssuesRecord("not json", "", 0, unsupported)).toEqual({
			ok: false,
			unsupported: false,
			message: "timber __app-issues did not answer with a record this app can read: the output is not valid JSON.",
		});
	});

	test("passes on the message for a schema version this app does not read", () => {
		const opened = openIssuesRecord(JSON.stringify({ schemaVersion: 2 }), "", 0, unsupported);
		expect(opened.ok).toBe(false);
		expect(!opened.ok && opened.unsupported).toBe(false);
		expect(!opened.ok && opened.message).toContain("schema version 2");
	});
});
