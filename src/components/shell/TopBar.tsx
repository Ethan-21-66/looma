'use client';

import { Suspense, useSyncExternalStore } from 'react';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import {
  Show,
  SignInButton,
  SignUpButton,
  UserButton,
} from '@clerk/nextjs';
import { useTheme } from 'next-themes';
import {
  Check,
  ChevronDown,
  Columns2,
  Menu,
  MessageSquare,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Sun,
  Video,
} from 'lucide-react';
import { MODEL_CATALOG, getModelById } from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { ThreadMode } from '@/types/database';

const MODE_OPTIONS: Array<{
  value: ThreadMode;
  label: string;
  icon: typeof MessageSquare;
}> = [
  { value: 'chat', label: 'Chat', icon: MessageSquare },
  { value: 'compare', label: 'Compare', icon: Columns2 },
  { value: 'studio', label: 'Studio', icon: Video },
];

const emptySubscribe = () => () => {};

function ThemeToggleButton() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const isDark = mounted ? resolvedTheme === 'dark' : true;

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      aria-label="Toggle theme"
      title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
    >
      {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  );
}

export function TopBar() {
  const router = useRouter();
  const pathname = usePathname();
  const {
    activeModel,
    compareModels,
    mode,
    isCanvasOpen,
    sessionTokens,
    sessionCostUsd,
    switchModelWithHandoff,
    toggleCompareModel,
    setMode,
    setMobileRailOpen,
    toggleCanvas,
  } = useWorkspaceStore();

  const currentModel = getModelById(activeModel) ?? MODEL_CATALOG[0];
  const chatModels = MODEL_CATALOG.filter((m) => m.modes.includes('chat'));

  const handleModeChange = (nextMode: ThreadMode) => {
    setMode(nextMode);
    if (nextMode === 'studio' && pathname !== '/studio') {
      router.push('/studio');
    } else if (nextMode !== 'studio' && pathname === '/studio') {
      router.push('/');
    }
  };

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card/85 px-3 backdrop-blur-md sm:px-4">
      {/* Left: Mobile drawer trigger + Model Picker (Single or Compare Multi-Select) */}
      <div className="flex min-w-0 items-center gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setMobileRailOpen(true)}
          aria-label="Open navigation"
          className="lg:hidden"
        >
          <Menu className="size-4" />
        </Button>

        {mode === 'compare' ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="Select compare models"
                  className="h-8 gap-2 border-border bg-background/70 px-2.5 font-medium"
                />
              }
            >
              <Columns2 className="size-3.5 text-primary" />
              <span className="max-w-[170px] truncate text-xs sm:max-w-[230px]">
                Arena: {compareModels.length} models
              </span>
              <ChevronDown className="size-3.5 text-muted-foreground" />
            </DropdownMenuTrigger>

            <DropdownMenuContent className="w-72" align="start">
              <DropdownMenuLabel>
                Select 2–3 Arena Models ({compareModels.length}/3)
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {chatModels.map((model) => {
                const selected = compareModels.includes(model.id);
                return (
                  <DropdownMenuItem
                    key={model.id}
                    onClick={(e) => {
                      e.preventDefault();
                      toggleCompareModel(model.id);
                    }}
                    className="flex items-start gap-2.5 py-2"
                  >
                    <Image
                      src={model.iconPath}
                      alt={model.provider}
                      width={18}
                      height={18}
                      className="mt-0.5 shrink-0"
                    />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium">{model.name}</span>
                      <span className="line-clamp-1 text-xs text-muted-foreground">
                        {model.description}
                      </span>
                    </div>
                    {selected && <Check className="mt-0.5 size-4 text-primary" />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-2 border-border bg-background/70 px-2.5 font-medium"
                />
              }
            >
              <Image
                src={currentModel.iconPath}
                alt={currentModel.provider}
                width={16}
                height={16}
                className="shrink-0"
              />
              <span className="max-w-[140px] truncate sm:max-w-[200px]">
                {currentModel.name}
              </span>
              <Badge
                variant="secondary"
                className="hidden px-1.5 py-0 text-[10px] font-mono sm:inline-flex"
              >
                {Math.round(currentModel.contextWindow / 1000)}K
              </Badge>
              <ChevronDown className="size-3.5 text-muted-foreground" />
            </DropdownMenuTrigger>

            <DropdownMenuContent className="w-72" align="start">
              <DropdownMenuLabel>Select Active Model</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {MODEL_CATALOG.map((model) => {
                const selected = model.id === currentModel.id;
                return (
                  <DropdownMenuItem
                    key={model.id}
                    onClick={() => {
                      void switchModelWithHandoff(model.id);
                      if (
                        model.modes.includes('studio') &&
                        !model.modes.includes('chat')
                      ) {
                        handleModeChange('studio');
                      }
                    }}
                    className="flex items-start gap-2.5 py-2"
                  >
                    <Image
                      src={model.iconPath}
                      alt={model.provider}
                      width={18}
                      height={18}
                      className="mt-0.5 shrink-0"
                    />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-medium">
                          {model.name}
                        </span>
                        {model.badge && (
                          <Badge
                            variant="secondary"
                            className="h-4 px-1 text-[10px]"
                          >
                            {model.badge}
                          </Badge>
                        )}
                      </div>
                      <span className="line-clamp-1 text-xs text-muted-foreground">
                        {model.description}
                      </span>
                    </div>
                    {selected && <Check className="mt-0.5 size-4 text-primary" />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Center: Mode Switcher */}
      <nav
        aria-label="Workspace mode"
        className="hidden items-center rounded-lg border border-border bg-muted/60 p-0.5 sm:flex"
      >
        {MODE_OPTIONS.map((option) => {
          const Icon = option.icon;
          const active = mode === option.value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => handleModeChange(option.value)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all',
                active
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Icon className="size-3.5" />
              <span>{option.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Usage Pill, Theme Toggle, Canvas Toggle & Clerk Auth */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        <div
          className="hidden items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2.5 py-1 text-[11px] font-mono text-muted-foreground md:inline-flex"
          title="Session token & cost estimate"
        >
          <span>{sessionTokens.toLocaleString()} tok</span>
          <span className="opacity-40">·</span>
          <span>${sessionCostUsd.toFixed(3)}</span>
        </div>

        <ThemeToggleButton />

        <Button
          variant={isCanvasOpen ? 'secondary' : 'ghost'}
          size="sm"
          onClick={toggleCanvas}
          aria-label="Toggle Living Canvas"
          className="h-8 gap-1.5 px-2"
        >
          {isCanvasOpen ? (
            <PanelRightClose className="size-4 text-primary" />
          ) : (
            <PanelRightOpen className="size-4" />
          )}
          <span className="hidden text-xs lg:inline">Canvas</span>
        </Button>

        <Suspense
          fallback={
            <div className="h-8 w-16 animate-pulse rounded-md bg-muted" />
          }
        >
          <Show when="signed-out">
            <div className="flex items-center gap-1.5">
              <SignInButton mode="modal">
                <Button variant="ghost" size="sm" className="h-8 text-xs">
                  Sign in
                </Button>
              </SignInButton>
              <SignUpButton mode="modal">
                <Button size="sm" className="hidden h-8 text-xs sm:inline-flex">
                  Get started
                </Button>
              </SignUpButton>
            </div>
          </Show>
          <Show when="signed-in">
            <UserButton />
          </Show>
        </Suspense>
      </div>
    </header>
  );
}
