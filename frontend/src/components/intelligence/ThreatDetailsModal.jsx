import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { X, Clock, ExternalLink, Layers, LogIn, ShieldAlert } from 'lucide-react';
import useDialogFocus from '../../utils/useDialogFocus';
import styles from './ThreatDetailsModal.module.css';

const formatDate = (value) => {
    if (!value) return '—';
    try {
        return new Date(value).toLocaleString(undefined, {
            year: 'numeric', month: 'short', day: '2-digit',
            hour: '2-digit', minute: '2-digit', hour12: true,
        });
    } catch {
        return '—';
    }
};

const ThreatDetailsModal = ({ threat, isPublic = false, onClose }) => {
    const panelRef = useDialogFocus(!!threat);
    useEffect(() => {
        if (!threat) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.removeEventListener('keydown', onKey);
            document.body.style.overflow = previousOverflow;
        };
    }, [threat, onClose]);

    if (!threat) return null;

    const score = Math.round(threat.confidence || 0);
    const sourceName = (typeof threat.source === 'string' ? threat.source : threat.source?.name || '').trim();
    const category = threat.category && threat.category !== 'Uncategorized' ? threat.category : 'Needs Classification';
    let sourceLink = threat.sourceLink;
    if (!sourceLink) {
        try {
            const meta = JSON.parse(threat.metadataJson || '{}');
            sourceLink = meta.Link || meta.link || meta.url || meta.Url;
        } catch {
            sourceLink = null;
        }
    }
    const techniques = (threat.mitreTechniques || '')
        .split(',')
        .map(t => t.trim())
        .filter(Boolean);
    const indicators = Array.isArray(threat.indicators) ? threat.indicators : [];
    const indicatorCount = threat.indicatorCount ?? indicators.length;

    return (
        <div className={styles.backdrop} onClick={onClose} role="presentation">
            <div
                ref={panelRef}
                tabIndex={-1}
                className={styles.panel}
                role="dialog"
                aria-modal="true"
                aria-labelledby="threat-details-title"
                onClick={(e) => e.stopPropagation()}
            >
                <div className={styles.header}>
                    <div className={styles.badges}>
                        <span className={styles.category}><Layers size={11} /> {category}</span>
                        <span className={styles.tlp}>{isPublic ? 'TLP:CLEAR' : (threat.classification || 'TLP:AMBER')}</span>
                        <span className={styles.confidence}>{score}% confidence</span>
                    </div>
                    <button className={styles.close} onClick={onClose} aria-label="Close details">
                        <X size={18} />
                    </button>
                </div>

                <h2 id="threat-details-title" className={styles.title}>{threat.title}</h2>

                <div className={styles.metaRow}>
                    <div className={styles.metaItem}>
                        <span className={styles.metaLabel}>Source</span>
                        <span className={styles.metaValue}>{sourceName || 'Automated Feed'}</span>
                    </div>
                    <div className={styles.metaItem}>
                        <span className={styles.metaLabel}>First seen</span>
                        <span className={styles.metaValue}><Clock size={11} /> {formatDate(threat.firstSeen || threat.ingestedAt)}</span>
                    </div>
                    <div className={styles.metaItem}>
                        <span className={styles.metaLabel}>Indicators</span>
                        <span className={styles.metaValue}>{indicatorCount} found</span>
                    </div>
                </div>

                <div className={styles.section}>
                    <span className={styles.sectionLabel}>Summary</span>
                    <p className={styles.summary}>{threat.summary || 'No summary available.'}</p>
                </div>

                {techniques.length > 0 && (
                    <div className={styles.section}>
                        <span className={styles.sectionLabel}>MITRE ATT&CK</span>
                        <div className={styles.tags}>
                            {techniques.map(t => (
                                <a
                                    key={t}
                                    className={styles.tag}
                                    href={`https://attack.mitre.org/techniques/${t.replace('.', '/')}/`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    {t}
                                </a>
                            ))}
                        </div>
                    </div>
                )}

                {!isPublic && indicators.length > 0 && (
                    <div className={styles.section}>
                        <span className={styles.sectionLabel}>Indicators of Compromise</span>
                        <div className={styles.iocList}>
                            {indicators.slice(0, 40).map((ioc, index) => (
                                <div key={`${ioc.indicatorValue}-${index}`} className={styles.iocRow}>
                                    <span className={styles.iocType}>{ioc.indicatorType || 'IOC'}</span>
                                    <code className={styles.iocValue}>{ioc.indicatorValue}</code>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {isPublic && (
                    <div className={styles.readonlyNote}>
                        <ShieldAlert size={14} />
                        Public view. Sign in to see triage notes, full indicator sets and advisory tooling.
                    </div>
                )}

                <div className={styles.footer}>
                    {sourceLink ? (
                        <a className={styles.secondary} href={sourceLink} target="_blank" rel="noopener noreferrer">
                            <ExternalLink size={13} /> Read source
                        </a>
                    ) : <span />}
                    <span className={styles.footerSpacer} />
                    {isPublic ? (
                        <Link to="/login" state={{ from: { pathname: '/threats' } }} className={styles.primary}>
                            <LogIn size={13} /> Sign in to triage
                        </Link>
                    ) : (
                        <button className={styles.primary} onClick={onClose}>Close</button>
                    )}
                </div>
            </div>
        </div>
    );
};

export default ThreatDetailsModal;
