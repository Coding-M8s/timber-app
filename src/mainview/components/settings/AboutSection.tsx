import type { ReactNode } from "react";
import { ABOUT_DESCRIPTION, ABOUT_LICENSES, ABOUT_LICENSES_TEXT, type AboutRow, aboutRows } from "../../about-format";
import logoUrl from "../../assets/logo.png";
import { useAppState } from "../../store/react";
import { UNINSTALL_SUMMARY } from "../../uninstall-format";
import { UninstallPanel } from "./UninstallPanel";
import { AppUpdatePanel } from "../AppUpdate";
import { SettingsCard, SettingsGroup, SettingsPage, SettingsRows } from "./SettingsSection";

/**
 * The About section as drawn from its data, so it can be tested without a
 * window: the groups Version, Updates, Licenses, and Uninstall, in that
 * order. `updates` shows under Updates, `uninstall` under Uninstall, and a
 * group with nothing given is left out.
 */
export function AboutSectionView({ rows, updates, uninstall }: { rows: readonly AboutRow[]; updates?: ReactNode; uninstall?: ReactNode }) {
	return (
		<SettingsPage title="About" description={ABOUT_DESCRIPTION}>
			<SettingsGroup title="Version">
				<SettingsRows>
					<div className="about-head">
						<img className="about-logo" src={logoUrl} alt="" width={48} height={48} />
						<dl className="about-rows">
							{rows.map(row => (
								<div key={row.label} className="about-row">
									<dt className="about-label">{row.label}</dt>
									<dd className="about-value">
										<span className={row.mono ? "mono" : undefined}>{row.value}</span>
										{row.note !== null && <span className="about-note mono">{row.note}</span>}
									</dd>
								</div>
							))}
						</dl>
					</div>
				</SettingsRows>
			</SettingsGroup>
			{updates !== undefined && (
				<SettingsGroup title="Updates">
					<SettingsRows>{updates}</SettingsRows>
				</SettingsGroup>
			)}
			<SettingsGroup title="Licenses" description={ABOUT_LICENSES_TEXT}>
				<ul className="settings-cards" aria-label="Licenses">
					{ABOUT_LICENSES.map(license => (
						<SettingsCard
							key={license.name}
							fields={
								<div className="about-license">
									<p className="about-license-name">{license.name}</p>
									<p className="about-text">{license.text}</p>
								</div>
							}
						/>
					))}
				</ul>
			</SettingsGroup>
			{uninstall !== undefined && (
				<SettingsGroup title="Uninstall" description={UNINSTALL_SUMMARY} className="danger-zone">
					<SettingsRows>{uninstall}</SettingsRows>
				</SettingsGroup>
			)}
		</SettingsPage>
	);
}

/** The app's version, the Timber in use, updating the app, the licenses of what the app bundles, and uninstalling. Nothing here is saved. */
export function AboutSection() {
	const state = useAppState();
	return <AboutSectionView rows={aboutRows(state.appVersion, state.timber, state.reviewUnsupported)} updates={<AppUpdatePanel />} uninstall={<UninstallPanel />} />;
}
