# The sidebar's Agents view (issue 1656)

Not tried on Windows. It should work: it is window code with no platform
condition of its own.

- **Try:** Switch the sidebar to Agents with real agents running and asleep.
  Open each from the list, start an orchestrator from its card, restart the
  app and see Agents still chosen. Look at the Orchestration row beside
  Issues at the narrowest sidebar. Agents typed into a terminal are listed
  only where they are recognized (issue 1592).
- **Start at:** `src/mainview/sidebar-agents-format.ts`,
  `src/mainview/components/SidebarAgents.tsx`
- **Tests that skip Windows:** `tests/sidebar-agents-browser.test.ts`
