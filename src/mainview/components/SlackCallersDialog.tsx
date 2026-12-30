import { useEffect, useId, useRef, useState } from "react";
import type { BotList } from "../../shared/bots";
import type { SlackMembersResult } from "../../shared/slack";
import { SLACK_CALLERS_WORDS as WORDS, filterSlackPeople } from "../slack-format";
import { useAppState, useStore } from "../store/react";
import { useDialogDismiss, useShownModal } from "./dialog-dismiss";

/** The callers a bot's file lists now, as Timber read them. */
function listedCallers(list: BotList | null | undefined, bot: string): ReadonlySet<string> {
	const entry = list?.state === "listed" ? list.bots.find(each => each.name === bot) : undefined;
	return new Set(entry?.settings?.slack?.callers ?? []);
}

/** The workspace's people, found by a filter, each with a box; those listed already are checked and cannot be changed here. */
function PeoplePicker({ members, listed, chosen, onToggle }: { members: SlackMembersResult | null; listed: ReadonlySet<string>; chosen: ReadonlySet<string>; onToggle: (id: string, on: boolean) => void }) {
	const [filter, setFilter] = useState("");
	if (members === null) return <p className="dialog-note" role="status">{WORDS.reading}</p>;
	if (members.outcome === "failed") return <p className="dialog-note slack-connect-failure" role="alert">{members.message}</p>;
	const people = filterSlackPeople(members.people, filter);
	return (
		<>
			<label className="field slack-callers-filter">
				<span className="field-label">{WORDS.filter}</span>
				<input className="field-input" type="search" value={filter} spellCheck={false} autoComplete="off" autoFocus onChange={event => setFilter(event.target.value)} />
			</label>
			{people.length === 0 ? <p className="dialog-note">{WORDS.none}</p> : (
				<fieldset className="review-agents slack-callers-list">
					<legend className="field-label">People</legend>
					{people.map(person => {
						const already = listed.has(person.id);
						return (
							<label key={person.id} className="review-agent slack-caller" data-slack-member={person.id}>
								<input type="checkbox" checked={already || chosen.has(person.id)} disabled={already} onChange={event => onToggle(person.id, event.target.checked)} />
								<span className="review-agent-name">{person.name}</span>
								<span className="review-agent-state">{[person.realName, person.id, already ? WORDS.listed : null].filter(part => part !== null).join(" · ")}</span>
							</label>
						);
					})}
				</fieldset>
			)}
			{members.cut && <p className="dialog-note">{WORDS.cut}</p>}
			<p className="field-hint">{WORDS.bots}</p>
		</>
	);
}

/**
 * The Callers picker (issue 672): the people of a bot's Slack workspace,
 * read with the bot's own token on the machine that holds it, each with a
 * box; those listed already are checked and cannot be changed here. Add
 * callers writes the chosen member IDs into the bot file's `slack` block, for
 * the owner to commit. Other apps' bot IDs, and taking callers out, are
 * edits by hand in the file.
 */
export function SlackCallersDialog({ repository, bot }: { repository: string; bot: string }) {
	const store = useStore();
	const state = useAppState();
	const dialog = useRef<HTMLDialogElement>(null);
	const titleId = useId();
	const [members, setMembers] = useState<SlackMembersResult | null>(null);
	const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
	const [running, setRunning] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	useShownModal(dialog);
	const close = () => store.closeDialog();
	const dismiss = useDialogDismiss(() => {
		if (!running) close();
	}, { kind: "slack-callers", dialog, busy: running });
	useEffect(() => {
		// Only the answer for the mount that asked is shown.
		let asked = true;
		void store.readSlackMembers(repository, bot).then(read => {
			if (asked) setMembers(read);
		});
		return () => {
			asked = false;
		};
	}, [store, repository, bot]);

	const listed = listedCallers(state.bots[repository]?.list, bot);

	const add = () => {
		if (running || chosen.size === 0) return;
		setRunning(true);
		void store.addSlackCallers(repository, bot, [...chosen]).then(result => {
			setRunning(false);
			if (result.outcome === "failed") return setFailure(result.message);
			close();
			store.showToast(`${chosen.size === 1 ? "1 caller" : `${chosen.size} callers`} added to ${bot}'s file. Commit it to share them.`);
		});
	};

	const toggle = (id: string, on: boolean) => {
		setFailure(null);
		setChosen(now => {
			const next = new Set(now);
			if (on) next.add(id);
			else next.delete(id);
			return next;
		});
	};

	return (
		<dialog ref={dialog} className="dialog fit slack-callers-dialog" aria-labelledby={titleId} {...dismiss}>
			<form
				className="dialog-form"
				onSubmit={event => {
					event.preventDefault();
					add();
				}}
			>
				<header className="dialog-head">
					<h2 id={titleId} className="dialog-title">{WORDS.title(bot)}</h2>
				</header>
				<div className="dialog-body">
					<p className="dialog-note">{WORDS.intro(bot)}</p>
					<fieldset className="dialog-fields" disabled={running}>
						<PeoplePicker members={members} listed={listed} chosen={chosen} onToggle={toggle} />
					</fieldset>
				</div>
				{failure !== null && (
					<div className="dialog-status">
						<p className="dialog-note slack-connect-failure" role="alert">{failure}</p>
					</div>
				)}
				<footer className="dialog-foot">
					<div className="dialog-buttons">
						<button type="button" className="button quiet" disabled={running} onClick={close}>Cancel</button>
						<button type="submit" className="button primary" aria-disabled={chosen.size === 0 || running} title={chosen.size === 0 ? "Choose people to add." : undefined}>
							{running ? "Adding" : WORDS.submit}
						</button>
					</div>
				</footer>
			</form>
		</dialog>
	);
}
