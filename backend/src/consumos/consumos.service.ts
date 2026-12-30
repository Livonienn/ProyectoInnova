import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';

export interface ItemConsumoExtraido {
  codigo: string;
  nombre: string;
  lote: string;
  cantidad: number | null;
  consumido: 'Sí' | 'No' | 'Por revisar';
  requiere_revision: boolean;
  nota_revision: string;
}

export interface ResultadoExtraccionConsumo {
  documento_tipo: string;
  items: ItemConsumoExtraido[];
}

@Injectable()
export class ConsumosService {
  private readonly model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

  async extraerDesdeImagen(imageBase64: string): Promise<ResultadoExtraccionConsumo> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new InternalServerErrorException('Falta configurar GEMINI_API_KEY en el servidor.');
    }

    const match = (imageBase64 || '').match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
    if (!match) {
      throw new BadRequestException('Imagen inválida. Usa JPEG, PNG o WEBP en base64.');
    }

    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const base64Data = match[2];

    const responseSchema = {
      type: 'OBJECT',
      properties: {
        documento_tipo: { type: 'STRING' },
        items: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              codigo: { type: 'STRING' },
              nombre: { type: 'STRING' },
              lote: { type: 'STRING' },
              cantidad: { type: 'NUMBER', nullable: true },
              consumido: { type: 'STRING', enum: ['Sí', 'No', 'Por revisar'] },
              requiere_revision: { type: 'BOOLEAN' },
              nota_revision: { type: 'STRING' },
            },
            required: ['codigo', 'nombre', 'lote', 'cantidad', 'consumido', 'requiere_revision', 'nota_revision'],
          },
        },
      },
      required: ['documento_tipo', 'items'],
    };

    const prompt = [
      'Analiza esta fotografía de hoja de consumo, guía de entrega o planilla quirúrgica (impresa o manuscrita).',
      'Extrae ÚNICAMENTE las filas de insumos, implantes, tornillos o equipos.',
      'Ignora encabezados, títulos como GUIA DE ENTREGA, RUT, firmas, totales y pies de página.',
      'Aísla el nombre limpio del producto (por ejemplo: "Batería para Motor Ruijin" o "Tornillos canulados o sin cabeza de 2,5 mm") sin mezclar columnas vecinas.',
      'Si código, lote o cantidad son dudosos o ilegibles, marca consumido="Por revisar", requiere_revision=true y explica brevemente en nota_revision.',
    ].join(' ');

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType, data: base64Data } },
              { text: prompt },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema,
        },
      }),
    });

    if (!res.ok) {
      const detail = await res.text();
      throw new InternalServerErrorException(`Error Gemini (${res.status}): ${detail}`);
    }

    const payload = await res.json();
    const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      throw new InternalServerErrorException('Gemini no devolvió contenido estructurado.');
    }

    const parsed = JSON.parse(rawText) as ResultadoExtraccionConsumo;
    return {
      documento_tipo: String(parsed.documento_tipo || 'Documento de consumo'),
      items: Array.isArray(parsed.items)
        ? parsed.items.map((it) => ({
            codigo: String(it.codigo || '').trim(),
            nombre: String(it.nombre || '').trim(),
            lote: String(it.lote || '').trim(),
            cantidad: typeof it.cantidad === 'number' && Number.isFinite(it.cantidad) ? it.cantidad : null,
            consumido: ['Sí', 'No', 'Por revisar'].includes(it.consumido) ? it.consumido : 'Por revisar',
            requiere_revision: Boolean(it.requiere_revision),
            nota_revision: String(it.nota_revision || '').trim(),
          }))
        : [],
    };
  }
}