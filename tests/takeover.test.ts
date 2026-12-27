import { describe, expect, test } from "bun:test";
import { CUT_SHORT, type Takeover, createTakeovers, whyUnfinished, withoutSwitch } from "../src/shared/takeover";

interface Kept {
	history: string[];
	pending?: string;
	failed?: string;
	handover?: string;
}

const BEFORE: Kept = { history: ["Codex"], failed: "An earlier one." };
const PENDING: Kept = { history: ["Codex"], pending: "Claude Code" };
const DONE: Kept = { history: ["Codex", "Claude Code"], handover: "the work" };

const broken = async (): Promise<never> => {
	throw new Error("The disk is full.");
};

/** One takeover whose steps a test drives, with what was called, in order. */
function scene(change: Partial<Takeover<Kept>> = {}) {
	const steps: string[] = [];
	let kept: Kept | null = BEFORE;
	const takeovers = createTakeovers();
	const takeover: Takeover<Kept> = {
		key: "worker",
		to: "Claude Code",
		before: BEFORE,
		pending: PENDING,
		save: async record => {
			steps.push("save");
			kept = record;
		},
		done: handover => ({ history: ["Codex", "Claude Code"], handover }),
		close: async () => {
			steps.push("close");
			return null;
		},
		handover: async () => {
			steps.push("handover");
			return "the work";
		},
		start: async handover => {
			steps.push(`start with ${handover}`);
			return null;
		},
		place: {
			started: async () => void steps.push("place started"),
			failed: async message => void steps.push(`place failed: ${message}`),
			undo: async () => void steps.push("place undone"),
		},
		tell: async () => void steps.push(`told of ${takeovers.to("worker")}`),
		...change,
	};
	return { steps, takeover, run: () => takeovers.run(takeover), kept: () => kept, switching: () => takeovers.to("worker") };
}

describe("a takeover", () => {
	test("saves it as pending, closes, writes the handover, starts, and keeps who took over", async () => {
		const one = scene();
		expect(await one.run()).toBeNull();
		expect(one.steps).toEqual(["save", "told of Claude Code", "close", "handover", "start with the work", "save", "place started"]);
		expect(one.kept()).toEqual(DONE);
		expect(one.switching()).toBeUndefined();
	});

	test("runs closing to starting inside what it is given, such as the crew plan's turn", async () => {
		const one = scene();
		one.takeover.around = async run => {
			one.steps.push("turn begins");
			try {
				return await run();
			} finally {
				one.steps.push("turn ends");
			}
		};
		await one.run();
		expect(one.steps).toEqual(["save", "told of Claude Code", "turn begins", "close", "handover", "start with the work", "turn ends", "save", "place started"]);
	});

	test("closes nothing where it cannot be saved as pending", async () => {
		const one = scene({ save: broken });
		expect(await one.run()).toBe("The switch could not be saved (The disk is full.).");
		expect(one.steps).toEqual(["place undone"]);
		expect(one.switching()).toBeUndefined();
	});

	test("puts the record back where nothing was closed", async () => {
		const one = scene({ close: async () => "It went on." });
		expect(await one.run()).toBe("It went on.");
		expect(one.steps).toEqual(["save", "told of Claude Code", "save", "place undone"]);
		expect(one.kept()).toEqual(BEFORE);
		expect(one.switching()).toBeUndefined();
	});

	test.each<[string, Partial<Takeover<Kept>>]>([
		["closing throws", { close: broken }],
		["the handover cannot be written", { handover: broken }],
		["starting is refused", { start: async () => "The disk is full." }],
		["starting throws", { start: broken }],
		["what it runs inside throws", { around: broken }],
	])("is a start that failed, and stays unfinished, where %s", async (_where, change) => {
		const one = scene(change);
		expect(await one.run()).toBe("The disk is full.");
		expect(one.kept()).toEqual({ ...PENDING, failed: "The disk is full." });
		expect(one.steps.at(-1)).toBe("place failed: The disk is full.");
		expect(one.steps.filter(step => step.startsWith("place"))).toHaveLength(1);
		expect(one.switching()).toBeUndefined();
	});

	test.each<[string, Partial<Takeover<Kept>>, string | null, string]>([
		["ran", {}, null, "place started"],
		["closed nothing", { close: async () => "It went on." }, "It went on.", "place undone"],
		["did not start", { start: async () => "No." }, "No.", "place failed: No."],
	])("answers the same, and settles the claim, where one that %s cannot be saved", async (_how, change, answer, settle) => {
		const one = scene(change);
		let saves = 0;
		one.takeover.save = async () => {
			if ((saves += 1) > 1) await broken();
		};
		expect(await one.run()).toBe(answer);
		expect(saves).toBe(2);
		expect(one.steps.at(-1)).toBe(settle);
		expect(one.switching()).toBeUndefined();
	});

	test("goes on where it cannot be told of", async () => {
		const one = scene({ tell: broken });
		expect(await one.run()).toBeNull();
		expect(one.kept()).toEqual(DONE);
	});

	test("is not left as running where settling its claim throws", async () => {
		const one = scene({ place: { started: broken, failed: broken, undo: broken } });
		await expect(one.run()).rejects.toThrow("The disk is full.");
		expect(one.switching()).toBeUndefined();
	});

	test("needs no claim", async () => {
		const one = scene();
		delete one.takeover.place;
		expect(await one.run()).toBeNull();
		expect(one.kept()).toEqual(DONE);
	});
});

describe("what is read of one that did not finish", () => {
	test("says why, or else that the app closed first", () => {
		expect(whyUnfinished({ failed: "No." })).toBe("No.");
		expect(whyUnfinished({})).toBe(CUT_SHORT);
	});

	test("is dropped from the record, and the rest kept", () => {
		expect(withoutSwitch({ ...PENDING, failed: "No.", handover: "the work" })).toEqual({ history: ["Codex"], handover: "the work" });
	});
});
