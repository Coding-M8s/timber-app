import { describe, expect, test } from "bun:test";
import { LINK_NOT_TAKEN, NO_ANSWER, NO_NAME, NO_SUCH_COMPUTER, NOT_A_COMPUTER_LINK, NOT_A_LINK } from "../../../src/shared/computers";
import { type EngineFactory, onScene } from "../engines";

/** My computers (issue 1648), as both engines answer them: add by a link, rename, remove, and whether each can be reached. */
export function computersSuite(name: string, factory: EngineFactory): void {
	describe(`${name}: my computers`, () => {
		const { engine, computer } = onScene(factory);
		const list = async () => (await engine().listComputers()).computers;
		const named = async (wanted: string) => (await list()).find(each => each.name === wanted)!;
		const check = async (wanted: string) => engine().checkComputer({ id: (await named(wanted)).id });

		test("has none at first", async () => {
			expect(await engine().listComputers()).toEqual({ computers: [], problem: null });
		});

		test("adds two computers, under the typed name or their own, each with its address and no key", async () => {
			await engine().addComputer({ link: computer("laptop").link(), name: "" });
			const { computers } = await engine().addComputer({ link: computer("tower").link(), name: "  Work tower  " });
			expect(computers.map(each => each.name)).toEqual(["laptop", "Work tower"]);
			for (const each of computers) {
				expect(Object.keys(each).sort()).toEqual(["addresses", "id", "name"]);
				expect(each.addresses).toEqual([expect.stringMatching(/^http:\/\/[\d.]+:\d+$/)]);
			}
			expect(await list()).toEqual(computers);
		});

		test("another link of a computer in the list adds nothing new to it", async () => {
			const before = await list();
			const { computers } = await engine().addComputer({ link: computer("laptop").link(), name: "" });
			expect(computers).toEqual(before);
		});

		test("renames one, and refuses an empty name or a computer not in the list", async () => {
			const { id } = await named("laptop");
			expect((await engine().renameComputer({ id, name: "Old laptop" })).computers.map(each => each.name)).toEqual(["Old laptop", "Work tower"]);
			await expect(engine().renameComputer({ id, name: "   " })).rejects.toThrow(NO_NAME);
			await expect(engine().renameComputer({ id: "nothing", name: "x" })).rejects.toThrow(NO_SUCH_COMPUTER);
		});

		test("says which can be reached: one that is on, one that is off, and one that revoked this computer", async () => {
			const laptop = await named("Old laptop");
			const reached = { state: "reachable", address: laptop.addresses[0]! } as const;
			expect(await check("Old laptop")).toEqual(reached);
			expect(await engine().checkComputer({ id: laptop.id, at: laptop.addresses[0]! })).toEqual(reached);
			computer("tower").turnOff();
			expect(await check("Work tower")).toEqual({ state: "unreachable" });
			computer("laptop").revoke();
			expect(await check("Old laptop")).toEqual({ state: "refused" });
		});

		test("pairs a revoked computer anew by a new link, keeping its place and name", async () => {
			const { id } = await named("Old laptop");
			await engine().addComputer({ link: computer("laptop").link(), name: "" });
			expect(await named("Old laptop")).toMatchObject({ id });
			expect((await check("Old laptop")).state).toBe("reachable");
		});

		test("adds nothing for a link it cannot use, and says why", async () => {
			const before = await list();
			await expect(engine().addComputer({ link: "not a link", name: "" })).rejects.toThrow(NOT_A_LINK);
			const phone = computer("desk").link().replace(/#.*/, hash => `#${Buffer.from(Buffer.from(hash.slice(1), "base64url").toString().replace(`,"device":"computer"`, "")).toString("base64url")}`);
			await expect(engine().addComputer({ link: phone, name: "" })).rejects.toThrow(NOT_A_COMPUTER_LINK);
			const used = computer("spare").link();
			computer("spare").link();
			await expect(engine().addComputer({ link: used, name: "" })).rejects.toThrow(LINK_NOT_TAKEN);
			const gone = computer("gone").link();
			computer("gone").turnOff();
			await expect(engine().addComputer({ link: gone, name: "" })).rejects.toThrow(NO_ANSWER);
			expect(await list()).toEqual(before);
		});

		test("removes one, and leaves the other", async () => {
			const { id } = await named("Old laptop");
			expect((await engine().removeComputer({ id })).computers.map(each => each.name)).toEqual(["Work tower"]);
			await expect(engine().checkComputer({ id })).rejects.toThrow(NO_SUCH_COMPUTER);
		});
	});
}
