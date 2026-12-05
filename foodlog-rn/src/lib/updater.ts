import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { NativeModules, Platform } from 'react-native';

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
  sha256: string;
}

/** Installed Android versionCode (integer). 0 if unknown / non-Android. */
export function getInstalledVersionCode(): number {
  const raw = Application.nativeBuildVersion;
  const n = raw ? parseInt(String(raw), 10) : 0;
  return Number.isFinite(n) ? n : 0;
}

/** Installed versionName, e.g. "1.8.1". */
export function getInstalledVersionName(): string {
  return Application.nativeApplicationVersion || Constants.expoConfig?.version || '';
}

function verifiedRelease(info: unknown): info is UpdateInfo {
  if (!info || typeof info !== 'object') return false;
  const release = info as Partial<UpdateInfo>;
  return Number.isSafeInteger(release.versionCode) && (release.versionCode ?? 0) > 0 &&
    typeof release.versionName === 'string' && /^[0-9]+\.[0-9]+\.[0-9]+$/.test(release.versionName) &&
    release.apkUrl === `https://foodlog.xyz/downloads/foodlog-${release.versionName}.apk` &&
    typeof release.sha256 === 'string' && /^[0-9a-f]{64}$/.test(release.sha256);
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
    return verifiedRelease(info) ? info : null;
  } catch {
    return null;
  }
}

export const usesWebsiteUpdates = Platform.OS === 'android' && NativeModules.FoodlogUpdater?.website === true;

/** Returns update info only if a strictly newer build is available. */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  if (!usesWebsiteUpdates) return null;
  const latest = await fetchLatest();
  if (!latest) return null;
  return latest.versionCode > getInstalledVersionCode() ? latest : null;
}

export async function downloadAndInstall(info: UpdateInfo): Promise<void> {
  if (!usesWebsiteUpdates || !verifiedRelease(info) || info.versionCode <= getInstalledVersionCode()) {
    throw new Error('A verified newer website release is required. Check for updates again.');
  }
  await NativeModules.FoodlogUpdater.install(info.apkUrl, info.versionCode, info.sha256);
}
