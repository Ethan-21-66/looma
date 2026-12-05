export type CommandCategory = 'Actions' | 'Settings';

export type WorkspaceCommandIconKey =
  | 'plus'
  | 'columns'
  | 'layers'
  | 'video'
  | 'keyboard'
  | 'compass'
  | 'theme'
  | 'sparkles'
  | 'settings';

export interface WorkspaceCommandDescriptor {
  id: string;
  group: CommandCategory;
  title: string;
  subtitle?: string;
  badge?: string;
  shortcut?: string;
  keywords: string[];
  icon: WorkspaceCommandIconKey;
  href?: string;
}

export const WORKSPACE_CORE_COMMANDS: WorkspaceCommandDescriptor[] = [
  {
    id: 'act-new-thread',
    group: 'Actions',
    title: 'New Thread',
    subtitle: 'Start a fresh conversation',
    badge: 'Chat',
    shortcut: '⌘N',
    keywords: ['new', 'chat', 'thread', 'conversation', 'create'],
    icon: 'plus',
  },
  {
    id: 'act-compare',
    group: 'Actions',
    title: 'Switch to Split Compare Mode',
    subtitle: 'Benchmark up to 4 models side by side',
    badge: 'Arena',
    keywords: ['compare', 'split', 'arena', 'benchmark', 'models'],
    icon: 'columns',
  },
  {
    id: 'act-canvas',
    group: 'Actions',
    title: 'Toggle Living Canvas Drawer',
    subtitle: 'Inspect or refine HTML, Markdown, Code & Diagrams',
    keywords: ['canvas', 'artifact', 'drawer', 'preview', 'code'],
    icon: 'layers',
  },
  {
    id: 'act-studio',
    group: 'Actions',
    title: 'Open Kling Media Studio',
    subtitle: 'Generate images & videos asynchronously',
    keywords: ['studio', 'kling', 'image', 'video', 'media'],
    icon: 'video',
    href: '/studio',
  },
  {
    id: 'act-shortcuts',
    group: 'Actions',
    title: 'Keyboard Shortcuts',
    subtitle: 'View all keyboard shortcuts',
    shortcut: '?',
    keywords: ['keyboard', 'shortcuts', 'hotkeys', 'help'],
    icon: 'keyboard',
  },
  {
    id: 'act-tour',
    group: 'Actions',
    title: 'Replay Interactive Feature Tour',
    subtitle: '5-step spotlight walkthrough of Looma',
    keywords: ['tour', 'onboarding', 'walkthrough', 'guide'],
    icon: 'compass',
  },
  {
    id: 'act-theme',
    group: 'Actions',
    title: 'Toggle Color Theme',
    subtitle: 'Switch between Obsidian Studio and Warm Studio Paper',
    keywords: ['theme', 'dark', 'light', 'obsidian', 'paper'],
    icon: 'theme',
  },
  {
    id: 'act-reset-usage',
    group: 'Actions',
    title: 'Reset Session Usage Counters',
    keywords: ['usage', 'tokens', 'reset', 'counters'],
    icon: 'sparkles',
  },
];

export const WORKSPACE_SETTINGS_COMMANDS: WorkspaceCommandDescriptor[] = [
  {
    id: 'set-general',
    group: 'Settings',
    title: 'Settings · General & Prompt Presets',
    subtitle: 'System health, presets, and orchestrator',
    keywords: ['settings', 'general', 'health', 'presets', 'orchestrator'],
    icon: 'settings',
    href: '/settings?tab=general',
  },
  {
    id: 'set-keys',
    group: 'Settings',
    title: 'Settings · BYOK API Keys Vault',
    subtitle: 'AES-256-GCM encrypted provider keys',
    keywords: ['settings', 'keys', 'api', 'byok', 'vault'],
    icon: 'settings',
    href: '/settings?tab=keys',
  },
  {
    id: 'set-usage',
    group: 'Settings',
    title: 'Settings · Usage & Spend Dashboard',
    subtitle: 'Daily/monthly spend, Auto-Route savings & budget cap',
    keywords: ['settings', 'usage', 'spend', 'budget', 'cost'],
    icon: 'settings',
    href: '/settings?tab=usage',
  },
  {
    id: 'set-privacy',
    group: 'Settings',
    title: 'Settings · Privacy & Data Controls',
    subtitle: 'Privacy Mode, export all data, delete all data',
    keywords: ['settings', 'privacy', 'export', 'delete', 'data'],
    icon: 'settings',
    href: '/settings?tab=data-privacy',
  },
];
