// JavaScript and TypeScript for comparing (issue 1537): which siblings are a list, and which of them
// may move. Pure. When in doubt an item stays where it is.
import type { SyntaxNode, Tree } from "@lezer/common";
import { parser } from "@lezer/javascript";
import { childrenOf, isBroken, type Language, read, textOf } from "./compare-syntax";
import type { Independent, Item, Node } from "./compare-tree";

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

/** What an item touches is `sets name` or `uses name`: two may swap unless one sets what the other sets or uses. */
export const independent: Independent = (a, b) => {
	const meets = (one: readonly string[], other: readonly string[]) =>
		one.some(touch => touch.startsWith("sets ") && (other.includes(touch) || other.includes(`uses ${touch.slice(5)}`)));
	return !meets(a, b) && !meets(b, a);
};

const NAMES = new Set(["VariableName", "TypeName", "JSXIdentifier"]);

/** Every name in the node, as a value or a type, those in function bodies too. */
function namesIn(node: SyntaxNode, source: string): string[] {
	const children = childrenOf(node);
	// `{ a }` uses `a`, though the grammar calls it a property.
	const shorthand = node.name === "Property" && children.length === 1 && children[0]!.name === "PropertyDefinition";
	const own = shorthand || NAMES.has(node.name) ? [`uses ${source.slice(node.from, node.to)}`] : [];
	return [...own, ...children.flatMap(child => namesIn(child, source))];
}

const LITERALS = new Set(["Number", "String", "BooleanLiteral", "null", "RegExp", "VariableName", "ArrowFunction", "FunctionExpression"]);
const IN_ARRAY = new Set(["[", "]", ",", "LineComment", "BlockComment"]);

function numeric(node: SyntaxNode): boolean {
	if (node.name === "Number") return true;
	const children = childrenOf(node);
	if (node.name === "ParenthesizedExpression") return children.slice(1, -1).every(numeric);
	if (node.name === "UnaryExpression") return children.length === 2 && children[0]!.name === "ArithOp" && numeric(children[1]!);
	return node.name === "BinaryExpression" && children.length === 3 && children[1]!.name === "ArithOp" && numeric(children[0]!) && numeric(children[2]!);
}

function pureProperty(node: SyntaxNode): boolean {
	if (node.name !== "Property") return node.name === "{" || node.name === "}" || IN_ARRAY.has(node.name);
	const children = childrenOf(node);
	if (children.some(child => ["Spread", "[", "get", "set"].includes(child.name))) return false;
	const colon = children.findIndex(child => child.name === ":");
	return colon < 0 || pure(children[colon + 1]!);
}

/** Whether making the value runs nothing and reads no member, so that only the names in it matter. */
function pure(node: SyntaxNode): boolean {
	if (LITERALS.has(node.name)) return true;
	const children = childrenOf(node);
	switch (node.name) {
		case "TemplateString": return node.getChild("Interpolation") === null;
		case "ArrayExpression": return children.every(child => IN_ARRAY.has(child.name) || pure(child));
		case "ObjectExpression": return children.every(pureProperty);
		case "ParenthesizedExpression": return children.length === 3 && pure(children[1]!);
		case "BinaryExpression": return children.some(child => child.name === "as" || child.name === "satisfies") ? pure(children[0]!) : numeric(node);
		default: return numeric(node);
	}
}

/** A `const` of one plain name whose value is pure; null for any other statement. */
function constant(node: SyntaxNode, source: string): string[] | null {
	const children = childrenOf(node);
	const names = children.filter(child => child.name === "VariableDefinition");
	const equals = children.findIndex(child => child.name === "Equals");
	if (children[0]?.name !== "const" || names.length !== 1 || equals < 0) return null;
	if (children.some(child => child.name === "," || child.name.endsWith("Pattern")) || !pure(children[equals + 1]!)) return null;
	return [`sets ${source.slice(names[0]!.from, names[0]!.to)}`, ...namesIn(node, source)];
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
	const found = node.getChild("VariableDefinition") ?? node.getChild("TypeDefinition");
	const name = found ? source.slice(found.from, found.to) : "";
	// Functions and types are there before any line runs, or are gone by then. A class is not.
	if (node.name !== "ClassDeclaration") return { name: `${node.name} ${name}`, touches: [] };
	return { name: `${node.name} ${name}`, touches: runsWhenMade(node) ? null : [`sets ${name}`, ...namesIn(node, source)] };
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
	return { name: `${before} ${title ? source.slice(title.from, title.to) : textOf([call], source)}`, touches: namesIn(node, source) };
}

function statement(node: SyntaxNode, source: string): Described {
	if (DECLARATIONS.has(node.name)) return declaration(node, source);
	if (node.name === "ImportDeclaration") {
		const from = node.getChild("String");
		// An import made for what it does keeps its place.
		const name = `import ${node.getChild("type") ? "type " : ""}${from ? source.slice(from.from, from.to) : ""}`;
		return node.getChild("from") ? { name, touches: [], free: true } : { name, touches: null };
	}
	if (node.name === "ExportDeclaration") return exported(node, source);
	const call = node.name === "ExpressionStatement" ? testCall(node, source) : null;
	if (call) return call;
	const touches = node.name === "VariableDeclaration" ? constant(node, source) : null;
	return { name: `${node.name} ${head(node, source, ["Equals", "ArgList", "Block", "ParenthesizedExpression"])}`, touches };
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

/** A key as the language reads it, so that `a` and `"a"` are one; null when an escape hides what it is. */
function keyName(key: SyntaxNode, source: string): string | null {
	const text = source.slice(key.from, key.to);
	if (key.name !== "String") return text;
	return text.includes("\\") ? null : text.slice(1, -1);
}

/** What stands between the brackets of `a[b]`; null without brackets. */
function subscript(node: SyntaxNode): SyntaxNode | null {
	const children = childrenOf(node);
	const bracket = node.name === "MemberExpression" ? children.findIndex(child => child.name === "[") : -1;
	return bracket < 0 ? null : children[bracket + 1]!;
}

/** Whether the node takes the object whole, or a member of anything by a name worked out when it runs. */
function readsAnything(node: SyntaxNode): boolean {
	if (node.name === "Spread") return true;
	if (node.name === "this") return node.parent?.name !== "MemberExpression";
	const index = subscript(node);
	return index !== null && index.name !== "String" && index.name !== "Number";
}

/** The properties a field's value reads; null when it does not say which. */
function fieldsRead(node: SyntaxNode, source: string): string[] | null {
	if (readsAnything(node)) return null;
	const named = node.name === "PropertyName" || node.name === "PrivatePropertyName" ? node : subscript(node);
	const found = named ? [`uses field ${keyName(named, source)}`] : [];
	for (const child of childrenOf(node)) {
		const inner = fieldsRead(child, source);
		if (inner === null) return null;
		found.push(...inner);
	}
	return found;
}

/** A field sets its name, and reads what its value names. */
function field(node: SyntaxNode, source: string): string[] | null {
	const key = childrenOf(node).find(child => ["PropertyDefinition", "PrivatePropertyDefinition", "String", "Number", "["].includes(child.name));
	const name = key && key.name !== "[" ? keyName(key, source) : null;
	const read = fieldsRead(node, source);
	return name === null || read === null ? null : [`sets field ${name}`, ...read];
}

function classMember(node: SyntaxNode, body: SyntaxNode, source: string): Described {
	const touches = node.name === "PropertyDeclaration" ? field(node, source) : [];
	// A getter that a field reads may itself read any other field.
	const getter = childrenOf(body).some(member => member.getChild("get") !== null) && touches?.some(touch => touch.startsWith("uses "));
	const fixed = getter || node.name === "StaticBlock" || has(node, "Decorator") || (node.name === "PropertyDeclaration" && eager(node));
	return { name: head(node, source, ["ParamList", "Equals", "TypeAnnotation", "Block", ";"]), touches: fixed ? null : touches };
}

/** Call and index signatures are overloads, whose order counts. */
function typeMember(node: SyntaxNode, source: string): Described {
	const name = head(node, source, ["ParamList", "TypeAnnotation", "TypeParamList", "Optional"]);
	return node.name === "PropertyType" || node.name === "MethodType" ? { name, touches: [], free: true } : { name, touches: null };
}

/** An object with a spread or a computed key may set one key twice, so none of its properties moves. */
function property(node: SyntaxNode, object: SyntaxNode, source: string): Described {
	const unsure = childrenOf(object).some(each => each.getChild("Spread") !== null || each.getChild("[") !== null);
	const key = node.getChild("PropertyDefinition") ?? node.getChild("String") ?? node.getChild("Number") ?? node;
	const name = keyName(key, source);
	return { name: name ?? source.slice(key.from, key.to), touches: unsure || name === null || eager(node) ? null : [] };
}

/** An element is told by itself, or an object by its first property. */
function element(nodes: SyntaxNode[], source: string): Described {
	const first = nodes[0]!.name === "ObjectExpression" ? nodes[0]!.getChild("Property") : null;
	const fixed = nodes.some(node => node.name === "Spread" || eager(node));
	return { name: first ? textOf([first], source) : textOf(nodes, source), touches: fixed ? null : [] };
}

const JUMPS = new Set(["ReturnStatement", "ThrowStatement", "BreakStatement", "ContinueStatement"]);
const LABELS: ReadonlySet<string> = new Set(["CaseLabel", "DefaultLabel"]);
/** Children of a switch's body that are no statements. */
const BETWEEN = new Set(["{", "}", ";", "LineComment", "BlockComment"]);

/** Whether the statements of a clause, or of its only block, end by leaving it. */
function leaves(statements: SyntaxNode[]): boolean {
	const only = statements.length === 1 && statements[0]!.name === "Block";
	const all = only ? childrenOf(statements[0]!).filter(child => !BETWEEN.has(child.name)) : statements;
	return JUMPS.has(all.at(-1)?.name ?? "");
}

/** Whether any clause with statements runs on into the one after it. */
function fallsThrough(body: SyntaxNode): boolean {
	let statements: SyntaxNode[] = [];
	for (const child of childrenOf(body)) {
		if (BETWEEN.has(child.name)) continue;
		if (!LABELS.has(child.name)) statements.push(child);
		else if (statements.length > 0) {
			if (!leaves(statements)) return true;
			statements = [];
		}
	}
	return false;
}

/** The value a label matches; null when it is not a string or a number as written. */
function literal(label: SyntaxNode, source: string): string | null {
	const value = childrenOf(label).find(child => child.name === "String" || child.name === "Number");
	if (!value) return null;
	if (value.name === "String") return keyName(value, source);
	const text = source.slice(value.from, value.to);
	const number = Number(text.replaceAll("_", ""));
	return Number.isNaN(number) ? text : String(number);
}

/** A clause of a switch is told by its labels. It moves only when it ends by leaving and declares nothing. */
function clause(nodes: SyntaxNode[], body: SyntaxNode, source: string): Described {
	const all = nodes.filter(node => !BETWEEN.has(node.name));
	const labels = all.filter(node => LABELS.has(node.name));
	const statements = all.filter(node => !LABELS.has(node.name));
	const values = labels.map(label => literal(label, source));
	const name = labels.map((label, index) => values[index] ?? source.slice(label.from, label.to)).join(" | ");
	const declares = statements.some(node => node.name.endsWith("Declaration"));
	const fixed = values.includes(null) || declares || !leaves(statements) || fallsThrough(body);
	return { name, touches: fixed ? null : values.map(value => `sets case ${value}`) };
}

const specifier = (nodes: SyntaxNode[], source: string): Described => ({ name: textOf(nodes, source), touches: [], free: true });

const DESCRIBE: Record<string, (nodes: SyntaxNode[], list: SyntaxNode, source: string) => Described> = {
	Script: (nodes, _list, source) => statement(nodes[0]!, source),
	Block: (nodes, _list, source) => statement(nodes[0]!, source),
	ClassBody: (nodes, list, source) => classMember(nodes[0]!, list, source),
	ObjectType: (nodes, _list, source) => typeMember(nodes[0]!, source),
	ObjectExpression: (nodes, list, source) => property(nodes[0]!, list, source),
	ArrayExpression: (nodes, _list, source) => element(nodes, source),
	SwitchBody: (nodes, list, source) => clause(nodes, list, source),
	UnionType: (nodes, _list, source) => specifier(nodes, source),
	ImportGroup: (nodes, _list, source) => specifier(nodes, source),
	ExportGroup: (nodes, _list, source) => specifier(nodes, source),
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
	opens: list => (list === "SwitchBody" ? LABELS : null),
};

/**
 * What the grammar cannot read though TypeScript can: `let a!: T`, the `a is` of an arrow function's type, and a
 * comment that stands alone between JSX brackets.
 */
const UNREAD: [RegExp, string][] = [
	[/(?<=\b(?:let|var)\s+[\w$]+)!(?=\s*:)/g, " "],
	[/(?<=\)\s*:\s*)(?:asserts\s+)?[\w$]+\s+is\s(?=[^=;]*=>)/g, " "],
	[/(?<=[>}\w.,]\s*(?<!=>\s*)\{\s*)\/\*(?:(?!\*\/)[^])*\*\/(?=\s*\})/g, "_"],
];

/**
 * The source as the parser gets it, with what it cannot read covered at the same length. What is compared is
 * always taken from the source itself, so nothing covered is lost.
 */
function covered(source: string, path: string): string {
	const patterns = path.endsWith(".ts") ? UNREAD.slice(0, 2) : UNREAD;
	return patterns.reduce((text, [pattern, cover]) => text.replace(pattern, found => cover.repeat(found.length)), source);
}

function treeOf(source: string, path: string): Tree {
	const dialect = path.endsWith(".ts") ? "ts" : path.endsWith(".tsx") ? "ts jsx" : "jsx";
	return parser.configure({ dialect }).parse(covered(source, path));
}

export const readScript = (source: string, path: string): Node | null => read(treeOf(source, path), source, LANGUAGE);

export const isScript = (path: string): boolean => /\.(tsx?|jsx?|mjs)$/.test(path);

/** Whether the parser can read all of a script. */
export const parses = (source: string, path: string): boolean => !isBroken(treeOf(source, path));
