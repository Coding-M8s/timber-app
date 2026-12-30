// The pure parts of a landing (issue 1537): the order, the search for the breaking branch, and its words.
import { describe, expect, test } from "bun:test";
import { squashed } from "../src/bun/landing-combine";
import { describeSetAside, landingPullRequestCommand, landingPullRequestText, landingWorktreeCommand } from "../src/shared/landing";
import { type OrderInput, landingOrder, orderCost } from "../src/shared/landing-order";
import { findBreaker } from "../src/shared/landing-search";

/** Numbers in [0, 1) that are the same for the same seed. */
function random(seed: number): () => number {
	let state = seed;
	return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

function graph(seed: number, size: number, density: number): OrderInput {
	const next = random(seed);
	const branches = Array.from({ length: size }, (_, index) => `b${index}`);
	const conflicts = [];
	for (let a = 0; a < size; a++) {
		for (let b = a + 1; b < size; b++) {
			if (next() < density) conflicts.push({ branch: branches[b]!, with: branches[a]!, files: ["f0", "f1", "f2"].filter(() => next() < 0.5).concat("f3") });
		}
	}
	const dependsOn = new Map<string, string[]>();
	// A chain or two: a later branch built on an earlier one.
	for (let index = 1; index < size; index++) if (next() < 0.15) dependsOn.set(branches[index]!, [branches[Math.floor(next() * index)]!]);
	return { branches, conflicts, dependsOn };
}

const respects = (input: OrderInput, order: string[]) =>
	order.every((name, at) => (input.dependsOn?.get(name) ?? []).every(other => order.indexOf(other) < at));

function* permutations(left: string[], done: string[] = []): Generator<string[]> {
	if (left.length === 0) yield done;
	for (const name of left) yield* permutations(left.filter(other => other !== name), [...done, name]);
}

describe("the landing order", () => {
	test("is as cheap as the cheapest of every order, and of those the first by input", () => {
		for (let seed = 1; seed <= 40; seed++) {
			const input = graph(seed, 6, 0.4);
			let best: string[] | null = null;
			// Permutations come in input order, so the first of the cheapest is the lexicographically first.
			for (const order of permutations([...input.branches])) {
				if (respects(input, order) && (best === null || orderCost(input, order) < orderCost(input, best))) best = order;
			}
			const found = landingOrder(input);
			expect(respects(input, found)).toBe(true);
			expect(orderCost(input, found)).toBe(orderCost(input, best!));
		}
	});

	test("the heuristic for large groups stays close to the exact order", () => {
		let exact = 0;
		let heuristic = 0;
		for (let seed = 100; seed < 130; seed++) {
			const input = graph(seed, 11, 0.3);
			const quick = landingOrder(input, 1);
			expect(respects(input, quick)).toBe(true);
			const meetings = (order: string[]) => Math.floor(orderCost(input, order) / 1_000_000);
			exact += meetings(landingOrder(input));
			heuristic += meetings(quick);
			expect(meetings(quick) - meetings(landingOrder(input))).toBeLessThanOrEqual(1);
		}
		expect(heuristic).toBeLessThanOrEqual(exact * 1.05);
	});

	test("gives the same answer for the same input, for 20 branches", () => {
		const input = graph(7, 20, 0.2);
		const order = landingOrder(input);
		expect(order).toHaveLength(20);
		expect(respects(input, order)).toBe(true);
		expect(landingOrder(input)).toEqual(order);
	});

	test("without conflicts it is the order chosen, with a branch built on a later one after it", () => {
		expect(landingOrder({ branches: ["a", "b", "c"], conflicts: [] })).toEqual(["a", "b", "c"]);
		expect(landingOrder({ branches: ["a", "b", "c"], conflicts: [], dependsOn: new Map([["a", ["c"]]]) })).toEqual(["b", "c", "a"]);
	});
});

describe("the search for the breaking branch", () => {
	const names = ["a", "b", "c", "d", "e", "f", "g", "h"];
	/** A check that fails once every branch of one set is in. */
	const probe = (...broken: string[][]) => async (chosen: readonly string[]) => !broken.some(set => set.every(name => chosen.includes(name)));

	test("finds a branch that breaks alone", async () => {
		expect(await findBreaker({ branches: names, probe: probe(["e"]) })).toEqual({ branch: "e", with: [] });
	});

	test("finds with whom a branch breaks, one or several", async () => {
		expect(await findBreaker({ branches: names, probe: probe(["b", "f"]) })).toEqual({ branch: "f", with: ["b"] });
		expect(await findBreaker({ branches: names, probe: probe(["a", "d", "g"]) })).toEqual({ branch: "g", with: ["a", "d"] });
	});

	test("counts a branch together with what it is built on", async () => {
		const dependsOn = new Map([["d", ["c"]]]);
		expect(await findBreaker({ branches: names, dependsOn, probe: probe(["c", "d"]) })).toEqual({ branch: "d", with: [] });
	});

	test("names the earliest known when a combination cannot be built", async () => {
		const inner = probe(["b", "f"]);
		const blame = await findBreaker({ branches: names, probe: async chosen => (chosen.length < 6 && chosen.includes("f") && chosen.length > 1 ? null : inner(chosen)) });
		expect(blame.branch).toBe("f");
		expect(blame.with).toContain("b");
	});
});

describe("how often the search asks", () => {
	const names = ["a", "b", "c", "d", "e", "f", "g", "h"];

	test("asks for certain only about the combination that decides, and about the branch alone", async () => {
		const asked: string[] = [];
		const blame = await findBreaker({
			branches: names,
			probe: async (chosen, sure) => {
				asked.push(`${chosen.join("")}${sure ? " for certain" : ""}`);
				return !chosen.includes("c");
			},
		});
		expect(blame).toEqual({ branch: "c", with: [] });
		expect(asked).toEqual(["abcd", "ab", "abc", "abc for certain", "c for certain"]);
	});

	test("does not blame a branch for a failure that is gone when asked for certain", async () => {
		// Once, a combination without the breaking branch fails by chance.
		let chance = true;
		const asked: string[] = [];
		const blame = await findBreaker({
			branches: names,
			probe: async (chosen, sure) => {
				asked.push(`${chosen.join("")}${sure ? " for certain" : ""}`);
				if (chosen.join("") === "abcd" && chance) {
					chance = false;
					return false;
				}
				return !chosen.includes("g");
			},
		});
		expect(blame).toEqual({ branch: "g", with: [] });
		expect(asked).toEqual(["abcd", "ab", "abc", "abcd for certain", "abcdef", "abcdefg", "abcdefg for certain", "g for certain"]);
	});
});

describe("the one commit of a branch", () => {
	const commit = (name: string, email: string) => ({ name, email, date: "2026-01-01T00:00:00Z", message: `By ${name}` });
	const owner = commit("Owner", "owner@example.invalid");
	const coauthors = (others: [string, string][]) => squashed([owner, owner, ...others.map(([name, email]) => commit(name, email))], "b").message.split("\n").filter(line => line.startsWith("Co-authored-by: "));

	test("keeps every person as a co-author, whatever their name holds", () => {
		const people: [string, string][] = [["Claude Dupont", "claude@example.invalid"], ["Ada Cursor", "ada@example.invalid"], ["Gemini Rossi", "g.rossi@example.invalid"], ["Grok Berg", "noreply-grok@example.invalid"], ["Sam", "1+sam@users.noreply.github.com"]];
		expect(coauthors(people)).toEqual(people.map(([name, email]) => `Co-authored-by: ${name} <${email}>`));
	});

	test("leaves out assistants and bots", () => {
		expect(coauthors([
			["Claude", "a@example.invalid"], ["Claude Code", "b@example.invalid"], ["Claude Opus 5", "c@example.invalid"], ["Claude Sonnet 5.6", "noreply@anthropic.com"],
			["Codex", "d@example.invalid"], ["ChatGPT", "e@example.invalid"], ["GitHub Copilot", "f@example.invalid"], ["Copilot", "198982749+Copilot@users.noreply.github.com"],
			["Cursor Agent", "cursoragent@cursor.com"], ["Gemini", "g@example.invalid"], ["Grok", "h@example.invalid"], ["dependabot[bot]", "49699333+dependabot[bot]@users.noreply.github.com"],
		])).toEqual([]);
	});
});

describe("the message of a branch's one commit", () => {
	const commit = (name: string, message: string) => ({ name, email: `${name.toLowerCase()}@example.invalid`, date: "2026-01-01T00:00:00Z", message });
	const message = (...commits: ReturnType<typeof commit>[]) => squashed(commits, "b").message;

	test("names every person once at the end, from the commits and from what they say, and no assistant", () => {
		expect(message(
			commit("Ann", "First\n\nWhy it is so.\n\nFixes: 12\nCo-Authored-By: Claude <noreply@anthropic.com>\nCo-authored-by: Bob <bob@example.invalid>"),
			commit("Ann", "Second\n\nco-authored-by: Cleo <cleo@example.invalid>\nCo-authored-by: Ann <ANN@example.invalid>"),
			commit("Bob", "Third\n\nCo-authored-by: Codex"),
		)).toBe("First\n\nWhy it is so.\n\n- Second\n- Third\n\nFixes: 12\nCo-authored-by: Bob <bob@example.invalid>\nCo-authored-by: Cleo <cleo@example.invalid>");
	});

	test("leaves a subject like a trailer, and names the branch when nothing is left", () => {
		expect(message(commit("Ann", "Fix: the thing"))).toBe("Fix: the thing");
		expect(message(commit("Ann", "Co-authored-by: Claude <noreply@anthropic.com>"))).toBe("Merge b");
	});
});

describe("a landing's words", () => {
	const main = { ref: "refs/remotes/origin/main", commit: "1".repeat(40) };

	test("names what landed and what was set aside, without this computer's folders", () => {
		const { title, body } = landingPullRequestText({
			landed: [{ branch: "one", commit: "2".repeat(40), merged: [{ path: "a.txt", rules: ["Kept both.", "Kept a, then b.."], objects: { base: null, ours: null, theirs: null, result: null } }] }, { branch: "two", commit: "3".repeat(40), merged: [] }],
			setAside: [{ branch: "three", reason: { kind: "uncommitted", worktree: "/home/someone/three" } }, { branch: "four", reason: { kind: "breaks-together", with: ["one"] } }],
			check: "make test",
			commit: "3".repeat(40),
		});
		expect(title).toBe("Mass-merge 2 finished branches");
		expect(body).toContain("- one (the merge decided a.txt: Kept both, Kept a, then b)\n- two");
		expect(body).toContain(`- four: ${describeSetAside({ kind: "breaks-together", with: ["one"] })}`);
		expect(body).toContain("`make test` passed");
		expect(body).not.toContain("/home/someone");
	});

	test("shows the commands that run", () => {
		expect(landingWorktreeCommand("/r", "landing/x", main.ref)).toBe("timber new --base refs/remotes/origin/main --no-setup --result-file <temporary file> --no-editor --no-agent -- landing/x");
		expect(landingPullRequestCommand({ worktree: "/w", main }, "A title", "")).toBe("timber pr --title 'A title' --base origin/main --result-file <temporary file> -- /w");
	});
});
