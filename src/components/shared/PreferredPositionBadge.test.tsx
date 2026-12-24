import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { PreferredPositionBadge } from './PreferredPositionBadge';

describe('PreferredPositionBadge', () => {
  it('renders the filled star and class modifier for a hand-set source, with no aria-label', () => {
    const { container } = render(<PreferredPositionBadge abbr="LB" source="hand-set" />);
    const badge = container.querySelector('.preferred-position-badge');
    expect(badge).not.toBeNull();
    expect(badge).toHaveClass('preferred-position-badge--hand-set');
    expect(badge?.textContent).toBe('★ (LB)');
    expect(badge?.getAttribute('aria-label')).toBeNull();
    expect(badge?.querySelector('[aria-hidden="true"]')?.textContent).toBe('★');
  });

  it('renders the hollow star, class modifier, and a descriptive aria-label for a learned source', () => {
    const { container } = render(<PreferredPositionBadge abbr="LB" source="learned" />);
    const badge = container.querySelector('.preferred-position-badge');
    expect(badge).toHaveClass('preferred-position-badge--learned');
    expect(badge?.textContent).toBe('☆ (usual LB)');
    expect(badge?.getAttribute('aria-label')).toBe('Usual position, based on recent games');
    expect(badge?.querySelector('[aria-hidden="true"]')?.textContent).toBe('☆');
  });

  it('compact mode omits the "(ABBR)"/"(usual ABBR)" text but keeps the icon', () => {
    const { container } = render(<PreferredPositionBadge abbr="LB" source="hand-set" compact />);
    const badge = container.querySelector('.preferred-position-badge');
    expect(badge?.textContent).toBe('★');
  });

  it('compact mode for a learned source keeps the icon and the aria-label', () => {
    const { container } = render(<PreferredPositionBadge abbr="LB" source="learned" compact />);
    const badge = container.querySelector('.preferred-position-badge');
    expect(badge?.textContent).toBe('☆');
    expect(badge?.getAttribute('aria-label')).toBe('Usual position, based on recent games');
  });
});
