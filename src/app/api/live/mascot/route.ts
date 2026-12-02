import { NextResponse } from "next/server";
import {
  clearCustomMascot,
  DEFAULT_MASCOT_PUBLIC,
  hasCustomMascot,
  MAX_MASCOT_BYTES,
  readMascotMeta,
  saveCustomMascot,
} from "@/lib/live/mascotStorage";
import { MASCOT_ANIM_OPTIONS } from "@/lib/live/mascotAnims";

/** Status do modelo ativo (default Ornn ou upload). */
export async function GET() {
  try {
    const custom = hasCustomMascot();
    const meta = custom ? await readMascotMeta() : null;
    const version = meta?.uploadedAt ?? "default";
    const animations =
      meta?.animations?.length && meta.animations.length > 0
        ? meta.animations
        : MASCOT_ANIM_OPTIONS.map((o) => o.id);

    return NextResponse.json({
      custom,
      fileName: custom ? meta?.originalName ?? "active.glb" : "ornn.glb",
      sizeBytes: custom ? meta?.sizeBytes ?? null : null,
      uploadedAt: meta?.uploadedAt ?? null,
      modelUrl: custom
        ? `/api/live/mascot/file?v=${encodeURIComponent(version)}`
        : DEFAULT_MASCOT_PUBLIC,
      animations,
      downloadHelpUrl: "https://modelviewer.lol/champions",
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { error: "Falha ao ler mascote" },
      { status: 500 },
    );
  }
}

/** Upload .glb (substitui o ativo). */
export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Envie o campo file (.glb)" },
        { status: 400 },
      );
    }
    const name = file.name || "mascot.glb";
    if (!name.toLowerCase().endsWith(".glb")) {
      return NextResponse.json(
        { error: "Só .glb é aceito" },
        { status: 400 },
      );
    }
    if (file.size <= 0 || file.size > MAX_MASCOT_BYTES) {
      return NextResponse.json(
        {
          error: `Arquivo inválido (máx. ${Math.round(MAX_MASCOT_BYTES / (1024 * 1024))} MB)`,
        },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.toString("utf8", 0, 4) !== "glTF") {
      return NextResponse.json(
        { error: "Arquivo não parece um GLB válido" },
        { status: 400 },
      );
    }

    const meta = await saveCustomMascot({
      buffer,
      originalName: name,
    });

    return NextResponse.json({
      ok: true,
      custom: true,
      fileName: meta.originalName,
      sizeBytes: meta.sizeBytes,
      uploadedAt: meta.uploadedAt,
      animations: meta.animations,
      modelUrl: `/api/live/mascot/file?v=${encodeURIComponent(meta.uploadedAt)}`,
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { error: "Falha no upload do mascote" },
      { status: 500 },
    );
  }
}

/** Volta para o Ornn padrão. */
export async function DELETE() {
  try {
    await clearCustomMascot();
    return NextResponse.json({
      ok: true,
      custom: false,
      modelUrl: DEFAULT_MASCOT_PUBLIC,
      animations: MASCOT_ANIM_OPTIONS.map((o) => o.id),
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { error: "Falha ao restaurar mascote padrão" },
      { status: 500 },
    );
  }
}
