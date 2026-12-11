import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";
import { AGENT_PRESETS } from "../src/shared/agent";
import { AGENTS } from "../src/shared/agent-registry";

/**
 * Each agent of the registry's mark in a real browser, over the mock engine:
 * a session of each, started from its preset, shows its mark on its chip and
 * on its worktree's row, drawn and in view, in Timber Light and Timber
 * Dark. A one-color mark is the theme's text color; Gemini's spark is its
 * gradient. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const REPOSITORY = "/work/storefront";
const WORKTREE = "/work/storefront-worktrees/fix-currency-rounding";
const ITEM = `[...document.querySelectorAll(".row-item")].find(item => item.querySelector(".row-name")?.textContent === "fix/currency-rounding")`;

/** How the agent's mark is drawn in a place: its size, and each shape's fill as the browser resolved it. */
const drawn = (place: string, id: string) => `(() => {
	const icon = ${place}?.querySelector(".agent-icon-${id}");
	if (!icon) return null;
	const box = icon.getBoundingClientRect();
	const paths = [...icon.querySelectorAll("path")];
	const gradient = icon.querySelector("radialGradient");
	return {
		width: box.width, height: box.height,
		fills: paths.map(path => getComputedStyle(path).fill),
		text: getComputedStyle(document.querySelector(".row-name")).color,
		gradientFound: gradient !== null && paths.every(path => path.getAttribute("fill") === "url(#" + gradient.id + ")") && document.getElementById(gradient.id) === gradient,
	};
})()`;

interface Drawn { width: number; height: number; fills: string[]; text: string; gradientFound: boolean }

type Agent = (typeof AGENTS)[number];

/**
 * Check the agent's mark as drawn in one place: there, with a size, and
 * filled as the agent's mark says. Answers the fills of a one-color mark, to
 * be compared between themes, and none for any other.
 */
function expectMark(agent: Agent, place: string, mark: Drawn | null): string[] {
	expect(mark, `${agent.name} on its ${place}`).not.toBeNull();
	expect(mark!.width).toBeGreaterThan(0);
	expect(mark!.height).toBeGreaterThan(0);
	if (typeof agent.mark.fill !== "string") {
		expect(mark!.gradientFound, `${agent.name}'s gradient on its ${place}`).toBe(true);
		return [];
	}
	if (agent.mark.fill === "currentColor") {
		// The theme's text color, as a worktree's name is drawn.
		for (const fill of mark!.fills) expect(fill).toBe(mark!.text);
		return mark!.fills;
	}
	for (const fill of mark!.fills) expect(fill).not.toBe("none");
	return [];
}

/** Close the agent's session, which must carry its program, and wait for its mark to leave the row. */
async function closeSession(page: BrowserPage, agent: Agent): Promise<void> {
	const id = await page.evaluate<string>(`${STORE}.getState().terminals.find(session => session.program === "${agent.id}")?.id ?? ""`);
	expect(id, `${agent.name}'s session carries its program`).not.toBe("");
	await page.evaluate(`${STORE}.closeTerminal(${JSON.stringify(id)})`);
	await page.until(`!${ITEM}?.querySelector(".agent-icon-${agent.id}")`, `${agent.name}'s session closed`);
}

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("each agent's mark in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("browser-sample-page.tsx");
		await page.evaluate(`${STORE}.savePreferences({ agents: ${JSON.stringify(AGENT_PRESETS)} })`);
		await page.until(ITEM, "the worktree's row showed");
		// The chips show for the worktree that is chosen.
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === ${JSON.stringify(WORKTREE)}).id)`);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** The fill of the one-color marks in each theme, which must differ between a light and a dark theme. */
	const oneColor = new Map<string, Set<string>>();

	for (const theme of ["timber-light", "timber-dark"]) {
		test(`a session of each agent shows its mark on its chip and its row, in ${theme}`, async () => {
			await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "${theme}" } })`);
			// Buttons ease into the theme's colors; the marks are compared with the text once they are there.
			await page.until(`document.getAnimations().length === 0`, `${theme}'s colors settled`);
			for (const agent of AGENTS) {
				const preset = AGENT_PRESETS.find(preset => preset.command === agent.command)!;
				await page.evaluate(`${STORE}.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: ${JSON.stringify(WORKTREE)}, cols: 80, rows: 24, agent: ${JSON.stringify(preset.name)} })`);
				await page.until(`${ITEM}?.querySelector(".agent-icon-${agent.id}") && document.querySelector(".session-kind .agent-icon-${agent.id}")`, `${agent.name}'s mark showed`);
				const chip = await page.evaluate<Drawn | null>(drawn(`document.querySelector(".session-kind.branded:has(.agent-icon-${agent.id})")`, agent.id));
				const row = await page.evaluate<Drawn | null>(drawn(ITEM, agent.id));
				for (const [place, mark] of [["chip", chip], ["row", row]] as const) {
					const fills = expectMark(agent, place, mark);
					for (const fill of fills) oneColor.set(theme, (oneColor.get(theme) ?? new Set()).add(fill));
				}
				await closeSession(page, agent);
			}
		}, 60_000);
	}

	test("a sleeping chip's mark is dimmed and quiet, the same size and place as its running mark, and turns back on Start (issue 554)", async () => {
		const box = (selector: string) => `(() => {
			const mark = ${ITEM}?.querySelector(${JSON.stringify(selector)});
			if (!mark) return null;
			const { left, top, width, height } = mark.getBoundingClientRect();
			return { left, top, width, height, color: getComputedStyle(mark).color, border: getComputedStyle(mark).borderTopStyle, title: mark.getAttribute("title") };
		})()`;
		type Box = { left: number; top: number; width: number; height: number; color: string; border: string; title: string };
		await page.evaluate(`${STORE}.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: ${JSON.stringify(WORKTREE)}, cols: 80, rows: 24, agent: "Claude Code" })`);
		await page.until(`${ITEM}?.querySelector(".row-agent:not(.asleep) .agent-icon-claude")`, "Claude Code's running mark showed");
		const awake = (await page.evaluate<Box | null>(box(".row-agent:has(.agent-icon-claude)")))!;
		await page.evaluate(`${STORE}.sleepSession(${STORE}.getState().terminals.find(session => session.program === "claude").id)`);
		await page.until(`${ITEM}?.querySelector(".row-agent.asleep .agent-icon-claude")`, "Claude Code's sleeping mark showed");
		const asleep = (await page.evaluate<Box | null>(box(".row-agent.asleep")))!;
		expect(asleep.title).toBe("Claude Code: not started");
		expect(asleep.border).toBe("dotted");
		expect(asleep.color).not.toBe(awake.color);
		expect([asleep.left, asleep.top, asleep.width, asleep.height]).toEqual([awake.left, awake.top, awake.width, awake.height]);
		const chip = await page.evaluate<string>(`${STORE}.getState().savedChips.find(chip => chip.saved.kind === "agent").id`);
		await page.evaluate(`${STORE}.startSavedChip(${JSON.stringify(chip)})`);
		await page.until(`${ITEM}?.querySelector(".row-agent:not(.asleep) .agent-icon-claude")`, "Claude Code's mark ran again");
		const woken = (await page.evaluate<Box | null>(box(".row-agent:has(.agent-icon-claude)")))!;
		expect([woken.left, woken.top, woken.width, woken.height]).toEqual([awake.left, awake.top, awake.width, awake.height]);
		await closeSession(page, AGENTS.find(agent => agent.id === "claude")!);
	}, 60_000);

	test("a click on an agent's mark on the row shows its session, from another worktree too, and a sleeping one's chip", async () => {
		const mark = (agent: string) => `.row-item[data-worktree-path=${JSON.stringify(WORKTREE)}] .row-agent:has(.agent-icon-${agent})`;
		const worktreeId = await page.evaluate<string>(`${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === ${JSON.stringify(WORKTREE)}).id`);
		const other = await page.evaluate<string>(`${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path !== ${JSON.stringify(WORKTREE)} && worktree.path.startsWith(${JSON.stringify(REPOSITORY)})).id`);
		for (const agent of ["Claude Code", "Codex"]) await page.evaluate(`${STORE}.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: ${JSON.stringify(WORKTREE)}, cols: 80, rows: 24, agent: ${JSON.stringify(agent)} })`);
		await page.until(`document.querySelector(${JSON.stringify(mark("claude"))}) && document.querySelector(${JSON.stringify(mark("codex"))})`, "both marks showed");
		const claude = await page.evaluate<string>(`${STORE}.getState().terminals.find(session => session.program === "claude").id`);
		const shown = `${STORE}.getState().shownSessions[${JSON.stringify(worktreeId)}]`;
		expect(await page.evaluate<string>(shown)).not.toBe(claude);

		await page.evaluate(`${STORE}.select(${JSON.stringify(other)})`);
		await page.until(`${STORE}.getState().selection?.worktree === ${JSON.stringify(other)}`, "another worktree was selected");
		const click = async () => {
			// The pointer on the row first: the row may lay its second line out again under it, as a person's pointer sees it.
			await page.hover(mark("claude"));
			await Bun.sleep(50);
			await page.click(mark("claude"));
		};
		await click();
		await page.until(`${STORE}.getState().selection?.worktree === ${JSON.stringify(worktreeId)} && ${shown} === ${JSON.stringify(claude)}`, "Claude Code's session showed");

		await page.evaluate(`${STORE}.sleepSession(${JSON.stringify(claude)})`);
		await page.until(`document.querySelector(${JSON.stringify(`${mark("claude")}.asleep`)})`, "Claude Code's mark slept");
		await page.evaluate(`${STORE}.showSession(${STORE}.getState().terminals.find(session => session.program === "codex").id)`);
		await click();
		// Its chip is chosen, and stays asleep, as a chip put to sleep does when chosen (issue 533).
		const chip = await page.evaluate<string>(`${STORE}.getState().savedChips.find(chip => chip.worktree === ${JSON.stringify(worktreeId)} && !${STORE}.getState().settledChips.includes(chip.id)).id`);
		await page.until(`${shown} === ${JSON.stringify(chip)}`, "the sleeping chip was chosen");

		for (const id of ["claude", "codex"]) {
			const session = await page.evaluate<string>(`${STORE}.getState().terminals.find(session => session.program === "${id}")?.id ?? ""`);
			if (session !== "") await page.evaluate(`${STORE}.closeTerminal(${JSON.stringify(session)})`);
		}
	}, 60_000);

	test("a one-color mark is one color in each theme, and not the same in light and dark", () => {
		const light = [...oneColor.get("timber-light") ?? []];
		const dark = [...oneColor.get("timber-dark") ?? []];
		expect(light).toHaveLength(1);
		expect(dark).toHaveLength(1);
		expect(light[0]).not.toBe(dark[0]);
	});
});
