import { describe, expect, test } from "bun:test";
import { rebaseBaseOf } from "../src/mainview/engine/mock-rebase";

describe("rebaseBaseOf", () => {
	test("the saved base is the local main branch", () => {
		expect(rebaseBaseOf(null)).toBe("refs/heads/main");
	});

	test("a full commit hash stays a hash, in lowercase", () => {
		expect(rebaseBaseOf("ABCDEF0123456789ABCDEF0123456789ABCDEF01")).toBe("abcdef0123456789abcdef0123456789abcdef01");
	});

	test("a ref stays as it is", () => {
		expect(rebaseBaseOf("refs/heads/develop")).toBe("refs/heads/develop");
	});

	test("a branch with a remote is named under refs/remotes", () => {
		expect(rebaseBaseOf("fork/main")).toBe("refs/remotes/fork/main");
	});

	test("a branch without a remote is named under origin", () => {
		expect(rebaseBaseOf("main")).toBe("refs/remotes/origin/main");
	});
});
