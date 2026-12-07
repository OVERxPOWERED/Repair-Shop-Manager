import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.magnm.repairshop",
  appName: "FixPro",
  webDir: "out",
  server: {
    androidScheme: "https",
  },
  android: {
    allowMixedContent: process.env.CAP_ALLOW_MIXED_CONTENT === "true",
  },
  plugins: {
    Haptics: {},
    // Google sign-in only. Apple uses system APIs (kept for a future iOS build: App Store rules
    // require Sign in with Apple when Google sign-in is offered). Facebook/Twitter SDKs are not bundled.
    SocialLogin: {
      providers: { google: true, apple: true, facebook: false, twitter: false },
      logLevel: 1,
    },
  },
};

export default config;
