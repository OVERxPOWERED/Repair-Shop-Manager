import { App } from "@capacitor/app";
import { isNative } from "./platform";

export function onBackButton(callback: () => void): () => void {
  if (!isNative()) {
    return () => {};
  }

  let handle: { remove: () => void } | null = null;
  let active = true;

  App.addListener("backButton", () => {
    callback();
  }).then((h) => {
    if (active) {
      handle = h;
    } else {
      h.remove();
    }
  });

  return () => {
    active = false;
    if (handle) {
      handle.remove();
    }
  };
}

export async function minimizeApp(): Promise<void> {
  if (isNative()) {
    try {
      await App.minimizeApp();
    } catch {
      // Ignore
    }
  }
}

/**
 * Subscribes to cold-launch and warm-resume deep links via `@capacitor/app`.
 */
export function onAppUrlOpen(callback: (url: string) => void): () => void {
  if (!isNative()) {
    return () => {};
  }

  let handle: { remove: () => void } | null = null;
  let active = true;
  let handledLaunchUrl: string | null = null;

  App.getLaunchUrl()
    .then((launch) => {
      if (active && launch?.url) {
        handledLaunchUrl = launch.url;
        callback(launch.url);
      }
    })
    .catch(() => {
      // Ignore launch URL lookup failures.
    });

  App.addListener("appUrlOpen", (event) => {
    if (!active || !event?.url) return;
    if (event.url === handledLaunchUrl) {
      handledLaunchUrl = null;
      return;
    }
    callback(event.url);
  }).then((h) => {
    if (active) {
      handle = h;
    } else {
      h.remove();
    }
  });

  return () => {
    active = false;
    if (handle) {
      handle.remove();
    }
  };
}
