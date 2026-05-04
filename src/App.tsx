/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Play, Download, Settings2, Volume2, Loader2, Mic, Sparkles, AlertCircle, StopCircle, Search, Filter, History, Heart, HeartOff, FileText, Check, Wand2
} from 'lucide-react';
import localforage from 'localforage';

localforage.config({
  name: 'BFU_EdgeTTS',
  storeName: 'tts_history'
});

interface Voice {
  Name: string;
  ShortName: string;
  Gender: string;
  Locale: string;
  FriendlyName: string;
}

interface HistoryItem {
  id: string;
  date: number;
  label: string;
  audioBase64: string;
  srt: string | null;
}

const getRegionName = (locale: string) => {
  try {
    const region = new Intl.Locale(locale).region;
    if (region) {
       return new Intl.DisplayNames(['en'], { type: 'region' }).of(region) || locale;
    }
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(locale) || locale;
  } catch {
    return locale;
  }
};

export default function App() {
  // Config & Metadata
  const [voices, setVoices] = useState<Voice[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  
  // Voice filtering states
  const [searchQuery, setSearchQuery] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [localeFilter, setLocaleFilter] = useState('');
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);

  // Script & Voice Settings
  const [text, setText] = useState('Welcome to BFU Edge TTS! Try generating voice from this text.');
  const [selectedVoice, setSelectedVoice] = useState('en-US-AriaNeural');
  const [pitch, setPitch] = useState('+0Hz');
  const [rate, setRate] = useState('+0%');
  const [volume, setVolume] = useState('+0%');
  
  // Settings
  const [generateSrt, setGenerateSrt] = useState(false);
  const [activeTab, setActiveTab] = useState<'editor' | 'history'>('editor');
  const [historyFiles, setHistoryFiles] = useState<HistoryItem[]>([]);

  // Generation status
  const [isGenerating, setIsGenerating] = useState(false);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [abortController, setAbortController] = useState<AbortController | null>(null);
  const [error, setError] = useState<string | null>(null);
  
  // Results
  const [currentResultAudio, setCurrentResultAudio] = useState<string | null>(null);
  const [currentResultSrt, setCurrentResultSrt] = useState<string | null>(null);
  
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Initialize Data
  useEffect(() => {
    const fetchVoices = async () => {
      try {
        const res = await fetch('/api/voices');
        if (res.ok) {
          const data = await res.json();
          setVoices(data || []);
        }
      } catch (err) {
        console.error("Failed to load voices", err);
      }
    };
    fetchVoices();

    // Load favorites
    const savedFavs = localStorage.getItem('bfu_fav_voices');
    if (savedFavs) setFavorites(JSON.parse(savedFavs));
    
    // Load history
    loadHistory();
  }, []);

  const loadHistory = async () => {
    try {
      const keys = await localforage.keys();
      const items: HistoryItem[] = [];
      for (const key of keys) {
        const item = await localforage.getItem<HistoryItem>(key);
        if (item) items.push(item);
      }
      setHistoryFiles(items.sort((a, b) => b.date - a.date));
    } catch (e) {
      console.error(e);
    }
  };

  const toggleFavorite = (name: string) => {
    const newFavs = favorites.includes(name) ? favorites.filter(f => f !== name) : [...favorites, name];
    setFavorites(newFavs);
    localStorage.setItem('bfu_fav_voices', JSON.stringify(newFavs));
  };

  const handleEnhanceScript = async () => {
    if (!text.trim()) {
      setError('Please add some text to enhance.');
      return;
    }
    
    setIsEnhancing(true);
    setError(null);
    try {
       const res = await fetch('/api/enhance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text })
       });
       const data = await res.json();
       if (!res.ok) throw new Error(data.error || 'Enhance failed.');
       setText(data.text);
    } catch (err: any) {
       setError(err.message || 'Enhancement failed. Check API key.');
    } finally {
       setIsEnhancing(false);
    }
  };

  const generateAudio = async () => {
    if (!text.trim()) {
      setError('Please add some text before generating.');
      return;
    }

    const abortCtrl = new AbortController();
    setAbortController(abortCtrl);
    setIsGenerating(true);
    setError(null);
    setCurrentResultAudio(null);
    setCurrentResultSrt(null);
    
    try {
      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: abortCtrl.signal,
        body: JSON.stringify({
          text,
          voice: selectedVoice,
          pitch,
          rate,
          volume,
          returnSrt: generateSrt
        })
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Generation failed`);
      }

      const data = await response.json();
      const base64Audio = `data:audio/mpeg;base64,${data.audioBase64}`;
      const srtData = data.srt ? data.srt : null;

      setCurrentResultAudio(base64Audio);
      setCurrentResultSrt(srtData);

      if (audioRef.current) {
        audioRef.current.src = base64Audio;
        audioRef.current.play().catch(() => {});
      }

      // Save to History
      const histId = Date.now().toString();
      const firstWords = text.substring(0, 30) + '...';
      const newItem: HistoryItem = {
        id: histId,
        date: Date.now(),
        label: `Voice: ${selectedVoice} - ${firstWords}`,
        audioBase64: base64Audio,
        srt: srtData
      };
      await localforage.setItem(histId, newItem);
      loadHistory();
    } catch (err: any) {
      if (err.name !== 'AbortError' && !abortCtrl.signal.aborted) {
        console.error('Generation Error:', err);
        setError(err?.message || 'Generation failed.');
      }
    } finally {
      setIsGenerating(false);
      setAbortController(null);
    }
  };

  const stopGeneration = () => {
    if (abortController) {
      abortController.abort();
    }
  };

  const handleDownloadSrt = () => {
     if (!currentResultSrt) return;
     const blob = new Blob([currentResultSrt], { type: 'text/plain' });
     const url = URL.createObjectURL(blob);
     const a = document.createElement('a');
     a.href = url;
     a.download = `subtitles_${Date.now()}.srt`;
     a.click();
     URL.revokeObjectURL(url);
  };

  // Filter Voices
  const allLocales = Array.from(new Set<string>(voices.map(v => v.Locale))).sort((a: string, b: string) => getRegionName(a).localeCompare(getRegionName(b)));
  
  const filteredVoices = voices.filter(v => {
    if (searchQuery && !v.FriendlyName.toLowerCase().includes(searchQuery.toLowerCase()) && !v.Name.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    if (genderFilter && v.Gender !== genderFilter) return false;
    if (localeFilter && v.Locale !== localeFilter) return false;
    if (showFavoritesOnly && !favorites.includes(v.Name)) return false;
    return true;
  });

  return (
    <div className="h-full w-full flex flex-col font-sans selection:bg-blue-500/30">
      <motion.header 
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        className="h-16 px-6 flex items-center justify-between border-b border-zinc-800 bg-zinc-950/50 shrink-0"
      >
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center font-bold text-white">E</div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">BFU <span className="text-zinc-500 font-normal">Edge TTS</span></h1>
            <p className="text-[10px] text-zinc-500 uppercase font-medium tracking-widest">
              <Sparkles className="w-3 h-3 inline mr-1 -mt-0.5" />Free & Unlimited Editor
            </p>
          </div>
        </div>
        <div className="flex bg-zinc-900 rounded-lg p-1 shadow-inner border border-zinc-800/80">
          <button onClick={() => setActiveTab('editor')} className={`px-5 py-1.5 rounded-md text-sm font-semibold transition-all ${activeTab === 'editor' ? 'bg-zinc-800 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-300'}`}>Editor</button>
          <button onClick={() => setActiveTab('history')} className={`px-5 py-1.5 rounded-md text-sm font-semibold transition-all ${activeTab === 'history' ? 'bg-zinc-800 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-300'}`}>History</button>
        </div>
      </motion.header>

      <main className="flex-1 overflow-hidden relative bg-zinc-950/30">
        {activeTab === 'editor' ? (
          <div className="absolute inset-0 grid grid-cols-1 md:grid-cols-12 gap-6 p-4 md:p-6 overflow-hidden">
            {/* Editor Area */}
            <div className="md:col-span-8 flex flex-col gap-4 overflow-y-auto no-scrollbar pb-20">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-widest text-zinc-400">Script Editor</h2>
              </div>

              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="glass border border-zinc-800/80 rounded-2xl overflow-hidden focus-within:border-blue-500/50 transition-colors shadow-2xl flex flex-col min-h-[300px]"
              >
                <div className="px-5 py-3 bg-zinc-900/80 flex flex-wrap gap-4 items-center justify-between border-b border-zinc-800/50">
                   <div className="flex items-center gap-3">
                      <select 
                        value={selectedVoice} 
                        onChange={(e) => setSelectedVoice(e.target.value)}
                        className="bg-zinc-950 border border-zinc-700/50 rounded-lg px-3 py-1.5 text-sm font-semibold text-zinc-300 focus:ring-1 focus:ring-blue-500 pr-8"
                      >
                        {voices.length === 0 && <option value="en-US-AriaNeural">Loading voices...</option>}
                        {voices.map(v => (
                          <option key={v.Name} value={v.Name}>{v.FriendlyName} ({getRegionName(v.Locale)})</option>
                        ))}
                      </select>
                   </div>
                   
                   <div className="flex items-center gap-4">
                      <div className="flex flex-col gap-1 items-center w-20" title="Pitch">
                         <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-500">Pitch</span>
                         <input type="range" min="-50" max="50" value={parseInt(pitch) || 0} 
                            onChange={(e) => setPitch(Number(e.target.value) > 0 ? `+${e.target.value}Hz` : `${e.target.value}Hz`)}
                            className="w-full h-1.5 bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-blue-500" />
                      </div>
                      <div className="flex flex-col gap-1 items-center w-20" title="Speed Rate">
                         <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-500">Speed</span>
                         <input type="range" min="-50" max="100" value={parseInt(rate) || 0} 
                            onChange={(e) => setRate(Number(e.target.value) > 0 ? `+${e.target.value}%` : `${e.target.value}%`)}
                            className="w-full h-1.5 bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-blue-500" />
                      </div>
                      <div className="flex flex-col gap-1 items-center w-20" title="Volume">
                         <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-500">Volume</span>
                         <input type="range" min="-50" max="100" value={parseInt(volume) || 0} 
                            onChange={(e) => setVolume(Number(e.target.value) > 0 ? `+${e.target.value}%` : `${e.target.value}%`)}
                            className="w-full h-1.5 bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-blue-500" />
                      </div>
                   </div>
                </div>
                
                <div className="flex-1 relative">
                  <textarea
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="Type your script here..."
                    className="w-full h-full absolute inset-0 bg-transparent border-none p-6 text-base md:text-lg leading-relaxed focus:ring-0 resize-none text-zinc-200"
                  />
                  <div className="absolute bottom-4 right-4 z-10 flex gap-2">
                     <button 
                       onClick={handleEnhanceScript} 
                       disabled={isEnhancing}
                       className="bg-blue-600/20 hover:bg-blue-600/40 border border-blue-500/50 text-blue-300 text-xs px-4 py-2 rounded-xl flex items-center gap-2 font-semibold transition-all backdrop-blur-md disabled:opacity-50"
                     >
                       {isEnhancing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                       {isEnhancing ? 'Enhancing...' : 'AI Enhance Script'}
                     </button>
                  </div>
                </div>
              </motion.div>

              {/* Error Box */}
              <AnimatePresence>
                {error && (
                  <motion.div initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} className="p-4 bg-red-500/10 text-red-400 rounded-xl flex gap-3 text-sm border border-red-500/20 shadow-lg">
                    <AlertCircle className="w-5 h-5 shrink-0" /> {error}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Footer Controller */}
              <div className="sticky bottom-0 mt-auto bg-zinc-950/80 backdrop-blur-xl border border-zinc-800 p-4 rounded-2xl flex items-center justify-between gap-4 shadow-[0_0_40px_rgba(0,0,0,0.5)]">
                <div className="flex items-center gap-3">
                   <label className="flex items-center gap-2 text-sm font-medium text-zinc-400 cursor-pointer hover:text-zinc-200 transition-colors">
                     <input type="checkbox" checked={generateSrt} onChange={e => setGenerateSrt(e.target.checked)} className="w-5 h-5 rounded border-zinc-700 bg-zinc-900 text-blue-600 focus:ring-blue-600 focus:ring-offset-zinc-950" />
                     Generate Subtitles (.srt)
                   </label>
                </div>
                
                <div className="flex items-center gap-3">
                  {isGenerating ? (
                    <button onClick={stopGeneration} className="px-6 py-3 bg-red-500/20 text-red-500 hover:bg-red-500 hover:text-white font-bold rounded-xl flex items-center gap-2 transition-all">
                       <StopCircle className="w-5 h-5" /> Stop Generation
                    </button>
                  ) : (
                    <button onClick={generateAudio} disabled={isEnhancing} className="px-8 py-3 bg-blue-600 hover:bg-blue-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-white font-bold rounded-xl flex items-center gap-2 transition-all transform active:scale-95 shadow-lg shadow-blue-500/20">
                      <Volume2 className="w-5 h-5" /> Generate Voice
                    </button>
                  )}
                </div>
              </div>

              {/* Player Area */}
              <AnimatePresence>
                {currentResultAudio && (
                   <motion.div initial={{opacity:0, y:20}} animate={{opacity:1, y:0}} className="bg-zinc-900/80 p-5 rounded-2xl flex flex-col gap-4 border border-blue-500/30 shadow-xl backdrop-blur-xl">
                      <div className="flex items-center justify-between">
                         <h3 className="text-sm font-bold text-blue-400 flex items-center gap-2 uppercase tracking-wider"><Check className="w-5 h-5"/> Generation Complete</h3>
                         <div className="flex gap-2">
                           {currentResultSrt && (
                              <button onClick={handleDownloadSrt} className="text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-4 py-2 rounded-lg flex items-center gap-2 transition-colors">
                                <FileText className="w-4 h-4"/> Download SRT
                              </button>
                           )}
                           <a href={currentResultAudio} download="bfu-edge-voice.mp3" className="text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg flex items-center gap-2 transition-colors">
                             <Download className="w-4 h-4"/> Download Audio
                           </a>
                         </div>
                      </div>
                      <audio ref={audioRef} controls src={currentResultAudio} className="w-full h-12" />
                   </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Sidebar Voice Explorer */}
            <div className="md:col-span-4 bg-zinc-900/40 rounded-3xl flex flex-col overflow-hidden border border-zinc-800/80 shadow-2xl">
               <div className="p-5 border-b border-zinc-800/80 bg-zinc-900/60 backdrop-blur-md">
                 <h2 className="text-sm font-bold uppercase tracking-widest text-zinc-300 flex items-center gap-2 mb-5">
                   <Mic className="w-4 h-4 text-blue-500"/> Voice Library
                   <span className="ml-auto text-xs font-bold text-zinc-500 bg-zinc-800 px-2 py-1 rounded-md">{filteredVoices.length}</span>
                 </h2>
                 <div className="space-y-4">
                   <div className="grid grid-cols-2 gap-3">
                     <div className="flex flex-col gap-1.5">
                       <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Select Country</label>
                       <select value={localeFilter} onChange={e => setLocaleFilter(e.target.value)} className="bg-zinc-950 border border-zinc-700/50 rounded-xl px-3 py-2.5 text-xs text-zinc-300 focus:ring-1 focus:ring-blue-500 outline-none w-full truncate">
                         <option value="">All Countries</option>
                         {allLocales.map(l => <option key={l} value={l}>{getRegionName(l)}</option>)}
                       </select>
                     </div>
                     <div className="flex flex-col gap-1.5">
                       <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Gender</label>
                       <select value={genderFilter} onChange={e => setGenderFilter(e.target.value)} className="bg-zinc-950 border border-zinc-700/50 rounded-xl px-3 py-2.5 text-xs text-zinc-300 focus:ring-1 focus:ring-blue-500 outline-none w-full">
                         <option value="">All Genders</option>
                         <option value="Male">Male</option>
                         <option value="Female">Female</option>
                       </select>
                     </div>
                   </div>
                   
                   <div className="relative group">
                     <input type="text" placeholder="Search voices..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                            className="w-full bg-zinc-950 border border-zinc-700/50 rounded-xl pl-4 pr-10 py-3 text-sm focus:ring-1 focus:ring-blue-500 outline-none text-zinc-200 placeholder:text-zinc-600 transition-all" />
                     <Search className="w-4 h-4 absolute right-4 top-1/2 -translate-y-1/2 text-zinc-500 group-focus-within:text-blue-500 transition-colors" />
                   </div>
                   
                   <label className="flex items-center gap-2 text-xs font-semibold text-zinc-400 cursor-pointer pt-1 hover:text-zinc-200 transition-colors">
                     <input type="checkbox" checked={showFavoritesOnly} onChange={e => setShowFavoritesOnly(e.target.checked)} className="rounded border-zinc-700 bg-zinc-900 text-blue-600 focus:ring-blue-600 focus:ring-offset-zinc-900" />
                     Show Favorites Only
                   </label>
                 </div>
               </div>

               <div className="flex-1 overflow-y-auto no-scrollbar p-3 space-y-1">
                  {filteredVoices.map(v => {
                    const isFav = favorites.includes(v.Name);
                    const isSelected = selectedVoice === v.Name;
                    return (
                      <div key={v.Name} onClick={() => setSelectedVoice(v.Name)} className={`p-3 rounded-xl flex items-center gap-3 cursor-pointer transition-all border ${isSelected ? 'bg-blue-500/10 border-blue-500/30' : 'bg-transparent border-transparent hover:bg-zinc-800/40 hover:border-zinc-700/50'}`}>
                        <button onClick={(e) => { e.stopPropagation(); toggleFavorite(v.Name); }} className={`shrink-0 transition-transform active:scale-90 ${isFav ? 'text-red-500' : 'text-zinc-600 hover:text-zinc-400'}`}>
                           <Heart className={`w-5 h-5 ${isFav ? 'fill-current' : ''}`} />
                        </button>
                        <div className="flex-1 min-w-0">
                           <p className={`text-sm font-bold truncate ${isSelected ? 'text-blue-400' : 'text-zinc-200'}`}>{v.FriendlyName}</p>
                           <p className="text-[11px] text-zinc-500 mt-0.5 truncate">{getRegionName(v.Locale)} • {v.Gender}</p>
                        </div>
                        {isSelected && (
                           <div className="shrink-0 w-2 h-2 rounded-full bg-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.8)]" />
                        )}
                      </div>
                    );
                  })}
                  {filteredVoices.length === 0 && (
                     <div className="p-10 text-center text-zinc-500 text-sm flex flex-col items-center gap-3">
                       <Filter className="w-8 h-8 opacity-20" />
                       No voices found matching filters.
                     </div>
                  )}
               </div>
            </div>
          </div>
        ) : (
          /* History Area */
          <div className="absolute inset-0 p-4 md:p-8 overflow-y-auto no-scrollbar">
             <div className="max-w-4xl mx-auto flex flex-col gap-6">
                <div className="flex items-center gap-3 text-zinc-300">
                  <div className="w-10 h-10 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-400">
                     <History className="w-5 h-5"/>
                  </div>
                  <h2 className="text-xl font-bold tracking-tight">Generation History</h2>
                </div>
                
                {historyFiles.length === 0 ? (
                  <div className="py-20 text-center border-2 border-dashed border-zinc-800/80 rounded-3xl text-zinc-500 bg-zinc-900/20">
                     <History className="w-12 h-12 mx-auto mb-4 opacity-20" />
                     <p className="font-semibold text-lg text-zinc-400">No history found</p>
                     <p className="text-sm">Generate some audio first in the editor!</p>
                  </div>
                ) : (
                  <div className="grid gap-4">
                     {historyFiles.map(item => (
                       <div key={item.id} className="bg-zinc-900/60 backdrop-blur-md p-6 rounded-3xl flex flex-col gap-5 border border-zinc-800/80 shadow-xl hover:border-zinc-700 transition-colors">
                          <div className="flex justify-between items-start gap-4">
                             <div className="flex-1 min-w-0">
                                <p className="font-bold text-zinc-200 text-base leading-snug">{item.label}</p>
                                <p className="text-xs font-semibold text-zinc-500 mt-2 uppercase tracking-wider">{new Date(item.date).toLocaleString()}</p>
                             </div>
                             <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                               {item.srt && (
                                  <button onClick={() => {
                                      const blob = new Blob([item.srt!], { type: 'text/plain' });
                                      const url = URL.createObjectURL(blob);
                                      const a = document.createElement('a');
                                      a.href = url;
                                      a.download = `subtitles_${item.date}.srt`;
                                      a.click();
                                  }} className="text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-4 py-2 rounded-xl flex items-center justify-center gap-2 transition-all">
                                    <FileText className="w-4 h-4"/> <span className="hidden sm:inline">SRT</span>
                                  </button>
                               )}
                               <a href={item.audioBase64} download={`audio_${item.date}.mp3`} className="text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl flex items-center justify-center gap-2 transition-all shadow-lg shadow-blue-500/20">
                                 <Download className="w-4 h-4"/> <span className="hidden sm:inline">Download</span>
                               </a>
                             </div>
                          </div>
                          <div className="w-full bg-zinc-950/50 rounded-xl p-2 border border-zinc-800/50">
                             <audio controls src={item.audioBase64} className="w-full h-10 outline-none" />
                          </div>
                       </div>
                     ))}
                  </div>
                )}
             </div>
          </div>
        )}
      </main>
    </div>
  );
}

