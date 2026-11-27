import { Capacitor, registerPlugin } from "@capacitor/core";

export type NativeAppleCredential = {
  identityToken: string;
  nonce: string;
  email?: string;
  givenName?: string;
  familyName?: string;
  user: string;
};

type NavaAppleSignInPlugin = {
  signIn: () => Promise<NativeAppleCredential>;
};

type NavaExternalAuthPlugin = {
  start: (options: { url: string; callbackScheme: string }) => Promise<{ callbackUrl: string }>;
};

const applePlugin = registerPlugin<NavaAppleSignInPlugin>("NavaAppleSignIn");
const externalAuthPlugin = registerPlugin<NavaExternalAuthPlugin>("NavaExternalAuth");

function requireBridge(name: string) {
  if (!Capacitor.isPluginAvailable(name)) {
    throw Object.assign(new Error("This sign-in method is unavailable on this device."), { code: "SOCIAL_PROVIDER_UNAVAILABLE" });
  }
}

export async function requestNativeAppleCredential() {
  requireBridge("NavaAppleSignIn");
  return applePlugin.signIn();
}

export async function openNativeSocialAuth(url: string) {
  requireBridge("NavaExternalAuth");
  const result = await externalAuthPlugin.start({ url, callbackScheme: "nava" });
  return result.callbackUrl;
}
