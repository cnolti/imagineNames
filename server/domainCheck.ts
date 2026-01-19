import { genAI, TokenUsage } from './gemini.js';
import * as db from './database.js';

export interface DomainCheckResult {
  domain: string;
  fetchStatus: 'success' | 'timeout' | 'error' | 'unreachable';
  httpStatus?: number;
  contentSnippet?: string;
  analysis?: DomainAnalysis;
}

export interface DomainAnalysis {
  status: 'available' | 'parked' | 'for_sale' | 'active_business' | 'unknown';
  confidence: number;
  details: string;
}

export interface DomainCheckResponse {
  favoriteId: number;
  status: 'completed' | 'failed';
  results: DomainCheckResult[];
  tokenUsage?: TokenUsage;
}

/**
 * Sanitize a name for use in a domain.
 * "Müller Tech" → "muellertech"
 */
export function sanitizeForDomain(name: string): string {
  // Umlaut replacements
  const umlautMap: Record<string, string> = {
    'ä': 'ae', 'ö': 'oe', 'ü': 'ue',
    'Ä': 'ae', 'Ö': 'oe', 'Ü': 'ue',
    'ß': 'ss'
  };

  let sanitized = name.toLowerCase();

  // Replace umlauts
  for (const [umlaut, replacement] of Object.entries(umlautMap)) {
    sanitized = sanitized.split(umlaut).join(replacement);
  }

  // Remove spaces and special characters, keep only a-z, 0-9, and hyphens
  sanitized = sanitized.replace(/[^a-z0-9-]/g, '');

  // Remove leading/trailing hyphens and collapse multiple hyphens
  sanitized = sanitized.replace(/^-+|-+$/g, '').replace(/-+/g, '-');

  return sanitized;
}

/**
 * Fetch a domain with timeout.
 */
async function fetchDomain(domain: string): Promise<{
  status: 'success' | 'timeout' | 'error' | 'unreachable';
  httpStatus?: number;
  content?: string;
}> {
  const url = `https://www.${domain}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000); // 10 second timeout

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8'
      },
      redirect: 'follow'
    });

    clearTimeout(timeoutId);

    const contentType = response.headers.get('content-type') || '';
    let content = '';

    if (contentType.includes('text/html') || contentType.includes('text/plain')) {
      content = await response.text();
      // Limit content size
      if (content.length > 50000) {
        content = content.slice(0, 50000);
      }
    }

    return {
      status: 'success',
      httpStatus: response.status,
      content
    };
  } catch (error) {
    clearTimeout(timeoutId);

    if (error instanceof Error) {
      if (error.name === 'AbortError') {
        return { status: 'timeout' };
      }
      if (error.message.includes('ENOTFOUND') || error.message.includes('ECONNREFUSED')) {
        return { status: 'unreachable' };
      }
    }

    return { status: 'error' };
  }
}

/**
 * Extract meaningful text from HTML for LLM analysis.
 */
function extractTextFromHtml(html: string): string {
  // Remove script and style tags
  let text = html.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');
  text = text.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');

  // Remove HTML tags
  text = text.replace(/<[^>]+>/g, ' ');

  // Decode HTML entities
  text = text.replace(/&nbsp;/g, ' ');
  text = text.replace(/&amp;/g, '&');
  text = text.replace(/&lt;/g, '<');
  text = text.replace(/&gt;/g, '>');
  text = text.replace(/&quot;/g, '"');
  text = text.replace(/&#39;/g, "'");

  // Clean up whitespace
  text = text.replace(/\s+/g, ' ').trim();

  // Limit text length for LLM
  if (text.length > 3000) {
    text = text.slice(0, 3000) + '...';
  }

  return text;
}

/**
 * Analyze domain content using LLM.
 */
async function analyzeDomainContent(
  domain: string,
  content: string | undefined,
  fetchStatus: 'success' | 'timeout' | 'error' | 'unreachable',
  httpStatus?: number
): Promise<{ analysis: DomainAnalysis; tokenUsage: TokenUsage }> {
  let prompt: string;

  if (fetchStatus === 'unreachable') {
    prompt = `Die Domain "${domain}" konnte nicht erreicht werden (DNS-Fehler oder Server nicht erreichbar).

Analysiere diese Situation und antworte im folgenden JSON-Format:
{
  "status": "available",
  "confidence": 0.7,
  "details": "Die Domain scheint nicht aktiv zu sein..."
}

Status-Optionen:
- "available": Domain scheint frei/nicht genutzt
- "parked": Domain ist geparkt (Parking-Seite)
- "for_sale": Domain steht zum Verkauf
- "active_business": Domain wird von einem aktiven Unternehmen genutzt
- "unknown": Unklar`;
  } else if (fetchStatus === 'timeout' || fetchStatus === 'error') {
    prompt = `Die Domain "${domain}" hat einen Fehler zurückgegeben (${fetchStatus}).

Analysiere diese Situation und antworte im folgenden JSON-Format:
{
  "status": "unknown",
  "confidence": 0.3,
  "details": "Server-Fehler, Status unklar..."
}`;
  } else {
    const textContent = content ? extractTextFromHtml(content) : '';

    prompt = `Analysiere die folgende Website-Information für die Domain "${domain}":

HTTP-Status: ${httpStatus}
Seiteninhalt (Textauszug):
---
${textContent || '(Kein Textinhalt verfügbar)'}
---

Bestimme den Status der Domain und antworte im folgenden JSON-Format:
{
  "status": "...",
  "confidence": 0.0-1.0,
  "details": "Kurze Beschreibung..."
}

Status-Optionen:
- "available": Domain scheint frei/nicht genutzt oder ist eine leere Seite
- "parked": Domain ist geparkt (typische Parking-Seiten wie Sedo, GoDaddy, etc.)
- "for_sale": Domain steht explizit zum Verkauf
- "active_business": Domain wird von einem aktiven Unternehmen/Projekt genutzt
- "unknown": Unklar

Hinweise für die Analyse:
- Parking-Seiten enthalten oft Werbung, "Diese Domain kaufen", generische Links
- Zum Verkauf stehende Domains haben explizite Verkaufsangebote mit Preisen
- Aktive Unternehmen haben spezifische Inhalte, Produkte, Kontaktdaten
- Leere oder fehlerhafte Seiten können als "available" gelten`;
  }

  try {
    const response = await genAI.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: prompt,
      config: {
        temperature: 0.2,
        maxOutputTokens: 1024,
      }
    });

    const text = response.text ?? '';
    const tokenUsage: TokenUsage = {
      promptTokens: response.usageMetadata?.promptTokenCount ?? 0,
      candidatesTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
      totalTokens: response.usageMetadata?.totalTokenCount ?? 0,
    };

    // Parse JSON response
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        analysis: {
          status: parsed.status || 'unknown',
          confidence: parsed.confidence || 0.5,
          details: parsed.details || ''
        },
        tokenUsage
      };
    }

    return {
      analysis: {
        status: 'unknown',
        confidence: 0.3,
        details: 'Analyse konnte nicht durchgeführt werden'
      },
      tokenUsage
    };
  } catch (error) {
    console.error('LLM analysis error:', error);
    return {
      analysis: {
        status: 'unknown',
        confidence: 0.1,
        details: 'Fehler bei der Analyse'
      },
      tokenUsage: { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 }
    };
  }
}

/**
 * Check domain availability for a favorite.
 */
export async function checkDomainAvailability(favoriteId: number): Promise<DomainCheckResponse> {
  const favorite = db.getFavorite(favoriteId);
  if (!favorite) {
    throw new Error('Favorite not found');
  }

  db.updateFavoriteDomainCheckStatus(favoriteId, 'in_progress');

  // Delete old results if any
  db.deleteDomainCheckResults(favoriteId);

  try {
    const sanitizedName = sanitizeForDomain(favorite.name);
    const domains = [`${sanitizedName}.de`, `${sanitizedName}.com`];

    const results: DomainCheckResult[] = [];
    let totalTokenUsage: TokenUsage = { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 };

    // Fetch both domains in parallel
    const fetchResults = await Promise.all(
      domains.map(domain => fetchDomain(domain))
    );

    // Analyze each domain
    for (let i = 0; i < domains.length; i++) {
      const domain = domains[i];
      const fetchResult = fetchResults[i];

      const { analysis, tokenUsage } = await analyzeDomainContent(
        domain,
        fetchResult.content,
        fetchResult.status,
        fetchResult.httpStatus
      );

      totalTokenUsage.promptTokens += tokenUsage.promptTokens;
      totalTokenUsage.candidatesTokens += tokenUsage.candidatesTokens;
      totalTokenUsage.totalTokens += tokenUsage.totalTokens;

      const result: DomainCheckResult = {
        domain,
        fetchStatus: fetchResult.status,
        httpStatus: fetchResult.httpStatus,
        contentSnippet: fetchResult.content ? extractTextFromHtml(fetchResult.content).slice(0, 200) : undefined,
        analysis
      };

      results.push(result);

      // Save to database
      db.addDomainCheckResult(favoriteId, {
        domain,
        fetch_status: fetchResult.status,
        http_status: fetchResult.httpStatus,
        content_snippet: result.contentSnippet,
        llm_analysis: JSON.stringify(analysis)
      });
    }

    // Track token usage
    db.addTokenUsage(
      favorite.session_id,
      'domain_check',
      totalTokenUsage.promptTokens,
      totalTokenUsage.candidatesTokens,
      totalTokenUsage.totalTokens
    );

    db.updateFavoriteDomainCheckStatus(favoriteId, 'completed');

    return {
      favoriteId,
      status: 'completed',
      results,
      tokenUsage: totalTokenUsage
    };
  } catch (error) {
    console.error('Domain check error:', error);
    db.updateFavoriteDomainCheckStatus(favoriteId, 'failed');

    return {
      favoriteId,
      status: 'failed',
      results: []
    };
  }
}

/**
 * Get domain check status and results for a favorite.
 */
export function getDomainCheckStatus(favoriteId: number) {
  const favorite = db.getFavorite(favoriteId);
  if (!favorite) {
    return null;
  }

  const dbResults = db.getDomainCheckResults(favoriteId);

  const results: DomainCheckResult[] = dbResults.map(r => ({
    domain: r.domain,
    fetchStatus: r.fetch_status as DomainCheckResult['fetchStatus'],
    httpStatus: r.http_status ?? undefined,
    contentSnippet: r.content_snippet ?? undefined,
    analysis: r.llm_analysis ? JSON.parse(r.llm_analysis) : undefined
  }));

  return {
    status: favorite.domain_check_status,
    results
  };
}
