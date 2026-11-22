import { Suspense, lazy, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Clock3, Command, LockKeyhole, Search } from 'lucide-react';
import type { CategoryType } from './Dashboard/types';
import { CATEGORIES } from './Dashboard/types';
import { TOOLS } from './Dashboard/data';
import { ToolCard } from './Dashboard/ToolCard';
import type { ProcessedCountSnapshot } from '../utils/counterStorage';
import { isDirectToolSearchMatch, searchTools } from '../utils/toolSearch';
import type { ToolItem } from './Dashboard/types';
import { animateToolCardsIn, mountDashboardMotion } from '../utils/motion';
import { isTauriDesktop } from '../utils/desktopBridge';
import AnimatedContent from '../components/AnimatedContent';
import { HeroCompressionBench } from '../components/Common/HeroCompressionBench';
import { ScrollRuler } from '../components/Common/ScrollRuler';

const HoloMosaic = lazy(() => import('../components/HoloMosaic'));
const CursorGrid = lazy(() => import('../components/CursorGrid'));

const POPULAR_TOOL_IDS = ['pdf-compress', 'universal-converter', 'pdf-edit', 'image-optimizer', 'video-compressor', 'pdf-to-word'];
const ALL_TOOLS: ToolItem[] = TOOLS;

export function Dashboard({ onSelectTool, processedCount, recentToolIds = [], onOpenSearch = () => undefined }: { onSelectTool: (toolId: string) => void; processedCount: ProcessedCountSnapshot; recentToolIds?: string[]; onOpenSearch?: () => void }) {
  const [selectedCat, setSelectedCat] = useState<CategoryType>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllTools, setShowAllTools] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const hasMountedGridRef = useRef(false);
  const isDesktop = isTauriDesktop();
  const deferredQuery = useDeferredValue(searchQuery);
  const filteredTools = useMemo(() => {
    const matches = searchTools(ALL_TOOLS, deferredQuery);
    return selectedCat === 'ALL' ? matches : matches.filter(tool => tool.category === selectedCat);
  }, [deferredQuery, selectedCat]);
  const visibleTools = useMemo(() => {
    if (deferredQuery.trim() || showAllTools || selectedCat !== 'ALL') return filteredTools;
    return POPULAR_TOOL_IDS.map(id => ALL_TOOLS.find(tool => tool.id === id)).filter((tool): tool is ToolItem => Boolean(tool));
  }, [deferredQuery, filteredTools, selectedCat, showAllTools]);
  const recentTools = recentToolIds.map(id => ALL_TOOLS.find(tool => tool.id === id)).filter((tool): tool is ToolItem => Boolean(tool));
  const isLibraryOpen = showAllTools || Boolean(searchQuery.trim()) || selectedCat !== 'ALL';
  const smartMatch = Boolean(searchQuery.trim() && visibleTools[0] && !isDirectToolSearchMatch(visibleTools[0], deferredQuery));

  useEffect(() => {
    return mountDashboardMotion(rootRef.current);
  }, []);

  useEffect(() => {
    if (!hasMountedGridRef.current) {
      hasMountedGridRef.current = true;
      animateToolCardsIn(gridRef.current);
      return;
    }
    animateToolCardsIn(gridRef.current);
  }, [selectedCat, showAllTools, deferredQuery]);

  return <div ref={rootRef} className="dashboard-v2">
    <div className="dashboard-v2__cursor-bg" aria-hidden="true">
      <Suspense fallback={null}>
        <CursorGrid
          cellSize={56}
          color="#ff4d2e"
          gridColor="#ffffff"
          radius={180}
          falloff="smooth"
          highlight="area"
          gridStyle="lines"
          gridOpacity={0.075}
          maxOpacity={0.28}
          fillOpacity={0.04}
          spotlight={0.22}
          ambient={0.14}
          edgeFade={0}
          intro={false}
        />
      </Suspense>
    </div>
    <ScrollRuler />
    <section id="home-hero" className="dashboard-v2__hero dashboard-v2__hero--bench" aria-labelledby="home-title">
      <div className="dashboard-v2__holo-bg" aria-hidden="true">
        <Suspense fallback={null}>
          <HoloMosaic
            color="#151615"
            metalColor="#2a2c2a"
            spectrum="warm"
            tileSize={1.2}
            gap={0.08}
            roundness={0.04}
            bevel={0.35}
            intensity={0.42}
            saturation={0.32}
            sheen={0.5}
            grain={0.22}
            speed={0.45}
            opacity={0.36}
            mouseInteraction
            mouseStrength={0.75}
            flipOnClick
          />
        </Suspense>
      </div>
      <div className="dashboard-v2__hero-copy">
        <span className="hero-eyebrow"><em className="hw-index">/ 00</em> {isDesktop ? 'NATIVE DESKTOP WORKSPACE · NO LIMITS' : 'LOCAL BROWSER WORKSPACE · ZERO UPLOADS'}</span>
        <h1 id="home-title">Edit, convert,<br /><span>and keep control.</span></h1>
        <p>Work with PDFs, images, video, and audio directly in your browser without uploading personal files to a processing server.</p>
        <div className="dashboard-v2__hero-actions"><button type="button" className="dashboard-v2__primary" onClick={() => document.getElementById('tool-library')?.scrollIntoView({ behavior: 'smooth' })}>Explore tools <ArrowRight /></button><button type="button" className="dashboard-v2__secondary" onClick={onOpenSearch}><Search /> Find anything <kbd>Ctrl K</kbd></button></div>
        <div className="dashboard-v2__proof" aria-label="Product benefits"><span><Check /> No uploads</span><span><Check /> No account</span><span><Check /> Works locally</span></div>
      </div>
      <HeroCompressionBench onSelectTool={onSelectTool} />
    </section>
    <div className="dashboard-v2__nonhero-stage">
      <AnimatedContent distance={12} duration={0.32} trigger="scroll" threshold={0.05} once>
        <section className="dashboard-v2__metrics" aria-label="Compactor statistics"><div><strong>{processedCount.count.toLocaleString()}</strong><span>{processedCount.scope === 'global' ? 'anonymous activity estimate' : 'files finished on this device'}</span></div><div><strong>{ALL_TOOLS.length}</strong><span>focused file tools</span></div><div><strong>{isDesktop ? 'Native' : 'Local'}</strong><span>{isDesktop ? 'desktop processing' : 'browser processing'}</span></div><div><strong>{isDesktop ? 'No limit' : '0'}</strong><span>{isDesktop ? 'file size cap' : 'accounts required'}</span></div></section>
      </AnimatedContent>
      <div className="bench-divider" aria-hidden="true">
        <span className="bench-divider__cross">+</span>
        <span className="bench-divider__line" />
        <span className="bench-divider__tag"><i /> 01 // QUICK FINDER</span>
        <span className="bench-divider__line" />
        <span className="bench-divider__cross">+</span>
      </div>
      <AnimatedContent distance={16} duration={0.35} trigger="scroll" threshold={0.08} once>
        <section id="quick-finder" className="dashboard-v2__finder" aria-labelledby="finder-title"><div><span><em className="hw-index">/ 01</em> <Command /> QUICK FINDER</span><h2 id="finder-title">What do you need to do?</h2><p>Search by action, file type, or outcome. Natural phrases work too.</p></div><label className="dashboard-v2__search"><Search /><span className="sr-only">Search all tools</span><input type="search" value={searchQuery} onChange={event => setSearchQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && visibleTools[0]) onSelectTool(visibleTools[0].id); if (event.key === 'Escape') setSearchQuery(''); }} placeholder="Try “add text to PDF” or “remove photo location”" />{searchQuery ? <button type="button" onClick={() => setSearchQuery('')}>Clear</button> : <kbd>Ctrl K</kbd>}</label></section>
      </AnimatedContent>
      {recentTools.length > 0 && !searchQuery && selectedCat === 'ALL' ? <section className="dashboard-v2__recent" aria-label="Recently used tools"><span><Clock3 /> Recent</span>{recentTools.map(tool => <button key={tool.id} type="button" onClick={() => onSelectTool(tool.id)}>{tool.title}</button>)}</section> : null}
      <div className="bench-divider" aria-hidden="true">
        <span className="bench-divider__cross">+</span>
        <span className="bench-divider__line" />
        <span className="bench-divider__tag"><i /> 02 // TOOLKIT LINEUP</span>
        <span className="bench-divider__line" />
        <span className="bench-divider__cross">+</span>
      </div>
      <AnimatedContent distance={16} duration={0.35} trigger="scroll" threshold={0.05} once>
        <section id="tool-library" className="dashboard-v2__library" aria-labelledby="library-title">
          <div className="dashboard-v2__section-heading"><div><span><em className="hw-index">/ 02</em> THE TOOLKIT</span><h2 id="library-title">{searchQuery ? `${visibleTools.length} results` : isLibraryOpen ? 'All tools' : 'Start with the essentials'}</h2><p>{isLibraryOpen ? 'Everything you need, organized by the job.' : 'The tools people reach for most.'}</p></div><button type="button" onClick={() => { setSelectedCat('ALL'); setShowAllTools(value => !value); }}>{showAllTools ? 'Show essentials' : `View all ${ALL_TOOLS.length}`} <ArrowRight /></button></div>
          {isLibraryOpen ? (
            <AnimatedContent key="filters" distance={8} duration={0.2} trigger="mount" animateOpacity>
              <div className="dashboard-v2__filters" role="group" aria-label="Filter tools by category">{CATEGORIES.map(cat => <button key={cat} type="button" aria-pressed={selectedCat === cat} onClick={() => setSelectedCat(cat)}>{cat === 'AUDIO & CONVERT' ? 'AUDIO' : cat}<span>{cat === 'ALL' ? ALL_TOOLS.length : ALL_TOOLS.filter(tool => tool.category === cat).length}</span></button>)}</div>
            </AnimatedContent>
          ) : null}
          {smartMatch ? <p className="dashboard-v2__smart-match" role="status">Closest match: <strong>{visibleTools[0].title}</strong></p> : null}
          <div ref={gridRef} className="dashboard-v2__grid">{visibleTools.map((tool, index) => <ToolCard key={tool.id} tool={tool} index={index} onSelectTool={onSelectTool} />)}</div>
          {visibleTools.length === 0 ? <div className="dashboard-v2__empty"><Search /><h3>No tool found</h3><p>Try a shorter task like “PDF”, “audio”, or “compress”.</p></div> : null}
        </section>
      </AnimatedContent>
      <div className="bench-divider" aria-hidden="true">
        <span className="bench-divider__cross">+</span>
        <span className="bench-divider__line" />
        <span className="bench-divider__tag"><i /> 03 // SANDBOX PRINCIPLES</span>
        <span className="bench-divider__line" />
        <span className="bench-divider__cross">+</span>
      </div>
      <AnimatedContent distance={16} duration={0.35} trigger="scroll" threshold={0.08} once>
        <section id="privacy-principles" className="dashboard-v2__privacy"><div className="dashboard-v2__privacy-mark"><LockKeyhole /></div><div><span><em className="hw-index">/ 03</em> PRIVACY, BUILT IN</span><h2>Your files stay on your device.</h2><p>Supported processing runs locally in your browser. There is no upload queue, account requirement, or server-side file history.</p></div><div className="dashboard-v2__privacy-list"><span><Check /> Browser processing</span><span><Check /> No file retention</span><span><Check /> Download when ready</span></div></section>
      </AnimatedContent>
    </div>
  </div>;
}
