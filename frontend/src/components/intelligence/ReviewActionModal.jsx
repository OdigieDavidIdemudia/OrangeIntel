import React, { useEffect, useState } from 'react';
import { X, CheckCheck, Clock, Share2, Loader2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import useDialogFocus from '../../utils/useDialogFocus';
import { CLOSE_REASONS } from '../../utils/closeReasons';
import styles from './ReviewActionModal.module.css';

const CONFIG = {
    close: {
        eyebrow: 'Close out',
        title: 'Close out threat',
        intro: 'Closing out means you finished reviewing the threat and performed the action. Give the reason — it goes into the shift report.',
        noteLabel: 'Reason / action taken',
        placeholder: 'e.g. IOCs were blocked and no presence of the threat was found in the environment.',
        confirm: 'Close out',
        icon: CheckCheck,
        requirePreset: true,
        requireNote: true,
    },
    ongoing: {
        eyebrow: 'Pending closure',
        title: 'Move to Ongoing',
        intro: 'Use this when the review is done but the item is handed off or waiting on someone else. It stays under Actioning → Ongoing until closed or acknowledged.',
        noteLabel: 'Current status',
        placeholder: 'e.g. Mail sent to ITCompliance',
        confirm: 'Move to Ongoing',
        icon: Clock,
        requirePreset: false,
        requireNote: true,
    },
    escalate: {
        eyebrow: 'Escalate',
        title: 'Escalate to advisory',
        intro: 'Escalating moves the threat to Ongoing (pending closure) with your status note.',
        noteLabel: 'Status note',
        placeholder: 'e.g. Advisory drafted — mail sent to ITCompliance',
        confirm: 'Escalate',
        icon: Share2,
        requirePreset: false,
        requireNote: false,
    },
};

const ReviewActionModal = ({ kind, threat, onClose, onConfirm, busy = false }) => {
    const cfg = CONFIG[kind] || CONFIG.ongoing;
    const Icon = cfg.icon;
    const [reason, setReason] = useState('');
    const [note, setNote] = useState('');
    const panelRef = useDialogFocus(!!threat && !!kind);

    useEffect(() => {
        if (!threat) return undefined;
        const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [threat, busy, onClose]);

    if (!threat || !kind) return null;

    const submit = () => {
        if (cfg.requirePreset && !reason) return toast.error('Choose a close-out reason first.');
        if (cfg.requireNote && !note.trim()) {
            return toast.error(kind === 'ongoing' ? 'Add a short status note first.' : 'Describe the reason / action taken first.');
        }
        onConfirm(kind === 'close' ? { reason, note: note.trim() } : { note: note.trim() });
    };

    return (
        <div className={styles.backdrop} onClick={() => { if (!busy) onClose(); }} role="presentation">
            <div
                ref={panelRef}
                tabIndex={-1}
                className={styles.panel}
                role="dialog"
                aria-modal="true"
                aria-labelledby="review-action-title"
                onClick={(e) => e.stopPropagation()}
            >
                <div className={styles.header}>
                    <div>
                        <span className={styles.eyebrow}><Icon size={13} aria-hidden="true" /> {cfg.eyebrow}</span>
                        <h2 id="review-action-title" className={styles.title}>{cfg.title}</h2>
                    </div>
                    <button type="button" className={styles.close} onClick={onClose} disabled={busy} aria-label="Close dialog"><X size={18} aria-hidden="true" /></button>
                </div>

                <p className={styles.threatTitle}>{threat.title}</p>
                <p className={styles.hint}>{cfg.intro}</p>

                {cfg.requirePreset && (
                    <fieldset className={styles.fieldset}>
                        <legend className={styles.label}>Reason</legend>
                        <div className={styles.chips}>
                            {CLOSE_REASONS.map(r => (
                                <button
                                    key={r}
                                    type="button"
                                    className={`${styles.chip} ${reason === r ? styles.chipActive : ''}`}
                                    aria-pressed={reason === r}
                                    onClick={() => setReason(r)}
                                    disabled={busy}
                                >
                                    {r}
                                </button>
                            ))}
                        </div>
                    </fieldset>
                )}

                <div className={styles.formGroup}>
                    <label htmlFor="review-action-note" className={styles.label}>{cfg.noteLabel}</label>
                    <textarea
                        id="review-action-note"
                        className={styles.textarea}
                        rows={3}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder={cfg.placeholder}
                        disabled={busy}
                    />
                </div>

                <div className={styles.footer}>
                    <button type="button" className={styles.cancel} onClick={onClose} disabled={busy}>Cancel</button>
                    <button type="button" className={styles.confirm} onClick={submit} disabled={busy}>
                        {busy ? <><Loader2 size={14} className={styles.spin} aria-hidden="true" /> Saving…</> : <><Icon size={14} aria-hidden="true" /> {cfg.confirm}</>}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default ReviewActionModal;
