import { describe, expect, spyOn, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { planLimitsColor } from "../src/mainview/plan-limits-colors";
import { contrastRatio, formatColor, over, parseColor } from "../src/shared/color";
import { findTheme } from "../src/shared/theme";
import { glanceDescription, glanceNames, readAgo, readingStatus, resetOutcomeText, resetQuestion, resetText, resetsText, glanceWindow, staleHint, staleText, warns } from "../src/mainview/agent-usage-format";
import { agentDraftsOf, agentsDraftModel, agentSignInLine, editAgentDraft } from "../src/mainview/agent-format";
import { PlanLimitsPanel, shownUsage, sidebarPopoverPlace, titleBarPopoverPlace } from "../src/mainview/components/PlanLimits";
import { glancesThatFit } from "../src/mainview/components/fitted-glances";
import { AgentsSectionView } from "../src/mainview/components/settings/AgentsSection";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { type AgentSetting, DEFAULT_AGENTS, readAgentSettings, sameAgentList, sameAgentSettings, writeAgentSettings } from "../src/shared/agent";
import type { AgentLocation } from "../src/shared/agent-lookup";
import type { AgentSignIn } from "../src/shared/agent-sign-in";
import { type AgentUsage, USAGE_FLOOR_MILLISECONDS, type UsageReading, usageSetting } from "../src/shared/agent-usage";
import { agentById } from "../src/shared/agent-registry";

const CLAUDE: AgentSetting = { name: "Claude Code", command: "claude" };
const CODEX: AgentSetting = { name: "Codex", command: "codex" };

const settle = async () => {
	for (let round = 0; round < 12; round += 1) await Bun.sleep(0);
};

const read = (...windows: [label: string, percent: number, model?: string][]): UsageReading => ({
	state: "read",
	windows: windows.map(([label, percentUsed, model]) => ({ label, percentUsed, resetsAt: null, model: model ?? null })),
});
const entry = (setting: AgentSetting, agent: AgentUsage["agent"], reading: UsageReading, readAt = 0): AgentUsage => ({ setting, agent, readAt, reading });

describe("how plan limits are said", () => {
	test("the button shows the plan's 5-hour window, else its first; a model's own window never counts", () => {
		expect(glanceWindow(read(["5-hour", 9], ["Weekly", 54], ["Weekly", 90, "Fable"]))?.percentUsed).toBe(9);
		expect(glanceWindow(read(["Weekly", 54], ["5-hour", 9]))?.label).toBe("5-hour");
		expect(glanceWindow(read(["Monthly", 30]))?.label).toBe("Monthly");
		expect(glanceWindow(read(["Weekly", 90, "Fable"]))).toBeNull();
		expect(glanceWindow({ state: "unavailable" })).toBeNull();
	});

	test("it warns at 80% used", () => {
		expect([79, 79.9, 80, 100].map(percentUsed => warns({ percentUsed }))).toEqual([false, false, true, true]);
	});

	test("reset times in local time: the time today, the weekday within a week, else the date", () => {
		// Local midnight-based dates, so the test holds in any time zone.
		const now = new Date(2026, 11, 2, 9, 0).getTime();
		const local = (day: number, hour: number, minute: number) => new Date(2026, 11, day, hour, minute).toISOString();
		expect(resetText(local(2, 16, 30), now, "en-US")).toBe("Resets 4:30 PM");
		expect(resetText(local(4, 9, 0), now, "en-US")).toBe("Resets Fri 9:00 AM");
		expect(resetText(local(28, 9, 0), now, "en-US")).toBe("Resets Dec 28");
		expect(resetText(null, now)).toBe("");
		expect(resetText("soon", now)).toBe("");
	});

	test("how long ago it was read", () => {
		expect([0, 59_000, 120_000, 3_600_000, 7_200_000].map(ago => readAgo(10_000_000 - ago, 10_000_000))).toEqual(["Read just now", "Read just now", "Read 2 min ago", "Read 1 hour ago", "Read 2 hours ago"]);
	});

	test("a status instead of numbers, with what to do; and what the button says", () => {
		expect(readingStatus({ state: "not-signed-in" }, "Codex")?.title).toBe("Not signed in");
		expect(readingStatus({ state: "unavailable" }, "Codex")?.title).toBe("Usage unavailable");
		expect(readingStatus(read(["5-hour", 1]), "Codex")).toBeNull();
		expect(glanceDescription("Codex", read(["5-hour", 84], ["Weekly", 31]))).toBe("Codex: 84% of the 5-hour limit used, nearly used up");
		expect(glanceDescription("Claude Code", { state: "unavailable" })).toBe("Claude Code: Usage unavailable");
	});
});

describe("plan limit text contrast", () => {
	test("a dark theme keeps its meter fill when its critical numeral needs more contrast", () => {
		const theme = findTheme("nord");
		const { ui } = theme;
		expect(contrastRatio(ui.error, ui.bgRaised)).toBeLessThan(4.5);

		const { fill, text } = planLimitsColor(95, {}, theme);

		expect(fill).toBe("var(--error)");
		expect(text).not.toBe("var(--text)");
		expect(contrastRatio(text, ui.bgRaised)).toBeGreaterThanOrEqual(4.5);
	});

	test("a light theme's compact reading stays readable against the hover fill", () => {
		const theme = findTheme("solarized-light");
		const { ui } = theme;
		const hover = formatColor(over(parseColor(ui.fillHover)!, parseColor(ui.bgApp)!));
		expect(contrastRatio(ui.ahead, hover)).toBeLessThan(4.5);

		const { fill, text } = planLimitsColor(50, {}, theme, true);

		expect(fill).toBe("var(--ahead)");
		expect(text).not.toBe("var(--text)");
		expect(contrastRatio(text, ui.bgApp)).toBeGreaterThanOrEqual(4.5);
		expect(contrastRatio(text, hover)).toBeGreaterThanOrEqual(4.5);
	});
});

describe("two accounts of one agent", () => {
	test("a wrapper is asked through the agent's own executable with its config folder, and only with one", () => {
		const claude = agentById("claude");
		expect(usageSetting(CLAUDE, claude, true)).toBe(CLAUDE);
		expect(usageSetting({ name: "Claude Personal", command: "claude-personal", agent: "claude", configFolder: " ~/.claude-personal " }, claude, false)).toEqual({ name: "Claude Personal", command: "claude", configFolder: "~/.claude-personal" });
		expect(usageSetting({ name: "Claude wrapped", command: "claude-work", agent: "claude" }, claude, false)).toBeNull();
		expect(usageSetting({ name: "GitHub Copilot CLI", command: "copilot" }, agentById("copilot"), true)).toBeNull();
		// Antigravity CLI has no config folder variable: a wrapper of it is never asked, folder or not.
		expect(usageSetting({ name: "Antigravity work", command: "agy-work", agent: "antigravity", configFolder: "~/.agy-work" }, agentById("antigravity"), false)).toBeNull();
	});

	test("the button names each account of an agent with two, by what is left of its row's name", () => {
		const name = (id: AgentUsage["agent"]) => agentById(id).name;
		const personal: AgentSetting = { name: "Claude Personal", command: "claude-personal", agent: "claude", configFolder: "~/.claude-personal" };
		expect(glanceNames([entry(CLAUDE, "claude", read()), entry(CODEX, "codex", read())], name)).toEqual(["", ""]);
		expect(glanceNames([entry(personal, "claude", read()), entry(CODEX, "codex", read()), entry(CLAUDE, "claude", read())], name)).toEqual(["Personal", "", ""]);
	});

	test("both show in the button on the mock engine, the wrapper by its short name", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		await store.savePreferences({ agents: [{ name: "Claude Personal", command: "claude-personal", agent: "claude", configFolder: "~/.claude-personal" }, CODEX, CLAUDE] });
		await settle();
		expect(store.getState().agentUsage?.map(usage => usage.setting.name)).toEqual(["Claude Personal", "Codex", "Claude Code"]);
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain('<span class="limits-glance-name">Personal</span>');
	});
});

describe("when the readout shows", () => {
	test("hidden until known, and while every agent with its limits on is signed out", () => {
		expect(shownUsage({ agentUsage: null })).toBeNull();
		expect(shownUsage({ agentUsage: [] })).toBeNull();
		expect(shownUsage({ agentUsage: [entry(CLAUDE, "claude", { state: "not-signed-in" })] })).toBeNull();
		const shown = [entry(CLAUDE, "claude", { state: "not-signed-in" }), entry(CODEX, "codex", { state: "unavailable" })];
		expect(shownUsage({ agentUsage: shown })).toEqual(shown);
	});

	test("opened, each agent's windows, then a model's own under its name, and statuses as words", () => {
		const markup = renderToStaticMarkup(<PlanLimitsPanel usage={[
			entry(CLAUDE, "claude", read(["5-hour", 42], ["Weekly", 18], ["Weekly", 63, "Fable"]), 0),
			entry(CODEX, "codex", read(["5-hour", 84], ["Weekly", 31]), 0),
			entry({ name: "Claude work", command: "claude", configFolder: "~/work" }, "claude", { state: "not-signed-in" }, 0),
		]} now={120_000} reading={false} onRefresh={() => {}} resets={{}} onUseReset={() => {}} />);
		expect(markup).toContain('role="dialog" aria-label="Plan limits"');
		expect(markup).toContain("Fable only");
		expect(markup).toContain("Read 2 min ago");
		expect(markup).toContain('<li class="limits-row limits-row-warn"><span class="limits-label">5-hour</span>');
		expect(markup).toContain("Not signed in");
		expect(markup).toContain("The app never reads an agent&#x27;s sign-in.");
		const reading = renderToStaticMarkup(<PlanLimitsPanel usage={[entry(CLAUDE, "claude", read(["5-hour", 1]))]} now={0} reading={true} onRefresh={() => {}} resets={{}} onUseReset={() => {}} />);
		expect(reading).toContain("Reading...");
		expect(reading).toContain("disabled");
	});

	test("a client's last numbers: read from their own time, with a line that says so and a tooltip; gone while asked", () => {
		expect(staleText("Claude Code")).toBe("Claude Code could not ask for newer limits; these are its last ones.");
		expect(staleHint("Claude Code")).toBe("A running Claude Code session can show newer numbers.");
		const now = Date.parse("2026-12-05T21:08:25Z");
		const stale = { ...entry({ name: "Claude Personal", command: "claude-personal", configFolder: "~/p" }, "claude", read(["5-hour", 86]), Date.parse("2026-12-05T20:51:25Z")), stale: true };
		const markup = renderToStaticMarkup(<PlanLimitsPanel usage={[stale]} now={now} reading={false} onRefresh={() => {}} resets={{}} onUseReset={() => {}} />);
		expect(markup).toContain("Read 17 min ago");
		expect(markup).toContain('<p class="limits-stale" title="A running Claude Code session can show newer numbers.">Claude Code could not ask for newer limits; these are its last ones.</p>');
		// Not stale, or being asked again: no line.
		const { stale: _, ...fresh } = stale;
		expect(renderToStaticMarkup(<PlanLimitsPanel usage={[fresh]} now={now} reading={false} onRefresh={() => {}} resets={{}} onUseReset={() => {}} />)).not.toContain("limits-stale");
		expect(renderToStaticMarkup(<PlanLimitsPanel usage={[stale]} now={now} reading={true} onRefresh={() => {}} resets={{}} onUseReset={() => {}} />)).not.toContain("limits-stale");
	});

	test("each section has its own Refresh when there are two or more, but not one with no key; while one is asked only it reads", () => {
		const usage = [
			entry(CLAUDE, "claude", read(["5-hour", 42]), 0),
			entry(CODEX, "codex", read(["5-hour", 84]), 0),
			entry({ name: "Cursor", command: "cursor-agent" }, "cursor", { state: "no-key" }, 0),
		];
		const markup = renderToStaticMarkup(<PlanLimitsPanel usage={usage} now={120_000} reading={false} onRefresh={() => {}} resets={{}} onUseReset={() => {}} />);
		expect(markup).toContain('aria-label="Refresh Claude Code"');
		expect(markup).toContain('aria-label="Refresh Codex"');
		expect(markup).not.toContain('aria-label="Refresh Cursor"');
		// The button sits beside the heading, so the heading's name stays the row's.
		expect(markup).not.toMatch(/<h3[^>]*>(?:(?!<\/h3>).)*Refresh/);
		expect(renderToStaticMarkup(<PlanLimitsPanel usage={usage.slice(0, 1)} now={120_000} reading={false} onRefresh={() => {}} resets={{}} onUseReset={() => {}} />)).not.toContain("limits-agent-refresh");
		const one = renderToStaticMarkup(<PlanLimitsPanel usage={usage} now={120_000} reading={true} refreshing="Codex" onRefresh={() => {}} resets={{}} onUseReset={() => {}} />);
		expect(one.match(/Reading\.\.\./g)).toHaveLength(1);
		expect(one).toContain('aria-label="Codex"');
		expect(one.slice(one.indexOf('aria-label="Codex"')).indexOf("Reading...")).toBeLessThan(one.slice(one.indexOf('aria-label="Codex"')).indexOf("</section>"));
		expect(one.match(/<button[^>]*disabled=""[^>]*aria-label="Refresh|aria-label="Refresh [^"]*"[^>]*disabled=""/g)).toHaveLength(2);
	});

	test("Codex's resets: the count and the soonest expiry with a button; while one runs it waits; what it came to; none shows nothing", () => {
		const now = new Date(2026, 11, 4, 12).getTime();
		const resets = { available: 2, credits: [{ title: "Full reset (Weekly + 5 hr)", expiresAt: new Date(2026, 11, 28, 9).toISOString() }, { title: "Full reset (Weekly + 5 hr)", expiresAt: null }] };
		const codex = entry(CODEX, "codex", { ...read(["5-hour", 84]), resets } as UsageReading, now);
		const panel = (used: Parameters<typeof PlanLimitsPanel>[0]["resets"], usage = [codex]) => renderToStaticMarkup(<PlanLimitsPanel usage={usage} now={now} reading={false} onRefresh={() => {}} resets={used} onUseReset={() => {}} />);
		const idle = panel({});
		expect(idle).toContain(`title="Full reset (Weekly + 5 hr)">${resetsText(resets, now)}</span>`);
		expect(idle).toContain('<button type="button" class="text-button limits-reset-use">Use a reset</button>');
		expect(idle).not.toContain("limits-reset-confirm");
		expect(panel({ Codex: { using: true, outcome: null } })).toContain('disabled="">Resetting...</button>');
		expect(panel({ Codex: { using: false, outcome: "nothing-to-reset" } })).toContain(`role="status">${resetOutcomeText("nothing-to-reset")}</p>`);
		// None left: no count and no button, but what the last came to.
		const spent = panel({ Codex: { using: false, outcome: "reset" } }, [entry(CODEX, "codex", read(["5-hour", 0]), now)]);
		expect(spent).not.toContain("Use a reset");
		expect(spent).toContain("Limits reset.");
		expect(panel({}, [entry(CODEX, "codex", read(["5-hour", 0]), now), entry(CLAUDE, "claude", read(["5-hour", 1]), now)])).not.toContain("limits-resets");
	});

	test("a reset's words: the count and expiry, the question, and each outcome", () => {
		const now = new Date(2026, 11, 4, 12).getTime();
		const at = (days: number) => new Date(now + days * 24 * 60 * 60_000).toISOString();
		const credit = (expiresAt: string | null, title: string | null = "Full reset (Weekly + 5 hr)") => ({ title, expiresAt });
		expect(resetsText({ available: 2, credits: [credit(at(24)), credit(null)] }, now, "en-US")).toBe("2 resets available · next expires Dec 28");
		expect(resetsText({ available: 1, credits: [credit(at(2))] }, now, "en-US")).toBe(`1 reset available · expires ${new Date(at(2)).toLocaleDateString("en-US", { weekday: "short" })}`);
		expect(resetsText({ available: 1, credits: [credit(null)] }, now, "en-US")).toBe("1 reset available");
		expect(resetsText({ available: 3, credits: [] }, now, "en-US")).toBe("3 resets available");
		expect(resetQuestion({ available: 2, credits: [credit(null)] }, "Codex")).toBe('Use one of your 2 Codex resets, "Full reset (Weekly + 5 hr)"? It resets the limits now and cannot be undone.');
		expect(resetQuestion({ available: 1, credits: [credit(null, null)] }, "Codex")).toBe("Use your last Codex reset? It resets the limits now and cannot be undone.");
		expect((["reset", "already-redeemed", "nothing-to-reset", "no-credit", "failed"] as const).map(resetOutcomeText)).toEqual([
			"Limits reset.", "An earlier try already reset the limits, so no second reset was used.", "Nothing to reset yet, so no reset was used.", "No resets left.", "Could not use a reset. Trying again never uses a second one.",
		]);
	});

	test("at the foot of the sidebar the popover is fixed above the button, toward the workspace", () => {
		expect(sidebarPopoverPlace({ top: 760, left: 130, right: 260 }, { width: 1300, height: 800 }, false)).toEqual({ position: "fixed", bottom: 46, maxHeight: 742, left: 130 });
		expect(sidebarPopoverPlace({ top: 760, left: 1040, right: 1170 }, { width: 1300, height: 800 }, true)).toEqual({ position: "fixed", bottom: 46, maxHeight: 742, right: 130 });
		// In a window too narrow for it from there, it moves back inside.
		expect(sidebarPopoverPlace({ top: 360, left: 400, right: 590 }, { width: 600, height: 400 }, false)).toEqual({ position: "fixed", bottom: 46, maxHeight: 342, left: 208 });
	});

	test("under the title bar the popover is no taller than the room below the button", () => {
		expect(titleBarPopoverPlace({ bottom: 34 }, { height: 800 })).toEqual({ maxHeight: 748 });
	});
});

describe("which accounts the button shows whole (issue 1177)", () => {
	// Four accounts of 50 with gaps of 10 and edges of 10 on each side; the count takes 45 with them, 60 with the warning.
	const four = { whole: 250, ends: [50, 110, 170, 230], count: { plain: 45, warning: 60 }, warned: [false, false, false, false] };

	test("all when they fit, to the pixel; else those that fit beside the count", () => {
		expect(glancesThatFit({ ...four, room: 250 })).toBe(4);
		expect(glancesThatFit({ ...four, room: 249 })).toBe(3);
		expect(glancesThatFit({ ...four, room: 215 })).toBe(3);
		expect(glancesThatFit({ ...four, room: 214 })).toBe(2);
		expect(glancesThatFit({ ...four, room: 95 })).toBe(1);
		expect(glancesThatFit({ ...four, room: 94 })).toBe(0);
		expect(glancesThatFit({ ...four, room: 0 })).toBe(0);
	});

	test("the warning takes its room only when a counted account is nearly used up", () => {
		expect(glancesThatFit({ ...four, room: 220, warned: [true, false, false, false] })).toBe(3);
		expect(glancesThatFit({ ...four, room: 220, warned: [false, false, false, true] })).toBe(2);
	});

	test("a lone account no wider than its count is shown, whatever the room", () => {
		expect(glancesThatFit({ room: 10, whole: 44, ends: [24], count: { plain: 45, warning: 60 }, warned: [false] })).toBe(1);
	});
});

describe("on the mock engine", () => {
	test("color picks preview immediately and overlapping saves settle with the newest colors persisted", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine, () => () => {});
		const first = store.setPlanLimitsColors({ low: "#f0c010" });
		const latest = { low: "#f0c010", critical: "#f0c030" };
		const second = store.setPlanLimitsColors(latest);
		expect(store.getState().planLimitsColorsPending).toEqual(latest);
		await second;
		expect(store.getState().planLimitsColorsPending).toBeNull();
		expect(store.getState().preferences.planLimitsColors).toEqual(latest);
		expect((await engine.loadPreferences()).planLimitsColors).toEqual(latest);
		await first;
	});

	async function started() {
		const engine = createMockEngine();
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		return { engine, store };
	}

	test("sample readings with no agent installed, in the title bar by default, and at the foot of the sidebar when chosen", async () => {
		const { engine, store } = await started();
		expect(engine.usageRequests()).toBe(1);
		expect(store.getState().agentUsage?.map(usage => [usage.setting.name, usage.reading.state])).toEqual([["Claude Code", "read"], ["Codex", "read"]]);
		const titleBar = renderToStaticMarkup(<App store={store} />);
		const header = titleBar.slice(titleBar.indexOf('<header class="titlebar"'), titleBar.indexOf("</header>"));
		expect(header).toContain('class="limits-anchor limits-title-bar"');
		expect(header).toContain('<span class="limits-glance limits-glance-warn">');
		expect(header).toContain("84%");
		expect(header).toContain("42%");
		expect(header).toContain('aria-label="Plan limits. Claude Code: 42% of the 5-hour limit used. Codex: 84% of the 5-hour limit used, nearly used up"');
		expect(titleBar).not.toContain("limits-sidebar");
		await store.savePreferences({ planLimitsPlace: "sidebar" });
		const sidebar = renderToStaticMarkup(<App store={store} />);
		expect(sidebar.slice(sidebar.indexOf('<header class="titlebar"'), sidebar.indexOf("</header>"))).not.toContain("limits-anchor");
		expect(sidebar.slice(sidebar.indexOf('class="sidebar-bottom-row"'))).toContain('class="limits-anchor limits-sidebar"');
	});

	test("a status takes a dash in the button; every agent signed out hides it", async () => {
		const { engine, store } = await started();
		engine.setUsage("codex", { state: "unavailable" });
		await store.loadAgentUsage();
		expect(renderToStaticMarkup(<App store={store} />)).toContain('<span class="limits-glance limits-glance-none">');
		engine.setUsage("claude", { state: "not-signed-in" });
		engine.setUsage("codex", { state: "not-signed-in" });
		await store.loadAgentUsage();
		expect(renderToStaticMarkup(<App store={store} />)).not.toContain("limits-anchor");
	});

	test("turned off in Settings: its reading goes at once, and only the plan limits are asked again", async () => {
		const { engine, store } = await started();
		const signIns = engine.signInRequests();
		await store.savePreferences({ agents: [CLAUDE, { ...CODEX, planLimits: false }] });
		expect(store.getState().agentUsage?.map(usage => usage.setting.name)).toEqual(["Claude Code"]);
		await settle();
		expect(engine.usageRequests()).toBe(2);
		expect(store.getState().agentUsage?.map(usage => usage.setting.name)).toEqual(["Claude Code"]);
		// Only the switch changed: the agents are not asked again whether they are signed in.
		expect(engine.signInRequests()).toBe(signIns);
	});

	test("the window's focus back asks only when the last ask is 5 minutes old", async () => {
		const { engine, store } = await started();
		const clock = spyOn(Date, "now");
		try {
			clock.mockReturnValue(Date.now());
			const start = Date.now();
			store.windowChanged({ visible: true, focused: false });
			store.windowChanged({ visible: true, focused: true });
			await settle();
			expect(engine.usageRequests()).toBe(1);
			clock.mockReturnValue(start + USAGE_FLOOR_MILLISECONDS + 1);
			store.windowChanged({ visible: true, focused: false });
			store.windowChanged({ visible: true, focused: true });
			await settle();
			expect(engine.usageRequests()).toBe(2);
		} finally {
			clock.mockRestore();
		}
	});

	test("a reset: one attempt key a try, kept after a failure; a reset reads again at once; then none left", async () => {
		const { engine, store } = await started();
		const resets = () => {
			const codex = store.getState().agentUsage?.find(usage => usage.agent === "codex")?.reading;
			return codex?.state === "read" ? codex.resets?.available ?? 0 : null;
		};
		expect(resets()).toBe(2);
		const using = store.useUsageReset("Codex");
		expect(store.getState().usageResets.Codex).toEqual({ using: true, outcome: null });
		// A second click while it runs does nothing.
		await store.useUsageReset("Codex");
		await using;
		expect(engine.resetAttempts()).toHaveLength(1);
		expect(store.getState().usageResets.Codex).toEqual({ using: false, outcome: "reset" });
		expect(engine.freshUsageRequests()).toBe(1);
		// Only the account reset is asked again.
		expect(engine.freshUsageNames()).toEqual(["Codex"]);
		expect(resets()).toBe(1);
		await store.useUsageReset("Codex");
		expect(resets()).toBe(0);
		await store.useUsageReset("Codex");
		expect(store.getState().usageResets.Codex?.outcome).toBe("no-credit");
		const [first, second, third] = engine.resetAttempts();
		expect(new Set([first, second, third]).size).toBe(3);
		// A failure keeps its key: trying again is the same attempt.
		await store.useUsageReset("Claude Code");
		await store.useUsageReset("Claude Code");
		expect(store.getState().usageResets["Claude Code"]?.outcome).toBe("failed");
		const tries = engine.resetAttempts().slice(3);
		expect(tries).toHaveLength(2);
		expect(tries[0]).toBe(tries[1]!);
		expect(engine.freshUsageRequests()).toBe(2);
	});

	test("a reset a phone used has the limits asked for again, not as fresh: the main process just read them (issue 1357)", async () => {
		const { engine, store } = await started();
		const requests = engine.usageRequests();
		engine.announceAgentUsageChange();
		await settle();
		expect(engine.usageRequests()).toBe(requests + 1);
		expect(engine.freshUsageRequests()).toBe(0);
		expect(store.getState().agentUsage).not.toBeNull();
	});

	test("Refresh asks at once, as fresh, even right after the readout asked", async () => {
		const { engine, store } = await started();
		await store.loadAgentUsage(USAGE_FLOOR_MILLISECONDS);
		const requests = engine.usageRequests();
		await store.refreshAgentUsage();
		expect(engine.usageRequests()).toBe(requests + 1);
		expect(engine.freshUsageRequests()).toBe(1);
		await store.loadAgentUsage();
		expect(engine.freshUsageRequests()).toBe(1);
	});

	test("a section's Refresh asks fresh for its row alone, and says which while it is asked", async () => {
		const { engine, store } = await started();
		await store.loadAgentUsage();
		const asking = store.refreshAgentUsage("Codex");
		expect([store.getState().agentUsageLoading, store.getState().agentUsageRefreshing]).toEqual([true, "Codex"]);
		await asking;
		expect([store.getState().agentUsageLoading, store.getState().agentUsageRefreshing]).toEqual([false, null]);
		expect(engine.freshUsageNames()).toEqual(["Codex"]);
		await store.refreshAgentUsage();
		expect(engine.freshUsageNames()).toEqual(["Codex"]);
		expect(engine.freshUsageRequests()).toBe(2);
	});

	test("a reading the client says is from 17 minutes ago reads as the main process reads it: from then, and stale", async () => {
		const { engine, store } = await started();
		const asOf = Date.now() - 17 * 60_000;
		engine.setUsage("claude", { state: "read", windows: [{ label: "5-hour", percentUsed: 86, resetsAt: null, model: null }], asOf });
		await store.refreshAgentUsage();
		const claude = store.getState().agentUsage?.find(entry => entry.agent === "claude");
		expect(claude).toMatchObject({ readAt: asOf, stale: true });
		engine.setUsage("claude", read(["5-hour", 86]));
		await store.refreshAgentUsage();
		expect(store.getState().agentUsage?.find(entry => entry.agent === "claude")?.stale).toBeUndefined();
	});
});

describe("the switch in Settings, Agents", () => {
	const located = (...agents: AgentSetting[]): AgentLocation[] => agents.map(agent => ({ name: agent.name, command: agent.command, lookup: { state: "found", path: `/usr/local/bin/${agent.command.split(" ")[0]}` } }));
	const noop = () => {};

	test("only on rows whose agent's own client gives plan limits", () => {
		const wrapper: AgentSetting = { name: "Claude wrapped", command: "claude-work", agent: "claude" };
		const gemini: AgentSetting = { name: "Gemini CLI", command: "gemini" };
		const model = agentsDraftModel(agentDraftsOf([CLAUDE, CODEX, wrapper, gemini]), [CLAUDE, CODEX, wrapper, gemini]);
		expect(model.rows.map(row => row.limits?.name ?? null)).toEqual(["Claude Code", "Codex", null, null]);
		const personal: AgentSetting = { ...wrapper, configFolder: "~/.claude-personal" };
		expect(agentsDraftModel(agentDraftsOf([personal]), [personal]).rows[0]!.limits).toEqual({ agent: "claude", name: "Claude Code", source: "client" });
		const markup = renderToStaticMarkup(<AgentsSectionView drafts={agentDraftsOf([CLAUDE, CODEX, wrapper, gemini])} saved={[CLAUDE, CODEX, wrapper, gemini]} locations={located(CLAUDE, CODEX, wrapper, gemini)} save={{ state: "idle" }} onAdd={noop} onEdit={noop} onRemove={noop} onSave={noop} />);
		expect(markup.match(/Show plan limits</g)).toHaveLength(2);
		expect(markup).toContain('aria-label="Show plan limits of Codex"');
		expect(markup).toContain("Asks Codex itself for its limits");
	});

	test("turning it off can be saved, and the row keeps its sign-in line meanwhile", () => {
		const drafts = agentDraftsOf(DEFAULT_AGENTS);
		const off = editAgentDraft(drafts, drafts[1]!.key, { planLimits: false });
		const model = agentsDraftModel(off, DEFAULT_AGENTS);
		expect(model.canSave).toBe(true);
		expect(model.agents).toEqual([CLAUDE, { ...CODEX, planLimits: false }]);
		expect(agentsDraftModel(drafts, DEFAULT_AGENTS).canSave).toBe(false);
		const signIns: AgentSignIn[] = [{ setting: CODEX, agent: "codex", shown: "codex login status", signIn: { state: "signed-in" }, login: "codex login" }];
		expect(agentSignInLine(model.agents[1]!, DEFAULT_AGENTS, located(CODEX), signIns)).not.toBeNull();
	});

	test("saved only when off; a value that is not false leaves it on and keeps the list", () => {
		expect(writeAgentSettings([{ ...CODEX, planLimits: false }, CLAUDE])).toEqual([{ name: "Codex", command: "codex", planLimits: false }, { name: "Claude Code", command: "claude" }]);
		expect(readAgentSettings([{ name: "Codex", command: "codex", planLimits: false }])).toEqual([{ ...CODEX, planLimits: false }]);
		for (const value of [true, "false", 0, null, {}]) expect(readAgentSettings([{ name: "Codex", command: "codex", planLimits: value }, { name: "Claude Code", command: "claude" }])).toEqual([CODEX, CLAUDE]);
	});

	test("a row is the same row with its limits on or off; the saved list is not", () => {
		expect(sameAgentSettings([CODEX], [{ ...CODEX, planLimits: false }])).toBe(true);
		expect(sameAgentList([CODEX], [{ ...CODEX, planLimits: false }])).toBe(false);
		expect(sameAgentList([CODEX], [{ ...CODEX }])).toBe(true);
	});
});

describe("Cursor's plan limits, with a key the person gives (issue 556)", () => {
	const CURSOR: AgentSetting = { name: "Cursor CLI", command: "cursor-agent" };
	const noop = () => {};

	async function started(agents: AgentSetting[]) {
		const engine = createMockEngine();
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		await store.savePreferences({ agents });
		await settle();
		return { engine, store };
	}

	test("the mock engine serves a sample Cursor reading: its month, the Auto and API parts, and on-demand spend", async () => {
		const { store } = await started([CURSOR]);
		const cursor = store.getState().agentUsage?.find(usage => usage.agent === "cursor");
		expect(cursor?.reading.state === "read" && cursor.reading.windows.map(window => window.label)).toEqual(["Included", "Auto", "API", "On-demand"]);
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain('aria-label="Plan limits. Cursor CLI: 37% of the included limit used"');
	});

	test("with no key, the popover says how to set one up, and the button leaves Cursor out", () => {
		expect(readingStatus({ state: "no-key" }, "Cursor CLI")).toEqual({ title: "No API key", hint: "To see Cursor CLI's limits, paste an API key in Settings, Agents, which says where to make one." });
		expect(readingStatus({ state: "key-rejected" }, "Cursor CLI")?.title).toBe("Key not accepted");
		const noKey = entry(CURSOR, "cursor", { state: "no-key" });
		expect(shownUsage({ agentUsage: [noKey] })).toBeNull();
		const both = [entry(CLAUDE, "claude", read(["5-hour", 42])), noKey];
		expect(shownUsage({ agentUsage: both })).toEqual(both);
		const panel = renderToStaticMarkup(<PlanLimitsPanel usage={both} now={0} reading={false} onRefresh={noop} resets={{}} onUseReset={noop} />);
		expect(panel).toContain("No API key");
		expect(panel).toContain("paste an API key in Settings, Agents");
	});

	test("removing the key in Settings clears the reading at once; a key saved again reads again", async () => {
		const { engine, store } = await started([CLAUDE, CURSOR]);
		expect(store.getState().agentUsage?.map(usage => [usage.agent, usage.reading.state])).toEqual([["claude", "read"], ["cursor", "read"]]);
		const requests = engine.usageRequests();
		const updates: string[][] = [];
		const unsubscribe = store.subscribe(() => updates.push(store.getState().agentUsage?.map(usage => usage.agent) ?? []));
		expect(await store.setAgentUsageKey("cursor", null)).toEqual({ agents: [], problem: null });
		await settle();
		unsubscribe();
		// The old reading went before the engine answered again.
		expect(updates).toContainEqual(["claude"]);
		expect(engine.usageRequests()).toBe(requests + 1);
		expect(store.getState().agentUsage?.map(usage => [usage.agent, usage.reading.state])).toEqual([["claude", "read"], ["cursor", "no-key"]]);
		expect(store.getState().agentUsageKeys).toEqual({ agents: [], problem: null });
		const header = renderToStaticMarkup(<App store={store} />);
		expect(header).toContain('aria-label="Plan limits. Claude Code: 42% of the 5-hour limit used"');
		expect(await store.setAgentUsageKey("cursor", "two words")).toEqual({ agents: [], problem: "That is not a key: paste it as one line, without spaces." });
		await store.setAgentUsageKey("cursor", "key_abc");
		await settle();
		expect(store.getState().agentUsage?.map(usage => [usage.agent, usage.reading.state])).toEqual([["claude", "read"], ["cursor", "read"]]);
	});

	test("Settings, Agents: the Cursor row's switch asks Cursor with the key, and one key field, in the first Cursor card", () => {
		const work: AgentSetting = { name: "Cursor work", command: "cursor-work", agent: "cursor" };
		const rows = [CLAUDE, CURSOR, work];
		const model = agentsDraftModel(agentDraftsOf(rows), rows);
		expect(model.rows.map(row => row.limits)).toEqual([
			{ agent: "claude", name: "Claude Code", source: "client" },
			{ agent: "cursor", name: "Cursor CLI", source: "key" },
			{ agent: "cursor", name: "Cursor CLI", source: "key" },
		]);
		const located = rows.map(agent => ({ name: agent.name, command: agent.command, lookup: { state: "found" as const, path: `/usr/local/bin/${agent.command}` } }));
		const view = (agents: string[]) => renderToStaticMarkup(<AgentsSectionView drafts={agentDraftsOf(rows)} saved={rows} locations={located} save={{ state: "idle" }} onAdd={noop} onEdit={noop} onRemove={noop} onSave={noop} usageKeys={{ keys: { agents: agents as never, problem: null }, onSet: async () => null }} />);
		const unset = view([]);
		expect(unset).toContain("Asks Cursor for its limits with the API key below");
		expect(unset.match(/Cursor API key for plan limits/g)).toHaveLength(1);
		expect(unset).toContain('type="password"');
		expect(unset).toContain("Save key");
		expect(unset).toContain("never reads Cursor CLI&#x27;s own sign-in");
		const set = view(["cursor"]);
		expect(set).toContain("Key saved.");
		expect(set).toContain("Remove key");
		expect(set).not.toContain('type="password"');
		// No Cursor row: no key field, unless a key is still saved, so it can be removed.
		const claudeOnly = (agents: string[]) => renderToStaticMarkup(<AgentsSectionView drafts={agentDraftsOf([CLAUDE])} saved={[CLAUDE]} locations={located} save={{ state: "idle" }} onAdd={noop} onEdit={noop} onRemove={noop} onSave={noop} usageKeys={{ keys: { agents: agents as never, problem: null }, onSet: async () => null }} />);
		expect(claudeOnly([])).not.toContain("API key for plan limits");
		expect(claudeOnly(["cursor"])).toContain("Remove key");
	});
});

describe("OpenCode Go's plan limits, with a key the person pastes (issue 1062)", () => {
	const OPENCODE: AgentSetting = { name: "OpenCode", command: "opencode" };
	const noop = () => {};

	test("Settings, Agents: an OpenCode row asks OpenCode with a key, and its field says the key is OpenCode Go's and how to show none", () => {
		const rows = [OPENCODE];
		const model = agentsDraftModel(agentDraftsOf(rows), rows);
		expect(model.rows.map(row => row.limits)).toEqual([{ agent: "opencode", name: "OpenCode", source: "key" }]);
		const located = rows.map(agent => ({ name: agent.name, command: agent.command, lookup: { state: "found" as const, path: `/usr/local/bin/${agent.command}` } }));
		const view = renderToStaticMarkup(<AgentsSectionView drafts={agentDraftsOf(rows)} saved={rows} locations={located} save={{ state: "idle" }} onAdd={noop} onEdit={noop} onRemove={noop} onSave={noop} usageKeys={{ keys: { agents: [], problem: null }, onSet: async () => null }} />);
		expect(view.match(/OpenCode API key for plan limits/g)).toHaveLength(1);
		expect(view).toContain("OpenCode has no command that prints its plan limits");
		expect(view).toContain("as a personal key of an account with OpenCode Go");
		expect(view).toContain("turn off Show plan limits on its row");
		expect(view).toContain("is sent only to OpenCode");
	});

	test("the mock engine reads no-key until a key is saved, then OpenCode Go's 5-hour, weekly, and monthly windows", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		await store.savePreferences({ agents: [OPENCODE] });
		await settle();
		expect(store.getState().agentUsage?.map(usage => [usage.agent, usage.reading.state])).toEqual([["opencode", "no-key"]]);
		await store.setAgentUsageKey("opencode", "key_abc");
		await settle();
		const reading = store.getState().agentUsage?.[0]?.reading;
		expect(reading?.state === "read" && reading.windows.map(window => window.label)).toEqual(["5-hour", "Weekly", "Monthly"]);
	});
});

describe("Antigravity's plan limits, through agy usage --json (issue 740)", () => {
	const AGY: AgentSetting = { name: "Antigravity", command: "agy" };

	test("the mock engine serves a sample Antigravity reading: Gemini's windows in the button, the Claude and GPT group apart", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		await store.savePreferences({ agents: [AGY] });
		await settle();
		const antigravity = store.getState().agentUsage?.find(usage => usage.agent === "antigravity");
		expect(antigravity?.reading.state === "read" && antigravity.reading.windows.map(window => [window.label, window.model, window.resetsAt === null])).toEqual([
			["5-hour", null, false],
			["Weekly", null, false],
			["5-hour", "Claude and GPT models", true],
			["Weekly", "Claude and GPT models", false],
		]);
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain('aria-label="Plan limits. Antigravity: 35% of the 5-hour limit used"');
		const panel = renderToStaticMarkup(<PlanLimitsPanel usage={store.getState().agentUsage!} now={0} reading={false} onRefresh={() => {}} resets={{}} onUseReset={() => {}} />);
		expect(panel).toContain("Claude and GPT models only");
	});
});
