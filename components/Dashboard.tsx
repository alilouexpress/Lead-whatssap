import React from 'react';
import { Contact, Language } from '../types';
import { translations, t as translate } from '../translations';
import { computeDashboardStats } from '../services/stats';
import { Users, Send, TrendingUp, Clock } from 'lucide-react';

interface DashboardProps {
  contacts: Contact[];
  lang: Language;
  t: (key: keyof typeof translations['en'], params?: any) => string;
  onNavigate: (view: any) => void;
}

const StatCard: React.FC<{ title: string; value: string | number; icon: React.ReactNode; color: string }> = ({ title, value, icon, color }) => (
  <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
    <div className={`w-14 h-14 rounded-xl flex items-center justify-center shrink-0 ${color}`}>
      {icon}
    </div>
    <div>
      <p className="text-slate-500 text-sm font-medium">{title}</p>
      <p className="text-3xl font-bold text-slate-800">{value}</p>
    </div>
  </div>
);

const Dashboard: React.FC<DashboardProps> = ({ contacts, lang, t, onNavigate }) => {
  const stats = computeDashboardStats(contacts);

  return (
    <div className="p-6 max-w-6xl mx-auto animate-fade-in">
      <div className="mb-8">
        <h2 className="text-3xl font-bold text-slate-800">{t('welcome')}</h2>
        <p className="text-slate-500 mt-1">{t('overview')}</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-10">
        <StatCard
          title={t('totalContacts')}
          value={stats.totalContacts}
          icon={<Users className="text-blue-600" size={24} />}
          color="bg-blue-50"
        />
        <StatCard
          title={t('messagesSent')}
          value={stats.messagesSent}
          icon={<Send className="text-teal-600" size={24} />}
          color="bg-teal-50"
        />
        <StatCard
          title={t('successRate')}
          value={stats.successRate}
          icon={<TrendingUp className="text-green-600" size={24} />}
          color="bg-green-50"
        />
        <StatCard
          title={t('timeSaved')}
          value={stats.timeSaved}
          icon={<Clock className="text-purple-600" size={24} />}
          color="bg-purple-50"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="bg-slate-900 rounded-2xl p-8 text-white relative overflow-hidden">
           <div className="relative z-10">
             <h3 className="text-2xl font-bold mb-4">{t('growBusiness')}</h3>
             <p className="text-slate-300 mb-6 leading-relaxed">
               {t('growDesc')}
             </p>
             <button 
               onClick={() => onNavigate('finder')}
               className="bg-teal-500 hover:bg-teal-400 text-white px-6 py-3 rounded-xl font-medium transition-colors"
             >
               {t('startSearching')}
             </button>
           </div>
           <div className="absolute -right-10 -bottom-10 opacity-10 rtl:right-auto rtl:-left-10 transform rtl:scale-x-[-1]">
             <Send size={300} />
           </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-6">
           <h3 className="font-bold text-lg text-slate-800 mb-4">{t('recentActivity')}</h3>
           <div className="space-y-4">
              {contacts.slice(0, 5).map(c => (
                <div key={c.id} className="flex items-center gap-3 pb-3 border-b border-slate-50 last:border-0 last:pb-0">
                  <div className="w-10 h-10 bg-slate-100 rounded-full flex items-center justify-center text-slate-500 text-sm font-bold shrink-0">
                    {c.name.charAt(0)}
                  </div>
                  <div>
                    <p className="font-medium text-slate-800">{t('added')} {c.name}</p>
                    <p className="text-xs text-slate-400">{t('fromFinder')}</p>
                  </div>
                  <div className="ms-auto text-xs text-slate-400">{t('justNow')}</div>
                </div>
              ))}
              {contacts.length === 0 && (
                <p className="text-slate-400 italic">{t('noActivity')}</p>
              )}
           </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
