export interface NavItem {
  title: string;
  slug: string;
  children?: NavItem[];
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

export const navigation: NavSection[] = [
  {
    title: 'Documentation',
    items: [
      { title: 'Getting Started', slug: 'getting-started' },
      { title: 'API Reference', slug: 'api-reference' },
      { title: 'Page data host API', slug: 'page-data-host-api' },
      { title: 'MCP Server', slug: 'mcp-server' },
      { title: 'MCP 2.x tools', slug: 'mcp-tools-2x' },
      { title: 'Strands Agents', slug: 'strands-agents' },
      { title: 'Partners', slug: 'partners' },
      { title: 'Examples', slug: 'examples' },
    ],
  },
];
