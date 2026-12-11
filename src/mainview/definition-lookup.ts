import type { SyntaxNode, SyntaxNodeRef, Tree } from "@lezer/common";
import { getStyleTags, tags } from "@lezer/highlight";

/**
 * Go to definition in the same file (F12, issue 754), from the syntax tree
 * the editor parses for coloring: no types and no language server. A name
 * is defined where the grammar tags it as a definition, or where a rule for
 * its language below says so, as for Python's assignments, which its
 * grammar leaves untagged. Pure, so it is tested on parsed text without a
 * window.
 */

/** Reads the text between two places of the document. */
export type ReadText = (from: number, to: number) => string;

/** A name in the text: an identifier, with PHP's `$` when it has one. */
const NAME = /^\$?[\p{L}_$][\p{L}\p{N}_$]*$/u;

/** Whether a text can be a name looked up: one identifier. */
export function isName(text: string): boolean {
	return NAME.test(text);
}

/** The name at a place, with where it lies, and whether it is a property, as `b` in `a.b`. */
export interface NameAt {
	name: string;
	from: number;
	to: number;
	property: boolean;
}

const DEFINITION = tags.definition(tags.name);
const tagSetHas = (node: SyntaxNodeRef, tag: typeof DEFINITION) => getStyleTags(node)?.tags.some(found => found.set.includes(tag)) ?? false;

/** A leaf that holds a name, not a keyword (whose node is named as its text), a string, or a comment. */
function nameNode(node: SyntaxNode | null, read: ReadText): NameAt | null {
	if (node === null || node.firstChild !== null || node.type.isError) return null;
	const text = read(node.from, node.to);
	if (!isName(text) || node.name === text) return null;
	return { name: text, from: node.from, to: node.to, property: tagSetHas(node, tags.propertyName) };
}

/** The name the cursor is on or just after, read from the syntax tree; null when there is none. */
export function nameAt(tree: Tree, read: ReadText, at: number): NameAt | null {
	return nameNode(tree.resolveInner(at, 1), read) ?? nameNode(tree.resolveInner(at, -1), read);
}

/** Whether a place lies in a comment or a string, by the tags of its node and the nodes around it. */
export function inCommentOrString(tree: Tree, at: number): boolean {
	for (let node: SyntaxNode | null = tree.resolveInner(at, 1); node !== null; node = node.parent) {
		if (tagSetHas(node, tags.comment) || tagSetHas(node, tags.string)) return true;
	}
	return false;
}

/**
 * A node that defines a name although its grammar does not tag it so: the
 * node's name, its parent's, maybe its grandparent's, and where it must
 * stand among its siblings. `first` takes only the first such child,
 * `before` one before a sibling of that name, and `after` one after.
 */
interface DefinitionRule {
	node: string;
	parent: string;
	grandparent?: string;
	first?: true;
	before?: string;
	after?: string;
}

const RULES: Readonly<Record<string, readonly DefinitionRule[]>> = {
	Python: [
		{ node: "VariableName", parent: "ParamList" },
		{ node: "VariableName", parent: "AssignStatement", before: "AssignOp" },
		{ node: "VariableName", parent: "ImportStatement", after: "import" },
		{ node: "VariableName", parent: "ForStatement", before: "in" },
		{ node: "VariableName", parent: "WithStatement", after: "as" },
	],
	Rust: ["StructItem", "EnumItem", "UnionItem", "TraitItem", "TypeItem"].map(parent => ({ node: "TypeIdentifier", parent, first: true } as DefinitionRule))
		.concat([{ node: "Identifier", parent: "MacroDefinition", first: true }]),
	Go: [{ node: "FieldName", parent: "MethodDecl" }],
	PHP: [
		{ node: "VariableName", parent: "Parameter" },
		{ node: "VariableName", parent: "AssignmentExpression", first: true, before: "AssignOp" },
		...["InterfaceDeclaration", "TraitDeclaration", "EnumDeclaration"].map(parent => ({ node: "Name", parent, first: true } as DefinitionRule)),
		{ node: "Name", parent: "VariableDeclarator", first: true },
		{ node: "VariableName", parent: "VariableDeclarator", first: true },
		{ node: "VariableName", parent: "Pair", grandparent: "ForSpec" },
		{ node: "VariableName", parent: "ForSpec", after: "as" },
		{ node: "Name", parent: "QualifiedName", grandparent: "NamespaceUseDeclaration" },
	],
};

const siblings = (node: SyntaxNode) => {
	const found: SyntaxNode[] = [];
	for (let child = node.parent?.firstChild ?? null; child !== null; child = child.nextSibling) found.push(child);
	return found;
};

/** Whether a node and its parents are named as the rule says. */
const namesHold = (rule: DefinitionRule, node: SyntaxNode) =>
	rule.node === node.name && rule.parent === node.parent?.name && (rule.grandparent === undefined || rule.grandparent === node.parent.parent?.name);

/** Whether a node stands among its siblings where the rule says. */
function placeHolds(rule: DefinitionRule, node: SyntaxNode): boolean {
	const around = siblings(node);
	const index = around.findIndex(sibling => sibling.from === node.from && sibling.to === node.to);
	const named = (name: string | undefined) => (sibling: SyntaxNode) => sibling.name === name;
	const first = !rule.first || around.findIndex(named(node.name)) === index;
	const before = rule.before === undefined || around.slice(index + 1).some(named(rule.before));
	const after = rule.after === undefined || around.slice(0, index).some(named(rule.after));
	return first && before && after;
}

const ruleHolds = (rule: DefinitionRule, node: SyntaxNode) => namesHold(rule, node) && placeHolds(rule, node);

/** Whether a leaf defines its name: tagged a definition by its grammar, or by a rule of its language. */
function defines(node: SyntaxNode, language: string | null): boolean {
	if (tagSetHas(node, DEFINITION)) return true;
	const rules = language !== null && Object.hasOwn(RULES, language) ? RULES[language]! : [];
	return rules.some(rule => ruleHolds(rule, node));
}

/** Nodes a name defined inside them is seen only within: files, blocks, bodies, functions, and classes. */
const SCOPES = new Set([
	"Script", "SourceFile", "Program", "Template", "Block", "Body", "ClassBody", "DeclarationList",
	"FunctionDeclaration", "FunctionExpression", "ArrowFunction", "MethodDeclaration", "ClassDeclaration", "ClassExpression", "ForStatement",
	"FunctionDefinition", "ClassDefinition", "LambdaExpression",
	"FunctionItem", "ClosureExpression", "ImplItem", "TraitItem",
	"FunctionDecl", "MethodDecl", "FuncLiteral",
]);

/**
 * Where a definition is seen: its nearest enclosing scope, except one it
 * names itself, as a function's own name is seen around the function, not
 * only inside it. The whole file when there is none.
 */
function scopeOf(node: SyntaxNode, top: SyntaxNode): SyntaxNode {
	for (let up = node.parent; up !== null; up = up.parent) {
		if (SCOPES.has(up.name) && !(up === node.parent && up !== top)) return up;
	}
	return top;
}

/** A definition found for the name at the cursor. */
export interface Definition {
	from: number;
	to: number;
}

/** What the tree says of the name at the cursor: defined at a place, the cursor is on a definition itself, or not defined in this file. */
export type TreeDefinition =
	| { kind: "found"; definition: Definition }
	| { kind: "on-definition" }
	| { kind: "none" };

function definitionsOf(tree: Tree, read: ReadText, wanted: NameAt, language: string | null): SyntaxNode[] {
	const found: SyntaxNode[] = [];
	tree.iterate({
		enter: ref => {
			const node = ref.node;
			if (node.firstChild !== null || node.to - node.from !== wanted.name.length || read(node.from, node.to) !== wanted.name) return;
			if (!defines(node, language)) return;
			// A property's definition, as an object key, is not a variable's.
			if (!wanted.property && tagSetHas(node, tags.propertyName)) return;
			found.push(node);
		},
	});
	return found;
}

/** The one to go to: the innermost scope holding the cursor wins, then the nearest definition before the cursor, then the first after. */
function closest(candidates: readonly { node: SyntaxNode; scope: SyntaxNode }[], at: number): SyntaxNode | null {
	let best: { node: SyntaxNode; scope: SyntaxNode } | null = null;
	const better = (a: { node: SyntaxNode; scope: SyntaxNode }, b: { node: SyntaxNode; scope: SyntaxNode }) => {
		const sizeA = a.scope.to - a.scope.from;
		const sizeB = b.scope.to - b.scope.from;
		if (sizeA !== sizeB) return sizeA < sizeB;
		const beforeA = a.node.from <= at;
		const beforeB = b.node.from <= at;
		if (beforeA !== beforeB) return beforeA;
		return beforeA ? a.node.from > b.node.from : a.node.from < b.node.from;
	};
	for (const candidate of candidates) if (best === null || better(candidate, best)) best = candidate;
	return best?.node ?? null;
}

/**
 * Where the name at the cursor is defined in this file, by the syntax tree:
 * among the definitions of the same name seen where the cursor is, the
 * innermost, then the nearest one before the cursor. `language` is the
 * name CodeMirror's language data gives it, for its rules. On a definition
 * itself, as an import, the answer says so, and the lookup goes on in other
 * files.
 */
export function definitionInTree(tree: Tree, read: ReadText, wanted: NameAt, language: string | null): TreeDefinition {
	const nodes = definitionsOf(tree, read, wanted, language);
	if (nodes.some(node => node.from === wanted.from && node.to === wanted.to)) return { kind: "on-definition" };
	const top = tree.topNode;
	const seen = nodes.map(node => ({ node, scope: scopeOf(node, top) })).filter(({ scope }) => scope.from <= wanted.from && wanted.to <= scope.to);
	const node = closest(seen, wanted.from);
	return node === null ? { kind: "none" } : { kind: "found", definition: { from: node.from, to: node.to } };
}
