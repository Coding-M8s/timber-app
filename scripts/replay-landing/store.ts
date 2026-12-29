// The built cases as plain files (issue 1537). The answers lie apart from the inputs, so that a merge under
// test is never near what landed: inputs/ holds what a merge may see, answers/ everything else.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { MergeInput } from "../../src/shared/landing";
import type { CaseAnswer, CaseKind, Cases } from "./types";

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

function writeInputs(folder: string, cases: Cases): void {
	const index: InputIndex[] = cases.inputs.map(input => ({
		id: input.id,
		kind: input.kind,
		files: input.files.map(file => ({ path: file.path, missing: SIDES.filter(side => file[side] === null) })),
	}));
	for (const input of cases.inputs) {
		for (const file of input.files) {
			for (const side of SIDES) if (file[side] !== null) write(join(folder, input.id, side, file.path), file[side]);
		}
	}
	write(join(folder, "inputs.json"), JSON.stringify(index));
}

function writeAnswers(folder: string, cases: Cases): void {
	const { main, cleanPairs, left, people } = cases;
	const index: AnswerIndex = {
		main,
		cleanPairs,
		left,
		people,
		answers: [...cases.answers.values()].map(({ id, commit, ci, files }) => ({ id, commit, ci, files: files.map(file => ({ path: file.path, missing: file.text === null })) })),
	};
	for (const answer of cases.answers.values()) {
		for (const file of answer.files) if (file.text !== null) write(join(folder, answer.id, file.path), file.text);
	}
	write(join(folder, "answers.json"), JSON.stringify(index));
}

/** Writes beside `folder` and renames at the end, so that a stopped build leaves no half a cache. */
export function writeCases(folder: string, cases: Cases): void {
	const temporary = `${folder}.tmp-${process.pid}`;
	rmSync(temporary, { recursive: true, force: true });
	writeInputs(join(temporary, "inputs"), cases);
	writeAnswers(join(temporary, "answers"), cases);
	rmSync(folder, { recursive: true, force: true });
	renameSync(temporary, folder);
}

function inputFile(folder: string, { path, missing }: InputIndex["files"][number]): MergeInput {
	const [base, ours, theirs] = SIDES.map(side => (missing.includes(side) ? null : readFileSync(join(folder, side, path), "utf8"))) as [string | null, string | null, string | null];
	return { path, base, ours, theirs };
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;

/** The cases stored in `folder`, or null when there are none. */
export function readCases(folder: string, clone: string): Cases | null {
	if (!existsSync(folder)) return null;
	const [inputs, answers] = [join(folder, "inputs"), join(folder, "answers")];
	const { main, cleanPairs, left, people, answers: indexed } = readJson<AnswerIndex>(join(answers, "answers.json"));
	const read = indexed.map(({ id, commit, ci, files }): [string, CaseAnswer] => [
		id,
		{ id, commit, ci, files: files.map(({ path, missing }) => ({ path, text: missing ? null : readFileSync(join(answers, id, path), "utf8") })) },
	]);
	return {
		main,
		clone,
		inputs: readJson<InputIndex[]>(join(inputs, "inputs.json")).map(({ id, kind, files }) => ({ id, kind, files: files.map(file => inputFile(join(inputs, id), file)) })),
		answers: new Map(read),
		cleanPairs,
		left,
		people,
	};
}
