/** The lists of TSX: the attributes of an element, and what is inside it. Pure. */

import type { SyntaxNode } from "@lezer/common";
import type { Item, ListSpec, Source } from "./build";
import type { Walk } from "./code";
import { textOf } from "./code-keys";
import { childrenOf, isComment } from "./tree";

const TAGS = ["JSXOpenTag", "JSXSelfClosingTag", "JSXFragmentTag"];
const NAMES = ["JSXIdentifier", "JSXBuiltin", "JSXMemberExpression", "JSXNamespacedName"];
const ENDS = ["JSXEndTag", "JSXSelfCloseEndTag"];

export function jsxLists(source: Source, node: SyntaxNode, owner: string, walk: Walk): ListSpec[] {
	const children = childrenOf(node);
	const tag = children.find(child => TAGS.includes(child.name)) ?? node;
	const name = childrenOf(tag).find(child => NAMES.includes(child.name));
	const element = name ? `<${textOf(source, name)}>` : owner;
	const lists = name ? attributes(source, tag, name, element, walk) : [];
	const close = children.find(child => child.name === "JSXCloseTag" || child.name === "JSXFragmentCloseTag" || child.name === "JSXEndTag");
	if (!close) return lists;
	const open = tag === node ? children.find(child => child.name === "JSXStartTag") : tag;
	const from = open === tag ? tag.to : children.find(child => child.name === "JSXEndTag")?.to;
	if (from === undefined) return lists;
	const inside = children.filter(child => child.from >= from && child.to <= close.from && !isComment(child));
	const items = inside.flatMap(child => childItem(source, child, element, walk));
	return [...lists, { from, to: close.from, name: `the children of ${element}`, what: "children", order: "kept", separator: "", leading: false, items }];
}

function attributes(source: Source, tag: SyntaxNode, name: SyntaxNode, element: string, walk: Walk): ListSpec[] {
	const children = childrenOf(tag);
	const end = children.find(child => ENDS.includes(child.name));
	if (!end) return [];
	const items = children
		.filter(child => child.from >= name.to && child.to <= end.from && !isComment(child) && child.name !== "TypeArgList")
		.map((child): Item => {
			const spread = child.name !== "JSXAttribute";
			const attribute = child.firstChild;
			return {
				from: child.from,
				to: child.to,
				key: spread || !attribute ? null : textOf(source, attribute),
				kind: spread ? "Spread" : "Attribute",
				lists: label => walk(child, label),
			};
		});
	const from = children.find(child => child.name === "TypeArgList")?.to ?? name.to;
	return [{ from, to: end.from, name: `the attributes of ${element}`, what: "attributes", order: "free", separator: "", leading: false, items }];
}

/** A child of an element. Text is cut back to its words where a line breaks around them, which is only layout. */
function childItem(source: Source, child: SyntaxNode, element: string, walk: Walk): Item[] {
	let { from, to } = child;
	if (child.name === "JSXText") {
		const text = textOf(source, child);
		const before = /^\s*/.exec(text)![0];
		if (before === text && text.includes("\n")) return [];
		const behind = /\s*$/.exec(text)![0];
		if (before.includes("\n")) from += before.length;
		if (behind.includes("\n")) to -= behind.length;
	}
	return [{ from, to, key: null, kind: "Child", lists: () => walk(child, element) }];
}
