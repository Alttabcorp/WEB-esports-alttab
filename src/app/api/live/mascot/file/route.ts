import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";
import {
  DEFAULT_MASCOT_PUBLIC,
  hasCustomMascot,
  readCustomMascotFile,
} from "@/lib/live/mascotStorage";

/** Serve o GLB ativo (upload) ou o Ornn padrão em /public. */
export async function GET() {
  try {
    if (hasCustomMascot()) {
      const file = await readCustomMascotFile();
      if (!file) {
        return NextResponse.json({ error: "Arquivo ausente" }, { status: 404 });
      }
      return new NextResponse(new Uint8Array(file.buffer), {
        status: 200,
        headers: {
          "Content-Type": "model/gltf-binary",
          "Cache-Control": "public, max-age=60",
          "Content-Length": String(file.buffer.length),
        },
      });
    }

    const publicPath = path.join(
      process.cwd(),
      "public",
      DEFAULT_MASCOT_PUBLIC.replace(/^\//, ""),
    );
    const buffer = await readFile(publicPath);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "model/gltf-binary",
        "Cache-Control": "public, max-age=3600",
        "Content-Length": String(buffer.length),
      },
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { error: "Falha ao servir modelo" },
      { status: 500 },
    );
  }
}
