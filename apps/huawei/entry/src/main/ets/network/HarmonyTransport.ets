import { http } from '@kit.NetworkKit';
import { Transport, WireRequest, WireResponse } from '../domain/Models';

export class HarmonyTransport implements Transport {
  private origin: string;
  constructor(origin: string) { this.origin = origin; }
  async send(request: WireRequest): Promise<WireResponse> {
    if (!request.path.startsWith('/') || request.path.startsWith('//')) throw new Error('Invalid API path');
    const task = http.createHttp();
    try {
      const response = await task.request(`${this.origin}${request.path}`, {
        method: request.method as http.RequestMethod,
        header: request.headers, extraData: request.body,
        expectDataType: http.HttpDataType.STRING,
        connectTimeout: 10000, readTimeout: 20000,
        usingCache: false
      });
      return { status: response.responseCode, text: response.result as string };
    } finally { task.destroy(); }
  }
}
