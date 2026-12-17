import { describe, expect, test } from "bun:test";
import { MAX_PATH_LENGTH } from "../src/shared/phone/action-params";
import { readInspectArenaParams, readPickArenaParams } from "../src/shared/phone/arena-params";
import { PHONE_METHODS } from "../src/shared/phone/methods";

/** The reason a reader gives for a request it does not take. */
function reason(read: (params: unknown) => unknown, params: unknown): string {
	try {
		read(params);
	} catch (error) {
		return (error as Error).message;
	}
	throw new Error("The reader took a request it should refuse.");
}

const pick = { repository: "/r", arena: "demo", winner: "codex-1", takeName: true };

describe("what a phone may send for the arena calls (issue 920)", () => {
	test("a comparison takes a repository and an arena in Timber's form, and nothing else", () => {
		expect(readInspectArenaParams({ repository: "/r", arena: "demo" })).toEqual({ repository: "/r", arena: "demo" });
		expect(reason(readInspectArenaParams, { repository: "/r", arena: "demo", extra: 1 })).toContain("extra");
		expect(reason(readInspectArenaParams, { repository: "/r" })).toContain("arena");
		expect(reason(readInspectArenaParams, { arena: "demo" })).toContain("repository");
		expect(reason(readInspectArenaParams, { repository: "", arena: "demo" })).toContain("repository");
		expect(reason(readInspectArenaParams, { repository: "x".repeat(MAX_PATH_LENGTH + 1), arena: "demo" })).toContain(String(MAX_PATH_LENGTH));
		for (const arena of ["--json", "-x", "a b", "", "a/b", "../x", 7, null, "x".repeat(200)]) {
			expect(reason(readInspectArenaParams, { repository: "/r", arena })).toContain("arena");
		}
		for (const params of [null, "demo", 3, ["/r", "demo"], undefined]) expect(reason(readInspectArenaParams, params)).toContain("fields");
	});

	test("a pick takes exactly the repository, the arena, the winner, and takeName as true or false", () => {
		expect(readPickArenaParams(pick)).toEqual(pick);
		expect(readPickArenaParams({ ...pick, takeName: false }).takeName).toBe(false);
		expect(reason(readPickArenaParams, { ...pick, shown: "x" })).toContain("shown");
		expect(reason(readPickArenaParams, { ...pick, force: true })).toContain("force");
		const { takeName: _left, ...without } = pick;
		expect(reason(readPickArenaParams, without)).toContain("takeName");
		for (const takeName of ["true", 1, null, undefined]) expect(reason(readPickArenaParams, { ...pick, takeName })).toContain("takeName");
		const { winner: _w, ...noWinner } = pick;
		expect(reason(readPickArenaParams, noWinner)).toContain("winner");
		for (const winner of ["--winner", "-1", "", "a b", 4, null, "x".repeat(65)]) expect(reason(readPickArenaParams, { ...pick, winner })).toContain("winner");
		for (const arena of ["--take-name", "", 1]) expect(reason(readPickArenaParams, { ...pick, arena })).toContain("arena");
		expect(reason(readPickArenaParams, { ...pick, repository: "" })).toContain("repository");
		expect(reason(readPickArenaParams, { ...pick, repository: "x".repeat(MAX_PATH_LENGTH + 1) })).toContain(String(MAX_PATH_LENGTH));
		expect(reason(readPickArenaParams, "pick")).toContain("fields");
	});

	test("the allowlist reads each call as the window's own, and only the pick writes", () => {
		for (const name of ["listArenas", "inspectArena", "listSleepingAgents", "pickArena"] as const) expect(PHONE_METHODS[name].kind).toBe("engine");
		expect([PHONE_METHODS.listArenas.writes, PHONE_METHODS.inspectArena.writes, PHONE_METHODS.listSleepingAgents.writes, PHONE_METHODS.pickArena.writes]).toEqual([false, false, false, true]);
		expect(PHONE_METHODS.listArenas.params("/r")).toEqual({ ok: true, value: "/r" });
		expect(PHONE_METHODS.listArenas.params({ repository: "/r" })).toMatchObject({ ok: false });
		expect(PHONE_METHODS.listSleepingAgents.params()).toEqual({ ok: true, value: undefined });
		expect(PHONE_METHODS.inspectArena.params({ repository: "/r", arena: "demo" })).toEqual({ ok: true, value: { repository: "/r", arena: "demo" } });
		expect(PHONE_METHODS.inspectArena.params({ repository: "/r", arena: "-x" })).toMatchObject({ ok: false });
		expect(PHONE_METHODS.pickArena.params(pick)).toEqual({ ok: true, value: pick });
		expect(PHONE_METHODS.pickArena.params({ ...pick, takeName: "yes" })).toMatchObject({ ok: false });
	});
});
