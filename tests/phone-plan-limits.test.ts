import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createShownLimits, readAnew } from "../src/bun/shown-limits";
import { planLimitsColor } from "../src/mainview/plan-limits-colors";
import { appearanceTheme, phoneSurface } from "../src/phone/appearance";
import { buttonLabel, buttonLimit, heardLimits, hiddenReason, shownAccounts, statusHint } from "../src/phone/plan-limits";
import { PlanLimitsButton } from "../src/phone/screens/parts";
import { awaitsNewNumbers, createUsageResets } from "../src/phone/usage-resets";
import { PlanLimitsContext, type PlanLimitsOpener } from "../src/phone/use-plan-limits";
import type { AgentSetting } from "../src/shared/agent";
import type { AgentUsage, UsageReading, UsageResetOutcome } from "../src/shared/agent-usage";
import { contrastRatio } from "../src/shared/color";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { readUsageRefreshParams, readUsageResetParams } from "../src/shared/phone/usage-params";
import { UI_COLOR_PROPERTIES, type UiColor } from "../src/shared/theme";
import { type PlanAccount, type PlanLimitsShown, planAccount, readPlanLimitsShown } from "../src/shared/plan-limits-shown";
import { phoneCoreOf } from "./support/engine-parts";

const read = (...percents: number[]): UsageReading => ({ state: "read", windows: percents.map((percentUsed, index) => ({ label: index === 0 ? "5-hour" : "Weekly", percentUsed, resetsAt: null, model: null })) });
const claude: AgentSetting = { name: "Claude", command: "claude" };
const codex: AgentSetting = { name: "Codex", command: "codex" };
const usage = (setting: AgentSetting, reading: UsageReading, readAt = 1): AgentUsage => ({ setting, agent: setting.command.startsWith("codex") ? "codex" : "claude", readAt, reading });
const account = (name: string, reading: UsageReading): PlanAccount => ({ name, agent: "claude", readAt: 1, reading });

function shownLimits() {
	const told: PlanLimitsShown[] = [];
	return { told, limits: createShownLimits(state => void told.push(state)) };
}

/** A read the test answers when it chooses. */
function held() {
	let answer!: (value: AgentUsage[]) => void;
	const promise = new Promise<AgentUsage[]>(resolve => (answer = resolve));
	return { read: () => promise, answer };
}

describe("what leaves the desktop (issue 1193)", () => {
	test("a phone gets the row's name and its numbers, never its command, its config folder, or anything else", () => {
		const setting = { name: "Claude", command: "ANTHROPIC_API_KEY=sk-secret claude", configFolder: "/home/someone/.claude-secret" };
		const reading = { state: "read", windows: [{ label: "5-hour", percentUsed: 79, resetsAt: null, model: null, token: "sk-window" }], resets: { available: 1, credits: [{ title: null, expiresAt: null, id: "sk-credit" }] }, token: "sk-reading" } as unknown as UsageReading;
		const sent = planAccount({ setting, agent: "claude", readAt: 5, reading, stale: true });
		expect(JSON.stringify(sent)).not.toContain("secret");
		expect(JSON.stringify(sent)).not.toContain("sk-");
		expect(sent).toEqual({ name: "Claude", agent: "claude", readAt: 5, stale: true, reading: { state: "read", windows: [{ label: "5-hour", percentUsed: 79, resetsAt: null, model: null }], resets: { available: 1, credits: [{ title: null, expiresAt: null }] } } });
		expect(readPlanLimitsShown({ accounts: [sent], colors: {} })).toEqual({ accounts: [sent], colors: {} });
	});

	test("a phone can neither ask a vendor nor read or set a key", () => {
		for (const name of ["agentUsage", "setAgentUsageKey", "agentUsageKeys"]) expect(Object.hasOwn(PHONE_METHODS, name)).toBe(false);
	});

	test("a phone's read is answered from memory and the saved colors", async () => {
		const { limits } = shownLimits();
		await limits.heard(async () => [usage(claude, read(12))]);
		// The usage reader is no part of the core: the read can ask it nothing.
		const core = phoneCoreOf({ planLimits: limits, preferences: { load: async () => ({ planLimitsColors: { high: "#ff0000" } }) as never } });
		expect(await core.readPlanLimits()).toEqual({ accounts: [planAccount(usage(claude, read(12)))], colors: { high: "#ff0000" } });
	});
});

describe("what the window was last given (issue 1193)", () => {
	test("is told when it changes, and not when it does not", async () => {
		const { told, limits } = shownLimits();
		expect(limits.accounts()).toBeNull();
		await limits.heard(async () => [usage(claude, read(12))]);
		await limits.heard(async () => [usage(claude, read(12))]);
		expect(told.length).toBe(1);
		await limits.heard(async () => [usage(claude, read(12), 2)]);
		limits.colorsSaved({ low: "#112233" });
		limits.colorsSaved({ low: "#112233" });
		expect(told.length).toBe(3);
		expect(told.at(-1)).toEqual({ accounts: [planAccount(usage(claude, read(12), 2))], colors: { low: "#112233" } });
	});

	test("an older read that answers last never replaces a newer one, and a failed read keeps what was known", async () => {
		const { limits } = shownLimits();
		const older = held();
		const newer = held();
		const first = limits.heard(older.read);
		const second = limits.heard(newer.read);
		newer.answer([usage(claude, read(50))]);
		await second;
		older.answer([usage(claude, read(1))]);
		expect(await first).toEqual([usage(claude, read(1))]);
		expect(limits.accounts()).toEqual([planAccount(usage(claude, read(50)))]);
		await expect(limits.heard(async () => { throw new Error("no agents"); })).rejects.toThrow("no agents");
		expect(limits.accounts()).toEqual([planAccount(usage(claude, read(50)))]);
	});

	test("an account whose limits went off, or whose row changed, goes at once, and a read under way does not bring it back", async () => {
		const { told, limits } = shownLimits();
		const both = [usage(claude, read(12)), usage(codex, read(30))];
		await limits.heard(async () => both);
		const under = held();
		const reading = limits.heard(under.read);
		limits.agentsSaved([claude, codex], [claude, { ...codex, planLimits: false }]);
		under.answer(both);
		await reading;
		expect(limits.accounts()?.map(each => each.name)).toEqual(["Claude"]);
		expect(told.length).toBe(2);
		// The window's next read is kept as ever.
		await limits.heard(async () => both);
		expect(limits.accounts()?.map(each => each.name)).toEqual(["Claude", "Codex"]);
	});

	test("a save that left the agents alone drops nothing, and no read under way", async () => {
		const { limits } = shownLimits();
		const under = held();
		const reading = limits.heard(under.read);
		limits.agentsSaved([claude], [claude]);
		under.answer([usage(claude, read(12))]);
		await reading;
		expect(limits.accounts()?.length).toBe(1);
	});

	test("a saved or removed key drops its agent's account at once", async () => {
		const { limits } = shownLimits();
		await limits.heard(async () => [usage(claude, read(12)), usage(codex, read(30))]);
		limits.keySaved("codex");
		expect(limits.accounts()?.map(each => each.agent)).toEqual(["claude"]);
	});

	test("what a read answers as the app quits is not kept", async () => {
		const { told, limits } = shownLimits();
		await limits.heard(async () => [usage(claude, read(12))]);
		limits.stop();
		await limits.heard(async () => []);
		expect(limits.accounts()?.length).toBe(1);
		expect(told.length).toBe(1);
	});
});

describe("what the phone shows of them (issue 1193)", () => {
	test("the button shows the fullest 5-hour window, over a fuller weekly or model's one (issue 1339)", () => {
		const fable: UsageReading = { state: "read", windows: [{ label: "Weekly", percentUsed: 91, resetsAt: null, model: "Fable" }] };
		const shown = buttonLimit([account("Claude Personal", read(40, 84)), account("Claude Work", read(79, 95)), account("Claude Other", fable)])!;
		expect([shown.account.name, shown.window.percentUsed]).toEqual(["Claude Work", 79]);
		expect(buttonLabel(shown)).toBe("Plan limits. Claude Work: 79% of the 5-hour limit used");
		expect(buttonLabel(buttonLimit([account("Claude", read(80))]))).toBe("Plan limits. Claude: 80% of the 5-hour limit used, nearly used up");
		expect(buttonLimit([account("First", read(40)), account("Second", read(40, 99))])!.account.name).toBe("First");
		expect(buttonLabel(buttonLimit([account("Claude", { state: "unavailable" })]))).toBe("Plan limits. Usage unavailable");
	});

	test("a plan with no 5-hour window counts only while no account has one", () => {
		const monthly: UsageReading = { state: "read", windows: [{ label: "Monthly", percentUsed: 95, resetsAt: null, model: null }] };
		expect(buttonLimit([account("Codex", monthly), account("Claude", read(10))])!.account.name).toBe("Claude");
		expect(buttonLabel(buttonLimit([account("Codex", monthly)]))).toBe("Plan limits. Codex: 95% of the monthly limit used, nearly used up");
		const weekly: UsageReading = { state: "read", windows: [{ label: "Weekly", percentUsed: 60, resetsAt: null, model: null }] };
		expect(buttonLabel(buttonLimit([account("Claude", weekly)]))).toBe("Plan limits. Claude: 60% of the weekly limit used");
	});

	test("it is hidden where the desktop's readout is, and Settings says why", () => {
		expect(shownAccounts(null)).toBeNull();
		expect(hiddenReason(null)).toContain("has not sent any");
		expect(hiddenReason({ accounts: null, colors: {} })).toContain("has not sent any");
		for (const accounts of [[], [account("Claude", { state: "not-signed-in" }), account("Cursor", { state: "no-key" })]]) {
			expect(shownAccounts({ accounts, colors: {} })).toBeNull();
			expect(hiddenReason({ accounts, colors: {} })).toContain("no agent on the desktop gives plan limits");
		}
		const accounts = [account("Claude", { state: "unavailable" }), account("Cursor", { state: "no-key" })];
		expect(shownAccounts({ accounts, colors: {} })).toEqual(accounts);
		expect(hiddenReason({ accounts, colors: {} })).toBeNull();
	});

	test("an account without numbers says what to do on the desktop", () => {
		for (const state of ["not-signed-in", "no-key", "key-rejected"] as const) expect(statusHint(account("Claude", { state }))).toContain("on the desktop");
		expect(statusHint(account("Claude", { state: "unavailable" }))).toContain("did not give its limits");
	});

	test("a desktop that has read nothing takes no numbers away", () => {
		const known = { accounts: [account("Claude", read(1))], colors: {} };
		expect(heardLimits(known, { accounts: null, colors: {} })).toEqual(known);
		expect(heardLimits(known, { accounts: [], colors: {} })).toEqual({ accounts: [], colors: {} });
		expect(heardLimits(null, { accounts: null, colors: {} })).toEqual({ accounts: null, colors: {} });
	});

	test("the number is readable on the header of both of the phone's themes, in the desktop's colors too", () => {
		for (const dark of [true, false]) {
			const theme = appearanceTheme("system", dark);
			const surface = theme.ui[phoneSurface(theme)];
			for (const percent of [10, 60, 85, 99]) {
				const { text } = planLimitsColor(percent, {}, theme, surface);
				// A variable of the theme's is checked as the color the theme gives it.
				const color = Object.entries(UI_COLOR_PROPERTIES).reduce((value, [token, property]) => value === `var(${property})` ? theme.ui[token as UiColor] : value, text);
				expect([percent, contrastRatio(color, surface) >= 4.5]).toEqual([percent, true]);
			}
			expect(planLimitsColor(10, { low: dark ? "#000000" : "#ffffff" }, theme, surface)).toEqual({ fill: dark ? "#000000" : "#ffffff", text: "var(--text)" });
		}
	});
});

describe("the plan limits' button (issue 1193)", () => {
	const draw = (accounts: PlanLimitsOpener["accounts"] | undefined) => renderToStaticMarkup(createElement(
		PlanLimitsContext.Provider,
		{ value: accounts === undefined ? null : { accounts, colors: {}, theme: appearanceTheme("dark", true), open: () => {} } },
		createElement(PlanLimitsButton, {}),
	));

	test("is not there with nothing to open", () => {
		expect([draw(undefined), draw(null)]).toEqual(["", ""]);
	});

	test("says the 5-hour limit, marked from 80%, and a dash with no numbers", () => {
		expect(draw([account("Claude", read(42, 91))])).toContain(">42%</span>");
		expect(draw([account("Claude", read(91))])).toContain("limits-open limits-open-warn");
		expect(draw([account("Claude", read(42))])).not.toContain("limits-open-warn");
		expect(draw([account("Claude", { state: "unavailable" })])).toContain(">-</span>");
	});
});

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";

describe("a reset asked by a phone (issue 1357)", () => {
	function phone() {
		const asked: string[] = [];
		const { limits } = shownLimits();
		const core = phoneCoreOf({
			planLimits: limits,
			usage: { useReset: async (name, attempt) => (asked.push(`use ${name} ${attempt}`), "reset") },
			readLimitsAgain: async name => void asked.push(`read ${name ?? "all"}`),
		});
		return { asked, limits, core };
	}

	test("only an account the sheet shows; then its limits are read again", async () => {
		const { asked, limits, core } = phone();
		expect(await core.useUsageReset({ name: "Codex", attempt: ID })).toBe("failed");
		await limits.heard(async () => [usage(codex, read(100))]);
		expect(await core.useUsageReset({ name: "Claude", attempt: ID })).toBe("failed");
		expect(asked).toEqual([]);
		expect(await core.useUsageReset({ name: "Codex", attempt: ID })).toBe("reset");
		expect(asked).toEqual([`use Codex ${ID}`, "read Codex"]);
	});

	test("Refresh reads every account, or one the sheet shows, and uses no reset", async () => {
		const { asked, limits, core } = phone();
		await core.refreshPlanLimits({});
		await core.refreshPlanLimits({ name: "Codex" });
		expect(asked).toEqual(["read all"]);
		await limits.heard(async () => [usage(codex, read(100))]);
		await core.refreshPlanLimits({ name: "Codex" });
		await core.refreshPlanLimits({ name: "Claude" });
		expect(asked).toEqual(["read all", "read Codex"]);
	});

	test("Refresh takes nothing, or a saved agent's name", () => {
		expect([readUsageRefreshParams({}), readUsageRefreshParams({ name: "Codex work" })]).toEqual([{}, { name: "Codex work" }]);
		for (const params of [undefined, { name: " Codex" }, { name: "" }, { name: 1 }, { fresh: true }]) expect(() => readUsageRefreshParams(params)).toThrow();
	});

	test("takes a saved agent's name and the press's id, and nothing else", () => {
		const taken = (params: unknown) => () => readUsageResetParams(params);
		expect(readUsageResetParams({ name: "Codex work", attempt: ID })).toEqual({ name: "Codex work", attempt: ID });
		for (const params of [undefined, { name: "Codex" }, { name: " Codex", attempt: ID }, { name: "", attempt: ID }, { name: "Codex", attempt: "1" }, { name: "Codex", attempt: ID, creditId: "c" }]) expect(taken(params)).toThrow();
	});

	test("a read anew is kept for the phones before the window is told; a failed one still tells it, and says so", async () => {
		const { told, limits } = shownLimits();
		const heard: string[] = [];
		const again = (read: () => Promise<AgentUsage[]>) => readAnew(limits, read, () => void heard.push(`window after ${told.length}`));
		await again(async () => [usage(codex, read(0))]);
		await expect(again(async () => {
			throw new Error("The saved agents cannot be read.");
		})).rejects.toThrow("The saved agents cannot be read.");
		expect(heard).toEqual(["window after 1", "window after 1"]);
	});
});

describe("the resets used from the phone (issue 1357)", () => {
	function resets({ kept = keptText(), demo = false, name = "press" } = {}) {
		const sent: string[] = [];
		const reads: { request: { name?: string }; end: (failure?: Error) => void }[] = [];
		const answers: ((outcome: UsageResetOutcome | Error) => void)[] = [];
		let made = 0;
		const store = createUsageResets({
			read: request => new Promise((resolve, reject) => void reads.push({ request, end: failure => failure === undefined ? resolve() : reject(failure) })),
			send: ({ attempt }) => new Promise((resolve, reject) => {
				sent.push(attempt);
				answers.push(outcome => outcome instanceof Error ? reject(outcome) : resolve(outcome));
			}),
			kept,
			demo: () => demo,
			newAttempt: () => `${name}-${made += 1}`,
		});
		const press = async (outcome: UsageResetOutcome | Error) => {
			const done = store.use("Codex", 1);
			answers.at(-1)!(outcome);
			await done;
		};
		return { store, sent, reads, answers, press, kept };
	}

	function keptText() {
		let text: string | null = null;
		return { get: () => text, set: (value: string) => void (text = value) };
	}

	test("a second tap while one runs sends nothing", async () => {
		const { store, sent, answers } = resets();
		const first = store.use("Codex", 1);
		await store.use("Codex", 1);
		expect(store.snapshot().Codex).toEqual({ using: true, outcome: null, readAt: 1 });
		answers[0]!("reset");
		await first;
		expect(sent).toEqual(["press-1"]);
		expect(store.snapshot().Codex).toEqual({ using: false, outcome: "reset", readAt: 1 });
	});

	test("after no answer the same id is sent, also once the page was loaded again, and a new one after an answer", async () => {
		const first = resets();
		await first.press(new Error("The connection was lost."));
		expect(first.store.snapshot().Codex?.outcome).toBe("failed");
		await first.press("failed");
		expect(first.sent).toEqual(["press-1", "press-1"]);
		const reloaded = resets({ kept: first.kept, name: "later" });
		await reloaded.press("nothing-to-reset");
		await reloaded.press("reset");
		expect(reloaded.sent).toEqual(["press-1", "later-1"]);
		expect(JSON.parse(first.kept.get()!)).toEqual({});
	});

	test("another desktop drops the ids and what was shown, and a late answer is not shown", async () => {
		const { store, sent, answers, press, kept } = resets();
		const late = store.use("Codex", 1);
		store.forget();
		answers[0]!("reset");
		await late;
		expect(store.snapshot()).toEqual({});
		expect(JSON.parse(kept.get()!)).toEqual({});
		await press("reset");
		expect(sent).toEqual(["press-1", "press-2"]);
	});

	test("the demo keeps no id on the phone", async () => {
		const { press, kept } = resets({ demo: true });
		await press("failed");
		expect(kept.get()).toBeNull();
	});

	test("an id is a random UUID, and the button waits for new numbers after a reset", async () => {
		const sent: string[] = [];
		const store = createUsageResets({ read: async () => {}, send: async ({ attempt }) => (sent.push(attempt), "reset"), kept: keptText(), demo: () => false });
		await store.use("Codex", 5);
		expect(readUsageResetParams({ name: "Codex", attempt: sent[0] }).attempt).toBe(sent[0]!);
		expect(awaitsNewNumbers(store.snapshot().Codex, 5)).toBe(true);
		expect(awaitsNewNumbers(store.snapshot().Codex, 6)).toBe(false);
		expect(awaitsNewNumbers(undefined, 5)).toBe(false);
	});

	test("one Refresh at a time, of every account or one, and the flag clears also when it failed", async () => {
		const { store, reads } = resets();
		const first = store.refresh();
		await store.refresh("Codex");
		expect([store.reading(), reads.map(read => read.request)]).toEqual([{ name: null }, [{}]]);
		reads[0]!.end(new Error("The connection was lost."));
		await first;
		expect(store.reading()).toBeNull();
		const second = store.refresh("Codex");
		expect(reads[1]!.request).toEqual({ name: "Codex" });
		reads[1]!.end();
		await second;
		expect(store.reading()).toBeNull();
	});

	test("no Refresh while a reset runs, whose new numbers it would be mistaken for", async () => {
		const { store, reads, answers } = resets();
		const used = store.use("Codex", 1);
		await store.refresh();
		expect(reads).toEqual([]);
		answers[0]!("reset");
		await used;
	});

	test("another desktop drops the flag, and a late answer does not clear a newer Refresh", async () => {
		const { store, reads } = resets();
		const late = store.refresh();
		store.forget();
		expect(store.reading()).toBeNull();
		void store.refresh("Codex");
		reads[0]!.end();
		await late;
		expect(store.reading()).toEqual({ name: "Codex" });
	});
});
