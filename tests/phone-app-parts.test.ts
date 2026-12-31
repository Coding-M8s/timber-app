import { describe, expect, test } from "bun:test";
import {
	NO_OFFER_REASON, TAKEN_OVER_REASON, hasHeader, answersWithin, askStep, comeBackStep, endsSetupWaits, findWorktree, forgetReload, openedAway, openedEffectPlan, openedEffectStep, openedSessionStep, settledRead, shownWorktree, socketHeld, keptProblem, linkStep, probeOutcome, reloadsOnce, settleStep, workspaceProblem,
} from "../src/phone/app-parts";
import nacl from "tweetnacl";
import { publicOffer } from "../src/shared/phone/offer";
import { type SavedDesktop, pairingRecord } from "../src/shared/phone/saved-desktop";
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
		expect(settleStep({ state: "unreachable", cause: "unopened" }, false)).toBe("failed");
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

describe("what a press of Connect asks with", () => {
	const unasked = ({ asked: _, ...rest }: SavedDesktop): SavedDesktop => rest;
	const origin = "http://10.0.0.2:7420";
	const published = publicOffer({ publicKey: nacl.box.keyPair().publicKey, desktopName: "Desk" });
	const pairing = (answer: unknown, kept: SavedDesktop | null = null, at = origin) => {
		const step = askStep(at, answer, kept);
		if (!("pairing" in step)) throw new Error(step.reason);
		return step.pairing;
	};

	test("is the desktop's key, and an id, token, and keys of its own each time", () => {
		const first = pairing(published);
		const second = pairing(published);
		expect(first).toMatchObject({ origin, desktopKey: published.publicKeyB64, desktopName: "Desk" });
		for (const each of ["deviceId", "deviceToken", "phoneSecretKey"] as const) expect(first[each]).not.toBe(second[each]);
	});

	test("is the kept one only for the desktop and address whose check it showed", () => {
		const kept: SavedDesktop = { ...pairing(published), asked: true };
		expect(pairing(published, kept)).toBe(kept);
		expect(pairing(published, unasked(kept)).deviceId).not.toBe(kept.deviceId);
		expect(pairing(publicOffer({ publicKey: nacl.box.keyPair().publicKey, desktopName: "Desk" }), kept).deviceId).not.toBe(kept.deviceId);
		expect(pairing(published, kept, "http://10.0.0.3:7420").deviceId).not.toBe(kept.deviceId);
	});

	test("says the computer is not connecting a phone when it answered nothing it made", () => {
		for (const answer of [null, {}, "x", { ...published, v: 2 }, { ...published, publicKeyB64: "AA==" }]) expect(askStep(origin, answer, null)).toEqual({ reason: NO_OFFER_REASON });
	});

	test("comes back to a pairing screen without connecting", () => {
		expect(comeBackStep({}, "lost", true)).toBe("stay");
		expect(openedAway(false, "check")).toBe(true);
		expect(hasHeader("check")).toBe(false);
	});
});

describe("what a pairing keeps while it is under way (issue 1647)", () => {
	const offered = { origin: "http://10.0.0.2:7420", offer: { publicKey: nacl.box.keyPair().publicKey, desktopName: "desk", deviceId: "dev", token: "tok" } };

	test("another try of the same offer keeps its keys and takes the name typed now", () => {
		const first = pairingRecord(null, offered, "Laptop");
		const again = pairingRecord(first, offered, "Work laptop");
		expect(again).toEqual({ ...first, name: "Work laptop" });
	});

	test("another offer gets its own keys, and a phone keeps no name", () => {
		const first = pairingRecord(null, offered);
		expect(first).not.toHaveProperty("name");
		const other = pairingRecord(first, { ...offered, offer: { ...offered.offer, deviceId: "other" } });
		expect(other.phoneSecretKey).not.toBe(first.phoneSecretKey);
	});
});

describe("where a tapped notification goes", () => {
	const repositories = [{ path: "/work/a", name: "a", worktrees: [{ id: "w1" }, { id: "w2" }] }] as unknown as Repository[];
	const sessions = [{ id: "s1", worktree: "w2" }, { id: "s2", worktree: "gone" }];

	test("waits until the workspace has been read", () => {
		expect(openedSessionStep(null, sessions, "s1", true)).toBe("wait");
	});

	test("waits for a read that started after the tap, even when the stale lists have the session or not", () => {
		expect(openedSessionStep(repositories, sessions, "s1", false)).toBe("wait");
		expect(openedSessionStep(repositories, sessions, "nope", false)).toBe("wait");
	});

	test("goes to the worktree the session is in", () => {
		expect(openedSessionStep(repositories, sessions, "s1", true)).toEqual({ worktree: "w2" });
	});

	test("is none for a session that is not there, or whose worktree is not listed", () => {
		expect(openedSessionStep(repositories, sessions, "nope", true)).toBe("none");
		expect(openedSessionStep(repositories, sessions, "s2", true)).toBe("none");
	});

	test("the effect's step: idle, drop, wait, read first, then decide", () => {
		const state = { pending: "s1", read: null, away: false, connected: true, repositories, sessions };
		expect(openedEffectStep({ ...state, pending: null })).toBe("idle");
		expect(openedEffectStep({ ...state, away: true })).toBe("drop");
		expect(openedEffectStep({ ...state, connected: false })).toBe("wait");
		expect(openedEffectStep(state)).toBe("read");
		expect(openedEffectStep({ ...state, read: { id: "other", done: true } })).toBe("read");
		expect(openedEffectStep({ ...state, read: { id: "s1", done: false } })).toBe("wait");
		expect(openedEffectStep({ ...state, read: { id: "s1", done: true } })).toEqual({ worktree: "w2" });
	});

	test("a read made before the connection dropped is forgotten, so a fresh one follows the reconnect", () => {
		const state = { pending: "s1", read: { id: "s1", done: true }, away: false, connected: false, repositories, sessions: [] };
		expect(openedEffectStep(state)).toBe("forget");
		expect(openedEffectStep({ ...state, read: null })).toBe("wait");
		expect(openedEffectStep({ ...state, read: null, connected: true })).toBe("read");
	});
});

describe("the tapped notification's effect", () => {
	const repositories = [{ path: "/work/a", name: "a", worktrees: [{ id: "w1" }, { id: "w2" }] }] as unknown as Repository[];
	const sessions = [{ id: "s1", worktree: "w2" }];
	const state = { pending: "s1", read: null, away: false, connected: true, repositories, sessions };

	test("is away on the demo, Welcome, and Confirm only", () => {
		expect(openedAway(true, "workspace")).toBe(true);
		expect(openedAway(false, "welcome")).toBe(true);
		expect(openedAway(false, "confirm")).toBe(true);
		expect(openedAway(false, "workspace")).toBe(false);
		expect(openedAway(false, "worktree")).toBe(false);
	});

	test("the plan: clear, wait, read, drop, workspace, or the session's worktree", () => {
		expect(openedEffectPlan({ ...state, pending: null })).toEqual({ act: "clear" });
		expect(openedEffectPlan({ ...state, read: { id: "s1", done: true }, connected: false })).toEqual({ act: "clear" });
		expect(openedEffectPlan({ ...state, connected: false })).toEqual({ act: "wait" });
		expect(openedEffectPlan(state)).toEqual({ act: "read" });
		expect(openedEffectPlan({ ...state, away: true })).toEqual({ act: "open", screen: null });
		expect(openedEffectPlan({ ...state, read: { id: "s1", done: true }, sessions: [] })).toEqual({ act: "open", screen: { name: "workspace" } });
		expect(openedEffectPlan({ ...state, read: { id: "s1", done: true } })).toEqual({ act: "open", screen: { name: "worktree", id: "w2", session: "s1" } });
	});

	test("a socket is held when it is still the page's and connected, and is asked only when there is one", () => {
		const socket = {};
		expect(socketHeld(socket, socket, () => true)).toBe(true);
		expect(socketHeld(socket, socket, () => false)).toBe(false);
		expect(socketHeld(socket, {}, () => true)).toBe(false);
		expect(socketHeld(null, null, () => { throw new Error("asked"); })).toBe(false);
	});

	test("a finished read is done when held, forgotten when not, and another id's read is left alone", () => {
		expect(settledRead({ id: "s1", done: false }, "s1", true)).toEqual({ id: "s1", done: true });
		expect(settledRead({ id: "s1", done: false }, "s1", false)).toBeNull();
		expect(settledRead({ id: "s2", done: false }, "s1", true)).toEqual({ id: "s2", done: false });
		expect(settledRead(null, "s1", true)).toBeNull();
	});

	test("the worktree screen's worktree, its session, and its key", () => {
		const shown = shownWorktree(repositories, { name: "worktree", id: "w2", session: "s1" }, true);
		expect(shown?.worktree.id).toBe("w2");
		expect(shown?.session).toBe("s1");
		expect(shown?.key).toBe("w2\0s1\0");
		expect(shownWorktree(repositories, { name: "worktree", id: "w1" }, true)?.key).toBe("w1\0\0");
		// Opened on its pull request, the worktree mounts afresh, with that tab chosen.
		const onPull = shownWorktree(repositories, { name: "worktree", id: "w1", tab: "pull-request" }, true);
		expect(onPull?.tab).toBe("pull-request");
		expect(onPull?.key).toBe("w1\0\0pull-request");
		expect(onPull?.key).not.toBe(shownWorktree(repositories, { name: "worktree", id: "w1" }, true)?.key);
		expect(shown?.tab).toBeUndefined();
		expect(shownWorktree(repositories, { name: "worktree", id: "gone" }, true)).toBeNull();
		expect(shownWorktree(repositories, { name: "workspace" }, true)).toBeNull();
	});

	test("one the app came back to waits until a tapped notification was looked for (issue 911)", () => {
		const left = { name: "worktree", id: "w1", restored: true };
		expect(shownWorktree(repositories, left, false)).toBeNull();
		expect(shownWorktree(repositories, left, true)).toMatchObject({ restored: true, key: "w1\0\0" });
		// One the person opened does not wait.
		expect(shownWorktree(repositories, { name: "worktree", id: "w1" }, false)).toMatchObject({ restored: false });
	});
});

describe("which screens have a header", () => {
	test("every screen but Welcome and Confirm, Settings included", () => {
		for (const name of ["workspace", "worktree", "new-worktree", "settings"]) expect(hasHeader(name)).toBe(true);
		for (const name of ["welcome", "confirm"]) expect(hasHeader(name)).toBe(false);
	});
});
