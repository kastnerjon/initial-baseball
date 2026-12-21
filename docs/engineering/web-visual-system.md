# Web visual system

The scorebook presentation uses the page canvas, forest text and actions, and sage gameplay surfaces already defined in the web stylesheet. Keep the approved Daily layout and behavior when sharing these patterns with Custom.

| Surface | Source and variants | Verification |
| --- | --- | --- |
| Daily gameplay | `daily-refined-gameplay.css` owns the title band and active/completed tiles. The initials stay on the cream gameplay field. | Compare masked, partial, full and resolved at-bats, then completion at mobile and desktop widths. |
| Completed scorebook | `CompletedBoxScore` via `DailyNineYourNine`. Daily and Custom share the display path. | Compare both consumers, including overflow and result privacy. |
| Discover and My Results | Discover has its own scrolling results table. My Results retains a light header. Compact leaderboards are ranked lists. | Inspect each variant before propagating a table-family change. |
| Custom builder | Start with the lineup name and sage player-count tile side by side on the cream canvas. Search in the first empty batting-order row or directly in the row being replaced; do not show a standalone search. Use compact subtly outlined rows with inline career years (wrap if needed), four numbered sage hint tiles in one row when space permits or two columns on narrow phones, and native selectors with visible chevrons. Public creator CSS owns the roster picker, touch targets and hint controls. Retain the sage action tray below the selected row. A handle supports pointer and arrow-key reordering; the tray retains the Move to control. Drag starts from the handle so rows stay scrollable. The legacy editor is a separate variant. | Check 44px interactive targets, readable inputs and visible keyboard focus. See the rendered audit in [#815](https://github.com/kastnerjon/initial-baseball/issues/815). |

`--surface-sage` is the existing `#e8ece1` gameplay surface. Keep the inherited `--refined-tile` override for gameplay consumers. Discover's distinct stripe stays with Discover. Keep spacing local until a second family needs the same value.

For each visual change, identify the actual routes and states that share the element. A change to a scorebook table header starts with the completed scorebook, Discover table and My Results variants. A global forest color change would also affect navigation and actions, so use a scoped surface rule for a table-only requirement. Inspect affected states on a narrow phone and desktop using the existing loopback browser fixtures. Track evidence and unresolved drift in [#815](https://github.com/kastnerjon/initial-baseball/issues/815).
