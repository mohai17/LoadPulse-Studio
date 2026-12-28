/// <reference types="vite/client" />
import type { LoadPulseApi } from '../../electron/preload/index';

declare global {
  interface Window {
    loadpulse: LoadPulseApi;
  }
}
