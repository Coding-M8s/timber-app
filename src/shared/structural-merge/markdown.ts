/** The outline of a Markdown file: sections by their headings, the items of lists, and the rows of tables. Pure. */

import type { SyntaxNode } from "@lezer/common";
import { GFM, parser } from "@lezer/markdown";
import { shortened, type Item, type ListSpec, type Source } from "./build";
import { childrenOf } from "./tree";

const full = parser.configure(GFM);

/**
 * Reads the blocks only: nothing but the name of a list item asks what stands
 * inside a line, and reading that everywhere is most of the work.
 */
export const markdownParser = full.configure({
	remove: ["Escape", "Entity", "InlineCode", "HTMLTag", "Emphasis", "HardBreak", "Link", "Image", "LinkEnd", "Strikethrough", "Autolink"],
});

const HEADING = /^(?:ATX|Setext)Heading([1-6])$/;

/** A block, or a heading with the blocks and lesser headings under it. */
interface Section {
	node: SyntaxNode;
	/** 0 for a block that is no heading. */
	level: number;
	under: Section[];
}

function sectionsOf(nodes: readonly SyntaxNode[]): Section[] {
	const top: Section[] = [];
	const open: Section[] = [];
	for (const node of nodes) {
		const level = Number(HEADING.exec(node.name)?.[1] ?? 0);
		while (level > 0 && open.length > 0 && open.at(-1)!.level >= level) open.pop();
		const section = { node, level, under: [] };
		(open.at(-1)?.under ?? top).push(section);
		if (level > 0) open.push(section);
	}
	return top;
}

function endOf(section: Section): number {
	const last = section.under.at(-1);
	return last ? endOf(last) : section.node.to;
}

function blocks(source: Source, from: number, to: number, sections: readonly Section[], owner: string): ListSpec {
	const items = sections.map(section => sectionItem(source, section, owner));
	return { from, to, name: owner ? `the blocks of ${owner}` : "the blocks", what: "blocks", order: "free", separator: "", leading: false, items };
}

function sectionItem(source: Source, section: Section, owner: string): Item {
	const { node, level } = section;
	const text = source.text.slice(node.from, node.to);
	if (level === 0) return { from: node.from, to: node.to, key: null, kind: node.name, lists: () => inner(source, node, owner) };
	const heading = text.split("\n")[0]!.replace(/^#+[ \t]*|[ \t]+#+[ \t]*$/g, "").trim();
	return {
		from: node.from,
		to: endOf(section),
		key: `${level} ${heading}`,
		kind: "Section",
		label: shortened(heading),
		lists: () => [blocks(source, node.to, endOf(section), section.under, `"${heading}"`)],
	};
}

/** The bold words a list item starts with, which name it. */
function boldStart(source: Source, item: SyntaxNode): string | null {
	const paragraph = item.getChild("Paragraph") ?? item.getChild("Task");
	if (!paragraph) return null;
	const text = source.text.slice(paragraph.from, paragraph.to);
	const at = /^(\[[ xX]\]\s*)?(?=\*\*|__)/.exec(text)?.[0].length;
	if (at === undefined) return null;
	const bold = full.parseInline(text.slice(at), 0).find(found => found.from === 0 && full.nodeSet.types[found.type]!.name === "StrongEmphasis");
	return bold ? text.slice(at + 2, at + bold.to - 2) : null;
}

function listItems(source: Source, list: SyntaxNode, from: number, owner: string): ListSpec {
	const items = childrenOf(list).filter(child => child.name === "ListItem").map((item): Item => {
		const key = boldStart(source, item);
		return {
			from: item.from,
			to: item.to,
			key,
			kind: "ListItem",
			lists: label => childrenOf(item).flatMap(child => inner(source, child, label)),
		};
	});
	const order = list.name === "OrderedList" ? "kept" : "free";
	return { from, to: list.to, name: owner ? `the list in ${owner}` : "the list", what: "list", order, separator: "", leading: false, items };
}

function rows(source: Source, table: SyntaxNode, owner: string): ListSpec[] {
	const rule = childrenOf(table).find(child => child.name === "TableDelimiter");
	if (!rule) return [];
	const items = childrenOf(table).filter(child => child.name === "TableRow").map((row): Item => {
		const cell = row.getChild("TableCell");
		return { from: row.from, to: row.to, key: cell ? source.text.slice(cell.from, cell.to) : null, kind: "Row", lists: () => [] };
	});
	return [{ from: rule.to, to: table.to, name: owner ? `the table in ${owner}` : "the table", what: "table", order: "free", separator: "", leading: false, items }];
}

const SHELLS = new Set(["sh", "bash", "shell", "zsh", "console"]);

/** The commands of a shell code block, one to a line; none where a command may run on over several. */
function commands(source: Source, block: SyntaxNode, owner: string): ListSpec[] {
	const info = block.getChild("CodeInfo");
	const [code, ...rest] = block.getChildren("CodeText");
	if (!info || !code || rest.length > 0 || !SHELLS.has(source.text.slice(info.from, info.to))) return [];
	const text = source.text.slice(code.from, code.to);
	if (/\\$|<</m.test(text)) return [];
	const items = [...text.matchAll(/[^\s](?:.*[^\s])?/g)].map((line): Item => {
		const from = code.from + line.index;
		return { from, to: from + line[0].length, key: null, kind: "Command", lists: () => [] };
	});
	return [{ from: code.from, to: code.to, name: owner ? `the commands in ${owner}` : "the commands", what: "commands", order: "free", separator: "", leading: false, items }];
}

/** The lists and tables a block is or holds. */
function inner(source: Source, node: SyntaxNode, owner: string): ListSpec[] {
	if (node.name === "Table") return rows(source, node, owner);
	if (node.name === "FencedCode") return commands(source, node, owner);
	if (node.name !== "BulletList" && node.name !== "OrderedList") return [];
	// The line break and indent before a nested list's first item go with it, as with the others.
	const from = node.parent?.name === "ListItem" ? source.text.slice(0, node.from).trimEnd().length : node.from;
	return [listItems(source, node, from, owner)];
}

export function markdownLists(source: Source, root: SyntaxNode): ListSpec[] {
	return [blocks(source, 0, source.text.length, sectionsOf(childrenOf(root)), "")];
}
