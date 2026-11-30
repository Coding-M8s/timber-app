import { describe, expect, test } from "bun:test";
import { namesOtherPlace, outsideFileLink, worktreeFileLink } from "../src/mainview/markdown-format";

describe("an address that names another place", () => {
	test("has a scheme, or names a host", () => {
		expect(namesOtherPlace("mailto:me@example.com")).toBe(true);
		expect(namesOtherPlace("//host/page")).toBe(true);
		expect(namesOtherPlace("\\\\host\\share")).toBe(true);
		expect(namesOtherPlace("docs/plan.md")).toBe(false);
	});
});

describe("a link from a file outside the worktree", () => {
	test("leads beside that file, or to a complete path as written", () => {
		expect(outsideFileLink("notes.md", "/home/me/docs/readme.md")).toEqual({ kind: "file", path: "/home/me/docs/notes.md" });
		expect(outsideFileLink("/etc/hosts", "/home/me/docs/readme.md")).toEqual({ kind: "file", path: "/etc/hosts" });
	});
});

describe("a link from a worktree file", () => {
	test("leads from its folder, or from the top for a path starting with /", () => {
		expect(worktreeFileLink("plan.md", "docs/readme.md")).toEqual({ kind: "file", path: "docs/plan.md" });
		expect(worktreeFileLink("plan.md", "readme.md")).toEqual({ kind: "file", path: "plan.md" });
		expect(worktreeFileLink("/src/a.ts", "docs/readme.md")).toEqual({ kind: "file", path: "src/a.ts" });
	});

	test("leads nowhere out of the worktree", () => {
		expect(worktreeFileLink("../../out.md", "docs/readme.md")).toEqual({ kind: "none" });
	});
});
