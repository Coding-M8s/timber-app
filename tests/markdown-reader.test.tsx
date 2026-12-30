import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { InstallControlsView } from "../src/mainview/components/AppUpdate";
import { type Context, MarkdownAnchor, MarkdownView, blocks } from "../src/mainview/components/MarkdownView";
import { RestartPromptView } from "../src/mainview/components/settings/RestartPrompt";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { updateConfirmText } from "../src/mainview/app-update-format";
import { afterSave, canTickTasks, describeQuitQuestion, describeUnsavedFiles, hasUnsavedEdits, tickRefusal, unsavedFileCount } from "../src/mainview/file-view-format";
import { decodeEntities, headingId, headingIds, markdownLink, markdownTokens, taskBoxes } from "../src/mainview/markdown-format";
import { restartStepAfterPlan } from "../src/mainview/restart-format";
import { createAppStore } from "../src/mainview/store/store";
import type { FileView } from "../src/mainview/store/state";
import type { Engine } from "../src/shared/engine";
import type { WorktreeFileResult } from "../src/shared/worktree-files";
import type { ReactElement } from "react";
import { editableText, isMarkdownPath, textToSave, textToSaveProblem, usesCrLf } from "../src/shared/worktree-files";
import { fileIdOf, fileShows, fileTabOf } from "./support/doc-tabs";
import { describeUnsavedFileQuestion } from "../src/mainview/store/open-documents";

const settle = () => Bun.sleep(0);
const FEATURE = sampleRepositories[0]!.worktrees[1]!;
const nothing = () => {};

async function started(engine: Engine = createMockEngine()) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return store;
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const markdown = (text: string, path = "docs/plan.md") => renderToStaticMarkup(<MarkdownView text={text} path={path} onOpenLink={nothing} onOpenFile={nothing} />);

const view = (change: Partial<FileView> = {}): FileView => ({
	id: "doc-1", worktree: FEATURE.id, preview: false, repository: "/work/timber", worktreePath: FEATURE.path, path: "notes.md", outside: false,
	result: { outcome: "read", path: "notes.md", content: { kind: "text", text: "a\r\nb\r\n", lines: 2 } },
	mode: "edit", draft: null, saving: false, saveProblem: null, diskChange: null, goTo: null, ...change,
});

describe("rendering Markdown", () => {
	test("draws headings, lists, tasks, tables, quotes, code, and emphasis", () => {
		const markup = markdown([
			"# Plan",
			"",
			"Some **bold**, *slanted*, ~~struck~~, and `code` &amp; more.",
			"",
			"- [x] done",
			"- [ ] to do",
			"",
			"3. third",
			"4. fourth",
			"",
			"> quoted",
			"",
			"```ts",
			"if (a < b) {}",
			"```",
			"",
			"| Name | Size |",
			"|:-----|-----:|",
			"| a | 1 |",
			"",
			"---",
		].join("\n"));
		expect(markup).toContain('<h1 id="markdown-plan" tabindex="-1">Plan</h1>');
		expect(markup).toContain("<strong>bold</strong>");
		expect(markup).toContain("<em>slanted</em>");
		expect(markup).toContain("<del>struck</del>");
		expect(markup).toContain("<code>code</code> &amp; more.");
		expect(markup).toMatch(/<input type="checkbox" class="markdown-checkbox" disabled="" readOnly="" aria-label="Done" title="Done" checked=""\/>/);
		expect(markup).toContain('aria-label="Not done"');
		expect(markup).toContain('<ol start="3">');
		expect(markup).toContain("<blockquote><p>quoted</p></blockquote>");
		expect(markup).toContain('<pre class="markdown-code" data-language="ts"><code>if (a &lt; b) {}</code></pre>');
		expect(markup).toContain('<th style="text-align:left">Name</th>');
		expect(markup).toContain('<td style="text-align:right">1</td>');
		expect(markup).toContain("<hr/>");
	});

	test("runs nothing from the file: HTML shows as text, and no link, image, or frame reaches the page", () => {
		const hostile = [
			"<script>alert(1)</script>",
			"",
			"<iframe src=\"https://evil.example\"></iframe>",
			"",
			"Inline <img src=x onerror=\"alert(1)\"> and <a href=\"javascript:alert(1)\">a</a>.",
			"",
			"[click](javascript:alert(1)) [data](data:text/html,<script>alert(1)</script>) [file](file:///etc/passwd)",
			"",
			"![tracker](https://evil.example/pixel.png) ![local](logo.png)",
			"",
			"<style>body { display: none }</style>",
		].join("\n");
		const markup = markdown(hostile);
		for (const tag of ["<script", "<iframe", "<img", "<style", "<a href", "<object", "<embed"]) expect(markup).not.toContain(tag);
		// No attribute from the file: no event handler, no address the page could follow.
		expect(markup).not.toMatch(/<[^>]*\son[a-z]+=/i);
		expect(markup).not.toMatch(/<[^>]*\s(href|src|srcdoc|action|formaction)=/i);
		expect(markup).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
		expect(markup).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
		// Links that are not followed are text, with their address in the tooltip.
		expect(markup).toContain('<span class="markdown-link-off" title="javascript:alert(1) is not opened from here">click</span>');
		expect(markup).toContain('<span class="markdown-link-off" title="file:///etc/passwd is not opened from here">file</span>');
		// Images are their descriptions; a web image can be opened in the browser, never loaded here.
		expect(markup).toContain("Image: tracker");
		expect(markup).toContain('title="Open https://evil.example/pixel.png in the browser"');
		expect(markup).toContain("Image: local");
	});

	test("links open in the browser, in the File tab, or at a heading, and never by the page itself", () => {
		const markup = markdown("[site](https://example.com/a) [plan](../README.md) [top](#plan)\n\n<https://example.com/b>");
		expect(markup).toContain('<a class="markdown-link" role="link" tabindex="0" title="Open https://example.com/a in the browser">site</a>');
		expect(markup).toContain('title="Open README.md here"');
		expect(markup).toContain('title="Go to this heading"');
		expect(markup).toContain('title="Open https://example.com/b in the browser"');
	});

	test("a click or Enter follows a link through the app and keeps the page where it is", () => {
		const opened: string[] = [];
		const files: string[] = [];
		const scrolled: string[] = [];
		const context: Context = { path: "docs/a.md", onOpenLink: url => opened.push(url), onOpenFile: path => files.push(path), nextHeadingId: headingIds(), scrollTo: id => scrolled.push(id), tasks: new Map() };
		const follow = (href: string, how: "click" | "enter" | "space") => {
			const element = MarkdownAnchor({ target: markdownLink(href, context.path), href, context, children: "x" }) as ReactElement<{ onClick?: (event: unknown) => void; onKeyDown?: (event: unknown) => void; href?: string }>;
			expect(element.props.href).toBeUndefined();
			let prevented = false;
			const event = { key: how === "enter" ? "Enter" : " ", preventDefault: () => { prevented = true; } };
			if (how === "click") element.props.onClick?.(event);
			else element.props.onKeyDown?.(event);
			return prevented;
		};
		expect(follow("https://example.com/x", "click")).toBe(true);
		expect(follow("../README.md", "enter")).toBe(true);
		expect(follow("#Next", "click")).toBe(true);
		// Other keys are left to the page, which does nothing with them.
		expect(follow("https://example.com/y", "space")).toBe(false);
		expect(opened).toEqual(["https://example.com/x"]);
		expect(files).toEqual(["README.md"]);
		expect(scrolled).toEqual(["markdown-next"]);
		// A link that is not followed has no handler at all.
		const off = MarkdownAnchor({ target: { kind: "none" }, href: "javascript:x", context, children: "x" }) as ReactElement<Record<string, unknown>>;
		expect(off.type).toBe("span");
		expect(off.props.onClick).toBeUndefined();
	});

	test("reads where a link leads", () => {
		expect(markdownLink("https://example.com/x?y#z", "a.md")).toEqual({ kind: "web", url: "https://example.com/x?y#z" });
		expect(markdownLink("HTTP://Example.com", "a.md")).toEqual({ kind: "web", url: "http://example.com/" });
		expect(markdownLink("docs/b.md", "a.md")).toEqual({ kind: "file", path: "docs/b.md" });
		expect(markdownLink("./b.md#part", "docs/a.md")).toEqual({ kind: "file", path: "docs/b.md" });
		expect(markdownLink("../README.md", "docs/a.md")).toEqual({ kind: "file", path: "README.md" });
		expect(markdownLink("/src/x.ts", "docs/deep/a.md")).toEqual({ kind: "file", path: "src/x.ts" });
		expect(markdownLink("my%20notes.md", "a.md")).toEqual({ kind: "file", path: "my notes.md" });
		expect(markdownLink("#Next Steps", "a.md")).toEqual({ kind: "heading", id: "markdown-next-steps" });
		for (const href of ["../../outside.md", "javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,x", "file:///etc/passwd", "mailto:a@example.com", "vbscript:x", "//evil.example/x", "", "#", " "]) {
			expect(markdownLink(href, "docs/a.md")).toEqual({ kind: "none" });
		}
	});

	test("reads a link in a file outside the worktree from that file's folder, as a complete path", () => {
		expect(markdownLink("run.log", "/tmp/notes/plan.md")).toEqual({ kind: "file", path: "/tmp/notes/run.log" });
		expect(markdownLink("./deeper/a.md#part", "/tmp/notes/plan.md")).toEqual({ kind: "file", path: "/tmp/notes/deeper/a.md" });
		expect(markdownLink("../other/b.md", "/tmp/notes/plan.md")).toEqual({ kind: "file", path: "/tmp/other/b.md" });
		expect(markdownLink("/etc/hosts", "/tmp/notes/plan.md")).toEqual({ kind: "file", path: "/etc/hosts" });
		expect(markdownLink("#Next", "/tmp/notes/plan.md")).toEqual({ kind: "heading", id: "markdown-next" });
		expect(markdownLink("file:///etc/passwd", "/tmp/notes/plan.md")).toEqual({ kind: "none" });
	});

	test("gives headings ids as GitHub does, repeats numbered", () => {
		expect(headingId("Hello, World!")).toBe("markdown-hello-world");
		expect(headingId("Zażółć gęślą")).toBe("markdown-zażółć-gęślą");
		const next = headingIds();
		expect([next("Setup"), next("Setup"), next("Setup")]).toEqual(["markdown-setup", "markdown-setup-1", "markdown-setup-2"]);
	});

	test("reads character references as characters, and keeps unknown ones", () => {
		expect(decodeEntities("a &amp; b &lt;c&gt; &#65;&#x42; &unknown; &#0;")).toBe("a & b <c> AB &unknown; �");
	});
});

describe("editing and saving text", () => {
	test("knows a Markdown file by its name", () => {
		for (const path of ["a.md", "docs/B.MD", "x.markdown"]) expect(isMarkdownPath(path)).toBe(true);
		for (const path of ["a.txt", "md", "a.md.bak", "README"]) expect(isMarkdownPath(path)).toBe(false);
	});

	test("edits with plain new lines and saves with the file's own", () => {
		expect(usesCrLf("a\r\nb\r\n")).toBe(true);
		expect(usesCrLf("a\r\nb\n")).toBe(false);
		expect(usesCrLf("a\nb\n")).toBe(false);
		expect(editableText("a\r\nb\r\n")).toBe("a\nb\n");
		expect(textToSave("a\r\nb\r\n", "a\nb\nc\n")).toBe("a\r\nb\r\nc\r\n");
		expect(textToSave("a\nb\n", "a\nb\nc\n")).toBe("a\nb\nc\n");
		expect(textToSaveProblem("x".repeat(10))).toBeNull();
		expect(textToSaveProblem("x\n".repeat(20_001))).toContain("20,001 lines");
	});

	test("counts edits as unsaved only when they differ from the file", () => {
		expect(hasUnsavedEdits(view())).toBe(false);
		expect(hasUnsavedEdits(view({ draft: "a\nb\n" }))).toBe(false);
		expect(hasUnsavedEdits(view({ draft: "a\nb\nc\n" }))).toBe(true);
		expect(hasUnsavedEdits(view({ draft: "a\n", result: { outcome: "missing", path: "notes.md", message: "gone" } }))).toBe(true);
		expect(unsavedFileCount({ one: view({ draft: "x" }), two: view(), three: view({ draft: "y" }) })).toBe(2);
	});

	test("says what a save answered", () => {
		const saved = afterSave(view({ draft: "c\n", saving: true }), { outcome: "saved", path: "notes.md", content: { kind: "text", text: "c\n", lines: 1 } });
		expect(saved.saving).toBe(false);
		expect(hasUnsavedEdits(saved)).toBe(false);
		expect(afterSave(view({ saving: true }), { outcome: "changed", path: "notes.md", content: { kind: "binary" }, message: "notes.md changed." }).saveProblem).toEqual({ kind: "changed", message: "notes.md changed." });
		expect(afterSave(view(), { outcome: "missing", path: "notes.md", message: "notes.md is not in this worktree." }).saveProblem).toEqual({ kind: "failed", message: "notes.md is not in this worktree. Nothing was saved." });
	});

	test("asks in plain words", () => {
		expect(describeUnsavedFileQuestion("docs/plan.md", { kind: "close" })).toEqual({ title: "Save plan.md?", text: "docs/plan.md has edits that are not saved. Closing it drops them unless you save first." });
		expect(describeUnsavedFiles([])).toBeNull();
		expect(describeUnsavedFiles(["docs/plan.md"])).toBe("plan.md has unsaved edits, which will be lost.");
		expect(describeUnsavedFiles(["a.md", "b.md"])).toBe("2 files have unsaved edits, which will be lost.");
		expect(describeQuitQuestion(0, ["a.md"])).toEqual({ title: "Quit Timber?", text: "a.md has unsaved edits, which will be lost.", stay: "Keep editing" });
		expect(describeQuitQuestion(2, ["a.md"]).text).toEndWith("They open again when Timber does, and agents go back to their conversations. a.md has unsaved edits, which will be lost.");
	});
});

describe("the Markdown reader in the File tab", () => {
	test("opens a Markdown file rendered, with a switch to its source and Edit, and other text files straight in the editor, with no switch", async () => {
		const store = await started();
		store.openFile(FEATURE.id, "docs/plan.md");
		await settle();
		let markup = render(store);
		expect(fileTabOf(store.getState(), FEATURE.id)?.mode).toBe("rendered");
		expect(markup).toContain('<h1 id="markdown-plan" tabindex="-1">Plan</h1>');
		expect(markup).toContain('role="radiogroup" aria-label="How to show docs/plan.md"');
		expect(markup).not.toContain("Read-only");

		store.showFileAs(fileIdOf(store.getState(), FEATURE.id), "source");
		markup = render(store);
		// Source is the editor, read-only, colored as Edit is.
		expect(markup).toContain('<div class="text-editor-host"');
		expect(markup).toContain('<span class="text-editor-language">Markdown</span>');
		expect(markup).toContain("Read-only. Ctrl+F to find");

		store.openFile(FEATURE.id, "report.txt");
		await settle();
		markup = render(store);
		expect(fileTabOf(store.getState(), FEATURE.id)?.mode).toBe("edit");
		expect(markup).not.toContain("Read-only");
		expect(markup).not.toContain("radiogroup");
		expect(markup).toContain('<div class="text-editor-host"');
		expect(markup).toContain("Ctrl+S to save");
		expect(markup).toContain('<span class="text-editor-language">Plain text: no coloring for this kind of file</span>');
		// Its draft starts with the first change.
		expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBeNull();
		store.changeDraft(fileIdOf(store.getState(), FEATURE.id), "line 1: changed\n");
		expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBe("line 1: changed\n");
	});

	test("a page that starts with nothing unsaved says so, so the main process forgets what the page before a reload said (issue 920)", async () => {
		const engine = createMockEngine();
		// What the main process still holds from the page that was reloaded.
		engine.reportUnsavedFiles(2, [FEATURE.path]);
		const before: number[] = [];
		const ready = engine.windowReady.bind(engine);
		engine.windowReady = () => {
			before.push(engine.unsavedFilesReported());
			ready();
		};
		createAppStore(engine, () => () => {}).start();
		engine.windowReady();
		expect(before).toEqual([0]);
		expect(engine.unsavedWorktreesReported()).toEqual([]);
	});

	test("edits the source, keeps the draft across tabs, previews it rendered, and saves only that file", async () => {
		const engine = createMockEngine();
		engine.setWorktreeFile(FEATURE.path, "notes.md", "# Notes\n");
		engine.setWorktreeFile(FEATURE.path, "other.md", "# Other\n");
		const store = await started(engine);
		store.openFile(FEATURE.id, "notes.md");
		await settle();
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		let markup = render(store);
		// The editor itself is drawn in the window, by CodeMirror; here only its frame and status line show.
		expect(markup).toContain('<div class="text-editor-host"');
		expect(markup).toContain("<span>Ln 1, Col 1</span><span>2 lines</span>");
		expect(engine.unsavedFilesReported()).toBe(0);

		store.changeDraft(fileIdOf(store.getState(), FEATURE.id), "# Notes\n\nNew line\n");
		expect(engine.unsavedFilesReported()).toBe(1);
		expect(render(store)).toContain(">Unsaved</span>");

		// Another tab, and back: the draft is still there.
		store.showTab("workspace");
		store.showSession(fileIdOf(store.getState(), store.getState().selection!.worktree));
		expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBe("# Notes\n\nNew line\n");
		store.showFileAs(fileIdOf(store.getState(), FEATURE.id), "rendered");
		expect(render(store)).toContain("<p>New line</p>");
		store.editFile(fileIdOf(store.getState(), FEATURE.id));

		expect(await store.saveFile(fileIdOf(store.getState(), FEATURE.id))).toBe(true);
		expect(engine.readWorktreeFileNow(FEATURE.path, "notes.md")).toBe("# Notes\n\nNew line\n");
		expect(engine.readWorktreeFileNow(FEATURE.path, "other.md")).toBe("# Other\n");
		expect(engine.unsavedFilesReported()).toBe(0);
		markup = render(store);
		expect(markup).not.toContain(">Unsaved</span>");
		expect(markup).toContain(">Done</button>");
		store.discardEdits(fileIdOf(store.getState(), FEATURE.id));
		expect(fileTabOf(store.getState(), FEATURE.id)?.mode).toBe("rendered");
		expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBeNull();
	});

	test("asks before closing or loading from disk over unsaved edits, and opens another file in its own tab", async () => {
		const engine = createMockEngine();
		engine.setWorktreeFile(FEATURE.path, "notes.md", "# Notes\n");
		const store = await started(engine);
		store.openFile(FEATURE.id, "notes.md");
		await settle();
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		store.changeDraft(fileIdOf(store.getState(), FEATURE.id), "edited\n");

		for (const [act, then] of [
			[() => store.closeFile(fileIdOf(store.getState(), FEATURE.id)), { kind: "close" }],
			[() => store.loadFromDisk(fileIdOf(store.getState(), FEATURE.id)), { kind: "load" }],
		] as const) {
			act();
			await settle();
			expect(store.getState().dialog).toEqual({ kind: "unsaved-file", file: fileIdOf(store.getState(), FEATURE.id), then });
			expect(fileTabOf(store.getState(), FEATURE.id)?.path).toBe("notes.md");
			expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBe("edited\n");
			expect(render(store)).toContain("Save notes.md?");
			await store.answerUnsavedFile("keep");
			expect(store.getState().dialog).toBeNull();
			expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBe("edited\n");
		}

		// Opening the same file again shows it, edits and all, without asking.
		store.showTab("workspace");
		store.openFile(FEATURE.id, "notes.md");
		expect(store.getState().dialog).toBeNull();
		expect(fileShows(store.getState(), store.getState().selection!.worktree)).toBe(true);
		expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBe("edited\n");

		// Save, then go on: the file is written, then closed.
		store.closeFile(fileIdOf(store.getState(), FEATURE.id));
		await store.answerUnsavedFile("save");
		expect(engine.readWorktreeFileNow(FEATURE.path, "notes.md")).toBe("edited\n");
		expect(fileTabOf(store.getState(), FEATURE.id)).toBeUndefined();
		expect(store.getState().dialog).toBeNull();

		// Discard, then go on: nothing is written, and the other file opens.
		store.openFile(FEATURE.id, "notes.md");
		await settle();
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		store.changeDraft(fileIdOf(store.getState(), FEATURE.id), "thrown away\n");
		store.openFile(FEATURE.id, "docs/plan.md");
		await store.answerUnsavedFile("discard");
		await settle();
		expect(engine.readWorktreeFileNow(FEATURE.path, "notes.md")).toBe("edited\n");
		expect(fileTabOf(store.getState(), FEATURE.id)?.path).toBe("docs/plan.md");
	});

	test("does not overwrite a file an agent changed meanwhile, unless asked, and keeps the draft", async () => {
		const engine = createMockEngine();
		engine.setWorktreeFile(FEATURE.path, "notes.md", "# Notes\n");
		const store = await started(engine);
		store.openFile(FEATURE.id, "notes.md");
		await settle();
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		store.changeDraft(fileIdOf(store.getState(), FEATURE.id), "mine\n");
		engine.setWorktreeFile(FEATURE.path, "notes.md", "the agent's\n");

		expect(await store.saveFile(fileIdOf(store.getState(), FEATURE.id))).toBe(false);
		expect(engine.readWorktreeFileNow(FEATURE.path, "notes.md")).toBe("the agent's\n");
		expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBe("mine\n");
		expect(fileTabOf(store.getState(), FEATURE.id)?.saveProblem?.kind).toBe("changed");
		expect(render(store)).toContain("notes.md changed on disk since it was opened. Nothing was saved.");
		expect(render(store)).toContain(">Save over it</button>");

		expect(await store.saveFile(fileIdOf(store.getState(), FEATURE.id), { overwrite: true })).toBe(true);
		expect(engine.readWorktreeFileNow(FEATURE.path, "notes.md")).toBe("mine\n");
		expect(fileTabOf(store.getState(), FEATURE.id)?.saveProblem).toBeNull();
	});

	test("a read that lands after editing started does not move what a save checks against", async () => {
		const engine = createMockEngine();
		engine.setWorktreeFile(FEATURE.path, "notes.md", "first\n");
		let release: (() => void) | null = null;
		const held: Engine = {
			...engine,
			readWorktreeFile: async request => {
				const answer: WorktreeFileResult = await engine.readWorktreeFile(request);
				if (release === null) return answer;
				await new Promise<void>(resolve => { const go = release!; release = () => { go(); resolve(); }; });
				return answer;
			},
		};
		const store = await started(held);
		store.openFile(FEATURE.id, "notes.md");
		await settle();
		// An agent writes the file; Load from disk starts and is held; editing starts from what was read before.
		engine.setWorktreeFile(FEATURE.path, "notes.md", "the agent's\n");
		release = () => {};
		store.loadFromDisk(fileIdOf(store.getState(), FEATURE.id));
		// The read has the new text and waits to be let go.
		await settle();
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		store.changeDraft(fileIdOf(store.getState(), FEATURE.id), "first\nmine\n");
		release!();
		await settle();
		await settle();
		// The edits stay over the text they started from, and the File tab says the file changed on disk.
		expect(fileTabOf(store.getState(), FEATURE.id)).toMatchObject({ draft: "first\nmine\n", diskChange: "changed" });
		expect(await store.saveFile(fileIdOf(store.getState(), FEATURE.id))).toBe(false);
		expect(fileTabOf(store.getState(), FEATURE.id)?.saveProblem?.kind).toBe("changed");
		expect(engine.readWorktreeFileNow(FEATURE.path, "notes.md")).toBe("the agent's\n");
	});

	test("keeps the edits when reading the list fails", async () => {
		const engine = createMockEngine();
		engine.setWorktreeFile(FEATURE.path, "notes.md", "# Notes\n");
		const store = await started(engine);
		store.openFile(FEATURE.id, "notes.md");
		await settle();
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		store.changeDraft(fileIdOf(store.getState(), FEATURE.id), "mine\n");
		engine.failTimber(sampleRepositories[0]!.path, "Timber broke");
		await store.reloadRepository(sampleRepositories[0]!.path);
		engine.failReads("Disk gone");
		await store.refresh();
		await settle();
		expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBe("mine\n");
		engine.failReads(null);
		engine.failTimber(sampleRepositories[0]!.path, null);
		await store.refresh();
		expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBe("mine\n");
	});

	test("a failed save says why and keeps the edits", async () => {
		const engine = createMockEngine();
		engine.setWorktreeFile(FEATURE.path, "notes.md", "# Notes\n");
		const store = await started(engine);
		store.openFile(FEATURE.id, "notes.md");
		await settle();
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		store.changeDraft(fileIdOf(store.getState(), FEATURE.id), "mine\n");
		engine.setWorktreeFile(FEATURE.path, "notes.md", null);
		expect(await store.saveFile(fileIdOf(store.getState(), FEATURE.id), { overwrite: true })).toBe(false);
		expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBe("mine\n");
		expect(render(store)).toContain("notes.md is not in this worktree. It may have been moved or deleted. Nothing was saved.");
	});

	test("quitting, restarting, or updating asks while edits are unsaved, even with no session running", async () => {
		const engine = createMockEngine();
		engine.setWorktreeFile(FEATURE.path, "notes.md", "# Notes\n");
		const store = await started(engine);
		store.openFile(FEATURE.id, "notes.md");
		await settle();
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		store.changeDraft(fileIdOf(store.getState(), FEATURE.id), "mine\n");
		expect(engine.requestQuit()).toBe(false);
		expect(store.getState().quitRequest).not.toBeNull();
		expect(render(store)).toContain("notes.md has unsaved edits, which will be lost.");
		store.cancelQuit();

		expect(restartStepAfterPlan({ available: true }, 0, 1)).toEqual({ kind: "confirm" });
		expect(restartStepAfterPlan({ available: true }, 0, 0)).toBe("restart");
		expect(renderToStaticMarkup(<RestartPromptView step={{ kind: "confirm" }} liveTerminals={0} unsavedFiles={["notes.md"]} onRestart={nothing} onLater={nothing} onConfirm={nothing} onCancel={nothing} />))
			.toContain("notes.md has unsaved edits, which will be lost.");
		expect(updateConfirmText(0, ["notes.md"])).toBe("Restart to install the update now? notes.md has unsaved edits, which will be lost.");
		expect(renderToStaticMarkup(<InstallControlsView step={{ kind: "confirm", live: 0 }} unsavedFiles={["notes.md"]} onRestart={nothing} onConfirm={nothing} onCancel={nothing} />))
			.toContain("notes.md has unsaved edits");
		await store.restartForUpdate(false);
		expect(store.getState().appUpdateStep).toEqual({ kind: "confirm", live: 0 });

		store.discardEdits(fileIdOf(store.getState(), FEATURE.id));
		expect(engine.unsavedFilesReported()).toBe(0);
	});
});

describe("ticking a task in the rendered Markdown", () => {
	const boxes = (markup: string) => [...markup.matchAll(/<input type="checkbox" class="markdown-checkbox"[^>]*\/>/g)].map(match => match[0]);
	const titleOf = (box: string) => / title="([^"]*)"/.exec(box)?.[1];
	const enabled = (markup: string) => boxes(markup).filter(box => !box.includes("disabled"));

	async function opened(text: string, path = "tasks.md") {
		const engine = createMockEngine();
		engine.setWorktreeFile(FEATURE.path, path, text);
		const store = await started(engine);
		store.openFile(FEATURE.id, path);
		await settle();
		return { engine, store };
	}

	test("a box can be clicked when the text can be changed, and says what a click does", () => {
		const markup = renderToStaticMarkup(<MarkdownView text={"- [x] done\n- [ ] to do\n"} path="docs/plan.md" onOpenLink={nothing} onOpenFile={nothing} onToggleTask={nothing} />);
		expect(boxes(markup)).toEqual([
			'<input type="checkbox" class="markdown-checkbox" aria-label="Mark not done" title="Mark not done" checked=""/>',
			'<input type="checkbox" class="markdown-checkbox" aria-label="Mark done" title="Mark done"/>',
		]);
		// An issue's text, with no way to open files or tick tasks, keeps every box disabled.
		const issue = renderToStaticMarkup(<MarkdownView text={"- [ ] to do\n"} path="" onOpenLink={nothing} />);
		expect(boxes(issue)).toEqual(['<input type="checkbox" class="markdown-checkbox" disabled="" readOnly="" aria-label="Not done" title="Not done"/>']);
		const refused = renderToStaticMarkup(<MarkdownView text={"- [x] done\n- [ ] to do\n"} path="docs/plan.md" onOpenLink={nothing} taskRefusal="This file is being saved." />);
		expect(boxes(refused).map(titleOf)).toEqual(["Done. This file is being saved.", "Not done. This file is being saved."]);
	});

	test("a click on a box asks for its own task, in the order the tasks show, as it shows", () => {
		const text = "- [ ] a\n  - [x] b\n    1. [ ] c\n- [x] d\n\n  more\n\n> - [ ] e\n";
		const tokens = markdownTokens(text);
		const toggled: [number, boolean][] = [];
		const context: Context = {
			path: "docs/plan.md", onOpenLink: nothing, onOpenFile: nothing, onToggleTask: (task, done) => toggled.push([task, done]),
			nextHeadingId: headingIds(), scrollTo: nothing, tasks: new Map(taskBoxes(tokens).map((box, index) => [box, index])),
		};
		const inputs: ReactElement<{ onChange: () => void; type: string }>[] = [];
		const walk = (node: unknown): void => {
			if (Array.isArray(node)) node.forEach(walk);
			else if (node !== null && typeof node === "object" && "props" in node) {
				const element = node as ReactElement<{ type?: string; children?: unknown }>;
				if (element.type === "input") inputs.push(element as ReactElement<{ onChange: () => void; type: string }>);
				walk(element.props.children);
			}
		};
		walk(blocks(tokens, context));
		for (const input of inputs) input.props.onChange();
		expect(toggled).toEqual([[0, false], [1, true], [2, false], [3, true], [4, false]]);
	});

	test("a click flips that task only and saves the file, as it was otherwise", async () => {
		const { engine, store } = await opened("# Tasks\n\n- [ ] one\n  - [X] two\n\n1. [ ] three\n");
		expect(enabled(render(store))).toHaveLength(3);

		expect(await store.toggleTask(fileIdOf(store.getState(), FEATURE.id), 1, true)).toBe(true);
		expect(engine.readWorktreeFileNow(FEATURE.path, "tasks.md")).toBe("# Tasks\n\n- [ ] one\n  - [ ] two\n\n1. [ ] three\n");
		expect(await store.toggleTask(fileIdOf(store.getState(), FEATURE.id), 2, false)).toBe(true);
		expect(engine.readWorktreeFileNow(FEATURE.path, "tasks.md")).toBe("# Tasks\n\n- [ ] one\n  - [ ] two\n\n1. [x] three\n");
		// The file is not edited: no draft, no Save, nothing unsaved.
		const view = fileTabOf(store.getState(), FEATURE.id)!;
		expect(view).toMatchObject({ mode: "rendered", draft: null, saveProblem: null });
		const markup = render(store);
		expect(markup).not.toContain(">Unsaved</span>");
		expect(markup).not.toContain(">Save</button>");
		expect(enabled(markup)[2]).toContain('aria-label="Mark not done"');
	});

	test("a file with CR LF line endings keeps them", async () => {
		const { engine, store } = await opened("- [ ] one\r\n- [ ] two\r\n");
		expect(await store.toggleTask(fileIdOf(store.getState(), FEATURE.id), 1, false)).toBe(true);
		expect(engine.readWorktreeFileNow(FEATURE.path, "tasks.md")).toBe("- [ ] one\r\n- [x] two\r\n");
	});

	test("a file changed on disk since it was read shows the save problem and is not written over", async () => {
		const { engine, store } = await opened("- [ ] one\n");
		engine.setWorktreeFile(FEATURE.path, "tasks.md", "- [ ] one\n- [ ] the agent's\n");

		expect(await store.toggleTask(fileIdOf(store.getState(), FEATURE.id), 0, false)).toBe(false);
		expect(engine.readWorktreeFileNow(FEATURE.path, "tasks.md")).toBe("- [ ] one\n- [ ] the agent's\n");
		expect(fileTabOf(store.getState(), FEATURE.id)).toMatchObject({ draft: "- [x] one\n", saveProblem: { kind: "changed" } });
		const markup = render(store);
		expect(markup).toContain("tasks.md changed on disk since it was opened. Nothing was saved.");
		expect(markup).toContain(">Save over it</button>");
		// The ticked text is unsaved now, so no box can be clicked until it is saved or dropped.
		expect(enabled(markup)).toEqual([]);

		expect(await store.saveFile(fileIdOf(store.getState(), FEATURE.id), { overwrite: true })).toBe(true);
		expect(engine.readWorktreeFileNow(FEATURE.path, "tasks.md")).toBe("- [x] one\n");
	});

	test("a draft with nothing unsaved follows the ticked file, and Edit shows it", async () => {
		const { engine, store } = await opened("- [ ] one\n");
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		store.showFileAs(fileIdOf(store.getState(), FEATURE.id), "rendered");
		expect(enabled(render(store))).toHaveLength(1);

		expect(await store.toggleTask(fileIdOf(store.getState(), FEATURE.id), 0, false)).toBe(true);
		expect(engine.readWorktreeFileNow(FEATURE.path, "tasks.md")).toBe("- [x] one\n");
		expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBe("- [x] one\n");
		expect(hasUnsavedEdits(fileTabOf(store.getState(), FEATURE.id)!)).toBe(false);
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBe("- [x] one\n");
		expect(render(store)).not.toContain(">Unsaved</span>");
	});

	test("a draft started while the tick saves follows the file, and one typed meanwhile stays", async () => {
		const { engine, store } = await opened("- [ ] one\n");
		engine.delayFileSaves(20);
		const saving = store.toggleTask(fileIdOf(store.getState(), FEATURE.id), 0, false);
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		expect(await saving).toBe(true);
		expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBe("- [x] one\n");
		expect(hasUnsavedEdits(fileTabOf(store.getState(), FEATURE.id)!)).toBe(false);

		store.discardEdits(fileIdOf(store.getState(), FEATURE.id));
		const again = store.toggleTask(fileIdOf(store.getState(), FEATURE.id), 0, true);
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		store.changeDraft(fileIdOf(store.getState(), FEATURE.id), "typed\n");
		expect(await again).toBe(true);
		expect(engine.readWorktreeFileNow(FEATURE.path, "tasks.md")).toBe("- [ ] one\n");
		expect(fileTabOf(store.getState(), FEATURE.id)?.draft).toBe("typed\n");
	});

	test("nothing is ticked over unsaved edits, while saving, for a task shown otherwise, or in a file that is not Markdown", async () => {
		const { engine, store } = await opened("- [ ] one\n");
		store.editFile(fileIdOf(store.getState(), FEATURE.id));
		store.changeDraft(fileIdOf(store.getState(), FEATURE.id), "- [ ] one\n- [ ] typed\n");
		store.showFileAs(fileIdOf(store.getState(), FEATURE.id), "rendered");
		expect(boxes(render(store))).toHaveLength(2);
		expect(enabled(render(store))).toEqual([]);
		expect(boxes(render(store)).map(titleOf)).toEqual(Array(2).fill("Not done. This file has unsaved edits. Save or discard them to tick a task."));
		expect(await store.toggleTask(fileIdOf(store.getState(), FEATURE.id), 0, false)).toBe(false);
		store.discardEdits(fileIdOf(store.getState(), FEATURE.id));

		// A box drawn before the file was read again: the task no longer shows as it did.
		expect(await store.toggleTask(fileIdOf(store.getState(), FEATURE.id), 0, true)).toBe(false);
		expect(engine.readWorktreeFileNow(FEATURE.path, "tasks.md")).toBe("- [ ] one\n");

		engine.delayFileSaves(20);
		const saving = store.toggleTask(fileIdOf(store.getState(), FEATURE.id), 0, false);
		expect(fileTabOf(store.getState(), FEATURE.id)?.saving).toBe(true);
		expect(enabled(render(store))).toEqual([]);
		expect(boxes(render(store)).map(titleOf)).toEqual(["Not done. This file is being saved."]);
		expect(await store.toggleTask(fileIdOf(store.getState(), FEATURE.id), 0, false)).toBe(false);
		expect(await saving).toBe(true);
		expect(engine.readWorktreeFileNow(FEATURE.path, "tasks.md")).toBe("- [x] one\n");

		const text = await opened("- [ ] one\n", "tasks.txt");
		expect(await text.store.toggleTask(fileIdOf(store.getState(), FEATURE.id), 0, false)).toBe(false);
		expect(text.engine.readWorktreeFileNow(FEATURE.path, "tasks.txt")).toBe("- [ ] one\n");
	});

	test("a file whose line endings could not be saved as they were says so on its boxes", async () => {
		const { engine, store } = await opened("# Tasks\r\n\n- [ ] one\n");
		const markup = render(store);
		expect(enabled(markup)).toEqual([]);
		expect(boxes(markup).map(titleOf)).toEqual(["Not done. This file is read-only here. Its lines end in both CR LF and LF, and saving here would make them all one kind. Open it in your editor to change it."]);
		expect(await store.toggleTask(fileIdOf(store.getState(), FEATURE.id), 0, false)).toBe(false);
		expect(engine.readWorktreeFileNow(FEATURE.path, "tasks.md")).toBe("# Tasks\r\n\n- [ ] one\n");
	});

	test("a Markdown file read as text has tasks to tick exactly when there is no reason why not", () => {
		const read = (text: string): WorktreeFileResult => ({ outcome: "read", path: "tasks.md", content: { kind: "text", text, lines: 1 } });
		const texts = ["- [ ] one\n", "- [ ] one\r\n\n"];
		for (const text of texts) for (const outside of [false, true]) for (const saving of [false, true]) for (const draft of [null, "- [ ] one\n", "typed\n"]) {
			const view = { path: "tasks.md", result: read(text), outside, saving, draft };
			expect(canTickTasks(view)).toBe(tickRefusal(view) === null);
		}
		// Unsaved edits over a file that is not text any more are still unsaved.
		const gone = { path: "tasks.md", result: { outcome: "read", path: "tasks.md", content: { kind: "binary" } } as const, outside: false, saving: false, draft: "typed\n" };
		expect(canTickTasks(gone)).toBe(false);
		expect(tickRefusal(gone)).toContain("unsaved edits");
	});

	test("a file outside the worktree shows its tasks disabled", async () => {
		const engine = createMockEngine();
		const outside = `${FEATURE.path}-notes/tasks.md`;
		const store = await started({
			...engine,
			async readFileOutside(request) {
				return request.path === outside ? { outcome: "read", path: outside, content: { kind: "text", text: "- [ ] one\n", lines: 1 } } : engine.readFileOutside(request);
			},
		});
		store.openFile(FEATURE.id, outside);
		await settle();
		expect(fileTabOf(store.getState(), FEATURE.id)).toMatchObject({ outside: true, mode: "rendered" });
		const markup = render(store);
		expect(boxes(markup).map(titleOf)).toEqual(["Not done. This file is read-only here. It is outside this worktree. Open it in your own editor to change it."]);
		expect(enabled(markup)).toEqual([]);
		expect(await store.toggleTask(fileIdOf(store.getState(), FEATURE.id), 0, false)).toBe(false);
	});
});
