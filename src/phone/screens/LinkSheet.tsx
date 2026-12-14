import { type ReactNode, useCallback, useState } from "react";
import { type LinkStep, linkStepFor } from "../../shared/desktop-address";
import type { TappedLink } from "../terminal-select";
import { webLink } from "../../shared/terminal";

/** Open a web address in a new tab. The page cannot open anything else, and `javascript:` opens nothing. */
function openWebLink(url: string): void {
	const safe = webLink(url);
	if (safe !== null) window.open(safe, "_blank", "noopener,noreferrer");
}

type AskedLink = Extract<LinkStep, { kind: "desktop" | "hidden" }>;

/**
 * Links tapped in the terminal (issue 812): a web address opens in a new tab at once, inside the tap. One on the desktop
 * itself, such as `http://localhost:5173`, and one shown as other text wait in a sheet.
 */
export function useTerminalLinks() {
	const [asked, setAsked] = useState<AskedLink | null>(null);
	const open = useCallback(({ address, shown }: TappedLink) => {
		const step = linkStepFor(address, location.hostname, shown);
		if (step.kind === "none") return;
		if (step.kind === "open") return openWebLink(step.url);
		// The keyboard would lie over the sheet's buttons, and type into the session behind it.
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		setAsked(step);
	}, []);
	return { asked, open, close: () => setAsked(null) };
}

/** The sheet for the tapped link that waits, if one does. */
export function LinkSheet({ links }: { links: ReturnType<typeof useTerminalLinks> }) {
	const { asked, close } = links;
	if (asked === null) return null;
	if (asked.kind === "hidden") return <Sheet title="Open this address?" url={asked.url} opens={asked.url} onClose={close} />;
	return (
		<Sheet title="This address is on the desktop" url={asked.url} opens={asked.reach} onClose={close}>
			{asked.reach === null
				? <p className="sheet-note">Only the desktop can open this name, so it does not open on this phone.</p>
				: (
					<>
						<p className="sheet-note">On this phone it would look for a server on the phone. This is the same address on the desktop. It opens only if the server there also listens to other devices:</p>
						<pre className="commands" data-address="reach">{asked.reach}</pre>
					</>
				)}
		</Sheet>
	);
}

/** An address in full, what there is to say of it, and Open where the phone can open one. */
function Sheet({ title, url, opens, onClose, children }: { title: string; url: string; opens: string | null; onClose: () => void; children?: ReactNode }) {
	const open = (address: string) => {
		openWebLink(address);
		onClose();
	};
	return (
		<div className="sheet-backdrop" data-sheet="link">
			<div className="sheet" role="dialog" aria-label={title}>
				<h2 className="sheet-title">{title}</h2>
				<pre className="commands" data-address="own">{url}</pre>
				{children}
				{opens !== null && <button type="button" className="button-main" data-action="open" onClick={() => open(opens)}>Open</button>}
				<button type="button" className="button-second" data-action="cancel" onClick={onClose}>{opens === null ? "Close" : "Cancel"}</button>
			</div>
		</div>
	);
}
