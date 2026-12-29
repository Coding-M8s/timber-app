// A TypeScript file split into what a change can touch (issue 1509; docs/test-change.md): each function,
// numbered as the recorder numbers them, and each top-level statement. Each part is written without positions,
// comments, and types, so that a change of only those leaves it the same. Pure: source in, parts out.
import { parseSync } from "vite";
import { type FunctionNode, type Node, functionsIn } from "../record/functions";

/** What one part of a file says, names, and spells. */
export interface Code {
	/** The part's syntax without positions, comments, and types. A function inside it is named, not written out. */
	text: string;
	/** The names it may read. */
	refs: Set<string>;
	/** The words of its strings, which a class name can come from: `^` marks a prefix and `$` a suffix of a composed one. */
	words: Set<string>;
	/** What it loads with `import()`, as written. */
	loads: Set<string>;
}

/** A function, with its parameters: they are read when it is called. */
export interface Unit extends Code {
	/** Its name and those of the functions around it, and which of that chain it is. */
	key: string;
}

/** A function's key without which of its chain it is: its name and those of the functions around it. */
export const chainOf = (key: string): string => key.replace(/#\d+$/, "");

/** A top-level statement, or one declarator of a variable statement. */
export interface Item extends Code {
	/** The names it declares. */
	names: string[];
	kind: "declaration" | "function" | "effect";
	/** Whether loading the file does something because of it, besides binding its names. */
	impure: boolean;
}

export interface Binding { from: string; imported: string }

export interface Module {
	/** `functions[n - 1]` is the function the recorder numbers `n`. */
	functions: Unit[];
	items: Item[];
	/** Each imported local name. `imported` is `*` for a namespace. */
	imports: Map<string, Binding>;
	/** Modules imported for what they do, other than style sheets, in order. */
	effects: string[];
	/** Every module asked for when the file loads, style sheets too, in the order they are asked for. */
	requests: string[];
	/** Each exported name, and the local name behind it. */
	exports: Map<string, string>;
	/** `export … from`: `*` and `*` for `export *`. */
	reexports: (Binding & { exported: string })[];
}

/** Calls that only make a value: a top-level one does nothing anyone else can see. */
const PURE_CALLS = /^(new )?(Set|Map|WeakMap|WeakSet|RegExp|Symbol|URL|Date|Array|Error|Intl\.\w+)$|^(createContext|memo|lazy|forwardRef|Number|String|Boolean)$|^(Object\.(freeze|keys|values|entries|fromEntries)|Math\.\w+|Array\.(from|of)|Symbol\.for)$|\.(map|filter|flatMap|join|concat|slice|reduce|includes|toSorted|split)$/;

const WRAPPERS = new Set(["ParenthesizedExpression", "TSAsExpression", "TSSatisfiesExpression", "TSNonNullExpression", "TSTypeAssertion", "TSInstantiationExpression"]);
/** Keys that hold positions or types, or say nothing at run time. */
const SKIPPED = new Set(["start", "end", "raw", "typeAnnotation", "returnType", "typeParameters", "typeArguments", "superTypeArguments", "implements", "accessibility", "readonly", "definite", "declare", "override", "importKind", "exportKind", "phase"]);
const TYPE_ONLY = new Set(["TSInterfaceDeclaration", "TSTypeAliasDeclaration", "TSDeclareFunction", "TSEmptyBodyFunctionExpression", "TSAbstractMethodDefinition", "TSAbstractPropertyDefinition", "TSIndexSignature"]);
const FUNCTIONS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);
const IMPURE = new Set(["TaggedTemplateExpression", "AwaitExpression", "AssignmentExpression", "UpdateExpression", "ImportExpression"]);

const isNode = (value: unknown): value is Node => typeof (value as Partial<Node> | null)?.type === "string";
const typeOnly = (node: Node): boolean => TYPE_ONLY.has(node.type) || node.declare === true || node.importKind === "type" || node.exportKind === "type";

const nameOf = (node: unknown): string => {
	if (!isNode(node)) return "";
	return typeof node.name === "string" ? node.name : typeof node.value === "string" ? node.value : "";
};

/** The words of a string, `open` saying which of its ends an expression continues. */
function addWords(words: Set<string>, text: string, open: { start: boolean; end: boolean }): void {
	for (const match of text.matchAll(/[A-Za-z0-9_-]+/g)) {
		const word = match[0];
		const prefix = (open.end && match.index + word.length === text.length) || /[-_]$/.test(word);
		const suffix = (open.start && match.index === 0) || /^[-_]/.test(word);
		if (prefix) words.add(`^${word}`);
		if (suffix) words.add(`$${word}`);
		if (!prefix && !suffix) words.add(word);
	}
}

/** JSX text as the page gets it: a line break and the spaces around it are no text. */
const jsxText = (value: string): string => (value.includes("\n") ? value.split("\n").map(line => line.trim()).filter(Boolean).join(" ") : value);

const empty = (): Code => ({ text: "", refs: new Set(), words: new Set(), loads: new Set() });

/** Whether the identifier under `key` of `node` is a name of a property or attribute, not of a binding. */
function isKey(node: Node, key: string): boolean {
	if (key === "property") return node.type === "MemberExpression" && node.computed !== true;
	if (key !== "key") return false;
	return node.computed !== true && node.shorthand !== true;
}

/** Writes parts of a file, with functions inside them named. */
class Writer {
	constructor(private readonly keys: Map<Node, string>) {}

	part(node: unknown, root?: Node): Code {
		const code = empty();
		code.text = this.write(node, code, root);
		return code;
	}

	private write(value: unknown, code: Code, root?: Node, key = ""): string {
		if (Array.isArray(value)) return `[${value.filter(item => !(isNode(item) && typeOnly(item))).map(item => this.write(item, code, root, key)).join(",")}]`;
		if (!isNode(value)) return this.plain(value, code, root, key);
		if (WRAPPERS.has(value.type)) return this.write(value.expression, code, root, key);
		const inner = value !== root ? this.keys.get(value) : undefined;
		// By name alone: a function added before it must not rewrite what is around it.
		return inner === undefined ? this.node(value, code, root) : `fn(${chainOf(inner).split("/").at(-1)})`;
	}

	private plain(value: unknown, code: Code, root: Node | undefined, key: string): string {
		if (typeof value !== "object" || value === null) return typeof value === "bigint" ? `${value}n` : JSON.stringify(value) ?? "";
		return `{${Object.entries(value).map(([name, child]) => `${name}:${this.write(child, code, root, key)}`).join(",")}}`;
	}

	private node(node: Node, code: Code, root?: Node): string {
		this.note(node, code);
		const fields = Object.entries(node).filter(([name, child]) => !SKIPPED.has(name) && child !== null && !(Array.isArray(child) && child.length === 0));
		return `(${fields.map(([name, child]) => `${name}:${this.field(node, name, child, code, root)}`).join(",")})`;
	}

	private field(node: Node, name: string, child: unknown, code: Code, root?: Node): string {
		if (node.type === "JSXText" && name === "value") return JSON.stringify(jsxText(child as string));
		// The source text of a regular expression and a big integer, whose values are not plain data.
		if (node.type === "Literal" && name === "value" && typeof child === "object") return JSON.stringify(node.raw);
		if (isNode(child) && isKey(node, name)) {
			if (child.type === "Identifier") code.words.add(nameOf(child));
			return JSON.stringify(nameOf(child)) + (child.type === "Identifier" ? "" : this.write(child, code, root));
		}
		return this.write(child, code, root, name);
	}

	/** What a node names and spells. */
	private note(node: Node, code: Code): void {
		if (node.type === "Identifier" || node.type === "JSXIdentifier") code.refs.add(nameOf(node));
		else if (node.type === "Literal" && typeof node.value === "string") addWords(code.words, node.value, { start: false, end: false });
		else if (node.type === "JSXText") addWords(code.words, node.value as string, { start: false, end: false });
		else if (node.type === "TemplateLiteral") this.template(node, code);
		else if (node.type === "ImportExpression") code.loads.add(nameOf(node.source) || "?");
	}

	private template(node: Node, code: Code): void {
		const parts = node.quasis as { value: { cooked: string | null; raw: string } }[];
		for (const [at, part] of parts.entries()) addWords(code.words, part.value.cooked ?? part.value.raw, { start: at > 0, end: at < parts.length - 1 });
	}
}

/** Whether loading a file runs something in this expression that can be seen elsewhere. */
function impure(node: unknown): boolean {
	if (Array.isArray(node)) return node.some(impure);
	if (!isNode(node) || FUNCTIONS.has(node.type)) return false;
	if (IMPURE.has(node.type)) return true;
	if ((node.type === "CallExpression" || node.type === "NewExpression") && !pureCall(node)) return true;
	if (node.type === "PropertyDefinition" && node.static !== true) return false;
	return Object.values(node).some(child => typeof child === "object" && impure(child));
}

function calleeName(node: unknown): string {
	if (!isNode(node)) return "";
	if (WRAPPERS.has(node.type)) return calleeName(node.expression);
	if (node.type !== "MemberExpression") return node.type === "Identifier" ? nameOf(node) : "?";
	return node.computed === true ? "?" : `${calleeName(node.object)}.${nameOf(node.property)}`;
}

const pureCall = (node: Node): boolean => PURE_CALLS.test(`${node.type === "NewExpression" ? "new " : ""}${calleeName(node.callee)}`);

/** The names a binding pattern declares. */
function patternNames(node: unknown): string[] {
	if (Array.isArray(node)) return node.flatMap(patternNames);
	if (!isNode(node)) return [];
	if (node.type === "Identifier") return [nameOf(node)];
	const parts: Record<string, unknown[]> = { ObjectPattern: [node.properties], ArrayPattern: [node.elements], Property: [node.value], RestElement: [node.argument], AssignmentPattern: [node.left] };
	return patternNames(parts[node.type] ?? []);
}

interface Reading {
	writer: Writer;
	module: Module;
}

function addItem(reading: Reading, node: Node, names: string[], kind: Item["kind"], does: boolean): void {
	reading.module.items.push({ ...reading.writer.part(node), names, kind, impure: does });
}

const isStyle = (source: string): boolean => /\.css(\?|$)/.test(source);

function readImport({ module }: Reading, node: Node): void {
	const from = nameOf(node.source);
	const specifiers = node.specifiers as Node[];
	if (specifiers.length === 0 || specifiers.some(specifier => !typeOnly(specifier))) module.requests.push(from);
	if (specifiers.length === 0 && !isStyle(from)) module.effects.push(from);
	for (const specifier of specifiers) {
		if (typeOnly(specifier)) continue;
		const imported = specifier.type === "ImportNamespaceSpecifier" ? "*" : specifier.type === "ImportDefaultSpecifier" ? "default" : nameOf(specifier.imported);
		module.imports.set(nameOf(specifier.local), { from, imported });
	}
}

/** Read a declaration, and answer the names it declares. */
function readDeclaration(reading: Reading, node: Node): string[] {
	if (node.type === "VariableDeclaration") {
		return (node.declarations as Node[]).flatMap(declarator => {
			const names = patternNames(declarator.id);
			const made = isNode(declarator.init) && FUNCTIONS.has(declarator.init.type);
			addItem(reading, { ...declarator, kind: node.kind }, names, made ? "function" : "declaration", impure(declarator.init));
			return names;
		});
	}
	const names = [nameOf(node.id)].filter(Boolean);
	addItem(reading, node, names, node.type === "FunctionDeclaration" ? "function" : "declaration", node.type !== "FunctionDeclaration" && impure(node));
	return names;
}

function readDefault(reading: Reading, node: Node): void {
	const value = node.declaration as Node;
	if (typeOnly(value)) return;
	if (value.type === "Identifier") reading.module.exports.set("default", nameOf(value));
	else if (/Declaration$/.test(value.type) && isNode(value.id)) reading.module.exports.set("default", readDeclaration(reading, value)[0]!);
	else {
		reading.module.exports.set("default", "default");
		addItem(reading, value, ["default"], FUNCTIONS.has(value.type) ? "function" : "declaration", impure(value));
	}
}

function readExport(reading: Reading, node: Node): void {
	const from = isNode(node.source) ? nameOf(node.source) : null;
	for (const specifier of (node.specifiers ?? []) as Node[]) {
		if (typeOnly(specifier)) continue;
		if (from === null) reading.module.exports.set(nameOf(specifier.exported), nameOf(specifier.local));
		else {
			reading.module.requests.push(from);
			reading.module.reexports.push({ from, imported: nameOf(specifier.local), exported: nameOf(specifier.exported) });
		}
	}
	if (!isNode(node.declaration) || typeOnly(node.declaration)) return;
	for (const name of readDeclaration(reading, node.declaration)) reading.module.exports.set(name, name);
}

const STATEMENTS: Record<string, (reading: Reading, node: Node) => void> = {
	ImportDeclaration: readImport,
	ExportNamedDeclaration: readExport,
	ExportDefaultDeclaration: readDefault,
	ExportAllDeclaration: ({ module }, node) => {
		const name = isNode(node.exported) ? nameOf(node.exported) : "*";
		module.requests.push(nameOf(node.source));
		module.reexports.push({ from: nameOf(node.source), imported: "*", exported: name });
	},
};

const DECLARATIONS = new Set(["VariableDeclaration", "FunctionDeclaration", "ClassDeclaration", "TSEnumDeclaration", "TSModuleDeclaration"]);

function readStatement(reading: Reading, node: Node): void {
	if (typeOnly(node)) return;
	const read = STATEMENTS[node.type];
	if (read) read(reading, node);
	else if (DECLARATIONS.has(node.type)) readDeclaration(reading, node);
	else addItem(reading, node, [], "effect", true);
}

/** Each function's key: the names around it and its own, and which of those it is. */
function keysOf(functions: FunctionNode[]): Map<Node, string> {
	const open: { end: number; name: string }[] = [];
	const seen = new Map<string, number>();
	return new Map(functions.map(({ node, name }) => {
		while (open.length > 0 && open.at(-1)!.end <= node.start) open.pop();
		open.push({ end: node.end, name });
		const chain = open.map(entry => entry.name).join("/");
		const at = seen.get(chain) ?? 0;
		seen.set(chain, at + 1);
		return [node, `${chain}#${at}`];
	}));
}

/** The parts of a JavaScript or TypeScript file, or null when it does not parse. */
export function parseModule(path: string, source: string): Module | null {
	const parsed = parseSync(path, source);
	if (parsed.errors.length > 0) return null;
	const functions = functionsIn(parsed.program);
	const keys = keysOf(functions);
	const writer = new Writer(keys);
	const module: Module = { functions: [], items: [], imports: new Map(), effects: [], requests: [], exports: new Map(), reexports: [] };
	module.functions = functions.map(({ node }) => ({ ...writer.part(node, node), key: keys.get(node)! }));
	for (const statement of (parsed.program.body as unknown as Node[])) readStatement({ writer, module }, statement);
	return module;
}

/** Comments that change what a tool does with the code. */
const PRAGMAS = /@jsx|@vite|#__|@__|@bun/;

/** The pragma comments of a file, which count as code. */
export function pragmas(path: string, source: string): string {
	return parseSync(path, source).comments.map(comment => comment.value.trim()).filter(value => PRAGMAS.test(value)).join("\n");
}
