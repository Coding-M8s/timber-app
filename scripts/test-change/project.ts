// The project as a change left it and as it was (issue 1509; docs/test-change.md): its files parsed once each,
// what an import names, who imports a file, and which parts of it spell a word. Reads only through a Tree.
import { posix } from "node:path";
import { isSource } from "../record/functions";
import { type Module, parseModule } from "./units";

/** The versions of a file that choosing reads. Null is a file that is not there. */
export interface Tree {
	/** As it was where the change starts. */
	before(path: string): string | null;
	/** As it is now. */
	after(path: string): string | null;
	/** As it was when the map was recorded, whose numbers its functions have. */
	recorded(path: string): string | null;
	/** Every file there is now. */
	files(): string[];
}

const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs", ".json", "/index.ts", "/index.tsx"];
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\(\s*)["']([^"'\n]+)["']/g;

/** A file a module can be: TypeScript or JavaScript, and not a declaration of types. */
export const isCode = (path: string): boolean => isSource(path) && !/\.d\.[cm]?ts$/.test(path);

const once = <Value>(cache: Map<string, Value>, key: string, make: () => Value): Value => {
	if (!cache.has(key)) cache.set(key, make());
	return cache.get(key)!;
};

export class Project {
	private readonly known: Set<string>;
	private readonly olds = new Map<string, Module | null>();
	private readonly news = new Map<string, Module | null>();
	private readonly records = new Map<string, Module | null>();
	private imported: Map<string, string[]> | null = null;

	/** `gone` are the files the change removed, which unchanged files may still name. */
	constructor(readonly tree: Tree, gone: string[] = []) {
		this.known = new Set([...tree.files(), ...gone]);
	}

	/** The file as it was, or as it is when it was not there. */
	old(path: string): Module | null {
		return once(this.olds, path, () => this.parsed(path, this.tree.before(path) ?? this.tree.after(path)));
	}

	current(path: string): Module | null {
		return once(this.news, path, () => this.parsed(path, this.tree.after(path)));
	}

	recorded(path: string): Module | null {
		return once(this.records, path, () => this.parsed(path, this.tree.recorded(path)));
	}

	private parsed(path: string, source: string | null): Module | null {
		return source === null || !isCode(path) ? null : parseModule(path, source);
	}

	/** The file a relative import names, or null for a package or a file that is not there. */
	resolve(from: string, specifier: string): string | null {
		if (!specifier.startsWith(".")) return null;
		const path = posix.join(posix.dirname(from), specifier.replace(/[?#].*$/, ""));
		return EXTENSIONS.map(extension => path + extension).find(candidate => this.known.has(candidate)) ?? null;
	}

	/** The files whose text imports `path`, as it was or as it is. */
	importers(path: string): string[] {
		this.imported ??= this.graph();
		return this.imported.get(path) ?? [];
	}

	private graph(): Map<string, string[]> {
		const graph = new Map<string, Set<string>>();
		for (const file of this.known) {
			if (!isCode(file)) continue;
			const text = `${this.tree.after(file) ?? ""}`;
			for (const match of text.matchAll(SPECIFIER)) {
				const target = this.resolve(file, match[1]!);
				if (target !== null) graph.set(target, (graph.get(target) ?? new Set()).add(file));
			}
		}
		return new Map([...graph].map(([target, files]) => [target, [...files]]));
	}

	/** The style sheets loading `root` applies, in the order they apply: an import comes before what imports it. */
	styles(root: string, read: (path: string) => string[]): string[] {
		const seen = new Set<string>();
		const found: string[] = [];
		const visit = (file: string) => {
			if (seen.has(file)) return;
			seen.add(file);
			for (const specifier of read(file)) {
				const target = this.resolve(file, specifier);
				if (target !== null) visit(target);
			}
			if (file.endsWith(".css")) found.push(file);
		};
		visit(root);
		return found;
	}

	/** Every file `roots` load when they are loaded, themselves included, by the imports `read` gives. */
	loaded(roots: string[], read: (path: string) => string[]): Set<string> {
		const found = new Set(roots);
		for (const file of found) {
			for (const specifier of read(file)) {
				const target = this.resolve(file, specifier);
				if (target !== null) found.add(target);
			}
		}
		return found;
	}
}
