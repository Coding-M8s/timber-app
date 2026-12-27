import { describe, expect, test } from "bun:test";
import { carryAlert, createDeskAlerts } from "../src/bun/alert-actions";
import type { ShowOptions } from "../src/bun/desktop-notices";
import type { PlayOptions } from "../src/bun/sounds";
import { type SoundChoice, defaultStateSounds } from "../src/shared/sound-setting";
import { ALERT_STATES, type AlertRunner, type AlertSettings, type AlertState, type StatusNotice, createAlertRunner } from "../src/shared/status-notices";
import type { TerminalSession } from "../src/shared/terminal";

describe("carrying out an alert in the main process", () => {
	const notice: StatusNotice = { session: "s", title: "Codex is done", body: "In feature: Done" };
	const bell: SoundChoice = { kind: "custom", path: "/home/me/sounds/bell.ogg" };
	const setUp = () => {
		const shown: { notice: StatusNotice; options: ShowOptions }[] = [];
		const withdrawn: string[] = [];
		const played: { choice: SoundChoice; options: PlayOptions | undefined }[] = [];
		const notices = { show: (notice: StatusNotice, options: ShowOptions) => void shown.push({ notice, options }), withdraw: (session: string) => void withdrawn.push(session) };
		const sounds = { play: async (choice: SoundChoice, options?: PlayOptions) => (played.push({ choice, options }), { outcome: "played" as const }) };
		return { shown, withdrawn, played, notices, sounds };
	};

	test("plays the sound chosen for the status, and asks the server to keep quiet only then", () => {
		const { shown, played, notices, sounds } = setUp();
		carryAlert({ kind: "show", notice, sound: bell }, notices, sounds);
		carryAlert({ kind: "show", notice, sound: null }, notices, sounds);
		carryAlert({ kind: "sound", session: "t", sound: { kind: "bundled", name: "knock" } }, notices, sounds);
		expect(shown.map(each => each.options)).toEqual([{ withSound: true }, { withSound: false }]);
		// An automatic sound whose own file is gone falls back to the chime.
		expect(played).toEqual([{ choice: bell, options: { fallBackToChime: true } }, { choice: { kind: "bundled", name: "knock" }, options: { fallBackToChime: true } }]);
	});

	test("a withdrawal plays nothing", () => {
		const { withdrawn, played, shown, notices, sounds } = setUp();
		carryAlert({ kind: "withdraw", session: "s" }, notices, sounds);
		expect(withdrawn).toEqual(["s"]);
		expect(shown).toEqual([]);
		expect(played).toEqual([]);
	});
});

describe("an alert for a session a phone may show (issue 1342)", () => {
	const chime: SoundChoice = { kind: "bundled", name: "knock" };
	const away = { visible: true, focused: false, selected: null, session: null };
	const soundAll = Object.fromEntries(ALERT_STATES.map(state => [state, chime])) as AlertSettings["sounds"];
	const both: AlertSettings = { notify: true, notifyStates: ALERT_STATES, sounds: soundAll };
	const soundOnly: AlertSettings = { ...both, notify: false };

	const session = (id: string, state: AlertState | "working"): TerminalSession => ({
		id, kind: "agent", name: "Codex", repository: "/work/timber", worktree: "w", path: "/work/timber-worktrees/feature", shell: "/bin/codex", command: "codex",
		state: state === "crashed" ? { kind: "exited", exitCode: 1, signal: null } : { kind: "running" },
		status: state === "crashed" ? null : { state: state === "needs-you" ? "blocked" : state, kind: null, progress: null, app: null, title: null, message: null },
		children: [],
	});

	/** The real runner and the desktop's `act`, with the phones' answers given by hand. */
	function setUp(settings: AlertSettings = both) {
		const shown: string[] = [];
		const withdrawn: string[] = [];
		const played: string[] = [];
		/** Which sessions a phone follows, and the questions not yet answered. */
		const followed = new Set(["s"]);
		const questions: ((answer: boolean | Error) => void)[] = [];
		let attention: ReturnType<Parameters<typeof createAlertRunner>[0]["attention"]> = away;
		let chosen = settings;
		let now = 0;
		const timers: { run: () => void; due: number }[] = [];
		let sessionAsked = "";
		const act = createDeskAlerts({
			notices: { show: notice => void shown.push(notice.session), withdraw: id => void withdrawn.push(id) },
			sounds: { play: async () => (played.push(sessionAsked), { outcome: "played" as const }) },
			shownOnPhone: id => followed.has(id)
				? new Promise<boolean>((resolve, reject) => questions.push(answer => answer instanceof Error ? reject(answer) : resolve(answer)))
				: null,
			standing: id => runner.standing(id),
		});
		const runner: AlertRunner = createAlertRunner({
			attention: () => attention,
			settings: () => chosen,
			act: action => {
				sessionAsked = action.kind === "show" ? action.notice.session : action.session;
				act(action);
			},
			now: () => now,
			setTimer: (run, delay) => {
				const timer = { run, due: now + delay };
				timers.push(timer);
				return timer;
			},
			clearTimer: timer => void timers.splice(timers.indexOf(timer as (typeof timers)[number]), 1),
		});
		const to = (state: AlertState | "working", id = "s") => runner.changed({ id, session: session(id, state) });
		/** Answer the oldest question, and let what waits on it run. */
		const answer = async (value: boolean | Error) => {
			questions.shift()!(value);
			await Bun.sleep(0);
		};
		return {
			shown, withdrawn, played, followed, questions, runner, to, answer,
			look: (next: typeof attention) => void (attention = next),
			choose: (next: AlertSettings) => void (chosen = next),
			pass: (milliseconds: number) => {
				now += milliseconds;
				for (const timer of timers.splice(0)) if (timer.due <= now) timer.run();
				else timers.push(timer);
			},
		};
	}

	/** A session in `state` whose question to the phones is out. */
	function asking(state: AlertState = "done", settings: AlertSettings = both) {
		const desk = setUp(settings);
		desk.to("working");
		desk.to(state);
		expect(desk.questions).toHaveLength(1);
		expect(desk.shown).toEqual([]);
		return desk;
	}

	for (const state of ALERT_STATES) {
		test(`${state}: quiet when a phone shows the session, and told when none does`, async () => {
			const quiet = asking(state);
			await quiet.answer(true);
			expect([quiet.shown, quiet.played]).toEqual([[], []]);
			const told = asking(state);
			await told.answer(false);
			expect([told.shown, told.played.length]).toEqual([["s"], 1]);
		});
	}

	test("a question that fails, or cannot be asked, tells the person", async () => {
		const failed = asking();
		await failed.answer(new Error("gone"));
		expect(failed.shown).toEqual(["s"]);
		const shown: string[] = [];
		const act = createDeskAlerts({
			notices: { show: notice => void shown.push(notice.session), withdraw: () => undefined },
			sounds: { play: async () => ({ outcome: "played" as const }) },
			shownOnPhone: () => {
				throw new Error("no bridge");
			},
			standing: () => () => false,
		});
		act({ kind: "show", notice: { session: "s", title: "t", body: "b" }, sound: null });
		expect(shown).toEqual(["s"]);
	});

	test("with no phone following the session, it is told at once, also while another waits", async () => {
		const desk = asking();
		desk.to("working", "t");
		desk.to("done", "t");
		expect([desk.shown, desk.played]).toEqual([["t"], ["t"]]);
		await desk.answer(true);
		expect(desk.shown).toEqual(["t"]);
	});

	test("the notification the session had goes while a newer one waits", async () => {
		const desk = setUp();
		desk.followed.clear();
		desk.to("working");
		desk.to("needs-you");
		desk.followed.add("s");
		desk.to("done");
		expect(desk.withdrawn).toEqual(["s"]);
		await desk.answer(true);
		expect(desk.shown).toEqual(["s"]);
	});

	for (const [name, settings] of [["a notification", both], ["a sound alone", soundOnly]] as const) {
		const nothing = async (desk: ReturnType<typeof asking>) => {
			await desk.answer(false);
			expect([desk.shown, desk.played]).toEqual([[], []]);
		};

		test(`${name}: nothing once the status ended, was seen, or is on screen while the phones were asked`, async () => {
			const ended = asking("needs-you", settings);
			ended.to("working");
			await nothing(ended);
			const seen = asking("done", settings);
			seen.runner.seen("s");
			await nothing(seen);
			const here = asking("done", settings);
			here.look({ ...away, focused: true, selected: { repository: "/work/timber", worktree: "/work/timber-worktrees/feature", id: "feature" } });
			await nothing(here);
			const gone = asking("done", settings);
			gone.runner.changed({ id: "s", session: null });
			await nothing(gone);
		});

		test(`${name}: nothing once the app quits, whose bridge then answers no`, async () => {
			const desk = asking("done", settings);
			desk.runner.stop();
			await nothing(desk);
		});

		test(`${name}: an old question lets nothing out after the status moved away and back`, async () => {
			const desk = asking("done", settings);
			desk.to("working");
			desk.to("done");
			// Inside the interval for Done: the new alert waits for its time.
			expect(desk.questions).toHaveLength(1);
			await nothing(desk);
			desk.pass(10_000);
			await desk.answer(false);
			expect(desk.played).toEqual(["s"]);
		});
	}

	test("a sound turned off while the phones were asked is not played", async () => {
		const desk = asking("done", soundOnly);
		desk.choose({ ...soundOnly, sounds: defaultStateSounds() });
		await desk.answer(false);
		expect(desk.played).toEqual([]);
	});
});
