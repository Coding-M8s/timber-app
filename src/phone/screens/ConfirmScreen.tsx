import { useState } from "react";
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
	/** Set for a computer's link (issue 1647): what its Name field starts with. Absent for a phone, which names itself. */
	computer?: { name: string; fallback: string };
	/** `name` is what was typed for a computer, never blank, and absent for a phone. */
	onPair: (name?: string) => void;
	onCancel: () => void;
}

/** Shown for a scanned or pasted offer, before anything goes over the network. */
export function ConfirmScreen({ desktopName, address, fingerprint, busy, reason, computer, onPair, onCancel }: ConfirmScreenProps) {
	const [name, setName] = useState(computer?.name ?? "");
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
				<p>{computer === undefined
					? "Everything between this phone and the desktop is encrypted with the key from the QR code. Check the key matches the one under Connect a phone on the computer."
					: "Everything between this computer and the desktop is encrypted with the key from the link. Check the key matches the one under Connect a computer on the desktop."}</p>
			</div>
			{computer !== undefined && (
				<div className="field">
					<label htmlFor="device-name">Name of this computer</label>
					<input id="device-name" type="text" maxLength={40} value={name} onChange={event => setName(event.target.value)} />
				</div>
			)}
			{reason !== null && <p className="field-error" role="alert">{reason}</p>}
			<div className="confirm-actions">
				<button type="button" className="button-main" disabled={busy} onClick={() => onPair(computer && (name.trim() || computer.fallback))}>{busy ? "Pairing…" : "Pair"}</button>
				<div className="log-beside">
					<button type="button" className="button-second" onClick={onCancel}>Cancel</button>
					<ConnectionLogButton />
				</div>
			</div>
		</main>
	);
}
