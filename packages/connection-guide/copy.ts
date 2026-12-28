export const guide = {
  siteHeading: 'Practice in chat.',
  siteIntro: 'Ask ChatGPT or Claude to quiz you on the words you missed. Or use T3 Code to build a picture quiz with your own photos and recordings.',
  footerLink: 'Connect an AI app',
  appLink: 'Manage connected apps',
  signInPurpose: 'manage your connected apps',
  settingsIntro: 'Use your lessons in ChatGPT, Claude, T3 Code or another app that supports MCP.',
  appIntro: 'Ask an app to turn your notes into a lesson, quiz you on it and save your results in Glean.',
  setupHeading: 'Set up a connection',
  addressLabel: 'MCP server address',
  copyAddress: 'Copy address',
  permissions: 'Each app gets full access to your synced library. It can read, edit and delete lessons, photos and recordings. Disconnect it anytime in Settings → Connected apps.',
  sync: 'Missing a lesson? Check Settings → Sync on the device where you made it.',
  tryLabel: 'Try asking',
  tryPrompt: 'What’s due for review in Glean today? Show me up to five words and the lesson each one came from.',
  copyPrompt: 'Copy prompt',
  copied: 'Copied',
  copyFailed: 'Select the text and copy it manually.',
  chooseApp: 'Choose an app',
} as const;

const approve = 'Sign in with the email you use for Glean and choose Allow full access.';

export const providers = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    steps: [
      'In ChatGPT on the web, open Plugins and choose + → Add custom MCP server. If it’s missing, check your workspace permissions.',
      'Name it Glean. Paste the server address under Connection and choose OAuth. If asked, choose dynamic registration (DCR).',
      'Review the warning, choose Create as a plugin and install Glean. When prompted, sign in with your Glean email and choose Allow full access.',
      'Type @Glean in a new chat and select the plugin.',
    ],
    link: { label: 'Open ChatGPT Plugins', href: 'https://chatgpt.com/plugins' },
  },
  {
    id: 't3',
    name: 'T3 Code',
    steps: [
      'In Settings → Tools, add a remote MCP server named glean.',
      'Paste the server address, leave the OAuth client fields blank and save.',
      'Restart the agent session and choose Sign in. Glean may show T3 Code as “Local app”.',
      approve,
    ],
    link: { label: 'T3 Code setup guide', href: 'https://t3.codes/docs/tools' },
  },
  {
    id: 'claude',
    name: 'Claude',
    steps: [
      'In Claude on the web, open Connectors and choose + Add → Add custom connector.',
      'Paste the full server address and choose Continue.',
      'Check that the name is Glean. Choose OAuth with Automatic registration (DCR).',
      'Choose Add, then Connect.',
      approve,
    ],
    link: { label: 'Open Claude Connectors', href: 'https://claude.ai/customize/connectors' },
  },
  {
    id: 'other',
    name: 'Other apps',
    steps: [
      'Add a remote MCP server named Glean. Paste the server address and choose Streamable HTTP.',
      'Choose OAuth with dynamic client registration (DCR). You don’t need an API key.',
      approve,
    ],
    link: null,
  },
] as const;
