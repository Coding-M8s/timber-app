import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { COMPUTER_NAME_LENGTH, type ComputerList, type SavedComputer } from "../../../shared/computers";
import { messageOf } from "../../../shared/error-message";
import { ADD_STEPS, COMPUTERS_DESCRIPTION, COMPUTERS_GROUPS, COMPUTERS_LINKS_LABEL, LINK_LABEL, NAME_HINT, NAME_LABEL, NO_COMPUTERS, REMOVE_NOTE, type ReachShown, describeAddresses, describeReach } from "../../computers-format";
import { useStore } from "../../store/react";
import { SettingsLinks } from "./SettingsLinks";
import { SettingsCard, SettingsGroup, SettingsPage, SettingsRows } from "./SettingsSection";
import { UnlockKeysFor } from "./UnlockKeys";

export interface ComputersSectionViewProps {
	/** Null until the list was read. */
	list: ComputerList | null;
	/** What the last check of each computer said, by its id. */
	reach: Readonly<Record<string, ReachShown>>;
	/** What went wrong with the last action, in plain words, or null. */
	problem: string | null;
	/** Shown under the list's own problem: the button that unlocks the keys, when they are why. */
	unlock?: ReactNode;
	/** Whether a computer is being added. */
	adding: boolean;
	/** Add by this link. Resolves to whether it was added, so what was typed stays when not. */
	onAdd: (link: string, name: string) => Promise<boolean>;
	onRename: (id: string, name: string) => void;
	onRemove: (id: string) => void;
	onCheck: (id: string) => void;
}

/** The link of the other computer's dialog, and an optional name for it. */
function AddComputer({ adding, onAdd }: Pick<ComputersSectionViewProps, "adding" | "onAdd">) {
	const [link, setLink] = useState("");
	const [name, setName] = useState("");
	const linkId = useId();
	const nameId = useId();
	const hintId = useId();
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		if (!await onAdd(link, name)) return;
		// The link holds a one-time token, so it does not stay on the screen.
		setLink("");
		setName("");
	};
	return (
		<SettingsGroup title={COMPUTERS_GROUPS.add} description={ADD_STEPS}>
			<form onSubmit={event => void submit(event)}>
				<SettingsRows>
					<div className="field">
						<label className="field-label" htmlFor={linkId}>{LINK_LABEL}</label>
						<input id={linkId} className="field-input mono" value={link} autoComplete="off" spellCheck={false} onChange={event => setLink(event.target.value)} />
					</div>
					<div className="field">
						<label className="field-label" htmlFor={nameId}>{NAME_LABEL}</label>
						<input id={nameId} className="field-input" value={name} maxLength={COMPUTER_NAME_LENGTH} autoComplete="off" spellCheck={false} aria-describedby={hintId} onChange={event => setName(event.target.value)} />
						<span id={hintId} className="field-hint">{NAME_HINT}</span>
					</div>
					<div className="button-row">
						<button type="submit" className="button primary" disabled={adding || link.trim() === ""}>{adding ? "Adding" : "Add"}</button>
					</div>
				</SettingsRows>
			</form>
		</SettingsGroup>
	);
}

/** A computer's name as a field, with Save and Cancel. */
function RenameComputer({ name, onSave, onCancel }: { name: string; onSave: (name: string) => void; onCancel: () => void }) {
	const [typed, setTyped] = useState(name);
	const field = useRef<HTMLInputElement>(null);
	useEffect(() => field.current?.select(), []);
	return (
		<form
			className="phone-card-line"
			onSubmit={event => {
				event.preventDefault();
				onSave(typed);
			}}
		>
			<input ref={field} className="field-input" aria-label={`Name of ${name}`} value={typed} maxLength={COMPUTER_NAME_LENGTH} autoComplete="off" spellCheck={false} onChange={event => setTyped(event.target.value)} />
			<div className="button-row">
				<button type="submit" className="button" disabled={typed.trim() === ""}>Save</button>
				<button type="button" className="button quiet" onClick={onCancel}>Cancel</button>
			</div>
		</form>
	);
}

/** One of my computers in a card: its name and buttons, then its addresses and whether it can be reached. */
function ComputerCard({ computer, reach, onRename, onRemove, onCheck }: Pick<ComputersSectionViewProps, "onRename" | "onRemove" | "onCheck"> & { computer: SavedComputer; reach: ReachShown | undefined }) {
	const [renaming, setRenaming] = useState(false);
	const rename = useRef<HTMLButtonElement>(null);
	const renamed = useRef(false);
	// Save and Cancel take the field away with the keyboard in it, so Rename gets it back.
	useEffect(() => {
		if (renaming) renamed.current = true;
		else if (renamed.current) rename.current?.focus();
	}, [renaming]);
	const { id, name } = computer;
	return (
		<SettingsCard
			fields={renaming
				? (
					<RenameComputer
						name={name}
						onSave={typed => {
							setRenaming(false);
							onRename(id, typed);
						}}
						onCancel={() => setRenaming(false)}
					/>
				)
				: (
					<div className="phone-card-line">
						<h5 className="settings-card-title">{name}</h5>
						<div className="button-row">
							<button type="button" className="button quiet" aria-label={`Check ${name} again`} disabled={reach?.state === "checking"} onClick={() => onCheck(id)}>Check again</button>
							<button ref={rename} type="button" className="button quiet" aria-label={`Rename ${name}`} onClick={() => setRenaming(true)}>Rename</button>
							<button type="button" className="button danger" aria-label={`Remove ${name}`} onClick={() => onRemove(id)}>Remove</button>
						</div>
					</div>
				)}
			status={(
				<div className="phone-lines">
					<p className="field-hint mono">{describeAddresses(computer)}</p>
					{reach !== undefined && <p className="field-hint" role="status">{describeReach(reach)}</p>}
				</div>
			)}
		/>
	);
}

/** Settings, Computers as drawn from its data, so it can be tested without a window. Each action takes effect at once. */
export function ComputersSectionView({ list, reach, problem, unlock, adding, onAdd, onRename, onRemove, onCheck }: ComputersSectionViewProps) {
	const computers = list?.computers ?? [];
	return (
		<SettingsPage title="Computers" description={COMPUTERS_DESCRIPTION} related={<SettingsLinks label={COMPUTERS_LINKS_LABEL} sections={["phone"]} />}>
			{problem !== null && <p className="field-error" role="alert">{problem}</p>}
			{list?.problem != null && <p className="field-error">{list.problem}</p>}
			{unlock}
			<AddComputer adding={adding} onAdd={onAdd} />
			<SettingsGroup title={COMPUTERS_GROUPS.list} description={REMOVE_NOTE}>
				{list !== null && computers.length === 0 && list.problem === null && <p className="settings-group-text">{NO_COMPUTERS}</p>}
				{computers.length > 0 && (
					<ul className="settings-cards" aria-label={COMPUTERS_GROUPS.list}>
						{computers.map(computer => <ComputerCard key={computer.id} computer={computer} reach={reach[computer.id]} onRename={onRename} onRemove={onRemove} onCheck={onCheck} />)}
					</ul>
				)}
			</SettingsGroup>
		</SettingsPage>
	);
}

type AppStore = ReturnType<typeof useStore>;

/** The list and what each computer's last check said. */
function useComputers(store: AppStore) {
	const [list, setList] = useState<ComputerList | null>(null);
	const [reach, setReach] = useState<Record<string, ReachShown>>({});

	const check = (id: string) => {
		setReach(before => ({ ...before, [id]: { state: "checking" } }));
		void store.checkComputer({ id })
			.catch((error: unknown): ReachShown => ({ state: "failed", message: messageOf(error) }))
			.then(answer => setReach(before => ({ ...before, [id]: answer })));
	};

	const read = async () => {
		const next = await store.listComputers();
		setList(next);
		for (const computer of next.computers) check(computer.id);
	};

	return { list, setList, reach, check, read };
}

/**
 * Settings, Computers: my computers, added by the link of each one's Connect a computer dialog. Every section of
 * Settings stays mounted, so the list is read, and each computer asked, only when this one comes into view.
 */
export function ComputersSection() {
	const store = useStore();
	const { list, setList, reach, check, read } = useComputers(store);
	const [problem, setProblem] = useState<string | null>(null);
	const [adding, setAdding] = useState(false);
	const place = useRef<HTMLDivElement>(null);
	const latest = useRef(read);
	latest.current = read;

	useEffect(() => {
		let shown = false;
		const seen = new IntersectionObserver(entries => {
			const now = entries.some(entry => entry.isIntersecting);
			if (now && !shown) void latest.current();
			shown = now;
		});
		if (place.current) seen.observe(place.current);
		return () => seen.disconnect();
	}, []);

	/** Run a change, show the list it answers, and say a failure. Answers the list, or null when it failed. */
	const act = async (run: () => Promise<ComputerList>): Promise<ComputerList | null> => {
		setProblem(null);
		try {
			const next = await run();
			setList(next);
			return next;
		} catch (error) {
			setProblem(messageOf(error));
			return null;
		}
	};

	return (
		<div ref={place}>
			<ComputersSectionView
				list={list}
				reach={reach}
				problem={problem}
				unlock={<UnlockKeysFor part="computers" problem={list?.problem ?? null} onUnlocked={() => void read()} />}
				adding={adding}
				onAdd={async (link, name) => {
					setAdding(true);
					const next = await act(() => store.addComputer({ link, name }));
					setAdding(false);
					for (const computer of next?.computers ?? []) check(computer.id);
					return next !== null;
				}}
				onRename={(id, name) => void act(() => store.renameComputer({ id, name }))}
				onRemove={id => void act(() => store.removeComputer({ id }))}
				onCheck={check}
			/>
		</div>
	);
}
