// Gemini reading page files. The key an Admin saved in AI settings wins over the server's own.
export async function readPages({ savedKey, files, question, tag, tokens = 32768, wait = 150000, refuse }) {
  const apiKey = String(savedKey || process.env.GOOGLE_AI_API_KEY || '').trim();
  if (!apiKey) refuse('No Gemini key is set. Add it in AI settings first.');
  let res;
  try {
    res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent', {
      method: 'POST',
      headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [...files.flatMap((f, i) => [{ text: `Page ${i + 1}:` }, { inline_data: { mime_type: f.type, data: f.data } }]), { text: question }] }],
        generationConfig: { temperature: 0, maxOutputTokens: tokens, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(wait),
    });
  } catch (e) {
    console.error(`[${tag}] Gemini`, e.message);
    refuse('Gemini did not answer in time. Try fewer pages.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`[${tag}] Gemini`, res.status, data.error && data.error.message);
    refuse(res.status === 429 ? 'Gemini is busy or its daily limit is used up. Try again later.' : `Gemini could not read the files (error ${res.status}).`);
  }
  const first = data.candidates && data.candidates[0];
  if (first && first.finishReason === 'MAX_TOKENS') refuse('There is too much to read at once. Send fewer pages.');
  return ((first && first.content && first.content.parts) || []).map(p => p.text || '').join('');
}
