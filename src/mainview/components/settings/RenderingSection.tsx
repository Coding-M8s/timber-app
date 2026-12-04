import { useId, useState } from "react";
import { DMABUF_CHOICES, type DmabufChoice } from "../../../shared/rendering";
import { DMABUF_CHOICE_LABELS, RENDERER_GROUP_TEXT, RENDERING_SECTION_DESCRIPTION, describeRendering, restartChangesRendering } from "../../rendering-format";
import { useAppState } from "../../store/react";
import { SettingsGroup, SettingsRows, SettingsSection, useSectionSave } from "./SettingsSection";

/**
 * How WebKitGTK draws the window on Linux, in one group, Renderer: the
 * DMA-BUF renderer's choice, and under it what this run uses and why. Read
 * once at start, so a saved change waits for the next start.
 */
export function RenderingSection() {
	const { preferences, rendering } = useAppState();
	const saved = preferences.dmabuf;
	// Null follows what is saved, so a choice is only ever what the person picked.
	const [chosen, setChosen] = useState<DmabufChoice | null>(null);
	const choice = chosen ?? saved;
	const { save, run, reset } = useSectionSave();
	const hintId = useId();

	const choose = (next: DmabufChoice) => {
		setChosen(next);
		reset();
	};
	const onSave = async () => {
		if (await run({ dmabuf: choice })) setChosen(null);
	};

	return (
		<SettingsSection
			title="Rendering"
			description={RENDERING_SECTION_DESCRIPTION}
			save={save}
			canSave={choice !== saved}
			onSave={() => void onSave()}
			offerRestart={rendering === null || restartChangesRendering(rendering)}
		>
			<SettingsGroup title="Renderer" description={RENDERER_GROUP_TEXT}>
				<SettingsRows>
					{/* The status goes under the choices, not beside them: the fieldset sets its choices in a row. */}
					<div className="field">
						<fieldset className="settings-choice" aria-describedby={hintId}>
							<legend className="field-label">DMA-BUF renderer</legend>
							{DMABUF_CHOICES.map(option => (
								<label key={option} className="check">
									<input type="radio" name="dmabuf" value={option} checked={choice === option} onChange={() => choose(option)} />
									<span className="check-text">{DMABUF_CHOICE_LABELS[option]}</span>
								</label>
							))}
						</fieldset>
						<span id={hintId} className="field-hint">{describeRendering(rendering, saved)}</span>
					</div>
				</SettingsRows>
			</SettingsGroup>
		</SettingsSection>
	);
}
