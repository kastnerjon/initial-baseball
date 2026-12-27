# Web visual system

## Creator report
My Creations links to a dedicated creator-only page at /account/creations/[puzzleId]. Creator preview uses the same link. Fetch the roster only after verified access. Share only the friend URL. Plays are eligible finishes and AVG PTS uses their points. Use #306047 headers with white labels, alternating paper and #e7efe5 rows, no grid lines and 12px outer corners on these tables and Discover. Keep wide Discover tables scrollable.

## Synced creation library refinement
Image-free account library tabs show saved unlisted lineups and private account drafts with title search, date, selected player count, Resume/Discard, and New lineup. Keep 44px controls, clear autosave/pending/conflict/retry feedback and explicit discard confirmation. Guest drafting remains browser-local before sign-in; never label unsaved/offline state as saved to account.

## December 23 — compact account and creation library candidate
Use one lightly outlined cream profile card with a forest name, private verified email, sage avatar and compact Edit name affordance; expand only on demand or required onboarding. No account Anonymous toggle. Three menu actions: My Results & Stats, My Creations, Sign out. My Creations uses the same serif masthead, bounded title search, Saved lineups/Drafts selector, image-free compact rows and existing friend-link/attribution actions. Saved lineups are unlisted. Current draft is tab-local. Verify 44px controls, narrow wrapping, keyboard focus and private data hidden during verification.

## Account-linked results (draft #836)

Keep My Results on the existing light-header scorebook surface. Add My Stats above account-owned scorecards with compact sage tiles and forest text, no separate mode-specific history. Show score as earned / maximum and score percentage for variable lineup lengths; aggregate score percentage is total earned / total possible, not mean raw points. Preserve expandable at-bat tables, 44px native controls and separate device-only legacy history; never display private account IDs or result keys. Account data available only under verified configured origin/session. Test narrow/desktop and signed-in/out/account-switch states before release.


The scorebook presentation uses the page canvas, forest text and actions, and sage gameplay surfaces already defined in the web stylesheet. Keep the approved Daily layout and behavior when sharing these patterns with Custom.

| Surface | Source and variants | Verification |
| --- | --- | --- |
| Daily gameplay | `daily-refined-gameplay.css` owns the title band and active/completed tiles. The initials stay on the cream gameplay field. | Compare masked, partial, full and resolved at-bats, then completion at mobile and desktop widths. |
| Completed scorebook | `CompletedBoxScore` via `DailyNineYourNine`. Daily and Custom share the display path. | Compare both consumers, including overflow and result privacy. |
| Discover and My Results | Discover has its own scrolling results table. My Results retains a light header. Compact leaderboards are ranked lists. | Inspect each variant before propagating a table-family change. |
| Custom builder | Reuse the full-width sage Daily masthead and centered serif title, followed by a centered short subtitle. Use unnumbered Choose players, Choose hints and Name your lineup headings; keep compact spacing within each section and 40px between major groups, 13px below Save & share. Search in the first empty batting-order row or directly in the row being replaced; do not show a standalone search. Use compact lightly outlined scorecard rows with soft number badges and inline career years (wrap if needed), a narrow sage count selector with a nearby Players label and four borderless stacked sage hint rows at every width, with visible Hint 1–4 labels, subtle separator and native dropdown. Omit section number badges and progress count; retain accessible list/group names. Public creator CSS owns the roster picker, touch targets and hint controls. The right-side ellipsis is the sole drag/action control: tap for the existing tray (including Move to), drag beyond a small threshold or use arrow keys to reorder. The main row remains scrollable and tappable for replacement. The legacy editor is a separate variant. | Check 44px interactive targets, readable inputs and visible keyboard focus. See the rendered audit in [#815](https://github.com/kastnerjon/initial-baseball/issues/815). |

Custom gameplay and available account routes reuse the normal green player navigation. Custom play shows the lineup title and optional creator attribution, not its private publication status. The account hub links to My Creations and honestly device-local My Results until synchronized history ships; when account auth is unavailable or the document origin differs from the configured account origin, the legacy device-local results destination remains accessible. Static server markup retains that safe fallback until the browser origin is known; do not make the root layout dynamic or change server-side account admission for navigation. Preserve unlisted URL no-referrer/noindex metadata and keep admin/callback routes outside player navigation.

Account and My Creations use the same cream canvas, centered sage/serif masthead, forest primary actions and compact outlined lineup cards with dates and paired friend-link controls. Keep native authentication form semantics, creation pagination, creator credit, and 44px controls. Verify signed-in/out and narrow/wide account layouts plus the existing privacy and account-switch scenarios.

`--surface-sage` is the existing `#e8ece1` gameplay surface. Keep the inherited `--refined-tile` override for gameplay consumers. Discover's distinct stripe stays with Discover. Keep spacing local until a second family needs the same value.

For each visual change, identify the actual routes and states that share the element. A change to a scorebook table header starts with the completed scorebook, Discover table and My Results variants. A global forest color change would also affect navigation and actions, so use a scoped surface rule for a table-only requirement. Inspect affected states on a narrow phone and desktop using the existing loopback browser fixtures. Track evidence and unresolved drift in [#815](https://github.com/kastnerjon/initial-baseball/issues/815).
