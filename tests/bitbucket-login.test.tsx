import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import {
	BITBUCKET_LOGIN_UNKNOWN, EMPTY_BITBUCKET_DRAFT, bitbucketChanged, bitbucketCheckCredentials, bitbucketCredentials, bitbucketMessages, describeBitbucketLogin,
	settledBitbucketDraft,
} from "../src/mainview/bitbucket-login-format";
import { BitbucketLoginFields } from "../src/mainview/components/settings/TimberSections";
import { groupRest } from "../src/mainview/components/settings/timber-sections-parts";
import { createMockEngine, sampleRepositories, sampleStatesRepository } from "../src/mainview/engine/mock";
import { BITBUCKET_LOGIN_MISSING, connectionSource, credentialProblems } from "../src/mainview/engine/mock-timber-config";
import { describeCheck, scopeGroups } from "../src/mainview/timber-settings-format";
import { createAppStore } from "../src/mainview/store/store";
import { readSettingsOutput } from "../src/shared/timber-config";
import { recordedConfig } from "./support/timber";

/**
 * The Bitbucket login of Settings, Machine (issue 661): what is typed, what
 * a save or check sends, what is said of the saved login, the mock engine
 * acting it out, and the pull requests read again after a save.
 */

const BILLING = "/work/billing";
const TOKEN = "ATATTnotReal123";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};

async function startedStore(engine = createMockEngine([...sampleRepositories, sampleStatesRepository])) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { engine, store };
}

const machineRead = async (store: ReturnType<typeof createAppStore>) => {
	const read = await store.readTimberSettings({ scope: "machine", repository: null });
	if (read.outcome !== "read") throw new Error("not read");
	return read.settings;
};

describe("the Bitbucket login as data", () => {
	test("both fields empty changes nothing, either typed sends both, and removing sends null", () => {
		expect(bitbucketCredentials(EMPTY_BITBUCKET_DRAFT)).toEqual({});
		expect(bitbucketChanged(EMPTY_BITBUCKET_DRAFT)).toBe(false);
		expect(bitbucketCredentials({ email: "sam@example.invalid", token: TOKEN, remove: false })).toEqual({ bitbucket: { email: "sam@example.invalid", token: TOKEN } });
		// One field blank is still sent, for Timber to name the login it refuses.
		expect(bitbucketCredentials({ email: "", token: TOKEN, remove: false })).toEqual({ bitbucket: { email: "", token: TOKEN } });
		expect(bitbucketChanged({ email: "sam@example.invalid", token: "", remove: false })).toBe(true);
		expect(bitbucketCredentials({ ...EMPTY_BITBUCKET_DRAFT, remove: true })).toEqual({ bitbucket: null });
		expect(bitbucketChanged({ ...EMPTY_BITBUCKET_DRAFT, remove: true })).toBe(true);
	});

	test("a check sends a typed login only: with none, Timber checks the saved login or the environment's", () => {
		expect(bitbucketCheckCredentials(EMPTY_BITBUCKET_DRAFT)).toEqual({});
		expect(bitbucketCheckCredentials({ ...EMPTY_BITBUCKET_DRAFT, remove: true })).toEqual({});
		expect(bitbucketCheckCredentials({ email: "sam@example.invalid", token: TOKEN, remove: false })).toEqual({ credentials: { bitbucket: { email: "sam@example.invalid", token: TOKEN } } });
	});

	test("what is saved is said from Timber's read, never a value, and the environment's login is said to replace it", () => {
		const login = (text: string) => {
			const read = readSettingsOutput(text, "machine");
			if (!read.ok || read.value.credentials.bitbucket === null) throw new Error("no Bitbucket login in the read");
			return read.value.credentials.bitbucket;
		};
		expect(describeBitbucketLogin(login(recordedConfig.bitbucket.reads.none))).toBe("No login is saved.");
		expect(describeBitbucketLogin(login(recordedConfig.bitbucket.reads.saved))).toBe("A login is saved.");
		expect(describeBitbucketLogin(login(recordedConfig.bitbucket.reads.environment))).toBe("A login is saved. BITBUCKET_EMAIL or BITBUCKET_API_TOKEN is set for the app, and replaces the saved login when Timber runs.");
		expect(describeBitbucketLogin({ state: "unreadable", environmentOverride: false })).toContain("failed its checks");
		expect(BITBUCKET_LOGIN_UNKNOWN).toContain("Update Timber");
	});

	test("Timber's message about the login goes to the token field, the rest under the group", () => {
		const failure = { command: null, diagnostic: "No.", output: null };
		const outcome = { state: "invalid" as const, fields: ["credentials.bitbucket is invalid", "<root> is invalid"], failure };
		expect(bitbucketMessages(outcome)).toEqual({ login: ["credentials.bitbucket is invalid"], rest: ["<root> is invalid"] });
		expect(bitbucketMessages({ state: "saved" })).toEqual({ login: [], rest: [] });
		expect(groupRest("bitbucket", outcome, bitbucketMessages(outcome).rest)).toEqual(["<root> is invalid"]);
	});

	test("the machine has the group after Issue tracking, and a repository has none", () => {
		expect(scopeGroups("machine")).toEqual(["editor", "agent", "git", "scripts", "copied", "tracking", "bitbucket", "workflows"]);
		expect(scopeGroups("repository")).not.toContain("bitbucket");
	});

	test("a check's answer names Bitbucket and the login it used", () => {
		expect(describeCheck({ integration: "bitbucket", ok: true, source: "draft", account: null, diagnostic: null })).toBe("Bitbucket accepted with the login typed here. Nothing was saved.");
	});
});

describe("the Bitbucket login's fields on screen", () => {
	const noop = () => {};
	const fields = (props: Partial<Parameters<typeof BitbucketLoginFields>[0]> = {}) => renderToStaticMarkup(
		<BitbucketLoginFields login={{ state: "saved", environmentOverride: false }} draft={EMPTY_BITBUCKET_DRAFT} onChange={noop} messages={[]} check={undefined} onCheck={noop} busy={false} {...props} />,
	);

	test("only whether a login is saved shows, the token is hidden, and the check shows its command", () => {
		const markup = fields();
		expect(markup).toContain(">A login is saved.</p>");
		expect(markup).toMatch(/<input[^>]*type="email"[^>]*value=""/);
		expect(markup).toMatch(/<input[^>]*type="password"[^>]*autoComplete="new-password"|<input[^>]*type="password"[^>]*autocomplete="new-password"/);
		expect(markup).toContain(">Remove the saved Bitbucket login</span>");
		expect(markup).toContain(">timber __app-config check bitbucket --scope global --input-file &lt;settings draft&gt;</pre>");
		expect(markup).toContain(">Test connection</button>");
	});

	test("with nothing saved there is nothing to remove, and the environment's login is said to replace a saved one", () => {
		expect(fields({ login: { state: "none", environmentOverride: false } })).not.toContain("Remove the saved Bitbucket login");
		expect(fields({ login: { state: "saved", environmentOverride: true } })).toContain("BITBUCKET_EMAIL or BITBUCKET_API_TOKEN is set for the app, and replaces the saved login when Timber runs.");
	});

	test("Timber's refusal shows at the token, and a check's answer shows under it", () => {
		const refused = fields({ messages: ["credentials.bitbucket is invalid"] });
		expect(refused).toContain("Timber does not accept this value.");
		expect(refused).toMatch(/<input[^>]*type="password"[^>]*aria-invalid="true"|<input[^>]*aria-invalid="true"[^>]*type="password"/);
		const check = { state: "done" as const, result: { outcome: "checked" as const, command: "timber __app-config check bitbucket", check: { integration: "bitbucket" as const, ok: false, source: "draft" as const, account: null, diagnostic: "Bitbucket did not accept the login." } } };
		expect(fields({ check })).toContain("Bitbucket did not accept with the login typed here: Bitbucket did not accept the login. Nothing was saved.");
	});

	test("a remove ticked before a read found nothing saved removes nothing", () => {
		const ticked = { ...EMPTY_BITBUCKET_DRAFT, remove: true };
		expect(settledBitbucketDraft(ticked, "none")).toEqual(EMPTY_BITBUCKET_DRAFT);
		expect(settledBitbucketDraft(ticked, "saved")).toBe(ticked);
	});
});

describe("the mock engine acting out the Bitbucket login", () => {
	test("a blank email or a token with whitespace is refused by name, and a typed login is checked as the draft", () => {
		expect(credentialProblems({ bitbucket: { email: " ", token: TOKEN } }, null)).toEqual(["credentials.bitbucket is invalid"]);
		expect(credentialProblems({ bitbucket: { email: "sam@example.invalid", token: "has space" } }, null)).toEqual(["credentials.bitbucket is invalid"]);
		expect(credentialProblems({ bitbucket: { email: "sam@example.invalid", token: TOKEN } }, null)).toEqual([]);
		expect(connectionSource("bitbucket", { bitbucket: { email: "sam@example.invalid", token: TOKEN } })).toBe("draft");
		expect(connectionSource("bitbucket", undefined)).toBe("saved");
	});

	test("a save reads back as saved or removed, never with the values, and a check with none says Timber's words", async () => {
		const { store } = await startedStore();
		const read = await machineRead(store);
		expect(read.credentials.bitbucket).toEqual({ state: "saved", environmentOverride: false });
		const request = { scope: "machine" as const, repository: null, values: read.values, editTracked: false };
		const removed = await store.saveTimberSettings({ ...request, revision: read.revision, credentials: { bitbucket: null } });
		expect(removed).toMatchObject({ outcome: "saved", credentials: { jira: "unchanged", linear: "unchanged", bitbucket: "removed" } });
		const after = await machineRead(store);
		expect(after.credentials.bitbucket).toEqual({ state: "none", environmentOverride: false });
		expect(await store.checkTimberConnection({ ...request, integration: "bitbucket" })).toMatchObject({ outcome: "checked", check: { ok: false, source: "saved", diagnostic: BITBUCKET_LOGIN_MISSING } });
		const invalid = await store.saveTimberSettings({ ...request, revision: after.revision, credentials: { bitbucket: { email: "", token: TOKEN } } });
		expect(invalid).toMatchObject({ outcome: "invalid", invalidFields: ["credentials.bitbucket is invalid"] });
		const saved = await store.saveTimberSettings({ ...request, revision: after.revision, credentials: { bitbucket: { email: "sam@example.invalid", token: TOKEN } } });
		expect(saved).toMatchObject({ outcome: "saved", credentials: { bitbucket: "saved" } });
		const again = await machineRead(store);
		expect(again.credentials.bitbucket).toEqual({ state: "saved", environmentOverride: false });
		expect(JSON.stringify(again)).not.toContain(TOKEN);
	});

	test("a Timber that says nothing of the login reads it as null", async () => {
		const { store, engine } = await startedStore();
		engine.setBitbucketLoginUnknown(true);
		expect((await machineRead(store)).credentials.bitbucket).toBeNull();
	});
});

describe("the pull requests after a Bitbucket login is saved or removed", () => {
	test("they are read again, and a repository on bitbucket.org needs sign-in while the mock has no login", async () => {
		const { store, engine } = await startedStore();
		const read = await machineRead(store);
		const reads = engine.pullRequestReads(BILLING);
		expect(store.getState().pullRequests[BILLING]).toMatchObject({ ok: true, host: "bitbucket" });
		await store.saveTimberSettings({ scope: "machine", repository: null, revision: read.revision, values: read.values, credentials: { bitbucket: null }, editTracked: false });
		await settle();
		expect(engine.pullRequestReads(BILLING)).toBeGreaterThan(reads);
		const list = store.getState().pullRequests[BILLING];
		expect(list?.ok && list.worktrees.some(entry => entry.outcome === "failed" && entry.reason === "sign-in-needed")).toBe(true);

		// The worktree's header word now opens Settings at the Bitbucket login.
		const worktree = store.getState().repositories.find(repository => repository.path === BILLING)!.worktrees.find(candidate => candidate.primary)!;
		store.select(worktree.id);
		expect(renderToStaticMarkup(<App store={store} />)).toMatch(/<button type="button" class="issue-link pull-problem"[^>]*>PRs need Bitbucket sign-in<\/button>/);
	});

	test("a save that leaves the login alone does not read them again", async () => {
		const { store, engine } = await startedStore();
		const read = await machineRead(store);
		const reads = engine.pullRequestReads(BILLING);
		await store.saveTimberSettings({ scope: "machine", repository: null, revision: read.revision, values: { ...read.values, remote: "upstream" }, editTracked: false });
		await settle();
		expect(engine.pullRequestReads(BILLING)).toBe(reads);
	});
});
