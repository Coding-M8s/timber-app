/**
 * Statements that a merge left outside the block they belong to: a name used
 * where it is not in scope, although some file declares it further in, and an
 * element standing alone as a statement. A side's text may bring such a thing
 * along, and every line of it still counts. Pure.
 */

import type { Tree } from "@lezer/common";
import type { Four } from "./check-lists";

interface Scope {
	names: Set<string>;
	outer: Scope | null;
}

const FUNCTIONS = new Set(["ArrowFunction", "FunctionExpression", "FunctionDeclaration", "MethodDeclaration", "Property", "ClassExpression"]);
const SCOPES = new Set([...FUNCTIONS, "Block", "ForStatement", "CatchClause", "SwitchBody", "ClassDeclaration"]);
/** A declaration whose own name stands in the scope around it, not in the one it opens. */
const NAMED_OUTSIDE = new Set(["FunctionDeclaration", "ClassDeclaration"]);
/** Where a name is no use of a value in this file. */
const NO_USE = new Set(["ImportDeclaration", "TypeofType"]);

/** The globals of JavaScript, and the common ones of the web, Bun, and Node: a fixed set, so that the answer is the same wherever it runs. */
const GLOBALS = new Set(`
	AggregateError Array ArrayBuffer Atomics BigInt BigInt64Array BigUint64Array Boolean DataView Date Error EvalError FinalizationRegistry Float32Array Float64Array
	Function Infinity Int16Array Int32Array Int8Array Intl JSON Map Math NaN Number Object Promise Proxy RangeError ReferenceError Reflect RegExp Set SharedArrayBuffer
	String Symbol SyntaxError TypeError URIError Uint16Array Uint32Array Uint8Array Uint8ClampedArray WeakMap WeakRef WeakSet arguments decodeURI decodeURIComponent
	encodeURI encodeURIComponent escape eval globalThis isFinite isNaN parseFloat parseInt undefined unescape
	AbortController AbortSignal Audio Blob BroadcastChannel CSS CustomEvent DOMException DOMParser DOMRect Document Element Event EventSource EventTarget File
	FileReader FormData HTMLButtonElement HTMLElement HTMLInputElement HTMLTextAreaElement Headers Image IntersectionObserver KeyboardEvent MessageChannel
	MouseEvent MutationObserver Node NodeFilter Notification Range ReadableStream Request ResizeObserver Response Selection TextDecoder TextEncoder
	TransformStream URL URLSearchParams WebSocket WheelEvent Window Worker WritableStream XMLHttpRequest addEventListener alert atob btoa cancelAnimationFrame
	clearInterval clearTimeout close confirm console crypto customElements devicePixelRatio dispatchEvent document fetch focus frames getComputedStyle
	getSelection history indexedDB innerHeight innerWidth localStorage location matchMedia name navigator open origin parent performance postMessage print
	prompt queueMicrotask removeEventListener requestAnimationFrame requestIdleCallback screen scroll scrollBy scrollTo scrollX scrollY self sessionStorage
	setInterval setTimeout status stop structuredClone top window
	Buffer Bun HTMLRewriter Loader __dirname __filename clearImmediate exports global module process require setImmediate
`.trim().split(/\s+/));

interface Seen {
	defined: Set<string>;
	uses: { name: string; scope: Scope }[];
	elements: number;
}

interface Walk extends Seen {
	text: string;
	scope: Scope;
	/** The names of the nodes around the one being read, outermost first. */
	around: string[];
	/** Function scopes, where `var` lands. */
	functions: Scope[];
}

/** Which scope a definition read now binds its name in. */
function ownerOf(walk: Walk, from: number): Scope {
	const parent = walk.around.at(-1) ?? "";
	if (NAMED_OUTSIDE.has(parent)) return walk.scope.outer ?? walk.scope;
	const isVar = parent === "VariableDeclaration" && walk.text.slice(0, from).trimEnd().endsWith("var");
	return isVar ? walk.functions.at(-1)! : walk.scope;
}

/** `{ name }` in an object takes the value of the name. */
function isShorthand(walk: Walk, from: number, to: number): boolean {
	return walk.around.at(-1) === "Property" && walk.around.at(-2) === "ObjectExpression"
		&& /[{,]\s*$/.test(walk.text.slice(Math.max(0, from - 40), from)) && /^\s*[,}]/.test(walk.text.slice(to, to + 40));
}

/** `export { a as b }` uses a, and `export { a } from "x"` uses nothing here. */
function isExportedAs(walk: Walk, from: number): boolean {
	return walk.around.at(-1) === "ExportGroup" && /\bas\s+$/.test(walk.text.slice(Math.max(0, from - 20), from));
}

function note(walk: Walk, node: string, from: number, to: number): void {
	const name = () => walk.text.slice(from, to);
	if (node === "VariableDefinition") {
		const owner = ownerOf(walk, from);
		owner.names.add(name());
		walk.defined.add(name());
	}
	const used = node === "VariableName" && !walk.around.some(one => NO_USE.has(one)) && !isExportedAs(walk, from);
	if (used || (node === "PropertyDefinition" && isShorthand(walk, from, to))) walk.uses.push({ name: name(), scope: walk.scope });
	if (node === "JSXElement" && walk.around.at(-1) === "ExpressionStatement") walk.elements++;
}

function read(text: string, tree: Tree): Seen {
	const top: Scope = { names: new Set(), outer: null };
	const walk: Walk = { text, scope: top, around: [], functions: [top], defined: new Set(), uses: [], elements: 0 };
	tree.iterate({
		enter: node => {
			const { name } = node;
			if (SCOPES.has(name)) {
				walk.scope = { names: new Set(), outer: walk.scope };
				if (FUNCTIONS.has(name)) walk.functions.push(walk.scope);
			}
			note(walk, name, node.from, node.to);
			walk.around.push(name);
		},
		leave: node => {
			walk.around.pop();
			if (FUNCTIONS.has(node.name)) walk.functions.pop();
			if (SCOPES.has(node.name)) walk.scope = walk.scope.outer!;
		},
	});
	return walk;
}

function bound(name: string, scope: Scope | null): boolean {
	for (let at = scope; at; at = at.outer) if (at.names.has(name)) return true;
	return false;
}

/** How often each name is used where no scope has it. */
function unbound(seen: Seen): Map<string, number> {
	const found = new Map<string, number>();
	for (const { name, scope } of seen.uses) if (!bound(name, scope)) found.set(name, (found.get(name) ?? 0) + 1);
	return found;
}

export function outOfPlace(texts: Four<string>, trees: Four<Tree>): string | null {
	const merged = read(texts[3], trees[3]);
	const loose = unbound(merged);
	if (loose.size === 0 && merged.elements === 0) return null;
	const inputs = [0, 1, 2].map(index => read(texts[index]!, trees[index]!));
	if (merged.elements > inputs[0]!.elements) return "The merge would leave an element standing alone as a statement.";
	const had = unbound(inputs[0]!);
	for (const name of loose.keys()) {
		// What base used from outside its scopes, or a runtime has, is a global that a scope also names.
		if (!had.has(name) && !GLOBALS.has(name) && inputs.some(one => one.defined.has(name))) return `The merge would use "${name}" where it is not in scope.`;
	}
	return null;
}
