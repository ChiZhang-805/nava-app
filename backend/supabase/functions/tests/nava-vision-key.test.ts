import { navaVisionKey } from '../_shared/nava-vision-key.ts';
import { configuredServices } from '../_shared/admin-service-status.ts';
function assert(value: unknown): asserts value { if (!value) throw Error('Vision credential isolation failed'); }
Deno.test('approved canonical mapping enables vision without a cross-project fallback', () => {
  const env: Record<string,string> = { SUPABASE_URL:'https://wxteapvwagvhhtrjrbim.supabase.co', DASHSCOPE_API_KEY:'approved-nava-fixture' };
  const get = (name: string) => env[name];
  assert(!navaVisionKey(get,'NAVA_CHAT_VISION_KEY'));
  env.NAVA_VISION_KEY_SOURCE='DASHSCOPE_API_KEY';
  assert(navaVisionKey(get,'NAVA_CHAT_VISION_KEY')==='approved-nava-fixture');
  for (const id of ['chat_images','record_food_image','record_face_image','diet_photo','face_photo']) {
    assert(configuredServices(get).find(row=>row.id===id)?.configuration==='configured');
  }
  env.SUPABASE_URL='https://other.supabase.co';
  assert(!navaVisionKey(get,'NAVA_CHAT_VISION_KEY'));
  env.DASHSCOPE_API_KEY_NAVA='scoped';
  assert(navaVisionKey(get,'NAVA_CHAT_VISION_KEY')==='scoped');
  env.NAVA_CHAT_VISION_KEY='';
  assert(navaVisionKey(get,'NAVA_CHAT_VISION_KEY')==='');
});
