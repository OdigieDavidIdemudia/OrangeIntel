/**
 * Source provenance helpers shared by the threat queue card and the
 * details modal.
 *
 * `ThreatItem.metadataJson` is a free-form blob whose shape depends on the
 * connector that produced it (RSS, CISA KEV, AlienVault OTX), so every
 * shape detail lives here instead of being re-derived in each component.
 */

export const SOURCE_THEMES = {
    'alienvault otx': '#10B981', 'the hacker news': '#EF4444', 'cisa kev': '#3B82F6',
    'bleepingcomputer': '#0284C7', 'techpoint africa': '#c2410c', 'it news africa': '#E11D48',
    'cert nigeria': '#16A34A', 'ngcert': '#16A34A',
};

const FALLBACK_SOURCE_COLOR = '#6B7280';

export const getSourceColor = (name) => {
    if (!name) return FALLBACK_SOURCE_COLOR;
    const key = Object.keys(SOURCE_THEMES).find(k => name.toLowerCase().includes(k));
    return key ? SOURCE_THEMES[key] : FALLBACK_SOURCE_COLOR;
};

export const getSourceName = (threat) => {
    const source = threat?.source;
    const name = typeof source === 'string' ? source : source?.name;
    return (name || '').trim();
};

export const parseThreatMetadata = (threat) => {
    const raw = threat?.metadataJson;
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
};

const firstString = (...values) => {
    const match = values.find(v => typeof v === 'string' && v.trim().length > 0);
    return match ? match.trim() : null;
};

/** Canonical outbound link for the original item, whatever the connector. */
export const resolveSourceLink = (threat, metadata) => {
    const meta = metadata ?? parseThreatMetadata(threat);
    if (!meta) return null;

    const direct = firstString(meta.Link, meta.link, meta.url, meta.Url, meta.sourceUrl, meta.SourceUrl);
    if (direct) return direct;

    // AlienVault OTX serialises the pulse object itself.
    if (meta.id && /otx|alienvault/i.test(getSourceName(threat))) {
        return `https://otx.alienvault.com/pulse/${meta.id}`;
    }

    // CISA KEV entries carry the CVE id; NVD is the canonical advisory.
    const cve = firstString(meta.cveID, meta.cveId);
    if (cve) return `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(cve)}`;

    return null;
};

/** When the publisher says this happened / when we pulled it in. */
export const resolveSourceDate = (threat, metadata) => {
    const meta = metadata ?? parseThreatMetadata(threat);
    const raw = firstString(meta?.RawDate, meta?.dateAdded, meta?.published, meta?.created);

    const parsed = raw ? new Date(raw) : null;
    if (parsed && !Number.isNaN(parsed.getTime())) return parsed;

    const fallback = threat?.firstSeen ? new Date(threat.firstSeen) : null;
    return fallback && !Number.isNaN(fallback.getTime()) ? fallback : null;
};

const toDate = (value) => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
};

const normalize = (value) => (value || '').replace(/\s+/g, ' ').trim().toLowerCase();

const lagLabel = (published, ingested) => {
    if (!published || !ingested) return null;
    const minutes = Math.round((ingested.getTime() - published.getTime()) / 60000);
    if (minutes < 1 || minutes > 60 * 24 * 30) return null;
    if (minutes < 60) return `${minutes} min later`;
    if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h later`;
    return `${Math.round(minutes / (60 * 24))} d later`;
};

const initialsOf = (name) => {
    const words = (name || '').split(/\s+/).filter(Boolean);
    if (words.length === 0) return '?';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
};

const hostnameOf = (link) => {
    try {
        return new URL(link).hostname.replace(/^www\./i, '');
    } catch {
        return null;
    }
};

/**
 * Everything the Source section needs, in one shot. Values that cannot be
 * proven from stored data (e.g. the publisher's own headline for rows
 * ingested before `OriginalTitle` was captured) come back as null so the
 * UI can omit them rather than inventing them.
 */
export const buildSourceInfo = (threat) => {
    if (!threat) return null;

    const metadata = parseThreatMetadata(threat);
    const name = getSourceName(threat);
    const link = resolveSourceLink(threat, metadata);
    const sourceType = typeof threat.source === 'object' ? (threat.source?.type || '').trim() : '';
    const published = resolveSourceDate(threat, metadata);
    const ingested = toDate(threat.ingestedAt);

    const originalTitle = firstString(threat.originalTitle);
    const originalSummary = firstString(threat.originalSummary);

    // Older RSS rows stored the scraped article body in OriginalSummary, so a
    // short excerpt is the only shape we can honestly label "as published".
    const publishedExcerpt = originalSummary && originalSummary.length <= 700 ? originalSummary : null;

    const titleDiffers = originalTitle && normalize(originalTitle) !== normalize(threat.title);
    const summaryDiffers = publishedExcerpt && normalize(publishedExcerpt) !== normalize(threat.summary);

    return {
        name: name || 'Automated Feed',
        type: sourceType || (link ? 'Feed' : ''),
        domain: hostnameOf(link),
        link,
        published,
        ingested,
        lag: lagLabel(published, ingested),
        originalTitle: titleDiffers ? originalTitle : null,
        excerpt: summaryDiffers ? publishedExcerpt : null,
        isAiSummary: Boolean(summaryDiffers),
        color: getSourceColor(name),
        initials: initialsOf(name || 'Automated Feed'),
    };
};
