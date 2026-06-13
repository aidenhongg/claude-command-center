// Claude Desktop (MCPB) extension server: a minimal stdio MCP server exposing one
// tool, `open_dashboard`, which starts (or reuses) a CommandHub dashboard and
// returns its URL. ESM so it can `import` the ESM MCP SDK and dynamically import
// the ESM `commandhub` package. stdout is the MCP transport — nothing else may
// write to it (commandhub's library API is stdout-silent by design).
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const server = new Server(
  { name: 'commandhub', version: '0.3.0' },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, () =>
  Promise.resolve({
    tools: [
      {
        name: 'open_dashboard',
        description: 'Open the CommandHub dashboard in the browser.',
        inputSchema: { type: 'object', properties: {} },
      },
    ],
  }),
);

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  if (req.params.name !== 'open_dashboard') {
    throw new Error(`Unknown tool: ${req.params.name}`);
  }
  const { openDashboard } = await import('commandhub');
  const handle = await openDashboard();
  return { content: [{ type: 'text', text: `CommandHub dashboard open at ${handle.url}` }] };
});

server.connect(new StdioServerTransport()).catch((err) => {
  process.stderr.write(`commandhub mcp server failed: ${err && err.message}\n`);
  process.exit(1);
});
