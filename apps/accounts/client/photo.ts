import { t } from "./i18n";
import { modal } from "./dialogs";
import { h } from "./dom";

const VIEW = 256;
const SIZE = 512;
const MAX_BYTES = 480 * 1024;

async function decode(file: Blob): Promise<ImageBitmap> {
  // Phones store the rotation separately from the picture.
  return createImageBitmap(file, { imageOrientation: "from-image" });
}

const toBlob = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));

/** Lets someone frame their photo, then returns a small square JPEG. Null when they cancel. */
export async function cropPhoto(file: Blob): Promise<Blob | null> {
  const photo = await decode(file);
  const canvas = h("canvas", { width: String(VIEW), height: String(VIEW) });
  const ctx = canvas.getContext("2d")!;
  const base = VIEW / Math.min(photo.width, photo.height);
  let zoom = 1;
  let x = 0;
  let y = 0;
  const paint = (target: CanvasRenderingContext2D, size: number) => {
    const scale = base * zoom;
    const w = photo.width * scale;
    const hgt = photo.height * scale;
    // Never let the picture pull away from the edge of the circle.
    x = Math.max(Math.min(x, (w - VIEW) / 2), (VIEW - w) / 2);
    y = Math.max(Math.min(y, (hgt - VIEW) / 2), (VIEW - hgt) / 2);
    const k = size / VIEW;
    target.fillStyle = "#fff";
    target.fillRect(0, 0, size, size);
    target.drawImage(photo, ((VIEW - w) / 2 + x) * k, ((VIEW - hgt) / 2 + y) * k, w * k, hgt * k);
  };
  const draw = () => paint(ctx, VIEW);
  const frame = h(
    "div",
    {
      class: "crop",
      tabindex: "0",
      role: "img",
      "aria-label": t("Your photo. Drag, or use the arrow keys, to move it."),
    },
    canvas,
  );
  let from: { x: number; y: number } | null = null;
  frame.addEventListener("pointerdown", (event) => {
    from = { x: event.clientX - x, y: event.clientY - y };
    frame.setPointerCapture(event.pointerId);
  });
  frame.addEventListener("pointermove", (event) => {
    if (!from) return;
    x = event.clientX - from.x;
    y = event.clientY - from.y;
    draw();
  });
  frame.addEventListener("pointerup", () => (from = null));
  frame.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[
      event.key
    ];
    if (!step) return;
    event.preventDefault();
    x += step[0]!;
    y += step[1]!;
    draw();
  });
  const range = h("input", {
    id: "crop-zoom",
    type: "range",
    min: "1",
    max: "3",
    step: "0.05",
    value: "1",
  });
  range.addEventListener("input", () => {
    zoom = Number(range.value);
    draw();
  });
  draw();
  const choice = await modal(t("Frame your photo"), (close) => [
    frame,
    h("div", { class: "field" }, h("label", { for: "crop-zoom" }, t("Zoom")), range),
    h(
      "div",
      { class: "form-actions" },
      h(
        "button",
        { class: "btn btn-primary", type: "button", click: () => close("yes") },
        t("Save photo"),
      ),
      h("button", { class: "btn", type: "button", click: () => close() }, t("Cancel")),
    ),
  ]);
  if (choice !== "yes") return null;
  const out = h("canvas", { width: String(SIZE), height: String(SIZE) });
  paint(out.getContext("2d")!, SIZE);
  for (const quality of [0.88, 0.75, 0.6, 0.4]) {
    const blob = await toBlob(out, quality);
    if (blob && blob.size <= MAX_BYTES) return blob;
  }
  return null;
}

/** A logo small enough to store, with any transparency kept. */
export async function shrinkLogo(file: Blob): Promise<Blob | null> {
  const picture = await decode(file);
  for (const longest of [512, 384, 256]) {
    const scale = Math.min(1, longest / Math.max(picture.width, picture.height));
    const canvas = h("canvas", {
      width: String(Math.max(1, Math.round(picture.width * scale))),
      height: String(Math.max(1, Math.round(picture.height * scale))),
    });
    canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (blob && blob.size <= 200 * 1024) return blob;
  }
  return null;
}
