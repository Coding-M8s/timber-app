import { describe, expect, test } from "bun:test";
import { markdownTokens, namesOtherPlace, outsideFileLink, taskBoxes, taskStates, toggleTask, worktreeFileLink } from "../src/mainview/markdown-format";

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

describe("ticking a task", () => {
	const lines = (...text: string[]) => text.join("\n");

	test("flips only the nth task's mark, and keeps the rest of the text as it was", () => {
		const text = lines("# Plan", "", "- [ ] one", "- [x] two", "- [ ] three", "");
		expect(toggleTask(text, 0)).toBe(lines("# Plan", "", "- [x] one", "- [x] two", "- [ ] three", ""));
		expect(toggleTask(text, 1)).toBe(lines("# Plan", "", "- [ ] one", "- [ ] two", "- [ ] three", ""));
		expect(toggleTask(text, 2)).toBe(lines("# Plan", "", "- [ ] one", "- [x] two", "- [x] three", ""));
	});

	test("finds nested tasks, ordered-list tasks, capital X, loose items, and tasks in a quote", () => {
		const text = lines("- [ ] parent", "  - [X] child", "    - [ ] grandchild", "- [ ] next", "", "1. [ ] first", "2) [x] second", "", "> - [ ] quoted", "", "- [ ] loose", "", "  more", "");
		expect(taskStates(text)).toEqual([false, true, false, false, false, true, false, false]);
		expect(toggleTask(text, 1)).toBe(text.replace("[X] child", "[ ] child"));
		expect(toggleTask(text, 2)).toBe(text.replace("[ ] grandchild", "[x] grandchild"));
		expect(toggleTask(text, 3)).toBe(text.replace("[ ] next", "[x] next"));
		expect(toggleTask(text, 4)).toBe(text.replace("1. [ ] first", "1. [x] first"));
		expect(toggleTask(text, 5)).toBe(text.replace("2) [x] second", "2) [ ] second"));
		expect(toggleTask(text, 6)).toBe(text.replace("[ ] quoted", "[x] quoted"));
		expect(toggleTask(text, 7)).toBe(text.replace("[ ] loose", "[x] loose"));
	});

	test("does not count a `- [ ]` in a code block, in a sentence, or in a link definition as a task", () => {
		const text = lines(
			"Write [ ] or [x] in a list.",
			"",
			"```md",
			"- [ ] not a task",
			"- [x] nor this",
			"```",
			"",
			"- [ ] real",
			"",
			"A paragraph.",
			"",
			"    - [ ] indented code",
			"",
			"- [x]: https://example.com",
			"",
			"- [ ] item",
			"",
			"      - [ ] code inside the item",
			"- [ ] last",
			"",
		);
		expect(taskStates(text)).toEqual([false, false, false]);
		expect(toggleTask(text, 0)).toBe(text.replace("- [ ] real", "- [x] real"));
		expect(toggleTask(text, 1)).toBe(text.replace("- [ ] item", "- [x] item"));
		expect(toggleTask(text, 2)).toBe(text.replace("- [ ] last", "- [x] last"));
	});

	test("skips many `- [ ]` lines of a code block before the task without trying each", () => {
		const fence = Array.from({ length: 300 }, () => "- [ ] in code").join("\n");
		const text = lines("```", fence, "```", "", "- [ ] the task", "");
		expect(toggleTask(text, 0)).toBe(text.replace("- [ ] the task", "- [x] the task"));
	});

	test("finds a task after many marks that are not tasks in the same list", () => {
		const prose = `- [ ] a ${"[ ] ".repeat(11)}\n- [ ] b\n`;
		expect(toggleTask(prose, 1)).toBe(prose.replace("- [ ] b", "- [x] b"));
		const fence = Array.from({ length: 12 }, () => "  - [ ] in code").join("\n");
		const text = lines("- [ ] a", "", "  ```", fence, "  ```", "- [ ] b", "");
		expect(taskStates(text)).toEqual([false, false]);
		expect(toggleTask(text, 1)).toBe(text.replace("- [ ] b", "- [x] b"));
	});

	test("is null when the task is not as it was shown", () => {
		const text = "- [ ] one\n- [x] two\n";
		expect(toggleTask(text, 0, false)).toBe("- [x] one\n- [x] two\n");
		expect(toggleTask(text, 0, true)).toBeNull();
		expect(toggleTask(text, 1, true)).toBe("- [ ] one\n- [ ] two\n");
	});

	test("keeps CR LF line endings and changes no other byte", () => {
		const text = "# Plan\r\n\r\n- [ ] one\r\n  - [x] two\r\n- [ ] three\r\n";
		expect(toggleTask(text, 1)).toBe("# Plan\r\n\r\n- [ ] one\r\n  - [ ] two\r\n- [ ] three\r\n");
		expect(toggleTask(text, 2)).toBe("# Plan\r\n\r\n- [ ] one\r\n  - [x] two\r\n- [x] three\r\n");
	});

	test("is null for a task that is not there", () => {
		const text = "- [ ] one\n";
		expect(toggleTask(text, 1)).toBeNull();
		expect(toggleTask(text, -1)).toBeNull();
		expect(toggleTask(text, 0.5)).toBeNull();
		expect(toggleTask("No tasks.\n", 0)).toBeNull();
	});

	test("lists the boxes in the order they show, a parent's before its children's", () => {
		const boxes = taskBoxes(markdownTokens("- [x] a\n  - [ ] b\n- [x] c\n"));
		expect(boxes.map(box => box.checked)).toEqual([true, false, true]);
	});
});
