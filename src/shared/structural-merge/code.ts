/** The outline of TypeScript and TSX: which nodes of the tree are lists. Pure. */

import type { SyntaxNode } from "@lezer/common";
import { parser } from "@lezer/javascript";
import type { ListSpec, Source } from "./build";
import { jsxLists } from "./code-jsx";
import { arrayList, classList, enumList, groupList, objectList, typeList, unionList } from "./code-members";
import { blockList, switchList } from "./code-statements";
import { outermost } from "./tree";

/** JavaScript is read with JSX, which many of its files hold, and without TypeScript's types. */
export function codeParser(jsx: boolean, typed = true) {
	if (!typed) return parser.configure({ dialect: "jsx" });
	return parser.configure({ dialect: jsx ? "ts jsx" : "ts" });
}

/** The lists a node is or holds, outermost only. `owner` is what the thing around them is called. */
export type Walk = (node: SyntaxNode, owner: string) => ListSpec[];

type Container = (source: Source, node: SyntaxNode, owner: string, walk: Walk) => ListSpec[] | null;

const CONTAINERS: Record<string, Container> = {
	Script: blockList,
	Block: blockList,
	SwitchBody: switchList,
	ImportGroup: groupList,
	ExportGroup: groupList,
	ObjectExpression: objectList,
	ObjectPattern: objectList,
	ObjectType: typeList,
	ClassBody: classList,
	ArrayExpression: arrayList,
	EnumBody: enumList,
	UnionType: unionList,
	JSXElement: jsxLists,
	JSXFragment: jsxLists,
};

export function codeLists(source: Source, root: SyntaxNode): ListSpec[] {
	const walk: Walk = (node, owner) => outermost(node, found => CONTAINERS[found.name]?.(source, found.node, owner, walk) ?? null);
	return walk(root, "");
}
