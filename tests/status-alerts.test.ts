import { describe, expect, test } from "bun:test";
import { type AlertAction, type AlertSettings, SIGN_IN_HOLD_MILLISECONDS, createAlertRunner, createStatusAlerts, shownInFocusedWindow } from "../src/shared/status-notices";
import { type SoundChoice, defaultStateSounds } from "../src/shared/sound-setting";
import type { TerminalSession } from "../src/shared/terminal";
import { createStatusRecords, parseStatusReport } from "../src/shared/program-status";

const TIMBER = "/work/timber";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const away = { visible: true, focused: true, selected: { repository: TIMBER, worktree: TIMBER, id: "timber" }, session: null };
const here = { visible: true, focused: true, selected: { repository: TIMBER, worktree: FEATURE, id: "feature" }, session: null };
const all: AlertSettings = { notify: true, notifyStates: ["needs-you", "done", "error", "crashed"], sounds: defaultStateSounds() };

const session = (change: Partial<TerminalSession> = {}): TerminalSession => ({
	id: "s", kind: "agent", name: "Codex", repository: TIMBER, worktree: "w", path: FEATURE, shell: "/usr/local/bin/codex", command: "codex",
	state: { kind: "running" }, status: null, children: [], ...change,
});
const status = (state: "idle" | "working" | "done" | "blocked" | "error", more: Partial<NonNullable<TerminalSession["status"]>> = {}) =>
	({ state, kind: null, progress: null, app: null, title: null, message: null, ...more });
const change = (more: Partial<TerminalSession> = {}, id = "s") => ({ id, session: { ...session(more), id } });
const working = change({ status: status("working") });
const done = change({ status: status("done") });
const show = (title: string, body: string, sound: SoundChoice | null = null, id = "s"): AlertAction => ({ kind: "show", notice: { session: id, title, body }, sound });
const withdraw = (id = "s"): AlertAction => ({ kind: "withdraw", session: id });

describe("which statuses are told about", () => {
	test("Needs you, Done, Error, and crashed, in a worktree not on screen, built from what the session says", () => {
		const alerts = createStatusAlerts(1000);
		expect(alerts.changed(change(), away, all, 0)).toEqual([]);
		expect(alerts.changed(working, away, all, 0)).toEqual([]);
		expect(alerts.changed(change({ status: status("blocked", { kind: "permission", message: "approve Write: src/a.ts" }) }), away, all, 0))
			.toEqual([show("Codex needs you", "In feat-github-issue-lookup: approve Write: src/a.ts")]);
		// A new status replaces the notification on screen, so nothing is withdrawn first.
		expect(alerts.changed(done, away, all, 2000)).toEqual([show("Codex is done", "In feat-github-issue-lookup: Done")]);
		expect(alerts.changed(change({ status: status("error") }), away, all, 4000)).toEqual([show("Codex reported an error", "In feat-github-issue-lookup: Error")]);
		expect(alerts.changed(change({ state: { kind: "exited", exitCode: 1, signal: null } }), away, all, 6000))
			.toEqual([show("Codex crashed", "In feat-github-issue-lookup: Crashed, exit 1")]);
	});

	test("a failed setup that went on as a shell is told as crashed, and one that succeeded is not (issue 885)", () => {
		const setup = (more: Partial<TerminalSession> = {}) => change({ kind: "timber", name: "Setup", shell: "/usr/local/bin/timber", command: "timber open --setup", ...more });
		const shell = (exitCode: number) => setup({ kind: "terminal", shell: "/bin/zsh", command: "/bin/zsh", endedSetup: { command: "timber open --setup", exitCode, signal: null } });
		const failing = createStatusAlerts(0);
		failing.changed(setup(), away, all, 0);
		expect(failing.changed(shell(1), away, all, 0)).toEqual([show("Setup crashed", "In feat-github-issue-lookup: Crashed, exit 1")]);
		const passing = createStatusAlerts(0);
		passing.changed(setup(), away, all, 0);
		expect(passing.changed(shell(0), away, all, 0)).toEqual([]);
	});

	test("none for the worktree on screen in a focused window, but one when the window is hidden or not focused", () => {
		expect(shownInFocusedWindow(session(), here)).toBe(true);
		expect(shownInFocusedWindow(session(), { ...here, focused: false })).toBe(false);
		expect(shownInFocusedWindow(session(), { ...here, visible: false })).toBe(false);
		expect(shownInFocusedWindow(session(), { ...here, selected: { repository: "/other", worktree: FEATURE, id: "other" } })).toBe(false);
		const alerts = createStatusAlerts(0);
		alerts.changed(working, here, all, 0);
		expect(alerts.changed(done, here, all, 0)).toEqual([]);
		alerts.changed(working, here, all, 0);
		expect(alerts.changed(done, { ...here, focused: false }, all, 0)).toHaveLength(1);
	});

	test("none when turned off, none for the same state again, none for a stopped agent, and none for a plain shell", () => {
		const alerts = createStatusAlerts(0);
		alerts.changed(working, away, all, 0);
		expect(alerts.changed(done, away, { ...all, notify: false }, 0)).toEqual([]);
		expect(alerts.changed(done, away, all, 0)).toEqual([]);
		expect(alerts.changed(change({ state: { kind: "exited", exitCode: 0, signal: null } }), away, all, 0)).toEqual([]);
		const shells = createStatusAlerts(0);
		shells.changed(change({ kind: "terminal" }), away, all, 0);
		expect(shells.changed(change({ kind: "terminal", state: { kind: "exited", exitCode: 1, signal: null } }), away, all, 0)).toEqual([]);
	});

	test("only the statuses chosen in Settings notify", () => {
		const alerts = createStatusAlerts(0);
		const some: AlertSettings = { ...all, notifyStates: ["needs-you"] };
		alerts.changed(working, away, some, 0);
		expect(alerts.changed(done, away, some, 0)).toEqual([]);
		expect(alerts.changed(change({ status: status("blocked") }), away, some, 0)).toEqual([show("Codex needs you", "In feat-github-issue-lookup: Needs you")]);
	});
});

describe("OpenCode 2's own reports", () => {
	// The order 2.4.1 writes them in: the root, then the child that mirrors the session; its clear before the root's idle.
	test("one needs you for an approval, and one done at the end of the turn", () => {
		const alerts = createStatusAlerts(0);
		const records = createStatusRecords();
		const titles: string[] = [];
		for (const report of [
			"state=idle", "state=working", "state=working:id=ses_1",
			"state=blocked:kind=permission", "state=blocked:kind=permission:id=ses_1",
			"state=working", "state=working:id=ses_1",
			"state=clear:id=ses_1", "state=idle",
		]) {
			records.apply({ type: "report", report: parseStatusReport(report.includes("clear") ? report : `${report}:app=opencode`) });
			const actions = alerts.changed(change({ name: "OpenCode", status: records.root(), children: records.children() }), away, all, 0);
			for (const action of actions) if (action.kind === "show") titles.push(action.notice.title);
		}
		expect(titles).toEqual(["OpenCode needs you", "OpenCode is done"]);
	});
});

describe("one notification per session, withdrawn once it no longer holds", () => {
	test("withdrawn when the status moves on to one that is not told about", () => {
		const alerts = createStatusAlerts(0);
		alerts.changed(working, away, all, 0);
		alerts.changed(done, away, all, 0);
		expect(alerts.changed(working, away, all, 1)).toEqual([withdraw()]);
		expect(alerts.changed(change({ status: status("idle") }), away, all, 2)).toEqual([]);
	});

	test("withdrawn when its session closes, and when its worktree comes on screen", () => {
		const alerts = createStatusAlerts(0);
		alerts.changed(working, away, all, 0);
		alerts.changed(done, away, all, 0);
		expect(alerts.changed({ id: "s", session: null }, away, all, 1)).toEqual([withdraw()]);
		alerts.changed(working, away, all, 2);
		alerts.changed(done, away, all, 3);
		expect(alerts.review(away, all, 4)).toEqual([]);
		expect(alerts.review(here, all, 5)).toEqual([withdraw()]);
		expect(alerts.review(here, all, 6)).toEqual([]);
	});

	test("withdrawn when Settings stop notifying for its status, and every one on clear", () => {
		const alerts = createStatusAlerts(0);
		alerts.changed(working, away, all, 0);
		alerts.changed(done, away, all, 0);
		alerts.changed(change({ status: status("working") }, "t"), away, all, 0);
		alerts.changed(change({ status: status("blocked") }, "t"), away, all, 0);
		expect(alerts.review(away, { ...all, notifyStates: ["needs-you"] }, 1)).toEqual([withdraw()]);
		expect(alerts.clear()).toEqual([withdraw("t")]);
	});
});

describe("a sign-in is told about once it held (issue 1065)", () => {
	const signIn = change({ status: status("blocked", { kind: "auth", message: "Sign in required" }) });
	const started = () => {
		const alerts = createStatusAlerts(10_000);
		alerts.changed(change(), away, all, 0);
		return alerts;
	};

	test("Antigravity CLI's start, which asks for one until it read its login, raises nothing", () => {
		const alerts = started();
		expect(alerts.changed(signIn, away, all, 1200)).toEqual([]);
		expect(alerts.changed(change({ status: status("idle") }), away, all, 1300)).toEqual([]);
		expect(alerts.nextDue()).toBeNull();
		expect(alerts.review(away, all, 60_000)).toEqual([]);
	});

	test("one still asked for is told, and an approval asked for instead is told at once", () => {
		const alerts = started();
		alerts.changed(signIn, away, all, 1000);
		expect(alerts.nextDue()).toBe(1000 + SIGN_IN_HOLD_MILLISECONDS);
		expect(alerts.review(away, all, 999 + SIGN_IN_HOLD_MILLISECONDS)).toEqual([]);
		expect(alerts.review(away, all, 1000 + SIGN_IN_HOLD_MILLISECONDS)).toEqual([show("Codex needs you", "In feat-github-issue-lookup: Sign in required")]);
		const trust = started();
		trust.changed(signIn, away, all, 0);
		expect(trust.changed(change({ status: status("blocked", { kind: "permission", message: "Trust this folder?" }) }), away, all, 10))
			.toEqual([show("Codex needs you", "In feat-github-issue-lookup: Trust this folder?")]);
		expect(trust.nextDue()).toBeNull();
	});

	test("the hold never shortens the interval, and no other reason waits", () => {
		const alerts = started();
		expect(alerts.changed(change({ status: status("blocked", { kind: "question" }) }), away, all, 0)).toHaveLength(1);
		alerts.changed(working, away, all, 1000);
		alerts.changed(signIn, away, all, 2000);
		expect(alerts.nextDue()).toBe(10_000);
		// A question waits for the interval, and turns into a sign-in just before it ends.
		alerts.changed(change({ status: status("blocked", { kind: "question" }) }), away, all, 3000);
		expect(alerts.nextDue()).toBe(10_000);
		expect(alerts.changed(signIn, away, all, 9900)).toEqual([]);
		expect(alerts.nextDue()).toBe(9900 + SIGN_IN_HOLD_MILLISECONDS);
	});

	test("the timer lets it out when nothing else happens, and a task's own sign-in does not wait", () => {
		let clock = 0;
		const timers: { run: () => void; delay: number }[] = [];
		const acted: AlertAction[] = [];
		const runner = createAlertRunner({ attention: () => away, settings: () => all, act: action => void acted.push(action), now: () => clock, setTimer: (run, delay) => timers.push({ run, delay }), clearTimer: () => {} });
		runner.changed(change());
		runner.changed(signIn);
		expect(acted).toEqual([]);
		expect(timers.at(-1)!.delay).toBe(SIGN_IN_HOLD_MILLISECONDS);
		clock = SIGN_IN_HOLD_MILLISECONDS;
		timers.at(-1)!.run();
		expect(acted).toEqual([show("Codex needs you", "In feat-github-issue-lookup: Sign in required")]);
		const alerts = started();
		expect(alerts.changed(change({ status: status("working"), children: [{ id: "a", ...status("blocked", { kind: "auth" }) }] }), away, all, 0)).toHaveLength(1);
	});
});

describe("the rate limit holds an alert back instead of dropping it", () => {
	test("each session and status at most once an interval; Needs you right after Done is still told", () => {
		const alerts = createStatusAlerts(10_000);
		alerts.changed(working, away, all, 0);
		expect(alerts.changed(done, away, all, 0)).toHaveLength(1);
		alerts.changed(working, away, all, 1000);
		expect(alerts.changed(done, away, all, 2000)).toEqual([]);
		expect(alerts.nextDue()).toBe(10_000);
		expect(alerts.changed(change({ status: status("blocked") }), away, all, 3000)).toHaveLength(1);
		// Done no longer holds, so nothing waits.
		expect(alerts.nextDue()).toBeNull();
		const other = createStatusAlerts(10_000);
		other.changed(change({ status: status("working") }, "t"), away, all, 0);
		expect(other.changed(change({ status: status("done") }, "t"), away, all, 0)).toHaveLength(1);
	});

	test("one held back goes out when its interval ends, with what the session says then", () => {
		const alerts = createStatusAlerts(10_000);
		alerts.changed(working, away, all, 0);
		alerts.changed(done, away, all, 0);
		alerts.changed(working, away, all, 1000);
		alerts.changed(change({ status: status("done", { message: "first" }) }), away, all, 2000);
		alerts.changed(change({ status: status("done", { message: "later" }) }), away, all, 3000);
		expect(alerts.review(away, all, 9999)).toEqual([]);
		expect(alerts.review(away, all, 10_000)).toEqual([show("Codex is done", "In feat-github-issue-lookup: later")]);
		expect(alerts.nextDue()).toBeNull();
	});

	test("one held back is dropped when its status moved on, its worktree came on screen, or Settings turned it off", () => {
		const hold = () => {
			const alerts = createStatusAlerts(10_000);
			alerts.changed(working, away, all, 0);
			alerts.changed(done, away, all, 0);
			alerts.changed(working, away, all, 1000);
			alerts.changed(done, away, all, 2000);
			return alerts;
		};
		const moved = hold();
		moved.changed(working, away, all, 3000);
		expect(moved.review(away, all, 10_000)).toEqual([]);
		const seen = hold();
		seen.review(here, all, 3000);
		expect(seen.review(away, all, 10_000)).toEqual([]);
		const off = hold();
		expect(off.review(away, { ...all, notifyStates: [] }, 10_000)).toEqual([]);
		expect(off.nextDue()).toBeNull();
	});
});

describe("sounds follow the same rules", () => {
	const ping: SoundChoice = { kind: "bundled", name: "ping" };
	const bell: SoundChoice = { kind: "custom", path: "/home/me/sounds/bell.ogg" };
	const soundy: AlertSettings = { ...all, sounds: { ...defaultStateSounds(), "needs-you": ping, done: bell } };
	const quiet: AlertSettings = { notify: false, notifyStates: [], sounds: { ...defaultStateSounds(), done: bell } };

	test("with the notification of a chosen status, or alone when only the sound is chosen", () => {
		const alerts = createStatusAlerts(0);
		alerts.changed(working, away, soundy, 0);
		expect(alerts.changed(done, away, soundy, 0)).toEqual([show("Codex is done", "In feat-github-issue-lookup: Done", bell)]);
		expect(alerts.changed(change({ status: status("error") }), away, soundy, 1)).toEqual([show("Codex reported an error", "In feat-github-issue-lookup: Error")]);
		const alone = createStatusAlerts(0);
		alone.changed(working, away, quiet, 0);
		expect(alone.changed(done, away, quiet, 0)).toEqual([{ kind: "sound", session: "s", sound: bell }]);
		expect(alone.changed(change({ status: status("blocked") }), away, quiet, 0)).toEqual([]);
	});

	test("each status plays the sound chosen for it", () => {
		const alerts = createStatusAlerts(0);
		alerts.changed(working, away, soundy, 0);
		expect(alerts.changed(change({ status: status("blocked") }), away, soundy, 0)).toEqual([show("Codex needs you", "In feat-github-issue-lookup: Needs you", ping)]);
		expect(alerts.changed(done, away, soundy, 1)).toEqual([show("Codex is done", "In feat-github-issue-lookup: Done", bell)]);
		const alone = createStatusAlerts(0);
		const crashedOnly: AlertSettings = { ...quiet, sounds: { ...defaultStateSounds(), crashed: { kind: "system" } } };
		alone.changed(working, away, crashedOnly, 0);
		expect(alone.changed(done, away, crashedOnly, 0)).toEqual([]);
		expect(alone.changed(change({ state: { kind: "exited", exitCode: 1, signal: null } }), away, crashedOnly, 0)).toEqual([{ kind: "sound", session: "s", sound: { kind: "system" } }]);
	});

	test("never for the worktree on screen, and held back with the rate limit", () => {
		const alerts = createStatusAlerts(10_000);
		alerts.changed(working, here, quiet, 0);
		expect(alerts.changed(done, here, quiet, 0)).toEqual([]);
		alerts.changed(working, away, quiet, 0);
		expect(alerts.changed(done, away, quiet, 0)).toEqual([{ kind: "sound", session: "s", sound: bell }]);
		alerts.changed(working, away, quiet, 1000);
		expect(alerts.changed(done, away, quiet, 2000)).toEqual([]);
		expect(alerts.review(away, quiet, 10_000)).toEqual([{ kind: "sound", session: "s", sound: bell }]);
	});
});

describe("the runner", () => {
	test("lets a held-back alert out on its timer, and withdraws everything on stop", () => {
		let clock = 0;
		const timers: { run: () => void; at: number }[] = [];
		const acted: AlertAction[] = [];
		const runner = createAlertRunner({
			attention: () => away,
			settings: () => all,
			act: action => acted.push(action),
			now: () => clock,
			interval: 10_000,
			setTimer: (run, delay) => {
				const timer = { run, at: clock + delay };
				timers.push(timer);
				return timer;
			},
			clearTimer: timer => void timers.splice(timers.indexOf(timer as typeof timers[number]), 1),
		});
		runner.changed(working);
		runner.changed(done);
		clock = 1000;
		runner.changed(working);
		clock = 2000;
		runner.changed(done);
		expect(acted).toEqual([show("Codex is done", "In feat-github-issue-lookup: Done"), withdraw()]);
		expect(timers.map(timer => timer.at)).toEqual([10_000]);
		clock = 10_000;
		timers.shift()!.run();
		expect(acted.at(-1)).toEqual(show("Codex is done", "In feat-github-issue-lookup: Done"));
		expect(timers).toEqual([]);
		runner.stop();
		expect(acted.at(-1)).toEqual(withdraw());
		runner.changed(working);
		runner.changed(done);
		expect(acted).toHaveLength(4);
	});
});

describe("a session's tasks", () => {
	const child = (id: string, state: "idle" | "working" | "done" | "blocked" | "error", more: Partial<NonNullable<TerminalSession["status"]>> = {}) => ({ id, ...status(state, more) });
	const withChildren = (...children: ReturnType<typeof child>[]) => change({ status: status("working"), children });

	test("a task moving to Needs you or Error notifies, named in the title, and one moving to Done does not", () => {
		const alerts = createStatusAlerts(0);
		alerts.changed(withChildren(child("a", "working")), away, all, 0);
		expect(alerts.changed(withChildren(child("a", "done")), away, all, 0)).toEqual([]);
		expect(alerts.changed(withChildren(child("a", "done"), child("b", "blocked", { kind: "permission", title: "Run the tests", message: "approve Bash: bun test" })), away, all, 0))
			.toEqual([show("Codex: task Run the tests needs you", "In feat-github-issue-lookup: approve Bash: bun test")]);
		// The task no longer needs you: its notification goes.
		expect(alerts.changed(withChildren(child("a", "done"), child("b", "working")), away, all, 0)).toEqual([withdraw()]);
		expect(alerts.changed(withChildren(child("c", "error")), away, all, 0)).toEqual([show("Codex: task c reported an error", "In feat-github-issue-lookup: Error")]);
		// Cleared, it goes too.
		expect(alerts.changed(withChildren(), away, all, 0)).toEqual([withdraw()]);
	});

	test("the session needing you itself comes first, and a second task needing you is not told again", () => {
		const alerts = createStatusAlerts(0);
		alerts.changed(change({ status: status("blocked") }), away, all, 0);
		expect(alerts.changed(change({ status: status("blocked"), children: [child("a", "blocked")] }), away, all, 0)).toEqual([]);
		const tasks = createStatusAlerts(0);
		tasks.changed(withChildren(), away, all, 0);
		expect(tasks.changed(withChildren(child("b", "blocked")), away, all, 0)).toHaveLength(1);
		expect(tasks.changed(withChildren(child("b", "blocked"), child("c", "blocked")), away, all, 0)).toEqual([]);
	});

	test("follows the rate limit and the on-screen rule, and an exited session's tasks are not told", () => {
		const alerts = createStatusAlerts(10_000);
		alerts.changed(withChildren(), away, all, 0);
		expect(alerts.changed(withChildren(child("a", "blocked")), away, all, 0)).toHaveLength(1);
		alerts.changed(withChildren(), away, all, 1000);
		// Inside the interval for Needs you, the next one waits, and goes out when it ends if it still holds.
		expect(alerts.changed(withChildren(child("b", "blocked")), away, all, 2000)).toEqual([]);
		expect(alerts.nextDue()).toBe(10_000);
		expect(alerts.review(away, all, 10_000)).toEqual([show("Codex: task b needs you", "In feat-github-issue-lookup: Needs you")]);
		const shown = createStatusAlerts(0);
		shown.changed(withChildren(), here, all, 0);
		expect(shown.changed(withChildren(child("a", "blocked")), here, all, 0)).toEqual([]);
		const ended = createStatusAlerts(0);
		ended.changed(withChildren(), away, all, 0);
		expect(ended.changed(change({ status: status("done"), state: { kind: "exited", exitCode: 0, signal: null }, children: [child("a", "error")] }), away, all, 0)).toEqual([]);
	});
});

describe("a session's tasks, told once", () => {
	const child = (id: string, state: "idle" | "working" | "done" | "blocked" | "error") => ({ id, ...status(state) });
	const at = (root: "working" | "blocked" | "done", ...children: ReturnType<typeof child>[]) => change({ status: status(root), children });

	test("a second task needing you is not told, even when its path sorts first", () => {
		const alerts = createStatusAlerts(0);
		alerts.changed(at("working"), away, all, 0);
		expect(alerts.changed(at("working", child("b", "blocked")), away, all, 0)).toEqual([show("Codex: task b needs you", "In feat-github-issue-lookup: Needs you")]);
		expect(alerts.changed(at("working", child("a", "blocked"), child("b", "blocked")), away, all, 0)).toEqual([]);
	});

	test("a task left in Error, or still waiting, is not told again when the root moves away and back", () => {
		const alerts = createStatusAlerts(0);
		alerts.changed(at("working"), away, all, 0);
		expect(alerts.changed(at("working", child("e", "error")), away, all, 0)).toHaveLength(1);
		expect(alerts.changed(at("blocked", child("e", "error")), away, all, 0)).toEqual([show("Codex needs you", "In feat-github-issue-lookup: Needs you")]);
		expect(alerts.changed(at("working", child("e", "error")), away, all, 0)).toEqual([withdraw()]);
		// Once it left Error, it is told again when it comes back.
		alerts.changed(at("working", child("e", "working")), away, all, 0);
		expect(alerts.changed(at("working", child("e", "error")), away, all, 0)).toHaveLength(1);
		const waiting = createStatusAlerts(0);
		waiting.changed(at("working"), away, all, 0);
		waiting.changed(at("working", child("b", "blocked")), away, all, 0);
		waiting.changed(at("blocked", child("b", "blocked")), away, all, 0);
		expect(waiting.changed(at("working", child("b", "blocked")), away, all, 0)).toEqual([withdraw()]);
	});
});

describe("a session that was seen (issue 827)", () => {
	const needs = change({ status: status("blocked") });
	const other = (id: string, more: Partial<TerminalSession> = {}) => change(more, id);

	test("seen withdraws a shown notification, only that session's, and drops a waiting one", () => {
		const alerts = createStatusAlerts(10_000);
		alerts.changed(working, away, all, 0);
		alerts.changed(other("t", { status: status("working") }), away, all, 0);
		alerts.changed(needs, away, all, 0);
		alerts.changed(other("t", { status: status("blocked") }), away, all, 0);
		expect(alerts.seen("s")).toEqual([withdraw("s")]);
		// Nothing more to withdraw the second time, and an unknown id does nothing.
		expect(alerts.seen("s")).toEqual([]);
		expect(alerts.seen("nobody")).toEqual([]);
		// The other session's notification is still its own: review leaves it be.
		expect(alerts.review(away, all, 1000)).toEqual([]);
		alerts.changed(working, away, all, 1000);
		alerts.changed(needs, away, all, 2000);
		expect(alerts.nextDue()).toBe(10_000);
		expect(alerts.seen("s")).toEqual([]);
		expect(alerts.nextDue()).toBeNull();
		expect(alerts.review(away, all, 20_000)).toEqual([]);
	});

	test("a seen session is not told about again while its status holds, but is when it moves away and back", () => {
		const alerts = createStatusAlerts(0);
		alerts.changed(working, away, all, 0);
		alerts.changed(needs, away, all, 0);
		alerts.seen("s");
		expect(alerts.changed(needs, away, all, 1000)).toEqual([]);
		expect(alerts.review(away, all, 2000)).toEqual([]);
		expect(alerts.held()).toEqual([]);
		alerts.changed(working, away, all, 3000);
		expect(alerts.changed(needs, away, all, 4000)).toEqual([show("Codex needs you", "In feat-github-issue-lookup: Needs you")]);
		expect(alerts.held()).toEqual(["s"]);
	});

	test("held lists the marked sessions that need you and were not seen, whatever was shown", () => {
		const alerts = createStatusAlerts(0);
		const off: AlertSettings = { ...all, notify: false };
		alerts.changed(working, away, off, 0);
		alerts.changed(other("t", { status: status("working") }), away, off, 0);
		alerts.changed(other("u", { kind: "terminal" }), away, off, 0);
		alerts.changed(other("v", { status: status("working") }), away, off, 0);
		alerts.changed(needs, away, off, 0);
		alerts.changed(other("t", { status: status("blocked") }), away, off, 0);
		alerts.changed(other("u", { kind: "terminal", state: { kind: "running" } }), away, off, 0);
		alerts.changed(other("v", { status: status("done") }), away, off, 0);
		expect(alerts.held()).toEqual(["s", "t"]);
		alerts.seen("t");
		expect(alerts.held()).toEqual(["s"]);
		alerts.changed(other("s", { state: { kind: "exited", exitCode: 0, signal: null } }), away, off, 0);
		expect(alerts.held()).toEqual([]);
	});

	test("held lists a session whose Done notification is out, until it is seen (issue 825)", () => {
		const alerts = createStatusAlerts(0);
		alerts.changed(working, away, all, 0);
		expect(alerts.changed(other("s", { status: status("done") }), away, all, 0)).toMatchObject([{ kind: "show" }]);
		expect(alerts.held()).toEqual(["s"]);
		alerts.seen("s");
		expect(alerts.held()).toEqual([]);
	});

	test("the runner passes seen on, and cancels the timer of a waiting alert", () => {
		const acted: AlertAction[] = [];
		const timers: unknown[] = [];
		const runner = createAlertRunner({
			attention: () => away, settings: () => all, act: action => acted.push(action), now: () => 0, interval: 10_000,
			setTimer: () => timers.push(1) && timers.length, clearTimer: () => void timers.pop(),
		});
		runner.changed(working);
		runner.changed(needs);
		expect(acted).toEqual([show("Codex needs you", "In feat-github-issue-lookup: Needs you")]);
		runner.seen("s");
		expect(acted.at(-1)).toEqual(withdraw());
		expect(runner.held()).toEqual([]);
		runner.changed(working);
		runner.changed(needs);
		runner.seen("s");
		expect(timers).toEqual([]);
		runner.stop();
		runner.seen("s");
		expect(acted).toHaveLength(2);
	});
});

describe("whether an alert held back may still go out (issue 1342)", () => {
	const stands = (held: ReturnType<ReturnType<typeof createStatusAlerts>["standing"]>) => [held("show", away, all), held("sound", away, all)];

	test("while the status holds, by what the settings ask for, and not once it moved, was seen, or is on screen", () => {
		const alerts = createStatusAlerts(0);
		alerts.changed(working, away, all, 0);
		alerts.changed(done, away, all, 0);
		const held = alerts.standing("s");
		expect(stands(held)).toEqual([true, false]);
		expect(held("show", here, all)).toBe(false);
		expect(held("show", away, { ...all, notify: false })).toBe(false);
		expect(held("sound", away, { ...all, sounds: { ...all.sounds, done: { kind: "bundled", name: "knock" } } })).toBe(true);
		alerts.seen("s");
		expect(held("show", away, all)).toBe(false);
		alerts.changed(working, away, all, 0);
		alerts.changed(done, away, all, 0);
		expect(held("show", away, all)).toBe(false);
		expect(alerts.standing("s")("show", away, all)).toBe(true);
		expect(alerts.standing("nobody")("show", away, all)).toBe(false);
	});
});

describe("muted workers (issue 1514)", () => {
	const muted = () => {
		let leads = true;
		let on = true;
		const alerts = createStatusAlerts(0, {
			mutes: (each, state) => on && leads && each.id !== "mine" && (state === "done" || state === "crashed"),
			leads: () => !on || leads,
		});
		for (const id of ["s", "two", "mine"]) alerts.changed(change({ status: status("working") }, id), away, all, 0);
		return { alerts, stop: () => void (leads = false), lead: () => void (leads = true), off: () => void (on = false) };
	};
	const doneOf = (id: string) => change({ status: status("done") }, id);
	const summary = (title: string): AlertAction => ({ kind: "show", notice: { session: `crew-muted:${TIMBER}`, title, body: "In timber: the orchestrator no longer runs." }, sound: null });
	const sounds: AlertSettings = { ...all, sounds: { ...defaultStateSounds(), done: { kind: "bundled", name: "ping" } } };

	test("Done and crashed show and play nothing; Needs you, Error, and another session's Done still tell", () => {
		const { alerts } = muted();
		expect(alerts.changed(doneOf("s"), away, sounds, 0)).toEqual([]);
		expect(alerts.changed(change({ state: { kind: "exited", exitCode: 1, signal: null } }, "two"), away, all, 0)).toEqual([]);
		expect(alerts.changed(doneOf("mine"), away, all, 0)).toHaveLength(1);
		expect(alerts.changed(change({ status: status("blocked") }, "s"), away, all, 0)).toHaveLength(1);
		expect(alerts.changed(change({ status: status("error") }, "s"), away, all, 0)).toHaveLength(1);
		// A muted move takes back the notification it replaces.
		expect(alerts.changed(doneOf("s"), away, all, 0)).toEqual([withdraw("s")]);
	});

	test("once the orchestrator stops, one summary covers what was muted and not seen, and goes once all of it was", () => {
		const { alerts, stop } = muted();
		alerts.changed(doneOf("s"), away, all, 0);
		alerts.changed(doneOf("two"), away, all, 0);
		stop();
		expect(alerts.review(away, all, 0)).toEqual([summary("2 workers stopped while muted")]);
		expect(alerts.held()).toContain(`crew-muted:${TIMBER}`);
		expect(alerts.review(away, all, 0)).toEqual([]);
		expect(alerts.seen("s")).toEqual([]);
		expect(alerts.seen("two")).toEqual([withdraw(`crew-muted:${TIMBER}`)]);
		expect(alerts.held()).toEqual([]);
	});

	test("no summary for one seen, moved on, or on screen, and it goes when an orchestrator leads again", () => {
		const moved = muted();
		moved.alerts.changed(doneOf("s"), away, all, 0);
		moved.alerts.changed(change({ status: status("working") }, "s"), away, all, 0);
		moved.alerts.changed(doneOf("two"), away, all, 0);
		moved.alerts.seen("two");
		moved.stop();
		expect(moved.alerts.review(away, all, 0)).toEqual([]);

		const shown = muted();
		shown.alerts.changed(doneOf("s"), away, all, 0);
		shown.stop();
		expect(shown.alerts.review(here, all, 0)).toEqual([]);

		const again = muted();
		again.alerts.changed(doneOf("s"), away, all, 0);
		again.stop();
		expect(again.alerts.review(away, all, 0)).toEqual([summary("1 worker stopped while muted")]);
		again.lead();
		expect(again.alerts.review(away, all, 0)).toEqual([withdraw(`crew-muted:${TIMBER}`)]);
	});

	test("turning muting off tells nothing after the fact", () => {
		const { alerts, off } = muted();
		alerts.changed(doneOf("s"), away, all, 0);
		off();
		expect(alerts.review(away, all, 0)).toEqual([]);
	});
});

describe("a board over the worktree (issue 1514)", () => {
	const board = { ...here, cover: { kind: "orchestration" as const, repository: TIMBER } };
	const orchestrator = session({ orchestrator: true, path: TIMBER });

	test("a covered worktree is not on screen, and the orchestrator is while its board is", () => {
		expect(shownInFocusedWindow(session(), board)).toBe(false);
		expect(shownInFocusedWindow(session(), { ...here, cover: { kind: "board", repository: TIMBER } })).toBe(false);
		expect(shownInFocusedWindow(orchestrator, board)).toBe(true);
		expect(shownInFocusedWindow(orchestrator, { ...board, focused: false })).toBe(false);
		expect(shownInFocusedWindow(orchestrator, { ...board, cover: { kind: "orchestration", repository: "/other" } })).toBe(false);
	});
});
