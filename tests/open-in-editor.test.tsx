import { DEFAULT_TAGS, writeTags } from "../src/shared/worktree-tags";
import { defaultTerminalAppearance } from "../src/shared/terminal-appearance";
import { DEFAULT_AGENTS } from "../src/shared/agent";
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { EditorSectionView, type EditorSectionViewProps } from "../src/mainview/components/settings/EditorSection";
import { SettingsNavigationContext } from "../src/mainview/components/settings/SettingsLinks";
import {
	EDITOR_SECTION_TEXT, EXAMPLE_WORKTREE, FOLDER_MISSING_REASON, NO_EDITOR_HINT, WINDOWS_EXAMPLE_WORKTREE, chooseEditor, describeEditorAction, draftOf, editEditor, editorDraftModel,
	previewDescription,
} from "../src/mainview/editor-format";
import { createMockEngine, sampleRepositories, sampleUnavailableRepository } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import type { Engine } from "../src/shared/engine";
import { defaultFetchSetting } from "../src/shared/fetch-setting";
import { defaultPullConfirmSetting } from "../src/shared/pull-confirm-setting";
import { defaultAgentReviewSetting } from "../src/shared/agent-review-setting";
import { defaultReviewDeleteSetting } from "../src/shared/review-delete-setting";
import { defaultStateSounds } from "../src/shared/sound-setting";
import { defaultThemeChoice } from "../src/shared/theme";
import { MULTIPLEXER_PRESETS } from "../src/shared/multiplexer";

const settle = () => Bun.sleep(0);
const TIMBER = "/work/timber";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const API_SERVER = "/work/api-server";
const MISSING = "/work/api-server-worktrees/old-removed-folder";

async function startedStore(engine = createMockEngine()) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { store, engine };
}

async function withEditor(command: string, terminal = false) {
	const started = await startedStore();
	await started.store.savePreferences({ editor: { command, terminal } });
	return started;
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);

/** The opening tags of every element with this class name. */
const tagsOf = (markup: string, className: string) => markup.match(new RegExp(`<[a-z0-9]+ [^>]*class="${className}"[^>]*>`, "g")) ?? [];

/** The opening tag of the editor control beside the row of the worktree at `path`. */
function rowEditor(markup: string, path: string): string {
	// The row's tooltip starts with its path. The saved base may follow it.
	const row = [`title="${path}"`, `title="${path} (`].map(start => markup.indexOf(start)).find(at => at >= 0) ?? -1;
	if (row < 0) throw new Error(`No row for ${path}`);
	const tag = /<button [^>]*class="icon-button row-editor"[^>]*>/.exec(markup.slice(row));
	if (!tag) throw new Error(`No editor control after the row for ${path}`);
	return tag[0];
}

describe("the control for a worktree", () => {
	test("with no editor set, it is offered and says it opens Settings", () => {
		const action = describeEditorAction(null, { path: FEATURE, pathExists: true }, false);
		expect(action).toEqual({ available: true, opensSettings: true, command: null, tooltip: `Open in editor. ${NO_EDITOR_HINT}`, reason: null });
	});

	test("with an editor set, its tooltip is the exact command", () => {
		const action = describeEditorAction({ command: "code", terminal: false }, { path: "/work/my repo", pathExists: true }, false);
		expect(action).toMatchObject({ available: true, opensSettings: false, command: "code '/work/my repo'", tooltip: "Open in editor: code '/work/my repo'" });
	});

	test("a terminal editor is available with its exact command, and a folder that is missing is unavailable with the reason", () => {
		expect(describeEditorAction({ command: "nvim", terminal: true }, { path: FEATURE, pathExists: true }, false))
			.toEqual({ available: true, opensSettings: false, command: `nvim ${FEATURE}`, tooltip: `Open in editor: nvim ${FEATURE}`, reason: null });
		expect(describeEditorAction({ command: "code", terminal: false }, { path: MISSING, pathExists: false }, false))
			.toMatchObject({ available: false, reason: FOLDER_MISSING_REASON });
	});

	test("while the editor starts, it cannot be pressed again", () => {
		expect(describeEditorAction({ command: "code", terminal: false }, { path: FEATURE, pathExists: true }, true)).toMatchObject({ available: false, reason: null });
	});
});

describe("Open in editor in the window", () => {
	test("each row has the control beside it, not inside it, and the rows are still the rows", async () => {
		const { store } = await withEditor("code");
		const markup = render(store);
		expect(tagsOf(markup, "icon-button row-editor").length).toBe(7);
		expect(markup.match(/class="row( selected)?"/g)?.length).toBe(7);
		// The row is a button, and a button cannot hold another.
		expect(markup).not.toMatch(/<button [^>]*class="row[^"]*"[^>]*>(?:(?!<\/button>).)*<button/);
		expect(rowEditor(markup, FEATURE)).toContain(`title="Open in editor: code ${FEATURE}"`);
		expect(rowEditor(markup, FEATURE)).toContain('aria-label="Open in editor: feat/github-issue-lookup"');
		expect(rowEditor(markup, FEATURE)).not.toContain("disabled");
	});

	test("the workspace header has it too, for the selected worktree", async () => {
		const { store } = await withEditor("zed --new");
		const [header] = tagsOf(render(store), "button workspace-editor");
		expect(header).toContain(`title="Open in editor: zed --new ${TIMBER}"`);
		expect(header).not.toContain("disabled");
	});

	test("a row whose folder is missing has it disabled, with the reason", async () => {
		const { store } = await withEditor("code");
		const tag = rowEditor(render(store), MISSING);
		expect(tag).toContain("disabled");
		expect(tag).toContain(FOLDER_MISSING_REASON);
	});

	test("with a terminal editor it can be pressed, and says no reason", async () => {
		const { store } = await withEditor("nvim", true);
		const markup = render(store);
		expect(rowEditor(markup, FEATURE)).not.toContain("disabled");
		const [header] = tagsOf(markup, "button workspace-editor");
		expect(header).not.toContain("disabled");
		expect(markup).not.toContain("workspace-editor-reason");
	});

	test("with no editor set, pressing it opens Settings at Editor and starts nothing", async () => {
		const { store, engine } = await startedStore();
		expect(rowEditor(render(store), FEATURE)).toContain('aria-haspopup="dialog"');
		expect(await store.openInEditor({ repository: TIMBER, worktree: FEATURE })).toBeNull();
		expect(store.getState().dialog).toEqual({ kind: "settings", section: "editor" });
		expect(engine.launchedEditors()).toEqual([]);
		expect(render(store)).toMatch(/class="settings-nav-item selected" aria-current="page"[^>]*><svg class="settings-nav-icon"[^]*?<\/svg>Editor</);
	});

	test("a started editor is a toast, and the command was the saved one with the worktree's path", async () => {
		const { store, engine } = await withEditor("code -n");
		const result = await store.openInEditor({ repository: TIMBER, worktree: FEATURE });
		expect(result).toEqual({ outcome: "opened", command: `code -n ${FEATURE}` });
		expect(engine.launchedEditors()).toEqual([{ request: { repository: TIMBER, worktree: FEATURE }, command: `code -n ${FEATURE}` }]);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual(["Opened feat/github-issue-lookup in the editor"]);
		expect(store.getState().editorProblem).toBeNull();
	});

	test("a missing executable is a note that names the command, until dismissed, and is not a toast", async () => {
		const { store, engine } = await withEditor("code");
		engine.endEditorLaunches("not-found");
		await store.openInEditor({ repository: TIMBER, worktree: FEATURE });
		expect(store.getState().toasts).toEqual([]);
		const markup = render(store);
		expect(markup).toContain("Could not open feat/github-issue-lookup in the editor");
		expect(markup).toContain("&quot;code&quot; was not found on the PATH the app was started with");
		expect(markup).toContain(`<pre class="dialog-command" aria-label="Editor command">code ${FEATURE}</pre>`);
		store.dismissEditorProblem();
		expect(render(store)).not.toContain("editor-problem");
	});

	test("an editor that stops right away is a note, and the next one that starts puts it away", async () => {
		const { store, engine } = await withEditor("code");
		engine.endEditorLaunches("fails");
		await store.openInEditor({ repository: TIMBER, worktree: FEATURE });
		expect(store.getState().editorProblem).toMatchObject({ kind: "failed", worktree: FEATURE, command: `code ${FEATURE}` });
		engine.endEditorLaunches("opens");
		await store.openInEditor({ repository: TIMBER, worktree: FEATURE });
		expect(store.getState().editorProblem).toBeNull();
	});

	test("a worktree that is no longer listed is refused, and an engine that does not answer is a failure", async () => {
		const { store } = await withEditor("code");
		await store.openInEditor({ repository: TIMBER, worktree: "/work/elsewhere" });
		expect(store.getState().editorProblem).toMatchObject({ kind: "not-listed", command: null });

		const engine = createMockEngine();
		const broken: Engine = { ...engine, openInEditor: async () => { throw new Error("connection lost"); } };
		const second = await startedStore(broken as typeof engine);
		await second.store.savePreferences({ editor: { command: "code", terminal: false } });
		await second.store.openInEditor({ repository: TIMBER, worktree: FEATURE });
		expect(second.store.getState().editorProblem).toMatchObject({ kind: "failed", message: "The app did not hear whether the editor started: connection lost" });
	});

	test("a terminal editor opens an editor session in that worktree, shown on the Workspace tab, and quitting it ends the session", async () => {
		const { store, engine } = await withEditor("nvim", true);
		store.showTab("pull-request");
		const result = await store.openInEditor({ repository: TIMBER, worktree: FEATURE });
		expect(result).toMatchObject({ outcome: "opened", command: expect.stringContaining(`nvim ${FEATURE}`), session: { kind: "editor", name: "nvim", path: FEATURE } });
		const session = result?.outcome === "opened" ? result.session! : null;
		expect(session).not.toBeNull();
		expect(engine.launchedEditors()).toEqual([]);
		const state = store.getState();
		expect(state.terminals.map(known => known.id)).toContain(session!.id);
		expect(state.shownSessions[session!.worktree]).toBe(session!.id);
		expect(state.tab).toBe("workspace");
		expect(state.selection?.worktree).toBe(session!.worktree);
		expect(state.editorProblem).toBeNull();
		// Each press starts another.
		const again = await store.openInEditor({ repository: TIMBER, worktree: FEATURE });
		expect(again?.outcome === "opened" && again.session?.name).toBe("nvim 2");
		// Quitting the editor leaves a plain shell in the same session.
		engine.endTerminal(session!.id, 0);
		await settle();
		const after = store.getState().terminals.find(known => known.id === session!.id);
		expect(after).toMatchObject({ kind: "terminal", name: "nvim", state: { kind: "running" } });
		expect(after?.endedAgent).toBeUndefined();
	});

	test("a terminal editor is not reported as failing right after it started", async () => {
		const { store, engine } = await withEditor("nvim", true);
		engine.endEditorLaunches("fails");
		expect(await store.openInEditor({ repository: TIMBER, worktree: FEATURE })).toMatchObject({ outcome: "opened", session: { kind: "editor" } });
		expect(store.getState().editorProblem).toBeNull();
	});

	test("a terminal editor opened while another worktree gets selected does not move the selection back", async () => {
		const { store } = await withEditor("nvim", true);
		const [, feature, other] = sampleRepositories[0]!.worktrees;
		store.select(feature!.id);
		store.showTab("pull-request");
		const pending = store.openInEditor({ repository: TIMBER, worktree: FEATURE });
		store.select(other!.id);
		const result = await pending;
		const session = result?.outcome === "opened" ? result.session! : null;
		expect(session).not.toBeNull();
		const state = store.getState();
		expect(state.selection?.worktree).toBe(other!.id);
		expect(state.tab).not.toBe("workspace");
		expect(state.shownSessions[feature!.id]).toBe(session!.id);
	});

	test("a terminal editor closed before the answer that started it came does not come back", async () => {
		const { store, engine } = await withEditor("nvim", true);
		const open = engine.openInEditor.bind(engine);
		engine.openInEditor = async request => {
			const result = await open(request);
			if (result.outcome === "opened" && result.session) {
				await settle();
				await engine.closeTerminal(result.session.id);
				await settle();
			}
			return result;
		};
		expect(await store.openInEditor({ repository: TIMBER, worktree: FEATURE })).toMatchObject({ outcome: "opened" });
		expect(store.getState().terminals).toEqual([]);
	});

	test("a terminal editor that is not found shows the problem and starts no session", async () => {
		const { store, engine } = await withEditor("nvim", true);
		engine.endEditorLaunches("not-found");
		const result = await store.openInEditor({ repository: TIMBER, worktree: FEATURE });
		expect(result).toMatchObject({ outcome: "not-found" });
		expect(store.getState().editorProblem).toMatchObject({ kind: "not-found", worktree: FEATURE });
		expect(store.getState().terminals).toEqual([]);
	});

	test("a terminal editor opens a file of the worktree in its session", async () => {
		const { store } = await withEditor("nvim", true);
		const result = await store.openInEditor({ repository: TIMBER, worktree: FEATURE, file: "src/app.ts" });
		expect(result?.outcome === "opened" && result.session?.command).toContain(`${FEATURE}/src/app.ts`);
	});

	test("one at a time per worktree", async () => {
		const { store, engine } = await withEditor("code");
		const both = [store.openInEditor({ repository: TIMBER, worktree: FEATURE }), store.openInEditor({ repository: TIMBER, worktree: FEATURE })];
		expect(rowEditor(render(store), FEATURE)).toContain("disabled");
		expect(await both[1]).toBeNull();
		await both[0];
		expect(engine.launchedEditors().length).toBe(1);
	});
});

describe("the Editor section of Settings", () => {
	const none = draftOf(null);

	test("a preset fills the command, None empties it, and Other keeps it to edit", () => {
		const zed = chooseEditor(none, "zed");
		expect(zed).toEqual({ choice: "zed", command: "zed", terminal: false });
		expect(chooseEditor(zed, "neovim")).toEqual({ choice: "neovim", command: "nvim", terminal: true });
		expect(chooseEditor(zed, "other")).toEqual({ choice: "other", command: "zed", terminal: false });
		expect(chooseEditor(zed, "none")).toEqual(none);
	});

	test("typing decides the choice from what was typed", () => {
		expect(editEditor(none, { command: "code" }).choice).toBe("vscode");
		expect(editEditor(none, { command: "code --wait" }).choice).toBe("other");
		expect(editEditor(chooseEditor(none, "neovim"), { terminal: false }).choice).toBe("other");
		// Emptying the field is a command still to type, never quietly "None".
		expect(editEditor(chooseEditor(none, "zed"), { command: "  " }).choice).toBe("other");
		expect(draftOf({ command: "nvim", terminal: true }).choice).toBe("neovim");
	});

	test("the model shows the exact command for an example folder, and Save only for a change that can be read", () => {
		const code = editorDraftModel(chooseEditor(none, "vscode"), null);
		expect(code).toEqual({ setting: { command: "code", terminal: false }, error: null, hint: null, warning: null, note: null, example: `code '${EXAMPLE_WORKTREE}'`, canSave: true });
		expect(editorDraftModel(chooseEditor(none, "vscode"), { command: "code", terminal: false }).canSave).toBe(false);
		const broken = editorDraftModel(editEditor(none, { command: `code "x` }), null);
		expect(broken).toMatchObject({ error: "The double quote at character 6 is never closed.", canSave: false, example: null });
		expect(editorDraftModel(editEditor(none, { command: `"" x` }), null).canSave).toBe(false);
		expect(editorDraftModel(none, { command: "code", terminal: false })).toEqual({ setting: null, error: null, hint: null, warning: null, note: null, example: null, canSave: true });
		expect(editorDraftModel(none, null).canSave).toBe(false);
	});

	test("Other with nothing typed cannot be saved, so it never clears a saved editor by accident", () => {
		const saved = { command: "code", terminal: false };
		for (const draft of [chooseEditor(none, "other"), editEditor(draftOf(saved), { command: "" })]) {
			expect(editorDraftModel(draft, saved)).toMatchObject({ setting: null, canSave: false, hint: "Type a command, or choose None for no editor." });
		}
		expect(editorDraftModel(chooseEditor(draftOf(saved), "none"), saved)).toMatchObject({ setting: null, canSave: true });
	});

	test("a known terminal editor without Runs in a terminal gets a warning, and can still be saved", () => {
		for (const [command, name] of [["vim", "vim"], ["/usr/bin/nvim -p", "nvim"], ["hx", "hx"], ["nano", "nano"], ["micro", "micro"], ["vi", "vi"], ["emacs -nw", "emacs -nw"], [`"C:\\Tools\\nvim.exe"`, "nvim"]] as const) {
			const model = editorDraftModel(editEditor(none, { command }), null);
			expect(model.warning).toBe(`${name} runs in a terminal. Without "Runs in a terminal" it would be started with no terminal to show it in.`);
			expect(model.canSave).toBe(true);
			expect(editorDraftModel(editEditor(none, { command, terminal: true }), null).warning).toBeNull();
		}
		for (const command of ["code", "emacs", "zed", "vimdiff-free-editor"]) expect(editorDraftModel(editEditor(none, { command }), null).warning).toBeNull();
	});

	test("Zed says that zeditor is tried where zed is not on the PATH, however the command came to start with zed", () => {
		const note = 'Where "zed" is not on the PATH, "zeditor" is tried, the name some Linux packages install it under. The command that ran is shown once the editor is started.';
		expect(editorDraftModel(chooseEditor(none, "zed"), null)).toMatchObject({ setting: { command: "zed", terminal: false }, note, example: `zed '${EXAMPLE_WORKTREE}'`, canSave: true });
		expect(editorDraftModel(editEditor(none, { command: "zed --new" }), null).note).toBe(note);
		for (const command of ["code", "zeditor", "/usr/bin/zed", "nvim", "constructor"]) expect(editorDraftModel(editEditor(none, { command }), null).note).toBeNull();
		// A terminal editor is looked for under its other names too.
		expect(editorDraftModel(editEditor(none, { command: "zed", terminal: true }), null).note).toBe(note);
	});

	test("on Windows the example folder is a Windows path, and VS Code's and Cursor's launchers say what runs in their place", () => {
		expect(WINDOWS_EXAMPLE_WORKTREE).toBe("C:\\work\\my project-worktrees\\feat login");
		const code = editorDraftModel(chooseEditor(none, "vscode"), null, true);
		expect(code).toEqual({
			setting: { command: "code", terminal: false }, error: null, hint: null, warning: null,
			note: "On Windows, code.cmd is not run through cmd.exe: the editor's own Code.exe in its install runs in its place, with the same arguments.",
			example: `code '${WINDOWS_EXAMPLE_WORKTREE}'`, canSave: true,
		});
		const cursor = "On Windows, cursor.cmd is not run through cmd.exe: the editor's own Cursor.exe in its install runs in its place, with the same arguments.";
		for (const command of ["cursor", "Cursor --new-window", `"C:\\Users\\me\\AppData\\Local\\Programs\\cursor\\resources\\app\\bin\\cursor.cmd"`]) {
			expect(editorDraftModel(editEditor(none, { command }), null, true).note).toBe(cursor);
		}
		expect(editorDraftModel(editEditor(none, { command: "CODE.CMD" }), null, true).note).toContain("code.cmd is not run");
		for (const command of ["notepad", "code-insiders", "subl", "constructor"]) expect(editorDraftModel(editEditor(none, { command }), null, true).note).toBeNull();
		// Elsewhere code and cursor are what they are.
		expect(editorDraftModel(editEditor(none, { command: "cursor" }), null).note).toBeNull();
		expect(previewDescription(true)).toBe(`For a worktree at ${WINDOWS_EXAMPLE_WORKTREE} this runs`);
		const markup = view({ draft: chooseEditor(none, "vscode"), windows: true });
		expect(markup).toContain(`<pre class="dialog-command" aria-label="Example command" aria-describedby=`);
		expect(markup).toContain(`code &#x27;${WINDOWS_EXAMPLE_WORKTREE}&#x27;</pre>`);
		expect(markup).toContain(`class="settings-group-text">${previewDescription(true)}</p>`);
		expect(markup).not.toContain(EXAMPLE_WORKTREE);
	});

	const view = (props: Partial<EditorSectionViewProps>) => renderToStaticMarkup(
		<EditorSectionView draft={none} saved={null} save={{ state: "idle" }} onChoose={() => {}} onEdit={() => {}} onSave={() => {}} {...props} />,
	);

	test("draws the presets, the command, and the example command", () => {
		const markup = view({ draft: chooseEditor(none, "vscode") });
		for (const label of ["None", "VS Code", "Zed", "Neovim", "Other command"]) expect(markup).toContain(`<span class="check-text">${label}</span>`);
		expect(markup).toContain(`<input type="radio" name="editor-choice" checked="" value="vscode"/>`);
		expect(markup).toContain('value="code"');
		expect(markup).toContain(`<pre class="dialog-command" aria-label="Example command">code &#x27;${EXAMPLE_WORKTREE}&#x27;</pre>`);
		expect(markup).toContain(`class="settings-group-text">${previewDescription(false)}</p>`);
		expect(markup).toContain(`<button type="submit" class="button primary" data-reserve="Saving" aria-disabled="false">Save</button>`);
	});

	test("says it is the app's Open in editor, apart from Timber's own editor, and links to Machine and Repository inside Settings", () => {
		const markup = view({});
		expect(markup).toContain(`<p class="settings-section-text">${EDITOR_SECTION_TEXT.description.replaceAll("'", "&#x27;")}</p>`);
		expect(EDITOR_SECTION_TEXT.description).toContain("Open in editor");
		expect(markup).toContain(EDITOR_SECTION_TEXT.timberNote.replaceAll("'", "&#x27;"));
		// Outside Settings there is nothing to show, so no link is drawn, and the Timber note is the row.
		expect(markup).not.toContain("preset-row");
		expect(markup).toContain(`<div class="field"><span class="field-hint">${EDITOR_SECTION_TEXT.timberNote.replaceAll("'", "&#x27;")}</span></div>`);
		expect(view({ draft: chooseEditor(none, "zed") })).toContain(">Command</label>");
		const linked = renderToStaticMarkup(
			<SettingsNavigationContext value={{ show: () => {}, saving: false }}>
				<EditorSectionView draft={none} saved={null} save={{ state: "idle" }} onChoose={() => {}} onEdit={() => {}} onSave={() => {}} />
			</SettingsNavigationContext>,
		);
		expect(linked).toContain(`<div class="preset-row" role="group" aria-label="Timber&#x27;s editor"><span class="field-label">Timber&#x27;s editor</span><button type="button" class="button quiet">Machine</button><button type="button" class="button quiet">Repository</button></div>`);
		const saving = renderToStaticMarkup(
			<SettingsNavigationContext value={{ show: () => {}, saving: true }}>
				<EditorSectionView draft={none} saved={null} save={{ state: "idle" }} onChoose={() => {}} onEdit={() => {}} onSave={() => {}} />
			</SettingsNavigationContext>,
		);
		expect(saving).toContain(`<button type="button" class="button quiet" disabled="">Machine</button>`);
	});

	/** The titles of the groups drawn, in order. */
	const groupTitles = (markup: string) => [...markup.matchAll(/<h4 [^>]*class="settings-group-title">([^<]*)<\/h4>/g)].map(match => match[1]);
	/** The one line under Command: the input's description, as drawn after it. */
	const commandNote = (markup: string) => {
		const input = /<input id="([^"]+)" class="field-input mono"[^>]*aria-describedby="([^"]+)"[^>]*\/>(<span [^>]*>[^<]*<\/span>)<\/div>/.exec(markup);
		if (!input) throw new Error("No Command field");
		expect(input[3]).toContain(`id="${input[2]}"`);
		return input[3];
	};

	test("is in three groups, Editor, Command, and Preview, and with None only Editor shows, with its note under the choice", () => {
		expect(groupTitles(view({ draft: chooseEditor(none, "vscode") }))).toEqual(["Editor", "Command", "Preview"]);
		const empty = view({});
		expect(groupTitles(empty)).toEqual(["Editor"]);
		expect(empty).not.toContain("field-input mono");
		expect(empty).not.toContain("Runs in a terminal");
		expect(empty).toMatch(new RegExp(`<fieldset class="settings-choice" aria-describedby="([^"]+)">[^]*?</fieldset><span id="\\1" class="field-hint">${EDITOR_SECTION_TEXT.noneHint}</span>`));
		// Saving None over a saved editor still offers Save.
		expect(view({ saved: { command: "code", terminal: false } })).toContain(`<button type="submit" class="button primary" data-reserve="Saving" aria-disabled="false">Save</button>`);
		expect(view({ draft: chooseEditor(none, "zed") })).not.toContain(EDITOR_SECTION_TEXT.noneHint);
	});

	test("an unreadable command says why under Command, in place of its hint, with no Preview, and Save is disabled", () => {
		const markup = view({ draft: editEditor(none, { command: `code "x` }) });
		expect(commandNote(markup)).toMatch(/^<span id="[^"]+" class="field-hint error" role="alert">The double quote at character 6 is never closed\.<\/span>$/);
		expect(markup).not.toContain(EDITOR_SECTION_TEXT.commandHint);
		expect(markup).toContain('aria-invalid="true"');
		expect(groupTitles(markup)).toEqual(["Editor", "Command"]);
		expect(markup).toContain(`<button type="submit" class="button primary" data-reserve="Saving" aria-disabled="true">Save</button>`);
	});

	test("under Command is its hint, or in its place what to do or the terminal editor warning, and the Zed note sits under the example", () => {
		expect(commandNote(view({ draft: chooseEditor(none, "vscode") }))).toMatch(/class="field-hint">The executable first, on the PATH or as a full path; quotes group words with spaces\. The worktree folder goes last, or where you write \{path\}\.<\/span>$/);
		const other = view({ draft: chooseEditor(none, "other") });
		expect(commandNote(other)).toMatch(/class="field-hint">Type a command, or choose None for no editor\.<\/span>$/);
		expect(groupTitles(other)).toEqual(["Editor", "Command"]);
		expect(commandNote(view({ draft: editEditor(none, { command: "vim" }) }))).toMatch(/class="field-hint" role="status">vim runs in a terminal\. Without &quot;Runs in a terminal&quot; it would be started with no terminal to show it in\.<\/span>$/);
		const zed = view({ draft: chooseEditor(none, "zed") });
		expect(zed).toMatch(/<pre class="dialog-command" aria-label="Example command" aria-describedby="([^"]+)">zed [^<]*<\/pre><span id="\1" class="field-hint">Where &quot;zed&quot; is not on the PATH, &quot;zeditor&quot; is tried,/);
		expect(view({ draft: chooseEditor(none, "vscode") })).not.toContain("is tried");
	});

	test("no longer stacks notes in boxes of their own: every note is a field's hint", () => {
		const drafts = [none, chooseEditor(none, "other"), chooseEditor(none, "zed"), editEditor(none, { command: "vim" }), editEditor(none, { command: `code "x` })];
		for (const draft of drafts) {
			const markup = view({ draft });
			for (const old of ["sidebar-error", "dialog-note", "This command cannot be read", "This looks like a terminal editor"]) expect(markup).not.toContain(old);
		}
	});

	test("Neovim says it opens in a new session, and no longer that terminal editors are unsupported", () => {
		const markup = view({ draft: chooseEditor(none, "neovim") });
		expect(markup).toContain("Opens in a new session of the worktree.");
		expect(markup).not.toContain("not started from here");
		expect(markup).toContain(`nvim &#x27;${EXAMPLE_WORKTREE}&#x27;`);
	});

	test("is listed in Settings and saves through the preferences", async () => {
		const { store, engine } = await startedStore();
		store.openDialog({ kind: "settings", section: "editor" });
		const markup = render(store);
		expect(markup).toMatch(/class="settings-nav-item"[^>]*><svg class="settings-nav-icon"[^]*?<\/svg>Layout</);
		expect(markup).toMatch(/class="settings-nav-item selected" aria-current="page"[^>]*><svg class="settings-nav-icon"[^]*?<\/svg>Editor</);
		expect(markup).toContain('<h3 id="');
		expect(markup).toMatch(/class="settings-section-title">Editor</);
		await store.savePreferences({ editor: { command: "zed", terminal: false } });
		expect(await engine.loadPreferences()).toEqual({ sidebarSide: "left", sidePanelSide: "right" as const, sidePanelOrder: [], planLimitsPlace: "title-bar" as const, agentChipsPlace: "right" as const, planLimitsColors: {}, rememberDialogs: true, dialogFrames: {}, showIgnoredFiles: true, focusAfterStartWork: true, copyOnSelect: true, copyOnSelectInFiles: false, recordTerminals: false, terminalCtrlCopyPaste: true, terminalProgramCopy: false, terminalFind: true, terminalGraphemes: true, changesTrialSections: false, changesGraph: true, changesReview: true, commitDetailsOnHover: true, showLineBlame: true, fileOpensIn: "preview" as const, showOrchestration: false, orchestrationPlace: "below" as const, agentFollowUpsOff: [], crewAnswerers: "both" as const, agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, reviewRounds: 3, crews: { list: [], default: "", repositories: {} }, speechToText: false, tags: writeTags(DEFAULT_TAGS), mergedName: "purple" as const, worktreeColors: "full" as const, editor: { command: "zed", terminal: false }, agents: DEFAULT_AGENTS, multiplexers: MULTIPLEXER_PRESETS, generateWith: "", idleSleep: 0 as const, chops: [], useChops: true, chopOrder: {}, fileChopSounds: {}, playChopSounds: true, shortcuts: {}, fetch: defaultFetchSetting(), pull: defaultPullConfirmSetting(), reviewDelete: defaultReviewDeleteSetting(), agentReviews: defaultAgentReviewSetting(), zoom: 1, reviewTextSize: 1, theme: defaultThemeChoice(), customThemes: [], terminal: defaultTerminalAppearance(), sessionNames: "plain" as const, statusNotifications: true, notifyStates: ["needs-you", "done", "error", "crashed"] as const, sounds: defaultStateSounds(), dmabuf: "auto" as const, compositing: true, keepSessions: true, timber: { kind: "bundled" as const } });
	});
});

describe("the mock engine", () => {
	test("acts out each ending, and refuses an unknown one", async () => {
		const engine = createMockEngine();
		expect(await engine.openInEditor({ repository: TIMBER, worktree: FEATURE })).toEqual({ outcome: "not-configured" });
		await engine.savePreferences({ editor: { command: "code", terminal: false } });
		expect((await engine.openInEditor({ repository: TIMBER, worktree: FEATURE })).outcome).toBe("opened");
		engine.endEditorLaunches("not-found");
		expect(await engine.openInEditor({ repository: TIMBER, worktree: FEATURE })).toMatchObject({ outcome: "not-found", executable: "code" });
		await engine.savePreferences({ editor: { command: "zed", terminal: false } });
		const missing = await engine.openInEditor({ repository: TIMBER, worktree: FEATURE });
		expect(missing.outcome === "not-found" && missing.message).toBe('Could not start the editor. Neither "zed" nor "zeditor" was found on the PATH the app was started with: /usr/local/bin:/usr/bin:/bin. Use the full path in Settings, Editor.');
		engine.endEditorLaunches("fails");
		expect((await engine.openInEditor({ repository: TIMBER, worktree: FEATURE })).outcome).toBe("failed");
		expect((await engine.openInEditor({ repository: API_SERVER, worktree: MISSING })).outcome).toBe("not-listed");
		engine.setRepositories([sampleUnavailableRepository]);
		expect(await engine.openInEditor({ repository: sampleUnavailableRepository.path, worktree: sampleUnavailableRepository.path }))
			.toEqual({ outcome: "not-listed", message: `Git cannot read the repository at ${sampleUnavailableRepository.path}. No editor was started.` });
		expect(() => engine.endEditorLaunches("explodes" as never)).toThrow("Unknown ending: explodes");
	});
});
