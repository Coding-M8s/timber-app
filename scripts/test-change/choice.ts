// What choosing keeps while it goes through a change (issue 1509; docs/test-change.md): the change, the map,
// and the tests picked so far with why.
import type { TestMap } from "../record/format";
import { type Project, isCode } from "./project";
import { Records } from "./records";

/** A path that differs between where the change starts and the working tree. */
export interface Change {
	path: string;
	status: "added" | "removed" | "changed";
}

/** How likely a picked test is to fail, from most: itself changed, what it uses changed, one of a kind, anything more. */
export const Tier = { changed: 0, direct: 1, smoke: 2, broad: 3 } as const;
export type TierNumber = (typeof Tier)[keyof typeof Tier];

export interface Picked {
	file: string;
	tier: TierNumber;
	reasons: string[];
	/** The tier by every reason but that the file itself changed, when there is one: `--quick` asks it. */
	otherwise?: TierNumber;
}

export interface Input {
	map: TestMap;
	changes: Change[];
	project: Project;
	/** The test files there are now. */
	tests: string[];
	/** How long a test file usually takes, in milliseconds. */
	weight: (file: string) => number;
}

export class Choosing {
	readonly records: Records;
	private readonly picks = new Map<string, { tier: TierNumber; reasons: Set<string>; otherwise?: TierNumber }>();
	/** The changed path being followed: that a test reads itself says no more than that it changed. */
	following = "";
	private readonly present: Set<string>;
	private readonly texts = new Map<string, string>();
	/** Exported names whose value changed, not yet followed to who imports them. */
	readonly exported: [file: string, name: string][] = [];
	/** Source files whose change can be seen at run time, and new ones: one of the tests loading each is run. */
	readonly runtime = new Set<string>();

	/** `records` is the index of the map, which is costly to make: another choosing on the same map shares it. */
	constructor(readonly input: Input, records = new Records(input.map)) {
		this.records = records;
		this.present = new Set(input.tests);
	}

	get project(): Project {
		return this.input.project;
	}

	add(tests: string | string[], tier: TierNumber, reason: string): void {
		for (const test of Array.isArray(tests) ? tests : [tests]) {
			if (!this.present.has(test)) continue;
			const pick = this.picks.get(test) ?? { tier, reasons: new Set<string>() };
			if (tier < pick.tier) pick.tier = tier;
			this.noteOtherwise(pick, test, tier);
			pick.reasons.add(reason);
			this.picks.set(test, pick);
		}
	}

	private noteOtherwise(pick: { otherwise?: TierNumber }, test: string, tier: TierNumber): void {
		if (tier === Tier.changed || test === this.following) return;
		pick.otherwise = Math.min(tier, pick.otherwise ?? tier) as TierNumber;
	}

	/** The quickest of these tests that is still there. */
	cheapest(tests: string[]): string | undefined {
		return tests.filter(test => this.present.has(test)).sort((a, b) => this.input.weight(a) - this.input.weight(b) || a.localeCompare(b))[0];
	}

	/** A test's own text and that of the support files and scripts it reads, the harness apart. */
	text(test: string): string {
		let text = this.texts.get(test);
		if (text === undefined) {
			const harness = this.records.harness();
			const read = (this.input.map.tests[test]?.files ?? []).filter(file => /^(tests\/support|scripts)\//.test(file) && isCode(file) && !harness.has(file));
			text = [test, ...read].map(file => this.project.tree.after(file) ?? "").join("\n");
			this.texts.set(test, text);
		}
		return text;
	}

	/** The picks, most likely to fail first and then quickest. */
	picked(): Picked[] {
		return [...this.picks].map(([file, { reasons, ...pick }]) => ({ file, ...pick, reasons: [...reasons] }))
			.sort((a, b) => a.tier - b.tier || this.input.weight(a.file) - this.input.weight(b.file) || a.file.localeCompare(b.file));
	}
}
