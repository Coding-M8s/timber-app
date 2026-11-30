import { describe, expect, test } from "bun:test";
import type { ListedBot } from "../src/shared/bots";
import { approvalRefusal, botFileText, sameBotDigests } from "../src/mainview/store/bot-approval";
import { describeBotFileUnread, describeCannotApprove } from "../src/mainview/bots-format";

function bot(change: Record<string, unknown> = {}): ListedBot {
	return { name: "triage", path: "/repo/.timber/bots/triage.toml", settings: { workflow: "triage" }, error: null, approval: "needs-approval", on: false, digest: "d1", workflowDigest: "w1", ...change } as unknown as ListedBot;
}

describe("approvalRefusal", () => {
	test("a bot not listed, not valid, or that cannot be approved is refused", () => {
		expect(approvalRefusal(null, "triage")).toBe("No bot called triage is listed for this repository now.");
		expect(approvalRefusal(bot({ settings: null, error: "bad line" }), "triage")).toBe("triage is not a valid bot, so it cannot be approved: bad line");
		const cannot = bot({ approval: "cannot-approve" });
		expect(approvalRefusal(cannot, "triage")).toBe(describeCannotApprove(cannot.settings!));
	});

	test("a valid bot that needs approval is not refused", () => {
		expect(approvalRefusal(bot(), "triage")).toBeNull();
	});
});

describe("botFileText", () => {
	test("text read shows", () => {
		expect(botFileText("a.toml", { outcome: "read", path: "a.toml", content: { kind: "text", text: "x = 1", lines: 1 } })).toEqual({ text: "x = 1", problem: null });
	});

	test("a read that failed, binary, or too large says why", () => {
		expect(botFileText("a.toml", { outcome: "failed", message: "gone" })).toEqual({ text: null, problem: describeBotFileUnread("a.toml", "gone") });
		expect(botFileText("a.toml", { outcome: "read", path: "a.toml", content: { kind: "binary" } }).problem).toBe(describeBotFileUnread("a.toml", "it is not text."));
		expect(botFileText("a.toml", { outcome: "read", path: "a.toml", content: { kind: "too-large", bytes: 9, lines: null } }).problem).toBe(describeBotFileUnread("a.toml", "it is too large to show."));
	});
});

describe("sameBotDigests", () => {
	test("is true only for the same pair of digests", () => {
		expect(sameBotDigests(bot(), bot())).toBe(true);
		expect(sameBotDigests(null, bot())).toBe(false);
		expect(sameBotDigests(bot({ digest: "d2" }), bot())).toBe(false);
		expect(sameBotDigests(bot({ workflowDigest: "w2" }), bot())).toBe(false);
	});
});
