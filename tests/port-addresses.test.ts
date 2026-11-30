import { describe, expect, test } from "bun:test";
import { DEFAULT_PORT_ADDRESS, MAX_PORT_ADDRESS_LENGTH, checkPortAddress, fillPortAddress, portAddressOf, readPortAddresses, withPortAddress } from "../src/shared/port-addresses";
import { portAddress } from "../src/shared/ports";
import { parseSettings, serializeSettings } from "../src/shared/settings";

const TEMPLATE = "http://www.example.localhost:{port}";

describe("filling in a template", () => {
	test("replaces every {port} with the host port, as plain text", () => {
		expect(fillPortAddress(TEMPLATE, 8080)).toBe("http://www.example.localhost:8080");
		expect(fillPortAddress("https://{port}.example.localhost:{port}/$&", 3000)).toBe("https://3000.example.localhost:3000/$&");
	});

	test("the address of a port is the template filled in, or localhost without one", () => {
		expect(portAddress(5173, TEMPLATE)).toBe("http://www.example.localhost:5173");
		expect(portAddress(5173, null)).toBe("http://localhost:5173");
		expect(portAddress(5173)).toBe("http://localhost:5173");
		expect(DEFAULT_PORT_ADDRESS).toBe("http://localhost:{port}");
	});
});

describe("checking a typed template", () => {
	test("takes an http or https address with {port}, without the spaces around it", () => {
		expect(checkPortAddress(`  ${TEMPLATE} `)).toEqual({ ok: true, template: TEMPLATE });
		expect(checkPortAddress("https://app.localhost:{port}/admin")).toEqual({ ok: true, template: "https://app.localhost:{port}/admin" });
	});

	test("an empty field clears the template", () => {
		expect(checkPortAddress("")).toEqual({ ok: true, template: null });
		expect(checkPortAddress("   ")).toEqual({ ok: true, template: null });
	});

	test("refuses a template without {port}, with a reason", () => {
		expect(checkPortAddress("http://www.example.localhost:8080")).toEqual({ ok: false, message: "The address needs {port} where the port goes." });
	});

	test("refuses one that is not an http or https URL once filled in", () => {
		for (const text of ["ftp://example.localhost:{port}", "javascript:alert({port})", "file:///tmp/{port}"]) {
			expect(checkPortAddress(text)).toEqual({ ok: false, message: "The address has to start with http:// or https://." });
		}
		for (const text of ["www.example.localhost:{port}", "{port}"]) {
			expect(checkPortAddress(text)).toEqual({ ok: false, message: "The address has to start with http:// or https://." });
		}
	});

	test("refuses one that would not open: spaces, tabs, or a port that breaks for some ports", () => {
		for (const text of ["http://exa mple.localhost:{port}", "http://example.localhost:{port}/a\tb", "http://h:1{port}", "http://h:{port}0"]) {
			expect(checkPortAddress(text)).toEqual({ ok: false, message: "With a port filled in, that is not a web address. Write it as http://host:{port}, with no spaces." });
		}
	});

	test("refuses one too long to be an address", () => {
		expect(checkPortAddress(`http://h:{port}/${"a".repeat(MAX_PORT_ADDRESS_LENGTH)}`)).toEqual({ ok: false, message: `The address can have at most ${MAX_PORT_ADDRESS_LENGTH} characters.` });
	});
});

describe("the saved templates", () => {
	test("are read safely by repository, and set and cleared one at a time", () => {
		const saved = withPortAddress({}, "/work/shop", TEMPLATE);
		expect(portAddressOf(saved, "/work/shop")).toBe(TEMPLATE);
		expect(portAddressOf(saved, "/work/other")).toBeNull();
		expect(portAddressOf(saved, "__proto__")).toBeNull();
		expect(withPortAddress(saved, "/work/shop", null)).toEqual({});
		expect(saved).toEqual({ "/work/shop": TEMPLATE });
	});

	test("keep only listed repositories and templates that pass the check", () => {
		const value = { "/work/shop": TEMPLATE, "/work/api": "ftp://x:{port}", "/work/gone": TEMPLATE, "/work/web": 3000, "/work/blank": "" };
		expect(readPortAddresses(value, ["/work/shop", "/work/api", "/work/web", "/work/blank"])).toEqual({ "/work/shop": TEMPLATE });
		for (const damaged of [null, "x", [TEMPLATE], 5]) expect(readPortAddresses(damaged, ["/work/shop"])).toEqual({});
	});
});

describe("in the settings file", () => {
	const shop = { path: "/work/shop", commonDir: "/work/shop/.git" };
	const api = { path: "/work/api", commonDir: "/work/api/.git" };

	test("round-trip by primary checkout", () => {
		const settings = { repositories: [shop, api], portAddresses: { "/work/shop": TEMPLATE } };
		expect(JSON.parse(serializeSettings(settings)).portAddresses).toEqual({ "/work/shop": TEMPLATE });
		expect(parseSettings(serializeSettings(settings))).toEqual(settings);
	});

	test("a file without them loads unchanged, and is written back as it was", () => {
		const text = serializeSettings({ repositories: [shop] });
		expect(parseSettings(text)).toEqual({ repositories: [shop] });
		expect(serializeSettings(parseSettings(text)!)).toBe(text);
		expect(serializeSettings({ repositories: [shop], portAddresses: {} })).toBe(text);
	});

	test("one that cannot be read costs only itself, never the file", () => {
		const text = JSON.stringify({ version: 1, repositories: [shop, api], portAddresses: { "/work/shop": TEMPLATE, "/work/api": "no port", "/work/gone": TEMPLATE } });
		expect(parseSettings(text)).toEqual({ repositories: [shop, api], portAddresses: { "/work/shop": TEMPLATE } });
		expect(parseSettings(JSON.stringify({ version: 1, repositories: [shop], portAddresses: "x" }))).toEqual({ repositories: [shop] });
	});
});
