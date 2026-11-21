type EnvironmentReader = (name: string) => string | undefined;

/** Existing canonical secret was explicitly confirmed as NAVA-owned by the user.
 * An explicit deployment mapping is required; generic keys elsewhere stay unused.
 */
export function navaVisionKeyName(get: EnvironmentReader, dedicated: string): string {
  if (get(dedicated) !== undefined) return dedicated;
  if (get('DASHSCOPE_API_KEY_NAVA') !== undefined) return 'DASHSCOPE_API_KEY_NAVA';
  if (get('SUPABASE_URL') === 'https://wxteapvwagvhhtrjrbim.supabase.co'
    && get('NAVA_VISION_KEY_SOURCE') === 'DASHSCOPE_API_KEY') return 'DASHSCOPE_API_KEY';
  return 'DASHSCOPE_API_KEY_NAVA';
}

export function navaVisionKey(get: EnvironmentReader, dedicated: string): string | undefined {
  return get(navaVisionKeyName(get, dedicated));
}
