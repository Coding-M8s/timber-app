/** What a merge of code must keep of its names: one binding a scope, and none used that is gone. Pure. */

import type { SyntaxNode, Tree } from "@lezer/common";
import { tallyOf, tallyTexts, type Tally } from "./check-count";
import type { Four } from "./check-lists";
import type { Token } from "./check-tokens";
import { childrenOf } from "./tree";

type Space = "value" | "type";

const BOTH: Space[] = ["value", "type"];

/** The kinds of statement that bind a name of their own, and in which spaces. */
const BINDS: Record<string, Space[]> = {
	ImportDeclaration: BOTH,
	VariableDeclaration: ["value"],
	FunctionDeclaration: ["value"],
	AmbientFunctionDeclaration: ["value"],
	ClassDeclaration: BOTH,
	EnumDeclaration: BOTH,
	TypeAliasDeclaration: ["type"],
	InterfaceDeclaration: ["type"],
};

/** Where a binding's names stand under its statement; an initializer or a body is not among them. */
const HOLDS = new Set(["ImportGroup", "ArrayPattern", "ObjectPattern", "PatternProperty"]);

function definitions(node: SyntaxNode): SyntaxNode[] {
	return childrenOf(node).flatMap(child => {
		if (child.name === "VariableDefinition" || child.name === "TypeDefinition") return [child];
		return HOLDS.has(child.name) ? definitions(child) : [];
	});
}

/** The names one statement binds, each with its space in front. */
function boundBy(text: string, node: SyntaxNode): string[] {
	if (node.name === "ExportDeclaration" || node.name === "AmbientDeclaration") return childrenOf(node).flatMap(child => boundBy(text, child));
	const spaces = BINDS[node.name];
	if (!spaces) return [];
	return definitions(node).flatMap(name => spaces.map(space => `${space} ${text.slice(name.from, name.to)}`));
}

/** For each name, the most times any one scope of the file binds it. */
function mostBound(text: string, tree: Tree): Tally {
	const most: Tally = new Map();
	const cursor = tree.cursor();
	do {
		if (cursor.name !== "Script" && cursor.name !== "Block" && cursor.name !== "SwitchBody") continue;
		for (const [name, count] of tallyOf(childrenOf(cursor.node).flatMap(child => boundBy(text, child)))) most.set(name, Math.max(count, most.get(name) ?? 0));
	} while (cursor.next());
	return most;
}

export function boundTwice(texts: Four<string>, trees: Four<Tree>): string | null {
	const twice = [...mostBound(texts[3], trees[3])].filter(([, count]) => count > 1);
	// The three texts are read only when the merge binds something twice at all.
	if (twice.length === 0) return null;
	const sides = [0, 1, 2].map(index => mostBound(texts[index]!, trees[index]!));
	for (const [name, count] of twice) {
		if (sides.every(side => (side.get(name) ?? 0) < count)) return `The merge would bind "${name.slice(name.indexOf(" ") + 1)}" twice in one scope.`;
	}
	return null;
}

/**
 * A name base defines that one side took out of the file while the other
 * started using it more. A side that also adds a definition of its own brings
 * what it uses.
 */
export function goneName(tokens: Four<Token[]>): string | null {
	const tallies = (wanted: (token: Token) => boolean) => tokens.map(found => tallyTexts(found, wanted)) as Four<Tally>;
	const [base, ours, theirs] = tallies(token => token.name);
	const [had, mine, other] = tallies(token => token.defines);
	const relies = (name: string, uses: Tally, defines: Tally, gone: Tally) =>
		(gone.get(name) ?? 0) === 0 && (uses.get(name) ?? 0) > (base.get(name) ?? 0) && (defines.get(name) ?? 0) <= (had.get(name) ?? 0);
	for (const name of had.keys()) {
		if (relies(name, theirs, other, ours) || relies(name, ours, mine, theirs)) return `One side removed "${name}", which the other side now uses more.`;
	}
	return null;
}
