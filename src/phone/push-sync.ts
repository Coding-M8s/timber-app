import type { PhoneEngine } from "../shared/phone/methods";
import type { PushState } from "../shared/phone/push";
import type { BrowserPush } from "./platform";
import { resubscribeStep } from "./push-state";

/**
 * What the page does with web push against the desktop and the phone's own
 * push (issue 460, see docs/phone.md). No React here, so it is tested on its
 * own.
 */

type PushEngine = Pick<PhoneEngine, "readPush" | "setPush">;

/** Close this session's notifications on this phone (issue 827). Never throws. */
export async function closeNotice(push: BrowserPush, session: string): Promise<void> {
	await push.clearNotices(each => each === session).catch(() => undefined);
}

/** Close the notifications the desktop no longer holds, from what it says it holds. Nothing while it does not know yet. Never throws. */
async function closeUnheldBy(push: BrowserPush, state: PushState): Promise<void> {
	const { held } = state;
	if (held === null) return;
	await push.clearNotices(session => !held.includes(session)).catch(() => undefined);
}

/**
 * Read what the desktop still holds and close every other session's notification here, for a notification a push or an
 * event missed (the phone was off, or the clear was not sent). Done whether or not the desktop notifies. When the desktop
 * does not answer, nothing is closed.
 */
export async function closeUnheld(engine: Pick<PhoneEngine, "readPush">, push: BrowserPush): Promise<void> {
	if (!push.availability().ok) return;
	let state: PushState;
	try {
		state = await engine.readPush();
	} catch {
		return;
	}
	await closeUnheldBy(push, state);
}

/** What the page knows after a connect: the desktop's answer (null when it gave none), and whether this phone holds a subscription. */
export interface PushSync {
	state: PushState | null;
	held: boolean;
}

/** What a tap on the switch does: null while it is busy or the desktop has not said, else whether it turns on, with the desktop's key. */
export function toggleAction(known: PushSync, busy: boolean): { turningOn: boolean; key: string } | null {
	if (busy || known.state === null) return null;
	return { turningOn: !(known.held && known.state.subscribed), key: known.state.key };
}

/** What the page knows once a tap has turned the subscription on or off. */
export function toggled(before: PushSync, turningOn: boolean): PushSync {
	return { held: turningOn, state: before.state === null ? null : { ...before.state, subscribed: turningOn } };
}

/** What the page knows once the desktop said its switch for notifying phones changed (issue 867): only `enabled`. Nothing is known to change before the desktop has answered. */
export function desktopSwitched(before: PushSync, enabled: boolean): PushSync {
	return before.state === null ? before : { ...before, state: { ...before.state, enabled } };
}

/**
 * On every connect: read the desktop's push state and mend the subscription this phone holds, never asking for
 * permission. Best effort: what fails is left as it is, and the next connect tries again.
 */
export async function syncPush(engine: PushEngine, push: BrowserPush): Promise<PushSync> {
	if (!push.availability().ok) return { state: null, held: false };
	let state: PushState;
	try {
		state = await engine.readPush();
	} catch {
		return { state: null, held: (await push.subscription().catch(() => null)) !== null };
	}
	await closeUnheldBy(push, state);
	const held = await push.subscription().catch(() => null);
	const step = resubscribeStep(state, held, push.permission());
	try {
		if (step === "send" && held !== null) await engine.setPush(held.data);
		else if (step === "drop") await push.disable();
		else if (step === "remake") await engine.setPush(await push.enable(state.key));
	} catch {
		// Left as it is; the desktop's answer says whether it holds one.
	}
	const after = step === "none" ? held : await push.subscription().catch(() => null);
	return { state: step === "send" || step === "remake" ? { ...state, subscribed: after !== null } : { ...state, subscribed: step === "drop" ? false : state.subscribed }, held: after !== null };
}

/**
 * While connected: read the push state (syncPush), and take the desktop's switch changing (issue 867). `update` changes
 * what the page knows. A change heard before the answer is in (issue 1283) is kept and put over it, since it is as new
 * or newer; it is this call's own, so the next connection starts without it. The function answered ends both: a late answer changes nothing.
 */
export function followPush(engine: PushEngine & Pick<PhoneEngine, "onPushChanged">, push: BrowserPush, update: (change: (before: PushSync) => PushSync) => void): () => void {
	let live = true;
	let heard: boolean | null = null;
	void syncPush(engine, push).then(next => live && update(() => heard === null ? next : desktopSwitched(next, heard)));
	const stop = engine.onPushChanged(enabled => {
		heard = enabled;
		update(before => desktopSwitched(before, enabled));
	});
	return () => {
		live = false;
		stop();
	};
}

/** Turn on: permission first, inside the tap, then the desktop keeps what the phone made. A subscription the desktop did not take is dropped. */
export async function enablePush(engine: PushEngine, push: BrowserPush, key: string): Promise<void> {
	const data = await push.enable(key);
	try {
		await engine.setPush(data);
	} catch (error) {
		await push.disable().catch(() => undefined);
		throw error;
	}
}

/** Turn off: the desktop forgets this phone first, then the phone unsubscribes. */
export async function disablePush(engine: PushEngine, push: BrowserPush): Promise<void> {
	await engine.setPush(null);
	await push.disable();
}

/** How long the unsubscribe on Disconnect may take after the desktop has answered or run out of time. */
const UNSUBSCRIBE_MS = 500;

/**
 * On Disconnect: tell the desktop to stop, waiting at most `milliseconds`, and unsubscribe, waiting a little longer
 * at most, so the whole call is over in about `milliseconds` plus half a second. Never throws.
 */
export async function stopPush(engine: Pick<PhoneEngine, "setPush"> | null, push: BrowserPush, milliseconds: number): Promise<void> {
	const within = (work: Promise<unknown>, limit: number) =>
		new Promise<void>(done => {
			const timer = setTimeout(done, limit);
			void work.then(() => undefined, () => undefined).then(() => {
				clearTimeout(timer);
				done();
			});
		});
	if (engine !== null) await within(engine.setPush(null), milliseconds);
	await within(push.disable(), UNSUBSCRIBE_MS);
}
