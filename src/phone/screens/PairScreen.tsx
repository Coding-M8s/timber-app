import { type FormEvent, useState } from "react";
import { ConnectionStatus, logo } from "./parts";

export interface PairScreenProps {
	/** Why the last try did not pair, shown under the field. */
	reason: string | null;
	busy: boolean;
	/** Pair with a pasted link. */
	onConnect: (link: string) => void;
}

/** Shown while no token is saved. The QR code opens the page with the token, which pairs at once. */
export function PairScreen({ reason, busy, onConnect }: PairScreenProps) {
	const [link, setLink] = useState("");
	const submit = (event: FormEvent) => {
		event.preventDefault();
		onConnect(link);
	};
	return (
		<main className="screen pair" data-screen="pair">
			<div className="pair-title">
				<img src={logo} alt="Timber" />
				<div>
					<h1>Pair with Timber</h1>
					<p>Same Wi-Fi as your desktop</p>
				</div>
			</div>
			<p className="pair-hint">
				Scan the QR code Timber prints when the phone bridge is on with your phone's camera. Run <span className="mono">TIMBER_PHONE_BRIDGE=1 bun run start</span>.
			</p>
			<form className="field" onSubmit={submit}>
				<label htmlFor="pairing-link">Or paste the pairing link</label>
				<input
					id="pairing-link"
					type="text"
					inputMode="url"
					autoCapitalize="off"
					autoCorrect="off"
					spellCheck={false}
					placeholder="http://…:7420/#…"
					value={link}
					onChange={event => setLink(event.target.value)}
					aria-describedby={reason === null ? undefined : "pairing-reason"}
				/>
				{reason !== null && <p id="pairing-reason" className="field-error" role="alert">{reason}</p>}
				<button type="submit" className="button-main" disabled={busy}>{busy ? "Connecting…" : "Connect"}</button>
			</form>
			<ConnectionStatus connected={false} />
		</main>
	);
}
