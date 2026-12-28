import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { WorktreeMenuView } from "../src/mainview/components/WorktreeMenu";
import { repositoryMenuEntries } from "../src/mainview/components/RepositoryMenu";
import { SetTagDialogView, TagField } from "../src/mainview/components/TagField";
import { CheckOutDialogView } from "../src/mainview/components/CheckOutPullRequestDialog";
import { TagsSectionView } from "../src/mainview/components/settings/TagsSection";
import { HeaderColorDialogView } from "../src/mainview/components/HeaderColorDialog";
import { TagColorChoice } from "../src/mainview/components/TagColorPicker";
import { tagStyle } from "../src/mainview/tag-style";
import { DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME } from "../src/shared/builtin-themes";
import { customTagTintStrength } from "../src/shared/theme";
import { browserSampleRepositories, browserSampleTags, createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { paletteEntries } from "../src/mainview/palette";
import { groupMenuItems, repositoryMenuItems } from "../src/mainview/repository-menu-format";
import { chooseFromRepositoryMenu } from "../src/mainview/sidebar-groups";
import { createAppStore } from "../src/mainview/store/store";
import { MERGED_GROUP_DESCRIPTION, REMOVE_TAG_NOTE, TAGS_SECTION_DESCRIPTION, type TagDraft, WORKTREE_COLORS_LEGEND, WORK_KEPT_NOTE, addTagDraft, editTagDraft, removeTagDraft, tagDraftsOf, tagsDraftModel } from "../src/mainview/tags-settings-format";
import { tagMenuItems, tagOfMenuItem, worktreeMenuItems, worktreeMenuKeyAction } from "../src/mainview/worktree-menu-format";
import { createWorktreeDialogController } from "../src/mainview/components/worktree-modes/dialog-controller";
import { DEFAULT_TAGS, type Tag, emptySidebarTags, worktreeTagId } from "../src/shared/worktree-tags";
import { WORKTREE_COLORS_TITLE } from "../src/shared/worktree-colors";

const settle = async () => {
	for (let round = 0; round < 8; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const API_SERVER = sampleRepositories[1]!.path;
const LOOKUP = "/work/timber-worktrees/feat-github-issue-lookup";
const BOTS: Tag[] = [...DEFAULT_TAGS, { id: "tag-1", name: "Bots", color: 5 }];
const CHOICES = { mergedName: "purple", worktreeColors: "full" } as const;

async function startedStore(engine = createMockEngine()) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { store, engine };
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const rowOf = (markup: string, path: string) => {
	const start = markup.indexOf(`data-worktree-path="${path}"`);
	expect(start).toBeGreaterThan(-1);
	return markup.slice(markup.lastIndexOf("<div", start), markup.indexOf("</div></div>", start));
};

describe("tags in the sidebar", () => {
	test("every worktree is Work until it has another tag, and a header has no color until one is picked", async () => {
		const { store } = await startedStore();
		const markup = render(store);
		expect(rowOf(markup, LOOKUP)).toContain('data-tag="work" style="--tag:var(--tag-1)"');
		expect(markup).not.toContain("group-head colored");
		expect(store.getState().sidebarTags).toEqual(emptySidebarTags());
	});

	test("a tag set from the row's menu shows at once, and survives a new store over the same engine, as after a restart", async () => {
		const { store, engine } = await startedStore();
		expect(await store.setWorktreeTag(TIMBER, LOOKUP, "review")).toMatchObject({ outcome: "saved" });
		expect(rowOf(render(store), LOOKUP)).toContain('data-tag="review" style="--tag:var(--tag-2)"');
		expect(rowOf(render(store), LOOKUP)).toContain("Tag: Review");
		const again = await startedStore(engine);
		expect(worktreeTagId(again.store.getState().sidebarTags, TIMBER, LOOKUP)).toBe("review");
	});

	test("a tag or color that is not saved is a toast, and changes nothing shown", async () => {
		const { store } = await startedStore();
		expect(await store.setWorktreeTag(TIMBER, LOOKUP, "tag-9")).toEqual({ outcome: "unknown" });
		expect(store.getState().toasts.at(-1)).toMatchObject({ text: "Could not set the tag: the repository, group, arena, or tag is no longer there.", problem: true });
		expect(store.getState().sidebarTags).toEqual(emptySidebarTags());
	});

	test("Color on a repository's or group's menu colors only that header", async () => {
		const { store } = await startedStore();
		expect(await store.createGroup("Clients", API_SERVER)).toBe(true);
		const group = store.getState().repositoryGroups.groups[0]!.id;
		chooseFromRepositoryMenu(store, TIMBER, { kind: "color", color: 3 }, () => {});
		await store.setHeaderColor({ kind: "group", id: group }, 2);
		await settle();
		const markup = render(store);
		expect(markup).toContain('class="group-head colored" style="--tag:var(--tag-3)"');
		expect(markup).toContain('class="repository-group-head colored" style="--tag:var(--tag-2)"');
		// The worktrees keep their own tag.
		expect(rowOf(markup, LOOKUP)).toContain('data-tag="work"');
		await store.setHeaderColor({ kind: "repository", path: TIMBER }, null);
		expect(render(store)).not.toContain('class="group-head colored"');
	});

	test("a custom color draws in itself with its own tint, and Custom... opens the color dialog (issue 531)", async () => {
		const { store } = await startedStore();
		chooseFromRepositoryMenu(store, TIMBER, { kind: "custom-color" }, () => {});
		expect(store.getState().dialog).toEqual({ kind: "header-color", target: { kind: "repository", path: TIMBER } });
		store.closeDialog();
		await store.setHeaderColor({ kind: "repository", path: TIMBER }, "#00ee55");
		await store.savePreferences({ tags: [{ id: "work", name: "Work", color: "#ff8800" }] });
		await settle();
		const markup = render(store);
		expect(markup).toMatch(/class="group-head colored" style="--tag:#00ee55;--tag-tint:\d+%"/);
		expect(rowOf(markup, LOOKUP)).toMatch(/style="--tag:#ff8800;--tag-tint:\d+%"/);
		// The tint follows the theme that shows: each theme's own, so the words stay clear in it.
		for (const theme of [DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME]) {
			expect(tagStyle("#00ee55", theme) as Record<string, string>).toEqual({ "--tag": "#00ee55", "--tag-tint": `${Math.round(customTagTintStrength(theme.ui, "#00ee55") * 100)}%` });
		}
		expect(tagStyle(2, DEFAULT_LIGHT_THEME) as Record<string, string>).toEqual({ "--tag": "var(--tag-2)" });
	});

	test("a worktree removed with Done loses its tag, so one made later at its path is Work", async () => {
		const { store, engine } = await startedStore();
		await store.setWorktreeTag(TIMBER, LOOKUP, "review");
		const preview = await engine.previewDone({ repository: TIMBER, path: LOOKUP, options: { keepBranch: false, keepIgnored: false, base: null, review: "keep" } });
		if (preview.outcome !== "previewed") throw new Error("no preview");
		expect((await store.applyDone({ repository: TIMBER, path: LOOKUP, preview: preview.id })).outcome).toBe("removed");
		expect((await engine.listSidebarTags()).worktrees).toEqual({});
	});

	test("removing a tag in Settings moves its worktrees back to Work", async () => {
		const { store } = await startedStore();
		await store.savePreferences({ tags: BOTS });
		await store.setWorktreeTag(TIMBER, LOOKUP, "tag-1");
		expect(rowOf(render(store), LOOKUP)).toContain('data-tag="tag-1"');
		await store.savePreferences({ tags: [...DEFAULT_TAGS] });
		await settle();
		expect(rowOf(render(store), LOOKUP)).toContain('data-tag="work"');
		expect(store.getState().sidebarTags.worktrees).toEqual({});
	});

	test("the browser build's sample has worktrees of every tag and colored headers", async () => {
		const { store } = await startedStore(createMockEngine(browserSampleRepositories, undefined, { sidebar: browserSampleTags }));
		const markup = render(store);
		for (const tag of browserSampleTags.tags.filter(tag => tag.id !== "work")) expect(markup).toContain(`data-tag="${tag.id}"`);
		expect(markup).toContain('class="group-head colored" style="--tag:var(--tag-3)"');
		expect(markup).toContain('class="repository-group-head colored" style="--tag:var(--tag-2)"');
	});
});

describe("the menus", () => {
	const worktree = sampleRepositories[0]!.worktrees[1]!;

	test("a row's menu offers Tag before Done, opening the tags with their colors and the current one checked", () => {
		const items = worktreeMenuItems(worktree, false, undefined, { tags: BOTS, current: "review" });
		expect(items.map(item => item.label).slice(-4)).toEqual(["Tag", "Run setup", "Start workflow…", "Done"]);
		const tag = items.at(-4)!;
		expect(tag.submenu?.items.map(item => [item.label, item.swatch, item.checked])).toEqual([["Work", 1, false], ["Review", 2, true], ["Bots", 5, false]]);
		expect(tagOfMenuItem("tag:review")).toBe("review");
		expect(tagOfMenuItem("done")).toBeNull();
		// Without the tags, as in a menu drawn on its own, there is no Tag.
		expect(worktreeMenuItems(worktree).map(item => item.label)).not.toContain("Tag");
		// A tag that is gone shows its worktree as Work.
		expect(tagMenuItems(BOTS, "gone").find(item => item.checked)?.label).toBe("Work");
	});

	test("the Tag entry says it opens a menu, and its menu draws radio items with the color in words too", () => {
		const items = worktreeMenuItems(worktree, false, undefined, { tags: DEFAULT_TAGS, current: "work" });
		const index = items.findIndex(item => item.id === "tag");
		const markup = renderToStaticMarkup(
			<WorktreeMenuView label="Actions" items={items} at={{ left: 0, top: 0 }} idBase="m" open={{ index, menu: <WorktreeMenuView label="Tag of x" items={items[index]!.submenu!.items} at={{ left: 0, top: 0 }} idBase="s" inner /> }} />,
		);
		expect(markup).toContain('aria-haspopup="menu" aria-expanded="true"');
		expect(markup).toContain('class="worktree-menu worktree-submenu" role="menu" aria-label="Tag of x"');
		expect(markup).toContain('role="menuitemradio"');
		expect(markup).toMatch(/role="menuitemradio"[^>]*aria-checked="true"[^>]*><span class="tag-swatch" style="background:var\(--tag-1\)" aria-hidden="true"><\/span><span class="session-menu-label">Work<\/span>/);
	});

	test("Right opens an entry's menu, and Left or Escape in there goes back to it", () => {
		expect(worktreeMenuKeyAction(3, 1, "ArrowRight", { opens: true })).toEqual({ kind: "open" });
		expect(worktreeMenuKeyAction(3, 1, "ArrowRight")).toBeNull();
		expect(worktreeMenuKeyAction(3, 1, "ArrowLeft", { inner: true })).toEqual({ kind: "back" });
		expect(worktreeMenuKeyAction(3, 1, "Escape", { inner: true })).toEqual({ kind: "back" });
		expect(worktreeMenuKeyAction(3, 1, "Escape")).toEqual({ kind: "close", preventDefault: true });
		expect(worktreeMenuKeyAction(3, 2, "ArrowDown", { inner: true })).toEqual({ kind: "move", index: 0 });
	});

	test("a repository's and a group's menus offer Color: the five tag colors, Custom..., and No color, none checked until one is picked", () => {
		const groups = { groups: [{ id: "g", name: "Clients" }], membership: {} };
		const color = repositoryMenuItems(groups, TIMBER, undefined, { name: "timber", current: null }).find(item => item.id === "color")!;
		expect(color.submenu!.items.map(item => [item.label, item.swatch, item.checked])).toEqual([
			["Color 1", 1, false], ["Color 2", 2, false], ["Color 3", 3, false], ["Color 4", 4, false], ["Color 5", 5, false], ["Custom...", undefined, false], ["No color", "none", true],
		]);
		expect(color.submenu!.items.find(item => item.label === "Custom...")!.choice).toEqual({ kind: "custom-color" });
		// A custom color checks Custom..., with its swatch, and says the color in words.
		const custom = groupMenuItems(groups.groups, "g", "#00ee55").find(item => item.id === "color")!;
		expect(custom.submenu!.items.filter(item => item.checked).map(item => [item.label, item.swatch])).toEqual([["Custom...", "#00ee55"]]);
		expect(custom.description).toBe("Choose the color of the header of Clients. It is custom color #00ee55 now.");
		const entries = repositoryMenuEntries(repositoryMenuItems(groups, TIMBER, undefined, { name: "timber", current: 4 }));
		expect(entries.find(entry => entry.id === "color")!.submenu!.items.find(entry => entry.checked)?.label).toBe("Color 4");
		const group = groupMenuItems(groups.groups, "g", 2).find(item => item.id === "color")!;
		expect(group.submenu!.items.find(item => item.checked)?.choice).toEqual({ kind: "color", color: 2 });
		expect(group.description).toBe("Choose the color of the header of Clients. It is color 2 now.");
	});
});

describe("the palette", () => {
	test("offers Set tag... for the selected worktree, saying its tag, and opening the dialog", async () => {
		const { store } = await startedStore();
		const lookup = store.getState().repositories[0]!.worktrees.find(worktree => worktree.path === LOOKUP)!;
		store.select(lookup.id);
		await store.setWorktreeTag(TIMBER, LOOKUP, "review");
		const entry = paletteEntries(store.getState()).find(candidate => candidate.id === "action:set-tag")!;
		expect(entry).toMatchObject({ label: "Set tag...", disabledReason: null, action: { kind: "dialog", request: { kind: "set-tag", repository: TIMBER, worktree: lookup.id } } });
		expect(entry.hint).toBe("Chooses the tag of feat/github-issue-lookup. It is Review now.");
		expect(entry.keywords).toContain("color");
	});

	test("the dialog draws each tag with its color and name, the current one pressed", () => {
		const markup = renderToStaticMarkup(<SetTagDialogView name="feat/x" tags={BOTS} current="tag-1" onPick={() => {}} onClose={() => {}} />);
		expect(markup).toContain("Tag of feat/x");
		expect(markup).toContain("Tag: Bots now.");
		expect(markup).toMatch(/aria-pressed="true"[^>]*><span class="tag-swatch" style="background:var\(--tag-5\)" aria-hidden="true"><\/span><span>Bots<\/span>/);
	});
});

describe("choosing the tag when creating", () => {
	test("the Tag field shows each tag with its color, and starts on Work in the worktree dialog", async () => {
		const { store } = await startedStore();
		const controller = createWorktreeDialogController(store, TIMBER, { getState: () => ({ running: false, failure: null }), submit: async () => true, clearFailure: () => {} });
		expect(controller.getState().tag).toBe("work");
		controller.pickTag("review");
		controller.select(1);
		// The choice stays when another mode shows.
		expect(controller.getState().tag).toBe("review");
		const markup = renderToStaticMarkup(<TagField tags={DEFAULT_TAGS} chosen="work" disabled={false} onPick={() => {}} />);
		expect(markup).toMatch(/<legend class="field-label">Tag<\/legend>/);
		expect(markup).toMatch(/<input type="radio"[^>]*checked="" value="work"\/><span class="tag-swatch" style="background:var\(--tag-1\)" aria-hidden="true"><\/span><span>Work<\/span>/);
	});

	test("Check out PR starts on Review", () => {
		const choice = { options: [{ pullRequest: { number: 7, url: "https://github.com/acme/timber/pull/7", title: "Fix", state: "open", branch: "fix", headRepository: "acme/timber", isDraft: false }, refused: null }] } as never;
		const markup = renderToStaticMarkup(<CheckOutDialogView repository={TIMBER} keyLabel="#41" choice={choice} picked={0} onPick={() => {}} submission={{ running: false, failure: null }} tag={{ tags: DEFAULT_TAGS, chosen: "review", onPick: () => {} }} onSubmit={() => {}} onClose={() => {}} />);
		expect(markup).toMatch(/checked="" value="review"/);
	});

	test("a new worktree takes the tag chosen, and one that was there already keeps its own", async () => {
		const { store } = await startedStore();
		const made = await store.newWorktree({ repository: TIMBER, name: "feat/tagged", base: null }, "review");
		expect(made.outcome).toBe("succeeded");
		const path = made.outcome === "succeeded" ? made.worktree.path : "";
		expect(worktreeTagId(store.getState().sidebarTags, TIMBER, path)).toBe("review");
		expect(rowOf(render(store), path)).toContain('data-tag="review"');
		// Opened again, it was there: the tag asked for now is not given.
		const opened = await store.openWorktree({ repository: TIMBER, selector: path }, "tag-9");
		expect(opened.outcome === "succeeded" && opened.created).toBe(false);
		expect(worktreeTagId(store.getState().sidebarTags, TIMBER, path)).toBe("review");
		// Work gives nothing to save.
		const plain = await store.newWorktree({ repository: TIMBER, name: "feat/plain", base: null }, "work");
		expect(plain.outcome).toBe("succeeded");
		expect(Object.keys(store.getState().sidebarTags.worktrees[TIMBER]!)).toEqual([path]);
	});

	test("a run that created the worktree and then failed still gives it the tag", async () => {
		const { store, engine } = await startedStore();
		engine.endCommands("stops-after-create");
		const made = await store.newWorktree({ repository: TIMBER, name: "feat/half", base: null }, "review");
		expect(made.outcome).toBe("failed");
		expect(made.outcome === "failed" && made.created && made.worktree !== null).toBe(true);
		expect(worktreeTagId(store.getState().sidebarTags, TIMBER, made.outcome === "failed" ? made.worktree!.path : "")).toBe("review");
	});

	test("every attempt of an arena takes the tag", async () => {
		const { store } = await startedStore();
		const result = await store.newArena({ repository: TIMBER, name: "demo", task: "Do it", base: null, groups: [{ kind: "tool", tool: "manual", model: null, effort: null, runs: 2 }] }, "review");
		expect(result.outcome).toBe("created");
		const paths = result.outcome === "created" ? result.arena.attempts.map(attempt => attempt.path) : [];
		expect(paths).toHaveLength(2);
		for (const path of paths) expect(worktreeTagId(store.getState().sidebarTags, TIMBER, path)).toBe("review");
	});
});

describe("Settings, Tags", () => {
	test("adds, renames, recolors, and removes tags; Work cannot be removed", () => {
		let drafts = tagDraftsOf(DEFAULT_TAGS);
		drafts = addTagDraft(drafts)!;
		expect(drafts.at(-1)).toEqual({ id: "tag-1", name: "", color: 3 });
		expect(tagsDraftModel(drafts, DEFAULT_TAGS)).toMatchObject({ canSave: false, problems: { "tag-1": "Give the tag a name." } });
		drafts = editTagDraft(drafts, "tag-1", { name: "Bots", color: 5 });
		drafts = editTagDraft(drafts, "work", { name: "Mine", color: 4 });
		expect(tagsDraftModel(drafts, DEFAULT_TAGS)).toEqual({ problems: {}, canSave: true, removed: [], tags: [{ id: "work", name: "Mine", color: 4 }, { id: "review", name: "Review", color: 2 }, { id: "tag-1", name: "Bots", color: 5 }] });
		expect(removeTagDraft(drafts, "work")).toHaveLength(3);
		const removed = removeTagDraft(drafts, "review");
		expect(tagsDraftModel(removed, DEFAULT_TAGS).removed).toEqual(["Review"]);
		expect(tagsDraftModel(editTagDraft(drafts, "tag-1", { name: "mine" }), DEFAULT_TAGS).problems).toEqual({ "tag-1": "There is a tag named Mine already." });
		expect(tagsDraftModel(tagDraftsOf(DEFAULT_TAGS), DEFAULT_TAGS).canSave).toBe(false);
	});

	test("a tag added after one was removed never takes its id, so the removed tag's worktrees go to Work", () => {
		const added = addTagDraft(removeTagDraft(tagDraftsOf(BOTS), "tag-1"), BOTS)!;
		expect(added.at(-1)!.id).toBe("tag-2");
		const model = tagsDraftModel(editTagDraft(added, "tag-2", { name: "Later" }), BOTS);
		expect(model.removed).toEqual(["Bots"]);
		expect(model.tags!.map(tag => tag.id)).toEqual(["work", "review", "tag-2"]);
	});

	test("draws each tag with its five colors in words, its name, and Remove, with Work marked as the default", () => {
		const markup = renderToStaticMarkup(<TagsSectionView drafts={tagDraftsOf(BOTS)} saved={BOTS} save={{ state: "idle" }} onChange={() => {}} choices={CHOICES} savedChoices={CHOICES} onChoose={() => {}} onSave={() => {}} />);
		expect(markup).toContain('aria-label="Color of Work"');
		expect(markup).toContain('aria-label="Color 5"');
		expect(markup).toContain('aria-label="Name of the default tag"');
		expect(markup).toContain('aria-label="Remove Bots"');
		expect(markup).not.toContain('aria-label="Remove Work"');
		expect(markup).toContain(">Add tag</button>");
		// The merged worktree's name color, purple by default, with each choice in words.
		expect(markup).toContain(">Merged worktree name</label>");
		expect(markup).toContain('<option value="purple" selected="">Purple (the merged color)</option>');
		for (const word of ["Blue", "Pink", "Yellow", "Green", "No color"]) expect(markup).toContain(`>${word}</option>`);
	});

	test("shows labelled groups, Add tag above a card per tag, the Work note in Work's card, and the merged name apart (issue 590)", () => {
		const view = (drafts: TagDraft[]) => renderToStaticMarkup(<TagsSectionView drafts={drafts} saved={BOTS} save={{ state: "idle" }} onChange={() => {}} choices={CHOICES} savedChoices={CHOICES} onChoose={() => {}} onSave={() => {}} />);
		const markup = view(tagDraftsOf(BOTS));
		const fields = markup.slice(markup.indexOf("<fieldset"), markup.lastIndexOf("</fieldset>"));
		expect([...fields.matchAll(/<h4[^>]*>([^<]+)<\/h4>/g)].map(match => match[1])).toEqual(["Tags", WORKTREE_COLORS_TITLE, "Merged worktrees"]);
		expect(fields.indexOf(">Add tag</button>")).toBeLessThan(fields.indexOf('<ul class="settings-cards tag-cards" aria-label="Tags">'));
		const cards = fields.slice(fields.indexOf('<ul class="settings-cards tag-cards"'), fields.indexOf("</ul>")).split('<li class="settings-card">').slice(1);
		expect(cards).toHaveLength(3);
		// The note is in Work's card, under its row, and describes its name field; no other card has it.
		const note = new RegExp(`<span id="([^"]+)" class="field-hint">${WORK_KEPT_NOTE.replaceAll(".", "\\.")}</span>`);
		const noteId = note.exec(cards[0]!)![1]!;
		expect(cards[0]).toContain(">Default</span>");
		expect(cards[0]).toMatch(new RegExp(`aria-label="Name of the default tag"[^>]*aria-describedby="${noteId}"`));
		expect(cards.slice(1).some(card => card.includes(WORK_KEPT_NOTE))).toBe(false);
		expect(fields.slice(fields.indexOf("</ul>"))).not.toContain(WORK_KEPT_NOTE);
		// The merged name is in its own group, in a panel of rows, after the tags.
		const merged = fields.slice(fields.indexOf(">Merged worktrees</h4>"));
		expect(merged).toContain(MERGED_GROUP_DESCRIPTION.replaceAll("'", "&#x27;"));
		expect(merged).toMatch(/<div class="settings-rows"><div class="field"><label class="field-label"[^>]*>Merged worktree name<\/label>/);
		expect(fields.slice(0, fields.indexOf(">Merged worktrees</h4>"))).not.toContain("Merged worktree name");
		// The description is two sentences at most.
		expect(TAGS_SECTION_DESCRIPTION.split(/\.(?:\s|$)/).filter(part => part.trim() !== "").length).toBeLessThanOrEqual(2);
		// A removed tag says what happens to its worktrees, under the cards; at the most tags, Add tag says why it is off.
		const removed = view(removeTagDraft(tagDraftsOf(BOTS), "tag-1"));
		const removedAt = removed.indexOf(`${REMOVE_TAG_NOTE} Removed: Bots.`);
		expect(removedAt).toBeGreaterThan(removed.indexOf("</ul>"));
		expect(removedAt).toBeLessThan(removed.indexOf(">Merged worktrees</h4>"));
		let full = tagDraftsOf(BOTS);
		for (let next = addTagDraft(full, BOTS); next !== null; next = addTagDraft(full, BOTS)) full = next;
		expect(view(full)).toMatch(/<button type="button" class="button" disabled="" aria-describedby="([^"]+)">Add tag<\/button><span id="\1" class="field-hint">There can be at most \d+ tags\.<\/span>/);
		// Work with a name that cannot be saved is described by the problem and the note, in that order.
		const unnamed = view(editTagDraft(tagDraftsOf(BOTS), "work", { name: "" }));
		const problem = /<span id="([^"]+)" class="field-hint error tag-problem" role="alert">Give the tag a name\.<\/span>/.exec(unnamed)![1]!;
		const unnamedNote = note.exec(unnamed)![1]!;
		expect(unnamed).toMatch(new RegExp(`aria-label="Name of the default tag" aria-invalid="true" aria-describedby="${problem} ${unnamedNote}"`));
	});

	test("each tag offers Custom beside the five colors, and a custom color shows pressed with its swatch (issue 531)", () => {
		const custom: Tag[] = [{ id: "work", name: "Work", color: "#00ee55" }];
		const markup = renderToStaticMarkup(<TagsSectionView drafts={tagDraftsOf(custom)} saved={custom} save={{ state: "idle" }} onChange={() => {}} choices={CHOICES} savedChoices={CHOICES} onChoose={() => {}} onSave={() => {}} />);
		expect(markup).toMatch(/<button type="button" class="button quiet tag-color-custom chosen" aria-expanded="false" aria-pressed="true" title="Custom color #00ee55" style="--custom-swatch:#00ee55">Custom<\/button>/);
		expect(markup.slice(0, markup.indexOf("</ul>"))).not.toMatch(/type="radio"[^>]*checked=""/);
		// Not picked yet: Custom is not pressed, and one of the five is checked.
		const plain = renderToStaticMarkup(<TagsSectionView drafts={tagDraftsOf(BOTS)} saved={BOTS} save={{ state: "idle" }} onChange={() => {}} choices={CHOICES} savedChoices={CHOICES} onChoose={() => {}} onSave={() => {}} />);
		expect(plain).toContain('aria-pressed="false"');
	});

	test("the open picker has a square, a hue strip, and a hex field, and notes where the color shows faint", () => {
		const markup = renderToStaticMarkup(<TagColorChoice color="#ffffff" onChange={() => {}} label="Review" startOpen />);
		expect(markup).toContain('role="group" aria-label="Custom color of Review"');
		expect(markup).toContain('role="slider" tabindex="0" aria-label="Saturation and brightness" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-valuetext="Saturation 0%, brightness 100%"');
		expect(markup).toMatch(/type="range" class="color-picker-hue"[^>]*aria-label="Hue" min="0" max="359"/);
		expect(markup).toMatch(/<input id="[^"]+" class="field-input"[^>]*value="#ffffff"\/>/);
		expect(markup).toContain("The stripe is faint on the sidebar in Timber Light and Solarized Light.");
	});

	test("a header's color dialog offers the same choice with No color, the picker open, and Save only once it changed", () => {
		const view = (color: "#00ee55" | null, saved: boolean) => renderToStaticMarkup(<HeaderColorDialogView name="timber" color={color} saved={saved} busy={false} onChange={() => {}} onSave={() => {}} onClose={() => {}} />);
		const markup = view("#00ee55", false);
		expect(markup).toContain(">Color of timber</h2>");
		expect(markup).toContain('aria-label="Color of the header of timber"');
		expect(markup).toContain('aria-label="No color"');
		expect(markup).toContain('aria-label="Custom color of the header of timber"');
		expect(markup).toContain('<button type="submit" class="button primary">Save</button>');
		expect(view(null, true)).toContain('<button type="submit" class="button primary" disabled="">Save</button>');
	});

	test("offers Full color and Left edge only, the saved one checked (issue 1414)", () => {
		const markup = renderToStaticMarkup(<TagsSectionView drafts={tagDraftsOf(BOTS)} saved={BOTS} save={{ state: "idle" }} onChange={() => {}} choices={{ ...CHOICES, worktreeColors: "edge" }} savedChoices={CHOICES} onChoose={() => {}} onSave={() => {}} />);
		expect(markup).toContain(`>${WORKTREE_COLORS_LEGEND}</legend>`);
		expect(markup).toMatch(/<input type="radio" name="worktree-colors" checked="" value="edge"\/><span class="check-text">Left edge only<\/span>/);
		expect(markup).toMatch(/<input type="radio" name="worktree-colors" value="full"\/><span class="check-text">Full color<\/span>/);
	});

	test("saves how tags and header colors are drawn through the preferences, and the next start reads it", async () => {
		const { store, engine } = await startedStore();
		expect((await engine.loadPreferences()).worktreeColors).toBe("full");
		expect((await store.savePreferences({ worktreeColors: "edge" })).outcome).toBe("saved");
		expect((await engine.loadPreferences()).worktreeColors).toBe("edge");
	});

	test("saves the merged worktree's name color through the preferences, and the next start reads it", async () => {
		const { store, engine } = await startedStore();
		expect((await engine.loadPreferences()).mergedName).toBe("purple");
		expect((await store.savePreferences({ mergedName: "green" })).outcome).toBe("saved");
		expect((await engine.loadPreferences()).mergedName).toBe("green");
		// A color that is not a choice is refused, and nothing changes.
		expect((await store.savePreferences({ mergedName: "orange" as never })).outcome).toBe("failed");
		expect((await engine.loadPreferences()).mergedName).toBe("green");
	});

	test("saves through the preferences, and the next start reads them", async () => {
		const { store, engine } = await startedStore();
		expect((await store.savePreferences({ tags: BOTS })).outcome).toBe("saved");
		expect((await engine.loadPreferences()).tags).toEqual(BOTS);
	});
});
