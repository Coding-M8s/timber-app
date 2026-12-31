import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { PHONE_GROUPS, describePhoneState } from "../../phone-settings-format";
import { useStore } from "../../store/react";
import type { SavedPhoneReport } from "../../../shared/phone/reports";
import type { DeviceKind, PairedPhone, PhoneBridgeStatus, PhonePermission, PhoneTrigger } from "../../../shared/phone/settings";
import { SettingsCard, SettingsGroup, SettingsPage, SettingsRows } from "./SettingsSection";
import { UnlockKeysFor } from "./UnlockKeys";

export interface PhoneSectionViewProps {
	status: PhoneBridgeStatus;
	/** Open Connect a phone, or Connect a computer. */
	onConnect: (device: DeviceKind) => void;
	/** The paired phones and computers. */
	phones: readonly PairedPhone[];
	/** The problem reports phones sent, the newest first. */
	reports: readonly SavedPhoneReport[];
	onCopyPath: (path: string) => void;
	/** The moment "last seen" is told against. */
	now: number;
	/** What went wrong with the last action, in plain words, or null. */
	problem: string | null;
	/** Shown under what went wrong: the button that unlocks the keys, when they are why. */
	unlock?: ReactNode;
	/** What the last action did that is not a problem, such as a test sent, and which list it is said under, or null. */
	note?: { device: DeviceKind; text: string } | null;
	onToggle: (enabled: boolean) => void;
	onRevoke: (id: string) => void;
	/** Notify phones for one trigger (an agent needs the person, an agent finishes, a terminal rings its bell), or stop. */
	onNotify: (trigger: PhoneTrigger, enabled: boolean) => void;
	/** Let phones do something they may not do until it is chosen, or stop. */
	onPermission: (permission: PhonePermission, enabled: boolean) => void;
	/** Send a test notification to a phone that has them on. */
	onTest: (id: string) => void;
}

/** Where a phone reaches this desktop while the bridge runs: the https address, then the Wi-Fi one. */
function Addresses({ id, status }: { id: string; status: PhoneBridgeStatus }) {
	if (!status.running) return null;
	return (
		<div id={id} className="phone-lines">
			{status.secureAddress !== null && <span className="field-hint mono">{`https://${status.secureAddress}`}</span>}
			{status.address !== null && <span className="field-hint mono">{status.address}</span>}
		</div>
	);
}

/**
 * The one place the section says what went wrong: why the bridge does not
 * run, and how the last action failed. The buttons that can fail sit further
 * down, so a new failure brings this into view. That includes a code that
 * could not be renewed when it ran out, which nobody pressed: it is rare and
 * told once. The keyboard stays on the button that was pressed.
 */
function Problems({ bridgeProblemId, status, problem, unlock }: Pick<PhoneSectionViewProps, "status" | "problem" | "unlock"> & { bridgeProblemId: string }) {
	const place = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (problem !== null) place.current?.scrollIntoView({ block: "nearest" });
	}, [problem]);
	if (status.problem === null && problem === null) return null;
	return (
		<div ref={place} className="phone-lines">
			{status.problem !== null && <p id={bridgeProblemId} className="field-error">{status.problem}</p>}
			{problem !== null && problem !== status.problem && <p className="field-error" role="alert">{problem}</p>}
			{unlock}
		</div>
	);
}

/** Connection: the switch, the addresses, and what went wrong, in one row of the panel. */
function ConnectionGroup({ status, problem, unlock, onToggle }: Pick<PhoneSectionViewProps, "status" | "problem" | "unlock" | "onToggle">) {
	const bridgeProblemId = useId();
	const addressesId = useId();
	const describedBy = [status.running ? addressesId : null, status.problem === null ? null : bridgeProblemId].filter(id => id !== null).join(" ");
	return (
		<SettingsGroup title={PHONE_GROUPS.connection}>
			<SettingsRows>
				<div className="field">
					<label className="check">
						<input type="checkbox" role="switch" checked={status.enabled} aria-describedby={describedBy === "" ? undefined : describedBy} onChange={event => onToggle(event.currentTarget.checked)} />
						<span className="check-text">Let phones connect</span>
					</label>
					<span className="field-hint">Paired computers connect this way too.</span>
					<Addresses id={addressesId} status={status} />
					{status.running && status.secureProblem !== null && <span className="field-hint">{status.secureProblem}</span>}
					<Problems bridgeProblemId={bridgeProblemId} status={status} problem={problem} unlock={unlock} />
				</div>
			</SettingsRows>
		</SettingsGroup>
	);
}

/** Each trigger's field in the status and its label, in the order Settings lists them. */
const NOTIFY_ROWS: readonly { trigger: PhoneTrigger; field: "notify" | "notifyDone" | "notifyBell"; label: string }[] = [
	{ trigger: "needs-you", field: "notify", label: "Notify phones when an agent needs you" },
	{ trigger: "done", field: "notifyDone", label: "Notify phones when an agent finishes" },
	{ trigger: "bell", field: "notifyBell", label: "Notify phones when a terminal rings its bell" },
];

/** One switch that needs Let phones connect, with its hint when it has one. */
function PhoneSwitch({ label, hint, checked, enabled, onChange }: { label: string; hint?: string; checked: boolean; enabled: boolean; onChange: (checked: boolean) => void }) {
	const hintId = useId();
	return (
		<div className="field">
			<label className="check">
				<input type="checkbox" role="switch" checked={checked} disabled={!enabled} aria-describedby={hint === undefined ? undefined : hintId} onChange={event => onChange(event.currentTarget.checked)} />
				<span className="check-text">{label}</span>
			</label>
			{hint !== undefined && <span id={hintId} className="field-hint">{hint}</span>}
		</div>
	);
}

/** Phone notifications: a switch per trigger, and what a phone does to turn its own notifications on. */
function NotifyGroup({ status, onNotify }: Pick<PhoneSectionViewProps, "status" | "onNotify">) {
	return (
		<SettingsGroup title={PHONE_GROUPS.notifications} description="These need Let phones connect. A phone turns notifications on in its own Timber page, opened from the HTTPS address and added to the home screen. A paired computer that turns them on gets them too.">
			<SettingsRows>
				{NOTIFY_ROWS.map(row => <PhoneSwitch key={row.trigger} label={row.label} checked={status[row.field]} enabled={status.enabled} onChange={checked => onNotify(row.trigger, checked)} />)}
			</SettingsRows>
		</SettingsGroup>
	);
}

/** Each permission's label and what it lets a paired phone do, in the order Settings lists them. */
const PERMISSION_ROWS: readonly { permission: PhonePermission; label: string; copy: string }[] = [
	{ permission: "conflicts", label: "Let phones resolve merge conflicts", copy: "A paired phone or computer can keep one side of a conflicted file, then continue or abort the merge or rebase." },
	{ permission: "edit", label: "Let phones edit files", copy: "A paired phone or computer can change and save any text file of a listed worktree, ignored files such as .env included, but not Git's own files under .git." },
	{ permission: "repositories", label: "Allow adding and removing repositories from phones and computers", copy: "A paired phone or computer can browse the names of folders in your home folder, hidden ones left out, add a repository it finds there, and remove one from the list. It can open terminals in a repository it adds, so turn this off unless you trust every paired phone and computer." },
	{ permission: "issues", label: "Allow making and changing issues from phones and computers", copy: "A paired phone or computer can make an issue, comment on one, and assign one, in the repository's tracker and as you. Each shows its command first. Moving an issue needs no permission." },
	{ permission: "removal", label: "Allow Done, Discard, and removing containers from phones and computers", copy: "A paired phone or computer can remove a worktree with Done, which deletes its folder, its local branch, and its uncommitted changes and ends its sessions, throw changed files away with Discard, and remove stopped Docker containers, keeping their volumes. Each shows its command first." },
];

/** What phones may do once it is allowed here: a switch per permission. */
function PermissionsGroup({ status, onPermission }: Pick<PhoneSectionViewProps, "status" | "onPermission">) {
	return (
		<SettingsGroup title={PHONE_GROUPS.permissions} description="These need Let phones connect, and apply to paired computers too. Each is on until you turn it off.">
			<SettingsRows>
				{PERMISSION_ROWS.map(row => <PhoneSwitch key={row.permission} label={row.label} hint={row.copy} checked={status.permissions[row.permission]} enabled={status.enabled} onChange={checked => onPermission(row.permission, checked)} />)}
			</SettingsRows>
		</SettingsGroup>
	);
}

/** How each kind of device is connected and listed. */
const DEVICE_GROUPS: Record<DeviceKind, { connect: string; steps: string; paired: string; none: string }> = {
	phone: { connect: PHONE_GROUPS.pair, steps: "Steps for an iPhone or an Android phone, on the same Wi-Fi. No code to type.", paired: PHONE_GROUPS.paired, none: "No phones paired yet." },
	computer: { connect: PHONE_GROUPS.computer, steps: "A link to open in a browser on another computer, on the same Wi-Fi.", paired: PHONE_GROUPS.computers, none: "No computers paired yet." },
};

/** The one button that connects a phone or a computer: it turns the connection on, so it works while that is off. */
function ConnectGroup({ device, onConnect }: Pick<PhoneSectionViewProps, "onConnect"> & { device: DeviceKind }) {
	const { connect, steps } = DEVICE_GROUPS[device];
	return (
		<SettingsGroup title={connect} description={steps}>
			<SettingsRows>
				<div className="button-row">
					<button type="button" className="button primary" onClick={() => onConnect(device)}>{connect}</button>
				</div>
			</SettingsRows>
		</SettingsGroup>
	);
}

/** One paired phone or computer in a card: its name and buttons, then whether it is connected. */
function PhoneCard({ phone, now, onRevoke, onTest }: Pick<PhoneSectionViewProps, "now" | "onRevoke" | "onTest"> & { phone: PairedPhone }) {
	return (
		<SettingsCard
			fields={(
				<div className="phone-card-line">
					<h5 className="settings-card-title">{phone.name}</h5>
					<div className="button-row">
						{phone.push && <button type="button" className="button quiet" aria-label={`Send test to ${phone.name}`} onClick={() => onTest(phone.id)}>Send test</button>}
						<button type="button" className="button danger" aria-label={`Revoke ${phone.name}`} onClick={() => onRevoke(phone.id)}>Revoke</button>
					</div>
				</div>
			)}
			status={<p className="field-hint">{`${describePhoneState(phone, now)}${phone.push ? " · Notifications on" : ""}`}</p>}
		/>
	);
}

/** The paired devices of one kind, and what the last action on one of them did. */
function PairedDevices({ device, phones, now, note, onRevoke, onTest }: Pick<PhoneSectionViewProps, "phones" | "now" | "note" | "onRevoke" | "onTest"> & { device: DeviceKind }) {
	const { paired, none } = DEVICE_GROUPS[device];
	const shown = phones.filter(phone => phone.kind === device);
	return (
		<SettingsGroup title={paired}>
			{shown.length === 0
				? <p className="settings-group-text">{none}</p>
				: (
					<ul className="settings-cards" aria-label={paired}>
						{shown.map(phone => <PhoneCard key={phone.id} phone={phone} now={now} onRevoke={onRevoke} onTest={onTest} />)}
					</ul>
				)}
			{note != null && note.device === device && <p className="settings-group-text" role="status">{note.text}</p>}
		</SettingsGroup>
	);
}

/** The problem reports phones sent (issue 1188): each says who and when, what went wrong, and gives its file's path for an agent. */
function ProblemReports({ reports, onCopyPath }: Pick<PhoneSectionViewProps, "reports" | "onCopyPath">) {
	return (
		<SettingsGroup title={PHONE_GROUPS.reports} description="Sent with Report a problem on a phone: what its page saw, as a file an agent can read.">
			{reports.length === 0
				? <p className="settings-group-text">No reports yet.</p>
				: (
					<ul className="settings-cards" aria-label={PHONE_GROUPS.reports}>
						{reports.map(report => <ReportCard key={report.id} report={report} onCopyPath={onCopyPath} />)}
					</ul>
				)}
		</SettingsGroup>
	);
}

/** One report: its line, then who sent it and when, and its path with Copy path. */
function ReportCard({ report, onCopyPath }: { report: SavedPhoneReport; onCopyPath: (path: string) => void }) {
	const line = report.note === "" ? "No description" : report.note;
	const when = new Date(report.at).toLocaleString();
	return (
		<SettingsCard
			fields={(
				<div className="phone-card-line">
					<h5 className="settings-card-title">{line}</h5>
					<div className="button-row">
						<button type="button" className="button quiet" aria-label={`Copy path of the report from ${report.phone}, ${when}`} onClick={() => onCopyPath(report.path)}>Copy path</button>
					</div>
				</div>
			)}
			status={(
				<div className="phone-lines">
					<p className="field-hint">{`${report.phone} · ${when}${report.screenshot ? " · Screenshot" : ""}`}</p>
					<p className="field-hint mono">{report.path}</p>
				</div>
			)}
		/>
	);
}

/** Settings, Phone as drawn from its data, so it can be tested without a window. Nothing here is saved with a Save: each action takes effect at once. */
export function PhoneSectionView({ status, onConnect, phones, reports, onCopyPath, now, problem, unlock, note = null, onToggle, onRevoke, onNotify, onPermission, onTest }: PhoneSectionViewProps) {
	return (
		<SettingsPage title="Phone" description="Watch and control worktrees, sessions, and agents from your phone or another computer on the same Wi-Fi, or anywhere through Tailscale.">
			<ConnectionGroup status={status} problem={problem} unlock={unlock} onToggle={onToggle} />
			<ConnectGroup device="phone" onConnect={onConnect} />
			<PairedDevices device="phone" phones={phones} now={now} note={note} onRevoke={onRevoke} onTest={onTest} />
			<ConnectGroup device="computer" onConnect={onConnect} />
			<PairedDevices device="computer" phones={phones} now={now} note={note} onRevoke={onRevoke} onTest={onTest} />
			<ProblemReports reports={reports} onCopyPath={onCopyPath} />
			<NotifyGroup status={status} onNotify={onNotify} />
			<PermissionsGroup status={status} onPermission={onPermission} />
		</SettingsPage>
	);
}

const NO_STATUS: PhoneBridgeStatus = { enabled: false, running: false, address: null, problem: null, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, removal: false } };

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

type AppStore = ReturnType<typeof useStore>;

/** The bridge's status and the paired phones, read once and then kept as the main process says they change. */
function usePhoneData(store: AppStore, alive: React.RefObject<boolean>) {
	const [status, setStatus] = useState<PhoneBridgeStatus>(NO_STATUS);
	const [phones, setPhones] = useState<PairedPhone[]>([]);

	useEffect(() => {
		alive.current = true;
		void (async () => {
			const [nextStatus, nextPhones] = await Promise.all([store.phoneBridgeStatus(), store.listPhones()]);
			if (!alive.current) return;
			setStatus(nextStatus);
			setPhones(nextPhones);
		})();
		const stop = store.onPhonesChanged(setPhones);
		const stopStatus = store.onPhoneStatusChanged(setStatus);
		return () => {
			alive.current = false;
			stop();
			stopStatus();
		};
	}, [store, alive]);

	return { status, setStatus, phones, setPhones };
}

/** The saved reports, read once and then kept as the main process says they change. */
function usePhoneReports(store: AppStore) {
	const [reports, setReports] = useState<SavedPhoneReport[]>([]);
	useEffect(() => {
		let shown = true;
		void store.listPhoneReports().then(next => void (shown && setReports(next)));
		const stop = store.onPhoneReportsChanged(setReports);
		return () => {
			shown = false;
			stop();
		};
	}, [store]);
	return reports;
}

/** What each button in the section does, and what it says afterwards. Each takes effect at once. */
function usePhoneActions(store: AppStore, data: ReturnType<typeof usePhoneData>, alive: React.RefObject<boolean>, setProblem: (problem: string | null) => void) {
	const { status, setStatus, phones, setPhones } = data;
	const [note, setNote] = useState<{ device: DeviceKind; text: string } | null>(null);

	/** Run an action: clear what the last one said, and say a failure in the section unless the section is gone. */
	const act = (failed: string, run: () => Promise<void>) => {
		setProblem(null);
		setNote(null);
		void run().catch(error => void (alive.current && setProblem(`${failed}: ${messageOf(error)}`)));
	};

	/** Show a status at once, and put the earlier one back, with the reason, when the main process refuses. */
	const change = (failed: string, shown: PhoneBridgeStatus, ask: () => Promise<PhoneBridgeStatus>) =>
		act(failed, async () => {
			setStatus(shown);
			try {
				const next = await ask();
				if (alive.current) setStatus(next);
			} catch (error) {
				setStatus(status);
				throw error;
			}
		});

	return {
		note,
		onToggle: (enabled: boolean) => change("Could not change the phone bridge", { ...status, enabled }, () => store.setPhoneBridge({ enabled })),
		onNotify: (trigger: PhoneTrigger, enabled: boolean) => {
			const field = NOTIFY_ROWS.find(row => row.trigger === trigger)!.field;
			return change("Could not change phone notifications", { ...status, [field]: enabled }, () => store.setPhoneNotify({ trigger, enabled }));
		},
		onPermission: (permission: PhonePermission, enabled: boolean) =>
			change("Could not change what phones may do", { ...status, permissions: { ...status.permissions, [permission]: enabled } }, () => store.setPhonePermission({ permission, enabled })),
		onTest: (id: string) =>
			act("Could not send the test", async () => {
				await store.testPhoneNotify({ id });
				const sent = phones.find(phone => phone.id === id);
				if (alive.current) setNote({ device: sent?.kind ?? "phone", text: `Test notification sent to ${sent?.name ?? "the phone"}.` });
			}),
		onRevoke: (id: string) =>
			act("Could not revoke it", async () => {
				const left = await store.revokePhone({ id });
				if (alive.current) setPhones(left);
			}),
	};
}

/**
 * Settings, Phone: whether phones may connect, and Connect and the paired
 * ones for phones and for computers. Each action goes through the store at once and an error is
 * shown in Connection.
 */
export function PhoneSection() {
	const store = useStore();
	const [now, setNow] = useState(() => Date.now());
	const [problem, setProblem] = useState<string | null>(null);
	const alive = useRef(true);
	const data = usePhoneData(store, alive);
	const reports = usePhoneReports(store);
	const actions = usePhoneActions(store, data, alive, setProblem);

	// "last seen" ages while the section stays open.
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);

	return (
		<PhoneSectionView
			status={data.status}
			onConnect={device => store.openDialog({ kind: "connect-phone", device, back: "settings" })}
			phones={data.phones}
			reports={reports}
			onCopyPath={path => void store.copyText(path)}
			now={now}
			problem={problem}
			unlock={<UnlockKeysFor part="phone" problem={data.status.problem} />}
			note={actions.note}
			onToggle={actions.onToggle}
			onNotify={actions.onNotify}
			onPermission={actions.onPermission}
			onTest={actions.onTest}
			onRevoke={actions.onRevoke}
		/>
	);
}
