import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Shield, Activity, Target, Network, Layers, ArrowRight, Copy, Check, ExternalLink, Trash2, CheckCheck, Zap, FileText, MoreHorizontal, Download } from 'lucide-react';
import { toast } from 'react-hot-toast';
import styles from './ThreatReviewModal.module.css';
import { parseRecommendations } from '../../utils/recommendations';
import { buildSourceInfo } from '../../utils/threatSource';
import useDialogFocus from '../../utils/useDialogFocus';

import axios from 'axios';

const copyText = async (text, label = 'Copied to clipboard') => {
    try {
        await navigator.clipboard.writeText(text);
        toast.success(label);
    } catch {
        toast.error('Copy failed');
    }
};

const ThreatReviewModal = ({ threat, onClose, onBuildReport, onAcknowledge, onDiscard }) => {
    const [submitting, setSubmitting] = useState(false);
    const [copiedIdx, setCopiedIdx] = useState(null);
    const [enriching, setEnriching] = useState({});
    const [enrichResults, setEnrichResults] = useState({});
    const [menuOpen, setMenuOpen] = useState(false);
    const [discardArmed, setDiscardArmed] = useState(false);
    const navigate = useNavigate();

    const handleEnrichIoc = async (ioc, idx) => {
        setEnriching(p => ({ ...p, [idx]: true }));
        try {
            const { data } = await axios.post('/api/ioc/enrich', { indicator: ioc.indicatorValue });
            setEnrichResults(p => ({ ...p, [idx]: data }));
        } catch (err) {
            toast.error(`Enrichment failed: ${err.response?.data?.message || err.message}`);
        } finally {
            setEnriching(p => ({ ...p, [idx]: false }));
        }
    };

    const handleKey = useCallback((e) => { if (e.key === 'Escape') onClose(); }, [onClose]);
    useEffect(() => {
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, [handleKey]);
    const panelRef = useDialogFocus(!!threat);

    if (!threat) return null;

    const score = Math.round(threat.confidence || 0);
    const recommendations = parseRecommendations(threat.mitigationSteps);
    const source = buildSourceInfo(threat);
    const formatMoment = (value) => (value ? new Date(value).toLocaleString() : 'N/A');
    let severityColor = 'var(--text-muted)';
    if (score >= 90) severityColor = 'var(--color-critical)';
    else if (score >= 70) severityColor = 'var(--color-danger)';
    else if (score >= 40) severityColor = 'var(--color-warning)';
    else if (score > 0) severityColor = 'var(--color-success)';

    const handleBuildReport = async () => {
        setSubmitting(true);
        await onBuildReport(threat.id);
        setSubmitting(false);
    };

    const handleCopyIoc = async (value, idx) => {
        try {
            await navigator.clipboard.writeText(value);
            setCopiedIdx(idx);
            toast.success('IOC copied');
            setTimeout(() => setCopiedIdx(null), 1500);
        } catch { toast.error('Copy failed'); }
    };

    const handleCopyAll = () => {
        const text = threat.indicators.map(i => `${i.indicatorType}: ${i.indicatorValue}`).join('\n');
        copyText(text, `${threat.indicators.length} IOCs copied`);
    };

    const handleCopyThreat = () => {
        const body = [
            `Title: ${threat.title}`,
            `Source: ${source.name}${source.link ? ` (${source.link})` : ''}`,
            `Category: ${threat.category || 'Uncategorized'}`,
            `Score: ${score}%`,
            `First seen: ${formatMoment(threat.firstSeen)}`,
            '',
            'Summary:',
            threat.summary || 'No summary available.',
            '',
            'Recommendations:',
            recommendations.length ? recommendations.map((r, i) => `${i + 1}. ${r}`).join('\n') : 'None',
        ].join('\n');
        copyText(body, 'Threat details copied');
    };

    const closeMenu = () => {
        setMenuOpen(false);
        setDiscardArmed(false);
    };

    const handleDiscard = () => {
        if (!discardArmed) {
            setDiscardArmed(true);
            return;
        }
        onDiscard(threat.id);
        onClose();
    };

    // Compact one-liner that replaces the old Timeline section.
    const formatShort = (value) => {
        if (!value) return 'n/a';
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) return 'n/a';
        return `${d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' })} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
    };

    return (
        <div className={styles.overlay} onClick={onClose}>
            <div ref={panelRef} tabIndex={-1} className={styles.modal} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={threat.title}>
                <div className={styles.header}>
                    <div className={styles.titleBlock}>
                        <h2>{threat.title}</h2>
                        <div className={styles.badges}>
                            <span
                                className={styles.badge}
                                style={{ background: 'rgba(255,255,255,0.05)', color: 'var(--text-secondary)', border: '1px solid var(--border-color)' }}
                            >
                                {threat.category || 'Uncategorized'}
                            </span>
                            <span
                                className={styles.badge}
                                style={{ background: `${severityColor}22`, color: severityColor, border: `1px solid ${severityColor}44` }}
                            >
                                Score: {score}%
                            </span>
                            {threat.threatActor?.name && (
                                <span className={styles.badge} style={{ background: 'rgba(220,38,38,0.08)', color: 'var(--color-danger)', border: '1px solid rgba(220,38,38,0.3)' }}>
                                    {threat.threatActor.name}
                                </span>
                            )}
                        </div>
                        <div className={styles.headerMeta}>
                            <span>First seen {formatShort(threat.firstSeen)}</span>
                            <span className={styles.metaSep}>·</span>
                            <span>Ingested {formatShort(threat.ingestedAt)}</span>
                            {threat.acknowledgedAt && (
                                <>
                                    <span className={styles.metaSep}>·</span>
                                    <span>Acknowledged by {threat.acknowledgedBy || 'Unknown'}</span>
                                </>
                            )}
                        </div>
                    </div>
                    <button className={styles.closeButton} onClick={onClose} aria-label="Close">
                        <X size={20} />
                    </button>
                </div>

                <div className={styles.content}>
                    <div className={styles.section}>
                        <div className={styles.sectionHead}>
                            <h3>Source</h3>
                            {source.type && <span className={styles.srcType}>{source.type}</span>}
                        </div>

                        <div className={styles.srcCard} style={{ '--source-color': source.color }}>
                            <div className={styles.srcIdentityRow}>
                                <span className={styles.srcMark} aria-hidden="true">{source.initials}</span>
                                <div className={styles.srcIdentity}>
                                    <span className={styles.srcName}>{source.name}</span>
                                    {(source.type || source.domain) && (
                                        <span className={styles.srcMeta}>
                                            {[source.type, source.domain].filter(Boolean).join(' · ')}
                                        </span>
                                    )}
                                </div>
                            </div>

                            <dl className={styles.srcFacts}>
                                <dt>Published</dt>
                                <dd>{formatMoment(source.published)}</dd>
                                <dt>Ingested</dt>
                                <dd>
                                    {formatMoment(source.ingested)}
                                    {source.lag && <span className={styles.srcMuted}> · {source.lag}</span>}
                                </dd>
                            </dl>

                            {source.originalTitle && (
                                <div className={styles.srcQuote}>
                                    <span className={styles.srcQuoteLabel}>Headline as published</span>
                                    {source.originalTitle}
                                </div>
                            )}

                            {source.excerpt && (
                                <p className={styles.srcExcerpt}>
                                    {source.excerpt}
                                    <span className={styles.srcMuted}> — feed excerpt, as published</span>
                                </p>
                            )}

                            {source.link && (
                                <div className={styles.srcActions}>
                                    <a
                                        className={styles.srcPrimary}
                                        href={source.link}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                    >
                                        <ExternalLink size={11} /> Open original
                                    </a>
                                    <button
                                        className={styles.srcGhost}
                                        onClick={() => copyText(source.link, 'Source link copied')}
                                    >
                                        <Copy size={11} /> Copy link
                                    </button>
                                </div>
                            )}

                            {source.isAiSummary && (
                                <p className={styles.srcNote}>
                                    The description below is AI-condensed. The publisher&rsquo;s wording is preserved above.
                                </p>
                            )}
                        </div>
                    </div>

                    <div className={styles.section}>
                        <div className={styles.sectionHead}>
                            <h3>Description</h3>
                            {source.isAiSummary && <span className={styles.aiTag}>AI summary</span>}
                        </div>
                        <p className={styles.text}>{threat.summary || 'No description available.'}</p>
                    </div>

                    <div className={styles.section}>
                        <h3>CVE</h3>
                        <p className={styles.text}>
                            {(() => {
                                const vulns = threat.vulnerabilities?.$values ?? threat.vulnerabilities;
                                return vulns?.length > 0
                                ? vulns.map((v, i) => {
                                    const cve = v.cveId || v.CveId || v.cveID || v.cve;
                                    return (
                                    <a
                                        key={cve || i}
                                        href={`https://nvd.nist.gov/vuln/detail/${encodeURIComponent(cve)}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                        style={{ color: 'var(--color-primary)', marginRight: 10, textDecoration: 'none' }}
                                    >
                                        {cve} <ExternalLink size={10} style={{ verticalAlign: 'middle' }} />
                                    </a>
                                );})
                                : 'None identified';
                            })()}
                        </p>
                    </div>

                    <div className={styles.section}>
                        <h3>How</h3>
                        <p className={styles.text}>
                            {threat.attackVector && threat.deliveryMechanism
                                ? `${threat.attackVector} via ${threat.deliveryMechanism}`
                                : threat.attackVector || threat.deliveryMechanism || 'Unknown'}
                        </p>
                    </div>

                    <div className={styles.section}>
                        <div className={styles.sectionHead}>
                            <h3>Recommendations</h3>
                            {recommendations.length > 0 && (
                                <span className={styles.recCount}>{recommendations.length} action{recommendations.length === 1 ? '' : 's'}</span>
                            )}
                        </div>
                        {recommendations.length > 0 ? (
                            <ol className={styles.recList}>
                                {recommendations.map((step, idx) => (
                                    <li key={idx} className={styles.recItem}>
                                        <span className={styles.recNum}>{idx + 1}</span>
                                        <span className={styles.recText}>{step}</span>
                                    </li>
                                ))}
                            </ol>
                        ) : (
                            <>
                                <p className={styles.text}>
                                    {threat.mitigationSteps
                                        ? 'No structured recommendation was published with this threat. Check the source advisory for guidance.'
                                        : 'No source recommendations were published for this threat. Check the source advisory for guidance.'}
                                </p>
                                {threat.mitigationSteps && (
                                    <details className={styles.rawDetails}>
                                        <summary>View source text</summary>
                                        <p className={styles.text}>{threat.mitigationSteps}</p>
                                    </details>
                                )}
                            </>
                        )}
                    </div>

                    {threat.indicators && threat.indicators.length > 0 && (
                        <div className={styles.section}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                                <h3 style={{ margin: 0 }}>Indicators of Compromise ({threat.indicators.length})</h3>
                                <button onClick={handleCopyAll} className={styles.copyAllBtn} title="Copy all IOCs">
                                    <Copy size={12} /> Copy All
                                </button>
                            </div>
                            <ul className={styles.list}>
                                {threat.indicators.map((ioc, idx) => (
                                    <li key={idx} className={styles.listItem} style={{ flexWrap: 'wrap' }}>
                                        <Network size={14} color="var(--color-primary)" />
                                        <span style={{ wordBreak: 'break-all', flex: 1, minWidth: '180px' }}><strong>[{ioc.indicatorType}]</strong> {ioc.indicatorValue}</span>
                                        <button onClick={() => handleCopyIoc(ioc.indicatorValue, idx)} className={styles.iconBtn} title="Copy IOC">
                                            {copiedIdx === idx ? <Check size={13} color="var(--color-success)" /> : <Copy size={13} />}
                                        </button>
                                        {!enrichResults[idx] && !['CVE'].includes(ioc.indicatorType) && (
                                            <button onClick={() => handleEnrichIoc(ioc, idx)} className={styles.enrichBtn} disabled={enriching[idx]} title="Enrich via reputation engine (VirusTotal, AbuseIPDB...)">
                                                <Zap size={10} /> {enriching[idx] ? 'Enriching...' : 'Enrich'}
                                            </button>
                                        )}
                                        {enrichResults[idx] && (() => {
                                            const r = enrichResults[idx];
                                            const color = r.unifiedRiskScore >= 60 ? 'var(--color-danger)' : r.unifiedRiskScore >= 30 ? 'var(--color-warning)' : 'var(--color-success)';
                                            return (
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color, border: `1px solid ${color}`, padding: '2px 7px', borderRadius: 4 }}>
                                                        Risk: {r.unifiedRiskScore}{r.isCached ? ' (cached)' : ''}
                                                    </span>
                                                    {(r.providerResults || []).map((p, i) => (
                                                        <span key={i} title={p.message} style={{ fontSize: '0.68rem', color: p.success ? 'var(--text-secondary)' : 'var(--text-muted)', border: '1px solid var(--border-color)', padding: '2px 6px', borderRadius: 4 }}>
                                                            {p.providerName}: {p.success ? (p.message || 'ok') : 'failed'}
                                                        </span>
                                                    ))}
                                                </span>
                                            );
                                        })()}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>

                <div className={styles.footer}>
                    <div className={styles.footerLeft}>
                        <div className={styles.menuWrap}>
                            <button
                                className={styles.kebabBtn}
                                onClick={() => (menuOpen ? closeMenu() : setMenuOpen(true))}
                                disabled={submitting}
                                aria-haspopup="menu"
                                aria-expanded={menuOpen}
                                aria-label="More actions"
                                title="More actions"
                            >
                                <MoreHorizontal size={16} />
                            </button>
                            {menuOpen && (
                                <>
                                    <div className={styles.menuBackdrop} onClick={closeMenu} />
                                    <div className={styles.menu} role="menu">
                                        <button
                                            role="menuitem"
                                            className={styles.menuItem}
                                            onClick={() => { closeMenu(); navigate(`/reports?threat=${threat.id}`); }}
                                        >
                                            <ExternalLink size={13} /> Open in Report Builder
                                        </button>
                                        <button
                                            role="menuitem"
                                            className={styles.menuItem}
                                            onClick={() => { closeMenu(); handleCopyThreat(); }}
                                        >
                                            <Copy size={13} /> Copy details
                                        </button>
                                        {onDiscard && (
                                            <>
                                                <div className={styles.menuSep} />
                                                <button
                                                    role="menuitem"
                                                    className={`${styles.menuItem} ${styles.menuDanger}`}
                                                    onClick={handleDiscard}
                                                    disabled={submitting}
                                                >
                                                    <Trash2 size={13} /> {discardArmed ? 'Click again to confirm' : 'Discard threat'}
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                    <div className={styles.footerRight}>
                        {onAcknowledge && (
                            <button className={styles.ackGhostBtn} onClick={() => { onAcknowledge(threat); onClose(); }} disabled={submitting}>
                                <CheckCheck size={14} /> Acknowledge
                            </button>
                        )}
                        <button className={styles.buildReportBtn} onClick={handleBuildReport} disabled={submitting}>
                            {submitting ? 'Generating...' : 'Download Report'} <Download size={15} />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ThreatReviewModal;
