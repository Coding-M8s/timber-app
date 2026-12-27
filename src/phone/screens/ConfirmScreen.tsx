import { ConnectionLogButton } from "./ConnectionLogScreen";
import { logo } from "./parts";

export interface ConfirmScreenProps {
	desktopName: string;
	/** The desktop's address, `host:port`. */
	address: string;
	/** The desktop's key, as `XXXX · XXXX · XXXX`. */
	fingerprint: string;
	busy: boolean;
	/** Why the last try did not pair, or null. */
	reason: string | null;
	onPair: () => void;
	onCancel: () => void;
}

/** Shown for a scanned or pasted offer, before anything goes over the network. */
export function ConfirmScreen({ desktopName, address, fingerprint, busy, reason, onPair, onCancel }: ConfirmScreenProps) {
	return (
		<main className="screen confirm" data-screen="confirm">
			<img className="confirm-logo" src={logo} alt="Timber" />
			<h1>Pair with this desktop?</h1>
			<dl className="confirm-card">
				<div className="confirm-row">
					<dt>Desktop</dt>
					<dd data-field="desktop">{desktopName}</dd>
				</div>
				<div className="confirm-row">
					<dt>Address</dt>
					<dd className="mono" data-field="address">{address}</dd>
				</div>
				<div className="confirm-row">
					<dt>Key</dt>
					<dd className="mono" data-field="key">{fingerprint}</dd>
				</div>
			</dl>
			<div className="confirm-note">
				<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--untracked)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
					<rect x="5" y="11" width="14" height="10" rx="2" />
					<path d="M8 11V7a4 4 0 0 1 8 0v4" />
				</svg>
				<p>Everything between this phone and the desktop is encrypted with the key from the QR code. Check the key matches the one under Connect a phone on the computer.</p>
			</div>
			{reason !== null && <p className="field-error" role="alert">{reason}</p>}
			<div className="confirm-actions">
				<button type="button" className="button-main" disabled={busy} onClick={onPair}>{busy ? "Pairing…" : "Pair"}</button>
				<div className="log-beside">
					<button type="button" className="button-second" onClick={onCancel}>Cancel</button>
					<ConnectionLogButton />
				</div>
			</div>
		</main>
	);
}
