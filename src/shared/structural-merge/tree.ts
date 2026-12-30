/** Small helpers on the trees of the lezer grammars. Pure. */

import type { SyntaxNode, Tree, TreeCursor } from "@lezer/common";

export function childrenOf(node: SyntaxNode): SyntaxNode[] {
	const children: SyntaxNode[] = [];
	for (let child = node.firstChild; child; child = child.nextSibling) children.push(child);
	return children;
}

/** The lists of the outermost nodes, the given one among them, that `listsAt` finds any for. */
export function outermost<List>(node: SyntaxNode, listsAt: (at: TreeCursor) => List[] | null): List[] {
	const lists: List[] = [];
	const cursor = node.cursor();
	const visit = () => {
		const found = listsAt(cursor);
		if (found) {
			lists.push(...found);
			return;
		}
		if (!cursor.firstChild()) return;
		do visit();
		while (cursor.nextSibling());
		cursor.parent();
	};
	visit();
	return lists;
}

export function isComment(node: SyntaxNode): boolean {
	return node.name === "Comment" || node.name === "LineComment" || node.name === "BlockComment";
}

/** Past this many, the grammar drops the reading of "{ a, b }" as an object and keeps the one as a pattern. */
const TOO_MANY_TO_TELL = 30;

/**
 * Whether the cursor is on something that could not be read. Not so for the "="
 * the grammar misses behind a long object of shorthand properties: without a
 * default in it, such a thing reads as an object as well.
 */
function isFault(cursor: TreeCursor): boolean {
	if (!cursor.type.isError) return false;
	if (cursor.from !== cursor.to) return true;
	const before = cursor.node.prevSibling;
	if (before?.name !== "ObjectPattern" || before.parent?.name !== "AssignmentExpression") return true;
	const properties = before.getChildren("PatternProperty");
	return properties.length <= TOO_MANY_TO_TELL || properties.some(property => property.getChild("Equals") !== null);
}

/** Where each thing the grammar could not read starts, in rising order. */
export function errorsIn(tree: Tree): number[] {
	const found: number[] = [];
	const cursor = tree.cursor();
	do {
		if (isFault(cursor)) found.push(cursor.from);
	} while (cursor.next());
	return found;
}

/** Where the first thing the grammar could not read starts, or null when it read it all. */
export function errorAt(tree: Tree): number | null {
	let at = errors.get(tree);
	if (at === undefined) errors.set(tree, at = firstError(tree));
	return at;
}

const errors = new WeakMap<Tree, number | null>();

function firstError(tree: Tree): number | null {
	const cursor = tree.cursor();
	do {
		if (isFault(cursor)) return cursor.from;
	} while (cursor.next());
	return null;
}

/** The nodes between the separators of a bracketed node, its brackets and comments left out. */
export function separated(node: SyntaxNode, separators: readonly string[]): { nodes: SyntaxNode[]; separatorAt?: number }[] {
	const items: { nodes: SyntaxNode[]; separatorAt?: number }[] = [];
	let nodes: SyntaxNode[] = [];
	for (const child of childrenOf(node).slice(1, -1)) {
		if (isComment(child)) continue;
		if (!separators.includes(child.name)) {
			nodes.push(child);
			continue;
		}
		if (nodes.length > 0) items.push({ nodes, separatorAt: child.to });
		nodes = [];
	}
	if (nodes.length > 0) items.push({ nodes });
	return items;
}
