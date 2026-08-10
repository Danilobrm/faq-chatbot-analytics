import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders, screen } from '../../test/render.tsx';

import SyncButton, { type SyncButtonProps } from './SyncButton.tsx';

const labels = {
  label: 'Sincronizar configuração',
  syncingLabel: 'Sincronizando configuração...',
  syncedLabel: 'Configuração sincronizada',
};

function setup(props: Partial<SyncButtonProps> = {}) {
  const onClick = vi.fn();
  renderWithProviders(
    <SyncButton state="idle" {...labels} onClick={onClick} {...props} />,
  );
  return { onClick };
}

describe('SyncButton', () => {
  it('names itself per state, since it renders no text', () => {
    const { unmount } = renderWithProviders(
      <SyncButton state="idle" {...labels} onClick={vi.fn()} />,
    );
    expect(
      screen.getByRole('button', { name: 'Sincronizar configuração' }),
    ).toBeInTheDocument();
    unmount();

    renderWithProviders(
      <SyncButton state="synced" {...labels} onClick={vi.fn()} />,
    );
    expect(
      screen.getByRole('button', { name: 'Configuração sincronizada' }),
    ).toBeInTheDocument();
  });

  it('emits the click when idle', async () => {
    const { onClick } = setup();

    await userEvent.click(screen.getByRole('button'));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('blocks a second submit while syncing', async () => {
    const { onClick } = setup({ state: 'syncing' });

    const button = screen.getByRole('button', {
      name: 'Sincronizando configuração...',
    });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');

    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('honours the disabled prop', () => {
    setup({ disabled: true });

    expect(screen.getByRole('button')).toBeDisabled();
  });
});
