import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { CanvasPreview } from '@/components/canvas/CanvasPreview';
import { VersionSlider } from '@/components/canvas/VersionSlider';
import { LivingCanvas } from '@/components/shell/LivingCanvas';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}));

describe('Phase 5 & 6 Canvas, Checkpoints, Responsive Sheet & Accessibility UI', () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      artifactsById: {},
      activeArtifactId: null,
      isCanvasOpen: false,
      canvasConsoleLogs: [],
      canvasSelectedSnippet: null,
      connectedProviders: [],
      demoPreviewMode: false,
    });
  });

  it('renders SVG and React/JSX artifacts with sandboxed live preview and Ask AI to fix error action', () => {
    const id = useWorkspaceStore.getState().openOrCreateArtifact({
      title: 'React Counter',
      artifactType: 'code',
      language: 'tsx',
      content:
        'export default function Counter() { return <button>Click me</button>; }',
    });
    useWorkspaceStore.setState({
      isCanvasOpen: true,
      activeArtifactId: id,
      canvasConsoleLogs: [
        {
          id: 'err-1',
          level: 'error',
          message: 'Uncaught ReferenceError: foo is not defined (L12)',
          timestamp: new Date().toISOString(),
        },
      ],
    });

    render(<CanvasPreview artifact={useWorkspaceStore.getState().artifactsById[id]} />);
    const iframe = screen.getByTitle('React Counter');
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');

    render(<LivingCanvas />);
    expect(
      screen.getByRole('button', { name: /ask ai to fix error/i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/sandboxed csp isolation/i)
    ).toBeInTheDocument();
  });

  it('creates named checkpoints in VersionSlider cleanly', () => {
    const id = useWorkspaceStore.getState().openOrCreateArtifact({
      title: 'Landing Layout',
      artifactType: 'html',
      language: 'html',
      content: '<h1>Hero v1</h1>',
      promptNote: 'v1',
    });

    render(<VersionSlider artifact={useWorkspaceStore.getState().artifactsById[id]} />);
    const nameInput = screen.getByPlaceholderText(/checkpoint name/i);
    fireEvent.change(nameInput, { target: { value: 'Approved Hero' } });
    fireEvent.click(screen.getByRole('button', { name: /save checkpoint/i }));

    const updated = useWorkspaceStore.getState().artifactsById[id];
    expect(updated.versions.some((v) => v.promptNote === 'Approved Hero')).toBe(
      true
    );
  });

  it('uses full-screen slide-up bottom sheet for Canvas on viewports <1024px', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('1023px') || query.includes('767px'),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    const id = useWorkspaceStore.getState().openOrCreateArtifact({
      title: 'Mobile Sheet HTML',
      artifactType: 'html',
      language: 'html',
      content: '<p>Responsive</p>',
    });
    useWorkspaceStore.setState({ isCanvasOpen: true, activeArtifactId: id });

    render(<LivingCanvas />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('data-side')).toBe('bottom');
  });
});
