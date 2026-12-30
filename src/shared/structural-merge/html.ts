/** The outline of an HTML file: the elements of its head are a list, and all else is text. Pure. */

import type { SyntaxNode, Tree } from "@lezer/common";
import { parser } from "@lezer/html";
import type { Item, ListSpec, Source } from "./build";
import { mergeLines } from "./lines";
import { printUnit, type Entry, type Unit } from "./outline";
import { childrenOf } from "./tree";

export const htmlParser = parser;

/** Where a tag is closed that was not opened, which the grammar reads past. */
export function htmlBroken(tree: Tree): number | null {
	const cursor = tree.cursor();
	do {
		if (cursor.name === "MismatchedCloseTag") return cursor.from;
	} while (cursor.next());
	return null;
}

function tagOf(source: Source, element: SyntaxNode): string {
	const name = element.firstChild?.getChild("TagName");
	return name ? source.text.slice(name.from, name.to).toLowerCase() : "";
}

function attributesOf(source: Source, element: SyntaxNode): Map<string, string> {
	const found = (element.firstChild?.getChildren("Attribute") ?? []).map((attribute): [string, string] => {
		const [name, value] = ["AttributeName", "AttributeValue"].map(kind => attribute.getChild(kind));
		const raw = value ?? attribute.getChild("UnquotedAttributeValue");
		return [name ? source.text.slice(name.from, name.to).toLowerCase() : "", raw ? source.text.slice(raw.from, raw.to).replace(/^(["'])(.*)\1$/s, "$2") : ""];
	});
	return new Map(found);
}

const named = (attributes: ReadonlyMap<string, string>, names: readonly string[]) =>
	names.filter(name => attributes.has(name)).map(name => ` ${name}=${attributes.get(name)!.toLowerCase()}`).join("");

/** What makes an element of the head the same one on each side, or null when only its content tells. */
function keyOf(tag: string, attributes: ReadonlyMap<string, string>): string | null {
	if (tag === "title" || tag === "base") return tag;
	if (tag === "meta") {
		if (attributes.has("charset")) return "meta charset";
		const by = named(attributes, ["name", "property", "http-equiv"]);
		return by === "" ? null : `meta${by}${named(attributes, ["media"])}`;
	}
	const rel = attributes.get("rel")?.toLowerCase();
	if (tag !== "link" || rel === undefined || /(?:^|\s)(?:stylesheet|preload)(?:\s|$)/.test(rel)) return null;
	return `link${named(attributes, ["rel", "sizes", "media"])}`;
}

/** A base changes what follows it, and so does a policy on what may load. */
const standsAnywhere = (key: string | null) => key !== null && key !== "base" && !key.startsWith("meta http-equiv=content-security-policy");

function itemOf(source: Source, node: SyntaxNode): Item {
	const tag = tagOf(source, node);
	const key = keyOf(tag, attributesOf(source, node));
	return { from: node.from, to: node.to, key, kind: tag || node.name, independent: standsAnywhere(key), lists: () => [] };
}

export function htmlLists(source: Source, root: SyntaxNode): ListSpec[] {
	const elements = (node: SyntaxNode) => childrenOf(node).filter(child => child.name === "Element");
	const top = elements(root).flatMap(element => tagOf(source, element) === "html" ? elements(element) : [element]);
	const head = top.find(element => tagOf(source, element) === "head");
	const [open, close] = [head?.getChild("OpenTag"), head?.getChild("CloseTag")];
	if (!head || !open || !close) return [];
	const items = childrenOf(head).filter(child => !["OpenTag", "CloseTag", "Text", "Comment"].includes(child.name)).map(node => itemOf(source, node));
	return [{ from: open.to, to: close.from, name: "the head", what: "head", order: "statements", separator: "", leading: false, items }];
}

const outside = (unit: Unit) => unit.parts.map(part => typeof part === "string" ? part : "\n\0\n").join("");

const headOf = (unit: Unit): Entry[] => unit.parts.flatMap(part => typeof part === "string" ? [] : part.entries);

/** The elements whose order matters that a side has and base does not. */
function broughtBy(base: Unit, side: Unit): string {
	const had = new Set(headOf(base).map(entry => printUnit(entry.unit)));
	return headOf(side).filter(entry => !entry.independent).map(entry => printUnit(entry.unit)).filter(text => !had.has(text)).sort().join("\n");
}

/** What keeps two edits of an HTML file apart, beyond what its list tells. */
export function htmlTrouble(base: Unit, ours: Unit, theirs: Unit): string | null {
	if (mergeLines(outside(base), outside(ours), outside(theirs)) === null) return "Both sides changed the same stretch of text outside the elements of the head.";
	const [mine, other] = [broughtBy(base, ours), broughtBy(base, theirs)];
	return mine !== "" && other !== "" && mine !== other ? "Both sides brought elements to the head whose order may matter." : null;
}
