// The functions of a source file, and a copy of the file that says which of them ran (docs/test-records.md).
// Both the recorder and whoever reads its map use this, so a function has the same number in each.
// Parsed with the parser Vite builds with (Oxc), which knows all of TypeScript.
import { parseSync } from "vite";
import { positions } from "../source-positions";
import { HIT } from "./journal";

/**
 * A function body's range, lines and columns from 1, the end just past its
 * last character: [line, column, endLine, endColumn, name]. The parameters and
 * the signature are not in it: they belong to what surrounds the function.
 */
export type FunctionRange = [line: number, column: number, endLine: number, endColumn: number, name: string];


export interface Instrumented {
	/** In the order of their numbers, which start at 1. */
	functions: FunctionRange[];
	/** The source with a call at the start of each function body, and one before the file's first statement. No line is moved. */
	code: string;
}

/** A node of the syntax tree, as far as this reads one. */
export interface Node {
	type: string;
	start: number;
	end: number;
	body?: unknown;
	[key: string]: unknown;
}

const SOURCE = /\.[cm]?[jt]sx?$/;

/** Whether this is a file the recorder can follow by function: JavaScript or TypeScript. */
export const isSource = (file: string): boolean => SOURCE.test(file);

const isNode = (value: unknown): value is Node => typeof (value as Partial<Node> | null)?.type === "string";

const FUNCTIONS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

/** The name a node is known by, or "". */
const named = (node: unknown): string => (isNode(node) && typeof node.name === "string" ? node.name : "");

type Found = (body: Node, name: string, depth: number, node: Node) => void;

/** One node: its body, when it is a function with one, and then what is in it. */
function visit(node: Node, found: Found, depth: number, name: string): void {
	if (FUNCTIONS.has(node.type) && isNode(node.body)) found(node.body, named(node.id) || name, depth, node);
	const given = named(node.id) || named(node.key);
	for (const child of Object.values(node)) if (typeof child === "object" && child !== null) walk(child, found, depth + 1, given);
}

/** The body of each function in the tree under `value`, outermost first in source order, with a name for a person to read and how deep it lies. */
function walk(value: unknown, found: Found, depth = 0, name = ""): void {
	if (Array.isArray(value)) for (const item of value) walk(item, found, depth, name);
	else if (isNode(value)) visit(value, found, depth, name);
}

/** A function with a body: its node, its body, the name it is known by, and how deep in the tree it lies. */
export interface FunctionNode { node: Node; body: Node; name: string; depth: number }

/** The functions of a parsed program, in the order of the numbers `instrument` gives them, from 1. */
export function functionsIn(program: unknown): FunctionNode[] {
	const found: FunctionNode[] = [];
	walk(program, (body, name, depth, node) => found.push({ node, body, name, depth }));
	return found;
}

interface Insertion { at: number; text: string; closes: boolean; depth: number }

/** The calls a function body gets: at the start of a block, or around an arrow function's expression. */
function insertions(body: Node, call: string, depth: number): Insertion[] {
	if (body.type === "BlockStatement" || body.type === "FunctionBody") return [{ at: body.start + 1, text: `${call};`, closes: false, depth }];
	return [{ at: body.start, text: `(${call},`, closes: false, depth }, { at: body.end, text: ")", closes: true, depth }];
}
/** At one offset, what closes comes first, innermost first, then what opens, outermost first. */
const inOrder = (a: Insertion, b: Insertion): number =>
	a.at - b.at || Number(b.closes) - Number(a.closes) || (a.closes ? b.depth - a.depth : a.depth - b.depth);

function apply(source: string, inserted: Insertion[]): string {
	let code = "";
	let done = 0;
	for (const { at, text } of [...inserted].sort(inOrder)) {
		code += source.slice(done, at) + text;
		done = at;
	}
	return code + source.slice(done);
}

/**
 * The functions of `source` and its instrumented copy, `file` being the path
 * the calls name. Null when the parser did not understand all of it: such a
 * file is only followed as a whole.
 */
export function instrument(source: string, file: string): Instrumented | null {
	if (!isSource(file)) return null;
	const parsed = parseSync(file, source);
	if (parsed.errors.length > 0) return null;
	const position = positions(source);
	const functions: FunctionRange[] = [];
	const inserted: Insertion[] = [];
	for (const { body, name, depth } of functionsIn(parsed.program)) {
		functions.push([...position(body.start), ...position(body.end), name]);
		inserted.push(...insertions(body, `globalThis.${HIT}?.(${JSON.stringify(file)},${functions.length})`, depth));
	}
	// Before the first statement, so that a file that throws while it loads is still told of, and after the comments
	// and directives, which must stay first.
	const load = `globalThis.${HIT}?.(${JSON.stringify(file)},0);`;
	const first = (parsed.program.body as unknown as (Node & { directive?: unknown })[]).find(statement => statement.directive === undefined || statement.directive === null);
	if (!first) return { functions, code: `${apply(source, inserted)}\n;${load}\n` };
	inserted.push({ at: first.start, text: `;${load}`, closes: false, depth: -1 });
	return { functions, code: apply(source, inserted) };
}
