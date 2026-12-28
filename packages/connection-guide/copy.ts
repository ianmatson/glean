export const guide = {
  siteHeading: 'Practice in chat.',
  siteIntro: 'Ask ChatGPT or Claude to quiz you on the words you missed.',
  footerLink: 'Connect an AI app',
  appLink: 'Manage connected apps',
  signInPurpose: 'manage your connected apps',
  settingsIntro: 'Use your lessons in ChatGPT or Claude.',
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
  copyFailed: 'Copy the selected text manually.',
  chooseApp: 'Choose an app',
} as const;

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
    id: 'claude',
    name: 'Claude',
    steps: [
      'In Claude on the web, open Connectors and choose + Add → Add custom connector.',
      'Paste the full server address and choose Continue.',
      'Check that the name is Glean. Choose OAuth with Automatic registration (DCR).',
      'Choose Add, then Connect.',
      'Sign in with the email you use for Glean and choose Allow full access.',
    ],
    link: { label: 'Open Claude Connectors', href: 'https://claude.ai/customize/connectors' },
  },
] as const;
