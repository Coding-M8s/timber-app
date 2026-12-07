import { type FormEvent, useState } from "react";
import { logo } from "./parts";

export interface WelcomeScreenProps {
	/** Why the last try did not pair, shown under the field. */
	reason: string | null;
	/** A connection is being tried. */
	busy: boolean;
	/** The demo is loading. */
	startingDemo: boolean;
	/** Pair with a pasted link or a typed short code. */
	onConnect: (link: string) => void;
	/** Open the sample repositories, which need no desktop. */
	onDemo: () => void;
	/** Scan the pairing code with the camera, when the phone's app can. */
	onScan?: (() => void) | undefined;
}

/**
 * Shown while no token is saved. The QR code opens the page with the token,
 * which pairs at once; the field takes the short code under the QR code, or the link, when
 * the camera is not at hand; the demo needs neither.
 */
export function WelcomeScreen({ reason, busy, startingDemo, onConnect, onDemo, onScan }: WelcomeScreenProps) {
	const held = busy || startingDemo;
	return (
		<main className="screen welcome" data-screen="welcome">
			<img className="welcome-logo" src={logo} alt="Timber" />
			<h1 className="welcome-title">Your worktrees and agents, on your phone</h1>
			<p className="welcome-lead">Pair with Timber on your desktop to watch sessions, answer agents, and ship from anywhere.</p>
			<div className="welcome-actions">
				<p className="welcome-pair">To pair, open Settings, Phone on the desktop and scan its code with your phone's camera, or type the short code under it.</p>
				{onScan !== undefined && <button type="button" className="button-main" disabled={held} onClick={onScan}>Scan QR code</button>}
				<PairingField reason={reason} busy={busy} held={held} onConnect={onConnect} />
				<button type="button" className="button-second" disabled={held} onClick={onDemo}>{startingDemo ? "Opening the demo…" : "Try the demo"}</button>
				<p className="welcome-note">The demo runs on sample repositories. Nothing leaves the phone.</p>
			</div>
		</main>
	);
}

/** The typed code or pasted link, why the last try did not pair, and Connect, held while a connection or the demo starts. */
function PairingField({ reason, busy, held, onConnect }: { reason: string | null; busy: boolean; held: boolean; onConnect: (link: string) => void }) {
	const [link, setLink] = useState("");
	const submit = (event: FormEvent) => {
		event.preventDefault();
		onConnect(link);
	};
	return (
		<form className="field" onSubmit={submit}>
			<label htmlFor="pairing-link">Or type the code, or paste the link</label>
			<input
				id="pairing-link"
				type="text"
				inputMode="text"
				autoCapitalize="off"
				autoCorrect="off"
				spellCheck={false}
				placeholder="XXXX-XXXX or https://…"
				value={link}
				onChange={event => setLink(event.target.value)}
				aria-describedby={reason === null ? undefined : "pairing-reason"}
			/>
			{reason !== null && <p id="pairing-reason" className="field-error" role="alert">{reason}</p>}
			<button type="submit" className="button-main" disabled={held}>{busy ? "Connecting…" : "Connect"}</button>
		</form>
	);
}
