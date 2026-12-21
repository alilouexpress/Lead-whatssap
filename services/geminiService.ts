
import { Contact } from "../types";
import { SERVER, authHeaders } from "./apiConfig";

const processResponse = (leads: any[]): Contact[] => {
  if (!Array.isArray(leads)) return [];
  return leads.map((lead) => ({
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
  const res = await fetch(`${SERVER}/gemini/find-leads`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ term, location, page, coordinates }),
  });

  const data = await res.json().catch(() => null);

  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Échec de la recherche IA.');
  }

  return processResponse(data.leads || []);
};

export const improveMessage = async (currentText: string, tone: 'professional' | 'friendly' | 'persuasive'): Promise<string> => {
  try {
    const res = await fetch(`${SERVER}/gemini/improve-message`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ text: currentText, tone }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return currentText;
    return data.text || currentText;
  } catch (error) {
    console.error('Error rewriting message:', error);
    return currentText;
  }
};
