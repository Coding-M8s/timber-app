import { type FormEvent, useState } from "react";
import { ConnectionLogButton } from "./ConnectionLogScreen";
import { logo } from "./parts";

export interface WelcomeScreenProps {
	/** Why the last try did not pair, shown under the field. */
	reason: string | null;
	/** That no pairing is saved here, and why that can be, or null. */
	note?: string | null;
	/** A connection is being tried. */
	busy: boolean;
	/** The demo is loading. */
	startingDemo: boolean;
	/** Ask the computer to allow this phone (issue 1224). */
	onAsk: () => void;
	/** Pair with a pasted link. */
	onLink: (link: string) => void;
	/** Open the sample repositories, which need no desktop. */
	onDemo: () => void;
}

/**
 * Shown while no token is saved. The QR code opens the page with the token,
 * which pairs at once. A phone with no link to scan, as a home-screen app is,
 * presses Connect and is allowed on the computer; the field takes a link sent
 * to the phone; the demo needs neither.
 */
export function WelcomeScreen({ reason, note = null, busy, startingDemo, onAsk, onLink, onDemo }: WelcomeScreenProps) {
	const held = busy || startingDemo;
	return (
		<main className="screen welcome" data-screen="welcome">
			<img className="welcome-logo" src={logo} alt="Timber" />
			<h1 className="welcome-title">Your worktrees and agents, on your phone</h1>
			<p className="welcome-lead">Pair with Timber on your desktop to watch sessions, answer agents, and ship from anywhere.</p>
			{note !== null && <p className="welcome-pair welcome-why" data-note="no-pairing">{note}</p>}
			<div className="welcome-actions">
				<p className="welcome-pair">On your computer, press Connect a phone. Then scan its code with this phone's camera, or press Connect here. On a second computer, paste the link from Connect a computer.</p>
				{reason !== null && <p id="pairing-reason" className="field-error" role="alert">{reason}</p>}
				<button type="button" className="button-main" disabled={held} onClick={onAsk}>{busy ? "Connecting…" : "Connect"}</button>
				<PairingField described={reason !== null} held={held} onLink={onLink} />
				<div className="log-beside">
					<button type="button" className="button-second" disabled={held} onClick={onDemo}>{startingDemo ? "Opening the demo…" : "Try the demo"}</button>
					<ConnectionLogButton />
				</div>
				<p className="welcome-note">The demo runs on sample repositories. Nothing leaves the phone.</p>
			</div>
		</main>
	);
}

/** A link sent to the phone, pasted, and Open link, held while a connection or the demo starts. */
function PairingField({ described, held, onLink }: { described: boolean; held: boolean; onLink: (link: string) => void }) {
	const [link, setLink] = useState("");
	const submit = (event: FormEvent) => {
		event.preventDefault();
		onLink(link);
	};
	return (
		<form className="field" onSubmit={submit}>
			<label htmlFor="pairing-link">Or paste a link from the computer</label>
			<input
				id="pairing-link"
				type="text"
				inputMode="url"
				autoCapitalize="off"
				autoCorrect="off"
				spellCheck={false}
				placeholder="http://…"
				value={link}
				onChange={event => setLink(event.target.value)}
				aria-describedby={described ? "pairing-reason" : undefined}
			/>
			<button type="submit" className="button-small" disabled={held || link.trim() === ""}>Open link</button>
		</form>
	);
}
