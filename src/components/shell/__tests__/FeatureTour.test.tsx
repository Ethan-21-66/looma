import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { FeatureTour, TOUR_SLIDES } from '../FeatureTour';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

describe('FeatureTour', () => {
  beforeEach(() => {
    localStorage.clear();
    useWorkspaceStore.setState({
      isTourOpen: true,
      tourStep: 0,
      hasCompletedOnboarding: false,
      activeModel: 'gemini-4-hydrogen',
      mode: 'chat',
      isCanvasOpen: false,
      tavilyEnabled: false,
    });
  });

  it('renders 5 slides, navigates Next/Back/dots, and marks onboarding completed on Finish', () => {
    render(<FeatureTour />);

    expect(screen.getByText(TOUR_SLIDES[0].title)).toBeInTheDocument();
    expect(screen.getByText(TOUR_SLIDES[0].badge)).toBeInTheDocument();

    // Try interactive button on Slide 1
    fireEvent.click(screen.getByRole('button', { name: /Try Auto-Route/i }));
    expect(useWorkspaceStore.getState().activeModel).toBe('auto');

    // Step forward through slides 2 -> 5
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    expect(screen.getByText(TOUR_SLIDES[1].title)).toBeInTheDocument();

    // Jump via dot to Slide 5
    fireEvent.click(screen.getByRole('button', { name: 'Go to slide 5' }));
    expect(screen.getByText(TOUR_SLIDES[4].title)).toBeInTheDocument();

    // Back goes to Slide 4
    fireEvent.click(screen.getByRole('button', { name: /^Back$/i }));
    expect(screen.getByText(TOUR_SLIDES[3].title)).toBeInTheDocument();

    // Advance to Slide 5 and click Finish Tour
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Finish Tour/i }));

    expect(useWorkspaceStore.getState().isTourOpen).toBe(false);
    expect(useWorkspaceStore.getState().hasCompletedOnboarding).toBe(true);
  });

  it('renders 4-panel unblurred cutout scrim and highlight border around target element', async () => {
    const target = document.createElement('button');
    target.setAttribute('data-tour', 'model-picker');
    target.getBoundingClientRect = () =>
      ({
        top: 20,
        left: 20,
        width: 140,
        height: 32,
        right: 160,
        bottom: 52,
        x: 20,
        y: 20,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(target);

    render(<FeatureTour />);

    expect(await screen.findByTestId('tour-scrim-top')).toBeInTheDocument();
    expect(screen.getByTestId('tour-scrim-bottom')).toBeInTheDocument();
    expect(screen.getByTestId('tour-scrim-left')).toBeInTheDocument();
    expect(screen.getByTestId('tour-scrim-right')).toBeInTheDocument();
    expect(screen.getByTestId('tour-spotlight-ring')).toBeInTheDocument();
    expect(screen.getByTestId('tour-scrim-top').className).not.toContain(
      'backdrop-blur'
    );

    target.remove();
  });

  it('closes and completes onboarding when Skip Tour or Escape is triggered', () => {
    render(<FeatureTour />);
    const scrim = screen.getByTestId('tour-scrim');
    expect(scrim.className).not.toContain('backdrop-blur');
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(useWorkspaceStore.getState().isTourOpen).toBe(false);
    expect(useWorkspaceStore.getState().hasCompletedOnboarding).toBe(true);
  });
});
