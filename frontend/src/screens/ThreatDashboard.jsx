import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { animate } from 'animejs';
import { TrendingUp, Globe } from 'lucide-react';
import GlobalThreatMap from '../components/monitoring/GlobalThreatMap';
import styles from './ThreatDashboard.module.css';

/**
 * Counts up to `value` with a short designed tween (per design/standard.json
 * motion guidance). Skips instantly under prefers-reduced-motion.
 */
const useCountUp = (value) => {
    const [display, setDisplay] = useState(0);
    const prevRef = useRef(null);

    useEffect(() => {
        if (prevRef.current === value) return;
        prevRef.current = value;
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const counter = { v: 0 };
        const t = animate(counter, {
            v: value ?? 0,
            duration: reduced ? 0 : 650,
            ease: 'outQuart',
            onUpdate: () => setDisplay(Math.round(counter.v))
        });
        return () => t?.cancel?.();
    }, [value]);

    return display;
};

/**
 * ThreatDashboard — the dashboard IS the Global Threat Index.
 * Full-bleed live god's-eye globe of AI-inferred threat origins, with
 * the headline numbers folded into a slim header. Nothing else.
 */
const ThreatDashboard = () => {
    const [metrics, setMetrics] = useState(null);
    const [loading, setLoading] = useState(true);
    const [lastUpdatedAt, setLastUpdatedAt] = useState(null);

    const fetchMetrics = async () => {
        try {
            const res = await axios.get('/api/metrics/dashboard');
            setMetrics(res.data);
            setLastUpdatedAt(Date.now());
        } catch (error) {
            console.error("Error fetching dashboard metrics:", error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchMetrics();
        const interval = setInterval(fetchMetrics, 60000);
        return () => clearInterval(interval);
    }, []);

    const gi = metrics?.globalIndex ?? {};
    const total = useCountUp(gi.total);
    const critical = useCountUp(gi.critical);
    const high = useCountUp(gi.high);
    const last24h = useCountUp(gi.last24h);

    if (loading || !metrics) {
        return (
            <div className={styles.container}>
                <div className="sk-bone sk-h-sm" style={{ width: 220, marginBottom: 'var(--space-4)' }} />
                <div className={styles.skeletonMap} />
            </div>
        );
    }

    return (
        <div className={styles.container}>
            <header className={styles.header}>
                <div className={styles.titleBlock}>
                    <h1 className={styles.title}><Globe size={16} strokeWidth={2.2} /> Global Threat Index</h1>
                    <p className={styles.subtitle}>AI-inferred origin of every ingested threat · live god's-eye view</p>
                </div>
                <div className={styles.headerRight}>
                    <div className={styles.inlineStats}>
                        <span className={styles.inlineStat}><b>{total}</b>Total</span>
                        <span className={`${styles.inlineStat} ${styles.inlineCritical}`}><b>{critical}</b>Critical</span>
                        <span className={`${styles.inlineStat} ${styles.inlineHigh}`}><b>{high}</b>High</span>
                        <span className={styles.inlineStat}><b>{last24h}</b>24h</span>
                    </div>
                    <div className={styles.velocityBadge}>
                        <TrendingUp
                            size={14}
                            style={{ color: metrics.velocity.status === 'SpikeDetected' ? 'var(--color-danger)' : 'var(--color-success)' }}
                        />
                        <span>Rate: {metrics.velocity.currentRate} items/hr</span>
                    </div>
                </div>
            </header>

            <GlobalThreatMap
                globalIndex={metrics.globalIndex}
                lastUpdatedAt={lastUpdatedAt}
                onRefresh={fetchMetrics}
            />
        </div>
    );
};

export default ThreatDashboard;