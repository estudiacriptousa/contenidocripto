import React, { useState, useEffect, useCallback, useRef } from 'react';
import { searchNews, generatePost, discoverTrendingKeyword } from './services/geminiService';
import { getAuthUrl, getUser, submitPost } from './services/redditService';
import { Icon } from './components/Icon';
import { Loader } from './components/Loader';

const THEMES = {
  roles: {
    title: 'Roles & Oportunidades',
    label: 'Roles & Oportunidades'
  },
  business: {
    title: 'Proyecto Bajo la Lupa',
    label: 'Proyecto Bajo la Lupa'
  },
  news: {
    title: 'Mercado en Movimiento',
    label: 'Mercado en Movimiento'
  },
};
type ThemeKey = keyof typeof THEMES;
const THEME_KEYS = Object.keys(THEMES) as ThemeKey[];

interface PostContent {
  title: string;
  body: string;
}

interface Post {
  id: number;
  theme: ThemeKey;
  content: PostContent;
}

const SectionTitle: React.FC<{ number: number; title: string; subtitle: string }> = ({ number, title, subtitle }) => (
  <div className="flex items-start gap-4">
    <div className="flex-shrink-0 w-10 h-10 bg-indigo-600 rounded-full flex items-center justify-center text-lg font-bold">
      {number}
    </div>
    <div>
      <h2 className="text-xl font-bold text-white">{title}</h2>
      <p className="text-sm text-gray-400">{subtitle}</p>
    </div>
  </div>
);

const Card: React.FC<{ children: React.ReactNode, className?: string }> = ({ children, className }) => (
  <div className={`bg-gray-800/50 backdrop-blur-sm border border-gray-700 rounded-xl p-6 shadow-lg ${className}`}>
    {children}
  </div>
);


const App: React.FC = () => {
  // Local state
  const [affiliateLinks, setAffiliateLinks] = useState<Record<ThemeKey, string>>(() => JSON.parse(localStorage.getItem('web3-affiliate-links') || '{"roles": "", "business": "", "news": ""}'));
  const [redditConfig, setRedditConfig] = useState<{subreddit: string, flairIds: Record<ThemeKey, string>}>(() => JSON.parse(localStorage.getItem('web3-reddit-config') || '{"subreddit": "", "flairIds": {"roles": "", "business": "", "news": ""}}'));
  const [schedulerConfig, setSchedulerConfig] = useState<{ isRunning: boolean; intervalMinutes: number }>(() => {
    const saved = localStorage.getItem('web3-scheduler-config');
    return saved ? JSON.parse(saved) : { isRunning: false, intervalMinutes: 60 };
  });

  // App state
  const [postQueue, setPostQueue] = useState<Post[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [generationStatus, setGenerationStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notification, setNotification] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const generationLock = useRef(false);

  // Reddit Auth State
  const [redditToken, setRedditToken] = useState<string | null>(sessionStorage.getItem('reddit-token'));
  const [redditUser, setRedditUser] = useState<string | null>(sessionStorage.getItem('reddit-user'));

  // Save to local storage
  useEffect(() => { localStorage.setItem('web3-affiliate-links', JSON.stringify(affiliateLinks)); }, [affiliateLinks]);
  useEffect(() => { localStorage.setItem('web3-reddit-config', JSON.stringify(redditConfig)); }, [redditConfig]);
  useEffect(() => { localStorage.setItem('web3-scheduler-config', JSON.stringify(schedulerConfig)); }, [schedulerConfig]);

  // Handle Reddit OAuth Redirect
  useEffect(() => {
    const hash = window.location.hash;
    if (hash) {
      const params = new URLSearchParams(hash.substring(1));
      const token = params.get('access_token');
      const state = params.get('state');
      if (token && state === sessionStorage.getItem('reddit-state')) {
        setRedditToken(token);
        sessionStorage.setItem('reddit-token', token);
        sessionStorage.removeItem('reddit-state');
        window.location.hash = '';

        getUser(token).then(username => {
          setRedditUser(username);
          sessionStorage.setItem('reddit-user', username);
        }).catch(err => {
          console.error(err);
          setError("No se pudo obtener el usuario de Reddit.");
        })
      }
    }
  }, []);

  const handleLinkChange = (theme: ThemeKey, value: string) => {
    setAffiliateLinks(prev => ({ ...prev, [theme]: value }));
  };

  const handleRedditConfigChange = (field: 'subreddit' | 'flair', key: ThemeKey | null, value: string) => {
    if (field === 'subreddit') {
      setRedditConfig(prev => ({...prev, subreddit: value}));
    } else if (field === 'flair' && key) {
      setRedditConfig(prev => ({...prev, flairIds: {...prev.flairIds, [key]: value}}));
    }
  }
  
  const showNotification = (message: string) => {
    setNotification(message);
    setTimeout(() => setNotification(null), 2500);
  };

  const handleCopyToClipboard = useCallback(async (content: PostContent, message: string) => {
    const text = `${content.title}\n\n${content.body}`;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showNotification(message);
    } catch (err) {
      console.error('Failed to copy text: ', err);
      setError('No se pudo copiar el texto al portapapeles.');
    }
  }, []);
  
  const handleRedditLogin = () => {
    const state = crypto.randomUUID();
    sessionStorage.setItem('reddit-state', state);
    window.location.href = getAuthUrl(state);
  }

  const handleRedditLogout = () => {
    setRedditToken(null);
    setRedditUser(null);
    sessionStorage.removeItem('reddit-token');
    sessionStorage.removeItem('reddit-user');
    showNotification("Desconectado de Reddit.");
  }

  const handleAutonomousGeneration = useCallback(async () => {
    if (generationLock.current) return;
    generationLock.current = true;
    
    setError(null);
    setIsLoading(true);

    try {
      const randomTheme = THEME_KEYS[Math.floor(Math.random() * THEME_KEYS.length)];
      setGenerationStatus(`Buscando tema de tendencia para "${THEMES[randomTheme].label}"...`);

      const keyword = await discoverTrendingKeyword(randomTheme);
      setGenerationStatus(`Investigando sobre "${keyword}"...`);

      const { text: context } = await searchNews(randomTheme, keyword);
      setGenerationStatus(`Generando post sobre "${keyword}"...`);
      
      const affiliateLink = affiliateLinks[randomTheme];
      const postContent = await generatePost(randomTheme, keyword, context, affiliateLink);
      
      const newPost: Post = {
        id: Date.now(),
        theme: randomTheme,
        content: postContent,
      };
      setPostQueue(prev => [newPost, ...prev]);
      
    } catch (e: any) {
      setError(e.message || 'Ocurrió un error desconocido al generar el post.');
    } finally {
      setIsLoading(false);
      setGenerationStatus(null);
      generationLock.current = false;
    }
  }, [affiliateLinks]);

  // Scheduler Effect
  useEffect(() => {
    let generationTimer: number;
    let countdownTimer: number;

    if (schedulerConfig.isRunning && schedulerConfig.intervalMinutes > 0) {
      const intervalMs = schedulerConfig.intervalMinutes * 60 * 1000;

      const runGenerationAndScheduleNext = async () => {
        await handleAutonomousGeneration();
        // Schedule the next one after the current one completes
        generationTimer = window.setTimeout(runGenerationAndScheduleNext, intervalMs);
      };

      // Start the first cycle
      generationTimer = window.setTimeout(runGenerationAndScheduleNext, intervalMs);

      // Countdown Logic
      let lastTick = Date.now();
      setCountdown(Math.round(intervalMs / 1000));
      countdownTimer = window.setInterval(() => {
          const elapsed = Date.now() - lastTick;
          const remainingSeconds = Math.round((intervalMs - (elapsed % intervalMs)) / 1000);
          setCountdown(remainingSeconds);
      }, 1000);
    }

    return () => {
      clearTimeout(generationTimer);
      clearInterval(countdownTimer);
      setCountdown(null);
    };
  }, [schedulerConfig.isRunning, schedulerConfig.intervalMinutes, handleAutonomousGeneration]);

  const handleDeletePost = (id: number) => {
    setPostQueue(prev => prev.filter(post => post.id !== id));
  };
  
  const handlePostToReddit = async (post: Post) => {
    if (!redditToken) {
      setError("Debes conectarte a Reddit para publicar.");
      return;
    }
    const flairId = redditConfig.flairIds[post.theme];
    if (!redditConfig.subreddit || !flairId) {
      setError("Completa la configuración de Reddit (comunidad y flair).");
      return;
    }

    try {
      await submitPost({
        token: redditToken,
        subreddit: redditConfig.subreddit,
        title: post.content.title,
        body: post.content.body,
        flairId: flairId,
      });
      showNotification(`¡Post "${post.content.title}" publicado con éxito!`);
      handleDeletePost(post.id); // Remove from queue after posting
    } catch (e: any) {
      console.error("Failed to post to Reddit", e);
      setError(e.message || "Error al publicar en Reddit.");
    }
  }

  return (
    <div className="min-h-screen bg-gray-900 text-gray-200 font-sans">
      <main className="container mx-auto px-4 py-8 md:py-12">
        <header className="text-center mb-12">
          <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight bg-gradient-to-r from-indigo-400 to-purple-500 text-transparent bg-clip-text">
            Fábrica de Contenido Web3
          </h1>
          <p className="mt-3 max-w-2xl mx-auto text-lg text-gray-400">
            Genera, configura y publica tu contenido de Reddit con asistencia de IA.
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-8">
             <Card>
              <SectionTitle number={1} title="Fábrica Autónoma" subtitle="La IA buscará temas de tendencia y generará posts por ti." />
              <div className="mt-6 text-center">
                 <button
                    onClick={handleAutonomousGeneration}
                    disabled={isLoading || schedulerConfig.isRunning}
                    className="flex w-full sm:w-auto mx-auto items-center justify-center gap-3 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-600 disabled:text-gray-400 disabled:cursor-not-allowed text-white font-bold py-3 px-8 rounded-lg transition duration-300 ease-in-out transform hover:scale-105 shadow-lg"
                  >
                    {isLoading && !schedulerConfig.isRunning ? <Loader /> : <Icon icon="sparkles" className="w-6 h-6"/>}
                    <span className="text-lg">{isLoading && !schedulerConfig.isRunning ? 'Generando...' : 'Generar Siguiente Post'}</span>
                  </button>
                  {isLoading && generationStatus && (
                    <p className="mt-4 text-sm text-purple-300 animate-pulse">{generationStatus}</p>
                  )}
              </div>
              <div className="mt-6 border-t border-gray-700/50 pt-4">
                  <div className="flex items-center justify-center gap-4 flex-wrap">
                      <label htmlFor="schedulerToggle" className="flex items-center cursor-pointer">
                          <div className="relative">
                              <input
                                  type="checkbox"
                                  id="schedulerToggle"
                                  className="sr-only peer"
                                  checked={schedulerConfig.isRunning}
                                  onChange={(e) => setSchedulerConfig(p => ({ ...p, isRunning: e.target.checked }))}
                              />
                              <div className="block bg-gray-600 w-14 h-8 rounded-full peer-checked:bg-green-500 transition"></div>
                              <div className="absolute left-1 top-1 bg-white w-6 h-6 rounded-full transition-transform peer-checked:translate-x-6"></div>
                          </div>
                          <div className="ml-3 text-gray-300 font-medium">Modo Automático</div>
                      </label>
                       <div className={`flex items-center gap-2 transition-opacity ${!schedulerConfig.isRunning ? 'opacity-50' : ''}`}>
                          <input
                              type="number"
                              id="interval"
                              min="1"
                              disabled={!schedulerConfig.isRunning}
                              value={schedulerConfig.intervalMinutes}
                              onChange={(e) => setSchedulerConfig(p => ({ ...p, intervalMinutes: Math.max(1, parseInt(e.target.value, 10) || 1) }))}
                              className="w-24 bg-gray-700 border border-gray-600 rounded-md px-3 py-1.5 text-white text-center focus:ring-1 focus:ring-indigo-500 focus:outline-none"
                          />
                          <span className="text-sm text-gray-400">minutos</span>
                      </div>
                  </div>
                  {schedulerConfig.isRunning && countdown !== null && (
                    <p className="mt-4 text-center text-sm text-green-300">
                      {isLoading ? `Generando post...` : `Siguiente post en ${Math.floor(countdown / 60)}m ${countdown % 60}s...`}
                    </p>
                  )}
              </div>
            </Card>
             <Card>
                <SectionTitle number={3} title="Cola de Publicación" subtitle="Aquí aparecerán tus posts listos para ser publicados." />
                <div className="mt-6 space-y-4">
                  {postQueue.length === 0 ? (
                    <div className="text-center py-8 text-gray-500">
                      <p>Aún no has generado ningún post.</p>
                      <p className="text-sm">Usa la Fábrica de Contenido para empezar.</p>
                    </div>
                  ) : (
                    postQueue.map(post => (
                      <div key={post.id} className="bg-gray-900/70 p-4 rounded-lg border border-gray-700">
                        <div className="flex justify-between items-start">
                          <span className="text-xs font-bold uppercase tracking-wider bg-indigo-500/20 text-indigo-300 px-2 py-1 rounded-full">{THEMES[post.theme].label}</span>
                          <div className="flex items-center gap-2">
                             <button onClick={() => handlePostToReddit(post)} className="flex items-center gap-1.5 text-orange-500 hover:text-orange-400 disabled:text-gray-500 disabled:cursor-not-allowed" disabled={!redditToken || !redditConfig.subreddit || !redditConfig.flairIds[post.theme]} aria-label="Publicar en Reddit"><Icon icon="reddit" className="w-5 h-5"/> <span className="text-sm">Publicar</span></button>
                             <button onClick={() => handleCopyToClipboard(post.content, 'Contenido copiado!')} className="text-gray-400 hover:text-white" aria-label="Copiar contenido"><Icon icon="copy" className="w-5 h-5" /></button>
                             <button onClick={() => handleDeletePost(post.id)} className="text-gray-400 hover:text-red-400" aria-label="Descartar post"><Icon icon="trash" className="w-5 h-5"/></button>
                          </div>
                        </div>
                        <div className="mt-3 text-sm text-gray-300">
                            <h3 className="font-bold">{post.content.title}</h3>
                            <p className="mt-1 whitespace-pre-wrap text-gray-400 line-clamp-3">{post.content.body}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </Card>
          </div>
          <div>
            <Card>
              <SectionTitle number={2} title="Configuración" subtitle="Gestiona tus enlaces y la conexión con Reddit." />
              <div className="mt-6 space-y-6">
                <div>
                    <h3 className="text-lg font-semibold text-gray-100 mb-3">Integración con Reddit</h3>
                     {!redditUser ? (
                        <>
                         <p className="text-xs text-gray-400 mb-3">Conecta tu cuenta para publicar directamente desde la aplicación. Necesitarás el Client ID de tu app de Reddit.</p>
                         <button onClick={handleRedditLogin} className="flex w-full items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 text-white font-bold py-2 px-4 rounded-lg transition duration-300">
                            <Icon icon="reddit" className="w-5 h-5"/> Conectar con Reddit
                         </button>
                        </>
                     ) : (
                        <div className="text-center">
                            <p className="text-green-400 text-sm">Conectado como: <span className="font-bold">{redditUser}</span></p>
                            <button onClick={handleRedditLogout} className="mt-2 text-xs text-gray-400 hover:text-white">Desconectar</button>
                        </div>
                     )}
                     <div className="mt-4 space-y-2">
                        <label className="block text-xs font-medium text-gray-300">Nombre de la Comunidad</label>
                        <input type="text" value={redditConfig.subreddit} onChange={(e) => handleRedditConfigChange('subreddit', null, e.target.value)} placeholder="r/web3" className="w-full text-sm bg-gray-700 border border-gray-600 rounded-md px-3 py-1.5 text-white focus:ring-1 focus:ring-indigo-500 focus:outline-none"/>
                     </div>
                </div>
                <div>
                   <h3 className="text-lg font-semibold text-gray-100 mb-3">Enlaces y Flairs de Afiliado</h3>
                   {(Object.keys(THEMES) as ThemeKey[]).map((key) => (
                      <div key={key} className="space-y-2 mb-4">
                        <label className="block text-sm font-medium text-gray-300">{THEMES[key].title}</label>
                        <input type="text" value={affiliateLinks[key]} onChange={(e) => handleLinkChange(key, e.target.value)} placeholder="Enlace de afiliado (https://...)" className="w-full text-sm bg-gray-700 border border-gray-600 rounded-md px-3 py-1.5 text-white focus:ring-1 focus:ring-indigo-500 focus:outline-none"/>
                        <input type="text" value={redditConfig.flairIds[key]} onChange={(e) => handleRedditConfigChange('flair', key, e.target.value)} placeholder="ID del Flair de Reddit" className="w-full text-sm bg-gray-700 border border-gray-600 rounded-md px-3 py-1.5 text-white focus:ring-1 focus:ring-indigo-500 focus:outline-none"/>
                      </div>
                    ))}
                </div>
              </div>
            </Card>
          </div>
        </div>
        
        {error && (
            <div className="fixed bottom-5 left-1/2 -translate-x-1/2 bg-red-500 text-white py-2 px-6 rounded-lg shadow-lg animate-fade-in-out" role="alert">
                {error}
            </div>
        )}
        {notification && (
            <div className="fixed bottom-5 left-1/2 -translate-x-1/2 bg-green-500 text-white py-2 px-6 rounded-lg shadow-lg animate-fade-in-out" role="status">
                {notification}
            </div>
        )}
      </main>
    </div>
  );
};

export default App;
