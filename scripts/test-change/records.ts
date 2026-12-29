// The test map as choosing asks it (issue 1509; docs/test-change.md): which tests ran a function, read a path,
// used a build, or load a sheet.
import type { ListField, TestMap, TestRecord } from "../record/format";

export class Records {
	readonly tests: [string, TestRecord][];
	private readonly loading = new Map<string, string[]>();
	private readonly running = new Map<string, Map<number, string[]>>();
	private readonly holding = new Map<ListField, Map<string, string[]>>();
	private harnessed: Set<string> | null = null;

	constructor(readonly map: TestMap) {
		this.tests = Object.entries(map.tests);
		for (const [test, record] of this.tests) {
			for (const [file, numbers] of Object.entries(record.ran ?? {})) this.ran(test, file, numbers);
		}
	}

	private ran(test: string, file: string, numbers: number[]): void {
		this.loading.set(file, [...(this.loading.get(file) ?? []), test]);
		const functions = this.running.get(file) ?? new Map<number, string[]>();
		this.running.set(file, functions);
		for (const number of numbers) functions.set(number, [...(functions.get(number) ?? []), test]);
	}

	/** The tests that loaded a file whose functions are followed. */
	loaders(file: string): string[] {
		return this.loading.get(file) ?? [];
	}

	/** The tests that ran function `number` of a file. */
	runners(file: string, number: number): string[] {
		return this.running.get(file)?.get(number) ?? [];
	}

	/** The tests whose record names `value` in a field. */
	naming(field: ListField, value: string): string[] {
		let index = this.holding.get(field);
		if (!index) {
			index = new Map();
			for (const [test, record] of this.tests) for (const entry of record[field] ?? []) index.set(entry, [...(index.get(entry) ?? []), test]);
			this.holding.set(field, index);
		}
		return index.get(value) ?? [];
	}

	/** The builds whose record `has` what is asked. */
	builds(has: (build: TestMap["builds"][string]) => boolean): string[] {
		return Object.entries(this.map.builds).filter(([, build]) => has(build)).map(([name]) => name);
	}

	/** The tests whose pages come from a build. */
	using(build: string): string[] {
		return this.naming("builds", build);
	}

	/** The files every test reads: the harness, which says nothing about a test of its own. */
	harness(): Set<string> {
		if (this.harnessed) return this.harnessed;
		const [first, ...rest] = this.tests.map(([, record]) => record.files ?? []).filter(files => files.length > 0);
		const shared = new Set(first ?? []);
		for (const files of rest) {
			const held = new Set(files);
			for (const file of shared) if (!held.has(file)) shared.delete(file);
		}
		return (this.harnessed = shared);
	}
}
