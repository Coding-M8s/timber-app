/**
 * As much of a page as the diff's text editor draws with and reads back:
 * elements with classes, data attributes, text, and children, found by one
 * class or one attribute. Enough to test what is drawn without a window; how
 * it looks and takes the pointer is tested in a real browser.
 */
export class TinyElement {
	className = "";
	dataset: Record<string, string> = {};
	attributes: Record<string, string> = {};
	children: (TinyElement | string)[] = [];
	parent: TinyElement | null = null;
	box = { top: 0, bottom: 0 };
	focused = false;

	constructor(readonly tag: string) {}

	get textContent(): string {
		return this.children.map(child => (typeof child === "string" ? child : child.textContent)).join("");
	}
	set textContent(text: string) {
		this.children = text === "" ? [] : [text];
	}
	append(...children: (TinyElement | string)[]) {
		for (const child of children) if (typeof child !== "string") child.parent = this;
		this.children.push(...children);
	}
	setAttribute(name: string, value: string) {
		this.attributes[name] = value;
	}
	getAttribute(name: string): string | null {
		return this.attributes[name] ?? null;
	}
	focus() {
		this.focused = true;
	}
	getBoundingClientRect() {
		return this.box;
	}
	matches(selector: string): boolean {
		if (selector.startsWith(".")) return this.className.split(" ").includes(selector.slice(1));
		return selector.startsWith("[") ? this.attributes[selector.slice(1, -1)] !== undefined : this.tag === selector;
	}
	closest(selector: string): TinyElement | null {
		return this.matches(selector) ? this : this.parent?.closest(selector) ?? null;
	}
	querySelectorAll(selector: string): TinyElement[] {
		return this.children.flatMap(child => (typeof child === "string" ? [] : [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]));
	}
	querySelector(selector: string): TinyElement | null {
		return this.querySelectorAll(selector)[0] ?? null;
	}
}

/** An element with a class and children. */
export function tiny(className: string, ...children: (TinyElement | string)[]): TinyElement {
	const element = new TinyElement("div");
	element.className = className;
	element.append(...children);
	return element;
}

/** Put the tiny page in place of the missing one; the answer takes it away again. */
export function installTinyDocument(): () => void {
	const before = { document: Object.getOwnPropertyDescriptor(globalThis, "document"), Element: Object.getOwnPropertyDescriptor(globalThis, "Element") };
	const create = (tag: string) => new TinyElement(tag);
	Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: { createElement: create, createElementNS: (_: string, tag: string) => create(tag) } });
	Object.defineProperty(globalThis, "Element", { configurable: true, writable: true, value: TinyElement });
	return () => {
		for (const [name, was] of Object.entries(before)) {
			if (was === undefined) Reflect.deleteProperty(globalThis, name);
			else Object.defineProperty(globalThis, name, was);
		}
	};
}
