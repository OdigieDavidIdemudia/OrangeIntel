import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { X, UserCheck, Search, Shield, Loader2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import styles from './AssignThreatModal.module.css';

const roleLabel = (roles) => (roles || []).join(', ').replace(/_/g, ' ') || 'analyst';

const AssignThreatModal = ({ threat, onClose, onAssign, busy = false }) => {
    const [users, setUsers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(null);
    const [search, setSearch] = useState('');
    const [selectedId, setSelectedId] = useState('');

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
            <div className={styles.panel} role="dialog" aria-modal="true" aria-labelledby="assign-title" onClick={(e) => e.stopPropagation()}>
                <div className={styles.header}>
                    <div>
                        <span className={styles.eyebrow}><UserCheck size={12} /> Assign threat</span>
                        <h2 id="assign-title" className={styles.title}>{threat.title}</h2>
                    </div>
                    <button className={styles.close} onClick={onClose} aria-label="Close"><X size={18} /></button>
                </div>
                <p className={styles.hint}>
                    The chosen analyst gets the threat in their <strong>Review</strong> tab, it leaves Pending, and they receive an email notification.
                </p>

                <div className={styles.searchWrap}>
                    <Search size={14} className={styles.searchIcon} />
                    <input
                        className={styles.search}
                        placeholder="Search analysts by name or email…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        autoFocus
                    />
                </div>

                {loading ? (
                    <div className={styles.state}><Loader2 size={16} className={styles.spin} /> Loading users…</div>
                ) : loadError ? (
                    <div className={styles.stateError}>{String(loadError)}</div>
                ) : filtered.length === 0 ? (
                    <div className={styles.state}>No users match “{search}”.</div>
                ) : (
                    <div className={styles.list} role="listbox">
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
                                    <span className={styles.avatar}>{(name || 'U').slice(0, 2).toUpperCase()}</span>
                                    <span className={styles.userText}>
                                        <span className={styles.userName}>{name}</span>
                                        <span className={styles.userMeta}>{u.email}</span>
                                    </span>
                                    <span className={styles.role}><Shield size={10} /> {roleLabel(u.roles)}</span>
                                </button>
                            );
                        })}
                    </div>
                )}

                <div className={styles.footer}>
                    <button className={styles.cancel} onClick={onClose} disabled={busy}>Cancel</button>
                    <button className={styles.confirm} onClick={handleConfirm} disabled={!selected || busy}>
                        {busy ? <><Loader2 size={13} className={styles.spin} /> Assigning…</> : <><UserCheck size={13} /> {selected ? `Assign to ${selected.fullName || selected.userName || selected.email}` : 'Assign'}</>}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default AssignThreatModal;
