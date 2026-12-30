# Architecture

```text
lawpin.yaml + source files → scanner → references / locations
                                      ↓
lawpin.lock.json ← pin ← e-Gov revisions and selected article
                                      ↓
canonical lines → SHA-256 → comparator → terminal / JSON / Markdown
                                              ↳ Action summary / opted-in issues
```

The application pipeline injects fetch, the clock and output. The e-Gov adapter serializes requests, caches per run, retries transient failures and bounds the response. The scanner validates the include patterns and keeps file paths relative to the project. Lock output is sorted and atomically replaced; storing the canonical text gives a reviewable diff without fetching a historic baseline on each check. `UNKNOWN` has higher exit priority than a confirmed difference, and does not imply a clean result.

The Action calls the same application pipeline, with repository writes disabled by default. The demo statically renders recorded data and reuses the canonicalizer/diff during its build; the browser makes no API requests. Use the user's installed system fonts, including Japanese fallback fonts where available. No font files are needed or downloaded by the demo.

Dependencies: YAML parses configuration. TypeScript enforces strict types; Vitest and its V8 provider run deterministic tests and coverage. ESLint/Prettier check source and formatting; esbuild produces standalone CLI/Action bundles and Vite builds the static site. The Python benchmark uses only its standard library and runs the TypeScript comparator under Node.js.
