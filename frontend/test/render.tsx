import type { ReactElement } from 'react';
import { render, type RenderOptions } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { createQueryClient, Providers } from '../src/app/providers';
import type { QueryClient } from '@tanstack/react-query';

export interface RenderWithProvidersOptions extends Omit<RenderOptions, 'wrapper'> {
  route?: string;
  path?: string;
  client?: QueryClient;
}

export function renderWithProviders(ui: ReactElement, options: RenderWithProvidersOptions = {}) {
  const { route = '/', path, client, ...renderOptions } = options;
  const queryClient = client ?? createQueryClient();
  const tree = path ? (
    <Routes>
      <Route path={path} element={ui} />
    </Routes>
  ) : (
    ui
  );
  const result = render(
    <Providers client={queryClient}>
      <MemoryRouter initialEntries={[route]}>{tree}</MemoryRouter>
    </Providers>,
    renderOptions,
  );
  return { ...result, queryClient };
}
