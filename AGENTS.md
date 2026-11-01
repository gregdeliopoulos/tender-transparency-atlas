<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Compute experimental indicator scores in the pure `src/lib/indicator-score.ts` module from complete Analysis results and a submitted selection snapshot; this keeps methodology testable without new queries or inconsistent live filters.
- A remixed project starts from an empty migration set and its own empty database: never copy migration files or journal entries from the source project, and keep `drizzle.config.ts` free of credentials because the migration tooling supplies the connection at apply time.
