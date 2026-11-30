import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPortAddresses } from "../src/bun/port-addresses";
import { createRepositoryList } from "../src/bun/repository-list";
import type { RepositoryReader } from "../src/bun/repository-reader";
import { createSettingsHolder, writeSettings } from "../src/bun/settings";
import { type Settings, parseSettings } from "../src/shared/settings";

/**
 * Port address templates in the main process (issue 514), over a real
 * settings file in a temporary folder: saved, cleared, refused, and read
 * again by a new holder as after a restart.
 */

const TEMPLATE = "http://www.example.localhost:{port}";
const SHOP = "/work/shop";
const API = "/work/api";

let root: string;
let settingsFile: string;
let cases = 0;

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-port-addresses-")));
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

beforeEach(async () => {
	settingsFile = join(root, `config-${cases++}`, "timber-app", "settings.json");
	await writeSettings(settingsFile, { repositories: [SHOP, API].map(path => ({ path, commonDir: `${path}/.git` })) });
});

const text = () => readFileSync(settingsFile, "utf8");
const saved = (): Settings => parseSettings(text())!;
const fresh = (environment: Record<string, string | undefined> = {}) => createPortAddresses(createSettingsHolder(settingsFile, () => {}), environment);

describe("the main process's port addresses", () => {
	test("saves a template by primary checkout, and a restart reads it back", async () => {
		const addresses = fresh();
		expect(await addresses.listPortAddresses()).toEqual({});
		expect(await addresses.setPortAddress(SHOP, `  ${TEMPLATE} `)).toEqual({ outcome: "saved", addresses: { [SHOP]: TEMPLATE } });
		expect(saved().portAddresses).toEqual({ [SHOP]: TEMPLATE });
		expect(await fresh().listPortAddresses()).toEqual({ [SHOP]: TEMPLATE });
	});

	test("edits and clears it, and a cleared file is as it was before", async () => {
		const before = text();
		const addresses = fresh();
		await addresses.setPortAddress(SHOP, TEMPLATE);
		expect(await addresses.setPortAddress(SHOP, "https://shop.localhost:{port}")).toEqual({ outcome: "saved", addresses: { [SHOP]: "https://shop.localhost:{port}" } });
		expect(await addresses.setPortAddress(SHOP, null)).toEqual({ outcome: "saved", addresses: {} });
		expect(text()).toBe(before);
	});

	test("refuses a template without {port} or not http(s), and saves nothing", async () => {
		const addresses = fresh();
		await addresses.setPortAddress(SHOP, TEMPLATE);
		const before = text();
		expect(await addresses.setPortAddress(SHOP, "http://shop.localhost:8080")).toEqual({ outcome: "refused", message: "The address needs {port} where the port goes." });
		expect(await addresses.setPortAddress(SHOP, "ftp://shop.localhost:{port}")).toEqual({ outcome: "refused", message: "The address has to start with http:// or https://." });
		expect(text()).toBe(before);
	});

	test("a repository not in the list is unknown, and a request of the wrong shape fails", async () => {
		const before = text();
		const addresses = fresh();
		expect(await addresses.setPortAddress("/work/gone", TEMPLATE)).toEqual({ outcome: "unknown" });
		expect(await addresses.setPortAddress(SHOP, 5 as unknown as string)).toEqual({ outcome: "failed", message: "The request for an address is not complete." });
		expect(await addresses.setPortAddress("", TEMPLATE)).toEqual({ outcome: "failed", message: "The request for an address is not complete." });
		expect(text()).toBe(before);
	});

	test("with TIMBER_APP_REPOS set, none is read and none is saved", async () => {
		await fresh().setPortAddress(SHOP, TEMPLATE);
		const before = text();
		const overridden = fresh({ TIMBER_APP_REPOS: SHOP });
		expect(await overridden.listPortAddresses()).toEqual({});
		expect(await overridden.setPortAddress(API, TEMPLATE)).toEqual({ outcome: "overridden" });
		expect(text()).toBe(before);
	});

	test("removing a repository drops its template in the same save, and keeps the others", async () => {
		const settings = createSettingsHolder(settingsFile, () => {});
		const addresses = createPortAddresses(settings, {});
		const reader = { find: async () => ({ outcome: "not-a-repository" }), reload: async () => null } as unknown as RepositoryReader;
		const list = createRepositoryList({ settingsFile, settings, pickFolder: async () => null, reader, environment: {} });
		await addresses.setPortAddress(SHOP, TEMPLATE);
		await addresses.setPortAddress(API, "https://api.localhost:{port}");
		expect(await list.remove(SHOP)).toEqual({ outcome: "removed" });
		expect(saved().portAddresses).toEqual({ [API]: "https://api.localhost:{port}" });
		expect(await addresses.listPortAddresses()).toEqual({ [API]: "https://api.localhost:{port}" });
	});
});
