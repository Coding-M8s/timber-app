/** The outline of a JSON file: its objects and arrays are lists. Pure. */

import type { SyntaxNode } from "@lezer/common";
import { parser } from "@lezer/json";
import { type Item, type ListSpec, type Source } from "./build";
import { outermost, separated } from "./tree";

export const jsonParser = parser;

export function jsonLists(source: Source, root: SyntaxNode, owner = ""): ListSpec[] {
	return outermost(root, ({ name, node }) => name === "Object" || name === "Array" ? [listOf(source, node, owner)] : null);
}

function listOf(source: Source, node: SyntaxNode, owner: string): ListSpec {
	const object = node.name === "Object";
	const what = object ? "keys" : "items";
	return {
		from: node.from + 1,
		to: node.to - 1,
		name: owner ? `the ${what} of ${owner}` : `the ${what}`,
		what,
		order: "free",
		separator: ",",
		leading: false,
		items: separated(node, [","]).map(({ nodes, separatorAt }): Item => {
			const value = nodes[0]!;
			const name = object ? value.getChild("PropertyName") : null;
			return {
				from: value.from,
				to: value.to,
				...(separatorAt === undefined ? {} : { separatorAt }),
				key: name ? String(JSON.parse(source.text.slice(name.from, name.to))) : null,
				kind: object ? "Property" : "Item",
				lists: label => jsonLists(source, value, label),
			};
		}),
	};
}
