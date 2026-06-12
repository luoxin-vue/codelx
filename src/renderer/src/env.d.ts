import type { CodelxApi } from '@shared/api';

declare global {
  interface Window {
    codelx: CodelxApi;
  }
}

export {};
