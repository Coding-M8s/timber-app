import type { ElectrobunConfig } from "electrobun";

export default {
	app: {
		name: "timber-mic-probe",
		identifier: "spike.timber.mic-probe",
		version: "0.0.1",
	},
	build: {
		mainProcess: "bun",
		bun: {
			entrypoint: "src/bun/index.ts",
		},
		views: {
			mainview: {
				entrypoint: "src/mainview/index.ts",
			},
		},
		copy: {
			"src/mainview/index.html": "views/mainview/index.html",
		},
		mac: {
			entitlements: { "com.apple.security.device.microphone": "Spike: record a clip", "com.apple.security.device.audio-input": "Spike: record a clip" },
			bundleCEF: false,
		},
		linux: {
			bundleCEF: false,
		},
		win: {
			...(process.env.PROBE_GRANT ? { autoGrantPermissions: ["microphone"] } : {}),
			bundleCEF: false,
		},
	},
} satisfies ElectrobunConfig;
