import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { CalendarDays, Clock, Download, FileText, RefreshCw, Users } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import styles from './DailyActivityBuilder.module.css';

const todayLocal = () => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const EMPTY_FORM = {
    Date: todayLocal(),
    AnalystUserId: '',
    ToName: 'Fatima Jinadu',
    ToEmail: '',
    Unit: 'Security Monitoring and Threat Intelligence Unit',
    ShiftStart: '08:00',
    ShiftEnd: '17:00',
    Timezone: 'Africa/Lagos',
    Subject: 'Daily Threat Intel Report',
    Notes: '',
};

const DailyActivityBuilder = ({ onSaved }) => {
    const { user } = useAuth();
    const isAdmin = user?.roles?.some(r => /^(admin|super_admin)$/i.test(r));
    const [form, setForm] = useState(EMPTY_FORM);
    const [analysts, setAnalysts] = useState([]);
    const [preview, setPreview] = useState(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const [defaultsLoaded, setDefaultsLoaded] = useState(false);
    const [actions, setActions] = useState([]); // editable Actions Taken rows
    const previewSeq = useRef(0);
    const actionsKeyRef = useRef('');

    useEffect(() => {
        let alive = true;
        axios.get('/api/reports/daily-activity/defaults')
            .then(res => {
                if (!alive) return;
                const d = res.data || {};
                setForm(prev => ({
                    ...prev,
                    ToName: d.toName || prev.ToName,
                    ToEmail: d.toEmail ?? prev.ToEmail,
                    Unit: d.unit || prev.Unit,
                    ShiftStart: d.shiftStart || prev.ShiftStart,
                    ShiftEnd: d.shiftEnd || prev.ShiftEnd,
                    Timezone: d.timezone || prev.Timezone,
                    Subject: d.subject || prev.Subject,
                }));
            })
            .catch(() => {})
            .finally(() => { if (alive) setDefaultsLoaded(true); });
        return () => { alive = false; };
    }, []);

    useEffect(() => {
        if (!isAdmin) return undefined;
        let alive = true;
        axios.get('/api/admin/users')
            .then(res => { if (alive && Array.isArray(res.data)) setAnalysts(res.data); })
            .catch(() => {});
        return () => { alive = false; };
    }, [isAdmin]);

    const payload = useMemo(() => ({
        Date: form.Date || null,
        AnalystUserId: isAdmin && form.AnalystUserId ? form.AnalystUserId : null,
        ShiftStart: form.ShiftStart || null,
        ShiftEnd: form.ShiftEnd || null,
        Timezone: form.Timezone || null,
        ToName: form.ToName,
        ToEmail: form.ToEmail,
        Unit: form.Unit,
        Subject: form.Subject,
        Notes: form.Notes,
    }), [form, isAdmin]);

    const loadPreview = useCallback(async (silent = false) => {
        const seq = ++previewSeq.current;
        setPreviewLoading(true);
        try {
            const res = await axios.get('/api/reports/daily-activity', { params: payload });
            if (seq === previewSeq.current) {
                const data = res.data;
                setPreview(data);
                // Re-sync the editable Actions Taken rows only when the reviewed set changes,
                // so the analyst's edits survive preview refreshes.
                const incoming = Array.isArray(data?.actionsTaken) ? data.actionsTaken : [];
                const key = incoming.map(a => a.threatId).join(',');
                if (key !== actionsKeyRef.current) {
                    actionsKeyRef.current = key;
                    setActions(incoming.map(a => ({
                        ThreatId: a.threatId,
                        Advisory: a.advisory,
                        IdentifiedIocs: a.identifiedIocs || '',
                        ActionsTaken: a.actionsTaken || '',
                    })));
                }
            }
        } catch (e) {
            if (!silent) toast.error(e.response?.data?.message || 'Could not build the report preview.');
        } finally {
            if (seq === previewSeq.current) setPreviewLoading(false);
        }
    }, [payload]);

    // Refresh the live preview whenever the inputs settle.
    useEffect(() => {
        if (!defaultsLoaded) return undefined;
        const id = setTimeout(() => { loadPreview(true); }, 450);
        return () => clearTimeout(id);
    }, [defaultsLoaded, loadPreview]);

    const set = (key) => (e) => setForm(prev => ({ ...prev, [key]: e.target.value }));
    const setActionField = (threatId, field) => (e) => {
        const value = e.target.value;
        setActions(prev => prev.map(a => (a.ThreatId === threatId ? { ...a, [field]: value } : a)));
    };

    const handleDownload = async () => {
        setDownloading(true);
        const tid = toast.loading('Generating DOCX…');
        try {
            const res = await axios.post('/api/reports/daily-activity', {
                ...payload,
                Actions: actions.map(a => ({
                    ThreatId: a.ThreatId,
                    IdentifiedIocs: a.IdentifiedIocs,
                    ActionsTaken: a.ActionsTaken,
                })),
            }, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
            const a = document.createElement('a');
            a.href = url;
            a.download = `Threat_Intel_Daily_Activity_Report_${form.Date || todayLocal()}.docx`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => window.URL.revokeObjectURL(url), 4000);
            toast.success('DOCX downloaded and saved to Reports history', { id: tid });
            onSaved?.();
        } catch (e) {
            toast.error(e.response?.data?.message || 'Could not generate the DOCX report.', { id: tid });
        } finally {
            setDownloading(false);
        }
    };

    const previewDate = preview?.date ? new Date(preview.date) : null;
    const dateLabel = previewDate && !Number.isNaN(previewDate.getTime())
        ? previewDate.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
        : '';

    return (
        <section className={styles.panel} aria-labelledby="daily-activity-heading">
            <div className={styles.panelHeader}>
                <div className={styles.panelIcon}><CalendarDays size={18} /></div>
                <div>
                    <h3 id="daily-activity-heading" className={styles.panelTitle}>Threat Intel Daily Activity Report</h3>
                    <p className={styles.panelSub}>End-of-shift report. Counts and the work log are built from the live queue; preview it, then download the DOCX.</p>
                </div>
            </div>

            <div className={styles.formGrid}>
                <div className={styles.field}>
                    <label htmlFor="da-date">Shift date</label>
                    <input id="da-date" type="date" value={form.Date} onChange={set('Date')} max={todayLocal()} />
                </div>
                {isAdmin && (
                    <div className={styles.field}>
                        <label htmlFor="da-analyst">Analyst</label>
                        <select id="da-analyst" value={form.AnalystUserId} onChange={set('AnalystUserId')}>
                            <option value="">Myself ({user?.fullName || user?.userName || 'me'})</option>
                            {analysts.map(a => (
                                <option key={a.id} value={a.id}>{a.fullName || a.userName || a.email}</option>
                            ))}
                        </select>
                    </div>
                )}
                <div className={styles.field}>
                    <label htmlFor="da-to">To</label>
                    <input id="da-to" type="text" value={form.ToName} onChange={set('ToName')} placeholder="Recipient name" />
                </div>
                <div className={styles.field}>
                    <label htmlFor="da-to-email">To email <span className={styles.optional}>(optional)</span></label>
                    <input id="da-to-email" type="email" value={form.ToEmail} onChange={set('ToEmail')} placeholder="name@company.com" />
                </div>
                <div className={`${styles.field} ${styles.wide}`}>
                    <label htmlFor="da-unit">From / unit</label>
                    <input id="da-unit" type="text" value={form.Unit} onChange={set('Unit')} placeholder="Unit name" />
                </div>
                <div className={styles.field}>
                    <label htmlFor="da-start">Shift start</label>
                    <input id="da-start" type="time" value={form.ShiftStart} onChange={set('ShiftStart')} />
                </div>
                <div className={styles.field}>
                    <label htmlFor="da-end">Shift end</label>
                    <input id="da-end" type="time" value={form.ShiftEnd} onChange={set('ShiftEnd')} />
                </div>
                <div className={styles.field}>
                    <label htmlFor="da-tz">Timezone</label>
                    <input id="da-tz" type="text" value={form.Timezone} onChange={set('Timezone')} placeholder="Africa/Lagos" />
                </div>
                <div className={`${styles.field} ${styles.wide}`}>
                    <label htmlFor="da-subject">Subject</label>
                    <input id="da-subject" type="text" value={form.Subject} onChange={set('Subject')} placeholder="Daily Threat Intel Report" />
                </div>
                <div className={`${styles.field} ${styles.wide}`}>
                    <label htmlFor="da-notes">Notes &amp; handover <span className={styles.optional}>(one bullet per line)</span></label>
                    <textarea
                        id="da-notes"
                        rows={3}
                        value={form.Notes}
                        onChange={set('Notes')}
                        placeholder={'e.g. Handover: pending acknowledgement from Sysadmin on 2 items.\nNo major incidents this shift.'}
                    />
                </div>
            </div>

            <div className={styles.actions}>
                <button type="button" className={styles.secondaryBtn} onClick={() => loadPreview(false)} disabled={previewLoading}>
                    <RefreshCw size={14} className={previewLoading ? styles.spin : ''} aria-hidden="true" />
                    {previewLoading ? 'Building preview…' : 'Refresh preview'}
                </button>
                <button type="button" className={styles.primaryBtn} onClick={handleDownload} disabled={downloading || previewLoading}>
                    <Download size={14} aria-hidden="true" />
                    {downloading ? 'Generating…' : 'Download DOCX'}
                </button>
            </div>

            {/* ── Live preview ─────────────────────────────────────────── */}
            <div className={styles.previewWrap} aria-live="polite">
                <div className={styles.previewHead}>
                    <FileText size={14} aria-hidden="true" /> Preview
                    {previewLoading && <span className={styles.previewLoading}>updating…</span>}
                </div>
                {!preview ? (
                    <p className={styles.previewEmpty}>Choose a date to see the report preview.</p>
                ) : (
                    <div className={styles.previewPage}>
                        <h4 className={styles.docTitle}>Threat Intel Daily Activity Report</h4>
                        <p className={styles.docMeta}><strong>To:</strong> {preview.toName || '—'}</p>
                        <p className={styles.docMeta}><strong>From:</strong> {preview.from || '—'}</p>
                        <p className={styles.docMeta}><strong>Date:</strong> {dateLabel || '—'}</p>
                        <p className={styles.docMeta}><strong>Subject:</strong> {preview.subject || '—'}</p>

                        <h5 className={styles.docHeading}>My Activity Today</h5>
                        <table className={styles.docTable}>
                            <tbody>
                                {[
                                    ['Open backlog at start of shift', preview.openBacklogStart],
                                    ['Threats reviewed', preview.threatsReviewed],
                                    ['Not Applicable', preview.notApplicable],
                                    ['Pending Closure', preview.pendingClosure],
                                    ['Closed Out', preview.closedOut],
                                    ['Open backlog at end of shift', preview.openBacklogEnd],
                                ].map(([label, value]) => (
                                    <tr key={label}>
                                        <td>{label}</td>
                                        <td className={styles.docNum}>{value ?? 0}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>

                        <h5 className={styles.docHeading}>Work Log – Threats Reviewed</h5>
                        {(preview.workLog || []).length === 0 ? (
                            <p className={styles.previewEmpty}>No threats were reviewed during this shift.</p>
                        ) : (
                            <div className={styles.tableScroll}>
                                <table className={`${styles.docTable} ${styles.workLog}`}>
                                    <thead>
                                        <tr>
                                            <th>S/N</th>
                                            <th>Advisory</th>
                                            <th>Status</th>
                                            <th>Category</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {preview.workLog.map(row => (
                                            <tr key={`${row.sNo}-${row.threatId}`}>
                                                <td>{row.sNo}</td>
                                                <td>{row.advisory}</td>
                                                <td>{row.status}</td>
                                                <td>{row.category}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        <h5 className={styles.docHeading}>Actions Taken</h5>
                        {actions.length === 0 ? (
                            <p className={styles.previewEmpty}>No actions were recorded during this shift.</p>
                        ) : (
                            <div className={styles.tableScroll}>
                                <table className={`${styles.docTable} ${styles.actionsTable}`}>
                                    <thead>
                                        <tr>
                                            <th>S/N</th>
                                            <th>Advisory</th>
                                            <th>Identified IOCs</th>
                                            <th>Actions Taken</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {actions.map((row, idx) => (
                                            <tr key={row.ThreatId}>
                                                <td>{idx + 1}</td>
                                                <td>{row.Advisory}</td>
                                                <td>
                                                    <input
                                                        type="text"
                                                        className={styles.cellInput}
                                                        aria-label={`Identified IOCs for ${row.Advisory}`}
                                                        value={row.IdentifiedIocs}
                                                        onChange={setActionField(row.ThreatId, 'IdentifiedIocs')}
                                                        placeholder="N/A"
                                                    />
                                                </td>
                                                <td>
                                                    <input
                                                        type="text"
                                                        className={styles.cellInput}
                                                        aria-label={`Actions taken for ${row.Advisory}`}
                                                        value={row.ActionsTaken}
                                                        onChange={setActionField(row.ThreatId, 'ActionsTaken')}
                                                        placeholder="N/A"
                                                    />
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        <h5 className={styles.docHeading}>Notes &amp; Handover</h5>
                        {(preview.notes || []).length === 0 ? (
                            <p className={styles.previewEmpty}>—</p>
                        ) : (
                            <ul className={styles.docNotes}>
                                {preview.notes.map((n, i) => <li key={i}>{n}</li>)}
                            </ul>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
};

export default DailyActivityBuilder;
