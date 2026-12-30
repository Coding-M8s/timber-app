/** The lists of named things in TypeScript: imports, members, items, and unions. Pure. */

import type { SyntaxNode } from "@lezer/common";
import type { Item, ListSpec, Source } from "./build";
import type { Walk } from "./code";
import { propertyName, textOf, unquoted } from "./code-keys";
import { childrenOf, isComment, separated } from "./tree";

/** The nodes of one entry, between two separators. */
type Group = ReturnType<typeof separated>[number];

type Id = (nodes: readonly SyntaxNode[]) => { key: string | null; kind: string };

function itemsOf(groups: readonly Group[], id: Id, owner: string, walk: Walk): Item[] {
	return groups.map(({ nodes, separatorAt }): Item => ({
		from: nodes[0]!.from,
		to: nodes.at(-1)!.to,
		...(separatorAt === undefined ? {} : { separatorAt }),
		...id(nodes),
		lists: label => nodes.flatMap(node => walk(node, label || owner)),
	}));
}

type Named = Pick<ListSpec, "name" | "what">;

function named(what: string, owner: string): Named {
	return { name: owner ? `the ${what} of ${owner}` : `the ${what}`, what };
}

/** A list between the brackets of a node, its entries parted by commas. */
function bracketed(node: SyntaxNode, names: Named, items: Item[], order: ListSpec["order"] = "free"): ListSpec[] {
	return [{ from: node.from + 1, to: node.to - 1, ...names, order, separator: ",", leading: false, items }];
}

/** Two commas with nothing between them, as in `[a, , b]`, leave a place that no entry stands for. */
function hasHole(node: SyntaxNode): boolean {
	const children = childrenOf(node).slice(1, -1).filter(child => !isComment(child));
	return children.some((child, index) => child.name === "," && (index === 0 || children[index - 1]!.name === ","));
}

export function groupList(source: Source, node: SyntaxNode, owner: string, walk: Walk): ListSpec[] {
	const what = node.name === "ImportGroup" ? "imports" : "exports";
	const from = node.parent?.getChild("String");
	const names = named(what, from ? `"${unquoted(source, from)}"` : "");
	const id: Id = nodes => {
		const imported = nodes.find(child => child.name !== "type") ?? nodes[0]!;
		return { key: textOf(source, imported), kind: "Name" };
	};
	return bracketed(node, names, itemsOf(separated(node, [","]), id, owner, walk));
}

/** The name of a property or a member, with what tells two of one name apart. */
function memberKey(source: Source, node: SyntaxNode): string | null {
	const children = childrenOf(node);
	const open = children.find(child => child.name === "[");
	const close = open && children.find(child => child.name === "]");
	const name = close ? source.text.slice(open.from, close.to)
		: children.filter(child => ["PropertyDefinition", "PrivatePropertyDefinition", "PropertyName", "String", "Number"].includes(child.name)).map(child => textOf(source, child))[0];
	if (name === undefined) return null;
	const marks = children.filter(child => child.name === "static" || child.name === "get" || child.name === "set").map(child => child.name);
	return [...marks, propertyName(name)].join(" ");
}

export function objectList(source: Source, node: SyntaxNode, owner: string, walk: Walk): ListSpec[] {
	const id: Id = nodes => {
		const property = nodes[0]!;
		if (nodes.some(child => child.name === "Spread" || child.name === "..." || child.getChild("Spread"))) return { key: null, kind: "Spread" };
		return { key: memberKey(source, property) ?? (property.name === "PatternProperty" ? textOf(source, property).split(/[\s:=]/)[0]! : null), kind: "Property" };
	};
	return bracketed(node, named("properties", owner), itemsOf(separated(node, [","]), id, owner, walk));
}

export function arrayList(_source: Source, node: SyntaxNode, owner: string, walk: Walk): ListSpec[] | null {
	if (hasHole(node)) return null;
	const id: Id = nodes => ({ key: null, kind: nodes.some(child => child.name === "Spread" || child.name === "...") ? "Spread" : "Item" });
	return bracketed(node, named("items", owner), itemsOf(separated(node, [","]), id, owner, walk));
}

/** Each member node of a body, with the separator token after it when there is one. */
function members(node: SyntaxNode): Group[] {
	const groups: Group[] = [];
	for (const child of childrenOf(node).slice(1, -1)) {
		if (isComment(child)) continue;
		const last = groups.at(-1);
		if (child.name !== ";" && child.name !== ",") groups.push({ nodes: [child] });
		else if (last) last.separatorAt = child.to;
	}
	return groups;
}

export function typeList(source: Source, node: SyntaxNode, owner: string, walk: Walk): ListSpec[] {
	const id: Id = nodes => {
		const member = nodes[0]!;
		if (member.name === "CallSignature") return { key: "()", kind: "Member" };
		return { key: memberKey(source, member), kind: "Member" };
	};
	const groups = members(node);
	const separator = childrenOf(node).find(child => child.name === ";" || child.name === ",")?.name ?? "";
	return [{ from: node.from + 1, to: node.to - 1, ...named("members", owner), order: "free", separator, leading: false, items: itemsOf(groups, id, owner, walk) }];
}

export function classList(source: Source, node: SyntaxNode, owner: string, walk: Walk): ListSpec[] {
	const id: Id = nodes => ({ key: memberKey(source, nodes[0]!), kind: "Member" });
	// A ";" behind a method belongs to it: the members of a class end by themselves.
	const items = itemsOf(members(node), id, owner, walk).map(({ separatorAt, ...item }) => ({ ...item, to: separatorAt ?? item.to }));
	return [{ from: node.from + 1, to: node.to - 1, ...named("members", owner), order: "free", separator: "", leading: false, items }];
}

export function enumList(source: Source, node: SyntaxNode, owner: string, walk: Walk): ListSpec[] {
	const groups = separated(node, [","]);
	const order = groups.every(({ nodes }) => nodes.some(child => child.name === "Equals")) ? "free" : "kept";
	const id: Id = nodes => ({ key: textOf(source, nodes[0]!), kind: "Member" });
	return bracketed(node, named("members", owner), itemsOf(groups, id, owner, walk), order);
}

/** The members of a union, those of unions inside it without brackets among them. */
function unionGroups(node: SyntaxNode): { nodes: SyntaxNode[]; barAt?: number }[] {
	const groups: { nodes: SyntaxNode[]; barAt?: number }[] = [];
	let barAt: number | undefined;
	let open = false;
	const visit = (union: SyntaxNode) => {
		for (const child of childrenOf(union)) {
			if (isComment(child)) continue;
			if (child.name === "UnionType") visit(child);
			else if (child.name === "LogicOp") {
				barAt = child.from;
				open = false;
			} else if (open) groups.at(-1)!.nodes.push(child);
			else {
				groups.push({ nodes: [child], ...(barAt === undefined ? {} : { barAt }) });
				open = true;
			}
		}
	};
	visit(node);
	return groups;
}

export function unionList(source: Source, node: SyntaxNode, owner: string, walk: Walk): ListSpec[] | null {
	const groups = unionGroups(node);
	if (groups.length < 2) return null;
	const items = groups.map(({ nodes, barAt }): Item => {
		const only = nodes.length === 1 && (nodes[0]!.name === "LiteralType" || nodes[0]!.name === "TypeName") ? nodes[0]! : null;
		return {
			from: nodes[0]!.from,
			to: nodes.at(-1)!.to,
			...(barAt === undefined ? {} : { separatorAt: barAt }),
			key: only ? textOf(source, only) : null,
			kind: "Choice",
			lists: label => nodes.flatMap(child => walk(child, label || owner)),
		};
	});
	// The line break after "=" goes with the first member, as those between the others do with theirs.
	const from = node.parent?.name === "TypeAliasDeclaration" ? source.text.slice(0, node.from).trimEnd().length : node.from;
	return [{ from, to: node.to, ...named("choices", owner), order: "free", separator: "|", leading: true, items }];
}
