import type { SteammmApi } from '@shared/types';

declare global {
  interface Window {
    steammm?: SteammmApi;
  }
}
export {};
