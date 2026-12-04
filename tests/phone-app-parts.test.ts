import { describe, expect, test } from "bun:test";
import {
	NO_OFFER_REASON, TAKEN_OVER_REASON, answersWithin, codeStepOffer, comeBackStep, connectedScreen, endsSetupWaits, findWorktree, forgetReload, keptProblem, linkStep, probeOutcome, reloadsOnce, settleStep, typedCode, workspaceProblem,
} from "../src/phone/app-parts";
import nacl from "tweetnacl";
import { codeOfToken, publicOffer } from "../src/shared/phone/offer";
import type { Repository } from "../src/shared/model";

const memory = () => {
	const items = new Map<string, string>();
	return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), removeItem: (key: string) => void items.delete(key) };
};
const workspace = (repositories: unknown[] | null, problem: string | null) => ({ repositories, problem, refreshing: false });
const refusing = () => {
	throw new Error("no storage");
};

describe("settling a connection", () => {
	test("names what the page does for each result", () => {
		expect(settleStep({ state: "connected" }, false)).toBe("connected");
		expect(settleStep({ state: "stale", build: "b" }, true)).toBe("stale");
		expect(settleStep({ state: "busy" }, true)).toBe("failed");
		expect(settleStep({ state: "unreachable" }, false)).toBe("failed");
		expect(settleStep({ state: "lost", replaced: true }, false)).toBe("failed");
	});

	test("forgets the desktop for a refusal or removal, saying which", () => {
		expect(settleStep({ state: "refused", revoked: true }, true)).toBe("removed");
		expect(settleStep({ state: "refused", revoked: true }, false)).toBe("removed");
		expect(settleStep({ state: "revoked" }, false)).toBe("removed");
		expect(settleStep({ state: "refused", revoked: false }, true)).toBe("used");
		expect(settleStep({ state: "refused", revoked: false }, false)).toBe("unknown");
	});
});

describe("a stale page's reload", () => {
	test("happens once per build, and again after a connection forgets it", () => {
		const storage = memory();
		expect(reloadsOnce(() => storage, "b1")).toBe(true);
		expect(reloadsOnce(() => storage, "b1")).toBe(false);
		expect(reloadsOnce(() => storage, "b2")).toBe(true);
		forgetReload(() => storage);
		expect(reloadsOnce(() => storage, "b2")).toBe(true);
	});

	test("never happens without storage, and forgetting then does nothing", () => {
		expect(reloadsOnce(refusing, "b1")).toBe(false);
		expect(() => forgetReload(refusing)).not.toThrow();
	});
});

describe("the workspace after a failure", () => {
	test("says why while it has no list, and keeps its own problem once it has one", () => {
		expect(keptProblem(workspace(null, null), "why")).toEqual(workspace(null, "why"));
		expect(keptProblem(workspace([], "old"), "why")).toEqual(workspace([], "old"));
	});

	test("says another phone took over only when no other problem shows", () => {
		expect(workspaceProblem("why", { state: "lost", replaced: true })).toBe("why");
		expect(workspaceProblem(null, { state: "lost", replaced: true })).toBe(TAKEN_OVER_REASON);
		expect(workspaceProblem(null, { state: "lost", replaced: false })).toBeNull();
		expect(workspaceProblem(null, { state: "connected" })).toBeNull();
	});
});

describe("a connection that worked", () => {
	test("moves Welcome on to the Workspace, and leaves another screen", () => {
		expect(connectedScreen({ name: "welcome", reason: null }, false)).toEqual({ name: "workspace" });
		const worktree = { name: "worktree", id: "w" };
		expect(connectedScreen(worktree, false)).toBe(worktree);
	});

	test("moves Confirm on only when the connection came from Confirm", () => {
		const confirm = { name: "confirm", reason: null };
		expect(connectedScreen(confirm, true)).toEqual({ name: "workspace" });
		expect(connectedScreen(confirm, false)).toBe(confirm);
	});
});

describe("setup waits on a connection change (issue 455)", () => {
	test("a lost or revoked socket ends them, and nothing else does", () => {
		expect(endsSetupWaits("lost")).toBe(true);
		expect(endsSetupWaits("revoked")).toBe(true);
		for (const state of ["connecting", "connected", "stale", "refused", "unreachable", "busy"] as const) expect(endsSetupWaits(state)).toBe(false);
	});
});

describe("coming back to the front", () => {
	test("does nothing without a saved desktop, while connecting, or on Confirm, checks a connected socket, else connects", () => {
		expect(comeBackStep(null, "connected", false)).toBe("stay");
		expect(comeBackStep({}, "connecting", false)).toBe("stay");
		expect(comeBackStep({}, "connected", true)).toBe("stay");
		expect(comeBackStep({}, "connected", false)).toBe("probe");
		expect(comeBackStep({}, "lost", false)).toBe("connect");
		expect(comeBackStep({}, undefined, false)).toBe("connect");
	});

	test("after the check: nothing when another socket took over, reread when it answered, else connect", () => {
		expect(probeOutcome(true, false)).toBe("gone");
		expect(probeOutcome(true, true)).toBe("alive");
		expect(probeOutcome(false, true)).toBe("dead");
	});

	test("the check answers whether the desktop read in time", async () => {
		expect(await answersWithin({ listTerminals: async () => [] }, 1000)).toBe(true);
		expect(await answersWithin({ listTerminals: async () => Promise.reject(new Error("closed")) }, 1000)).toBe(false);
		expect(await answersWithin({ listTerminals: () => new Promise(() => {}) }, 10)).toBe(false);
	});
});

describe("the worktree screen", () => {
	const repositories = [{ worktrees: [{ id: "a" }] }, { worktrees: [{ id: "b" }] }] as unknown as Repository[];

	test("finds the worktree and its repository", () => {
		expect(findWorktree(repositories, "b")).toEqual({ repository: repositories[1]!, worktree: repositories[1]!.worktrees[0]! });
	});

	test("finds nothing for a worktree not listed, or without a list", () => {
		expect(findWorktree(repositories, "c")).toBeNull();
		expect(findWorktree(null, "a")).toBeNull();
	});
});

describe("a link", () => {
	test("says why it cannot be read, without leaving the page", () => {
		const step = linkStep("not a link", "http://10.0.0.2:7420");
		expect("reason" in step).toBe(true);
	});

	test("a link to another desktop goes to its own page, keeping the # part", () => {
		const offer = { v: 1, endpoint: "10.0.0.9:7420", deviceToken: "t".repeat(43), publicKeyB64: "A".repeat(43) + "=", deviceId: "d".repeat(16), desktopName: "Desk" };
		const link = `http://10.0.0.9:7420/#${Buffer.from(JSON.stringify(offer)).toString("base64url")}`;
		expect(linkStep(link, "http://10.0.0.2:7420")).toEqual({ elsewhere: link });
	});
});

describe("a typed code", () => {
	const origin = "http://10.0.0.2:7420";
	const published = publicOffer({ publicKey: nacl.box.keyPair().publicKey, deviceId: "d".repeat(16), token: "", desktopName: "Desk" });

	test("is read however it is typed, and a link or other text is not a code", () => {
		expect(typedCode("abcd-efgh")).toBe("ABCDEFGH");
		expect(typedCode(" 0o1i lLzz ")).toBe("001111ZZ");
		expect(typedCode("http://10.0.0.2:7420/#abc")).toBeNull();
		expect(typedCode("ABCD-EFG")).toBeNull();
		expect(typedCode("")).toBeNull();
	});

	test("makes the offer for Confirm from the desktop's public offer, with a token that holds the code and is its own", () => {
		const first = codeStepOffer("ABCDEFGH", origin, published);
		const second = codeStepOffer("ABCDEFGH", origin, published);
		if (!("offer" in first) || !("offer" in second)) throw new Error("expected offers");
		expect(first.origin).toBe(origin);
		expect(first.offer).toMatchObject({ endpoint: "10.0.0.2:7420", deviceId: published.deviceId, desktopName: "Desk" });
		expect(codeOfToken(first.offer.token)).toBe("ABCDEFGH");
		expect(first.offer.token).not.toBe(second.offer.token);
	});

	test("says there is no code on offer when the desktop answered nothing it made", () => {
		for (const answer of [null, {}, "x", { ...published, v: 2 }, { ...published, publicKeyB64: "AA==" }]) expect(codeStepOffer("ABCDEFGH", origin, answer)).toEqual({ reason: NO_OFFER_REASON });
	});
});
