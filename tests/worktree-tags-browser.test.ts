import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME } from "../src/shared/builtin-themes";
import { contrastRatio } from "../src/shared/color";
import { THEME_STYLE_ID, tagTintStrength, themeStyleSheet } from "../src/shared/theme";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Worktree tags as drawn (issue 409): the stripe and the tint of each tag on
 * its row, the merged name on a merged row, the border of the row on screen, hover and the focus ring, a colored header, and the
 * Tag menu of a row reached by keyboard and by pointer. The styles and the
 * contrast are tested without a window in worktree-tags.test.ts and
 * theme.test.ts. Skipped where no browser is installed.
 */

const LOOKUP = "/work/timber-worktrees/feat-github-issue-lookup";
const MAC = "/work/timber-worktrees/fix-macos-portability";
const SPIKE = "/work/timber-worktrees/spike-new-idea";
const item = (path: string) => `document.querySelector('[data-worktree-path="${path}"]')`;
const RATE_LIMIT = "/work/api-server-worktrees/feat-rate-limit-headers";
/** A row's own background. */
const fill = (path: string) => `getComputedStyle(${item(path)}).backgroundColor`;
/** A row's stripe: color, opacity, and whether it is drawn. */
const stripe = (path: string) => `(() => {
	const bar = getComputedStyle(${item(path)}, "::before");
	return { color: bar.backgroundColor, opacity: Number(bar.opacity), content: bar.content };
})()`;
/** What a color at the theme's tag tint strength computes to, drawn on a stand-in element. */
const tinted = (variable: string) => `(() => {
	const probe = document.body.appendChild(document.createElement("div"));
	probe.style.background = "color-mix(in srgb, var(${variable}) var(--tag-tint), transparent)";
	const color = getComputedStyle(probe).backgroundColor;
	probe.remove();
	return color;
})()`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("worktree tags in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("tags-sample-page.tsx");
		await page.resize(1100, 1400);
		await page.until(`${item(LOOKUP)} !== null && document.querySelector(".repository-group-head.colored") !== null`, "the tagged rows and the colored group showed");
		await page.until(`document.querySelector('[data-worktree-path="${RATE_LIMIT}"].merged') !== null`, "the merged row showed");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	for (const theme of [DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME]) {
		describe(`in ${theme.name}`, () => {
			beforeAll(async () => {
				const sheet = themeStyleSheet({ mode: "fixed", theme: theme.id });
				await page.evaluate(`(() => {
					const style = document.getElementById(${JSON.stringify(THEME_STYLE_ID)}) ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: ${JSON.stringify(THEME_STYLE_ID)} }));
					style.textContent = ${JSON.stringify(sheet)};
				})()`);
				await page.hover("main.workspace");
			});

			test("each tag draws a solid stripe in its own color at the row's left edge, and tints its row in that color", async () => {
				const review = await page.evaluate<{ color: string; opacity: number; content: string }>(stripe(LOOKUP));
				const experiment = await page.evaluate<{ color: string }>(stripe(MAC));
				expect(review.content).toBe('""');
				expect(review.opacity).toBe(1);
				expect(review.color).not.toBe(experiment.color);
				expect(contrastRatio(review.color, theme.ui.tag2)).toBeCloseTo(1, 1);
				expect(await page.evaluate<string>(`getComputedStyle(${item(LOOKUP)}, "::before").width`)).toBe("3px");
				expect(await page.evaluate<string>(fill(MAC))).toBe(await page.evaluate<string>(tinted("--tag-3")));
				expect(await page.evaluate<string>(fill(MAC))).not.toBe(await page.evaluate<string>(fill(SPIKE)));
				expect(await page.evaluate<string>(`getComputedStyle(document.documentElement).getPropertyValue("--tag-tint").trim()`)).toBe(`${Math.round(tagTintStrength(theme.ui) * 100)}%`);
			});

			test("a row whose pull request is merged has its name in the merged color, keeps its tag's stripe and tint, and keeps its merged mark", async () => {
				const name = (path: string) => `getComputedStyle(${item(path)}.querySelector(".row-name")).color`;
				expect(contrastRatio(await page.evaluate<string>(name(RATE_LIMIT)), theme.ui.merged)).toBeCloseTo(1, 1);
				expect(await page.evaluate<string>(name(MAC))).not.toBe(await page.evaluate<string>(name(RATE_LIMIT)));
				expect((await page.evaluate<{ content: string }>(stripe(RATE_LIMIT))).content).toBe('""');
				expect(await page.evaluate<string>(fill(RATE_LIMIT))).not.toBe("rgba(0, 0, 0, 0)");
				expect(await page.evaluate<boolean>(`${item(RATE_LIMIT)}.querySelector(".row-progress.progress-merged, .progress-merged") !== null`)).toBe(true);
			});

			test("the page's --merged-name, set from Settings, draws a merged name in that color", async () => {
				const name = `getComputedStyle(${item(RATE_LIMIT)}.querySelector(".row-name")).color`;
				const root = "document.documentElement";
				try {
					await page.evaluate(`${root}.style.setProperty("--merged-name", "var(--tag-4)")`);
					expect(contrastRatio(await page.evaluate<string>(name), theme.ui.tag4)).toBeCloseTo(1, 1);
					// No color: the name is drawn like the rest of its row.
					await page.evaluate(`${root}.style.setProperty("--merged-name", "currentColor")`);
					const [own, around] = await page.evaluate<[string, string]>(`(() => { const name = ${item(RATE_LIMIT)}.querySelector(".row-name"); return [getComputedStyle(name).color, getComputedStyle(name.parentElement).color]; })()`);
					expect(own).toBe(around);
					expect(contrastRatio(own, theme.ui.merged)).not.toBeCloseTo(1, 1);
				} finally {
					await page.evaluate(`${root}.style.removeProperty("--merged-name")`);
				}
				// Unset, it is the theme's merged color.
				expect(contrastRatio(await page.evaluate<string>(name), theme.ui.merged)).toBeCloseTo(1, 1);
			});

			test("the worktree on screen keeps its tint under the selected fill, trades its stripe for a border all around, and hover and the focus ring still show", async () => {
				await page.click(`[data-worktree-path="${LOOKUP}"] .row`);
				await page.hover("main.workspace");
				expect(await page.evaluate<string>(`getComputedStyle(${item(LOOKUP)}).boxShadow`)).toContain("inset");
				expect(await page.evaluate<string>(`getComputedStyle(${item(LOOKUP)}).backgroundImage`)).toContain("linear-gradient");
				expect(await page.evaluate<string>(`getComputedStyle(${item(LOOKUP)}, "::before").display`)).toBe("none");
				expect(await page.evaluate<string>(`getComputedStyle(${item(SPIKE)}).boxShadow`)).toBe("none");
				expect(await page.evaluate<string>(`getComputedStyle(${item(SPIKE)}, "::before").display`)).toBe("block");
				const before = await page.evaluate<string>(`getComputedStyle(${item(SPIKE)}).backgroundImage`);
				await page.hover(`[data-worktree-path="${SPIKE}"] .row`);
				expect(await page.evaluate<string>(`getComputedStyle(${item(SPIKE)}).backgroundImage`)).not.toBe(before);
				await page.hover("main.workspace");
				await page.press("Escape");
				await page.evaluate(`${item(MAC)}.querySelector(".row").focus()`);
				expect(await page.evaluate<string>(`getComputedStyle(${item(MAC)}).outlineStyle`)).toBe("solid");
			});

			test("a colored header takes the tint of its color and the same stripe", async () => {
				const head = `document.querySelector('section.group[aria-label="timber"] .group-head')`;
				expect(await page.evaluate<boolean>(`${head}.classList.contains("colored")`)).toBe(true);
				expect(await page.evaluate<string>(`getComputedStyle(${head}).backgroundColor`)).toBe(await page.evaluate<string>(tinted("--tag-3")));
				expect(await page.evaluate<string>(`getComputedStyle(${head}, "::before").width`)).toBe("3px");
			});

			test("Left edge only keeps the bars and the selected row's border, and draws no tint; Full color brings it back", async () => {
				const save = (worktreeColors: string) => page.evaluate(`window.timberTestStore.savePreferences({ worktreeColors: "${worktreeColors}" }).then(() => true)`);
				const drawn = (element: string) => page.evaluate<string>(`document.querySelector(".sidebar").getAttribute("data-worktree-colors") + " " + getComputedStyle(${element}).backgroundColor`);
				const header = `document.querySelector('section.group[aria-label="timber"] .group-head')`;
				const group = `document.querySelector(".repository-group-head.colored")`;
				/** A row's tint layer: its `--row-tint` as the browser works it out. */
				const tintOf = (element: string) => page.evaluate<string>(`(() => {
					const probe = ${element}.appendChild(document.createElement("span"));
					probe.style.background = "var(--row-tint)";
					const color = getComputedStyle(probe).backgroundColor;
					probe.remove();
					return color;
				})()`);
				/** What the ground every repository header has computes to. */
				const ground = await page.evaluate<string>(`(() => {
					const probe = document.querySelector(".sidebar").appendChild(document.createElement("div"));
					probe.style.background = "var(--fill-field)";
					const color = getComputedStyle(probe).backgroundColor;
					probe.remove();
					return color;
				})()`);
				const clear = await page.evaluate<string>(`(() => {
					const probe = document.body.appendChild(document.createElement("div"));
					probe.style.background = "color-mix(in srgb, red 0%, transparent)";
					const color = getComputedStyle(probe).backgroundColor;
					probe.remove();
					return color;
				})()`);
				const transparent = [clear, "rgba(0, 0, 0, 0)"];
				const tintedHeader = await page.evaluate<string>(`getComputedStyle(${header}).backgroundColor`);
				const tintedGroup = await page.evaluate<string>(`getComputedStyle(${group}).backgroundColor`);
				try {
					// A row in a custom color carries its own tint strength on the element, which must be overridden too.
					await page.evaluate(`(() => { const row = ${item(SPIKE)}; row.style.setProperty("--tag", "#00ee55"); row.style.setProperty("--tag-tint", "16%"); })()`);
					await save("edge");
					await page.until(`document.querySelector('.sidebar[data-worktree-colors="edge"]') !== null`, "the sidebar took Left edge only");
					await page.hover("main.workspace");
					for (const path of [MAC, SPIKE, RATE_LIMIT]) {
						expect(transparent).toContain(await page.evaluate<string>(fill(path)));
						expect((await page.evaluate<{ content: string }>(stripe(path))).content).toBe('""');
					}
					await page.hover(`[data-worktree-path="${SPIKE}"] .row`);
					expect(transparent).toContain(await tintOf(item(SPIKE)));
					await page.click(`[data-worktree-path="${LOOKUP}"] .row`);
					await page.hover("main.workspace");
					expect(transparent).toContain(await tintOf(item(LOOKUP)));
					expect(await page.evaluate<string>(`getComputedStyle(${item(LOOKUP)}).boxShadow`)).toContain("inset");
					expect(await drawn(header)).toBe(`edge ${ground}`);
					expect(transparent).toContain(await page.evaluate<string>(`getComputedStyle(${group}).backgroundColor`));
					for (const head of [header, group]) expect(await page.evaluate<string>(`getComputedStyle(${head}, "::before").width`)).toBe("3px");

					await save("full");
					await page.until(`document.querySelector('.sidebar[data-worktree-colors="full"]') !== null`, "the sidebar took Full color again");
					await page.hover("main.workspace");
					expect(await page.evaluate<string>(fill(MAC))).toBe(await page.evaluate<string>(tinted("--tag-3")));
					expect(transparent).not.toContain(await tintOf(item(LOOKUP)));
					expect(await page.evaluate<string>(`getComputedStyle(${header}).backgroundColor`)).toBe(tintedHeader);
					expect(await page.evaluate<string>(`getComputedStyle(${group}).backgroundColor`)).toBe(tintedGroup);
				} finally {
					await save("full");
					await page.evaluate(`(() => { const row = ${item(SPIKE)}; row.style.setProperty("--tag", "var(--tag-1)"); row.style.removeProperty("--tag-tint"); })()`);
				}
			});
		});
	}

	test("choosing Left edge only in Settings, Tags, and saving it redraws the sidebar", async () => {
		await page.evaluate(`window.timberTestStore.openDialog({ kind: "settings", section: "tags" })`);
		const edge = `input[name="worktree-colors"][value="edge"]`;
		await page.until(`document.querySelector('${edge}') !== null`, "the Tags section showed");
		try {
			await page.evaluate(`document.querySelector('${edge}').scrollIntoView({ block: "center" })`);
			await page.click(edge);
			await page.evaluate(`document.querySelector('${edge}').closest("form").requestSubmit()`);
			await page.until(`document.querySelector('.sidebar[data-worktree-colors="edge"]') !== null`, "the sidebar took Left edge only");
		} finally {
			await page.evaluate(`window.timberTestStore.savePreferences({ worktreeColors: "full" }).then(() => window.timberTestStore.closeDialog())`);
		}
	});

	test("the keyboard opens a row's Tag menu, Right opens the tags, Left goes back, and a pick retags the row", async () => {
		await page.evaluate(`${item(MAC)}.querySelector(".row").focus()`);
		await page.press("F10", "shift");
		await page.until(`document.querySelector('.worktree-menu[role="menu"]') !== null`, "the row's menu opened");
		// Up from the first entry wraps to Done; past Snooze, Start workflow, and Run setup, four more up is Tag.
		await page.press("ArrowUp");
		await page.press("ArrowUp");
		await page.press("ArrowUp");
		await page.press("ArrowUp");
		await page.press("ArrowUp");
		expect(await page.evaluate<string>(`document.activeElement.textContent`)).toContain("Tag");
		await page.press("ArrowRight");
		await page.until(`document.querySelector(".worktree-submenu") !== null && document.activeElement?.closest(".worktree-submenu") !== null`, "the tags opened with the keyboard in them");
		// The keyboard starts on the current tag, Experiment.
		expect(await page.evaluate<string>(`document.activeElement.getAttribute("aria-checked") + " " + document.activeElement.textContent`)).toBe("true Experiment✓");
		await page.press("ArrowLeft");
		await page.until(`document.querySelector(".worktree-submenu") === null && document.activeElement?.getAttribute("aria-haspopup") === "menu"`, "Left went back to Tag");
		await page.press("ArrowRight");
		await page.until(`document.activeElement?.closest(".worktree-submenu") !== null`, "the tags opened again");
		await page.press("Home");
		await page.press("ArrowDown");
		expect(await page.evaluate<string>(`document.activeElement.textContent`)).toBe("Review");
		await page.press("Enter");
		await page.until(`document.querySelector(".worktree-menu") === null && ${item(MAC)}.dataset.tag === "review"`, "the row took Review");
		// The keyboard is back on the row.
		expect(await page.evaluate<boolean>(`${item(MAC)}.contains(document.activeElement)`)).toBe(true);
	});

	// The choices are buttons too: their rules name .button, so they beat it from TagField.css, wherever that file is imported (issue 961).
	test("Set tag's choices keep their own padding, and the current one keeps its fill under the pointer", async () => {
		await page.hover("main.workspace");
		await page.evaluate(`(() => {
			const store = window.timberTestStore;
			const repository = store.getState().repositories.find(repository => repository.worktrees.some(worktree => worktree.path === ${JSON.stringify(LOOKUP)}));
			const worktree = repository.worktrees.find(worktree => worktree.path === ${JSON.stringify(LOOKUP)});
			store.openDialog({ kind: "set-tag", repository: repository.path, worktree: worktree.id });
		})()`);
		const current = `document.querySelector('.set-tag-dialog .tag-choice[aria-pressed="true"]')`;
		await page.until(`${current} !== null`, "Set tag opened");
		expect(await page.evaluate<string>(`getComputedStyle(document.querySelector(".set-tag-dialog .tag-choice")).padding`)).toBe("4px 9px");
		await page.hover('.set-tag-dialog .tag-choice[aria-pressed="true"]');
		await page.until(`${current}.matches(":hover") && ${current}.getAnimations().length === 0`, "the pointer rested on the current tag");
		const selected = await page.evaluate<string>(`(() => {
			const probe = document.body.appendChild(document.createElement("div"));
			probe.style.background = "var(--fill-selected)";
			const color = getComputedStyle(probe).backgroundColor;
			probe.remove();
			return color;
		})()`);
		expect(await page.evaluate<string>(`getComputedStyle(${current}).backgroundColor`)).toBe(selected);
		await page.press("Escape");
		await page.until(`document.querySelector(".set-tag-dialog") === null`, "Set tag closed");
	});

	test("a row's menu and a colored group's menu paint over the rows below them, so a click reaches every entry", async () => {
		const first = "/work/timber";
		const at = await page.middle(`[data-worktree-path="${first}"] .row`);
		await page.evaluate(`${item(first)}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: ${at.x}, clientY: ${at.y} }))`);
		await page.until(`document.querySelector('.worktree-menu[role="menu"]') !== null`, "the row's menu opened");
		const covered = `[...document.querySelectorAll(".worktree-menu-item")].filter(entry => {
			const box = entry.getBoundingClientRect();
			return !document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest(".worktree-menu");
		}).map(entry => entry.textContent)`;
		expect(await page.evaluate<string[]>(covered)).toEqual([]);
		await page.press("Escape");
		await page.until(`document.querySelector(".worktree-menu") === null`, "the menu closed");
		await page.click(".repository-group-head.colored .repository-group-more");
		await page.until(`document.querySelector('.worktree-menu[role="menu"]') !== null`, "the group's menu opened");
		expect(await page.evaluate<string[]>(covered)).toEqual([]);
		await page.press("Escape");
		await page.until(`document.querySelector(".worktree-menu") === null`, "the menu closed");
	});

	test("resting the pointer on Tag opens the tags beside the menu, inside the window", async () => {
		const at = await page.middle(`[data-worktree-path="${SPIKE}"] .row`);
		await page.evaluate(`${item(SPIKE)}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: ${at.x}, clientY: ${at.y} }))`);
		await page.until(`document.querySelector('.worktree-menu[role="menu"]') !== null`, "the menu opened");
		await page.hover('.worktree-menu-item[aria-haspopup="menu"]');
		await page.until(`document.querySelector(".worktree-submenu") !== null`, "the tags opened");
		const placed = await page.evaluate<{ menu: number; inner: number; right: number; width: number }>(`(() => {
			const menu = document.querySelector(".worktree-menu:not(.worktree-submenu)").getBoundingClientRect();
			const inner = document.querySelector(".worktree-submenu").getBoundingClientRect();
			return { menu: menu.right, inner: inner.left, right: inner.right, width: window.innerWidth };
		})()`);
		expect(placed.inner).toBeGreaterThanOrEqual(placed.menu - 4);
		expect(placed.right).toBeLessThanOrEqual(placed.width);
		await page.click('.worktree-submenu [role="menuitemradio"]');
		await page.until(`document.querySelector(".worktree-menu") === null && ${item(SPIKE)}.dataset.tag === "work"`, "the row took Work");
	});
});
