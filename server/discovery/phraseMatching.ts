import type { CanonicalPostRecord } from '../../shared/providerSchemas.ts';
import type { MatchingMode, PostMatchEvidence } from '../../shared/discoverySchemas.ts';

interface TokenSpan {
  token: string;
  compact: string;
  start: number;
  end: number;
}

// Static Unicode-aware alphanumeric token regex (never built from user input)
const WORD_TOKEN_REGEX = /[\p{L}\p{N}]+/gu;

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'for',
  'from',
  'in',
  'is',
  'it',
  'of',
  'on',
  'or',
  'that',
  'the',
  'to',
  'with',
]);

/**
 * Normalises a string using Unicode NFC and collapses whitespace safely.
 */
export function normalizeQueryText(raw: string): string {
  return raw.normalize('NFC').trim().replace(/\s+/g, ' ');
}

/**
 * Tokenizes a Unicode NFC string into lowercased alphanumeric tokens with exact character offsets.
 * Uses a static Unicode character-class scan (never dynamic RegExp from user input).
 */
export function tokenizeWithSpans(input: string): TokenSpan[] {
  const nfc = input.normalize('NFC');
  const spans: TokenSpan[] = [];
  WORD_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = WORD_TOKEN_REGEX.exec(nfc)) !== null) {
    const rawToken = match[0];
    const lower = rawToken.toLowerCase();
    spans.push({
      token: lower,
      compact: lower,
      start: match.index,
      end: match.index + rawToken.length,
    });
  }
  return spans;
}

/**
 * Extracts a concise, real supporting snippet directly from the source text around [start, end].
 * Never fabricates text that is absent from the source record.
 */
export function extractSupportingSnippet(
  sourceText: string,
  matchStart: number,
  matchEnd: number,
  maxLength: number = 220
): string {
  const text = sourceText.normalize('NFC');
  if (text.length <= maxLength) {
    return text;
  }

  const matchLen = Math.max(0, matchEnd - matchStart);
  const contextPadding = Math.max(24, Math.floor((maxLength - matchLen) / 2));
  let start = Math.max(0, matchStart - contextPadding);
  let end = Math.min(text.length, matchEnd + contextPadding);

  if (end - start > maxLength) {
    end = start + maxLength;
  }

  // Snap cleanly to whitespace boundaries where possible without dropping the match
  if (start > 0) {
    const nextSpace = text.indexOf(' ', start);
    if (nextSpace !== -1 && nextSpace < matchStart) {
      start = nextSpace + 1;
    }
  }
  if (end < text.length) {
    const prevSpace = text.lastIndexOf(' ', end);
    if (prevSpace !== -1 && prevSpace > matchEnd) {
      end = prevSpace;
    }
  }

  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return `${prefix}${text.slice(start, end).trim()}${suffix}`;
}

/**
 * Deterministic phrase matcher operating strictly on authorised post contentSnippet.
 * NEVER inspects comment text, profile descriptions, author metadata, or hidden topicTags.
 */
export function matchPostAgainstPhrase(
  post: CanonicalPostRecord,
  rawQuery: string,
  mode: MatchingMode = 'strict_phrase'
): PostMatchEvidence | null {
  const normalizedQuery = normalizeQueryText(rawQuery);
  if (normalizedQuery.length === 0) {
    return null;
  }

  // Strictly search ONLY authorised post contentSnippet
  const sourceText = post.contentSnippet.normalize('NFC');
  const queryTokens = tokenizeWithSpans(normalizedQuery).map((s) => s.token);
  const textSpans = tokenizeWithSpans(sourceText);

  // Case 1: Symbolic / punctuation-only query with zero alphanumeric tokens
  // Use safe case-insensitive whitespace-collapsed indexOf (zero dynamic RegExp)
  if (queryTokens.length === 0) {
    const lowerSource = sourceText.toLowerCase();
    const lowerQuery = normalizedQuery.toLowerCase();
    const idx = lowerSource.indexOf(lowerQuery);
    if (idx === -1) {
      return null;
    }
    const matchedText = sourceText.slice(idx, idx + lowerQuery.length);
    return {
      strategy: mode,
      normalizedQuery,
      matchedText,
      matchedTerms: [normalizedQuery],
      supportingSnippet: extractSupportingSnippet(sourceText, idx, idx + lowerQuery.length),
      matchStatus: 'exact_phrase',
      lexicalScore: mode === 'related_terms' ? 1 : null,
      qualificationReason: `Exact normalised phrase match for "${normalizedQuery}" found in post content snippet.`,
    };
  }

  // Case 2: Exact contiguous normalised token-phrase search
  // Handles case differences, collapsed whitespace, and surrounding/intervening punctuation deterministically.
  let exactMatchStartIdx = -1;
  if (textSpans.length >= queryTokens.length) {
    for (let i = 0; i <= textSpans.length - queryTokens.length; i++) {
      let allMatch = true;
      for (let j = 0; j < queryTokens.length; j++) {
        if (textSpans[i + j].token !== queryTokens[j]) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) {
        exactMatchStartIdx = i;
        break;
      }
    }
  }

  if (exactMatchStartIdx !== -1) {
    const firstSpan = textSpans[exactMatchStartIdx];
    const lastSpan = textSpans[exactMatchStartIdx + queryTokens.length - 1];
    const matchedText = sourceText.slice(firstSpan.start, lastSpan.end);
    return {
      strategy: mode,
      normalizedQuery,
      matchedText,
      matchedTerms: queryTokens,
      supportingSnippet: extractSupportingSnippet(sourceText, firstSpan.start, lastSpan.end),
      matchStatus: 'exact_phrase',
      lexicalScore: mode === 'related_terms' ? 1 : null,
      qualificationReason: `Exact normalised phrase match ("${matchedText}") found in authorised post content snippet.`,
    };
  }

  // Strict phrase mode NEVER substitutes approximate or partial token matches
  if (mode === 'strict_phrase') {
    return null;
  }

  // Case 3: Optional Related-Term Lexical Matching (explicitly requested, clearly labelled as lexical, never AI)
  // Build meaningful unique query terms (excluding common stop words when informative terms exist)
  const informativeQueryTerms = Array.from(
    new Set(queryTokens.filter((t) => t.length >= 2 && !STOP_WORDS.has(t)))
  );
  const termsToMatch =
    informativeQueryTerms.length > 0 ? informativeQueryTerms : Array.from(new Set(queryTokens));

  if (termsToMatch.length === 0) {
    return null;
  }

  // Build token frequency map + adjacent joined bigrams (e.g., "k" + "12" => "k12") for sensible lexical recall
  const tokenFreq = new Map<string, number>();
  const firstSpanByToken = new Map<string, TokenSpan>();
  for (let i = 0; i < textSpans.length; i++) {
    const span = textSpans[i];
    tokenFreq.set(span.token, (tokenFreq.get(span.token) ?? 0) + 1);
    if (!firstSpanByToken.has(span.token)) {
      firstSpanByToken.set(span.token, span);
    }
    if (i + 1 < textSpans.length) {
      const next = textSpans[i + 1];
      // Only join tightly adjacent tokens (e.g., K-12 -> k12) separated by <= 1 char
      if (next.start - span.end <= 1) {
        const joined = span.token + next.token;
        tokenFreq.set(joined, (tokenFreq.get(joined) ?? 0) + 1);
        if (!firstSpanByToken.has(joined)) {
          firstSpanByToken.set(joined, {
            token: joined,
            compact: joined,
            start: span.start,
            end: next.end,
          });
        }
      }
    }
  }

  const matchedTerms: string[] = [];
  let tfSum = 0;
  let earliestSpan: TokenSpan | null = null;
  let latestSpan: TokenSpan | null = null;

  for (const term of termsToMatch) {
    const count = tokenFreq.get(term) ?? 0;
    if (count > 0) {
      matchedTerms.push(term);
      // Bounded BM25-style TF saturation: count / (count + 1.2)
      tfSum += count / (count + 1.2);
      const span = firstSpanByToken.get(term)!;
      if (!earliestSpan || span.start < earliestSpan.start) earliestSpan = span;
      if (!latestSpan || span.end > latestSpan.end) latestSpan = span;
    }
  }

  // Require meaningful lexical coverage:
  // - Single-term query: term must match (already caught by exact phrase unless via joined variant like k-12)
  // - Multi-term query: at least 2 distinct informative terms OR >= 60% of query terms
  const minRequired = termsToMatch.length === 1 ? 1 : Math.min(termsToMatch.length, Math.max(2, Math.ceil(termsToMatch.length * 0.6)));
  if (matchedTerms.length < minRequired || !earliestSpan || !latestSpan) {
    return null;
  }

  const coverageRatio = matchedTerms.length / termsToMatch.length;
  const lexicalScore = Number(
    Math.min(0.95, 0.5 * coverageRatio + 0.45 * (tfSum / termsToMatch.length)).toFixed(3)
  );

  return {
    strategy: 'related_terms',
    normalizedQuery,
    matchedText: null,
    matchedTerms,
    supportingSnippet: extractSupportingSnippet(sourceText, earliestSpan.start, latestSpan.end),
    matchStatus: 'related_terms',
    lexicalScore,
    qualificationReason: `Related lexical match (${matchedTerms.length}/${termsToMatch.length} query terms: ${matchedTerms.join(', ')}) in authorised post content snippet. Lexical retrieval only (not semantic AI).`,
  };
}
