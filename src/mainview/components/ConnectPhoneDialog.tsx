import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatCheck } from "../../shared/phone/check";
import type { DeviceKind, PairedPhone, PhoneAsk, PhoneAsks, PhoneAway, PhoneBridgeStatus, PhoneOffer } from "../../shared/phone/settings";
import { COMPUTER_ACCESS, COMPUTER_FIXES, PHONE_FIXES, PHONE_STEPS, type PhoneFix, type PhoneKind, WIFI_LIMIT, awaySteps, qrPath } from "../phone-settings-format";
import { useStore } from "../store/react";
import type { DialogRequest } from "../store/state";
import { useDialogDismiss, useShownModal } from "./dialog-dismiss";
import { PhoneDrawing } from "./PhoneDrawing";
import { UnlockKeysFor } from "./settings/UnlockKeys";

/**
 * Connect a phone (issue 1224, see docs/phone-setup.md): turns "Let phones
 * connect" on, shows the QR code and the steps for an iPhone or an Android
 * phone, and asks "Allow this phone?" for one that cannot scan. A phone may
 * ask only while this dialog is open. Using it away from home, through
 * Tailscale, is a separate step the person opens.
 *
 * The same dialog connects a computer (issue 1647): a link to copy in place of
 * the code and the steps, and nothing asks to be allowed.
 */

/** How long Allow cannot be pressed after its row shows or moves, so it is never pressed for the row that was there before. */
export const ALLOW_ARMS_MS = 1000;

const NO_STATUS: PhoneBridgeStatus = { enabled: false, running: false, address: null, problem: null, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, removal: false } };
const NO_ASKS: PhoneAsks = { asks: [], spent: false };

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

function QrCode({ link, label }: { link: string; label: string }) {
	const { path, size } = useMemo(() => qrPath(link), [link]);
	return (
		// Black on white in every theme, so any phone camera reads it; the colors live here, beside the code, since the stylesheet has none of its own.
		<div className="phone-qr-tile" style={{ background: "#fff" }}>
			<svg className="phone-qr" role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} width="152" height="152" shapeRendering="crispEdges">
				<path d={path} fill="#000" />
			</svg>
		</div>
	);
}

/** One phone that asks. Allow arms a moment after the row shows or moves. */
function AskRow({ ask, at, onAnswer }: { ask: PhoneAsk; at: number; onAnswer: (id: string, allow: boolean) => void }) {
	const [armed, setArmed] = useState(false);
	// Before the paint, so a row that moved is never seen with its Allow still armed.
	useLayoutEffect(() => {
		setArmed(false);
		const timer = setTimeout(() => setArmed(true), ALLOW_ARMS_MS);
		return () => clearTimeout(timer);
	}, [at]);
	const check = formatCheck(ask.check);
	return (
		<li className="connect-ask">
			<div>
				<p className="connect-ask-name">{ask.name}</p>
				<p className="connect-ask-check mono">{check}</p>
				<p className="field-hint">{`Allow only if your phone shows ${check}.`}</p>
			</div>
			<div className="button-row">
				<button type="button" className="button quiet" aria-label={`Don't allow ${ask.name} showing ${check}`} onClick={() => onAnswer(ask.id, false)}>Don't allow</button>
				<button type="button" className="button primary" aria-label={`Allow ${ask.name} showing ${check}`} disabled={!armed} onClick={() => onAnswer(ask.id, true)}>Allow</button>
			</div>
		</li>
	);
}

/** "Allow this phone?", for each phone that asks now. */
function Asks({ asks, onAnswer }: { asks: PhoneAsks; onAnswer: (id: string, allow: boolean) => void }) {
	const headingId = useId();
	return (
		<>
			{asks.asks.length > 0 && (
				<section className="connect-asks" aria-labelledby={headingId} aria-live="polite">
					<h3 id={headingId}>Allow this phone?</h3>
					{asks.asks.length > 1 && <p className="field-error">More than one device is asking. Allow only the one showing the digits on your phone.</p>}
					<ul>{asks.asks.map((ask, at) => <AskRow key={ask.id} ask={ask} at={at} onAnswer={onAnswer} />)}</ul>
				</section>
			)}
			{asks.spent && <p className="field-error" role="alert">Many devices have asked to connect, so no more can ask. Scanning the code still works. Press New code to let phones ask again.</p>}
		</>
	);
}

/** "iPhone or Android?", then that phone's steps with their drawings. */
function Steps({ kind, onKind }: { kind: PhoneKind | null; onKind: (kind: PhoneKind) => void }) {
	const name = useId();
	return (
		<section className="connect-steps">
			<fieldset className="connect-kind">
				<legend>iPhone or Android?</legend>
				{([["iphone", "iPhone or iPad"], ["android", "Android"]] as const).map(([value, label]) => (
					<label key={value} className="check">
						<input type="radio" name={name} checked={kind === value} onChange={() => onKind(value)} />
						<span className="check-text">{label}</span>
					</label>
				))}
			</fieldset>
			{kind !== null && (
				<>
					<ol className="connect-list">
						{PHONE_STEPS[kind].map(step => (
							<li key={step.text}>
								<PhoneDrawing kind={step.drawing} />
								<p>{step.text}</p>
							</li>
						))}
					</ol>
					<p className="field-hint">These are drawings, not screenshots: your phone may look a little different.</p>
				</>
			)}
		</section>
	);
}

export interface ConnectCodeProps {
	status: PhoneBridgeStatus;
	offer: PhoneOffer | null;
	onCopyLink: (link: string) => void;
	onNewCode: () => void;
}

/** The QR code on the Wi-Fi, which needs nothing else on the phone, with the desktop's key and the way in for a phone that cannot scan. */
function ConnectCode({ status, offer, onCopyLink, onNewCode }: ConnectCodeProps) {
	const link = offer === null ? null : offer.wifiLink ?? offer.link;
	return (
		<section className="phone-pair">
			{link === null ? <div className="phone-qr-tile" style={{ background: "#fff" }} /> : <QrCode link={link} label="QR code to connect a phone" />}
			<div className="phone-pair-text">
				<p className="phone-pair-line">Put the phone on the same Wi-Fi as this computer, and scan this code with its camera.</p>
				{status.fingerprint !== null && <p className="phone-pair-line">This computer's key: <span className="mono">{status.fingerprint}</span></p>}
				<p className="field-hint">
					Cannot scan? Open <span className="mono">{status.address !== null ? `http://${status.address}` : `https://${status.secureAddress ?? ""}`}</span> in the phone's browser, tap Connect, and press Allow here.
				</p>
				<div className="button-row">
					<button type="button" className="button quiet" disabled={link === null} onClick={() => link !== null && onCopyLink(link)}>Copy link</button>
					<button type="button" className="button quiet" onClick={onNewCode}>New code</button>
				</div>
			</div>
		</section>
	);
}

function Command({ command, onCopy }: { command: string; onCopy: (text: string) => void }) {
	return (
		<span className="connect-command">
			<code className="mono">{command}</code>
			<button type="button" className="button quiet" aria-label={`Copy ${command}`} onClick={() => onCopy(command)}>Copy</button>
		</span>
	);
}

/** The link a second computer opens, on the Wi-Fi and, where there is one, through Tailscale. */
function ConnectLink({ status, offer, copied, onCopyLink, onNewCode }: ConnectCodeProps & { copied: boolean | null }) {
	const link = offer === null ? null : offer.wifiLink ?? offer.link;
	const away = offer === null || offer.link === link ? null : offer.link;
	// With no Wi-Fi address, the one link there is goes through Tailscale.
	const where = offer !== null && offer.wifiLink === null ? "with Tailscale on and signed in to your account" : "on the same Wi-Fi as this one";
	return (
		<section className="connect-computer">
			<p>{`Copy the link and open it in a browser on the other computer, ${where}. It works once, for 10 minutes: send it only to a computer of your own.`}</p>
			{status.fingerprint !== null && <p>This computer's key: <span className="mono">{status.fingerprint}</span></p>}
			<p>{COMPUTER_ACCESS}</p>
			<div className="button-row">
				<button type="button" className="button primary" disabled={link === null} onClick={() => link !== null && onCopyLink(link)}>Copy link</button>
				{away !== null && <button type="button" className="button quiet" onClick={() => onCopyLink(away)}>Copy Tailscale link</button>}
				<button type="button" className="button quiet" onClick={onNewCode}>New link</button>
			</div>
			{copied !== null && <p role="status">{copied ? "Link copied." : "The link was not copied. Try again."}</p>}
			{away !== null && <p className="field-hint">The Tailscale link needs Tailscale on the other computer, and works away from home too.</p>}
			<p className="field-hint">The link changes when it runs out or the address changes. Copy it again then.</p>
		</section>
	);
}

/** What to fix when something is wrong. */
function Fixes({ fixes, onCopy }: { fixes: readonly PhoneFix[]; onCopy: (text: string) => void }) {
	return (
		<details className="connect-more">
			<summary>Not working?</summary>
			<dl>
				{fixes.map(each => (
					<div key={each.problem}>
						<dt>{each.problem}</dt>
						<dd>
							{each.fix}
							{each.commands?.map(command => <Command key={command} command={command} onCopy={onCopy} />)}
						</dd>
					</div>
				))}
			</dl>
		</details>
	);
}

export interface AwayProps {
	status: PhoneBridgeStatus;
	offer: PhoneOffer | null;
	/** What was last found, or null before the first check ends. */
	away: PhoneAway | null;
	checking: boolean;
	/** The section was opened, or Check again pressed. */
	onCheck: () => void;
	onCopy: (text: string) => void;
}

/** "Use it away from home": what Tailscale adds, each step checked, and the code of the HTTPS address. Closed until opened. */
function Away({ status, offer, away, checking, onCheck, onCopy }: AwayProps) {
	const ready = offer !== null && status.secureAddress !== null;
	return (
		<details className="connect-more" onToggle={event => event.currentTarget.open && onCheck()}>
			<summary>Use it away from home (optional)</summary>
			<p>Timber works on your Wi-Fi without this. With Tailscale, a free private network, the phone also reaches this computer from anywhere, gets notifications, can use Timber's microphone button, and on Android installs as a full-screen app.</p>
			{away !== null && (
				<ol className="connect-away">
					{awaySteps(away, status).map(step => (
						<li key={step.label} data-done={step.done}>
							<span className="connect-away-mark" aria-hidden="true">{step.done ? "✓" : "○"}</span>
							<span>
								{step.label}
								<span className="visually-hidden">{step.done ? ": done" : ": not yet"}</span>
								{!step.done && <span className="field-hint">{step.help}</span>}
								{!step.done && step.command !== undefined && <Command command={step.command} onCopy={onCopy} />}
							</span>
						</li>
					))}
				</ol>
			)}
			<div className="button-row">
				<button type="button" className="button quiet" disabled={checking} onClick={onCheck}>{checking ? "Checking…" : "Check again"}</button>
			</div>
			{ready && (
				<div className="phone-pair">
					<QrCode link={offer.link} label="QR code of the HTTPS address" />
					<div className="phone-pair-text">
						<p className="phone-pair-line">With Tailscale on, scan this code with the phone. It is a new address, so the phone pairs again and gets its own row in Paired phones. On an iPhone, add it to the Home Screen again.</p>
					</div>
				</div>
			)}
		</details>
	);
}

export interface ConnectPhoneViewProps extends Pick<ConnectCodeProps, "status" | "offer">, Pick<AwayProps, "away" | "checking"> {
	/** What is being connected. */
	device: DeviceKind;
	/** Whether the computer's link was copied, or null before a copy. */
	copied: boolean | null;
	asks: PhoneAsks;
	/** What paired since the dialog opened, of the kind being connected. */
	connected: readonly PairedPhone[];
	kind: PhoneKind | null;
	/** What went wrong with the last action, or null. */
	problem: string | null;
	/** Unlock keys, where locked keys may be why the bridge is off. */
	unlock?: ReactNode;
	onKind: (kind: PhoneKind) => void;
	onAnswer: (id: string, allow: boolean) => void;
	onCopy: (text: string) => void;
	onCopyLink: (link: string) => void;
	onNewCode: () => void;
	onCheckAway: () => void;
	onClose: () => void;
}

/** A place brought into view when a new phone asks or an action fails: the person may have scrolled down to the steps. */
function useBroughtIntoView(newest: string | undefined, problem: string | null) {
	const place = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (newest !== undefined || problem !== null) place.current?.scrollIntoView({ block: "nearest" });
	}, [newest, problem]);
	return place;
}

/** How a phone connects: the code, that phone's steps, what to fix, and the way from away from home. */
function PhoneWay({ status, offer, kind, away, checking, onKind, onCopy, onCopyLink, onNewCode, onCheckAway }: Omit<ConnectPhoneViewProps, "device" | "copied" | "asks" | "connected" | "problem" | "unlock" | "onAnswer" | "onClose">) {
	return (
		<>
			<ConnectCode status={status} offer={offer} onCopyLink={onCopyLink} onNewCode={onNewCode} />
			<Steps kind={kind} onKind={onKind} />
			<p className="field-hint">{WIFI_LIMIT}</p>
			<Fixes fixes={PHONE_FIXES} onCopy={onCopy} />
			<Away status={status} offer={offer} away={away} checking={checking} onCheck={onCheckAway} onCopy={onCopy} />
		</>
	);
}

/** What the dialog holds between its title and its foot. */
function ConnectBody(props: Omit<ConnectPhoneViewProps, "onClose">) {
	const { device, copied, status, offer, asks, connected, problem, unlock = null, onAnswer, onCopy, onCopyLink, onNewCode } = props;
	const top = useBroughtIntoView(asks.asks.at(-1)?.id, problem);
	return (
		<div className="connect-body">
			<div ref={top} className="connect-top">
				{status.problem !== null && <p className="field-error">{status.problem}</p>}
				{problem !== null && problem !== status.problem && <p className="field-error" role="alert">{problem}</p>}
				{unlock}
				<Asks asks={asks} onAnswer={onAnswer} />
			</div>
			{connected.map(phone => <p key={phone.id} className="connect-done" role="status">{`${phone.name} is connected.`}</p>)}
			{!status.running && status.problem === null && <p role="status">Turning the phone connection on…</p>}
			{status.running && device === "phone" && <PhoneWay {...props} />}
			{status.running && device === "computer" && (
				<>
					<ConnectLink status={status} offer={offer} copied={copied} onCopyLink={onCopyLink} onNewCode={onNewCode} />
					<Fixes fixes={COMPUTER_FIXES} onCopy={onCopy} />
				</>
			)}
		</div>
	);
}

/** The dialog for a given state. It holds no state of the phones (see `ConnectPhoneDialog`). */
export function ConnectPhoneView({ onClose, ...body }: ConnectPhoneViewProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	const titleId = useId();

	useShownModal(dialog);

	const dismiss = useDialogDismiss(onClose, { kind: "connect-phone", dialog });
	return (
		<dialog ref={dialog} className="dialog connect-phone-dialog" aria-labelledby={titleId} {...dismiss}>
			<div className="dialog-form">
				<header className="dialog-head">
					<h2 id={titleId} className="dialog-title">{`Connect a ${body.device}`}</h2>
				</header>
				<ConnectBody {...body} />
				<footer className="dialog-foot">
					<p className="dialog-note">{`Keep this open until the ${body.device} is connected. "Let phones connect" stays on after you close it.`}</p>
					<div className="dialog-buttons">
						<button type="button" className="button quiet" onClick={onClose}>Close</button>
					</div>
				</footer>
			</div>
		</dialog>
	);
}

type Report = (problem: string | null) => void;

/** The bridge's status, turned on if it was off, and what of this kind paired since the dialog opened. */
function useBridge(device: DeviceKind, report: Report) {
	const store = useStore();
	const [status, setStatus] = useState(NO_STATUS);
	const [connected, setConnected] = useState<PairedPhone[]>([]);

	useEffect(() => {
		let shown = true;
		let before: Set<string> | null = null;
		const stopPhones = store.onPhonesChanged(next => {
			// Of this kind only: a home-screen app may pair while a computer is being connected, and must not void its link.
			if (before !== null) setConnected(next.filter(phone => phone.kind === device && !before!.has(phone.id)));
		});
		const stopStatus = store.onPhoneStatusChanged(next => setStatus(next));
		void (async () => {
			before = new Set((await store.listPhones()).map(phone => phone.id));
			let next = await store.phoneBridgeStatus();
			if (!next.enabled && shown) next = await store.setPhoneBridge({ enabled: true });
			if (shown) setStatus(next);
		})().catch(error => void (shown && report(`Could not turn the phone connection on: ${messageOf(error)}`)));
		return () => {
			shown = false;
			stopPhones();
			stopStatus();
		};
	}, [store, device, report]);

	return { status, connected };
}

/**
 * The pairing code while the dialog is open: one as soon as the bridge runs, a
 * new one when it runs out, when a phone pairs, and when the address changes
 * between http and https. Closing the dialog ends it, and phones can ask no more.
 */
function useCode(device: DeviceKind, status: PhoneBridgeStatus, paired: number, report: Report) {
	const store = useStore();
	const [offer, setOffer] = useState<PhoneOffer | null>(null);
	const alive = useRef(true);

	const newCode = useCallback(async () => {
		try {
			const next = await store.newPhoneOffer({ device });
			if (alive.current) setOffer(next);
		} catch (error) {
			if (alive.current) report(`Could not make a pairing code: ${messageOf(error)}`);
		}
	}, [store, device, report]);

	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
			void store.endPhoneOffer().catch(error => console.warn(`The pairing code was not ended: ${messageOf(error)}`));
		};
	}, [store]);

	useEffect(() => {
		if (status.running) void newCode();
		else setOffer(null);
	}, [status.running, status.secureAddress, paired, newCode]);

	useEffect(() => {
		if (offer === null) return;
		const timer = setTimeout(() => void newCode(), Math.max(0, offer.expiresAt - Date.now()));
		return () => clearTimeout(timer);
	}, [offer, newCode]);

	/** New code by hand: also ends every ask and gives phones their tries again. */
	const renew = useCallback(async () => {
		report(null);
		try {
			await store.endPhoneOffer();
		} catch (error) {
			return report(`Could not make a pairing code: ${messageOf(error)}`);
		}
		await newCode();
	}, [store, newCode, report]);

	return { offer, renew };
}

/** The phones that ask, and the person's answer. */
function useAsks(report: Report) {
	const store = useStore();
	const [asks, setAsks] = useState(NO_ASKS);
	// Heard from before the first code is asked for, which is what tells them.
	useEffect(() => store.onPhoneAsksChanged(setAsks), [store]);
	const answer = useCallback((id: string, allow: boolean) => {
		report(null);
		void store.answerPhoneAsk({ id, allow }).catch(error => report(messageOf(error)));
	}, [store, report]);
	return { asks, answer };
}

/** How far "Use it away from home" is, checked when asked. */
function useAway(report: Report) {
	const store = useStore();
	const [away, setAway] = useState<PhoneAway | null>(null);
	const [checking, setChecking] = useState(false);
	const check = useCallback(() => {
		setChecking(true);
		void store.checkPhoneAway()
			.then(setAway, error => report(`Could not check Tailscale: ${messageOf(error)}`))
			.finally(() => setChecking(false));
	}, [store, report]);
	return { away, checking, check };
}

/** Whether the last copy of a link worked, forgotten when the link changes. */
function useCopyLink(offer: PhoneOffer | null) {
	const store = useStore();
	const [copied, setCopied] = useState<boolean | null>(null);
	const current = useRef(offer);
	useEffect(() => {
		current.current = offer;
		setCopied(null);
	}, [offer]);
	const copyLink = useCallback((link: string) => {
		const asked = current.current;
		setCopied(null);
		// A copy that ends after the link changed says nothing: what it copied no longer works.
		void store.copyText(link).then(done => void (current.current === asked && setCopied(done)));
	}, [store]);
	return { copied, copyLink };
}

/** Connect a phone or a computer. Opened from Settings, Phone, it goes back there when closed. */
export function ConnectPhoneDialog({ request }: { request: Extract<DialogRequest, { kind: "connect-phone" }> }) {
	const store = useStore();
	const [problem, setProblem] = useState<string | null>(null);
	const [kind, setKind] = useState<PhoneKind | null>(null);
	const device = request.device ?? "phone";
	const { asks, answer } = useAsks(setProblem);
	const { status, connected } = useBridge(device, setProblem);
	const { offer, renew } = useCode(device, status, connected.length, setProblem);
	const { away, checking, check } = useAway(setProblem);
	const { copied, copyLink } = useCopyLink(offer);

	return (
		<ConnectPhoneView
			device={device}
			copied={copied}
			status={status}
			offer={offer}
			asks={asks}
			connected={connected}
			kind={kind}
			away={away}
			checking={checking}
			problem={problem}
			unlock={<UnlockKeysFor part="phone" problem={status.problem} />}
			onKind={setKind}
			onAnswer={answer}
			onCopy={text => void store.copyText(text)}
			onCopyLink={copyLink}
			onNewCode={() => void renew()}
			onCheckAway={check}
			onClose={() => (request.back === "settings" ? store.openDialog({ kind: "settings", section: "phone" }) : store.closeDialog())}
		/>
	);
}
