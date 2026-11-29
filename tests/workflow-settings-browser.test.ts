import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRecentListings } from "../src/bun/recent-listings";
import { type RepositoryList, createRepositoryList } from "../src/bun/repository-list";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { createTimberSettings } from "../src/bun/timber-settings";
import { createWorktreeCommands } from "../src/bun/worktree-commands";
import { createWorkflowReader } from "../src/bun/workflows";
import type { NewWorktreeRequest, TimberStatus } from "../src/shared/model";
import { serializeSettings } from "../src/shared/settings";
import type { TimberSettingsSaveRequest } from "../src/shared/timber-config";
import { worktreeSetupArguments } from "../src/shared/worktree-commands";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";
import { REAL_TIMBER_TIMEOUT_MS, canSaveWorkflows, gitIdentity, isolatedEnvironment, makeRepository, realTimber } from "./support/timber";

/*
 * Issue 482 end to end, in headless Chrome: the app's Settings over the main process's own code for Timber's
 * settings, the named workflows, and `timber new`, run against a real temporary repository with a real Timber. A
 * workflow is made on the machine and another in the repository, both are offered in New worktree's Workflow field
 * without a restart, and a worktree is made with the repository's. Skipped without a browser, and with a Timber that
 * cannot save workflows, such as the released 0.2.0: run with TIMBER_APP_TIMBER_PATH naming a Timber built from
 * Timber's main branch.
 */

setDefaultTimeout(Math.max(REAL_TIMBER_TIMEOUT_MS, 60_000));

const STORE = "window.timberTestStore";
const workflowsForm = `[...document.querySelectorAll(".settings-panel:not([hidden]) form.timber-group")].find(form => form.querySelector("h4")?.textContent === "Workflows")`;
const button = (root: string, text: string) => `[...${root}.querySelectorAll("button")].find(button => button.textContent === ${JSON.stringify(text)})`;
const field = (root: string, label: string) => `[...${root}.querySelectorAll(".field")].find(field => field.querySelector("label")?.textContent === ${JSON.stringify(label)})`;

describe.skipIf(browserPath === null || process.platform === "win32" || !canSaveWorkflows(realTimber))("named workflows made in Settings, in a real browser, on a real repository", () => {
	let root: string;
	let primary: string;
	let environment: Record<string, string | undefined>;
	let repositories: RepositoryList;
	let page: BrowserPage;
	const saves: TimberSettingsSaveRequest[] = [];
	const created: NewWorktreeRequest[] = [];

	beforeAll(async () => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-workflows-browser-")));
		environment = { ...isolatedEnvironment(root), ...gitIdentity, CI: "1" };
		primary = makeRepository(root, "sample");
		const timber = async (): Promise<TimberStatus> => ({ state: "ready", source: "path", path: realTimber!, version: "0.2.0" });
		const settingsFile = join(root, "app", "settings.json");
		mkdirSync(join(root, "app"));
		writeFileSync(settingsFile, serializeSettings({ repositories: [{ path: primary, commonDir: join(primary, ".git") }] }));
		repositories = createRepositoryList({ settingsFile, pickFolder: async () => null, reader: createRecentListings(createRepositoryReader(timber, environment)), environment, warn: () => {} });
		const isListed = async (path: string) => path === primary;
		const temporaryRoot = join(root, "temporary");
		mkdirSync(temporaryRoot);
		const settings = createTimberSettings({ timber, isListed, environment, temporaryRoot, machineFolder: join(root, "home") });
		const workflows = createWorkflowReader({ timber, isListed, environment });
		const worktrees = createWorktreeCommands({ timber, isListed, findRepository: path => repositories.find(path), environment, temporaryRoot });
		page = await openSidebarPage("real-settings-page.tsx", {
			repository: async () => repositories.find(primary),
			readTimberSettings: async request => settings.read(request as never),
			saveTimberSettings: async request => {
				saves.push(request as TimberSettingsSaveRequest);
				return settings.save(request as never);
			},
			listWorkflows: async repository => workflows.list(repository as string),
			newWorktree: async request => {
				const answer = await worktrees.create(request as never);
				created.push(request as NewWorktreeRequest);
				return answer;
			},
		});
	}, 120_000);

	afterAll(async () => {
		await page?.close();
		rmSync(root, { recursive: true, force: true });
	});

	/** Type over what a field holds, as a person would. */
	async function fill(element: string, text: string): Promise<void> {
		await page.evaluate(`(() => { const field = ${element}; field.focus(); field.select(); })()`);
		if (text === "") await page.press("Delete");
		else await page.type(text);
		await page.until(`${element}.value === ${JSON.stringify(text)}`, `${JSON.stringify(text)} was typed`);
	}

	/** In the open Settings section: New workflow, a name, setup commands, Add workflow, then the group's Save. */
	async function makeWorkflow(name: string, setup: string[]): Promise<void> {
		await page.until(`${workflowsForm} && ${button(workflowsForm, "New workflow")}`, "the Workflows group showed");
		await page.evaluate(`${button(workflowsForm, "New workflow")}.click()`);
		await page.until(`${field(workflowsForm, "Name")} !== undefined`, "the workflow form opened");
		await fill(`${field(workflowsForm, "Name")}.querySelector("input")`, name);
		for (const [index, step] of setup.entries()) {
			await page.evaluate(`${button(workflowsForm, "Add setup command")}.click()`);
			await page.until(`${workflowsForm}.querySelector('[aria-label="Setup command ${index + 1}"]') !== null`, "a setup command was added");
			await fill(`${workflowsForm}.querySelector('[aria-label="Setup command ${index + 1}"]')`, step);
		}
		await page.evaluate(`${button(workflowsForm, "Add workflow")}.click()`);
		await page.until(`${workflowsForm}.querySelector(".workflow-name")?.textContent === ${JSON.stringify(name)} && ${button(workflowsForm, "New workflow")}`, `${name} was listed`);
		const saved = saves.length;
		await page.evaluate(`${button(workflowsForm, "Save")}.click()`);
		await page.until(`${workflowsForm}.querySelector(".settings-section-status").textContent === "Saved"`, `${name} was saved`);
		expect(saves.length).toBe(saved + 1);
	}

	const run = (args: string[], cwd: string) => {
		const ran = Bun.spawnSync([realTimber!, ...args], { cwd, env: environment, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());
		return ran.stdout.toString();
	};
	const readScope = (scope: "global" | "repository") => (JSON.parse(run(["__app-config", "read", "--scope", scope], primary)) as { values: Record<string, unknown> }).values;

	test("a workflow made on the machine and one made in the repository are both offered in New worktree, and a worktree is made with one", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "machine" })`);
		await makeWorkflow("everywhere", []);
		expect(saves.at(-1)).toMatchObject({ scope: "machine", saveWorkflows: true, values: { workflows: { everywhere: { post_create: [] } } } });

		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "repository", repository: ${JSON.stringify(primary)} })`);
		await page.until(`${workflowsForm}?.querySelector(".workflow-name")?.textContent === "everywhere"`, "the machine's workflow showed as inherited");

		// A name Timber would refuse is told at the field and never leaves the form.
		await page.evaluate(`${button(workflowsForm, "New workflow")}.click()`);
		await page.until(`${field(workflowsForm, "Name")} !== undefined`, "the workflow form opened");
		await fill(`${field(workflowsForm, "Name")}.querySelector("input")`, "Ship It");
		expect(await page.evaluate<string>(`${field(workflowsForm, "Name")}.querySelector(".field-error").textContent`)).toContain("Start with a lowercase letter");
		expect(await page.evaluate<string>(`${button(workflowsForm, "Add workflow")}.getAttribute("aria-disabled")`)).toBe("true");
		await page.evaluate(`${button(workflowsForm, "Add workflow")}.click()`);
		expect(await page.evaluate<boolean>(`${field(workflowsForm, "Name")} !== undefined`)).toBe(true);
		await page.evaluate(`${button(workflowsForm, "Cancel")}.click()`);
		await page.until(`${field(workflowsForm, "Name")} === undefined`, "the form closed");

		const before = saves.length;
		await makeWorkflow("ship", ["touch shipped.txt"]);
		expect(saves.length).toBe(before + 1);
		expect(saves.at(-1)).toMatchObject({ scope: "repository", saveWorkflows: true, values: { workflows: { ship: { post_create: ["touch shipped.txt"] } } } });
		expect(readScope("repository").workflows).toEqual({ ship: { post_create: ["touch shipped.txt"] } });
		expect(readScope("global").workflows).toEqual({ everywhere: { post_create: [] } });

		// New worktree reads the workflows when it opens, so both are there without a restart.
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.evaluate(`${STORE}.openDialog({ kind: "new-worktree", repository: ${JSON.stringify(primary)}, mode: "new" })`);
		await page.until(`document.querySelector("dialog[open] select[name=workflow]")?.options.length === 3`, "the Workflow field offered both workflows");
		expect(await page.evaluate<string[]>(`[...document.querySelector("dialog[open] select[name=workflow]").options].map(option => option.value)`)).toEqual(["", "everywhere", "ship"]);
		await page.evaluate(`(() => {
			const select = document.querySelector("dialog[open] select[name=workflow]");
			Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "ship");
			select.dispatchEvent(new Event("change", { bubbles: true }));
		})()`);
		await page.until(`document.querySelector("dialog[open] select[name=workflow]").value === "ship"`, "ship was picked");
		await fill(`document.querySelector("dialog[open] input[name=name]")`, "feat-ship");
		await page.evaluate(`document.querySelector("dialog[open] form").requestSubmit()`);
		for (let tries = 0; tries < 300 && created.length === 0; tries += 1) await Bun.sleep(50);
		expect(created).toHaveLength(1);
		expect(created[0]).toMatchObject({ repository: primary, name: "feat-ship", workflow: "ship" });

		// Timber made the worktree; its setup, which the app runs in a session of the worktree, runs the workflow's commands.
		const worktree = /^worktree (.+)\nHEAD [0-9a-f]+\nbranch refs\/heads\/feat-ship$/m.exec(Bun.spawnSync(["git", "-C", primary, "worktree", "list", "--porcelain"]).stdout.toString())?.[1];
		expect(worktree).toBeDefined();
		expect(existsSync(join(worktree!, "shipped.txt"))).toBe(false);
		run(worktreeSetupArguments(worktree!, "ship"), worktree!);
		expect(existsSync(join(worktree!, "shipped.txt"))).toBe(true);
	});
});
