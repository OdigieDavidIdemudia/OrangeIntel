import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { X, UserCheck, Search, Shield, Loader2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import useDialogFocus from '../../utils/useDialogFocus';
import styles from './AssignThreatModal.module.css';

const roleLabel = (roles) => (roles || []).join(', ').replace(/_/g, ' ') || 'analyst';

const AssignThreatModal = ({ threat, onClose, onAssign, busy = false }) => {
    const [users, setUsers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(null);
    const [search, setSearch] = useState('');
    const [selectedId, setSelectedId] = useState('');
    const panelRef = useDialogFocus(!!threat);

    useEffect(() => {
        if (!threat) return undefined;
        let cancelled = false;
        (async () => {
            try {
                const res = await axios.get('/api/users');
                if (!cancelled) setUsers(Array.isArray(res.data) ? res.data : []);
            } catch (e) {
                if (!cancelled) setLoadError(e.response?.data?.message || e.response?.data || 'Could not load users.');
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        return () => { cancelled = true; document.removeEventListener('keydown', onKey); };
    }, [threat, onClose]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return users;
        return users.filter(u =>
            [u.fullName, u.userName, u.email].some(v => (v || '').toLowerCase().includes(q)));
    }, [users, search]);

    const selected = users.find(u => u.id === selectedId);

    if (!threat) return null;

    const handleConfirm = () => {
        if (!selected) return toast.error('Choose an analyst first.');
        onAssign(selected);
    };

    return (
        <div className={styles.backdrop} onClick={onClose} role="presentation">
            <div
                ref={panelRef}
                tabIndex={-1}
                className={styles.panel}
                role="dialog"
                aria-modal="true"
                aria-labelledby="assign-title"
                onClick={(e) => e.stopPropagation()}
            >
                <div className={styles.header}>
                    <div>
                        <span className={styles.eyebrow}><UserCheck size={13} aria-hidden="true" /> Assign threat</span>
                        <h2 id="assign-title" className={styles.title}>{threat.title}</h2>
                    </div>
                    <button type="button" className={styles.close} onClick={onClose} aria-label="Close assign dialog"><X size={18} aria-hidden="true" /></button>
                </div>
                <p className={styles.hint}>
                    The chosen analyst gets the threat in their <strong>Review</strong> tab, it leaves Pending, and they receive an email notification.
                </p>

                <label htmlFor="assign-search" className={styles.searchLabel}>Search analysts</label>
                <div className={styles.searchWrap}>
                    <Search size={14} className={styles.searchIcon} aria-hidden="true" />
                    <input
                        id="assign-search"
                        className={styles.search}
                        placeholder="Name or email…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        autoComplete="off"
                    />
                </div>

                {loading ? (
                    <div className={styles.list} role="status" aria-live="polite" aria-busy="true">
                        <span className={styles.srOnly}>Loading analysts…</span>
                        {[1, 2, 3, 4].map(i => (
                            <div key={i} className={styles.skeletonRow} aria-hidden="true">
                                <span className={styles.skeletonAvatar} />
                                <span className={styles.skeletonLines}>
                                    <span className={styles.skeletonLine} style={{ width: '52%' }} />
                                    <span className={styles.skeletonLine} style={{ width: '76%' }} />
                                </span>
                            </div>
                        ))}
                    </div>
                ) : loadError ? (
                    <div className={styles.stateError} role="alert">{String(loadError)}</div>
                ) : filtered.length === 0 ? (
                    <div className={styles.state} role="status">No users match “{search}”.</div>
                ) : (
                    <div className={styles.list} role="listbox" aria-label="Analysts">
                        {filtered.map(u => {
                            const name = u.fullName || u.userName || u.email;
                            const active = u.id === selectedId;
                            return (
                                <button
                                    key={u.id}
                                    type="button"
                                    role="option"
                                    aria-selected={active}
                                    className={`${styles.userRow} ${active ? styles.userRowActive : ''}`}
                                    onClick={() => setSelectedId(u.id)}
                                >
                                    <span className={styles.avatar} aria-hidden="true">{(name || 'U').slice(0, 2).toUpperCase()}</span>
                                    <span className={styles.userText}>
                                        <span className={styles.userName}>{name}</span>
                                        <span className={styles.userMeta}>{u.email}</span>
                                    </span>
                                    <span className={styles.role}><Shield size={11} aria-hidden="true" /> {roleLabel(u.roles)}</span>
                                </button>
                            );
                        })}
                    </div>
                )}

                <div className={styles.footer}>
                    <button type="button" className={styles.cancel} onClick={onClose} disabled={busy}>Cancel</button>
                    <button type="button" className={styles.confirm} onClick={handleConfirm} disabled={!selected || busy}>
                        {busy
                            ? <><Loader2 size={14} className={styles.spin} aria-hidden="true" /> Assigning…</>
                            : <><UserCheck size={14} aria-hidden="true" /> {selected ? `Assign to ${selected.fullName || selected.userName || selected.email}` : 'Assign'}</>}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default AssignThreatModal;
