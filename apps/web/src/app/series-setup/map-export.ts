// Saves the scenario map, as currently shown (zoom included), as a PNG file.

const EXPORT_SIZE = 1200;

async function asDataUrl(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** The map as a PNG data URL. */
export async function mapPngDataUrl(svg: SVGSVGElement): Promise<string> {
  // A canvas can only draw the SVG if its images (minimap, champion tiles) are embedded, not linked.
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const cache = new Map<string, Promise<string>>();
  await Promise.all(
    [...clone.querySelectorAll("image")].map(async (image) => {
      const href = image.getAttribute("href");
      if (!href || href.startsWith("data:")) return;
      if (!cache.has(href)) cache.set(href, asDataUrl(href));
      image.setAttribute("href", await cache.get(href)!);
    }),
  );
  clone.setAttribute("width", String(EXPORT_SIZE));
  clone.setAttribute("height", String(EXPORT_SIZE));
  clone.setAttribute("font-family", "Arial, Helvetica, sans-serif");

  const svgUrl = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The map could not be drawn."));
      image.src = svgUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = EXPORT_SIZE;
    canvas.height = EXPORT_SIZE;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser cannot export images.");
    context.fillStyle = "#0a1424";
    context.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
    context.drawImage(image, 0, 0, EXPORT_SIZE, EXPORT_SIZE);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export async function downloadMapPng(svg: SVGSVGElement, fileName: string): Promise<void> {
  const link = document.createElement("a");
  link.download = fileName;
  link.href = await mapPngDataUrl(svg);
  link.click();
}
