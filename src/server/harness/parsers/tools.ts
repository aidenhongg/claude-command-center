/**
 * Built-in harness tools (Workflow, WebFetch, Bash, …) as a first-class module.
 * The catalog is GENERATED FROM THE OFFICIAL CLAUDE CODE DOCS (the
 * tools-reference.md table): the committed `./generated/builtins.ts` is the SEED
 * (maintainer-run `npm run gen:builtins`), and the running server may refresh it
 * at startup, at most daily, from the same docs (the only outbound traffic —
 * SPEC §11.1, D1). Either way the parser reads the live catalog via
 * `getCatalog()`, so a refresh swaps the data in place.
 *
 * The docs are the *documented* surface, not a per-session guarantee —
 * availability still varies by provider/platform/version/flags (`TodoWrite`
 * default-off, `Team*` env-gated), so this stays an inventory aid, not a runtime
 * guarantee (same honesty posture as the token estimates, SPEC §1.3). The deny
 * toggle writes these exact names into `permissions.deny`, so a renamed/split
 * tool (`Task` → `TaskCreate`/…, ERRORS B3) makes a deny inert until the catalog
 * catches up. Tools have no backing file (`filePath: null`) and no knowable
 * token footprint (`tokens: null` renders as `—`).
 */
import type { HarnessItem } from '../../../shared/types.js';
import { CLAUDE_CODE_SOURCE } from '../../../shared/constants.js';
import { getCatalog } from '../builtins/catalog.js';
import { makeItem, type Parser } from './types.js';

export const toolsParser: Parser = {
  module: 'tool',
  // Pure, synchronous data — no I/O, cannot fail on user input; still wrapped by
  // the scan-level PARSER_CRASH guard like every parser.
  scan(): Promise<HarnessItem[]> {
    return Promise.resolve(
      getCatalog().tools.map((tool) =>
        makeItem({
          module: 'tool',
          name: tool.name,
          authorship: 'anthropic',
          scope: null,
          projectPath: null,
          source: CLAUDE_CODE_SOURCE,
          filePath: null,
          tokens: null,
          alwaysLoaded: false,
          meta: { description: tool.description },
          subkey: tool.name,
        }),
      ),
    );
  },
};
