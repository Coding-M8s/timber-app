import { describe, expect, test } from "bun:test";
import { MAX_PATH_LENGTH } from "../src/shared/phone/action-params";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { MAX_ORDER_BYTES, orderFits, readMoveGroupParams, readPlaceRepositoryParams, readRepositoryOrderParams, readWorktreeOrderParams } from "../src/shared/phone/order-params";
import { MAX_MESSAGE_BYTES } from "../src/shared/phone/protocol";

/** The reason a reader gives for a request it does not take. */
function reason(read: (params: unknown) => unknown, params: unknown): string {
	try {
		read(params);
	} catch (error) {
		return (error as Error).message;
	}
	throw new Error("The reader took a request it should refuse.");
}

/** Orders no phone may send, whatever call carries them. */
const BAD_ORDERS: ReadonlyArray<[unknown, string]> = [
	[undefined, "order"], [null, "order"], ["/a", "order"], [{ 0: "/a" }, "order"], [[], "not empty"],
	[["/a", 2], "order"], [["/a", null], "order"], [["/a", ""], "order"], [["/a", "  "], "order"], [["/a", ["/b"]], "order"],
	[["/a", "/b", "/a"], "twice"], [["/a", "x".repeat(MAX_PATH_LENGTH + 1)], String(MAX_PATH_LENGTH)],
	[Array.from({ length: 1000 }, (_, at) => `/work/${at}/${"x".repeat(60)}`), String(MAX_ORDER_BYTES)],
];

describe("what a phone may send to move things in the sidebar (issue 913)", () => {
	const order = ["/b", "/a"];

	test("each call takes exactly its shape", () => {
		expect(readRepositoryOrderParams({ order })).toEqual({ order });
		expect(readWorktreeOrderParams({ repository: "/a", order })).toEqual({ repository: "/a", order });
		expect(readPlaceRepositoryParams({ path: "/a", group: "g1", order })).toEqual({ path: "/a", group: "g1", order });
		expect(readPlaceRepositoryParams({ path: "/a", group: null, order })).toEqual({ path: "/a", group: null, order });
		expect(readMoveGroupParams({ id: "g1", parent: null, before: null })).toEqual({ id: "g1", parent: null, before: null });
		expect(readMoveGroupParams({ id: "g1", parent: "g2", before: "g3" })).toEqual({ id: "g1", parent: "g2", before: "g3" });
	});

	test("an order that is no list of paths, names one twice, or is too long is refused by every call that takes one", () => {
		for (const [bad, why] of BAD_ORDERS) {
			expect(reason(readRepositoryOrderParams, { order: bad })).toContain(why);
			expect(reason(readWorktreeOrderParams, { repository: "/a", order: bad })).toContain(why);
			expect(reason(readPlaceRepositoryParams, { path: "/a", group: null, order: bad })).toContain(why);
		}
	});

	test("a missing, empty, or wrong field, and one the phone may not send, is refused", () => {
		for (const read of [readRepositoryOrderParams, readWorktreeOrderParams, readPlaceRepositoryParams, readMoveGroupParams]) {
			for (const none of [undefined, null, "x", 3, []]) expect(() => read(none)).toThrow();
		}
		expect(reason(readRepositoryOrderParams, { order, repository: "/a" })).toContain("repository");
		expect(reason(readWorktreeOrderParams, { order })).toContain("repository");
		expect(reason(readWorktreeOrderParams, { repository: "", order })).toContain("repository");
		expect(reason(readWorktreeOrderParams, { repository: "/a", order, group: null })).toContain("group");
		expect(reason(readPlaceRepositoryParams, { group: null, order })).toContain("path");
		// Left out is not "no group": the phone must say it.
		expect(reason(readPlaceRepositoryParams, { path: "/a", order })).toContain("group");
		expect(reason(readPlaceRepositoryParams, { path: "/a", group: "", order })).toContain("group");
		expect(reason(readPlaceRepositoryParams, { path: "/a", group: 4, order })).toContain("group");
		expect(reason(readPlaceRepositoryParams, { path: "/a", group: "x".repeat(201), order })).toContain("group");
		expect(reason(readMoveGroupParams, { parent: null, before: null })).toContain("id");
		expect(reason(readMoveGroupParams, { id: "g1", before: null })).toContain("parent");
		expect(reason(readMoveGroupParams, { id: "g1", parent: null })).toContain("before");
		expect(reason(readMoveGroupParams, { id: "g1", parent: null, before: null, name: "New" })).toContain("name");
	});

	test("the allowlist reads the calls with these readers, and gives the reason", () => {
		for (const method of ["reorderRepositories", "reorderWorktrees", "placeRepository", "moveRepositoryGroup"] as const) {
			expect(PHONE_METHODS[method]).toMatchObject({ kind: "engine", writes: true });
			expect(PHONE_METHODS[method].params({ extra: 1 })).toMatchObject({ ok: false, reason: expect.stringContaining("extra") });
		}
	});

	test("the longest order a phone may send still fits one message once sealed, whatever its letters take", () => {
		const long = Array.from({ length: 200 }, (_, at) => `/é/${at}/${"é".repeat(90)}`);
		expect(orderFits(long)).toBe(true);
		expect(orderFits([...long, "x".repeat(4000)])).toBe(false);
		// Sealed, a message is the JSON in base64 with its nonce and tag.
		expect(MAX_ORDER_BYTES * 4 / 3 + 12_000).toBeLessThan(MAX_MESSAGE_BYTES + 1);
	});
});
