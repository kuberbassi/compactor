/**
 * Canonical platform capability and runtime adapter separating Web and Desktop concerns.
 * Feature modules should query this adapter rather than scattering environment checks.
 */

import { getDesktopCapabilities, isTauriDesktop, type DesktopCapabilities } from '../utils/desktopBridge';
import { getBrowserVideoProcessingLimitBytes } from '../utils/mediaFiles';

export { getDesktopCapabilities, isTauriDesktop, type DesktopCapabilities };

export type CompactorPlatform = 'desktop' | 'web';

export interface PlatformRuntime {
  platform: CompactorPlatform;
  capabilities: DesktopCapabilities;
  supportsMultithreadedWasmFfmpeg: boolean;
  supportsDirectDiskSave: boolean;
  supportsNativeOpenDialog: boolean;
  supportsNativeFfmpeg: boolean;
  supportsNativeLibreOffice: boolean;
  maxVideoInputBytes: number;
}

export function getActivePlatform(): CompactorPlatform {
  return isTauriDesktop() ? 'desktop' : 'web';
}

export function isMultithreadedWasmSupported(): boolean {
  return (
    typeof self !== 'undefined' &&
    Boolean((self as { crossOriginIsolated?: boolean }).crossOriginIsolated) &&
    typeof SharedArrayBuffer !== 'undefined'
  );
}

export async function getPlatformRuntime(): Promise<PlatformRuntime> {
  const capabilities = await getDesktopCapabilities();
  const isDesktop = capabilities.isDesktop;
  const deviceMemory =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      : undefined;

  return {
    platform: isDesktop ? 'desktop' : 'web',
    capabilities,
    supportsMultithreadedWasmFfmpeg: !isDesktop && isMultithreadedWasmSupported(),
    supportsDirectDiskSave: isDesktop && capabilities.hasFfmpeg,
    supportsNativeOpenDialog: isDesktop,
    supportsNativeFfmpeg: isDesktop && capabilities.hasFfmpeg,
    supportsNativeLibreOffice: isDesktop && capabilities.hasLibreOffice,
    maxVideoInputBytes: isDesktop
      ? Number.POSITIVE_INFINITY
      : getBrowserVideoProcessingLimitBytes(deviceMemory),
  };
}

export interface PlatformSourceSelection {
  sourceKey: string;
  name: string;
  size: number;
  ext: string;
}

export async function openNativeSourceDialog(
  extensions?: string[],
): Promise<PlatformSourceSelection | null> {
  if (!isTauriDesktop()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<PlatformSourceSelection | null>('native_open_source_with_dialog', {
      extensions: extensions ?? null,
    });
  } catch {
    return null;
  }
}
