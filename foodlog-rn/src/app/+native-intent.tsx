// Keep encoded callback values intact when Expo Router receives an Android VIEW intent.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (!/^foodlog:\/\/\/?auth\/?(?:[?#]|$)/i.test(path)) return path;
  const url = new URL(path);
  const params = new URLSearchParams(url.hash.slice(1));
  url.searchParams.forEach((value, key) => params.set(key, value));
  const query = params.toString();
  return query ? '/auth?' + query : '/auth';
}
