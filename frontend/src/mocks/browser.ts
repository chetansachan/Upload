import { setupWorker } from 'msw/browser';
import { handlers } from './handlers';
import { resetMockState } from './state';

resetMockState({ seedFiles: true });

export const worker = setupWorker(...handlers);
