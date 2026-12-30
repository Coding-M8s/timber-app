import { describe, expect, test } from "bun:test";
import { type ReactElement, type ReactNode, isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PortButtons } from "../src/mainview/components/PortButtons";
import { PortAddressDialogView } from "../src/mainview/components/PortAddressDialog";
import { portsList } from "../src/mainview/components/PortsItem";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { afterPortAddressSave, describePortAddressPreview, portGroups } from "../src/mainview/ports-format";
import { createAppStore } from "../src/mainview/store/store";
import type { PortsResult } from "../src/shared/ports";

/**
 * Where a repository's ports open (issue 514): the Ports list with and
 * without a template, the Address... dialog's preview and its outcomes, and
 * the store and mock engine saving it.
 */

const settle = () => Bun.sleep(0);
const TIMBER = "/work/timber";
const TEMPLATE = "http://www.example.localhost:{port}";
const MAIN = sampleRepositories[0]!.worktrees[0]!;

async function started() {
	const engine = createMockEngine();
	const opened: string[] = [];
	const copied: string[] = [];
	engine.openLink = async url => {
		opened.push(url);
		return true;
	};
	engine.writeClipboard = async text => {
		copied.push(text);
	};
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { engine, store, opened, copied };
}

const result: PortsResult = {
	outcome: "read",
	docker: { state: "read", ports: [{ service: "web", container: "web-1", hostPort: 8080, containerPort: 80, protocol: "tcp" }] },
	sessions: { state: "read", ports: [{ session: "s1", name: "Dev server", hostPort: 5173, protocol: "tcp" }] },
	clashes: [],
};

/** Every button in an element tree, as the list built it, with its text. */
function buttons(node: ReactNode): { text: string; props: Record<string, unknown> }[] {
	if (Array.isArray(node)) return node.flatMap(buttons);
	if (!isValidElement(node)) return [];
	// The port's two buttons are a component of their own, shared with the Containers view.
	if (node.type === PortButtons) return buttons(PortButtons(node.props as Parameters<typeof PortButtons>[0]));
	const element = node as ReactElement<Record<string, unknown> & { children?: ReactNode }>;
	const own = element.type === "button" ? [{ text: renderToStaticMarkup(<>{element.props.children}</>), props: element.props }] : [];
	return [...own, ...buttons(element.props.children)];
}

function list(store: ReturnType<typeof createAppStore>, template: string | null, closed: string[] = []) {
	return buttons(portsList({
		store,
		listId: "ports",
		repository: TIMBER,
		template,
		worktree: MAIN,
		tooltip: "",
		groups: portGroups(result, []),
		onClose: () => closed.push("closed"),
	}));
}

const click = (button: { props: Record<string, unknown> }) => (button.props.onClick as () => void)();

describe("the Ports list", () => {
	test("with a template, every port opens and copies at it, and the tooltips and toast say so", async () => {
		const { store, opened, copied } = await started();
		const shown = list(store, TEMPLATE);
		const opens = shown.filter(button => button.text === "Open in browser");
		const copies = shown.filter(button => button.text === "Copy");
		expect(opens.map(button => button.props.title)).toEqual(["Open http://www.example.localhost:8080", "Open http://www.example.localhost:5173"]);
		expect(copies.map(button => button.props.title)).toEqual(["Copy http://www.example.localhost:8080", "Copy http://www.example.localhost:5173"]);
		opens.forEach(click);
		copies.forEach(click);
		await settle();
		expect(opened).toEqual(["http://www.example.localhost:8080", "http://www.example.localhost:5173"]);
		expect(copied).toEqual(["http://www.example.localhost:8080", "http://www.example.localhost:5173"]);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual(["Copied http://www.example.localhost:8080", "Copied http://www.example.localhost:5173"]);
	});

	test("without one, it is localhost as before", async () => {
		const { store, opened, copied } = await started();
		const shown = list(store, null);
		const open = shown.find(button => button.text === "Open in browser")!;
		const copy = shown.find(button => button.text === "Copy")!;
		expect(open.props.title).toBe("Open http://localhost:8080");
		click(open);
		click(copy);
		await settle();
		expect(opened).toEqual(["http://localhost:8080"]);
		expect(copied).toEqual(["http://localhost:8080"]);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual(["Copied http://localhost:8080"]);
	});

	test("Address... closes the list and opens the dialog for the repository, with a port from the list", async () => {
		const { store } = await started();
		const closed: string[] = [];
		const address = list(store, TEMPLATE, closed).find(button => button.text === "Address...")!;
		expect(address.props.title).toBe(`Ports of this repository open at ${TEMPLATE}. Change it.`);
		click(address);
		expect(closed).toEqual(["closed"]);
		expect(store.getState().dialog).toEqual({ kind: "port-address", repository: TIMBER, port: 8080 });
	});
});

describe("the address dialog", () => {
	test("previews the typed template with a real port, the default when empty, and a reason when refused", () => {
		expect(describePortAddressPreview(TEMPLATE, 8080)).toEqual({ ok: true, text: "Port 8080 opens http://www.example.localhost:8080." });
		expect(describePortAddressPreview("", 8080)).toEqual({ ok: true, text: "Port 8080 opens http://localhost:8080." });
		expect(describePortAddressPreview(TEMPLATE, null)).toEqual({ ok: true, text: "For example, port 3000 opens http://www.example.localhost:3000." });
		expect(describePortAddressPreview("http://shop.localhost", 8080)).toEqual({ ok: false, text: "The address needs {port} where the port goes." });
	});

	test("shows the field with the default as placeholder, the preview, and no Save while refused", () => {
		const view = (text: string) => renderToStaticMarkup(
			<PortAddressDialogView name="timber" text={text} port={8080} saving={false} problem={null} onText={() => {}} onSave={() => {}} onClose={() => {}} />,
		);
		const empty = view("");
		expect(empty).toContain("Address of ports in timber");
		expect(empty).toContain('placeholder="http://localhost:{port}"');
		expect(empty).toContain("Port 8080 opens http://localhost:8080.");
		expect(empty).toMatch(/<button type="submit" class="button primary">Save<\/button>/);
		const refused = view("ftp://x:{port}");
		expect(refused).toContain("The address has to start with http:// or https://.");
		expect(refused).toMatch(/<button type="submit" class="button primary" disabled="">Save<\/button>/);
	});

	test("says what each outcome of a save means", () => {
		expect(afterPortAddressSave({ outcome: "saved", addresses: {} }, "timber", TEMPLATE)).toEqual({ toast: `Ports of timber open at ${TEMPLATE}.` });
		expect(afterPortAddressSave({ outcome: "saved", addresses: {} }, "timber", null)).toEqual({ toast: "Ports of timber open at localhost again." });
		expect(afterPortAddressSave({ outcome: "unknown" }, "timber", null)).toBe("close");
		expect(afterPortAddressSave({ outcome: "refused", message: "No." }, "timber", TEMPLATE)).toEqual({ problem: "No." });
		expect(afterPortAddressSave({ outcome: "failed", message: "Disk full." }, "timber", TEMPLATE)).toEqual({ problem: "Disk full." });
		expect(afterPortAddressSave({ outcome: "overridden" }, "timber", TEMPLATE)).toEqual({ problem: "The repositories come from TIMBER_APP_REPOS, so no address is saved." });
	});

	test("opens from the store over the window, with the saved template in its field", async () => {
		const { store } = await started();
		await store.setPortAddress(TIMBER, TEMPLATE);
		store.openDialog({ kind: "port-address", repository: TIMBER, port: 5173 });
		const { App } = await import("../src/mainview/App");
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain("Address of ports in timber");
		expect(markup).toContain(`value="${TEMPLATE}"`);
		expect(markup).toContain("Port 5173 opens http://www.example.localhost:5173.");
	});
});

describe("the store over the mock engine", () => {
	test("saves, edits, and clears a template, and reads it again on a reload", async () => {
		const { engine, store } = await started();
		expect(store.getState().portAddresses).toEqual({});
		expect(await store.setPortAddress(TIMBER, TEMPLATE)).toEqual({ outcome: "saved", addresses: { [TIMBER]: TEMPLATE } });
		expect(store.getState().portAddresses).toEqual({ [TIMBER]: TEMPLATE });
		await store.setPortAddress(TIMBER, "https://timber.localhost:{port}");
		expect(store.getState().portAddresses).toEqual({ [TIMBER]: "https://timber.localhost:{port}" });
		await store.setPortAddress(TIMBER, null);
		expect(store.getState().portAddresses).toEqual({});
		await engine.setPortAddress(TIMBER, TEMPLATE);
		await store.refresh();
		expect(store.getState().portAddresses).toEqual({ [TIMBER]: TEMPLATE });
	});

	test("a refused template changes nothing", async () => {
		const { store } = await started();
		await store.setPortAddress(TIMBER, TEMPLATE);
		expect(await store.setPortAddress(TIMBER, "http://timber.localhost")).toEqual({ outcome: "refused", message: "The address needs {port} where the port goes." });
		expect(await store.setPortAddress("/work/gone", TEMPLATE)).toEqual({ outcome: "unknown" });
		expect(store.getState().portAddresses).toEqual({ [TIMBER]: TEMPLATE });
	});

	test("a reload that read the templates before a save answered never puts the old ones back", async () => {
		const { engine, store } = await started();
		const list = engine.listPortAddresses;
		let answer: (addresses: Record<string, string>) => void = () => {};
		engine.listPortAddresses = () => new Promise(resolve => {
			answer = resolve;
		});
		const reload = store.refresh();
		await settle();
		engine.listPortAddresses = list;
		await store.setPortAddress(TIMBER, TEMPLATE);
		answer({});
		await reload;
		expect(store.getState().portAddresses).toEqual({ [TIMBER]: TEMPLATE });
	});

	test("removing a repository forgets its template", async () => {
		const { engine, store } = await started();
		await store.setPortAddress(TIMBER, TEMPLATE);
		await store.removeRepository(TIMBER);
		expect(store.getState().portAddresses).toEqual({});
		expect(await engine.listPortAddresses()).toEqual({});
	});
});
