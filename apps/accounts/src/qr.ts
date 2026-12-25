import qrcode from "qrcode-generator";

/**
 * QR codes are drawn as SVG on the server, so the page needs no third-party script (the CSP is
 * script-src 'self'). An authenticator link is only ever an otpauth://totp/ one that Better Auth
 * just produced for the signed-in person.
 */
export function isTotpUri(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 && /^otpauth:\/\/totp\//.test(value);
}

export const totpQrSvg = (uri: string) => qrSvg(uri, "QR code for your authenticator app");

/** `label` is ours, never typed by someone, unless it is escaped here. */
export function qrSvg(text: string, label: string): string {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  const quiet = 2;
  const size = count + quiet * 2;
  let path = "";
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) path += `M${col + quiet} ${row + quiet}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="${label.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)}"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
