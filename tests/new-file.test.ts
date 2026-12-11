import { describe, expect, test } from "bun:test";
import { newFilePath, newFilePathProblem } from "../src/shared/new-file";

describe("the name of a new file", () => {
	test("takes a plain name and a name with folders", () => {
		expect(newFilePathProblem("notes.md")).toBeNull();
		expect(newFilePathProblem("src/util/new.ts")).toBeNull();
		expect(newFilePathProblem(".env.example")).toBeNull();
		expect(newFilePathProblem("con-notes.txt")).toBeNull();
		expect(newFilePathProblem("my file (1).txt")).toBeNull();
	});

	test("refuses an empty name and empty parts", () => {
		expect(newFilePathProblem("")).toBe("Type a name for the new file.");
		expect(newFilePathProblem("   ")).toBe("Type a name for the new file.");
		expect(newFilePathProblem("src/")).toBe("src/ has an empty part between slashes.");
		expect(newFilePathProblem("a//b.ts")).toBe("a//b.ts has an empty part between slashes.");
	});

	test("refuses a path that is not inside the worktree", () => {
		expect(newFilePathProblem("/etc/passwd")).toBe("/etc/passwd is not a path inside the worktree.");
		expect(newFilePathProblem("C:/notes.txt")).toBe("C:/notes.txt is not a path inside the worktree.");
		expect(newFilePathProblem("../up.txt")).toBe("../up.txt has a . or .. part, which is not a file name.");
		expect(newFilePathProblem("a/./b.txt")).toBe("a/./b.txt has a . or .. part, which is not a file name.");
		expect(newFilePathProblem("a\\b.txt")).toBe("a\\b.txt has a backslash. Use / between folders.");
	});

	test("refuses Git's own folder, in any case", () => {
		expect(newFilePathProblem(".git/config")).toBe("Files inside .git are Git's own, so none is made there.");
		expect(newFilePathProblem("src/.GIT/x")).toBe("Files inside .git are Git's own, so none is made there.");
		expect(newFilePathProblem(".git")).toBe("Files inside .git are Git's own, so none is made there.");
	});

	test("refuses names Windows cannot use", () => {
		for (const character of ["<", ">", ":", "\"", "|", "?", "*"]) {
			expect(newFilePathProblem(`ab${character}c.txt`)).toBe(`ab${character}c.txt has ${character}, which Windows does not allow in a name.`);
		}
		expect(newFilePathProblem("a\u0001b.txt")).toBe("The name has a control character, which Windows does not allow in a name.");
		expect(newFilePathProblem("a\0b.txt")).toBe("The name has a control character, which Windows does not allow in a name.");
		expect(newFilePathProblem("CON")).toBe("CON is a name Windows keeps for itself.");
		expect(newFilePathProblem("docs/con.txt")).toBe("con is a name Windows keeps for itself.");
		expect(newFilePathProblem("lpt9.log")).toBe("lpt9 is a name Windows keeps for itself.");
		expect(newFilePathProblem("aux/notes.md")).toBe("aux is a name Windows keeps for itself.");
		expect(newFilePathProblem("notes.")).toBe("notes. ends in a dot or a space, which Windows drops.");
		expect(newFilePathProblem("docs /a.md")).toBe("docs  ends in a dot or a space, which Windows drops.");
	});
});

describe("where a new file goes", () => {
	test("joins the folder and the typed name", () => {
		expect(newFilePath("", "notes.md")).toBe("notes.md");
		expect(newFilePath("src", "util/new.ts")).toBe("src/util/new.ts");
		expect(newFilePath("src/app", "  a.ts ")).toBe("src/app/a.ts");
	});
});
