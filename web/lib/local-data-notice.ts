export function localDataNoticeMarkup(): string {
  return `<section class="local-data-notice" aria-label="Local data status">
    <strong>Local records aren't included in this site build.</strong>
    <p>This build contains empty register schemas. Run <code>npm run data:init</code> or restore a backup in your checkout, then use <code>npm run build:local</code> for a private preview. See <a href="#/docs/agent-workflow.md">Work with the planner agent</a>.</p>
  </section>`;
}
