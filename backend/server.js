require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, '..')));

app.post('/api/consumos/extraer', async (req, res) => {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    if (!apiKey) {
      return res.status(500).json({ error: 'Falta GEMINI_API_KEY en backend/.env' });
    }

    const { imageBase64 } = req.body || {};
    const match = (imageBase64 || '').match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
    if (!match) {
      return res.status(400).json({ error: 'Imagen inválida.' });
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

    const prompt =
      'Analiza esta fotografía de hoja de consumo, guía de entrega o planilla quirúrgica (impresa o manuscrita). ' +
      'Extrae ÚNICAMENTE las filas de insumos, implantes, tornillos o equipos. ' +
      'Ignora encabezados, títulos como GUIA DE ENTREGA, RUT, firmas, totales y pies de página. ' +
      'Aísla el nombre limpio del producto (por ejemplo: "Batería para Motor Ruijin" o "Tornillos canulados o sin cabeza de 2,5 mm") sin mezclar columnas vecinas. ' +
      'Si código, lote o cantidad son dudosos o ilegibles, marca consumido="Por revisar", requiere_revision=true y explica brevemente en nota_revision.';

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const geminiRes = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ inlineData: { mimeType, data: base64Data } }, { text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema,
        },
      }),
    });

    if (!geminiRes.ok) {
      const detail = await geminiRes.text();
      return res.status(geminiRes.status).json({ error: detail });
    }

    const payload = await geminiRes.json();
    const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return res.status(500).json({ error: 'Respuesta vacía de Gemini' });
    }

    res.json(JSON.parse(rawText));
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Servidor listo en http://localhost:${port}`));
