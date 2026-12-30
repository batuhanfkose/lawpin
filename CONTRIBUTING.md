# Contributing

Use Node.js 24 or 26 LTS. Before opening a PR, run:

```sh
npm ci
npm run format
npm run lint
npm run typecheck
npm test
npm run test:coverage
npm run build
npm run build:site
```

Unit tests must not use the network. Keep synthetic text distinct from recorded e-Gov responses and include attribution with new recordings. Rebuild and commit `dist/action.cjs` when the Action changes. The live smoke workflow is manually triggered; it does not affect the normal offline test workflow. Mention substantive AI assistance in `docs/ai-collaboration.md`. Use the security policy for private disclosures.
