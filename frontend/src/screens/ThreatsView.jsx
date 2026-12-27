import React, { useEffect, useState, useCallback } from 'react';
import axios from 'axios';
import { ArrowRight, Trash2, Clock, AlertCircle, RotateCw, ArrowUp, CheckCheck, X, Layers, Zap, Database, Download, Filter, ChevronDown, ArrowUpDown, SlidersHorizontal, LogIn, Share2, Sparkles, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { toast } from 'react-hot-toast';
import EmptyState from '../components/common/EmptyState';
import IntelligenceFilterBar from '../components/intelligence/IntelligenceFilterBar';
import ThreatDetailsModal from '../components/intelligence/ThreatDetailsModal';
import ThreatReviewModal from '../components/intelligence/ThreatReviewModal';
import AssignThreatModal from '../components/intelligence/AssignThreatModal';
import ReviewActionModal from '../components/intelligence/ReviewActionModal';
import Select from '../components/common/Select';
import styles from './TopicsView.module.css';

const SOURCE_THEMES = {
    'alienvault otx': '#10B981', 'the hacker news': '#EF4444', 'cisa kev': '#3B82F6',
    'bleepingcomputer': '#0284C7', 'techpoint africa': '#c2410c', 'it news africa': '#E11D48',
    'cert nigeria': '#16A34A', 'ngcert': '#16A34A',
};

const CATEGORY_COLORS = {
    'Browsers': '#6366F1', 'Network Infrastructure': '#0EA5E9', 'Operating Systems': '#8B5CF6',
    'Identity & Authentication': '#F59E0B', 'Email & Phishing': '#EF4444', 'Cloud Services': '#06B6D4',
    'Endpoints': '#84CC16', 'Web Applications': '#c2410c', 'Mobile': '#EC4899',
    'Financial Systems': '#10B981', 'Vulnerability/CVE': '#DC2626', 'Malware': '#B91C1C',
    'Threat Actor Activity': '#7C3AED', 'Uncategorized': '#6B7280',
};

const getSourceColor = (name) => {
    if (!name) return '#6B7280';
    const key = Object.keys(SOURCE_THEMES).find(k => name.toLowerCase().includes(k));
    return key ? SOURCE_THEMES[key] : '#6B7280';
};

const getCategoryColor = (c) => CATEGORY_COLORS[c] || '#6B7280';

const getConfidenceLabel = (score) => {
    if (score >= 90) return 'Very High Confidence';
    if (score >= 70) return 'High Confidence';
    if (score >= 50) return 'Moderate Confidence';
    if (score >= 30) return 'Low Confidence';
    return 'Unverified';
};

const getFreshnessLabel = (ingestedAt) => {
    const hrs = (Date.now() - new Date(ingestedAt)) / 3600000;
    if (hrs < 1) return 'Just now';
    if (hrs < 6) return `${Math.floor(hrs)}h ago`;
    if (hrs < 24) return 'Today';
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
};

const isSlaBreached = (ingestedAt) => {
    const hrs = (Date.now() - new Date(ingestedAt)) / 3600000;
    return hrs > 48;
};

const PAGE_SIZE = 15;

const matchesQuery = (threat, query) => {
    const q = (query || '').trim().toLowerCase();
    if (!q) return true;
    const source = typeof threat.source === 'string' ? threat.source : (threat.source?.name || '');
    const haystack = [
        threat.title,
        threat.summary,
        threat.category,
        source,
        threat.acknowledgedBy,
        threat.acknowledgementNote,
    ].filter(Boolean).join(' ').toLowerCase();
    return q.split(/\s+/).every(term => haystack.includes(term));
};

const Pager = ({ page, totalPages, totalItems, onPage }) => {
    if (totalItems === 0) return null;
    const from = (page - 1) * PAGE_SIZE + 1;
    const to = Math.min(totalItems, page * PAGE_SIZE);

    const numbers = [];
    if (totalPages <= 7) {
        for (let i = 1; i <= totalPages; i++) numbers.push(i);
    } else {
        numbers.push(1);
        if (page > 3) numbers.push('…');
        for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) numbers.push(i);
        if (page < totalPages - 2) numbers.push('…');
        numbers.push(totalPages);
    }

    return (
        <nav className={styles.pager} aria-label="Threat list pagination">
            <span className={styles.pagerInfo}>Showing {from}–{to} of {totalItems}</span>
            <div className={styles.pagerControls}>
                <button type="button" className={styles.pagerButton} onClick={() => onPage(page - 1)} disabled={page <= 1}>Previous</button>
                {numbers.map((n, i) => n === '…'
                    ? <span key={`gap-${i}`} className={styles.pagerEllipsis} aria-hidden="true">…</span>
                    : (
                        <button
                            key={n}
                            type="button"
                            className={`${styles.pagerButton} ${n === page ? styles.pagerButtonActive : ''}`}
                            aria-current={n === page ? 'page' : undefined}
                            aria-label={`Page ${n}`}
                            onClick={() => onPage(n)}
                        >
                            {n}
                        </button>
                    ))}
                <button type="button" className={styles.pagerButton} onClick={() => onPage(page + 1)} disabled={page >= totalPages}>Next</button>
            </div>
        </nav>
    );
};

// ─── Acknowledge Modal ───────────────────────────────────────
const AcknowledgeModal = ({ threat, onConfirm, onClose }) => {
    const [note, setNote] = useState('');
    const [submitting, setSubmitting] = useState(false);

    return (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.6)', backdropFilter:'blur(4px)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
            <div style={{ background:'var(--bg-panel)', border:'1px solid var(--border-color)', borderRadius:'12px', padding:'1.75rem', width:'460px', maxWidth:'95vw', boxShadow:'var(--shadow-md)' }}>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'1.25rem' }}>
                    <h2 style={{ margin:0, color:'var(--text-primary)', fontSize:'1rem', fontWeight:700 }}>Acknowledge Threat Topic</h2>
                    <button onClick={onClose} style={{ background:'transparent', border:'none', cursor:'pointer', color:'var(--text-muted)', padding:'2px' }}><X size={18}/></button>
                </div>
                <p style={{ margin:'0 0 1rem', color:'var(--text-secondary)', fontSize:'0.82rem', lineHeight:1.6 }}>
                    This will log <strong style={{ color:'var(--text-primary)' }}>"{threat.title}"</strong> to the audit trail and remove it from the active queue without creating an advisory.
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

// ─── Threat Card ─────────────────────────────────────────────
const ThreatCard = ({ threat, safeFormatDate, onPickUp, onRelease, onEscalate, onClose, onPendingClosure, onBackToReview, onAcknowledge, isPublic, onOpen, mode = 'pending', canAssign = false, onAssign }) => {
    const score = Math.round(threat.confidence);
    const category = threat.category && threat.category !== 'Uncategorized' ? threat.category : 'Needs Classification';
    const sla = isSlaBreached(threat.ingestedAt);
    const techniques = (threat.mitreTechniques || '').split(',').map(t => t.trim()).filter(Boolean);

    let priority = 'LOW', severityClass = styles.severityLow;
    if (score >= 90) { priority = 'CRITICAL'; severityClass = styles.severityCritical; }
    else if (score >= 70) { priority = 'HIGH'; severityClass = styles.severityHigh; }
    else if (score >= 40) { priority = 'MEDIUM'; severityClass = styles.severityMedium; }

    let sourceLink = threat.sourceLink || null;
    try { if (!sourceLink && threat.metadataJson) { const m = JSON.parse(threat.metadataJson); sourceLink = m.Link || m.link || m.url || m.Url; } } catch {}
    const sourceName = (typeof threat.source === 'string' ? threat.source : threat.source?.name || '').trim();

    const openDetails = (e) => {
        if (e.target.closest('a, button, input, label, select, textarea')) return;
        onOpen(threat);
    };

    return (
        <div
            className={`${styles.card} ${severityClass}`}
            onClick={openDetails}
            onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(threat); }
            }}
            role="button"
            tabIndex={0}
            style={{ cursor: 'pointer' }}
        >
            <div className={styles.cardMain}>
                {/* 1. Top row: tags + timestamp + source chip */}
                <div className={styles.cardHeader}>
                    <div className={styles.cardHeaderLeft}>
                        <span className={styles.categoryBadge}>{category}</span>
                        <span className={styles.classificationBadge}>{isPublic ? 'TLP:CLEAR' : 'TLP:AMBER'}</span>
                        <span className={styles.confidenceBadge}>{getConfidenceLabel(score)}</span>
                        <span className={styles.cardTimestamp} title={getFreshnessLabel(threat.ingestedAt)}><Clock size={11}/> {safeFormatDate(threat.firstSeen || threat.ingestedAt)}</span>
                    </div>
                    {sourceName && (
                        <div className={styles.sourceChip} style={{ '--source-color': getSourceColor(sourceName) }}>
                            {sourceName}
                        </div>
                    )}
                </div>

                {/* 2. Title */}
                <h3 className={styles.cardTitle}>{threat.title}</h3>

                {/* 3. Body text */}
                <p className={styles.cardBody}>{threat.summary || 'No summary available.'}</p>

                {/* 3b. ATT&CK techniques extracted by the AI enrichment pass */}
                {techniques.length > 0 && (
                    <div className={styles.techniqueRow}>
                        {techniques.slice(0, 6).map(t => (
                            <a
                                key={t}
                                href={`https://attack.mitre.org/techniques/${t.replace('.', '/')}/`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={styles.techniqueChip}
                                title={`MITRE ATT&CK ${t}`}
                            >
                                {t}
                            </a>
                        ))}
                        {techniques.length > 6 && (
                            <span className={styles.techniqueMore}>+{techniques.length - 6}</span>
                        )}
                    </div>
                )}

                {/* 4. Metadata row */}
                <div className={styles.cardMetadataRow}>
                    <div className={styles.metaItem}>
                        <span className={styles.metaLabel}>Confidence</span>
                        <span className={styles.metaValue}>{score}%</span>
                    </div>
                    <div className={styles.metaItem}>
                        <span className={styles.metaLabel}>Source</span>
                        <span className={styles.metaValue}>{sourceName || '—'}</span>
                    </div>
                    <div className={styles.metaItem}>
                        <span className={styles.metaLabel}>Indicators</span>
                        <span className={styles.metaValue}>{threat.indicatorCount ?? (threat.indicators||[]).length} Found</span>
                    </div>
                    {sla && (
                        <div className={styles.slaBadge}><Zap size={10}/> SLA BREACH</div>
                    )}
                </div>

                {mode === 'review' && !isPublic && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '6px' }}>
                        Assigned to {threat.assignedToName || 'Analyst'} · {safeFormatDate(threat.assignedAt)}
                    </div>
                )}
                {mode === 'ongoing' && !isPublic && (
                    <div className={styles.ongoingInfo}>
                        <span className={styles.ongoingBadge}>Pending closure</span>
                        <span className={styles.ongoingNote}>{threat.pendingClosureNote || 'Awaiting closure'}</span>
                        <span className={styles.ongoingMeta}>
                            {threat.assignedToName || threat.pendingClosureBy || 'Analyst'} · {safeFormatDate(threat.pendingClosureAt)}
                        </span>
                    </div>
                )}

                <div className={styles.cardDivider}/>

                {/* 6. Action row */}
                <div className={styles.cardActionRow}>
                    {!isPublic && mode === 'review' && (
                        <>
                            <button className={styles.reviewTertiary} onClick={() => onRelease(threat.id)}>Back to queue</button>
                            {canAssign && (
                                <button className={styles.reviewTertiary} onClick={() => onAssign(threat)}>Assign to</button>
                            )}
                            <button className={styles.reviewTertiary} onClick={() => onPendingClosure(threat)} title="Reviewed / handed off — awaiting others">Ongoing</button>
                        </>
                    )}
                    {!isPublic && mode === 'ongoing' && (
                        <>
                            <button className={styles.reviewTertiary} onClick={() => onBackToReview(threat.id)}>Back to review</button>
                            {canAssign && (
                                <button className={styles.reviewTertiary} onClick={() => onAssign(threat)}>Assign to</button>
                            )}
                        </>
                    )}
                    {sourceLink && (
                        <a href={sourceLink} target="_blank" rel="noopener noreferrer" className={styles.linkAction}>
                            Read Source
                        </a>
                    )}
                    {isPublic ? (
                        <>
                            <span style={{ flex: 1 }} />
                            <Link
                                to="/login"
                                state={{ from: { pathname: '/threats' } }}
                                className={styles.primaryAction}
                                style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                            >
                                <LogIn size={12} /> Sign in to triage
                            </Link>
                        </>
                    ) : mode === 'review' ? (
                        <>
                            <span style={{ flex: 1 }} />
                            <button className={styles.reviewSecondary} onClick={() => onAcknowledge(threat)}>Acknowledge</button>
                            <button className={styles.reviewPrimary} onClick={() => onClose(threat)}>Close</button>
                            <button className={styles.reviewSecondary} onClick={() => onEscalate(threat)}>Escalate</button>
                        </>
                    ) : mode === 'ongoing' ? (
                        <>
                            <span style={{ flex: 1 }} />
                            <button className={styles.reviewSecondary} onClick={() => onAcknowledge(threat)}>Acknowledge</button>
                            <button className={styles.reviewPrimary} onClick={() => onClose(threat)}>Close</button>
                        </>
                    ) : (
                        <>
                            <span style={{ flex: 1 }} />
                            {canAssign && (
                                <button className={styles.secondaryAction} onClick={() => onAssign(threat)} title="Assign this threat to an analyst">Assign to</button>
                            )}
                            <button className={styles.primaryAction} onClick={() => onPickUp(threat.id)}>Pick up</button>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

// ─── Acknowledged Card ────────────────────────────────────────
const AcknowledgedCard = ({ threat, safeFormatDate }) => {
    const catColor = getCategoryColor(threat.category || 'Uncategorized');
    const category = threat.category && threat.category !== 'Uncategorized' ? threat.category : 'Needs Classification';

    return (
        <div className={styles.ackCard}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'0.6rem' }}>
                <div style={{ display:'flex', alignItems:'center', gap:'0.5rem' }}>
                    <span style={{ fontSize:'0.63rem', fontWeight:800, padding:'2px 7px', borderRadius:'3px', border:'1px solid rgba(139,92,246,0.3)', background:'rgba(139,92,246,0.1)', color:'#a78bfa', letterSpacing:'0.06em' }}>ACKNOWLEDGED</span>
                    <span style={{ fontSize:'0.63rem', fontWeight:700, padding:'2px 7px', borderRadius:'3px', background:`${catColor}22`, color:catColor, border:`1px solid ${catColor}44`, display:'flex', alignItems:'center', gap:'3px' }}>
                        <Layers size={9}/> {category}
                    </span>
                </div>
                <span style={{ fontSize:'0.7rem', color:'var(--text-muted)', display:'flex', alignItems:'center', gap:'4px' }}>
                    <Clock size={11}/> {safeFormatDate(threat.acknowledgedAt)}
                </span>
            </div>
            <h3 style={{ margin:'0 0 0.5rem', fontSize:'0.95rem', fontWeight:600, color:'var(--text-primary)' }}>{threat.title}</h3>
            {threat.acknowledgementNote && (
                <div style={{ padding:'0.6rem 0.9rem', background:'rgba(139,92,246,0.06)', borderLeft:'2px solid rgba(139,92,246,0.4)', borderRadius:'0 6px 6px 0', marginBottom:'0.6rem' }}>
                    <p style={{ margin:0, fontSize:'0.8rem', color:'var(--text-secondary)', lineHeight:1.5 }}>
                        <strong style={{ color:'#a78bfa', fontSize:'0.65rem', display:'block', marginBottom:'3px', textTransform:'uppercase', letterSpacing:'0.05em' }}>Analyst Note</strong>
                        {threat.acknowledgementNote}
                    </p>
                </div>
            )}
            <div style={{ fontSize:'0.72rem', color:'var(--text-muted)' }}>
                By: <strong style={{ color:'var(--text-secondary)' }}>{threat.acknowledgedBy || 'Unknown'}</strong>
                &nbsp;·&nbsp; {threat.source?.name || 'Automated Feed'}
            </div>
        </div>
    );
};

// ─── Closed Card ──────────────────────────────────────────────
const ClosedCard = ({ threat, safeFormatDate }) => {
    const score = Math.round(threat.confidence || 0);
    const category = threat.category && threat.category !== 'Uncategorized' ? threat.category : 'Needs Classification';
    const isNA = /^not applicable$/i.test((threat.closeReason || '').trim());
    let sourceLink = null;
    try { const meta = JSON.parse(threat.metadataJson || '{}'); sourceLink = meta.Link || meta.link || meta.url || meta.Url; } catch {}

    return (
        <div className={`${styles.card} ${isNA ? styles.severityLow : styles.severityHigh}`} style={{ cursor: 'default' }}>
            <div className={styles.cardMain}>
                <div className={styles.cardHeader}>
                    <div className={styles.cardHeaderLeft}>
                        <span className={isNA ? styles.closedBadgeNA : styles.closedBadge}>{isNA ? 'Not Applicable' : 'Closed Out'}</span>
                        <span className={styles.categoryBadge}>{category}</span>
                        <span className={styles.confidenceBadge}>{getConfidenceLabel(score)}</span>
                        <span className={styles.cardTimestamp}><Clock size={11}/> {safeFormatDate(threat.closedAt)}</span>
                    </div>
                    {threat.closeReason && !isNA && <span className={styles.closeReasonChip}>{threat.closeReason}</span>}
                </div>
                <h3 className={styles.cardTitle}>{threat.title}</h3>
                {threat.closeNote && <p className={styles.closeNote}>{threat.closeNote}</p>}
                <div className={styles.closedMeta}>
                    Closed by <strong>{threat.closedBy || 'Analyst'}</strong> · {safeFormatDate(threat.closedAt)}
                    {sourceLink && <> · <a href={sourceLink} target="_blank" rel="noopener noreferrer" className={styles.linkAction}>Read Source</a></>}
                </div>
            </div>
        </div>
    );
};

// ─── Main View ────────────────────────────────────────────────
const ThreatsView = ({ isPublic = false }) => {
    const [threats, setThreats] = useState([]);
    const [acknowledgedThreats, setAcknowledgedThreats] = useState([]);
    const [reviewThreats, setReviewThreats] = useState([]);
    const [ongoingThreats, setOngoingThreats] = useState([]);
    const [closedThreats, setClosedThreats] = useState([]);
    const { user: currentUser } = useAuth();
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [lastUpdated, setLastUpdated] = useState(new Date());
    const [error, setError] = useState(null);
    const [sortOrder, setSortOrder] = useState('newest');
    const [activeTab, setActiveTab] = useState('PENDING'); // PENDING | ACTIONING
    const [actioningTab, setActioningTab] = useState('REVIEW'); // REVIEW | ONGOING | CLOSED | ACKNOWLEDGED
    const [mineOnly, setMineOnly] = useState(true);
    const [analystFilter, setAnalystFilter] = useState('All');
    const [dateFilter, setDateFilter] = useState('All');
    const [categoryFilter, setCategoryFilter] = useState('All');
    const [acknowledgeTarget, setAcknowledgeTarget] = useState(null);
    const [detailsTarget, setDetailsTarget] = useState(null);
    const [assignTarget, setAssignTarget] = useState(null);
    const [assigning, setAssigning] = useState(false);
    const [closeTarget, setCloseTarget] = useState(null);
    const [statusTarget, setStatusTarget] = useState(null); // { threat, kind: 'ongoing' | 'escalate' }
    const [actionBusy, setActionBusy] = useState(false);
    const isAdmin = currentUser?.roles?.some(r => /^(admin|super_admin)$/i.test(r));
    const [showBackToTop, setShowBackToTop] = useState(false);
    const [filters, setFilters] = useState({ priority: 'All', days: '7', sector: 'All', startDate: null, endDate: null });
    const [showFilters, setShowFilters] = useState(false);
    const [showSortDropdown, setShowSortDropdown] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [appliedSearch, setAppliedSearch] = useState('');
    const [queueMeta, setQueueMeta] = useState({
        page: 1, pageSize: PAGE_SIZE, total: 0, totalPages: 1,
        scopeTotal: 0, scopeSlaBreached: 0, categories: [],
    });
    const [slaOnly, setSlaOnly] = useState(false);
    const [page, setPage] = useState(1);

    const safeFormatDate = (d) => { 
        try { 
            if (!d) return 'N/A'; 
            const date = new Date(d);
            // Use local formatting
            return date.toLocaleString(undefined, {
                year: 'numeric',
                month: 'short',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                hour12: true
            });
        } catch { 
            return 'Invalid'; 
        }
    };

    const fetchThreats = useCallback(async (isManual = false) => {
        if (isManual) setRefreshing(true);
        try {
            let res;
            if (isPublic) {
                // Lean projection: the full ThreatItem payload can be tens of MB.
                const days = filters.days === 'custom' ? 7 : filters.days;
                try {
                    res = await axios.get('/api/intelligence/public', { params: { days, sector: filters.sector } });
                } catch (publicErr) {
                    if (publicErr.response?.status !== 404) throw publicErr;
                    res = await axios.get('/api/intelligence', { params: { days, sector: filters.sector } });
                }
                // Public feed is a plain array (not the paged analyst shape).
                setThreats(Array.isArray(res.data) ? res.data : []);
            } else {
                // Server-side paged queue: accurate totals/SLA counts, search, category,
                // sort and pagination in SQL (the old endpoint was capped at 500 rows,
                // so "Pending" stuck at 500 regardless of the date filter).
                const params = {
                    priority: filters.priority,
                    sector: filters.sector,
                    category: categoryFilter,
                    sort: sortOrder,
                    slaOnly,
                    page,
                    pageSize: PAGE_SIZE,
                };
                if (filters.days === 'custom') { if (filters.startDate) params.startDate = filters.startDate; if (filters.endDate) params.endDate = filters.endDate; }
                else params.days = filters.days;
                if (appliedSearch.trim()) params.search = appliedSearch.trim();
                if (isManual) params.t = Date.now();
                res = await axios.get('/api/intelligence/queue', { params });
                const data = res.data || {};
                setThreats(Array.isArray(data.items) ? data.items : []);
                setQueueMeta({
                    page: data.page || 1,
                    pageSize: data.pageSize || PAGE_SIZE,
                    total: data.total || 0,
                    totalPages: data.totalPages || 1,
                    scopeTotal: data.scopeTotal || 0,
                    scopeSlaBreached: data.scopeSlaBreached || 0,
                    categories: Array.isArray(data.categories) ? data.categories : [],
                });
                if (data.page && data.page !== page) setPage(data.page);
            }
            setLastUpdated(new Date());
            if (isManual) toast.success('Queue refreshed');
        } catch (e) { setError(e.message); if (isManual) toast.error('Failed to refresh'); }
        finally { setLoading(false); setRefreshing(false); }
    }, [filters.days, filters.endDate, filters.priority, filters.sector, filters.startDate, isPublic,
        categoryFilter, sortOrder, slaOnly, appliedSearch, page]);

    const fetchActioning = useCallback(async () => {
        if (isPublic) return; // actioning queues are analyst-only
        const [reviews, ongoing, closed, acknowledged] = await Promise.allSettled([
            axios.get('/api/threats/reviews'),
            axios.get('/api/threats/ongoing'),
            axios.get('/api/threats/closed'),
            axios.get('/api/threats/acknowledged'),
        ]);
        const pick = (settled) => (settled.status === 'fulfilled' && Array.isArray(settled.value.data) ? settled.value.data : null);
        const r = pick(reviews); if (r) setReviewThreats(r);
        const o = pick(ongoing); if (o) setOngoingThreats(o);
        const c = pick(closed); if (c) setClosedThreats(c);
        const a = pick(acknowledged); if (a) setAcknowledgedThreats(a);
    }, [isPublic]);

    const refreshAll = useCallback(() => {
        fetchThreats();
        fetchActioning();
    }, [fetchThreats, fetchActioning]);

    useEffect(() => { fetchThreats(); fetchActioning(); }, [fetchThreats, fetchActioning]);
    useEffect(() => { setMineOnly(!isAdmin); }, [isAdmin]);
    useEffect(() => {
        const h = () => setShowBackToTop(window.scrollY > 300);
        window.addEventListener('scroll', h);
        return () => window.removeEventListener('scroll', h);
    }, []);

    // Debounce the search box before hitting the server-side queue query.
    useEffect(() => {
        const t = setTimeout(() => setAppliedSearch(searchQuery), 300);
        return () => clearTimeout(t);
    }, [searchQuery]);

    // Any change of view or filter starts back at page 1.
    useEffect(() => { setPage(1); },
        [activeTab, actioningTab, mineOnly, analystFilter, dateFilter, searchQuery, categoryFilter, sortOrder, slaOnly,
            filters.days, filters.priority, filters.sector, filters.startDate, filters.endDate]);

    const changePage = (next) => {
        setPage(next);
        window.scrollTo({ top: 0 });
    };
    const openTab = (tab, { sla = false } = {}) => {
        setActiveTab(tab);
        setSlaOnly(sla);
    };
    const openSub = (sub) => {
        setActiveTab('ACTIONING');
        setActioningTab(sub);
        setSlaOnly(false);
    };

    const handlePickUp = async (id) => {
        const tid = toast.loading('Picking up...');
        try {
            await axios.post(`/api/threats/${id}/pickup`);
            toast.success('Picked up — assigned to you', { id: tid });
            refreshAll();
        } catch (e) {
            toast.error(e.response?.data?.message || 'Could not pick up this threat', { id: tid });
            refreshAll();
        }
    };

    const handleRelease = async (id) => {
        const tid = toast.loading('Releasing...');
        try {
            await axios.post(`/api/threats/${id}/release`);
            toast.success('Returned to the pending queue', { id: tid });
            refreshAll();
        } catch (e) {
            toast.error(e.response?.data?.message || 'Could not release this threat', { id: tid });
        }
    };

    const handleEscalateConfirm = async (id, note) => {
        setActionBusy(true);
        const tid = toast.loading('Escalating...');
        try {
            await axios.post(`/api/threats/${id}/escalate`, { StatusNote: note || '' });
            toast.success('Escalated — moved to Ongoing (pending closure)', { id: tid });
            setStatusTarget(null);
            refreshAll();
        } catch (e) {
            toast.error(e.response?.data?.message || 'Could not escalate this threat', { id: tid });
        } finally { setActionBusy(false); }
    };

    const handlePendingClosureConfirm = async (id, note) => {
        setActionBusy(true);
        const tid = toast.loading('Moving to Ongoing...');
        try {
            await axios.post(`/api/threats/${id}/pending-closure`, { StatusNote: note });
            toast.success('Moved to Ongoing (pending closure)', { id: tid });
            setStatusTarget(null);
            refreshAll();
        } catch (e) {
            toast.error(e.response?.data?.message || 'Could not move this threat', { id: tid });
        } finally { setActionBusy(false); }
    };

    const handleCloseConfirm = async (id, { reason, note }) => {
        setActionBusy(true);
        const tid = toast.loading('Closing out...');
        try {
            await axios.post(`/api/threats/${id}/close`, { Reason: reason, Note: note });
            toast.success('Threat closed out', { id: tid });
            setCloseTarget(null);
            refreshAll();
        } catch (e) {
            toast.error(e.response?.data?.message || 'Could not close out this threat', { id: tid });
        } finally { setActionBusy(false); }
    };

    const handleBackToReview = async (id) => {
        const tid = toast.loading('Moving back to Review...');
        try {
            await axios.post(`/api/threats/${id}/back-to-review`);
            toast.success('Moved back to Review', { id: tid });
            refreshAll();
        } catch (e) {
            toast.error(e.response?.data?.message || 'Could not move this threat back', { id: tid });
        }
    };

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
                const title = (res.data?.title || 'threat').replace(/[^\w-]+/g, '_').slice(0, 80);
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

    const handleAssign = async (user) => {
        if (!assignTarget) return;
        setAssigning(true);
        try {
            const res = await axios.post(`/api/threats/${assignTarget.id}/assign`, { AssigneeUserId: user.id });
            toast.success(res.data?.message || `Assigned to ${user.fullName || user.email || user.userName}`, { duration: 6000 });
            setAssignTarget(null);
            refreshAll();
        } catch (e) {
            toast.error(e.response?.data?.message || 'Failed to assign threat');
        } finally {
            setAssigning(false);
        }
    };

    const handleDiscard = async (id) => {
        const tid = toast.loading('Closing out...');
        try {
            await axios.post('/api/threats/discard', {
                ThreatId: id,
                Analyst: currentUser?.email || currentUser?.userName || 'Analyst',
            });
            toast.success('Threat closed out', { id: tid });
            refreshAll();
        } catch (e) {
            toast.error(e.response?.data?.message || 'Failed to close out', { id: tid });
        }
    };

    const handleAcknowledgeConfirm = async (id, note) => {
        const tid = toast.loading('Acknowledging...');
        try {
            const userName = currentUser?.userName || currentUser?.email || 'Analyst';
            await axios.post(`/api/threats/${id}/acknowledge`, { AcknowledgedBy: userName, Note: note });
            toast.success('Logged to audit trail', { id: tid });
            setAcknowledgeTarget(null);
            refreshAll();
        } catch (e) {
            toast.error(e.response?.data?.message || 'Failed to acknowledge', { id: tid });
            setAcknowledgeTarget(null);
        }
    };

    const handleExportCSV = () => {
        if (!acknowledgedThreats || acknowledgedThreats.length === 0) {
            toast.error('No acknowledged threats to export');
            return;
        }

        const headers = ['Title', 'Category', 'Severity', 'Analyst', 'Date Acknowledged', 'Note', 'Source'];
        const rows = acknowledgedThreats.map(t => [
            `"${t.title.replace(/"/g, '""')}"`,
            `"${(t.category || 'Uncategorized').replace(/"/g, '""')}"`,
            t.confidence >= 70 ? 'High' : (t.confidence >= 40 ? 'Medium' : 'Low'),
            `"${(t.acknowledgedBy || 'Unknown').replace(/"/g, '""')}"`,
            `"${safeFormatDate(t.acknowledgedAt)}"`,
            `"${(t.acknowledgementNote || '').replace(/"/g, '""')}"`,
            `"${(t.source?.name || 'N/A').replace(/"/g, '""')}"`
        ]);

        const csvContent = [
            headers.join(','),
            ...rows.map(row => row.join(','))
        ].join('\n');

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `acknowledged_threats_${new Date().toISOString().split('T')[0]}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toast.success('CSV export started');
    };

    const handleIngest = async () => {
        const tid = toast.loading('Ingesting live data...');
        try { const res = await axios.post('/api/threats/ingest'); toast.success(res.data.message || 'Done', { id: tid }); fetchThreats(); }
        catch { toast.error('Ingestion failed', { id: tid }); }
    };

    const handlePurge = async () => {
        if (!window.confirm('Clean DB removes threats classified as irrelevant or off-topic from the queue. This cannot be undone. Continue?')) return;
        const tid = toast.loading('Scanning...');
        try { const res = await axios.post('/api/threats/purge-irrelevant'); const n = res.data.count; toast.success(n === 0 ? 'Queue clean.' : `Removed ${n} items.`, { id: tid }); if (n > 0) fetchThreats(); }
        catch { toast.error('Purge failed', { id: tid }); }
    };

    const handleMispSync = async () => {
        const tid = toast.loading('Pulling shared MISP events...');
        try {
            const res = await axios.post('/api/integrations/misp/sync');
            toast.success(res.data.message || 'MISP sync complete', { id: tid });
            fetchThreats();
        } catch (e) {
            toast.error(e.response?.data?.message || 'MISP sync failed', { id: tid });
        }
    };

    const handleAiEnrich = async () => {
        const tid = toast.loading('Enriching threats with AI...');
        try {
            const res = await axios.post('/api/threats/enrich-pending', null, { params: { limit: 5 } });
            toast.success(res.data.message || 'Enrichment complete', { id: tid, duration: 6000 });
            fetchThreats();
        } catch (e) {
            toast.error(e.response?.data?.message || 'AI enrichment failed', { id: tid });
        }
    };

    if (loading) return (
        <div className={styles.container}>
            {/* Header skeleton */}
            <header className={styles.header}>
                <div className={styles.headerTitleRow}>
                    <div className={styles.titleBlock}>
                        <div className="sk-bone sk-h-lg" style={{ width: 260, marginBottom: 8 }}/>
                        <div className="sk-bone sk-h-sm" style={{ width: 380 }}/>
                    </div>
                    <div style={{ display:'flex', gap:8 }}>
                        <div className="sk-bone sk-h-xl sk-circle" style={{ width:36, height:36 }}/>
                        <div className="sk-bone sk-h-xl sk-circle" style={{ width:36, height:36 }}/>
                        <div className="sk-bone sk-h-xl sk-pill" style={{ width:120 }}/>
                    </div>
                </div>

                {/* Metric cards */}
                <div className={styles.metricCardsRow}>
                    {[1,2,3].map(i => (
                        <div key={i} className={styles.metricCard} style={{ display:'flex', flexDirection:'column', gap:8 }}>
                            <div className="sk-bone sk-h-2xl" style={{ width:48, borderRadius:8 }}/>
                            <div className="sk-bone sk-h-xs sk-pill" style={{ width:56 }}/>
                        </div>
                    ))}
                </div>

                {/* Tabs + filters */}
                <div className={styles.toolbarRow}>
                    <div className={styles.tabGroup}>
                        <div className="sk-bone sk-h-lg sk-pill" style={{ width:80 }}/>
                        <div className="sk-bone sk-h-lg sk-pill" style={{ width:110 }}/>
                    </div>
                    <div style={{ flex:1 }}/>
                    <div className="sk-bone sk-h-lg sk-pill" style={{ width:110 }}/>
                    <div className="sk-bone sk-h-lg sk-pill" style={{ width:90 }}/>
                </div>
            </header>

            {/* Threat card skeletons — mirrors ThreatCard structure */}
            <div className={styles.list}>
                {[1,2,3].map(i => (
                    <div key={i} className={styles.card} style={{ padding:'18px 20px' }}>
                        {/* Top row: badges + source chip */}
                        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:12 }}>
                            <div style={{ display:'flex', gap:8, alignItems:'center' }}>
                                <div className="sk-bone sk-h-sm sk-pill" style={{ width:120 }}/>
                                <div className="sk-bone sk-h-sm sk-pill" style={{ width:70 }}/>
                                <div className="sk-bone sk-h-sm sk-pill" style={{ width:100 }}/>
                                <div className="sk-bone sk-h-sm sk-pill" style={{ width:60 }}/>
                            </div>
                            <div className="sk-bone sk-h-lg sk-pill" style={{ width:90 }}/>
                        </div>

                        {/* Title */}
                        <div className="sk-bone sk-h-md" style={{ width:'75%', marginBottom:10 }}/>

                        {/* Body text */}
                        <div style={{ display:'flex', flexDirection:'column', gap:6, marginBottom:14 }}>
                            <div className="sk-bone sk-h-sm sk-w-full"/>
                            <div className="sk-bone sk-h-sm sk-w-80"/>
                        </div>

                        {/* Metadata row */}
                        <div style={{ display:'flex', gap:20, marginBottom:14 }}>
                            {[1,2,3].map(j => (
                                <div key={j} style={{ display:'flex', flexDirection:'column', gap:5 }}>
                                    <div className="sk-bone sk-h-xs" style={{ width:60 }}/>
                                    <div className="sk-bone sk-h-sm" style={{ width:80 }}/>
                                </div>
                            ))}
                        </div>

                        <div style={{ height:1, background:'var(--border-color)', margin:'10px 0' }}/>

                        {/* Action buttons */}
                        <div style={{ display:'flex', gap:8 }}>
                            <div className="sk-bone sk-h-lg sk-pill" style={{ width:70 }}/>
                            <div className="sk-bone sk-h-lg sk-pill" style={{ width:100 }}/>
                            <div style={{ flex:1 }}/>
                            <div className="sk-bone sk-h-lg sk-pill" style={{ width:80 }}/>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
    if (error) return <div className={styles.error}>Error: {error}</div>;

    const safeThreats = Array.isArray(threats) ? threats : [];
    const isActioning = activeTab === 'ACTIONING';

    const isServerPaged = !isPublic;
    const processedThreats = isServerPaged ? safeThreats : safeThreats
        .filter(t => categoryFilter === 'All' || (t.category || 'Uncategorized') === categoryFilter)
        .filter(t => !slaOnly || isSlaBreached(t.ingestedAt))
        .filter(t => matchesQuery(t, searchQuery))
        .sort((a, b) => {
            switch (sortOrder) {
                case 'newest': return new Date(b.ingestedAt||0) - new Date(a.ingestedAt||0);
                case 'oldest': return new Date(a.ingestedAt||0) - new Date(b.ingestedAt||0);
                case 'highest_score': return (b.confidence||0) - (a.confidence||0);
                case 'lowest_score': return (a.confidence||0) - (b.confidence||0);
                default: return 0;
            }
        });

    // Scope metrics come from SQL counts for analysts; the public feed is tiny.
    const pendingCount = isServerPaged ? queueMeta.scopeTotal : safeThreats.length;
    const slaBreached = isServerPaged
        ? queueMeta.scopeSlaBreached
        : safeThreats.filter(t => isSlaBreached(t.ingestedAt)).length;

    // ── Actioning lists: Review / Ongoing / Closed / Acknowledged ─────────
    const currentIdentifiers = new Set(
        [currentUser?.email, currentUser?.userName, currentUser?.fullName]
            .filter(Boolean).map(v => String(v).toLowerCase())
    );
    const actioningLists = {
        REVIEW: Array.isArray(reviewThreats) ? reviewThreats : [],
        ONGOING: Array.isArray(ongoingThreats) ? ongoingThreats : [],
        CLOSED: Array.isArray(closedThreats) ? closedThreats : [],
        ACKNOWLEDGED: Array.isArray(acknowledgedThreats) ? acknowledgedThreats : [],
    };
    const allCategories = ['All', ...new Set([
        ...(isServerPaged ? queueMeta.categories : safeThreats.map(t => t.category).filter(Boolean)),
        ...safeThreats.map(t => t.category || 'Uncategorized'),
        ...Object.values(actioningLists).flat().map(t => t.category || 'Uncategorized'),
    ])];
    const ownerOf = (t, tab) => {
        if (tab === 'REVIEW' || tab === 'ONGOING') return t.assignedToName || 'Unassigned';
        if (tab === 'CLOSED') return t.closedBy || 'Unknown';
        return t.acknowledgedBy || 'Unknown';
    };
    const timeOf = (t, tab) => {
        if (tab === 'REVIEW') return t.assignedAt;
        if (tab === 'ONGOING') return t.pendingClosureAt || t.assignedAt;
        if (tab === 'CLOSED') return t.closedAt;
        return t.acknowledgedAt;
    };
    const isMine = (t, tab) => {
        if ((tab === 'REVIEW' || tab === 'ONGOING') && t.assignedToUserId && currentUser?.id)
            return t.assignedToUserId === currentUser.id;
        return currentIdentifiers.has(String(ownerOf(t, tab)).toLowerCase());
    };
    const dateCutoff = (() => {
        if (dateFilter === 'Today') { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
        if (dateFilter === '7d') return new Date(Date.now() - 7 * 24 * 3600 * 1000);
        if (dateFilter === '30d') return new Date(Date.now() - 30 * 24 * 3600 * 1000);
        return null;
    })();
    const scopedActioning = (tab) => actioningLists[tab]
        .filter(t => !mineOnly || isMine(t, tab))
        .filter(t => analystFilter === 'All' || ownerOf(t, tab) === analystFilter)
        .filter(t => {
            if (!dateCutoff) return true;
            const when = timeOf(t, tab);
            return when && new Date(when) >= dateCutoff;
        });
    const scoped = {
        REVIEW: scopedActioning('REVIEW'),
        ONGOING: scopedActioning('ONGOING'),
        CLOSED: scopedActioning('CLOSED'),
        ACKNOWLEDGED: scopedActioning('ACKNOWLEDGED'),
    };
    const analystOptions = ['All', ...new Set(
        Object.keys(actioningLists).flatMap(tab => actioningLists[tab].map(t => ownerOf(t, tab)))
            .filter(v => v && v !== 'Unassigned' && v !== 'Unknown')
    )].sort((a, b) => (a === 'All' ? -1 : b === 'All' ? 1 : a.localeCompare(b)));

    const visibleActioning = (tab) => scoped[tab]
        .filter(t => categoryFilter === 'All' || (t.category || 'Uncategorized') === categoryFilter)
        .filter(t => matchesQuery(t, searchQuery))
        .sort((a, b) => new Date(timeOf(b, tab) || 0) - new Date(timeOf(a, tab) || 0));

    const processedReview = visibleActioning('REVIEW');
    const processedOngoing = visibleActioning('ONGOING');
    const processedClosed = visibleActioning('CLOSED');
    const processedAcknowledged = visibleActioning('ACKNOWLEDGED');
    const processedSubTab = actioningTab === 'REVIEW' ? processedReview
        : actioningTab === 'ONGOING' ? processedOngoing
        : actioningTab === 'CLOSED' ? processedClosed
        : processedAcknowledged;

    const paginate = (items) => {
        const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
        const current = Math.min(page, totalPages);
        return {
            totalPages,
            current,
            items: items.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
        };
    };
    const pendingView = isServerPaged
        ? { items: safeThreats, totalPages: queueMeta.totalPages, current: queueMeta.page }
        : paginate(processedThreats);
    const pendingTotalItems = isServerPaged ? queueMeta.total : processedThreats.length;
    const subView = paginate(processedSubTab);
    const pendingActive = !isActioning && !slaOnly;
    const slaActive = !isActioning && slaOnly;
    const reviewActive = isActioning && actioningTab === 'REVIEW';
    const ongoingActive = isActioning && actioningTab === 'ONGOING';
    const closedActive = isActioning && actioningTab === 'CLOSED';
    const acknowledgedActive = isActioning && actioningTab === 'ACKNOWLEDGED';
    const actioningTotal = scoped.REVIEW.length + scoped.ONGOING.length + scoped.CLOSED.length + scoped.ACKNOWLEDGED.length;

    return (
        <div className={styles.container}>
            {acknowledgeTarget && <AcknowledgeModal threat={acknowledgeTarget} onConfirm={handleAcknowledgeConfirm} onClose={() => setAcknowledgeTarget(null)}/>}
            {detailsTarget && (isPublic
                ? <ThreatDetailsModal threat={detailsTarget} isPublic onClose={() => setDetailsTarget(null)}/>
                : <ThreatReviewModal
                    threat={detailsTarget}
                    onClose={() => setDetailsTarget(null)}
                    onBuildReport={handleBuildReport}
                    onAcknowledge={(t) => { setDetailsTarget(null); setAcknowledgeTarget(t); }}
                    onDiscard={handleDiscard}
                />)}
            {assignTarget && (
                <AssignThreatModal
                    threat={assignTarget}
                    onClose={() => { if (!assigning) setAssignTarget(null); }}
                    onAssign={handleAssign}
                    busy={assigning}
                />
            )}
            {closeTarget && (
                <ReviewActionModal
                    kind="close"
                    threat={closeTarget}
                    onClose={() => { if (!actionBusy) setCloseTarget(null); }}
                    onConfirm={(payload) => handleCloseConfirm(closeTarget.id, payload)}
                    busy={actionBusy}
                />
            )}
            {statusTarget && (
                <ReviewActionModal
                    kind={statusTarget.kind}
                    threat={statusTarget.threat}
                    onClose={() => { if (!actionBusy) setStatusTarget(null); }}
                    onConfirm={(payload) => (
                        statusTarget.kind === 'escalate'
                            ? handleEscalateConfirm(statusTarget.threat.id, payload.note)
                            : handlePendingClosureConfirm(statusTarget.threat.id, payload.note)
                    )}
                    busy={actionBusy}
                />
            )}

            <header className={styles.header}>
                <div className={styles.headerTitleRow}>
                    <div className={styles.titleBlock}>
                        <h1 className={styles.title}>{isPublic ? 'Threat Intelligence Feed' : 'Threat Intelligence Queue'}</h1>
                        <p className={styles.subtitle}>
                            {isPublic
                                ? 'Live, open threat intelligence from public feeds. Sign in to triage items and turn them into advisories.'
                                : 'Untriaged intelligence requiring analyst assessment and disposition'}
                        </p>
                    </div>
                    <div className={styles.headerActions}>
                        <button className={styles.headerActionButton} onClick={() => { fetchThreats(true); fetchActioning(); }} disabled={refreshing} title="Refresh" aria-label="Refresh queue">
                            <RotateCw size={14} className={refreshing ? styles.animateSpin : ''}/>
                        </button>
                        {isPublic ? null : (isActioning && actioningTab === 'ACKNOWLEDGED') ? (
                            <button className={styles.headerActionButton} onClick={handleExportCSV} title="Export to CSV" aria-label="Export to CSV" style={{ color: 'var(--color-success)' }}>
                                <Download size={14}/>
                            </button>
                        ) : isAdmin ? (
                            <>
                                <button className={styles.headerActionButton} onClick={handlePurge} title="Clean DB — remove irrelevant threats" aria-label="Clean DB"><Database size={14}/></button>
                                <button className={styles.headerActionButton} onClick={handleMispSync} title="Sync from MISP" aria-label="Sync from MISP"><Share2 size={14}/></button>
                                <button className={styles.headerActionButton} onClick={handleAiEnrich} title="AI enrich pending threats" aria-label="AI enrich pending threats"><Sparkles size={14}/></button>
                                <button className={styles.headerIngestButton} onClick={handleIngest}><Zap size={12}/> Ingest Live Data</button>
                            </>
                        ) : null}
                    </div>
                </div>

                <div className={styles.metricCardsRow}>
                    <button
                        type="button"
                        className={`${styles.metricCard} ${styles.metricClickable} ${pendingActive ? styles.metricActive : ''}`}
                        onClick={() => openTab('PENDING')}
                        aria-pressed={pendingActive}
                        title="Show pending threats"
                    >
                        <span className={styles.metricValue}>{pendingCount}</span>
                        <span className={styles.metricLabel}>Pending</span>
                    </button>
                    <button
                        type="button"
                        className={`${styles.metricCard} ${styles.metricSla} ${styles.metricClickable} ${slaActive ? styles.metricActive : ''}`}
                        onClick={() => openTab('PENDING', { sla: true })}
                        aria-pressed={slaActive}
                        title="Show pending threats that breached SLA"
                    >
                        <span className={styles.metricValue}>{slaBreached}</span>
                        <span className={styles.metricLabel}>SLA Breach</span>
                        <span className={styles.slaPulse} aria-hidden="true"/>
                    </button>
                    {!isPublic && (
                        <button
                            type="button"
                            className={`${styles.metricCard} ${styles.metricClickable} ${reviewActive ? styles.metricActive : ''}`}
                            onClick={() => openSub('REVIEW')}
                            aria-pressed={reviewActive}
                            title="Show items under review"
                        >
                            <span className={styles.metricValue}>{scoped.REVIEW.length}</span>
                            <span className={styles.metricLabel}>In review</span>
                        </button>
                    )}
                    {!isPublic && (
                        <button
                            type="button"
                            className={`${styles.metricCard} ${styles.metricClickable} ${ongoingActive ? styles.metricActive : ''}`}
                            onClick={() => openSub('ONGOING')}
                            aria-pressed={ongoingActive}
                            title="Show items pending closure (handed off / awaiting others)"
                        >
                            <span className={styles.metricValue}>{scoped.ONGOING.length}</span>
                            <span className={styles.metricLabel}>Ongoing</span>
                        </button>
                    )}
                    {!isPublic && (
                        <button
                            type="button"
                            className={`${styles.metricCard} ${styles.metricClickable} ${closedActive ? styles.metricActive : ''}`}
                            onClick={() => openSub('CLOSED')}
                            aria-pressed={closedActive}
                            title="Show closed out items"
                        >
                            <span className={styles.metricValue}>{scoped.CLOSED.length}</span>
                            <span className={styles.metricLabel}>Closed</span>
                        </button>
                    )}
                    {!isPublic && (
                        <button
                            type="button"
                            className={`${styles.metricCard} ${styles.metricAck} ${styles.metricClickable} ${acknowledgedActive ? styles.metricActive : ''}`}
                            onClick={() => openSub('ACKNOWLEDGED')}
                            aria-pressed={acknowledgedActive}
                            title="Show acknowledged threats"
                        >
                            <span className={styles.metricValue}>{scoped.ACKNOWLEDGED.length}</span>
                            <span className={styles.metricLabel}>Acknowledged</span>
                        </button>
                    )}
                </div>

                <div className={styles.toolbarRow}>
                    <div className={styles.tabGroup} role="tablist" aria-label="Queue views">
                        <button role="tab" aria-selected={!isActioning} className={`${styles.tab} ${!isActioning ? styles.tabActive : ''}`} onClick={() => openTab('PENDING')}>Pending</button>
                        {!isPublic && (
                            <button role="tab" aria-selected={isActioning} className={`${styles.tab} ${isActioning ? styles.tabActive : ''}`} onClick={() => openTab('ACTIONING')}>
                                Actioning {actioningTotal > 0 && <span className={styles.tabBadge}>{actioningTotal}</span>}
                            </button>
                        )}
                        {isPublic && (
                            <span style={{ fontSize:'0.75rem', color:'var(--text-muted)', alignSelf:'center', marginLeft:'0.5rem' }}>
                                Read-only public view
                            </span>
                        )}
                    </div>

                    <div style={{ flex: 1 }} />

                    {slaOnly && !isActioning && (
                        <button
                            type="button"
                            className={styles.activeFilterChip}
                            onClick={() => setSlaOnly(false)}
                            title="Remove SLA breach filter"
                        >
                            SLA breach only <X size={12} aria-hidden="true" />
                        </button>
                    )}

                    <div className={styles.searchBox}>
                        <Search size={14} className={styles.searchIcon} aria-hidden="true" />
                        <input
                            type="search"
                            className={styles.searchInput}
                            placeholder="Search threats…"
                            aria-label="Search threats"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                className={styles.searchClear}
                                onClick={() => setSearchQuery('')}
                                aria-label="Clear search"
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        )}
                    </div>

                    {!isActioning && (
                        <div className={styles.filterToolbar}>
                            <div className={styles.sortWrapper}>
                                <button 
                                    className={styles.sortButton}
                                    onClick={() => setShowSortDropdown(!showSortDropdown)}
                                >
                                    <ArrowUpDown size={14}/>
                                    <span>{sortOrder === 'newest' ? 'Newest First' : sortOrder === 'oldest' ? 'Oldest First' : sortOrder === 'highest_score' ? 'Highest Score' : 'Lowest Score'}</span>
                                    <ChevronDown size={14} style={{ transform: showSortDropdown ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}/>
                                </button>
                                {showSortDropdown && (
                                    <div className={styles.sortDropdown}>
                                        {[
                                            { value:'newest', label:'Newest First' },
                                            { value:'oldest', label:'Oldest First' },
                                            { value:'highest_score', label:'Highest Score' },
                                            { value:'lowest_score', label:'Lowest Score' }
                                        ].map(opt => (
                                            <div 
                                                key={opt.value} 
                                                className={`${styles.sortOption} ${sortOrder === opt.value ? styles.sortOptionActive : ''}`}
                                                onClick={() => { setSortOrder(opt.value); setShowSortDropdown(false); }}
                                            >
                                                {opt.label}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div className={styles.filterCollapseWrapper}>
                                <button 
                                    className={`${styles.filterToggleButton} ${showFilters ? styles.filterToggleActive : ''}`}
                                    onClick={() => setShowFilters(!showFilters)}
                                >
                                    <SlidersHorizontal size={14}/>
                                    <span>Filters</span>
                                    {Object.values(filters).filter(v => v !== 'All' && v !== '7' && v !== null).length > 0 && (
                                        <span className={styles.filterCountBadge}>
                                            {Object.values(filters).filter(v => v !== 'All' && v !== '7' && v !== null).length}
                                        </span>
                                    )}
                                </button>
                                {showFilters && (
                                    <div className={styles.filterDropdownPanel}>
                                        <div className={styles.filterPanelHeader}>Quick Filters</div>
                                        <div className={styles.filterPanelGrid}>
                                            <div className={styles.filterPanelItem}>
                                                <label>Category</label>
                                                <Select
                                                    value={categoryFilter}
                                                    onChange={e => setCategoryFilter(e.target.value)}
                                                    options={[{ value:'All', label:'All Categories' }, ...allCategories.filter(c => c !== 'All').map(c => ({ value: c, label: c }))]}
                                                />
                                            </div>
                                            <IntelligenceFilterBar filters={filters} setFilters={setFilters} compact={true}/>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {isActioning && (
                    <div className={styles.subToolbar}>
                        <div className={styles.subTabGroup} role="tablist" aria-label="Actioning views">
                            {[
                                { id: 'REVIEW', label: 'Review' },
                                { id: 'ONGOING', label: 'Ongoing' },
                                { id: 'CLOSED', label: 'Closed' },
                                { id: 'ACKNOWLEDGED', label: 'Acknowledged' },
                            ].map(sub => (
                                <button
                                    key={sub.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={actioningTab === sub.id}
                                    className={`${styles.subTab} ${actioningTab === sub.id ? styles.subTabActive : ''}`}
                                    onClick={() => setActioningTab(sub.id)}
                                >
                                    {sub.label} <span className={styles.subTabCount}>{scoped[sub.id].length}</span>
                                </button>
                            ))}
                        </div>
                        <div style={{ flex: 1 }} />
                        <button
                            type="button"
                            className={`${styles.toggleChip} ${mineOnly ? styles.toggleChipActive : ''}`}
                            aria-pressed={mineOnly}
                            onClick={() => setMineOnly(v => !v)}
                            title="Show only items assigned to or actioned by me"
                        >
                            {mineOnly ? 'Mine only' : 'All analysts'}
                        </button>
                        {!mineOnly && (
                            <select
                                className={styles.filterSelect}
                                aria-label="Filter by analyst"
                                value={analystFilter}
                                onChange={(e) => setAnalystFilter(e.target.value)}
                            >
                                {analystOptions.map(a => <option key={a} value={a}>{a === 'All' ? 'All analysts' : a}</option>)}
                            </select>
                        )}
                        <select
                            className={styles.filterSelect}
                            aria-label="Filter by action date"
                            value={dateFilter}
                            onChange={(e) => setDateFilter(e.target.value)}
                        >
                            <option value="All">All time</option>
                            <option value="Today">Today</option>
                            <option value="7d">Last 7 days</option>
                            <option value="30d">Last 30 days</option>
                        </select>
                        <select
                            className={styles.filterSelect}
                            aria-label="Filter by category"
                            value={categoryFilter}
                            onChange={(e) => setCategoryFilter(e.target.value)}
                        >
                            {allCategories.map(c => <option key={c} value={c}>{c === 'All' ? 'All categories' : c}</option>)}
                        </select>
                    </div>
                )}
            </header>

            {/* CONTENT */}
            {isActioning ? (
                processedSubTab.length === 0 ? (
                    actioningTab === 'REVIEW' ? (
                        <EmptyState title="Nothing in review" message={searchQuery || analystFilter !== 'All' || dateFilter !== 'All' || !mineOnly
                            ? 'No review items match the current filters.'
                            : 'Pick up a threat from the Pending tab to start reviewing it.'}/>
                    ) : actioningTab === 'ONGOING' ? (
                        <EmptyState title="Nothing pending closure" message="Items moved to Ongoing (handed off or awaiting others) will appear here until they are closed or acknowledged."/>
                    ) : actioningTab === 'CLOSED' ? (
                        <EmptyState title="No closed out items" message="Threats you close out with a reason will appear here."/>
                    ) : (
                        <EmptyState title="No acknowledged items" message="Topics you acknowledge will appear here as an audit trail."/>
                    )
                ) : (
                    <>
                        {actioningTab === 'REVIEW' && (
                            <div className={styles.list}>{subView.items.map(t =>
                                <ThreatCard key={t.id} threat={t} safeFormatDate={safeFormatDate} isPublic={isPublic} onOpen={setDetailsTarget} mode="review"
                                    onRelease={handleRelease}
                                    onAcknowledge={setAcknowledgeTarget}
                                    onClose={(threat) => setCloseTarget(threat)}
                                    onEscalate={(threat) => setStatusTarget({ threat, kind: 'escalate' })}
                                    onPendingClosure={(threat) => setStatusTarget({ threat, kind: 'ongoing' })}
                                    canAssign={isAdmin} onAssign={setAssignTarget}/>
                            )}</div>
                        )}
                        {actioningTab === 'ONGOING' && (
                            <div className={styles.list}>{subView.items.map(t =>
                                <ThreatCard key={t.id} threat={t} safeFormatDate={safeFormatDate} isPublic={isPublic} onOpen={setDetailsTarget} mode="ongoing"
                                    onBackToReview={handleBackToReview}
                                    onAcknowledge={setAcknowledgeTarget}
                                    onClose={(threat) => setCloseTarget(threat)}
                                    canAssign={isAdmin} onAssign={setAssignTarget}/>
                            )}</div>
                        )}
                        {actioningTab === 'CLOSED' && (
                            <div className={styles.list}>{subView.items.map(t =>
                                <ClosedCard key={t.id} threat={t} safeFormatDate={safeFormatDate}/>
                            )}</div>
                        )}
                        {actioningTab === 'ACKNOWLEDGED' && (
                            <div className={styles.list}>{subView.items.map(t =>
                                <AcknowledgedCard key={t.id} threat={t} safeFormatDate={safeFormatDate}/>
                            )}</div>
                        )}
                        <Pager page={subView.current} totalPages={subView.totalPages} totalItems={processedSubTab.length} onPage={changePage}/>
                    </>
                )
            ) : (
                processedThreats.length === 0
                    ? <EmptyState title="No topics found" message="Try adjusting your search or filters."
                        action={<button className={styles.refreshButton} onClick={() => { setFilters({ priority:'All', days:'7', sector:'All', startDate:null, endDate:null }); setCategoryFilter('All'); setSearchQuery(''); setSlaOnly(false); }}>Reset Filters</button>}/>
                    : <>
                        <div className={styles.list}>{pendingView.items.map(t =>
                            <ThreatCard key={t.id} threat={t} safeFormatDate={safeFormatDate} isPublic={isPublic} onOpen={setDetailsTarget} mode="pending"
                                onPickUp={handlePickUp} canAssign={isAdmin} onAssign={setAssignTarget}/>
                        )}</div>
                        <Pager page={pendingView.current} totalPages={pendingView.totalPages} totalItems={pendingTotalItems} onPage={changePage}/>
                    </>
            )}

            {showBackToTop && (
                <button className={styles.backToTop} onClick={() => window.scrollTo({ top:0, behavior:'smooth' })} title="Back to top">
                    <ArrowRight size={16} style={{ transform:'rotate(-90deg)' }}/>
                </button>
            )}
        </div>
    );
};

export default ThreatsView;
