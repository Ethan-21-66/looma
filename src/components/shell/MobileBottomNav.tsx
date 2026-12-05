'use client';

import { usePathname, useRouter } from 'next/navigation';
import { Columns2, Layers, MessageSquare, Settings, Video } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

export function MobileBottomNav() {
  const pathname = usePathname();
  const router = useRouter();
  const mode = useWorkspaceStore((s) => s.mode);
  const setMode = useWorkspaceStore((s) => s.setMode);
  const isCanvasOpen = useWorkspaceStore((s) => s.isCanvasOpen);
  const toggleCanvas = useWorkspaceStore((s) => s.toggleCanvas);

  const navItems = [
    {
      id: 'chat',
      label: 'Chat',
      icon: MessageSquare,
      active: pathname !== '/studio' && pathname !== '/settings' && mode === 'chat',
      onClick: () => {
        setMode('chat');
        if (pathname === '/studio' || pathname === '/settings') {
          router.push('/workspace');
        }
      },
    },
    {
      id: 'compare',
      label: 'Compare',
      icon: Columns2,
      active:
        pathname !== '/studio' && pathname !== '/settings' && mode === 'compare',
      onClick: () => {
        setMode('compare');
        if (pathname === '/studio' || pathname === '/settings') {
          router.push('/workspace');
        }
      },
    },
    {
      id: 'canvas',
      label: 'Canvas',
      icon: Layers,
      active: isCanvasOpen,
      onClick: () => toggleCanvas(),
    },
    {
      id: 'studio',
      label: 'Studio',
      icon: Video,
      active: pathname === '/studio' || mode === 'studio',
      onClick: () => {
        setMode('studio');
        if (pathname !== '/studio') router.push('/studio');
      },
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: Settings,
      active: pathname === '/settings',
      onClick: () => {
        if (pathname !== '/settings') router.push('/settings');
      },
    },
  ];

  return (
    <nav
      aria-label="Mobile workspace bar"
      className="grid shrink-0 grid-cols-5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1 py-1 sm:hidden"
    >
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            onClick={item.onClick}
            className={cn(
              'flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-medium transition-colors',
              item.active
                ? 'bg-[var(--bg-subtle)] text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            )}
          >
            <Icon className="size-4" strokeWidth={1.75} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
