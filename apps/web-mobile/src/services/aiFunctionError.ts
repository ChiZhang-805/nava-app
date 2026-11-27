/** Supabase wraps non-2xx replies; preserve the server's safe failure category. */
export async function authenticatedFunctionError(error: unknown) {
  const context = error && typeof error === "object" && "context" in error ? error.context : null;
  if (context instanceof Response) {
    try {
      const payload = await context.clone().json() as { error?: unknown; message?: unknown; code?: unknown };
      const message = typeof payload.error === "string" ? payload.error : typeof payload.message === "string" ? payload.message : "";
      if (message.trim()) return Object.assign(new Error(message.trim()), {
        ...(typeof payload.code === "string" && /^provider_[a-z_]+$/.test(payload.code) ? { code: payload.code } : {}),
      });
    } catch { /* Preserve transport failures when the response is not JSON. */ }
  }
  return error instanceof Error ? error : new Error(String(error));
}
