import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { TimberStatus } from "../src/shared/model";
import {
	BRANCH_DELETE_TIMBER_VERSION, describeBranchDeleteApply, branchDeletePreviewArguments, readBranchDelete, readBranchDeletePreview, whyNoBranchDelete,
} from "../src/shared/timber-branch-delete";
import { type TimberRun, readTimberResult } from "../src/shared/timber-result";

/**
 * Reading `timber __app-branch-delete` (issue 1614). The fixtures were
 * recorded from Timber's main branch, built as 0.5.11, with the repository
 * moved to /work/sample.
 */

const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-branch-delete", name), "utf8");
const changed = (name: string, change: (record: Record<string, any>) => void) => {
	const record = JSON.parse(fixture(name));
	change(record);
	return JSON.stringify(record);
};
const ASKED = { repository: "/work/sample", branch: "spike" };

describe("the preview", () => {
	test("keeps the review, and takes the branch after `--`", () => {
		expect(branchDeletePreviewArguments("-x")).toEqual(["__app-branch-delete", "preview", "--keep-review", "--", "-x"]);
		expect(describeBranchDeleteApply("spike")).toBe("timber __app-branch-delete apply --approval-file <approved preview> --result-file <temporary file> -- spike");
	});

	test("names the last commit and every commit that would be lost", () => {
		const reading = readBranchDeletePreview(fixture("preview-lost.json"), ASKED);
		expect(reading).toMatchObject({
			ok: true,
			preview: { branch: "spike", subject: "more of the idea", preservation: "none", lostCount: 2, reason: "Its work is not in main. It has no remote upstream branch." },
		});
		if (!reading.ok) return;
		expect(reading.preview.lost.map(entry => entry.subject)).toEqual(["more of the idea", "try an idea"]);
		expect(reading.preview.commit).toBe(reading.preview.lost[0]!.commit);
	});

	test("says where the commits are kept when none would be lost", () => {
		const reading = readBranchDeletePreview(fixture("preview-kept.json"), { ...ASKED, branch: "merged" });
		expect(reading).toMatchObject({ ok: true, preview: { preservation: "integrated", keptIn: "main", lost: [], lostCount: 0, reason: null } });
	});

	test("counts the commits Timber did not list", () => {
		const reading = readBranchDeletePreview(changed("preview-lost.json", record => { record.unpreservedCount = 250; }), ASKED);
		expect(reading).toMatchObject({ ok: true, preview: { lostCount: 250 } });
	});

	test.each([
		["another branch", (record: any) => { record.branch.name = "other"; }],
		["another repository", (record: any) => { record.repository.primaryWorktreeRoot = "/work/other"; }],
		["a review that may be deleted", (record: any) => { record.review = { remote: "origin", ref: "refs/timber/reviews/spike", when: "merged-author" }; }],
		["a review not kept", (record: any) => { record.options = {}; }],
		["a base that was not asked for", (record: any) => { record.options.base = "other"; }],
		["lost commits it calls kept", (record: any) => { record.preservation = "integrated"; record.confirmationRequired = false; }],
		["lost commits it does not ask about", (record: any) => { record.confirmationRequired = false; }],
		["fewer commits counted than listed", (record: any) => { record.unpreservedCount = 1; }],
		["no snapshot", (record: any) => { delete record.snapshot; }],
		["a commit that is not one", (record: any) => { record.branch.commit = "abc"; }],
	])("is not used when it is for %s", (_, change) => {
		expect(readBranchDeletePreview(changed("preview-lost.json", change), ASKED)).toMatchObject({ ok: false });
	});

	test("is not used in another schema version", () => {
		const reading = readBranchDeletePreview(changed("preview-lost.json", record => { record.schemaVersion = 2; }), ASKED);
		expect(reading).toMatchObject({ ok: false, message: expect.stringContaining("reads version 1 only") });
	});
});

describe("the delete's result", () => {
	const run = (text: string | null, exitCode: number): TimberRun => ({ command: "timber __app-branch-delete apply", result: readTimberResult("branch-delete", text, exitCode), output: { text: "", truncated: false } });

	test("is deleted when Timber says so", () => {
		expect(readBranchDelete(run(fixture("result-deleted.json"), 0))).toEqual({ outcome: "deleted" });
	});

	test("shows why Timber refused", () => {
		expect(readBranchDelete(run(fixture("result-changed.json"), 1))).toMatchObject({
			outcome: "failed", ran: true, failure: { diagnostic: "Branch, its commits, settings or repository changed. Review the updated preview before deleting." },
		});
		expect(readBranchDelete(run(fixture("result-changed.json"), 1))).not.toHaveProperty("gone");
	});

	test("says how to bring back a branch that is gone though the run failed", () => {
		const text = changed("result-deleted.json", record => {
			record.outcome = "failed";
			record.exitCode = 1;
			record.diagnostic = "Could not delete the review ref.";
		});
		const result = readBranchDelete(run(text, 1));
		expect(result).toMatchObject({ outcome: "failed", gone: { restore: expect.stringContaining("git branch -- 'spike' ") } });
	});

	test("is unknown with no result file", () => {
		expect(readBranchDelete(run(null, 1))).toMatchObject({ outcome: "failed", ran: true, failure: { diagnostic: expect.stringContaining("what it did is unknown") } });
	});
});

describe("the Timber it needs", () => {
	const ready = (version: string): TimberStatus => ({ state: "ready", source: "path", path: "/bin/timber", version });

	test("is the first release with the command", () => {
		expect(whyNoBranchDelete(ready(BRANCH_DELETE_TIMBER_VERSION))).toBeNull();
		expect(whyNoBranchDelete(ready("0.6.0"))).toBeNull();
		expect(whyNoBranchDelete(ready("0.5.10"))).toBe("Needs Timber 0.5.11 or newer. This one is 0.5.10.");
	});

	test("is said too when there is no Timber, or none yet", () => {
		expect(whyNoBranchDelete(null)).toBe("Needs Timber 0.5.11 or newer. The app is still looking for Timber.");
		expect(whyNoBranchDelete({ state: "not-found", source: "path", path: null })).toBe("Needs Timber 0.5.11 or newer. Timber was not found.");
		expect(whyNoBranchDelete({ state: "too-old", source: "path", path: "/bin/timber", found: "0.1.0", required: "0.5.7" })).toBe("Needs Timber 0.5.11 or newer. This one is 0.1.0.");
	});
});
