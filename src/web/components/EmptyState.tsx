/** Friendly empty state when the scan found no Claude Code config anywhere. */
export function EmptyState() {
  return (
    <div className="empty">
      <h2>No Claude Code config found</h2>
      <p>
        Nothing in <code>~/.claude</code> or any known project. Run Claude Code once, or start
        CommandHub with <code>--project &lt;path&gt;</code>.
      </p>
    </div>
  );
}
