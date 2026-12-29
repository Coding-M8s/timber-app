// JavaScript and TypeScript for comparing (issue 1537): which siblings are a list, and which of them
// may move. Pure. When in doubt an item stays where it is.
import type { SyntaxNode } from "@lezer/common";
import { parser } from "@lezer/javascript";
import { childrenOf, type Language, read, textOf } from "./compare-syntax";
import type { Item, Node } from "./compare-tree";

type Described = Omit<Item, "node">;

const DECLARATIONS = new Set(["FunctionDeclaration", "ClassDeclaration", "InterfaceDeclaration", "TypeAliasDeclaration"]);
/** What runs something the moment it is read, so that its place among its siblings may matter. */
const EAGER = new Set(["CallExpression", "NewExpression", "AssignmentExpression", "PostfixExpression", "TaggedTemplateExpression", "await"]);
const DEFERRED = new Set(["ArrowFunction", "FunctionExpression", "MethodDeclaration", "Block"]);

function eager(node: SyntaxNode): boolean {
	if (EAGER.has(node.name)) return true;
	if (DEFERRED.has(node.name)) return false;
	return childrenOf(node).some(eager);
}

function has(node: SyntaxNode, name: string): boolean {
	return node.name === name || childrenOf(node).some(child => has(child, name));
}

/** The text of the item up to the first of these, which is what names it. */
function head(node: SyntaxNode, source: string, ends: string[]): string {
	const end = childrenOf(node).find(child => ends.includes(child.name));
	return source.slice(node.from, end?.from ?? node.to).replace(/\s+/g, " ").trim();
}

/** A class whose making runs code of its own may not move. */
function runsWhenMade(node: SyntaxNode): boolean {
	const body = node.getChild("ClassBody");
	const members = body ? childrenOf(body) : [];
	const statics = members.some(member => member.name === "StaticBlock" || (member.getChild("static") !== null && eager(member)));
	const outside = childrenOf(node).some(child => child.name !== "ClassBody" && (eager(child) || has(child, "Decorator")));
	return statics || outside;
}

function declaration(node: SyntaxNode, source: string): Described {
	const name = node.getChild("VariableDefinition") ?? node.getChild("TypeDefinition");
	const fixed = node.name === "ClassDeclaration" && runsWhenMade(node);
	return { name: `${node.name} ${name ? source.slice(name.from, name.to) : ""}`, touches: fixed ? null : [] };
}

/** `test("name", ...)`, `describe.if(x)("name", ...)` and the like; null for any other statement. */
function testCall(node: SyntaxNode, source: string): Described | null {
	const call = node.getChild("CallExpression");
	if (!call) return null;
	let callee: SyntaxNode | null = call;
	while (callee && callee.name !== "VariableName") callee = callee.firstChild;
	if (!callee || !/^(test|it|describe)$/.test(source.slice(callee.from, callee.to))) return null;
	const title = call.getChild("ArgList")?.getChild("String");
	const before = source.slice(call.from, call.getChild("ArgList")?.from ?? call.to);
	return { name: `${before} ${title ? source.slice(title.from, title.to) : textOf([call], source)}`, touches: [] };
}

function statement(node: SyntaxNode, source: string): Described {
	if (DECLARATIONS.has(node.name)) return declaration(node, source);
	if (node.name === "ImportDeclaration") {
		const from = node.getChild("String");
		// An import made for what it does keeps its place.
		return { name: `import ${node.getChild("type") ? "type " : ""}${from ? source.slice(from.from, from.to) : ""}`, touches: node.getChild("from") ? [] : null };
	}
	if (node.name === "ExportDeclaration") return exported(node, source);
	const call = node.name === "ExpressionStatement" ? testCall(node, source) : null;
	return call ?? { name: `${node.name} ${head(node, source, ["Equals", "ArgList", "Block", "ParenthesizedExpression"])}`, touches: null };
}

function exported(node: SyntaxNode, source: string): Described {
	const inner = childrenOf(node).find(child => child.name.endsWith("Declaration"));
	if (inner) return statement(inner, source);
	// An export of names is told by where from, so that its specifiers are compared as a list.
	if (node.getChild("ExportGroup")) {
		const from = node.getChild("String");
		return { name: `export ${from ? source.slice(from.from, from.to) : ""}`, touches: null };
	}
	return { name: textOf([node], source), touches: null };
}

function classMember(node: SyntaxNode, source: string): Described {
	const fixed = node.name === "StaticBlock" || has(node, "Decorator") || (node.name === "PropertyDeclaration" && eager(node));
	return { name: head(node, source, ["ParamList", "Equals", "TypeAnnotation", "Block", ";"]), touches: fixed ? null : [] };
}

/** Call and index signatures are overloads, whose order counts. */
function typeMember(node: SyntaxNode, source: string): Described {
	const moves = node.name === "PropertyType" || node.name === "MethodType";
	return { name: head(node, source, ["ParamList", "TypeAnnotation", "TypeParamList", "Optional"]), touches: moves ? [] : null };
}

/** An object with a spread or a computed key may set one key twice, so none of its properties moves. */
function property(node: SyntaxNode, object: SyntaxNode, source: string): Described {
	const unsure = childrenOf(object).some(each => each.getChild("Spread") !== null || each.getChild("[") !== null);
	const key = node.getChild("PropertyDefinition") ?? node.getChild("String") ?? node.getChild("Number") ?? node;
	return { name: source.slice(key.from, key.to), touches: unsure || eager(node) ? null : [] };
}

/** An element is told by itself, or an object by its first property. */
function element(nodes: SyntaxNode[], source: string): Described {
	const first = nodes[0]!.name === "ObjectExpression" ? nodes[0]!.getChild("Property") : null;
	const fixed = nodes.some(node => node.name === "Spread" || eager(node));
	return { name: first ? textOf([first], source) : textOf(nodes, source), touches: fixed ? null : [] };
}

const DESCRIBE: Record<string, (nodes: SyntaxNode[], list: SyntaxNode, source: string) => Described> = {
	Script: (nodes, _list, source) => statement(nodes[0]!, source),
	Block: (nodes, _list, source) => statement(nodes[0]!, source),
	ClassBody: (nodes, _list, source) => classMember(nodes[0]!, source),
	ObjectType: (nodes, _list, source) => typeMember(nodes[0]!, source),
	ObjectExpression: (nodes, list, source) => property(nodes[0]!, list, source),
	ArrayExpression: (nodes, _list, source) => element(nodes, source),
	UnionType: (nodes, _list, source) => ({ name: textOf(nodes, source), touches: [] }),
	ImportGroup: (nodes, _list, source) => ({ name: textOf(nodes, source), touches: [] }),
	ExportGroup: (nodes, _list, source) => ({ name: textOf(nodes, source), touches: [] }),
};

const SEPARATORS: Record<string, string> = { ObjectExpression: ",", ArrayExpression: ",", ImportGroup: ",", ExportGroup: ",", UnionType: "LogicOp" };

/** A hole in an array counts, so such an array stays as its tokens. */
function hasHole(node: SyntaxNode): boolean {
	const names = childrenOf(node).map(child => child.name).filter(name => !name.endsWith("Comment"));
	return names.some((name, index) => name === "," && (names[index - 1] === "[" || names[index - 1] === ","));
}

const LANGUAGE: Language = {
	comments: new Set(["LineComment", "BlockComment"]),
	verbatim: name => name === "TemplateString" || name.startsWith("JSX"),
	separator: list => SEPARATORS[list] ?? null,
	isList: node => node.name in DESCRIBE && !(node.name === "ArrayExpression" && hasHole(node)),
	describe: (nodes, list, source) => DESCRIBE[list.name]!(nodes, list, source),
};

export function readScript(source: string, path: string): Node | null {
	const dialect = path.endsWith(".ts") ? "ts" : path.endsWith(".tsx") ? "ts jsx" : "jsx";
	return read(parser.configure({ dialect }).parse(source), source, LANGUAGE);
}
