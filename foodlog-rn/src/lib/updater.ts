import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { Linking, Platform } from 'react-native';

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;

/** URL of the JSON version manifest (single source of truth for this app). */
export const MANIFEST_URL = (extra.updateManifestUrl as string) || '';

/** This app's key inside the manifest. */
export const UPDATE_SLUG = (extra.updateSlug as string) || 'foodlog';

export interface UpdateInfo {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  notes?: string;
  mandatory?: boolean;
  sizeMB?: number;
}

/** Installed Android versionCode (integer). 0 if unknown / non-Android. */
export function getInstalledVersionCode(): number {
  const raw = Application.nativeBuildVersion;
  const n = raw ? parseInt(String(raw), 10) : 0;
  return Number.isFinite(n) ? n : 0;
}

/** Installed versionName, e.g. "1.6.4". */
export function getInstalledVersionName(): string {
  return Application.nativeApplicationVersion || '1.6.4';
}

/** Fetch the latest published build info for this app, or null on any failure. */
export async function fetchLatest(): Promise<UpdateInfo | null> {
  if (Platform.OS !== 'android' || !MANIFEST_URL) return null;
  try {
    const res = await fetch(`${MANIFEST_URL}?ts=${Date.now()}`, {
      headers: { 'cache-control': 'no-cache' },
    });
    if (!res.ok) return null;
    const text = await res.text();
    const json = JSON.parse(text);
    const info = json?.apps?.[UPDATE_SLUG] ?? json?.[UPDATE_SLUG] ?? null;
    if (!info || typeof info.versionCode !== 'number' || !info.apkUrl) return null;
    return info as UpdateInfo;
  } catch {
    return null;
  }
}

/** Returns update info only if a strictly newer build is available. */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  const latest = await fetchLatest();
  if (!latest) return null;
  return latest.versionCode > getInstalledVersionCode() ? latest : null;
}

export async function downloadAndInstall(apkUrl: string): Promise<void> {
  const url = new URL(apkUrl);
  if (url.origin !== 'https://foodlog.xyz' || !/^\/downloads\/[\w.-]+\.apk$/.test(url.pathname)) {
    throw new Error('FoodLog returned an invalid update link.');
  }
  await Linking.openURL(url.href);
}
