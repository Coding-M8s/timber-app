import type { ReactNode } from "react";
import type { LaterScreens } from "../use-later-screens";
import { ScreenHeader, type Status } from "./parts";

export interface LaterScreenProps {
	/** The screens did not load; else they are still coming. */
	failed: boolean;
	status: Status;
	onBack: () => void;
	onReload: () => void;
}

/**
 * Stands where a screen loaded after the first draw (../later-screens.ts)
 * will be. Reload waits for a connection: with no desktop to load the page
 * from, it would leave a browser's error in place of a page that works.
 */
export function LaterScreen({ failed, status, onBack, onReload }: LaterScreenProps) {
	const offline = status === "not-connected";
	return (
		<main className="screen" data-screen="later">
			<ScreenHeader title={failed ? "Not loaded" : "Loading"} detail="" status={status} onBack={onBack} />
			{failed ? (
				<>
					<p className="empty">{offline ? "This screen did not load. Reload the page once the desktop is connected again." : "This screen did not load. Reload the page to get it."}</p>
					<div className="confirm-actions">
						<button type="button" className="button-main" disabled={offline} onClick={onReload}>Reload</button>
					</div>
				</>
			) : <p className="empty" data-loading="true">Loading…</p>}
		</main>
	);
}

/**
 * What `draw` makes of a screen loaded after the first draw, or its placeholder until it is here. A screen calls it
 * once it knows it has something to show, so that one with nothing to show is still Workspace.
 */
export function drawLater(later: LaterScreens, status: Status, onBack: () => void, draw: (screens: Exclude<LaterScreens, string>) => ReactNode): ReactNode {
	if (typeof later !== "string") return draw(later);
	return <LaterScreen failed={later === "failed"} status={status} onBack={onBack} onReload={() => location.reload()} />;
}
