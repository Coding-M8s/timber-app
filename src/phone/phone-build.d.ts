/** The phone page's build id, set by vite.phone.config.ts. It says it in hello (see docs/phone.md). Here, not in types/, so tsconfig.desktop.json sees it too. */
declare const __PHONE_BUILD__: string;
/** Whether the page starts in the demo when nothing is paired: true on `bun run dev:phone`, false in a build. Set by vite.phone.config.ts. */
declare const __PHONE_DEMO__: boolean;
