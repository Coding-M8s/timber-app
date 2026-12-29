// The built cases as plain files (issue 1537). The answers lie apart from the inputs, so that a merge under
// test is never near what landed: inputs/ holds what a merge may see, answers/ everything else.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { MergeInput } from "../../src/shared/landing";
import type { CaseAnswer, CaseInput, CaseKind, Cases } from "./types";

const SIDES = ["base", "ours", "theirs"] as const;
type Side = (typeof SIDES)[number];

interface InputIndex {
	id: string;
	kind: CaseKind;
	files: { path: string; missing: Side[] }[];
}

interface AnswerIndex extends Pick<Cases, "main" | "cleanPairs" | "left" | "people"> {
	answers: { id: string; commit: string; ci: string; files: { path: string; missing: boolean }[] }[];
}

function write(path: string, text: string): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, text);
}

/** What the indexes hold beside the cases. */
type Rest = Pick<Cases, "main" | "cleanPairs" | "left" | "people">;

export interface CaseWriter {
	/** Writes one case's files at once, and keeps only what the indexes say of it. */
	add(input: CaseInput, answer: CaseAnswer): void;
	count(kind: CaseKind): number;
	/** The landed commits, each once. */
	commits(): string[];
	/** Writes the indexes and moves the whole to `folder`. `ci` says what CI said of a case's commit. */
	finish(folder: string, rest: Rest, ci: (answer: { commit: string; ci: string }) => string): void;
	discard(): void;
}

/** Writes into `temporary` and renames at the end, so that a stopped build leaves no half a cache. */
export function caseWriter(temporary: string): CaseWriter {
	rmSync(temporary, { recursive: true, force: true });
	const [inputs, answers] = [join(temporary, "inputs"), join(temporary, "answers")];
	const index: InputIndex[] = [];
	const indexed: AnswerIndex["answers"] = [];
	return {
		add: (input, answer) => {
			for (const file of input.files) {
				for (const side of SIDES) if (file[side] !== null) write(join(inputs, input.id, side, file.path), file[side]);
			}
			for (const file of answer.files) if (file.text !== null) write(join(answers, answer.id, file.path), file.text);
			index.push({ id: input.id, kind: input.kind, files: input.files.map(file => ({ path: file.path, missing: SIDES.filter(side => file[side] === null) })) });
			const { id, commit, ci, files } = answer;
			indexed.push({ id, commit, ci, files: files.map(file => ({ path: file.path, missing: file.text === null })) });
		},
		count: kind => index.filter(each => each.kind === kind).length,
		commits: () => [...new Set(indexed.map(answer => answer.commit))],
		finish: (folder, { main, cleanPairs, left, people }, ci) => {
			for (const answer of indexed) answer.ci = ci(answer);
			const all: AnswerIndex = { main, cleanPairs, left, people, answers: indexed };
			write(join(inputs, "inputs.json"), JSON.stringify(index));
			write(join(answers, "answers.json"), JSON.stringify(all));
			rmSync(folder, { recursive: true, force: true });
			renameSync(temporary, folder);
		},
		discard: () => rmSync(temporary, { recursive: true, force: true }),
	};
}

function inputFile(folder: string, { path, missing }: InputIndex["files"][number]): MergeInput {
	const [base, ours, theirs] = SIDES.map(side => (missing.includes(side) ? null : readFileSync(join(folder, side, path), "utf8"))) as [string | null, string | null, string | null];
	return { path, base, ours, theirs };
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;

/** The entry of a case's index, which must be there. */
function entryOf<T>(entries: Map<string, T>, id: string): T {
	const entry = entries.get(id);
	if (!entry) throw new Error(`There is no case ${id}`);
	return entry;
}

/** The cases stored in `folder`, or null when there are none. */
export function readCases(folder: string, clone: string): Cases | null {
	if (!existsSync(folder)) return null;
	const [inputs, answers] = [join(folder, "inputs"), join(folder, "answers")];
	const { main, cleanPairs, left, people, answers: indexed } = readJson<AnswerIndex>(join(answers, "answers.json"));
	const index = readJson<InputIndex[]>(join(inputs, "inputs.json"));
	const inputsById = new Map(index.map(each => [each.id, each]));
	const answersById = new Map(indexed.map(each => [each.id, each]));
	return {
		main,
		clone,
		inputs: index.map(({ id, kind }) => ({ id, kind })),
		input: id => {
			const { kind, files } = entryOf(inputsById, id);
			return { id, kind, files: files.map(file => inputFile(join(inputs, id), file)) };
		},
		answer: id => {
			const { commit, ci, files } = entryOf(answersById, id);
			return { id, commit, ci, files: files.map(({ path, missing }) => ({ path, text: missing ? null : readFileSync(join(answers, id, path), "utf8") })) };
		},
		cleanPairs,
		left,
		people,
	};
}
