
import { GoogleGenAI } from "@google/genai";
import { Contact } from "../types";

const getAiClient = () => {
  const apiKey = process.env.API_KEY;
  if (!apiKey) {
    throw new Error("API Key not found in environment variables.");
  }
  return new GoogleGenAI({ 
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      }
    }
  });
};

const processResponse = (rawText: string): Contact[] => {
  // Clean up markdown formatting to extract valid JSON
  let jsonString = rawText.trim();
  
  // Remove markdown code blocks if present
  if (jsonString.includes("```")) {
     jsonString = jsonString.replace(/```json/g, "").replace(/```/g, "");
  }

  let rawLeads: any[] = [];
  try {
    rawLeads = JSON.parse(jsonString);
  } catch (parseError) {
    console.warn("Failed to parse AI response as JSON directly, trying loose extraction", rawText);
    // Fallback: try to find the first [ and last ]
    const firstBracket = rawText.indexOf('[');
    const lastBracket = rawText.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket !== -1) {
        try {
           jsonString = rawText.substring(firstBracket, lastBracket + 1);
           rawLeads = JSON.parse(jsonString);
        } catch(e) {
           console.error("Secondary parse failed");
        }
    }
  }

  if (!Array.isArray(rawLeads)) {
    return [];
  }

  // Transform to our Contact type
  return rawLeads.map((lead: any) => ({
    id: crypto.randomUUID(),
    name: lead.name || "Unknown Business",
    phone: lead.phone || "",
    address: lead.address || "",
    category: lead.category || "Uncategorized",
    source: 'ai-search',
    status: 'new'
  }));
};

export const findBusinessLeads = async (
  term: string, 
  location: string, 
  page: number = 1,
  coordinates?: { lat: number; lng: number }
): Promise<Contact[]> => {
  const ai = getAiClient();
  
  // Prompt optimized to ask for JSON structure clearly
  let prompt = `You are a data extraction assistant. Find a list of real business leads for "${term}" in or near "${location}". 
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

  // First Attempt: Google Maps tool
  try {
    const toolConfig: any = {
      tools: [{ googleMaps: {} }],
    };

    if (coordinates) {
      toolConfig.toolConfig = {
        retrievalConfig: {
          latLng: {
            latitude: coordinates.lat,
            longitude: coordinates.lng
          }
        }
      };
    }

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: toolConfig,
    });

    return processResponse(response.text || "[]");
  } catch (mapError: any) {
    console.warn("Google Maps tool failed or permission denied, falling back to Google Search grounding", mapError);
    
    // Second Attempt: Google Search tool (free and widely available)
    try {
      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }]
        },
      });

      return processResponse(response.text || "[]");
    } catch (searchError: any) {
      console.warn("Google Search tool failed, falling back to standard text generation", searchError);
      
      // Third Attempt: No tools (standard text generation)
      try {
        const response = await ai.models.generateContent({
          model: "gemini-3.5-flash",
          contents: prompt,
        });

        return processResponse(response.text || "[]");
      } catch (genError: any) {
        console.error("All fallback attempts failed in findBusinessLeads:", genError);
        throw genError;
      }
    }
  }
};

export const improveMessage = async (currentText: string, tone: 'professional' | 'friendly' | 'persuasive'): Promise<string> => {
  const ai = getAiClient();
  
  const prompt = `Rewrite the following message to be more ${tone}. Keep the placeholders like {name} intact.
  
  Message: "${currentText}"
  
  Return only the rewritten message text.`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
    });
    return response.text || currentText;
  } catch (error) {
    console.error("Error rewriting message:", error);
    return currentText;
  }
};
