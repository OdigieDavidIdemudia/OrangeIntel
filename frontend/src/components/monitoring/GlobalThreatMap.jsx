import React, { useMemo, useState, useCallback, useRef, useEffect, Suspense, lazy } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { geoNaturalEarth1, geoPath, geoGraticule10 } from 'd3-geo';
import { feature } from 'topojson-client';
import worldAtlas from 'world-atlas/countries-110m.json';
import { ArrowLeft, RefreshCw, Maximize2, Minimize2, Globe, Map, X, CheckCheck, Pause, Play } from 'lucide-react';
import { toast } from 'react-hot-toast';
import ThreatReviewModal from '../intelligence/ThreatReviewModal';
import { useAuth } from '../../context/AuthContext';
import styles from './GlobalThreatMap.module.css';

const WIDTH = 960;
const HEIGHT = 500;
const HQ = { lat: 9.08, lon: 8.68, label: 'LAGOS HQ' };

// The god's-eye globe is code-split into its own chunk so the shell stays
// lean; the flat SVG map below remains the automatic fallback whenever WebGL
// is unavailable or the globe chunk fails.
const GlobeLayer = lazy(() => import('./GlobeLayer.jsx'));

const severityColor = (sev) => {
    if (sev >= 9) return '#e05252';
    if (sev >= 7) return '#f59732';
    if (sev >= 4) return '#e3b23c';
    return '#14b8a6';
};

const severityLabel = (sev) => {
    if (sev >= 9) return 'CRITICAL';
    if (sev >= 7) return 'HIGH';
    if (sev >= 4) return 'MEDIUM';
    return 'LOW';
};

const formatDate = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '—' : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

// How deep the camera plunges into a region: more activity → closer look.
const zoomScaleFor = (count) => Math.min(2.2 + Math.log2(count + 1) * 0.8, 5.5);

const supportsWebGL = () => {
    try {
        const canvas = document.createElement('canvas');
        return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
    } catch {
        return false;
    }
};

// Catches chunk-load/WebGL-init failures and hands control back to the SVG map.
class GlobeBoundary extends React.Component {
    state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    componentDidCatch() {
        this.props.onFail?.();
    }
    render() {
        return this.state.failed ? null : this.props.children;
    }
}

/**
 * GlobalThreatMap — god's-eye view of AI-inferred threat origins.
 *
 * Primary view is an interactive WebGL globe (drag to rotate, tap a region and
 * the camera dives in). When WebGL is missing it quietly falls back to the
 * flat SVG map with the same drill-down. Clicking any region flies the camera
 * in and lists every threat under it; "WORLD VIEW" pulls back out. Each listed
 * threat opens the same detail modal the threat queue uses.
 */

// Acknowledge with an analyst note — mirrors the threat queue's disposition
// flow so a threat triaged from the map lands in the same audit trail.
const AcknowledgeModal = ({ threat, onConfirm, onClose }) => {
    const [note, setNote] = useState('');
    const [submitting, setSubmitting] = useState(false);

    return (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.75)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
            <div style={{ background:'var(--bg-panel)', border:'1px solid var(--border-color)', borderRadius:'2px', padding:'1.75rem', width:'460px', maxWidth:'95vw', boxShadow:'var(--shadow-md)' }}>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'1.25rem' }}>
                    <h2 style={{ margin:0, color:'var(--text-primary)', fontSize:'1rem', fontWeight:700 }}>Acknowledge Threat Topic</h2>
                    <button onClick={onClose} style={{ background:'transparent', border:'none', cursor:'pointer', color:'var(--text-muted)', padding:'2px' }} aria-label="Close acknowledge"><X size={18}/></button>
                </div>
                <p style={{ margin:'0 0 1rem', color:'var(--text-secondary)', fontSize:'0.82rem', lineHeight:1.6 }}>
                    This will log <strong style={{ color:'var(--text-primary)' }}>"{threat.title}"</strong> to the audit trail and remove it from the region list without creating an advisory.
                </p>
                <label style={{ display:'block', fontSize:'0.7rem', fontWeight:600, color:'var(--text-muted)', marginBottom:'0.4rem', textTransform:'uppercase', letterSpacing:'0.06em' }}>Analyst Note</label>
                <textarea
                    value={note} onChange={(e) => setNote(e.target.value)}
                    placeholder="Reason for acknowledging without promotion..."
                    rows={3}
                    style={{ width:'100%', background:'var(--bg-app)', border:'1px solid var(--border-color)', borderRadius:'6px', padding:'0.65rem', color:'var(--text-primary)', fontSize:'0.83rem', resize:'vertical', fontFamily:'inherit', boxSizing:'border-box', outline:'none' }}
                />
                <div style={{ display:'flex', gap:'0.6rem', marginTop:'1.25rem', justifyContent:'flex-end' }}>
                    <button onClick={onClose} style={{ padding:'0.45rem 1rem', borderRadius:'5px', border:'1px solid var(--border-color)', background:'transparent', color:'var(--text-secondary)', cursor:'pointer', fontSize:'0.8rem', fontFamily:'inherit' }}>Cancel</button>
                    <button onClick={async () => { setSubmitting(true); await onConfirm(threat.id, note); setSubmitting(false); }}
                        disabled={submitting}
                        style={{ padding:'0.45rem 1.1rem', borderRadius:'5px', border:'1px solid rgba(139,92,246,0.4)', background:'rgba(139,92,246,0.15)', color:'#a78bfa', cursor:'pointer', fontSize:'0.8rem', fontWeight:600, display:'flex', alignItems:'center', gap:'6px', opacity: submitting ? 0.6 : 1, fontFamily:'inherit' }}>
                        <CheckCheck size={14}/> {submitting ? 'Logging...' : 'Confirm'}
                    </button>
                </div>
            </div>
        </div>
    );
};

const GlobalThreatMap = ({ globalIndex, lastUpdatedAt, onRefresh }) => {
    const [tooltip, setTooltip] = useState(null);
    const [camera, setCamera] = useState({ k: 1, tx: 0, ty: 0 });
    const [drill, setDrill] = useState(null); // { region, lat, lon, count, maxSeverity } | null
    const [regionThreats, setRegionThreats] = useState(null); // null = loading, [] = none
    const [threatsError, setThreatsError] = useState(false);
    const [globeFailed, setGlobeFailed] = useState(false);
    const [flatMode, setFlatMode] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [reviewTarget, setReviewTarget] = useState(null); // threat queue detail modal
    const [ackTarget, setAckTarget] = useState(null);
    const [rotatePaused, setRotatePaused] = useState(false); // globe auto-rotate toggle
    const [refreshing, setRefreshing] = useState(false);
    const [nowT, setNowT] = useState(() => Date.now()); // drives the "updated Xm ago" tick
    const { user: currentUser } = useAuth();
    const [searchParams, setSearchParams] = useSearchParams();
    const mapWrapRef = useRef(null);
    const lastParamRef = useRef(null); // region deep-link we've already handled

    const webglAvailable = useMemo(() => supportsWebGL(), []);
    const globeMode = webglAvailable && !globeFailed && !flatMode;

    // keep button state in sync with the browser's fullscreen lifecycle (ESC exits too)
    useEffect(() => {
        const onFullscreenChange = () => setIsFullscreen(!!document.fullscreenElement);
        document.addEventListener('fullscreenchange', onFullscreenChange);
        return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
    }, []);

    const toggleFullscreen = useCallback(() => {
        const el = mapWrapRef.current;
        if (!el) return;
        if (document.fullscreenElement) {
            document.exitFullscreen?.().catch(() => {});
        } else {
            el.requestFullscreen?.().catch(() => {});
        }
    }, []);

    const geo = useMemo(() => {
        const countries = feature(worldAtlas, worldAtlas.objects.countries);
        const projection = geoNaturalEarth1().fitSize([WIDTH, HEIGHT], countries);
        const pathGen = geoPath(projection);
        return { projection, pathGen, countries, graticule: pathGen(geoGraticule10()) };
    }, []);

    // static star points behind the flat projection — born once, cheap forever
    const stars = useMemo(() => {
        const arr = [];
        for (let i = 0; i < 110; i++) {
            arr.push({
                x: Math.random() * WIDTH,
                y: Math.random() * HEIGHT,
                r: 0.5 + Math.random() * 0.9,
                o: 0.12 + Math.random() * 0.38,
                c: Math.random() > 0.75 ? '#5eead4' : '#94a3b8'
            });
        }
        return arr;
    }, []);

    const hotspots = useMemo(
        () =>
            (globalIndex?.hotspots ?? [])
                .filter((h) => Number.isFinite(h.lat) && Number.isFinite(h.lon))
                .map((h) => {
                    const xy = geo.projection([h.lon, h.lat]);
                    return xy ? { ...h, x: xy[0], y: xy[1] } : null;
                })
                .filter(Boolean),
        [globalIndex, geo]
    );

    const hqXY = geo.projection([HQ.lon, HQ.lat]);

    // Never let one malformed geometry crash the whole dashboard:
    // a thrown error here would unmount the route and render a blank page.
    const safePath = (featureItem) => {
        try {
            return geo.pathGen(featureItem) || undefined;
        } catch {
            return undefined;
        }
    };

    const isZoomed = camera.k > 1.01;

    const resetView = useCallback(() => {
        setCamera({ k: 1, tx: 0, ty: 0 });
        setDrill(null);
        setRegionThreats(null);
        setThreatsError(false);
        setTooltip(null);
        lastParamRef.current = null;
        // forget any region deep-link so WORLD VIEW is genuinely the world view
        if (searchParams.get('region')) setSearchParams({}, { replace: true });
    }, [searchParams, setSearchParams]);

    // tick the "updated Xm ago" readout every 5 seconds while mounted
    useEffect(() => {
        const id = setInterval(() => setNowT(Date.now()), 5000);
        return () => clearInterval(id);
    }, []);

    // Human "UPDATED 5s AGO / 2m AGO" from a fetch timestamp
    const formatAge = useCallback((stamp) => {
        if (!stamp) return null;
        const ageSec = Math.max(0, Math.round((nowT - stamp) / 1000));
        if (!Number.isFinite(ageSec)) return null;
        if (ageSec < 8) return 'JUST NOW';
        if (ageSec < 60) return `UPDATED ${ageSec}s AGO`;
        const m = Math.floor(ageSec / 60);
        return `UPDATED ${m}m AGO`;
    }, [nowT]);
    const ageLabel = formatAge(lastUpdatedAt);

    const handleRefresh = useCallback(async () => {
        if (refreshing) return;
        setRefreshing(true);
        try { await onRefresh?.(); } finally {
            setTimeout(() => setRefreshing(false), 700); // keep the spin readable
        }
    }, [refreshing, onRefresh]);

    // the hottest region right now — most recently seen threat anywhere
    const freshestRegion = useMemo(() => {
        let best = null;
        for (const h of hotspots) {
            if (!h.lastSeen) continue;
            if (!best || new Date(h.lastSeen) > new Date(best.lastSeen)) best = h;
        }
        return best?.region ?? null;
    }, [hotspots]);

    // desk shortcuts: F toggles fullscreen, W pulls back to the world view
    useEffect(() => {
        const onKey = (e) => {
            if (e.altKey || e.ctrlKey || e.metaKey) return;
            const tag = e.target?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            if (e.key === 'f' || e.key === 'F') toggleFullscreen();
            else if (e.key === 'w' || e.key === 'W') resetView();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [toggleFullscreen, resetView]);

    const openRegion = useCallback(
        async (h) => {
            const [cx, cy] = geo.projection([h.lon, h.lat]);
            const k = zoomScaleFor(h.count);
            setCamera({ k, tx: WIDTH / 2 - k * cx, ty: HEIGHT / 2 - k * cy }); // SVG-mode fallback camera
            setDrill({ region: h.region, lat: h.lat, lon: h.lon, count: h.count, maxSeverity: h.maxSeverity });
            setTooltip(null);
            setRegionThreats(null);
            setThreatsError(false);
            try {
                const res = await axios.get(`/api/metrics/dashboard/regions/${encodeURIComponent(h.region)}/threats`, { timeout: 20000 });
                setRegionThreats(res.data ?? []);
            } catch {
                setThreatsError(true);
                setRegionThreats([]);
            }
        },
        [geo]
    );

    // region deep-link from the threat queue (?region=UNITED%20STATES) — drill in
    // once the hotspots load, and re-drill when the link changes to another region
    useEffect(() => {
        const regionParam = searchParams.get('region');
        if (!regionParam || regionParam === lastParamRef.current) return;
        const h = hotspots.find((x) => x.region.toLowerCase() === regionParam.toLowerCase());
        if (h) {
            lastParamRef.current = regionParam;
            openRegion(h);
        }
    }, [searchParams, hotspots, openRegion]);

    const maxCount = hotspots.reduce((m, h) => Math.max(m, h.count), 1);

    const mapGroupStyle = {
        transform: `translate(${camera.tx}px, ${camera.ty}px) scale(${camera.k})`,
        transformOrigin: '0 0',
        transition: 'transform 600ms cubic-bezier(0.4, 0, 0.2, 1)'
    };

    // Tooltip coordinates are always CSS px relative to the map area.
    // 'pointer' anchors to the cursor (globe markers), 'dot' anchors to the
    // hotspot's position on the flat projection (SVG hover + rank rows).
    const showTooltip = (h, anchor, evt) => {
        const rect = mapWrapRef.current?.getBoundingClientRect();
        if (!rect) return;
        const x = anchor === 'pointer' && evt ? evt.clientX - rect.left : (h.x / WIDTH) * rect.width;
        const y = anchor === 'pointer' && evt ? evt.clientY - rect.top : (h.y / HEIGHT) * rect.height;
        setTooltip({ ...h, x, y });
    };

    const hideTooltip = useCallback(() => setTooltip(null), []);

    // The region list is a lean projection; fetch the full record (IOCs, CVEs,
    // source) before opening the detail modal so it reads like the queue's.
    const openThreatModal = useCallback(async (t) => {
        try {
            const res = await axios.get(`/api/threats/${t.id}`, { timeout: 15000 });
            setReviewTarget(res.data ?? t);
        } catch {
            setReviewTarget(t); // fall back to the row we already have
        }
    }, []);

    // Same dispose flow the threat queue uses, so reports/audit stay consistent.
    const handleBuildReport = async (id) => {
        const tid = toast.loading('Building report...');
        try {
            const res = await axios.post('/api/reports/create', { artifact_id: id, type: 'Threat' });
            const reportId = res.data?.id;
            if (reportId) {
                const dl = await axios.get(`/api/reports/download?id=${reportId}`, { responseType: 'blob' });
                const url = window.URL.createObjectURL(new Blob([dl.data], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
                const a = document.createElement('a');
                a.href = url;
                const title = (res.data?.title || 'threat').replace(/[^\w\-]+/g, '_').slice(0, 80);
                a.setAttribute('download', `threat_report_${title}.docx`);
                document.body.appendChild(a);
                a.click();
                a.remove();
                window.URL.revokeObjectURL(url);
            }
            toast.success('Report generated', { id: tid });
        } catch (err) {
            toast.error(`Report generation failed: ${err.response?.data || err.message}`, { id: tid });
        }
    };

    const handleDiscardThreat = async (id) => {
        const tid = toast.loading('Discarding...');
        try {
            await axios.post('/api/threats/discard', { ThreatId: id });
            toast.success('Threat discarded', { id: tid });
            setRegionThreats((p) => (p ?? []).filter((t) => t.id !== id));
        } catch {
            toast.error('Failed to discard', { id: tid });
        }
    };

    const handleAcknowledgeConfirm = async (id, note) => {
        const tid = toast.loading('Acknowledging...');
        try {
            const userName = currentUser?.userName || currentUser?.email || 'Analyst';
            await axios.post(`/api/threats/${id}/acknowledge`, { AcknowledgedBy: userName, Note: note });
            toast.success('Logged to audit trail', { id: tid });
            setAckTarget(null);
            setRegionThreats((p) => (p ?? []).filter((t) => t.id !== id));
        } catch {
            toast.error('Failed to acknowledge', { id: tid });
            setAckTarget(null);
        }
    };

    // Shared list renderers — used by both the right rail and the fullscreen panel.
    const renderRankList = () => (
        <ol className={styles.rankList}>
            {hotspots.map((h, i) => {
                const fresh = h.region === freshestRegion;
                return (
                    <li key={h.region}>
                        <button
                            type="button"
                            className={`${styles.rankRow} ${drill?.region === h.region ? styles.rankRowActive : ''} ${fresh ? styles.rankRowFreshest : ''}`}
                            onClick={() => openRegion(h)}
                            onMouseEnter={(e) => !globeMode && showTooltip(h, 'dot', e)}
                            onMouseLeave={hideTooltip}
                        >
                            <span className={styles.rankNum}>{String(i + 1).padStart(2, '0')}</span>
                            <span className={styles.rankDot} style={{ background: severityColor(h.maxSeverity) }} />
                            <span className={styles.rankRegion}>{h.region}</span>
                            {fresh && (
                                <span className={styles.freshDot} title="Freshest origin — most recently seen threat is here" />
                            )}
                            <span className={styles.rankCount}>{h.count}</span>
                        </button>
                    </li>
                );
            })}
        </ol>
    );

    const renderDrillList = () => (
        <ol className={styles.drillList}>
            {regionThreats.map((t, i) => {
                const color = severityColor(t.severity);
                return (
                    <li
                        key={t.id}
                        style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}
                        className={styles.drillItem}
                    >
                        <button
                            type="button"
                            className={styles.drillRow}
                            onClick={() => openThreatModal(t)}
                            title="Open threat details"
                        >
                            <span className={styles.drillNum}>{String(i + 1).padStart(2, '0')}</span>
                            <span className={styles.drillChip} style={{ color, borderColor: color }}>
                                {severityLabel(t.severity)}
                            </span>
                            <span className={styles.drillBody}>
                                <span className={styles.drillTitle}>{t.title}</span>
                                <span className={styles.drillMeta}>
                                    {t.threatType} · {formatDate(t.lastSeen)} · conf {t.confidence}%
                                </span>
                            </span>
                        </button>
                    </li>
                );
            })}
        </ol>
    );

    // Same disposition modals the threat queue uses. While the map owns the
    // screen in fullscreen, they must be portaled INSIDE mapWrap: a fullscreen
    // element sits in the browser "top layer" above all normal page content,
    // so a root-level modal would render underneath the canvas.
    const renderModals = () => (
        <>
            {ackTarget && (
                <AcknowledgeModal threat={ackTarget} onConfirm={handleAcknowledgeConfirm} onClose={() => setAckTarget(null)} />
            )}
            <ThreatReviewModal
                threat={reviewTarget}
                onClose={() => setReviewTarget(null)}
                onBuildReport={handleBuildReport}
                onAcknowledge={(t) => { setReviewTarget(null); setAckTarget(t); }}
                onDiscard={handleDiscardThreat}
            />
        </>
    );

    const renderGlobe = () => (
        <GlobeBoundary onFail={() => setGlobeFailed(true)}>
            <Suspense
                fallback={
                    <div className={styles.globeLoading}>
                        <span className={styles.drillPulse} />
                        <span>Calibrating globe…</span>
                    </div>
                }
            >
                <GlobeLayer
                    hotspots={hotspots}
                    hq={HQ}
                    drill={drill}
                    onDrill={openRegion}
                    onTooltip={setTooltip}
                    onUnsupported={() => setGlobeFailed(true)}
                    rotatePaused={rotatePaused}
                    freshestRegion={freshestRegion}
                />
            </Suspense>
        </GlobeBoundary>
    );

    const renderFlatMap = () => (
        <svg
            className={styles.mapSvg}
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label="World map of threat origins"
        >
            {/* starfield — quiet depth behind the projection */}
            <g className={styles.starLayer}>
                {stars.map((s, i) => (
                    <circle key={i} cx={s.x} cy={s.y} r={s.r} fill={s.c} opacity={s.o} />
                ))}
            </g>

            {/* graticule stays fixed so camera motion reads clearly */}
            <path d={geo.graticule} className={styles.graticule} />

            {isZoomed && (
                <rect x={0} y={0} width={WIDTH} height={HEIGHT} onClick={resetView} className={styles.mapHitZone} />
            )}

            <g style={mapGroupStyle}>
                {/* landmasses — use converted GeoJSON features (raw topojson geometries crash d3-geo) */}
                {geo.countries.features.map((f, i) => (
                    <path key={f.properties?.name || `c${i}`} d={safePath(f)} className={styles.country} />
                ))}

                {/* arcs from top hotspots to HQ — hidden while zoomed to reduce clutter */}
                {!isZoomed && (
                    <g className={styles.arcLayer}>
                        {hotspots
                            .slice(0, 6)
                            .filter((p) => Math.hypot(p.x - hqXY[0], p.y - hqXY[1]) > 140)
                            .map((p, i) => {
                                const dist = Math.hypot(p.x - hqXY[0], p.y - hqXY[1]);
                                const mx = (p.x + hqXY[0]) / 2;
                                const my = Math.min(p.y, hqXY[1]) - dist * 0.22;
                                const d = `M ${p.x} ${p.y} Q ${mx} ${my} ${hqXY[0]} ${hqXY[1]}`;
                                const color = severityColor(p.maxSeverity);
                                return (
                                    <React.Fragment key={`frag-${p.region}`}>
                                        <path d={d} className={styles.arc} stroke={color} />
                                        <circle
                                            r={2}
                                            fill={color}
                                            className={styles.arcDot}
                                            style={{
                                                offsetPath: `path("${d}")`,
                                                offsetRotate: '0deg',
                                                animation: `arcTravel ${4.5 + i * 0.7}s linear ${-(i * 0.8)}s infinite`
                                            }}
                                        />
                                    </React.Fragment>
                                );
                            })}
                    </g>
                )}

                {/* HQ marker */}
                <g className={styles.hq}>
                    <circle cx={hqXY[0]} cy={hqXY[1]} r={10} className={styles.hqHalo} />
                    <circle cx={hqXY[0]} cy={hqXY[1]} r={3.2} className={styles.hqCore} />
                    <text x={hqXY[0] + 8} y={hqXY[1] - 6} className={styles.hqLabel}>{HQ.label}</text>
                </g>

                {/* threat hotspots */}
                <g className={styles.dotLayer}>
                    {hotspots.map((h, i) => {
                        const r = Math.min(3.5 + Math.sqrt(h.count / maxCount) * 10, 15);
                        const color = severityColor(h.maxSeverity);
                        const active = drill?.region === h.region;
                        return (
                            <g
                                key={h.region}
                                className={styles.hotspot}
                                onMouseEnter={(e) => !isZoomed && showTooltip(h, 'dot', e)}
                                onMouseLeave={hideTooltip}
                                onClick={() => openRegion(h)}
                            >
                                <circle cx={h.x} cy={h.y} r={r * 2.1} fill={color} className={styles.halo} />
                                <circle cx={h.x} cy={h.y} r={r} fill={color} className={styles.core} style={{ opacity: active ? 1 : 0.9 }} />
                                {!isZoomed && i < 12 && (
                                    <circle
                                        className={styles.pulseRing}
                                        cx={h.x}
                                        cy={h.y}
                                        r={Math.max(r, 4)}
                                        stroke={color}
                                        style={{ animationDelay: `${-(i % 7) * 0.42}s` }}
                                    />
                                )}
                                {active && (
                                    <circle cx={h.x} cy={h.y} r={r + 5} fill="none" stroke={color} strokeWidth={1.4} className={styles.selectedRing} />
                                )}
                            </g>
                        );
                    })}
                </g>
            </g>

            {/* soft radar sweep across the field — the desk is watching */}
            {!isZoomed && (
                <defs>
                    <linearGradient id="scanGrad" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="rgba(94, 234, 212, 0)" />
                        <stop offset="50%" stopColor="rgba(94, 234, 212, 0.09)" />
                        <stop offset="100%" stopColor="rgba(94, 234, 212, 0)" />
                    </linearGradient>
                </defs>
            )}
            {!isZoomed && (
                <g className={styles.scanLayer} aria-hidden="true">
                    <rect className={styles.scanSweep} fill="url(#scanGrad)" width={44} height={HEIGHT} />
                </g>
            )}
        </svg>
    );

    return (
        <>
            <div className={styles.wrapper}>
                <div className={styles.mapPanel}>
                    <div className={styles.panelHeader}>
                        <span className={styles.panelTitle}>
                            {drill ? `ZOOMED ▸ ${drill.region.toUpperCase()}` : globeMode ? 'THREAT ORIGIN GLOBE' : 'THREAT ORIGIN MAP'}
                        </span>
                        <span className={styles.panelMeta}>
                            <span className={styles.liveDot} />
                            {drill ? `${drill.count} THREATS HERE` : `${hotspots.length} REGIONS`}
                            {!drill && globalIndex?.unlocated > 0 && (
                                <span className={styles.unlocated}> · {globalIndex.unlocated} UNLOCATED</span>
                            )}
                            {ageLabel && <span className={styles.unlocated}> · {ageLabel}</span>}
                        </span>
                    </div>

                    <div className={styles.mapWrap} ref={mapWrapRef}>
                        {globeMode ? renderGlobe() : renderFlatMap()}

                        {drill && !isFullscreen && (
                            <button type="button" className={styles.zoomChip} onClick={resetView}>
                                <ArrowLeft size={12} /> WORLD VIEW <span className={styles.kbdHint}>(W)</span>
                            </button>
                        )}

                        {/* top origins live inside the fullscreen view too */}
                        {isFullscreen && (
                            <aside className={styles.fsPanel} aria-label="Threat origins">
                                <div className={styles.fsPanelHeader}>
                                    {drill ? (
                                        <>
                                            <button type="button" className={styles.fsBack} onClick={resetView} aria-label="Back to world view">
                                                <ArrowLeft size={13} />
                                            </button>
                                            <span className={styles.fsTitle}>{drill.region.toUpperCase()}</span>
                                            <span className={styles.fsCount}>{drill.count}</span>
                                        </>
                                    ) : (
                                        <span className={styles.fsTitle}>TOP ORIGINS{ageLabel ? ` · ${ageLabel}` : ''}</span>
                                    )}
                                </div>
                                <div className={styles.fsPanelBody}>
                                    {drill ? (
                                        regionThreats === null ? (
                                            <div className={styles.drillLoading}>
                                                <span className={styles.drillPulse} />
                                                <span>Scanning region…</span>
                                            </div>
                                        ) : threatsError ? (
                                            <div className={styles.drillError}>
                                                <span>Network hiccup while fetching this region.</span>
                                                <button type="button" className={styles.retryBtn} onClick={() => openRegion(drill)}>
                                                    <RefreshCw size={12} /> Retry
                                                </button>
                                            </div>
                                        ) : regionThreats.length === 0 ? (
                                            <div className={styles.drillEmpty}>No threats tagged to this region yet.</div>
                                        ) : (
                                            renderDrillList()
                                        )
                                    ) : hotspots.length === 0 ? (
                                        <div className={styles.rankEmpty}>Awaiting geo data…</div>
                                    ) : (
                                        renderRankList()
                                    )}
                                </div>
                            </aside>
                        )}

                    {/* map controls — view toggle + fullscreen */}
                    <div className={styles.mapControls}>
                        {webglAvailable && (
                            <button
                                type="button"
                                className={`${styles.mapControlBtn} ${flatMode ? styles.mapControlActive : ''}`}
                                onClick={() => setFlatMode((m) => !m)}
                                title={flatMode ? 'Switch to 3D globe' : 'Switch to flat map'}
                                aria-label={flatMode ? 'Switch to 3D globe' : 'Switch to flat map'}
                            >
                                {flatMode ? <Globe size={13} /> : <Map size={13} />}
                            </button>
                        )}
                        {globeMode && (
                            <button
                                type="button"
                                className={`${styles.mapControlBtn} ${rotatePaused ? styles.mapControlActive : ''}`}
                                onClick={() => setRotatePaused((p) => !p)}
                                title={rotatePaused ? 'Resume globe rotation' : 'Pause globe rotation'}
                                aria-label={rotatePaused ? 'Resume globe rotation' : 'Pause globe rotation'}
                                aria-pressed={rotatePaused}
                            >
                                {rotatePaused ? <Play size={13} /> : <Pause size={13} />}
                            </button>
                        )}
                        <button
                            type="button"
                            className={`${styles.mapControlBtn} ${refreshing ? styles.mapControlActive : ''}`}
                            onClick={handleRefresh}
                            title="Refresh data"
                            aria-label="Refresh data"
                        >
                            <RefreshCw size={13} className={refreshing ? styles.spin : undefined} />
                        </button>
                        <button
                            type="button"
                            className={styles.mapControlBtn}
                            onClick={toggleFullscreen}
                            title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
                            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                        >
                            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                        </button>
                    </div>

                    {/* hover tooltip — pointer-anchored on the globe, dot-anchored on the SVG */}
                    {tooltip && !(globeMode === false && isZoomed) && (
                        <div className={styles.tooltip} style={{ left: tooltip.x, top: tooltip.y }}>
                            <div className={styles.tooltipRegion}>{tooltip.region}</div>
                            <div className={styles.tooltipMeta}>
                                {tooltip.count} threat{tooltip.count !== 1 ? 's' : ''} · max {severityLabel(tooltip.maxSeverity)}
                            </div>
                            <div className={styles.tooltipThreat} title={tooltip.topThreatTitle}>
                                {tooltip.topThreatTitle}
                            </div>
                        </div>
                    )}

                    {/* empty state */}
                    {hotspots.length === 0 && (
                        <div className={styles.emptyOverlay}>
                            <span className={styles.emptyTitle}>NO LOCATED THREATS YET</span>
                            <span className={styles.emptyText}>
                                Regions are inferred by AI as threats are ingested. Older reports may show up here after re-enrichment.
                            </span>
                        </div>
                    )}
                </div>

                <div className={styles.panelFooter}>
                    {drill
                        ? 'Every row below is a live threat in this region · click another hotspot to switch'
                        : globeMode
                            ? 'Drag to rotate · click a region to dive in and see every threat under it'
                            : 'Approximate origins inferred from report text · click a region to zoom in'}
                </div>
            </div>

            {/* right rail: ranked origins in panorama, region threats when zoomed */}
            <aside className={styles.rankPanel}>
                {drill ? (
                    <>
                        <div className={styles.drillHeader}>
                            <button type="button" className={styles.backBtn} onClick={resetView} aria-label="Back to world view">
                                <ArrowLeft size={14} />
                            </button>
                            <span className={styles.drillRegion}>{drill.region}</span>
                            <span className={styles.drillCount}>{drill.count}</span>
                        </div>
                        <div className={styles.drillSub}>
                            {regionThreats === null
                                ? 'Loading threats…'
                                : threatsError
                                    ? 'Could not load threats — retry below'
                                    : 'Every threat located here · severity first'}
                        </div>

                        {regionThreats === null ? (
                            <div className={styles.drillLoading}>
                                <span className={styles.drillPulse} />
                                <span>Scanning region…</span>
                            </div>
                        ) : threatsError ? (
                            <div className={styles.drillError}>
                                <span>Network hiccup while fetching this region.</span>
                                <button type="button" className={styles.retryBtn} onClick={() => openRegion(drill)}>
                                    <RefreshCw size={12} /> Retry
                                </button>
                            </div>
                        ) : regionThreats.length === 0 ? (
                            <div className={styles.drillEmpty}>No threats tagged to this region yet.</div>
                        ) : (
                            renderDrillList()
                        )}
                    </>
                ) : hotspots.length === 0 ? (
                    <div className={styles.rankEmpty}>Awaiting geo data…</div>
                ) : (
                    <>
                        <div className={styles.rankHeader}>TOP ORIGINS</div>
                        {renderRankList()}
                    </>
                )}
            </aside>
            </div>

            {/* fullscreen puts mapWrap in the browser top layer → portal modals
                inside it so they paint above the canvas; normal mode keeps the
                plain fixed overlay (proven, no clipping surprises) */}
            {isFullscreen && mapWrapRef.current
                ? createPortal(renderModals(), mapWrapRef.current)
                : renderModals()}
        </>
    );
};

export default GlobalThreatMap;