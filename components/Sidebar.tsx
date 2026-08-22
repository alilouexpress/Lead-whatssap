import React from 'react';
import { ViewState, Language } from '../types';
import { LayoutDashboard, Search, Users, Send, Settings, MessageSquareText } from 'lucide-react';
import { translations, t as translate } from '../translations';

// WhatsApp icon SVG inline (Lucide doesn't have official WA icon)
const WhatsAppIcon: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
  </svg>
);

interface SidebarProps {
  currentView: ViewState;
  onChangeView: (view: ViewState) => void;
  lang: Language;
  t: (key: keyof typeof translations['en']) => string;
}

const Sidebar: React.FC<SidebarProps> = ({ currentView, onChangeView, lang, t }) => {
  const navItems: { id: ViewState; label: string; icon: React.ReactNode; badge?: string }[] = [
    { id: 'dashboard', label: t('dashboard'), icon: <LayoutDashboard size={20} /> },
    { id: 'finder', label: t('finder'), icon: <Search size={20} /> },
    { id: 'contacts', label: t('contacts'), icon: <Users size={20} /> },
    { id: 'campaigns', label: t('campaigns'), icon: <Send size={20} /> },
    {
      id: 'whatsapp',
      label: lang === 'ar' ? 'واتساب' : lang === 'fr' ? 'WhatsApp' : 'WhatsApp',
      icon: <WhatsAppIcon size={20} />,
      badge: 'NEW',
    },
  ];

  return (
    <div className="w-20 lg:w-64 bg-slate-900 text-white flex flex-col h-screen transition-all duration-300">
      <div className="p-4 flex items-center justify-center lg:justify-start gap-3 border-b border-slate-800 h-16">
        <div className="w-8 h-8 bg-teal-500 rounded-lg flex items-center justify-center shrink-0">
          <MessageSquareText size={20} className="text-white" />
        </div>
        <span className="font-bold text-xl hidden lg:block tracking-tight">{t('appTitle')}</span>
      </div>

      <nav className="flex-1 py-6 flex flex-col gap-2 px-2">
        {navItems.map((item) => (
          <button
            key={item.id}
            onClick={() => onChangeView(item.id)}
            className={`flex items-center gap-3 px-3 py-3 rounded-xl transition-colors ${
              currentView === item.id
                ? 'bg-teal-600 text-white shadow-lg shadow-teal-900/20'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
            }`}
          >
            <span className="shrink-0">{item.icon}</span>
            <span className="hidden lg:flex lg:flex-1 items-center justify-between font-medium text-start">
              {item.label}
              {item.badge && (
                <span className="text-[10px] bg-green-500 text-white px-1.5 py-0.5 rounded-full font-bold leading-none">
                  {item.badge}
                </span>
              )}
            </span>
          </button>
        ))}
      </nav>

      <div className="p-4 border-t border-slate-800">
         <button
            onClick={() => onChangeView('settings')}
            className={`flex items-center gap-3 px-3 py-3 w-full rounded-xl transition-colors ${
              currentView === 'settings'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
            }`}
          >
          <Settings size={20} />
          <span className="hidden lg:block font-medium text-start">{t('settings')}</span>
        </button>
      </div>
    </div>
  );
};

export default Sidebar;
