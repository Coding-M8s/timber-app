import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { SettingsLinks, SettingsNavigationContext } from "../src/mainview/components/settings/SettingsLinks";
import {
	GitFields, LauncherFields, ScriptsFields, TimberGroupForm, TrackingCards, TrackingFields, WorkflowsFields,
} from "../src/mainview/components/settings/TimberSections";
import { sampleWorkflows } from "../src/mainview/engine/mock-workflows";
import { newWorkflowFields, valuesWithWorkflows, withHidden, withWorkflow, workflowFieldsOf } from "../src/mainview/workflow-settings-format";
import { createMockEngine, sampleTimberStatuses } from "../src/mainview/engine/mock";
import { MOCK_MACHINE_CONFIG, sampleMachineValues } from "../src/mainview/engine/mock-timber-config";
import { createAppStore } from "../src/mainview/store/store";
import {
	type GroupOutcome, type TrackingDraft, credentialsToCheck, credentialsToSave, describeCheck, draftsOf, groupChanged, groupMessages, jiraDefault, jiraTokenProblem, loginsChange,
	outcomeOfSave, scopePlaceholder, typingPutsAway, valuesWith, withJiraMode, withPreset, EDITOR_PRESETS, GIT_BLANK_HINT, GITHUB_LOGIN_HINT, JIRA_SITE_HINT, JIRA_TOKEN_PROBLEM,
	LAUNCHER_COMMAND_HINT, SCRIPTS_HINT, TIMBER_EDITOR_DESCRIPTION, TIMBER_SCOPE_TEXT, WORKTREE_FOLDER_HINT,
} from "../src/mainview/timber-settings-format";
import type { TimberCredentialStates, TimberValues } from "../src/shared/timber-config";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const API = "/work/api-server";
const SECRET = "lin_api_SuperSecretKey123";
const noop = () => {};

async function startedStore(engine = createMockEngine()) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { engine, store };
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);

/** Settings as Timber reads them for a repository: a named workflow and a key from a later Timber, both kept as they are. */
const READ: TimberValues = {
	base_branch: "main",
	hooks: { post_create: ["bun install", "echo 'one\ntwo'"] },
	editor: { command: "code", args: ["--new-window"], enabled: false },
	workflows: { review: { description: "Review a pull request", post_create: ["gh pr checkout"] } },
	future_key: { kept: true },
};

describe("a group of Timber's settings as data", () => {
	test("the fields as read change nothing", () => {
		const drafts = draftsOf(READ);
		for (const group of ["editor", "agent", "git", "scripts", "copied", "tracking"] as const) {
			expect(valuesWith(group, drafts[group], READ)).toEqual(READ);
			expect(groupChanged(group, drafts[group], READ)).toBe(false);
		}
	});

	test("a group writes only its own keys, and named workflows and keys this app does not know go back as they were", () => {
		const drafts = draftsOf(READ);
		const git = valuesWith("git", { ...drafts.git, base_branch: "", remote: "upstream" }, READ);
		expect(git).toEqual({ ...READ, base_branch: undefined, remote: "upstream" } as never);
		expect("base_branch" in git).toBe(false);
		expect(git.workflows).toEqual(READ.workflows);
		expect(git.future_key).toEqual({ kept: true });
		expect(git.editor).toEqual(READ.editor);
	});

	test("inherit leaves a table out, off writes false, and set writes every drawn field", () => {
		const { editor, agent, scripts } = draftsOf(READ);
		expect("editor" in valuesWith("editor", { ...editor, mode: "inherit" }, READ)).toBe(false);
		expect(valuesWith("editor", { ...editor, mode: "off" }, READ).editor).toBe(false);
		expect(valuesWith("editor", withPreset(editor, EDITOR_PRESETS[2]!), READ).editor).toEqual({ command: "orca-ide", args: [], enabled: false, integration: "orca" });
		expect(valuesWith("agent", { ...agent, mode: "set", command: "codex", args: ["--model", "a b"], enabled: true }, READ).agent).toEqual({ command: "codex", args: ["--model", "a b"], enabled: true });
		expect(valuesWith("agent", { ...agent, mode: "set", command: "codex", waitForSetup: true }, READ).agent).toMatchObject({ wait_for_setup: true });
		// A script that spans lines stays one entry.
		expect(valuesWith("scripts", { ...scripts, preDone: ["make clean"] }, READ).hooks).toEqual({ post_create: ["bun install", "echo 'one\ntwo'"], pre_delete: ["make clean"] });
		expect(valuesWith("scripts", { ...scripts, mode: "off" }, READ).hooks).toBe(false);
	});

	/** Keys set by hand inside tables the app partly draws. */
	const HAND_SET: TimberValues = {
		...READ,
		editor: { command: "code", args: [], enabled: false, integration: "orca", later_key: "kept" },
		agent: { command: "claude", args: [], enabled: true, wait_for_setup: true, resolve_handoff: "ask", resolve_instructions: "Read NOTES.md" },
		hooks: { post_create: ["bun install"], later_key: ["kept"] },
		jira: { site_url: "https://example.atlassian.net", cloud_id: "abc", board: 123, project: "TIM", later_key: "kept" },
		github: { project: "octo/2", later_key: "kept" },
	} as TimberValues;
	const JIRA_EXTRAS = { board: 123, project: "TIM", later_key: "kept" };

	test("keys a group does not draw inside a table it sets stay as read, and an untouched group has nothing to save", () => {
		const drafts = draftsOf(HAND_SET);
		for (const group of ["editor", "agent", "git", "scripts", "copied", "tracking"] as const) {
			expect(valuesWith(group, drafts[group], HAND_SET)).toEqual(HAND_SET);
			expect(groupChanged(group, drafts[group], HAND_SET)).toBe(false);
		}
		const tracking = valuesWith("tracking", { ...drafts.tracking, tracker: "jira", siteUrl: "https://other.atlassian.net", cloudId: "xyz" }, HAND_SET);
		expect<unknown>(tracking.jira).toEqual({ site_url: "https://other.atlassian.net", cloud_id: "xyz", ...JIRA_EXTRAS });
		expect(tracking.default_tracker).toBe("jira");
		const noCloud = valuesWith("tracking", { ...drafts.tracking, cloudId: "" }, HAND_SET).jira as object;
		expect(noCloud).toEqual({ site_url: "https://example.atlassian.net", ...JIRA_EXTRAS });
		expect("cloud_id" in noCloud).toBe(false);
		expect<unknown>(valuesWith("editor", { ...drafts.editor, orca: false, command: "zed" }, HAND_SET).editor).toEqual({ command: "zed", args: [], enabled: false, later_key: "kept" });
		expect<unknown>(valuesWith("agent", { ...drafts.agent, waitForSetup: null, command: "codex" }, HAND_SET).agent)
			.toEqual({ command: "codex", args: [], enabled: true, resolve_handoff: "ask", resolve_instructions: "Read NOTES.md" });
		expect<unknown>(valuesWith("scripts", { ...drafts.scripts, preDone: ["make clean"] }, HAND_SET).hooks).toEqual({ post_create: ["bun install"], pre_delete: ["make clean"], later_key: ["kept"] });
	});

	test("switching a table with hand-set keys off or to inherit still replaces it", () => {
		const { tracking, agent, editor } = draftsOf(HAND_SET);
		expect(valuesWith("tracking", { ...tracking, jiraMode: "off" }, HAND_SET).jira).toBe(false);
		expect("jira" in valuesWith("tracking", { ...tracking, jiraMode: "inherit" }, HAND_SET)).toBe(false);
		expect(valuesWith("agent", { ...agent, mode: "off" }, HAND_SET).agent).toBe(false);
		expect("editor" in valuesWith("editor", { ...editor, mode: "inherit" }, HAND_SET)).toBe(false);
		// From off back to set, there is no table as read to keep keys from.
		const off = { ...HAND_SET, jira: false as const };
		expect(valuesWith("tracking", { ...draftsOf(off).tracking, jiraMode: "set", siteUrl: "https://example.atlassian.net" }, off).jira).toEqual({ site_url: "https://example.atlassian.net" });
	});

	test("a login typed is saved, removing one sends null, and neither is ever part of the settings", () => {
		const tracking: TrackingDraft = { ...draftsOf(READ).tracking, linearKey: SECRET };
		expect(credentialsToSave(tracking, null)).toEqual({ credentials: { linear: { token: SECRET } } });
		expect(groupChanged("tracking", tracking, READ)).toBe(true);
		expect(JSON.stringify(valuesWith("tracking", tracking, READ))).not.toContain(SECRET);
		expect(credentialsToSave({ ...tracking, linearKey: "", removeLinear: true, removeJira: true }, null)).toEqual({ credentials: { linear: null, jira: null } });
		expect(credentialsToCheck(tracking, "linear", null)).toEqual({ credentials: { linear: { token: SECRET } } });
		expect(credentialsToCheck({ ...tracking, removeLinear: true }, "linear", null)).toEqual({});
		expect(credentialsToCheck(tracking, "jira", null)).toEqual({});
		expect(credentialsToSave(draftsOf(READ).tracking, null)).toEqual({});
		const jira = { ...tracking, linearKey: "", jiraEmail: "sam@example.com", jiraToken: "ATATT3xFfGF0" };
		expect(credentialsToSave(jira, null)).toEqual({ credentials: { jira: { email: "sam@example.com", token: "ATATT3xFfGF0" } } });
		expect(credentialsToCheck(jira, "jira", null)).toEqual({ credentials: { jira: { email: "sam@example.com", token: "ATATT3xFfGF0" } } });
		expect(credentialsToCheck({ ...jira, removeJira: true }, "jira", null)).toEqual({});
	});

	describe("a Jira token that is the site address", () => {
		const SITE = "https://example.atlassian.net";
		const MACHINE: TimberValues = { jira: { site_url: "https://machine.atlassian.net" } };
		const typed = (change: Partial<TrackingDraft>): TrackingDraft => ({ ...draftsOf({}).tracking, jiraMode: "set", siteUrl: SITE, jiraEmail: "sam@example.com", ...change });

		test("is refused to save and to check, and a Linear key typed with it is still checked", () => {
			for (const jiraToken of [SITE, "http://anywhere.example", "HTTPS://Other.example/path", ` ${SITE} `, `${SITE}/`, "https://", "example.atlassian.net", "Example.Atlassian.net/"]) {
				const draft = typed({ jiraToken, linearKey: SECRET });
				expect(jiraTokenProblem(draft, null)).toBe(JIRA_TOKEN_PROBLEM);
				expect(credentialsToSave(draft, null)).toEqual({ refused: JIRA_TOKEN_PROBLEM });
				expect(credentialsToCheck(draft, "jira", null)).toEqual({ refused: JIRA_TOKEN_PROBLEM });
				expect(credentialsToCheck(draft, "linear", null)).toEqual({ credentials: { linear: { token: SECRET } } });
				expect(credentialsToCheck(draft, "github", null)).toEqual({});
				// Still a change, so Save is held back with a reason rather than looking as if there were nothing to save.
				expect(loginsChange(draft)).toBe(true);
				expect(groupChanged("tracking", draft, {})).toBe(true);
			}
			expect(JIRA_TOKEN_PROBLEM).toBe("This looks like the site address, not an API token. Create one at id.atlassian.com.");
		});

		test("is told by the machine's site while the repository inherits it, and by no site when Jira is off or it was not read", () => {
			const jiraToken = "machine.atlassian.net";
			expect(credentialsToSave(typed({ jiraMode: "inherit", siteUrl: "", jiraToken }), MACHINE)).toEqual({ refused: JIRA_TOKEN_PROBLEM });
			// The site left in the field is not the one used while inheriting.
			expect(jiraTokenProblem(typed({ jiraMode: "inherit", jiraToken: "example.atlassian.net" }), MACHINE)).toBeNull();
			expect(jiraTokenProblem(typed({ jiraToken }), MACHINE)).toBeNull();
			expect(jiraTokenProblem(typed({ jiraMode: "off", jiraToken }), MACHINE)).toBeNull();
			expect(jiraTokenProblem(typed({ jiraMode: "inherit", jiraToken }), { jira: false })).toBeNull();
			expect(jiraTokenProblem(typed({ jiraMode: "inherit", jiraToken }), null)).toBeNull();
			expect(jiraTokenProblem(typed({ jiraMode: "off", jiraToken: SITE }), null)).toBe(JIRA_TOKEN_PROBLEM);
		});

		test("is not seen in a real token, a blank one, a blank site, or a login being removed", () => {
			for (const jiraToken of ["ATATT3xFfGF0_http://x", "httpstoken", "example", ""]) expect(jiraTokenProblem(typed({ jiraToken }), null)).toBeNull();
			for (const siteUrl of ["", "  ", "https://"]) expect(jiraTokenProblem(typed({ siteUrl, jiraToken: "" }), null)).toBeNull();
			expect(credentialsToSave(typed({ jiraToken: SITE, removeJira: true }), null)).toEqual({ credentials: { jira: null } });
			// An email alone is Timber's to refuse.
			expect(credentialsToSave(typed({}), null)).toEqual({ credentials: { jira: { email: "sam@example.com", token: "" } } });
		});
	});

	test("Timber's messages go to the field they name, the rest to the group", () => {
		const messages = groupMessages(["hooks.post_create.1 is invalid", "<root> is invalid", "editor.command is invalid"], ["hooks.post_create", "editor.command"]);
		expect(messages.at("hooks.post_create.1")).toEqual(["hooks.post_create.1 is invalid"]);
		expect(messages.rest).toEqual(["<root> is invalid"]);
	});

	test("a check says what was checked and that nothing was saved", () => {
		expect(describeCheck({ integration: "github", ok: true, source: "github-cli", account: "sam", diagnostic: null })).toBe("GitHub accepted with the GitHub CLI login, signed in as sam. Nothing was saved.");
		expect(describeCheck({ integration: "linear", ok: false, source: "draft", account: null, diagnostic: "Linear authentication failed." })).toBe("Linear did not accept with the login typed here: Linear authentication failed. Nothing was saved.");
	});

	test("Timber's answer to a save becomes the group's outcome", () => {
		const failure = { command: "timber config apply", diagnostic: "No.", output: null };
		const credentials = { jira: "unchanged", linear: "unchanged", bitbucket: "unchanged" } as const;
		expect(outcomeOfSave({ outcome: "saved", command: "timber config apply", revision: null, credentials }, "machine")).toEqual({ state: "saved" });
		expect(outcomeOfSave({ outcome: "invalid", invalidFields: ["editor.command is invalid"], failure }, "machine")).toEqual({ state: "invalid", fields: ["editor.command is invalid"], failure });
		expect(outcomeOfSave({ outcome: "conflict", failure }, "machine")).toEqual({ state: "conflict", failure });
		expect(outcomeOfSave({ outcome: "refused", failure }, "machine")).toEqual({ state: "refused", failure });
		expect(outcomeOfSave({ outcome: "failed", failure }, "machine")).toEqual({ state: "failed", failure });
	});

	test("typing puts a past outcome away, but not field messages, a conflict, or a save still running", () => {
		const failure = { command: null, diagnostic: "No.", output: null };
		const away: GroupOutcome[] = [{ state: "idle" }, { state: "saved" }, { state: "refused", failure }, { state: "failed", failure }];
		const kept: GroupOutcome[] = [{ state: "saving" }, { state: "conflict", failure }, { state: "invalid", fields: [], failure }];
		expect(away.map(typingPutsAway)).toEqual([true, true, true, true]);
		expect(kept.map(typingPutsAway)).toEqual([false, false, false]);
	});
});

const CREDENTIALS: TimberCredentialStates = {
	jira: { configured: true, state: "saved", environmentOverride: false },
	linear: { state: "none", environmentOverride: true },
	bitbucket: { state: "saved", environmentOverride: false },
};

describe("the fields of a group on screen", () => {
	test("the editor shows the presets of timber setup and its program and arguments as free-form fields", () => {
		const markup = renderToStaticMarkup(<LauncherFields kind="editor" draft={draftsOf(READ).editor} onChange={noop} scope="repository" machine={sampleMachineValues} messages={[]} />);
		for (const label of ["VS Code", "Zed", "Orca"]) expect(markup).toContain(`>${label}</button>`);
		expect(markup).toContain('value="code"');
		expect(markup).toContain('value="--new-window"');
		expect(markup).toContain("Use the machine default: Off");
	});

	test("the editor's and the assistant's executable is called Command, as in Settings, Editor, with a hint that its arguments go apart", () => {
		for (const kind of ["editor", "agent"] as const) {
			const draft = { ...draftsOf(READ)[kind], mode: "set" as const };
			const markup = renderToStaticMarkup(<LauncherFields kind={kind} draft={draft} onChange={noop} scope="machine" machine={null} messages={[]} />);
			expect(markup).toMatch(/<label class="field-label" for="[^"]*">Command<\/label>/);
			expect(markup).not.toContain("Program");
			expect(markup).toContain(LAUNCHER_COMMAND_HINT);
		}
	});

	test("a repository's blank field shows what it falls back to", () => {
		const markup = renderToStaticMarkup(<GitFields draft={draftsOf({}).git} onChange={noop} scope="repository" machine={{ remote: "upstream" }} messages={[]} />);
		expect(markup).toContain('placeholder="upstream (machine default)"');
		expect(markup).toContain('placeholder="Automatic"');
	});

	test("Timber's message shows at the field it names, and the field is marked", () => {
		const markup = renderToStaticMarkup(<ScriptsFields draft={draftsOf(READ).scripts} onChange={noop} scope="repository" machine={null} messages={["hooks.post_create.1 is invalid"]} />);
		expect(markup).toMatch(/aria-label="Setup script 2" aria-invalid="true"[^>]*>echo &#x27;one\ntwo&#x27;<\/textarea><span class="field-error" role="alert">Timber does not accept this value.<\/span>/);
		expect(markup).toMatch(/aria-label="Setup script 1" aria-invalid="false"/);
	});

	test("logins are never filled in: only whether one is saved, and each check shows its command", () => {
		const draft: TrackingDraft = { ...draftsOf(READ).tracking, linearKey: SECRET };
		const markup = renderToStaticMarkup(<TrackingFields draft={{ ...draft, linearKey: "" }} onChange={noop} scope="machine" machine={null} messages={[]} values={READ} credentials={CREDENTIALS} checks={{}} onCheck={noop} busy={false} />);
		expect(markup).toContain("A login is saved for this Jira site.");
		expect(markup).toContain("LINEAR_API_KEY is set for the app");
		expect(markup).toContain('type="password"');
		expect(markup).not.toContain(SECRET);
		expect(markup).toContain("timber __app-config check github --scope global --input-file &lt;settings draft&gt;");
		expect(markup).toContain("timber __app-config check jira --scope global --input-file &lt;settings draft&gt;");
		expect(markup).toContain("Remove the saved Jira login");
	});

	test("the Jira email shows as it is typed, and the Jira token is hidden and opts out of being filled in", () => {
		const draft: TrackingDraft = { ...draftsOf(READ).tracking, jiraEmail: "sam@example.com", jiraToken: "ATATT3xFfGF0" };
		const markup = renderToStaticMarkup(<TrackingFields draft={draft} onChange={noop} scope="machine" machine={null} messages={[]} values={READ} credentials={CREDENTIALS} checks={{}} onCheck={noop} busy={false} />);
		expect(markup).toMatch(/>Jira email<\/label><input[^>]*type="email"[^>]*autoComplete="off" aria-invalid="false"[^>]*value="sam@example.com"\/>/);
		expect(markup).toMatch(/>Jira API token<\/label><input[^>]*type="password"[^>]*autoComplete="new-password" aria-invalid="false"/);
		expect(markup).not.toContain(JIRA_TOKEN_PROBLEM);
		expect(markup).not.toMatch(/disabled=""[^>]*>Test connection</);
	});

	test("a Jira token that is the site address is told at the field, beside Timber's own words, and holds only Jira's test", () => {
		const draft: TrackingDraft = { ...draftsOf(READ).tracking, jiraToken: "https://example.atlassian.net" };
		const fields = (messages: string[]) => renderToStaticMarkup(<TrackingFields draft={draft} onChange={noop} scope="machine" machine={null} messages={messages} values={READ} credentials={CREDENTIALS} checks={{}} onCheck={noop} busy={false} />);
		const markup = fields([]);
		const [, errorId] = /aria-describedby="([^"]+)" value="https:\/\/example.atlassian.net"/.exec(markup)!;
		expect(markup).toMatch(/>Jira API token<\/label><input[^>]*aria-invalid="true"/);
		expect(markup).toContain(`<span id="${errorId}" class="field-error" role="alert">${JIRA_TOKEN_PROBLEM}</span>`);
		expect(markup.match(/disabled=""[^>]*>Test connection</g)).toHaveLength(1);
		expect(markup).toMatch(/aria-label="Jira check command">[^<]*<\/pre><button[^>]*disabled=""[^>]*>Test connection</);
		expect(fields(["credentials.jira is invalid"])).toContain(`${JIRA_TOKEN_PROBLEM} Timber does not accept this value.</span>`);
	});

	const form = (outcome: GroupOutcome, editTracked = false, blocked: string | null = null) => renderToStaticMarkup(
		<TimberGroupForm group="git" scope="repository" outcome={outcome} canSave blocked={blocked} editTracked={editTracked} onSave={noop} onReadAgain={noop}><span /></TimberGroupForm>,
	);
	const failure = { command: "timber __app-config apply", diagnostic: "Settings at /work/timber/.timber.toml changed since they were read.", output: null };

	test("the Editor group says what uses it, is described by that, and links to the app's Editor inside Settings", () => {
		expect(TIMBER_EDITOR_DESCRIPTION).toContain("timber new");
		expect(TIMBER_EDITOR_DESCRIPTION).toContain("Open in editor");
		const editor = (navigation: { show: () => void; saving: boolean } | null) => renderToStaticMarkup(
			<SettingsNavigationContext value={navigation}>
				<TimberGroupForm group="editor" scope="machine" outcome={{ state: "idle" }} canSave blocked={null} editTracked={false} onSave={noop} onReadAgain={noop} description={TIMBER_EDITOR_DESCRIPTION} related={<SettingsLinks label="The app's editor" sections={["editor"]} />}><span /></TimberGroupForm>
			</SettingsNavigationContext>,
		);
		const markup = editor({ show: noop, saving: false });
		const describedBy = markup.match(/<form class="settings-group timber-group" aria-labelledby="[^"]*" aria-describedby="([^"]*)"/)?.[1];
		expect(describedBy).toBeDefined();
		expect(markup).toContain(`<p id="${describedBy}" class="settings-group-text">${TIMBER_EDITOR_DESCRIPTION}</p>`);
		expect(markup).toContain(`aria-label="The app&#x27;s editor"><span class="field-label">The app&#x27;s editor</span><button type="button" class="button quiet">Editor</button>`);
		expect(editor(null)).not.toContain("The app&#x27;s editor");
		expect(form({ state: "idle" })).not.toContain("aria-describedby");
	});

	test("a group is drawn as every group of Settings, its heading and line on top, then its fields, its command, and its own Save (issue 603)", () => {
		const markup = form({ state: "idle" });
		expect(markup).toMatch(/^<form class="settings-group timber-group" aria-labelledby="([^"]*)" aria-busy="false" noValidate=""><div class="settings-group-head"><h4 id="\1" class="settings-group-title">Branch, remote, and folder<\/h4><\/div><fieldset class="timber-group-fields"><span><\/span><\/fieldset>/);
		expect(markup).not.toContain("timber-block-title");
		expect(markup.indexOf("Save runs")).toBeLessThan(markup.indexOf(">Save</button>"));
	});

	test("every group shows the exact save command before it runs", () => {
		expect(form({ state: "idle" })).toContain('aria-label="Branch, remote, and folder save command">timber __app-config apply --scope repository --input-file &lt;settings draft&gt; --result-file &lt;temporary file&gt;</pre>');
		expect(form({ state: "idle" }, true)).toContain("--scope repository --edit-tracked --input-file");
	});

	test("a conflict asks to read again, and says what was typed is kept", () => {
		const markup = form({ state: "conflict", failure });
		expect(markup).toContain("These settings changed outside the app");
		expect(markup).toContain("changed since they were read");
		expect(markup).toContain(">Read again</button>");
	});

	test("refused fields say nothing was saved, and Save held back says why", () => {
		const markup = form({ state: "invalid", fields: ["<root> is invalid"], failure }, false, "Tick \"Change the tracked file\" above to save.");
		expect(markup).toContain("Timber refused these settings");
		expect(markup).toContain("&lt;root&gt; is invalid");
		expect(markup).toContain("Nothing was saved.");
		expect(markup).toMatch(/aria-disabled="true" aria-describedby="[^"]+">Save</);
	});
});

describe("the sprint source and tracker scope as data", () => {
	const JIRA = { site_url: "https://example.atlassian.net" };
	const tracking = (change: Partial<TrackingDraft>, read: TimberValues = { jira: JIRA }) => valuesWith("tracking", { ...draftsOf(read).tracking, ...change }, read);

	test("a board or sprint JQL is set, changed, and cleared, and never both", () => {
		expect<unknown>(tracking({ sprintSource: "board", board: " 12 " }).jira).toEqual({ ...JIRA, board: 12 });
		// Text typed in the other field is never sent.
		expect<unknown>(tracking({ sprintSource: "jql", sprintJql: "sprint in openSprints()", board: "12" }).jira).toEqual({ ...JIRA, sprint_jql: "sprint in openSprints()" });
		const read: TimberValues = { jira: { ...JIRA, board: 12 } };
		const draft = draftsOf(read).tracking;
		expect(draft).toMatchObject({ sprintSource: "board", board: "12", sprintJql: "" });
		expect<unknown>(valuesWith("tracking", { ...draft, board: "34" }, read).jira).toEqual({ ...JIRA, board: 34 });
		expect<unknown>(valuesWith("tracking", { ...draft, sprintSource: "jql", sprintJql: "project = TIM" }, read).jira).toEqual({ ...JIRA, sprint_jql: "project = TIM" });
		expect<unknown>(valuesWith("tracking", { ...draft, sprintSource: "none" }, read).jira).toEqual(JIRA);
		expect<unknown>(valuesWith("tracking", { ...draft, board: "  " }, read).jira).toEqual(JIRA);
		expect<unknown>(tracking({ sprintSource: "jql", sprintJql: "   " }).jira).toEqual(JIRA);
		expect(draftsOf({ jira: { ...JIRA, sprint_jql: "project = TIM" } }).tracking).toMatchObject({ sprintSource: "jql", sprintJql: "project = TIM", board: "" });
		// A board that is not a number goes to Timber as typed, for Timber to refuse at the field.
		expect<unknown>(tracking({ sprintSource: "board", board: "twelve" }).jira).toEqual({ ...JIRA, board: "twelve" });
		expect<unknown>(tracking({ sprintSource: "board", board: "1.5" }).jira).toEqual({ ...JIRA, board: "1.5" });
		// Zero is a whole number, sent for Timber to refuse; one past what JSON keeps exactly goes as text.
		expect<unknown>(tracking({ sprintSource: "board", board: "0" }).jira).toEqual({ ...JIRA, board: 0 });
		expect<unknown>(tracking({ sprintSource: "board", board: "99999999999999999999" }).jira).toEqual({ ...JIRA, board: "99999999999999999999" });
		// Spaces around a key are left out, as Timber's checks of keys would refuse them.
		expect(tracking({ jiraProject: " TIM ", githubProject: " octo/2 ", linearTeam: " ENG " })).toMatchObject({ jira: { project: "TIM" }, github: { project: "octo/2" }, linear: { team: "ENG" } });
	});

	test("the Jira project, GitHub's project and milestone, and Linear's team are set, changed, and cleared", () => {
		expect<unknown>(tracking({ jiraProject: "TIM" }).jira).toEqual({ ...JIRA, project: "TIM" });
		expect<unknown>(valuesWith("tracking", { ...draftsOf({ jira: { ...JIRA, project: "TIM" } }).tracking, jiraProject: "" }, { jira: { ...JIRA, project: "TIM" } }).jira).toEqual(JIRA);
		expect(tracking({ githubProject: "octo/2", githubMilestone: "v0.3", linearTeam: "ENG" }, {})).toEqual({ github: { project: "octo/2", milestone: "v0.3" }, linear: { team: "ENG" } });
		const set: TimberValues = { github: { project: "octo/2", milestone: "v0.3" }, linear: { team: "ENG" } };
		expect<unknown>(tracking({ githubMilestone: "v0.4" }, set).github).toEqual({ project: "octo/2", milestone: "v0.4" });
		expect<unknown>(tracking({ githubProject: "" }, set).github).toEqual({ milestone: "v0.3" });
		// Every field cleared: the table goes, so the machine's applies again.
		const cleared = tracking({ githubProject: "", githubMilestone: "", linearTeam: "" }, set);
		expect("github" in cleared || "linear" in cleared).toBe(false);
		// A table switched off, or left empty by hand, stays as read while nothing is typed in it.
		for (const read of [{ github: false, linear: false }, { github: {}, linear: {} }] as TimberValues[]) {
			expect(tracking({}, read)).toEqual(read);
			expect(groupChanged("tracking", draftsOf(read).tracking, read)).toBe(false);
		}
		expect<unknown>(tracking({ githubMilestone: "v0.3" }, { github: false }).github).toEqual({ milestone: "v0.3" });
	});

	const MACHINE: TimberValues = { jira: { site_url: "https://machine.atlassian.net", board: 7, project: "OPS" }, github: { milestone: "v1" }, linear: { team: "OPS" } };

	test("a repository shows what it inherits, and its own Jira site starts from the machine's", () => {
		expect(jiraDefault("repository", MACHINE)).toBe("https://machine.atlassian.net, board 7, project OPS");
		const fresh = draftsOf({}).tracking;
		expect(withJiraMode(fresh, "set", "repository", MACHINE)).toMatchObject({ jiraMode: "set", siteUrl: "https://machine.atlassian.net", sprintSource: "board", board: "7", jiraProject: "OPS" });
		expect(withJiraMode(fresh, "set", "machine", null)).toEqual({ ...fresh, jiraMode: "set" });
		expect(withJiraMode({ ...fresh, siteUrl: "https://mine.atlassian.net" }, "set", "repository", MACHINE)).toMatchObject({ siteUrl: "https://mine.atlassian.net", board: "" });
		expect(scopePlaceholder("github", "milestone", fresh, "repository", MACHINE, {})).toBe("v1 (machine default)");
		expect(scopePlaceholder("github", "project", fresh, "repository", MACHINE, {})).toBe("Not set");
		// One GitHub field set here replaces the machine's table, milestone included.
		expect(scopePlaceholder("github", "milestone", { ...fresh, githubProject: "octo/2" }, "repository", MACHINE, {})).toBe("Not set");
		expect(scopePlaceholder("linear", "team", fresh, "repository", MACHINE, {})).toBe("OPS (machine default)");
		expect(scopePlaceholder("linear", "team", fresh, "machine", MACHINE, {})).toBe("Not set");
		// A table of the repository's own, switched off or left empty by hand, shadows the machine's.
		for (const own of [false, {}] as const) {
			const values: TimberValues = { github: own, linear: own };
			expect(scopePlaceholder("github", "milestone", draftsOf(values).tracking, "repository", MACHINE, values)).toBe("Not set");
			expect(scopePlaceholder("linear", "team", draftsOf(values).tracking, "repository", MACHINE, values)).toBe("Not set");
		}
	});

	test("the fields draw only the chosen sprint source, and Timber's messages land on them", () => {
		const draft: TrackingDraft = { ...draftsOf({ jira: { ...JIRA, board: 12 } }).tracking, githubProject: "octo" };
		const markup = renderToStaticMarkup(
			<TrackingFields draft={draft} onChange={noop} scope="repository" machine={MACHINE} messages={["jira.sprint_jql is invalid", "github.project is invalid"]} values={{ jira: { ...JIRA, board: 12 } }} credentials={CREDENTIALS} checks={{}} onCheck={noop} busy={false} />,
		);
		expect(markup).toContain(">Current sprint from</legend>");
		expect(markup).toMatch(/>Board ID<\/label><input[^>]*inputMode="numeric" aria-invalid="true"[^>]*value="12"\/>.*?<span[^>]*class="field-error" role="alert">Timber does not accept this value.<\/span>/);
		expect(markup).not.toContain(">Sprint JQL<");
		expect(markup).toMatch(/>Project<\/label><input[^>]*aria-invalid="true"[^>]*value="octo"/);
		expect(markup).toMatch(/>Team<\/label><input[^>]*placeholder="OPS \(machine default\)"/);
		const inherited = renderToStaticMarkup(
			<TrackingFields draft={draftsOf({}).tracking} onChange={noop} scope="repository" machine={MACHINE} messages={[]} values={{}} credentials={CREDENTIALS} checks={{}} onCheck={noop} busy={false} />,
		);
		expect(inherited).toContain("Use the machine default: https://machine.atlassian.net, board 7, project OPS");
		expect(inherited).not.toContain(">Board ID<");
		expect(inherited).toContain("choose &quot;This site&quot; to set them");
	});
});

describe("Timber's settings through the store and the mock engine", () => {
	test("the sections are listed under Timber, and no longer offer timber setup", async () => {
		const { store } = await startedStore();
		store.openDialog({ kind: "settings", section: "machine" });
		// The dialog alone: the sidebar behind it has an "Agents" of its own, its view switch.
		const drawn = render(store);
		const markup = drawn.slice(drawn.indexOf('aria-label="Settings sections"'));
		const order = ["Layout", "Editor", "Agents", "Timber", "Machine", "Repository"].map(label => markup.indexOf(`>${label}<`));
		expect(order.every(at => at >= 0)).toBe(true);
		expect([...order].sort((a, b) => a - b)).toEqual(order);
		expect(markup).not.toContain("Run timber setup");
	});

	test("a save Timber accepts is what the next read shows, and keeps the named workflows", async () => {
		const { store } = await startedStore();
		const read = await store.readTimberSettings({ scope: "repository", repository: TIMBER });
		if (read.outcome !== "read") throw new Error("not read");
		expect(read.command).toBe("timber __app-config read --scope repository");
		const values = valuesWith("git", { ...draftsOf(read.settings.values).git, remote: "upstream" }, read.settings.values);
		const saved = await store.saveTimberSettings({ scope: "repository", repository: TIMBER, revision: read.settings.revision, values, editTracked: true });
		expect(saved).toMatchObject({ outcome: "saved" });
		const again = await store.readTimberSettings({ scope: "repository", repository: TIMBER });
		expect(again).toMatchObject({ outcome: "read", settings: { values: { remote: "upstream", workflows: read.settings.values.workflows } } });
	});

	test("a tracked file is refused without the person's say-so, and a change in between is a conflict", async () => {
		const { store, engine } = await startedStore();
		const read = await store.readTimberSettings({ scope: "repository", repository: TIMBER });
		if (read.outcome !== "read") throw new Error("not read");
		expect(read.settings.tracked).toBe(true);
		const request = { scope: "repository" as const, repository: TIMBER, revision: read.settings.revision, values: read.settings.values, editTracked: false };
		expect(await store.saveTimberSettings(request)).toMatchObject({ outcome: "refused", failure: { diagnostic: expect.stringContaining("tracked by Git") } });
		engine.setTimberConfig(TIMBER, { remote: "origin" });
		expect(await store.saveTimberSettings({ ...request, editTracked: true })).toMatchObject({ outcome: "conflict" });
		expect(await store.readTimberSettings({ scope: "repository", repository: TIMBER })).toMatchObject({ settings: { values: { remote: "origin" } } });
	});

	test("an invalid value is refused by field, and nothing is written", async () => {
		const { store } = await startedStore();
		const read = await store.readTimberSettings({ scope: "machine", repository: null });
		if (read.outcome !== "read") throw new Error("not read");
		const result = await store.saveTimberSettings({ scope: "machine", repository: null, revision: read.settings.revision, values: { ...read.settings.values, agent: { command: " ", args: [], enabled: false } }, editTracked: false });
		expect(result).toMatchObject({ outcome: "invalid", invalidFields: ["agent.command is invalid"] });
		expect(await store.readTimberSettings({ scope: "machine", repository: null })).toEqual(read);
	});

	test("a board that is not a number, or a board with JQL, is refused at its field, and nothing is written", async () => {
		const { store } = await startedStore();
		const read = await store.readTimberSettings({ scope: "repository", repository: TIMBER });
		if (read.outcome !== "read") throw new Error("not read");
		const draft = draftsOf(read.settings.values).tracking;
		const request = { scope: "repository" as const, repository: TIMBER, revision: read.settings.revision, editTracked: true };
		const word = await store.saveTimberSettings({ ...request, values: valuesWith("tracking", { ...draft, board: "twelve" }, read.settings.values) });
		expect(word).toMatchObject({ outcome: "invalid", invalidFields: ["jira.board is invalid"] });
		const both = await store.saveTimberSettings({ ...request, values: { ...read.settings.values, jira: { site_url: "https://example.atlassian.net", board: 3, sprint_jql: "x" } } });
		expect(both).toMatchObject({ outcome: "invalid", invalidFields: ["jira.sprint_jql is invalid"] });
		expect(await store.readTimberSettings({ scope: "repository", repository: TIMBER })).toEqual(read);
		// Accepted, a project key and a team come back as Timber keeps them, in capitals.
		const saved = await store.saveTimberSettings({ ...request, values: valuesWith("tracking", { ...draft, jiraProject: "tim", linearTeam: "eng", githubMilestone: "v0.3" }, read.settings.values) });
		expect(saved).toMatchObject({ outcome: "saved" });
		expect(await store.readTimberSettings({ scope: "repository", repository: TIMBER })).toMatchObject({
			settings: { values: { jira: { site_url: "https://example.atlassian.net", board: 14, project: "TIM" }, linear: { team: "ENG" }, github: { milestone: "v0.3" } } },
		});
	});

	test("a login saved is only ever said to be saved, and a check saves nothing", async () => {
		const { store } = await startedStore();
		const read = await store.readTimberSettings({ scope: "machine", repository: null });
		if (read.outcome !== "read") throw new Error("not read");
		expect(read.settings.path).toBe(MOCK_MACHINE_CONFIG);
		const checked = await store.checkTimberConnection({ scope: "machine", repository: null, integration: "linear", values: read.settings.values, credentials: { linear: { token: SECRET } } });
		expect(checked).toMatchObject({ outcome: "checked", check: { ok: true, source: "draft" } });
		expect(await store.readTimberSettings({ scope: "machine", repository: null })).toEqual(read);
		const saved = await store.saveTimberSettings({ scope: "machine", repository: null, revision: read.settings.revision, values: read.settings.values, credentials: { linear: null }, editTracked: false });
		expect(saved).toMatchObject({ outcome: "saved", credentials: { linear: "removed" } });
		const again = await store.readTimberSettings({ scope: "machine", repository: null });
		expect(again).toMatchObject({ settings: { credentials: { linear: { state: "none" } } } });
		expect(JSON.stringify(again)).not.toContain(SECRET);
	});

	test("a file Timber cannot read, a repository not in the list, and no Timber are failures, never throws", async () => {
		const { store, engine } = await startedStore();
		engine.breakTimberConfig(TIMBER, "Invalid TOML in /work/timber/.timber.toml");
		expect(await store.readTimberSettings({ scope: "repository", repository: TIMBER })).toMatchObject({ outcome: "failed", failure: { diagnostic: "Invalid TOML in /work/timber/.timber.toml" } });
		expect(await store.readTimberSettings({ scope: "repository", repository: "/nowhere" })).toMatchObject({ outcome: "failed", failure: { command: null } });
		expect(await store.readTimberSettings({ scope: "repository", repository: API })).toMatchObject({ outcome: "read", settings: { exists: false, revision: null } });
		const { store: without } = await startedStore(createMockEngine(undefined, sampleTimberStatuses["not-found"]));
		expect(await without.readTimberSettings({ scope: "machine", repository: null })).toMatchObject({ outcome: "failed" });
		const closed = createMockEngine();
		closed.saveTimberSettings = async () => {
			throw new Error("bridge closed");
		};
		const { store: broken } = await startedStore(closed);
		expect(await broken.saveTimberSettings({ scope: "machine", repository: null, revision: null, values: {}, editTracked: false })).toMatchObject({
			outcome: "failed",
			failure: { diagnostic: expect.stringContaining("whether the settings were saved is unknown") },
		});
	});
});

describe("Settings, Machine and Repository in groups (issue 603)", () => {
	const tracking = (draft: TrackingDraft) => renderToStaticMarkup(
		<TrackingCards draft={draft} onChange={noop} scope="repository" machine={sampleMachineValues} messages={[]} values={{}} credentials={CREDENTIALS} checks={{}} onCheck={noop} busy={false} />,
	);

	test("Branch, remote, and folder says once, as its line, what a blank field does; the folder's hint is its own", () => {
		const draft = draftsOf({}).git;
		const grouped = renderToStaticMarkup(<GitFields draft={draft} onChange={noop} scope="repository" machine={null} messages={[]} grouped />);
		expect(grouped).toContain(`class="field-hint">${WORKTREE_FOLDER_HINT.replace("'", "&#x27;")}</span>`);
		expect(grouped).not.toContain(GIT_BLANK_HINT);
		expect(TIMBER_SCOPE_TEXT.groups.git).toBe(GIT_BLANK_HINT);
		// The setup wizard, with no group, keeps both under the folder.
		expect(renderToStaticMarkup(<GitFields draft={draft} onChange={noop} scope="repository" machine={null} messages={[]} />)).toContain(`${WORKTREE_FOLDER_HINT} ${GIT_BLANK_HINT}`.replace("'", "&#x27;"));
	});

	test("Scripts says what its commands are as its line, not between the fields", () => {
		const draft = { ...draftsOf(READ).scripts, mode: "set" as const };
		expect(renderToStaticMarkup(<ScriptsFields draft={draft} onChange={noop} scope="machine" machine={null} messages={[]} grouped />)).not.toContain(SCRIPTS_HINT);
		expect(renderToStaticMarkup(<ScriptsFields draft={draft} onChange={noop} scope="machine" machine={null} messages={[]} />)).toContain(SCRIPTS_HINT);
		expect(TIMBER_SCOPE_TEXT.groups.scripts).toBe(SCRIPTS_HINT);
	});

	test("Issue tracking shows the default tracker in a panel, then a card for GitHub, Jira, and Linear, with the login and its check below", () => {
		const markup = tracking(draftsOf({}).tracking);
		expect(markup).toMatch(/^<div class="settings-rows"><div class="field"><label[^>]*>Default issue tracker<\/label>.*?<\/div><\/div><ul class="settings-cards tracker-cards" aria-label="Issue trackers">/);
		expect([...markup.matchAll(/<h5 class="settings-card-title">([^<]*)<\/h5>/g)].map(match => match[1])).toEqual(["GitHub", "Jira", "Linear"]);
		const cards = markup.split('<li class="settings-card">').slice(1);
		expect(cards).toHaveLength(3);
		const [github, jira, linear] = cards.map(card => card.split('<div class="settings-card-status">')) as [[string, string], [string, string], [string, string]];
		// What names the sprint on top; the login and Test connection below.
		expect(github[0]).toContain(">Project</label>");
		expect(github[1]).toContain(GITHUB_LOGIN_HINT);
		expect(jira[0]).toContain(">Jira site</legend>");
		expect(jira[0]).not.toContain(">Jira email<");
		expect(jira[1]).toContain(">Jira email</label>");
		expect(jira[1]).toContain(">Jira API token</label>");
		expect(linear[0]).toContain(">Team</label>");
		expect(linear[1]).toContain(">Linear API key</label>");
		for (const [, status] of [github, jira, linear]) expect(status).toContain(">Test connection</button>");
		expect(markup).not.toContain("timber-subtitle");
		expect(markup).not.toContain("wizard-subtitle");
	});

	test("while the Jira site is inherited, why the sprint and project are missing is the site choice's hint, which describes it", () => {
		const markup = tracking(draftsOf({}).tracking);
		const [, hintId] = /<fieldset class="settings-choice" aria-describedby="([^"]+)"><legend class="field-label">Jira site<\/legend>/.exec(markup)!;
		expect(markup).toContain(`<p id="${hintId}" class="field-hint">${JIRA_SITE_HINT.replaceAll('"', "&quot;")}</p></fieldset>`);
		const set = tracking({ ...draftsOf({}).tracking, jiraMode: "set" });
		expect(set).toMatch(/<fieldset class="settings-choice"><legend class="field-label">Jira site<\/legend>/);
		expect(set).not.toContain("choose &quot;This site&quot;");
	});
});

describe("the Workflows group", () => {
	const OWN = {
		review: { description: "Review a pull request", post_create: ["gh pr checkout"], agent: { command: "claude", args: ["--permission-mode", "plan"] } },
		shared: false,
	};
	const INHERITED = { shared: { post_create: [] }, ship: { description: "From the machine", post_create: [] } };

	test("the list says what each workflow does and where it comes from, with Edit and Remove for its own, Hide for the machine's, and Show again for a hidden one", () => {
		const markup = renderToStaticMarkup(<WorkflowsFields scope="repository" draft={OWN} onChange={noop} inherited={INHERITED} form={null} onForm={noop} messages={[]} />);
		expect(markup).toContain(">review</span>");
		expect(markup).toContain("Review a pull request");
		expect(markup).toContain("1 setup command · Agent: claude --permission-mode plan");
		for (const label of ["Edit review", "Remove review", "Show shared again", "Hide ship"]) expect(markup).toContain(`aria-label="${label}"`);
		expect(markup).not.toContain('aria-label="Edit ship"');
		expect(markup).toContain(">Hidden here<");
		expect(markup).toContain(">From the machine<");
		expect(markup).toContain(">New workflow</button>");
	});

	test("New workflow sits above a card per workflow, and a card Timber refused is marked (issue 603)", () => {
		const markup = renderToStaticMarkup(<WorkflowsFields scope="machine" draft={OWN} onChange={noop} inherited={{}} form={null} onForm={noop} messages={["workflows.review.agent.command is invalid"]} />);
		expect(markup.indexOf(">New workflow</button>")).toBeLessThan(markup.indexOf('<ul class="settings-cards workflow-cards" aria-label="Named workflows">'));
		expect(markup).toContain('<li class="settings-card refused"><div class="settings-card-fields"><div class="workflow-card-line"><div class="workflow-card-text"><span class="workflow-name mono">review</span>');
		expect(markup).toContain('<li class="settings-card"><div class="settings-card-fields"><div class="workflow-card-line"><div class="workflow-card-text"><span class="workflow-name mono">shared</span>');
		expect(markup).not.toContain("workflow-row");
		// The form opens where New workflow was, above the cards, and takes the keyboard in its Name.
		const open = renderToStaticMarkup(<WorkflowsFields scope="machine" draft={OWN} onChange={noop} inherited={{}} form={{ original: null, fields: newWorkflowFields() }} onForm={noop} messages={[]} />);
		expect(open.indexOf('<fieldset class="workflow-form">')).toBeLessThan(open.indexOf("workflow-cards"));
	});

	test("the setup commands' hint is the list's own, and the empty list does not repeat the group's line", () => {
		const open = renderToStaticMarkup(<WorkflowsFields scope="machine" draft={undefined} onChange={noop} inherited={{}} form={{ original: null, fields: newWorkflowFields() }} onForm={noop} messages={[]} />);
		const [, hintId] = /<fieldset class="list-field" aria-describedby="([^"]+)"><legend class="field-label">Setup command<\/legend>/.exec(open)!;
		expect(open).toContain(`<p id="${hintId}" class="field-hint">Trusted shell commands, run with your permissions in place of the setup scripts`);
		expect(open).toContain("<p class=\"dialog-note\">No named workflows.</p>");
		expect(open).not.toContain("New worktree offers each one");
		expect(TIMBER_SCOPE_TEXT.groups.workflows).toContain("New worktree offers each one in its Workflow field.");
		expect(TIMBER_SCOPE_TEXT.groups.workflows).toContain("Arena presets are not edited here");
	});

	test("the form checks the name as it is typed, and a workflow's agent inherits the ordinary setting and has no start-by-itself", () => {
		const form = { original: null, fields: { ...newWorkflowFields(), name: "Bad Name", agent: { ...newWorkflowFields().agent, mode: "set" as const, command: "codex" } } };
		const markup = renderToStaticMarkup(<WorkflowsFields scope="machine" draft={undefined} onChange={noop} inherited={{}} form={form} onForm={noop} messages={[]} />);
		expect(markup).toContain("Start with a lowercase letter, then use only lowercase letters, digits, - and _.");
		expect(markup).toMatch(/aria-disabled="true"[^>]*>Add workflow</);
		expect(markup).toContain("Use Timber&#x27;s Coding assistant setting");
		expect(markup).toContain("Use Timber&#x27;s Editor setting");
		expect(markup).not.toContain("Start it by itself");
		expect(markup).not.toContain("machine default");
	});

	test("Timber's message about a workflow's field marks its row, and shows at the field once the workflow is open", () => {
		const messages = ["workflows.review.agent.command is invalid"];
		const list = renderToStaticMarkup(<WorkflowsFields scope="machine" draft={OWN} onChange={noop} inherited={{}} form={null} onForm={noop} messages={messages} />);
		expect(list).toContain("Timber refused a field of this workflow. Edit it to see which.");
		const form = { original: "review", fields: workflowFieldsOf("review", OWN.review) };
		const open = renderToStaticMarkup(<WorkflowsFields scope="machine" draft={OWN} onChange={noop} inherited={{}} form={form} onForm={noop} messages={messages} />);
		expect(open).toMatch(/value="claude"[^>]*\/><span[^>]*class="field-hint">[^<]*<\/span><span[^>]*class="field-error" role="alert">Timber does not accept this value.<\/span>/);
	});

	test("a repository that hides every machine workflow says so and offers to show them again", () => {
		const markup = renderToStaticMarkup(<WorkflowsFields scope="repository" draft={false} onChange={noop} inherited={INHERITED} form={null} onForm={noop} messages={[]} />);
		expect(markup).toContain("hides every machine workflow");
		expect(markup).toContain(">Show the machine&#x27;s workflows again</button>");
		expect(markup).toMatch(/disabled=""[^>]*>New workflow</);
	});

});

describe("named workflows through the store and the mock engine", () => {
	const save = async (store: ReturnType<typeof createAppStore>, scope: "machine" | "repository", repository: string | null, change: (draft: never) => unknown) => {
		const read = await store.readTimberSettings({ scope, repository });
		if (read.outcome !== "read") throw new Error("not read");
		return store.saveTimberSettings({ scope, repository, revision: read.settings.revision, values: valuesWithWorkflows(change(read.settings.values.workflows as never) as never, read.settings.values), editTracked: true, saveWorkflows: true });
	};
	const names = async (store: ReturnType<typeof createAppStore>, repository: string) => {
		const list = await store.listWorkflows(repository);
		return list.ok ? list.workflows.map(workflow => workflow.name) : list.message;
	};
	const fields = (name: string) => ({ ...newWorkflowFields(), name });

	test("the sample repository's workflows are read from its settings, and are the sample list", async () => {
		const { store } = await startedStore();
		expect(await store.listWorkflows(TIMBER)).toEqual({ ok: true, workflows: sampleWorkflows });
	});

	test("a workflow made on the machine and one made in a repository are both offered at once", async () => {
		const { store } = await startedStore();
		expect(await save(store, "machine", null, draft => withWorkflow(draft, null, fields("everywhere")))).toMatchObject({ outcome: "saved" });
		expect(await save(store, "repository", API, draft => withWorkflow(draft, null, fields("local")))).toMatchObject({ outcome: "saved" });
		expect(await names(store, API)).toEqual(["everywhere", "local"]);
		expect(await names(store, TIMBER)).toEqual(["everywhere", "review", "triage", "explore"]);
	});

	test("hiding the machine's workflow leaves it out of that repository only", async () => {
		const { store } = await startedStore();
		await save(store, "machine", null, draft => withWorkflow(draft, null, fields("everywhere")));
		expect(await save(store, "repository", API, draft => withHidden(draft, "everywhere"))).toMatchObject({ outcome: "saved" });
		expect(await names(store, API)).toEqual([]);
		expect(await names(store, TIMBER)).toContain("everywhere");
	});

	test("saving workflows keeps every other key, and saving another group keeps the workflows", async () => {
		const { store } = await startedStore();
		const before = await store.readTimberSettings({ scope: "repository", repository: TIMBER });
		if (before.outcome !== "read") throw new Error("not read");
		await save(store, "repository", TIMBER, draft => withWorkflow(draft, null, fields("ship")));
		const after = await store.readTimberSettings({ scope: "repository", repository: TIMBER });
		if (after.outcome !== "read") throw new Error("not read");
		const { workflows: _before, ...restBefore } = before.settings.values;
		const { workflows, ...restAfter } = after.settings.values;
		expect(restAfter).toEqual(restBefore);
		expect(Object.keys(workflows as object)).toEqual(["review", "triage", "explore", "ship"]);
		const values = valuesWith("git", { ...draftsOf(after.settings.values).git, remote: "upstream" }, after.settings.values);
		expect(await store.saveTimberSettings({ scope: "repository", repository: TIMBER, revision: after.settings.revision, values: { ...values, workflows: {} }, editTracked: true })).toMatchObject({ outcome: "saved" });
		const again = await store.readTimberSettings({ scope: "repository", repository: TIMBER });
		expect(again).toMatchObject({ outcome: "read", settings: { values: { remote: "upstream", workflows } } });
	});

	test("a name and a field Timber refuses are named, and nothing is saved", async () => {
		const { store } = await startedStore();
		expect(await save(store, "machine", null, () => ({ "Bad Name": { post_create: [] } }))).toMatchObject({ outcome: "invalid", invalidFields: ["workflows.<name> is invalid"] });
		expect(await save(store, "machine", null, () => ({ ship: { post_create: [" "], agent: { command: "claude", args: [], enabled: true } } }))).toMatchObject({
			outcome: "invalid",
			invalidFields: ["workflows.ship.post_create.0 is invalid", "workflows.ship.agent.enabled is invalid"],
		});
		expect(await names(store, API)).toEqual([]);
	});
});
