import { BarcodeScanner, BarcodeFormat } from "@capacitor-mlkit/barcode-scanning";
import { isNative, NativeUnavailableError } from "./platform";
import { pickPhotoFromGallery, takePhoto } from "./camera";

export { BarcodeScanner, BarcodeFormat };

const DEFAULT_FORMATS: BarcodeFormat[] = [
  BarcodeFormat.Code128,
  BarcodeFormat.Code39,
  BarcodeFormat.Ean13,
  BarcodeFormat.Ean8,
  BarcodeFormat.UpcA,
  BarcodeFormat.UpcE,
  BarcodeFormat.Itf,
  BarcodeFormat.DataMatrix,
  BarcodeFormat.QrCode,
];

function isCancelMessage(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes("cancel") ||
    lower.includes("dismiss") ||
    lower.includes("no image picked")
  );
}

function isModuleUnavailableError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes("module") ||
    lower.includes("not installed") ||
    lower.includes("not available") ||
    lower.includes("unavailable")
  );
}

function resolveImageUri(photo: Blob | string): string {
  const raw =
    typeof photo === "string"
      ? photo
      : ((photo as unknown as { path?: string }).path ??
          (photo as unknown as { webPath?: string }).webPath ??
          "");
  if (!raw) return "";
  if (raw.startsWith("/")) {
    return `file://${raw}`;
  }
  return raw;
}

/**
 * Decodes a barcode from an image file path or Blob using bundled ML Kit.
 * Does not require Google Play Services' dynamic Barcode Scanner module.
 */
export async function readBarcodeFromPhoto(photo: Blob | string): Promise<string | null> {
  if (!isNative()) {
    throw new NativeUnavailableError("Barcode scanner");
  }

  const path = resolveImageUri(photo);
  if (!path) {
    return null;
  }

  const { barcodes } = await BarcodeScanner.readBarcodesFromImage({
    path,
    formats: DEFAULT_FORMATS,
  });

  if (!barcodes || barcodes.length === 0) {
    return null;
  }

  const first = barcodes[0];
  return first.rawValue || first.displayValue || null;
}

/**
 * Captures or picks an image (camera or gallery) and decodes any barcode in it
 * using the bundled ML Kit barcode reader. Returns both the decoded value (or null)
 * and the photo Blob so callers can run OCR fallback if desired.
 * Returns null if the user cancelled image selection.
 */
export async function scanBarcodeFromImage(
  source: "camera" | "gallery",
): Promise<{ barcode: string | null; photo: Blob } | null> {
  if (!isNative()) {
    throw new NativeUnavailableError("Barcode scanner");
  }

  let photo: Blob;
  try {
    photo = source === "gallery" ? await pickPhotoFromGallery() : await takePhoto();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (isCancelMessage(message)) {
      return null;
    }
    throw err;
  }

  const barcode = await readBarcodeFromPhoto(photo);
  return { barcode, photo };
}

/**
 * Scans a 1D or 2D barcode using Google ML Kit on native.
 * Uses the fast Google Barcode Scanner live UI when its Play Services module is installed;
 * otherwise triggers a silent background module install and immediately falls back to
 * camera capture + bundled ML Kit image decoding so scanning works on all devices.
 * Returns scanned barcode string or null if cancelled / not found.
 * Throws NativeUnavailableError when called on web.
 */
export async function scanBarcode(): Promise<string | null> {
  if (!isNative()) {
    throw new NativeUnavailableError("Barcode scanner");
  }

  let moduleAvailable = true;
  try {
    const status = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
    moduleAvailable = status.available;
  } catch {
    // iOS or older plugin builds do not require the Google module check.
    moduleAvailable = true;
  }

  if (!moduleAvailable) {
    // Request Google Play Services to download the live scanner module in the background
    // for future scans, while falling back immediately to bundled ML Kit on a camera photo.
    BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => {});
    const result = await scanBarcodeFromImage("camera");
    return result ? result.barcode : null;
  }

  try {
    const { camera } = await BarcodeScanner.requestPermissions();
    if (camera !== "granted") {
      return null;
    }

    const { barcodes } = await BarcodeScanner.scan({
      formats: DEFAULT_FORMATS,
    });

    if (!barcodes || barcodes.length === 0) {
      return null;
    }

    const first = barcodes[0];
    return first.rawValue || first.displayValue || null;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (isCancelMessage(message)) {
      return null;
    }
    if (isModuleUnavailableError(message)) {
      BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => {});
      const result = await scanBarcodeFromImage("camera");
      return result ? result.barcode : null;
    }
    throw err;
  }
}
