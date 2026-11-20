// Narrow declaration for the Sharp API surface used here. Sharp 0.35.x exposes its runtime
// entry through package exports but omits a matching `types` condition for NodeNext resolution.
declare module "sharp" {
  type InputOptions = {
    animated?: boolean;
    failOn?: "none" | "truncated" | "error" | "warning";
    limitInputPixels?: number;
  };

  type OutputInfo = { width: number; height: number };
  type OutputBuffer = { data: Buffer; info: OutputInfo };
  type SharpImage = {
    metadata(): Promise<{
      format?: string;
      pages?: number;
      width?: number;
      height?: number;
      exif?: Buffer;
    }>;
    rotate(): SharpImage;
    resize(options: {
      width: number;
      height: number;
      fit: "inside";
      withoutEnlargement: boolean;
    }): SharpImage;
    webp(options: { quality: number; effort: number }): SharpImage;
    png(options: { compressionLevel: number; adaptiveFiltering: boolean }): SharpImage;
    toBuffer(options: { resolveWithObject: true }): Promise<OutputBuffer>;
  };

  export default function sharp(input: Buffer, options?: InputOptions): SharpImage;
}
