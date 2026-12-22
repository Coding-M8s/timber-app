/** What to do when the screen does not turn with the phone (issue 1159), on an iPhone's or iPad's Settings screen. */
export function TurnRow({ words }: { words: { title: string; note: string } }) {
	return (
		<section className="push-row" data-note="turning">
			<span className="push-title">{words.title}</span>
			<span className="push-note">{words.note}</span>
		</section>
	);
}
