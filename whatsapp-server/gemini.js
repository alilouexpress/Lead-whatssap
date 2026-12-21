/**
 * Server-side Gemini service
 * La clé API ne quitte JAMAIS ce processus — le frontend passe par ces fonctions.
 */

const { GoogleGenAI } = require('@google/genai');

/** Un quota Gemini épuisé se signale par un 429 ou RESOURCE_EXHAUSTED. */
const isQuotaError = (err) =>
  String(err?.message || '').includes('429') || String(err?.message || '').includes('RESOURCE_EXHAUSTED');

const getAiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY manquante. Ajoutez-la dans .env.local à la racine du projet.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
};

const processResponse = (rawText) => {
  let jsonString = rawText.trim();

  if (jsonString.includes('```')) {
    jsonString = jsonString.replace(/```json/g, '').replace(/```/g, '');
  }

  let rawLeads = [];
  try {
    rawLeads = JSON.parse(jsonString);
  } catch (parseError) {
    const firstBracket = rawText.indexOf('[');
    const lastBracket = rawText.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket !== -1) {
      try {
        jsonString = rawText.substring(firstBracket, lastBracket + 1);
        rawLeads = JSON.parse(jsonString);
      } catch (e) {
        console.error('Secondary parse failed');
      }
    }
  }

  if (!Array.isArray(rawLeads)) {
    return [];
  }

  return rawLeads.map((lead) => ({
    id: require('crypto').randomUUID(),
    name: lead.name || 'Unknown Business',
    phone: lead.phone || '',
    address: lead.address || '',
    category: lead.category || 'Uncategorized',
    source: 'ai-search',
    status: 'new',
  }));
};

const findBusinessLeads = async (term, location, page = 1, coordinates) => {
  const ai = getAiClient();

  const prompt = `You are a data extraction assistant. Find a list of real business leads for "${term}" in or near "${location}". 
  Use your knowledge/search tools to find and verify their existence and contact details.
  
  This is Batch #${page} of the search. Try to find as many leads as possible (e.g., 20 or more) that are distinct from previous batches if applicable.
  
  CRITICAL OUTPUT INSTRUCTION:
  You must return the result ONLY as a valid JSON array.
  
  The JSON objects should have these fields:
  - "name": String (Business Name)
  - "phone": String (Phone number if available, else empty string)
  - "address": String (Full address)
  - "category": String (e.g., Dentists, Marketing Agency)
  
  Do not include any conversational text outside the JSON.
  `;

  // Tentative 1 : outil Google Maps
  try {
    const toolConfig = { tools: [{ googleMaps: {} }] };
    if (coordinates) {
      toolConfig.toolConfig = {
        retrievalConfig: {
          latLng: { latitude: coordinates.lat, longitude: coordinates.lng },
        },
      };
    }
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash',
      contents: prompt,
      config: toolConfig,
    });
    return processResponse(response.text || '[]');
  } catch (mapError) {
    console.warn('Google Maps tool failed, falling back to Google Search grounding:', mapError.message);
  }

  // Tentative 2 : Google Search grounding
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash',
      contents: prompt,
      config: { tools: [{ googleSearch: {} }] },
    });
    return processResponse(response.text || '[]');
  } catch (searchError) {
    console.warn('Google Search grounding failed:', searchError.message);
    if (isQuotaError(searchError)) {
      const err = new Error('Quota Gemini épuisé. Attendez quelques minutes ou utilisez une clé API permanente (AIzaSy...).');
      err.status = 429;
      throw err;
    }
    // On propage plutôt que de générer sans recherche : le modèle inventerait de faux numéros.
    throw searchError;
  }
};

const improveMessage = async (currentText, tone) => {
  const ai = getAiClient();

  const prompt = `Rewrite the following message to be more ${tone}. Keep the placeholders like {name} intact.
  
  Message: "${currentText}"
  
  Return only the rewritten message text.`;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash',
      contents: prompt,
    });
    return response.text || currentText;
  } catch (error) {
    console.error('Error rewriting message:', error);
    return currentText;
  }
};

module.exports = { findBusinessLeads, improveMessage };
