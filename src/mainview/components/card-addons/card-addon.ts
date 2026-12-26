import type { WorkerTile } from "../../orchestration-format";
import type { TerminalPreview } from "../../terminal-preview";

/** What a card's screen shows, as far as an add-on reads it: the terminal that draws the worker's session. */
export type CardScreen = Pick<TerminalPreview, "screen" | "seq" | "onDrawn">;

/**
 * What every add-on of a worker's card on the Orchestration board is given.
 * An add-on draws its own part under the card's foot, or nothing, and reads
 * whatever else it needs from the store. ./index.tsx lists them.
 */
export interface CardAddOnProps {
	/** The repository's primary checkout. */
	repository: string;
	worker: WorkerTile;
	/** The card's screen, or null while it has none. */
	screen: CardScreen | null;
}
