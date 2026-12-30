const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');

const app = express();
app.use(express.json({ limit: '15mb' }));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, '..', 'farias.html')));

app.post('/api/mio/extraer', async (req, res) => {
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
        clinica: { type: 'STRING' },
        nombre_paciente: { type: 'STRING' },
        apellido_doctor: { type: 'STRING' },
        fecha: { type: 'STRING' },
        referencias: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: { tipo: { type: 'STRING' }, numero: { type: 'STRING' } },
            required: ['tipo', 'numero'],
          },
        },
        items: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              codigo: { type: 'STRING' },
              nombre: { type: 'STRING' },
              cantidad: { type: 'NUMBER', nullable: true },
              notas_adicionales: { type: 'STRING' },
              requiere_revision: { type: 'BOOLEAN' },
            },
            required: ['codigo', 'nombre', 'cantidad', 'notas_adicionales', 'requiere_revision'],
          },
        },
      },
      required: ['documento_tipo', 'clinica', 'nombre_paciente', 'apellido_doctor', 'fecha', 'referencias', 'items'],
    };

    const prompt =
      'Analiza esta fotografía de hoja de consumo, guía de entrega o planilla quirúrgica (impresa o manuscrita). ' +
      'En items extrae ÚNICAMENTE las filas de insumos, implantes, tornillos o equipos. ' +
      'Además, lee del encabezado o del resto del documento: clinica (nombre de la clínica u hospital), nombre_paciente (nombre completo), ' +
      'apellido_doctor (solo el primer apellido del doctor, sin nombres ni el título Dr. o Dra.) y fecha en formato dd-mm-aa. ' +
      'En referencias incluye solo los identificadores que aparezcan con su número o código, como Guía, EPI, Licitación, Admisión u otro similar (tipo y numero). ' +
      'No inventes: si un dato no está o no se lee, déjalo como texto vacío, y si no hay referencias, deja la lista vacía. ' +
      'No incluyas como items los encabezados, títulos, RUT, firmas, totales ni pies de página. ' +
      'Aísla el nombre limpio del producto (por ejemplo: "Batería para Motor Ruijin" o "Tornillos canulados o sin cabeza de 2,5 mm") sin mezclar columnas vecinas. ' +
      'Cada item lleva codigo, nombre y cantidad. Todo otro dato de esa fila (lote, vencimiento, medida, observaciones, etc.) va en notas_adicionales. ' +
      'Si el codigo, el nombre o la cantidad son dudosos o ilegibles, marca requiere_revision=true y explica por qué en notas_adicionales.';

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

const port = process.env.PORT_MIO || 3001;
app.listen(port, () => console.log(`Servidor listo en http://localhost:${port}`));
