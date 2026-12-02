# Agents: start here

This repo is SkyView: the one shared SkyView engine (`engine/`) plus the standalone SkyView360 app (`shell/`).
The Weather app (`benwintle73/throttle`, folders `weather/` and `weather-dev/`) loads the engine from this site.

- Rules and release steps: `CLAUDE.md` and `README.md` in this repo.
- Full handover for both apps (workflows, Supabase functions, data sources, Ben's preferences):
  https://github.com/benwintle73/throttle/blob/main/AGENTS.md
- Every SkyView change applies to both apps. Never copy SkyView code into the Weather repo.
