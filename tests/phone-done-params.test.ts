import { describe, expect, test } from "bun:test";
import { doneOptionsOf, runPreview } from "../src/phone/done-format";
import type { PhoneEngine } from "../src/shared/phone/methods";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { readDoneApplyParams, readDonePreviewParams } from "../src/shared/phone/done-params";

const preview = { repository: "/r", path: "/r-worktrees/a", options: { keepBranch: true, keepIgnored: false, base: null, review: "keep" } };

describe("a phone's preview of Done (issue 458)", () => {
	test("takes a repository, a path, and the two keep choices, with Timber's own base and the review kept", () => {
		expect(readDonePreviewParams(preview)).toEqual(preview as never);
		expect(readDonePreviewParams({ ...preview, options: { ...preview.options, keepBranch: false, keepIgnored: true } }).options).toEqual({ keepBranch: false, keepIgnored: true, base: null, review: "keep" });
	});

	test("takes a review left to Timber's own rule (issue 1531), never one deleted whatever Timber says", () => {
		const left = { ...preview, options: { ...preview.options, review: "default" } };
		expect(readDonePreviewParams(left)).toEqual(left as never);
		expect(() => readDonePreviewParams({ ...preview, options: { ...preview.options, review: "delete" } })).toThrow();
	});

	test("takes exactly what the page sends, for each choice", async () => {
		for (const choices of [{ keepBranch: false, keepIgnored: false, deleteReview: false }, { keepBranch: true, keepIgnored: true, deleteReview: false }, { keepBranch: false, keepIgnored: false, deleteReview: true }]) {
			const sent: unknown[] = [];
			const engine = { previewDone: async (request: unknown) => (sent.push(JSON.parse(JSON.stringify(request))), { outcome: "failed", failure: { command: null, diagnostic: "none", output: null } }) } as unknown as PhoneEngine;
			await runPreview(engine, "/r", "/r-worktrees/a", choices);
			expect(PHONE_METHODS.previewDone.params(sent[0])).toEqual({ ok: true, value: { repository: "/r", path: "/r-worktrees/a", options: doneOptionsOf(choices) } });
		}
	});

	test("refuses a base or a review choice, and any other key, in the request or its options", () => {
		for (const bad of [
			{ ...preview, base: "main" },
			{ ...preview, review: "delete" },
			{ ...preview, options: { ...preview.options, base: "main" } },
			{ ...preview, options: { ...preview.options, review: "delete" } },
			{ ...preview, options: { ...preview.options, discardIgnored: true } },
		]) expect(() => readDonePreviewParams(bad)).toThrow();
	});

	test("refuses a missing key, an empty text, and the wrong type", () => {
		const { path: _path, ...withoutPath } = preview;
		for (const bad of [
			undefined, null, "x", [], 3, {}, withoutPath,
			{ ...preview, repository: "" },
			{ ...preview, path: "" },
			{ ...preview, repository: 3 },
			{ ...preview, path: ["/p"] },
			{ ...preview, options: undefined },
			{ ...preview, options: null },
			{ ...preview, options: [] },
			{ ...preview, options: {} },
			{ ...preview, options: { ...preview.options, keepIgnored: undefined } },
			{ ...preview, options: { keepBranch: true, keepIgnored: false } },
			{ ...preview, options: { ...preview.options, keepBranch: "yes" } },
			{ ...preview, options: { ...preview.options, keepIgnored: 0 } },
		]) expect(() => readDonePreviewParams(bad)).toThrow();
	});
});

describe("a phone's apply of Done (issue 458)", () => {
	const apply = { repository: "/r", path: "/r-worktrees/a", preview: "id-1" };

	test("takes exactly a repository, a path, and a preview's id", () => {
		expect(readDoneApplyParams(apply)).toEqual(apply);
	});

	test("refuses extra keys, missing keys, empty texts, and the wrong type", () => {
		const { preview: _preview, ...withoutPreview } = apply;
		for (const bad of [
			undefined, null, "id-1", [], {}, withoutPreview,
			{ ...apply, options: preview.options },
			{ ...apply, base: null },
			{ ...apply, repository: "" },
			{ ...apply, path: "" },
			{ ...apply, preview: "" },
			{ ...apply, preview: 1 },
			{ ...apply, repository: null },
		]) expect(() => readDoneApplyParams(bad)).toThrow();
	});
});
