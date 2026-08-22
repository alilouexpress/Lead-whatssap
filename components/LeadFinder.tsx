
import React, { useState, useRef, useEffect } from 'react';
import { Search, MapPin, Loader2, Plus, AlertCircle, Save, Eye, X, Phone, Globe, StopCircle, Map as MapIcon, Navigation } from 'lucide-react';
import { findBusinessLeads } from '../services/geminiService';
import { Contact, Language } from '../types';
import { translations } from '../translations';

// Declare Leaflet global
declare const L: any;

interface LeadFinderProps {
  onAddContacts: (contacts: Contact[]) => void;
  lang: Language;
  t: (key: keyof typeof translations['en'], params?: any) => string;
}

const LeadFinder: React.FC<LeadFinderProps> = ({ onAddContacts, lang, t }) => {
  const [term, setTerm] = useState('');
  const [location, setLocation] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [results, setResults] = useState<Contact[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [viewingContact, setViewingContact] = useState<Contact | null>(null);
  const [showMap, setShowMap] = useState(true);
  
  // Ref to control the loop
  const stopSignal = useRef(false);
  const mapRef = useRef<any>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const searchCoordinates = useRef<{lat: number, lng: number} | undefined>(undefined);

  // Initialize Map
  useEffect(() => {
    if (showMap && mapContainerRef.current && !mapRef.current) {
        // Default to a central location (e.g., Paris) or use Geolocation if permitted
        const defaultLat = 48.8566;
        const defaultLng = 2.3522;
        
        mapRef.current = L.map(mapContainerRef.current).setView([defaultLat, defaultLng], 13);
        
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        }).addTo(mapRef.current);

        // Add crosshair marker to center
        const crosshairIcon = L.divIcon({
            className: 'custom-div-icon',
            html: "<div style='background-color: transparent; width: 24px; height: 24px; border-left: 2px solid #0f766e; border-top: 2px solid #0f766e; position: absolute; top: 0; left: 0;'></div><div style='background-color: transparent; width: 24px; height: 24px; border-right: 2px solid #0f766e; border-bottom: 2px solid #0f766e; position: absolute; bottom: 0; right: 0;'></div><div style='position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 4px; height: 4px; background-color: #0f766e; border-radius: 50%;'></div>",
            iconSize: [24, 24],
            iconAnchor: [12, 12]
        });

        const centerMarker = L.marker(mapRef.current.getCenter(), {
             icon: crosshairIcon,
             interactive: false,
             zIndexOffset: 1000
        }).addTo(mapRef.current);

        mapRef.current.on('move', () => {
            const center = mapRef.current.getCenter();
            centerMarker.setLatLng(center);
            searchCoordinates.current = { lat: center.lat, lng: center.lng };
        });

        // Click to move functionality (Select place)
        mapRef.current.on('click', (e: any) => {
            mapRef.current.flyTo(e.latlng, mapRef.current.getZoom());
        });
        
        // Initial set
        const center = mapRef.current.getCenter();
        searchCoordinates.current = { lat: center.lat, lng: center.lng };

        // Try to get user location
        if (navigator.geolocation) {
             navigator.geolocation.getCurrentPosition((pos) => {
                 if(mapRef.current) {
                     mapRef.current.setView([pos.coords.latitude, pos.coords.longitude], 13);
                 }
             });
        }
    }

    return () => {
        // Cleanup if component unmounts
    }
  }, [showMap]);

  const searchLocationOnMap = async () => {
    if(!location || !showMap || !mapRef.current) return;
    
    // Using OpenStreetMap Nominatim for free geocoding
    try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(location)}`);
        const data = await res.json();
        if(data && data.length > 0) {
            const { lat, lon } = data[0];
            mapRef.current.flyTo([parseFloat(lat), parseFloat(lon)], 13);
        } else {
            alert("Location not found on map.");
        }
    } catch(e) {
        console.error("Geocoding error", e);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!term) return;

    setIsLoading(true);
    stopSignal.current = false;
    setError(null);
    setResults([]);
    setSelectedIds(new Set());

    let page = 1;
    const seenKeys = new Set<string>();
    
    // If map is active, prioritize map coordinates, otherwise fallback to text location if provided
    const useCoords = showMap ? searchCoordinates.current : undefined;
    const locString = location || (useCoords ? "Nearby" : "Global");

    try {
      while (!stopSignal.current) {
        // Fetch batch
        const leads = await findBusinessLeads(term, locString, page, useCoords);
        
        if (leads.length === 0) {
            break;
        }

        const uniqueNewLeads: Contact[] = [];
        
        for (const lead of leads) {
            const key = `${lead.name.toLowerCase()}|${lead.address?.toLowerCase() || ''}`;
            if (!seenKeys.has(key)) {
                seenKeys.add(key);
                uniqueNewLeads.push(lead);
            }
        }

        if (uniqueNewLeads.length > 0) {
            setResults(prev => [...prev, ...uniqueNewLeads]);
        } else {
            if (leads.length < 5) break; 
        }

        page++;
        // Safety break for loop
        if(page > 10) break; 
      }
    } catch (err: any) {
      setError(err.message || t('errorFetch'));
    } finally {
      setIsLoading(false);
      stopSignal.current = false;
    }
  };

  const handleStop = () => {
      stopSignal.current = true;
  };

  const toggleSelection = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const handleSave = () => {
    const toSave = results.filter(r => selectedIds.has(r.id));
    onAddContacts(toSave);
    setResults([]);
    setSelectedIds(new Set());
    setTerm('');
    alert(t('savedAlert', { count: toSave.length }));
  };

  const handleSaveAll = () => {
    onAddContacts(results);
    alert(t('savedAlert', { count: results.length }));
    setResults([]);
    setSelectedIds(new Set());
    setTerm('');
  };

  return (
    <div className="p-6 max-w-5xl mx-auto animate-fade-in h-full flex flex-col">
      <div className="mb-6 flex justify-between items-end">
        <div>
           <h2 className="text-2xl font-bold text-slate-800 mb-1">{t('findLeads')}</h2>
           <p className="text-slate-500">{t('findLeadsDesc')}</p>
        </div>
        <button 
          type="button"
          onClick={() => setShowMap(!showMap)}
          className="flex items-center gap-2 text-sm text-teal-600 font-medium hover:text-teal-700"
        >
          <MapIcon size={16} /> {showMap ? t('hideMap') : t('showMap')}
        </button>
      </div>

      <div className="flex flex-col lg:flex-row gap-6 mb-6">
        {/* Search Panel */}
        <div className="flex-1 space-y-4">
             <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
                <form onSubmit={handleSearch} className="flex flex-col gap-4">
                  <div className="relative">
                    <div className="absolute top-1/2 -translate-y-1/2 text-slate-400 start-3">
                       <Search size={18} />
                    </div>
                    <input
                      type="text"
                      value={term}
                      onChange={(e) => setTerm(e.target.value)}
                      placeholder={t('searchPlaceholder')}
                      className="w-full ps-10 pe-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-transparent outline-none transition-all"
                    />
                  </div>
                  
                  {/* Location Input - Always Visible now */}
                  <div className="relative flex gap-2">
                    <div className="relative flex-1">
                        <div className="absolute top-1/2 -translate-y-1/2 text-slate-400 start-3">
                            <MapPin size={18} />
                        </div>
                        <input
                            type="text"
                            value={location}
                            onChange={(e) => setLocation(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && showMap) {
                                    e.preventDefault();
                                    searchLocationOnMap();
                                }
                            }}
                            placeholder={t('locationPlaceholder')}
                            className="w-full ps-10 pe-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-teal-500 focus:border-transparent outline-none transition-all"
                        />
                    </div>
                    {showMap && (
                        <button
                            type="button"
                            onClick={searchLocationOnMap}
                            title="Go to location on Map"
                            className="px-4 py-3 bg-slate-100 hover:bg-teal-100 text-slate-600 hover:text-teal-700 rounded-xl border border-slate-200 transition-colors"
                        >
                            <Navigation size={20} />
                        </button>
                    )}
                  </div>
                  
                  {isLoading ? (
                     <button
                       type="button"
                       onClick={handleStop}
                       className="bg-red-500 hover:bg-red-600 text-white font-medium px-8 py-3 rounded-xl transition-colors flex items-center justify-center gap-2 animate-pulse w-full"
                     >
                       <StopCircle size={20} />
                       <span>{t('stopSearch')}</span>
                     </button>
                  ) : (
                     <button
                        type="submit"
                        disabled={!term}
                        className="bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-medium px-8 py-3 rounded-xl transition-colors flex items-center justify-center gap-2 w-full"
                      >
                        <Search size={20} />
                        <span>{t('searchButton')}</span>
                      </button>
                  )}
                </form>
             </div>
             
             {error && (
                <div className="bg-red-50 text-red-600 p-4 rounded-xl flex items-center gap-3 border border-red-100">
                  <AlertCircle size={20} />
                  <span>{error}</span>
                </div>
             )}
        </div>

        {/* Map Panel */}
        {showMap && (
           <div className="flex-1 h-64 lg:h-auto min-h-[300px] bg-slate-100 rounded-2xl overflow-hidden border border-slate-200 relative shadow-inner group">
               <div ref={mapContainerRef} className="w-full h-full z-0" id="map" />
               <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-white/90 backdrop-blur px-4 py-2 rounded-full shadow text-xs font-medium text-slate-600 z-[1000] pointer-events-none transition-opacity group-hover:opacity-0">
                  {t('mapInstruction')}
               </div>
               <div className="absolute bottom-4 left-4 bg-white/90 backdrop-blur px-3 py-1.5 rounded-lg shadow text-xs font-bold text-teal-700 z-[1000] border border-teal-100 flex items-center gap-2">
                   <div className="w-2 h-2 rounded-full bg-teal-600 animate-pulse"></div>
                   Target Selected
               </div>
           </div>
        )}
      </div>

      {results.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
                <h3 className="font-semibold text-slate-700">{t('foundResults', { count: results.length })}</h3>
                {isLoading && <Loader2 size={16} className="text-teal-500 animate-spin" />}
            </div>
            <div className="flex gap-2">
                <button
                onClick={handleSaveAll}
                className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors"
                >
                <Save size={16} />
                {t('saveAll')}
                </button>
                <button
                onClick={handleSave}
                disabled={selectedIds.size === 0}
                className="bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 disabled:opacity-50 transition-colors"
                >
                <Save size={16} />
                {t('saveSelected', { count: selectedIds.size })}
                </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pb-20">
            {results.map((lead) => (
              <div
                key={lead.id}
                onClick={() => toggleSelection(lead.id)}
                className={`cursor-pointer p-4 rounded-xl border transition-all ${
                  selectedIds.has(lead.id)
                    ? 'bg-teal-50 border-teal-500 ring-1 ring-teal-500'
                    : 'bg-white border-slate-200 hover:border-teal-300'
                }`}
              >
                <div className="flex justify-between items-start mb-2">
                  <span className="inline-block px-2 py-1 bg-slate-100 text-slate-600 text-xs rounded-md font-medium">
                    {lead.category}
                  </span>
                  <div className="flex gap-2">
                    <button
                      onClick={(e) => { e.stopPropagation(); setViewingContact(lead); }}
                      className="w-6 h-6 rounded-full bg-white border border-slate-200 text-slate-400 hover:text-teal-600 hover:border-teal-300 flex items-center justify-center transition-colors shadow-sm"
                      title={t('viewDetails')}
                    >
                       <Eye size={14} />
                    </button>
                    <div className={`w-6 h-6 rounded-full border flex items-center justify-center ${
                        selectedIds.has(lead.id) ? 'bg-teal-500 border-teal-500' : 'border-slate-300'
                    }`}>
                        {selectedIds.has(lead.id) && <Plus size={12} className="text-white" />}
                    </div>
                  </div>
                </div>
                <h4 className="font-bold text-slate-800 mb-1 truncate" title={lead.name}>{lead.name}</h4>
                <p className="text-sm text-slate-500 mb-1 flex items-center gap-2">
                    <MapPin size={14} className="shrink-0"/> <span className="truncate" title={lead.address}>{lead.address}</span>
                </p>
                <p className="text-sm font-mono text-slate-600 bg-slate-50 inline-block px-2 py-1 rounded">
                   <span dir="ltr">{lead.phone || t('noPhone')}</span>
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Details Modal */}
      {viewingContact && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
             {/* Header */}
             <div className="p-6 border-b border-slate-100 flex justify-between items-start bg-slate-50">
                <div>
                   <h3 className="text-xl font-bold text-slate-800">{viewingContact.name}</h3>
                   <span className="inline-block mt-2 px-2 py-1 bg-teal-100 text-teal-700 text-xs rounded-md font-bold uppercase tracking-wider">
                     {viewingContact.category}
                   </span>
                </div>
                <button onClick={() => setViewingContact(null)} className="text-slate-400 hover:text-slate-600 transition-colors">
                  <X size={24} />
                </button>
             </div>
             
             {/* Body */}
             <div className="p-6 space-y-4 overflow-y-auto">
                <div className="flex items-start gap-3">
                   <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center shrink-0 text-slate-500">
                     <MapPin size={20} />
                   </div>
                   <div>
                     <p className="text-sm text-slate-500 font-medium mb-1">{t('locationPlaceholder')}</p>
                     <p className="text-slate-800 leading-relaxed">{viewingContact.address || t('noAddress')}</p>
                   </div>
                </div>

                <div className="flex items-start gap-3">
                   <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center shrink-0 text-slate-500">
                     <Phone size={20} />
                   </div>
                   <div>
                     <p className="text-sm text-slate-500 font-medium mb-1">Phone</p>
                     <p className="text-slate-800 font-mono text-lg">
                       <span dir="ltr">{viewingContact.phone || t('noPhone')}</span>
                     </p>
                   </div>
                </div>
                
                 <div className="flex items-start gap-3">
                   <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center shrink-0 text-slate-500">
                     <Globe size={20} />
                   </div>
                   <div>
                     <p className="text-sm text-slate-500 font-medium mb-1">Source</p>
                     <p className="text-slate-800 capitalize">{viewingContact.source}</p>
                   </div>
                </div>
             </div>

             {/* Footer */}
             <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-end">
                <button 
                  onClick={() => setViewingContact(null)}
                  className="px-6 py-2 bg-slate-900 text-white rounded-xl font-medium hover:bg-slate-800 transition-colors"
                >
                  {t('close')}
                </button>
             </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LeadFinder;
