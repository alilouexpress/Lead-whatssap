
export interface Contact {
  id: string;
  name: string;
  phone: string;
  address?: string;
  category?: string;
  notes?: string;
  source: 'manual' | 'ai-search';
  status?: ContactStatus;
}

export type ContactStatus = 'new' | 'contacted' | 'interested' | 'converted' | 'do_not_contact';

export interface Attachment {
  id: string;
  name: string;
  type: 'image' | 'document';
  data: string; // Base64 data URL
  mimeType: string;
}

export interface MessageTemplate {
  id: string;
  title: string;
  content: string;
  attachments?: Attachment[];
}

export interface Campaign {
  id: string;
  name: string;
  status: 'draft' | 'sending' | 'paused' | 'completed' | 'failed';
  templateId: string;
  contactIds: string[];
  sentCount: number;
  totalCount: number;
  createdAt: number;
}

export interface LeadSearchQuery {
  term: string;
  location: string;
}

export type ViewState = 'dashboard' | 'finder' | 'contacts' | 'campaigns' | 'whatsapp' | 'settings';

export type Language = 'en' | 'fr' | 'ar';
