import type { PickArenaRequest, PickArenaResult } from "../../shared/arenas";

/** What the window answers a phone's pick with when nothing can run it: nothing was run. */
export const PICK_NOT_HEARD: PickArenaResult = {
	outcome: "failed", ran: false, pick: null,
	failure: { command: null, diagnostic: "The window is not ready to keep an attempt. Nothing was run.", output: null },
};

/**
 * A phone's pick (issue 920), answered by the first listener, which is the
 * store's own pick. With none, nothing ran. A listener that throws may have
 * run Timber, so that is told as unknown, never as not run.
 */
export async function askedPick(listeners: Iterable<(request: PickArenaRequest) => Promise<PickArenaResult>>, request: PickArenaRequest): Promise<PickArenaResult> {
	const [listener] = listeners;
	if (listener === undefined) return PICK_NOT_HEARD;
	try {
		return await listener(request);
	} catch {
		return { outcome: "failed", ran: true, pick: null, failure: { command: null, diagnostic: "The window did not finish the pick. What it did is unknown, so check the list before trying again.", output: null } };
	}
}
