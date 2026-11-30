import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { CanvasPreview } from '../CanvasPreview';
import { VersionSlider } from '../VersionSlider';

describe('Living Canvas Preview & VersionSlider', () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      artifactsById: {},
      activeArtifactId: null,
      isCanvasOpen: false,
    });
  });

  it('renders sandboxed iframe for HTML artifacts and switches to source view', () => {
    const id = useWorkspaceStore.getState().openOrCreateArtifact({
      title: 'Test HTML',
      artifactType: 'html',
      language: 'html',
      content: '<div>Widget v1</div>',
    });
    const artifact = useWorkspaceStore.getState().artifactsById[id];

    render(<CanvasPreview artifact={artifact} />);
    const iframe = screen.getByTitle('Test HTML');
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');

    fireEvent.click(screen.getByRole('button', { name: /source/i }));
    expect(screen.getByText('<div>Widget v1</div>')).toBeInTheDocument();
  });

  it('navigates and restores snapshot versions via VersionSlider', () => {
    const id = useWorkspaceStore.getState().openOrCreateArtifact({
      title: 'TS Helper',
      artifactType: 'code',
      language: 'ts',
      content: 'const x = 1;',
      promptNote: 'v1 initial',
    });

    useWorkspaceStore.getState().appendArtifactVersion(id, {
      content: 'const x = 2;',
      promptNote: 'v2 updated',
    });

    useWorkspaceStore.getState().selectArtifactVersion(id, 1);
    const selectedArtifact = useWorkspaceStore.getState().artifactsById[id];
    expect(selectedArtifact.content).toBe('const x = 1;');

    render(<VersionSlider artifact={selectedArtifact} />);
    const restoreBtn = screen.getByRole('button', { name: /restore v1/i });
    fireEvent.click(restoreBtn);

    const restored = useWorkspaceStore.getState().artifactsById[id];
    expect(restored.currentVersion).toBe(3);
    expect(restored.content).toBe('const x = 1;');
  });
});
