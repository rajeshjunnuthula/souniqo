# Contributing to SOUNIQO

Thank you for helping. Bug reports, ideas and code are all welcome.

## Before you start

- **A bug:** open an issue with what you did, what you expected and what happened.
- **A small fix:** just send a pull request.
- **Something bigger:** open an issue first, so nobody builds something that does not fit. The design and the reasons behind it are in [docs/architecture/architectureBlueprint.md](docs/architecture/architectureBlueprint.md).
- **A security problem:** do not open an issue. See [SECURITY.md](SECURITY.md).

## Set up

Follow the [quick start](README.md#quick-start). You do not need any API key: music works without one, and without a Gemini key an AI search is a normal search.

## Make a change

1. Fork the repository and create a branch from `main`.
2. Make the change, with tests for any new behaviour.
3. Run the same checks we do (Docker must be running for the last two):

   ```bash
   pnpm format
   pnpm build
   pnpm lint
   pnpm typecheck
   pnpm test
   pnpm test:integration
   pnpm test:e2e
   ```

4. Open a pull request that says what changed and why. Add a screenshot if the page looks different. GitHub runs the same checks on it, and they must be green before it is merged.

The tests use their own `souniqotest` database and a fake music service, so they never touch your development data or the internet.

## House rules

The README has the details: [code standards](README.md#code-standards-typescript), [naming](README.md#naming) and [styling](README.md#ui-components-and-styling-appsweb). The short version:

- camelCase for files, variables and functions.
- No `any`, no `!`, no `as` in source code. Never loosen a lint or type rule to make code pass.
- Styles go in the two CSS files with our design tokens, not in Tailwind classes.
- Never commit a `.env` file or a real key.
- Do not add album covers, songs or other people's work to the repository.

## License

By contributing, you agree that your work is released under the [MIT License](LICENSE).
