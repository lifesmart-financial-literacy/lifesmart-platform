import qrcode from "qrcode-generator";

/**
 * Renders an authenticator-app setup link as an SVG QR code, on the server, so the page
 * needs no third-party script (the CSP is script-src 'self'). The input is only ever an
 * otpauth://totp/ link that Better Auth just produced for the signed-in person.
 */
export function isTotpUri(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 && /^otpauth:\/\/totp\//.test(value);
}

export function totpQrSvg(uri: string): string {
  const qr = qrcode(0, "M");
  qr.addData(uri);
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
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code for your authenticator app"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
