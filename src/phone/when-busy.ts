import { messageOf } from "../shared/error-message";
import { READS_BUSY } from "../shared/phone/protocol";

/** How often a read the bridge was too busy for is asked again, and how long it waits more each time. */
const TRIES = 6;
const WAIT_MS = 400;

/** The read, asked again a little later while the desktop says it is busy with this phone's other reads. */
export const askedAgainWhenBusy = <Args extends unknown[], Answer>(read: (...args: Args) => Promise<Answer>, wait = WAIT_MS) => async (...args: Args): Promise<Answer> => {
	for (let attempt = 1; ; attempt += 1) {
		try {
			return await read(...args);
		} catch (error) {
			if (messageOf(error) !== READS_BUSY || attempt === TRIES) throw error;
		}
		await new Promise(resolve => setTimeout(resolve, wait * attempt));
	}
};
