/**
 * Parses a free-text `mitigationSteps` blob into a clean list of actionable
 * recommendation steps.
 *
 * The stored value can be: AI-generated sentences, text scraped out of a source
 * article (which often includes nav/menu boilerplate), or a generic fallback.
 * This parser splits it into individual steps and drops anything that does not
 * read like an actual recommendation.
 */

const BOILERPLATE = [
  /newsfeed/i,
  /newsletter/i,
  /\bsubscrib/i,
  /\bsign(ing)? up\b/i,
  /advertisement/i,
  /\bcookies?\b/i,
  /privacy policy/i,
  /terms of (use|service)/i,
  /all rights reserved/i,
  /\bcopyright\b/i,
  /keeps? you in the loop/i,
  /read more/i,
  /share (this|on)\b/i,
  /follow us/i,
  /latest (news|posts|stories|updates)/i,
  /\btrending\b/i,
  /related (articles|stories|links|topics)/i,
  /in other news/i,
  /get [a-z0-9]+ updates/i,
  /^(?:×|\|)/,
  /^by [A-Z][a-z]+ [A-Z][a-z]+,?\s*\d/i,
  /^\d{1,2}(?:st|nd|rd|th)\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i,
];

/** A step must open with an imperative verb (optionally preceded by one adverb). */
const IMPERATIVE =
  /^(?:[a-z]+\s+)?(?:apply|patch|updat\w*|upgrad\w*|block\w*|disabl\w*|enabl\w*|isolat\w*|rotat\w*|reset\w*|revok\w*|scan\w*|monitor\w*|audit\w*|review\w*|remov\w*|uninstall\w*|restrict\w*|enforc\w*|configur\w*|harden\w*|segment\w*|quarantin\w*|verif\w*|migrat\w*|replac\w*|chang\w*|avoid\w*|ensur\w*|check\w*|install\w*|notif\w*|report\w*|train\w*|maintain\w*|implement\w*|deploy\w*|prioriti[sz]\w*|strength\w*|use|deploy|audit|mitigat\w*|defend\w*|investigat\w*|escalat\w*|contact)\b/i;

/** ...or it must contain an explicit recommendation cue somewhere. */
const MODAL_CUE =
  /\b(should|must|recommend\w*|advised|it is (?:recommended|important|critical)|needs? to|best practice[s]?|urgent(?:ly)?)\b/i;

/** Reported speech describes the threat, it does not advise the reader. */
const REPORTED_SPEECH =
  /\b(?:said|announced|reported|revealed|explained|claims?|told|added|noted|confirmed|described)\b/i;

/** "Should the victim attempt to…" is a conditional, not advice. */
const CONDITIONAL = /^should (?:the|a|an|any|it|they)\b/i;

/** Placeholders that state the absence of advice rather than giving advice. */
const META_STATEMENT =
  /^(?:no|none|n\/a|not applicable)\b|no (?:specific )?recommendations?\b|(?:were|are|has been) provided\.?$/i;

/** URLs must survive sentence splitting intact (https://example.com/feed. ). */
const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;

const MIN_LEN = 18;
const MAX_LEN = 420;
const MAX_STEPS = 8;

const isBoilerplate = (text) => BOILERPLATE.some((re) => re.test(text));

const looksLikeHeadline = (text) => {
  // "Microsoft: Windows update crashes some apps" — label/nav pattern
  if (/^[^:]{1,40}:\s/.test(text) && !IMPERATIVE.test(text)) return true;
  const words = text.split(/\s+/);
  if (words.length >= 6) {
    const titleCase = words.filter((w) => /^[A-Z][a-z0-9'’]{1,}$/.test(w)).length;
    if (titleCase / words.length > 0.5) return true;
  }
  return false;
};

const isRecommendation = (text) => {
  const t = text.trim();
  if (t.length < MIN_LEN || t.length > MAX_LEN) return false;
  if (isBoilerplate(t) || looksLikeHeadline(t)) return false;
  if (CONDITIONAL.test(t) || META_STATEMENT.test(t)) return false;
  if (REPORTED_SPEECH.test(t.slice(0, 90))) return false;
  return IMPERATIVE.test(t) || MODAL_CUE.test(t);
};

const tidy = (text) => {
  let t = text
    .replace(/\s+/g, ' ')
    .replace(/^(?:[-•*–—]|\d{1,2}[.)])\s*/, '')
    .replace(/^["“'‘(\s]+/, '')
    .replace(/[\s,;]+$/, '')
    .trim();
  if (t && !/[.!?…]$/.test(t)) t += '.';
  return t;
};

/** Break a long run-on blob into chunks that are short enough to judge. */
const chunkLong = (text) => {
  if (text.length <= MAX_LEN) return [text];
  const clauses = text.split(/;\s+|,\s+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  let buffer = '';
  for (const clause of clauses) {
    if (!buffer) buffer = clause;
    else if ((buffer + ', ' + clause).length <= 300) buffer += ', ' + clause;
    else {
      out.push(buffer);
      buffer = clause;
    }
  }
  if (buffer) out.push(buffer);
  return out;
};

const expandMarkers = (line) =>
  line
    // list markers only: bullets, dashes, or 1./2) style ordinals (1-2 digits,
    // so a sentence ending in a year or version number is not mistaken for one)
    .replace(/(^|\s)(?=[-•*–—]\s|\d{1,2}[.)]\s)/g, '$1\n')
    .split(/\n+/)
    .map((s) => s.replace(/^(?:[-•*–—]|\d{1,2}[.)])\s*/, '').trim())
    .filter(Boolean);

/**
 * @param {string} raw stored mitigationSteps value
 * @returns {string[]} ordered, de-duplicated recommendation steps
 */
export function parseRecommendations(raw) {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return [];

  // Mask URLs so the sentence splitter cannot break them at "example.com"
  const urls = [];
  const masked = raw
    .replace(/\r/g, '')
    .replace(URL_PATTERN, (match) => {
      // keep sentence punctuation out of the URL so "…/feed." still splits
      const trailing = match.match(/[.,;:!?"']+$/)?.[0] ?? '';
      const url = trailing ? match.slice(0, match.length - trailing.length) : match;
      urls.push(url);
      return `\u0001${urls.length - 1}\u0001${trailing}`;
    });
  const restore = (s) => s.replace(/\u0001(\d+)\u0001/g, (_, i) => urls[Number(i)] ?? '');

  const lines = masked.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const fragments = [];

  for (const line of lines) {
    for (const piece of expandMarkers(line)) {
      // sentence split, without relying on lookbehind (older Safari)
      const sentences = piece.match(/[^.!?]+[.!?]*/g) || [piece];
      for (const sentence of sentences) {
        const t = sentence.trim();
        if (t) fragments.push(...chunkLong(t));
      }
    }
  }

  const steps = [];
  const seen = new Set();
  for (const fragment of fragments) {
    const step = tidy(restore(fragment));
    if (!isRecommendation(step)) continue;
    const key = step.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    steps.push(step);
    if (steps.length >= MAX_STEPS) break;
  }
  return steps;
}

export default parseRecommendations;
