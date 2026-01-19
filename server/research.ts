import { genAI, TokenUsage, logRequest } from './gemini.js';
import * as db from './database.js';

export interface ResearchResult {
  gmbh_exists: boolean;
  trademark_exists: boolean;
  summary: string;
  raw_results: string;
  tokenUsage?: TokenUsage;
}

export async function researchName(favoriteId: number): Promise<ResearchResult> {
  const favorite = db.getFavorite(favoriteId);
  if (!favorite) {
    throw new Error('Favorite not found');
  }

  db.updateFavoriteResearchStatus(favoriteId, 'in_progress');

  try {
    const name = favorite.name;

    const prompt = `Recherchiere den Firmennamen "${name}" für eine Marken- und Unternehmensrecherche in Deutschland.

Suche nach:
1. Ob eine GmbH, UG, AG oder ähnliche Firma mit diesem Namen oder einem sehr ähnlichen Namen im deutschen Handelsregister existiert
2. Ob eine Marke mit diesem Namen beim DPMA (Deutsches Patent- und Markenamt) oder EUIPO eingetragen ist
3. Ob es bekannte Unternehmen mit diesem oder einem sehr ähnlichen Namen gibt

Antworte im folgenden JSON-Format:
{
  "gmbh_exists": true/false,
  "trademark_exists": true/false,
  "findings": [
    "Detaillierte Beschreibung des ersten Fundes...",
    "Detaillierte Beschreibung des zweiten Fundes..."
  ],
  "recommendation": "Kurze Empfehlung ob der Name verwendbar erscheint"
}

Wichtig: Sei gründlich und berücksichtige auch ähnliche Schreibweisen und phonetisch ähnliche Namen.`;

    const requestConfig = {
      model: 'gemini-3-flash-preview',
      contents: prompt,
      config: {
        temperature: 0.3,
        maxOutputTokens: 2048,
        tools: [{ googleSearch: {} }]
      }
    };

    const response = await genAI.models.generateContent(requestConfig);

    const text = response.text ?? '';
    const tokenUsage: TokenUsage = {
      promptTokens: response.usageMetadata?.promptTokenCount ?? 0,
      candidatesTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
      totalTokens: response.usageMetadata?.totalTokenCount ?? 0,
    };

    logRequest('research', requestConfig, {
      text,
      usageMetadata: response.usageMetadata
    });

    // Track token usage
    db.addTokenUsage(
      favorite.session_id,
      'research',
      tokenUsage.promptTokens,
      tokenUsage.candidatesTokens,
      tokenUsage.totalTokens
    );

    const result = parseResearchResponse(text, name);
    result.tokenUsage = tokenUsage;

    db.addResearchResult(favoriteId, result);

    return result;
  } catch (error) {
    db.updateFavoriteResearchStatus(favoriteId, 'failed');
    throw error;
  }
}

function parseResearchResponse(text: string, name: string): ResearchResult {
  try {
    // Try to extract JSON from response
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);

      const findings = parsed.findings || [];
      const recommendation = parsed.recommendation || '';

      const summary = [
        ...findings,
        recommendation ? `\nEmpfehlung: ${recommendation}` : ''
      ].filter(Boolean).join('\n\n');

      return {
        gmbh_exists: Boolean(parsed.gmbh_exists),
        trademark_exists: Boolean(parsed.trademark_exists),
        summary: summary || 'Keine detaillierten Ergebnisse verfügbar.',
        raw_results: text
      };
    }
  } catch (error) {
    console.error('Error parsing research response:', error);
  }

  // Fallback: Analyze text manually
  const textLower = text.toLowerCase();
  const gmbh_exists = textLower.includes('gmbh') &&
    (textLower.includes('existiert') || textLower.includes('gefunden') || textLower.includes('eingetragen'));
  const trademark_exists = textLower.includes('marke') &&
    (textLower.includes('eingetragen') || textLower.includes('registriert') || textLower.includes('geschützt'));

  return {
    gmbh_exists,
    trademark_exists,
    summary: text.slice(0, 1000),
    raw_results: text
  };
}

export async function getResearchStatus(favoriteId: number) {
  const favorite = db.getFavorite(favoriteId);
  if (!favorite) {
    return null;
  }

  const result = db.getResearchResult(favoriteId);

  return {
    status: favorite.research_status,
    result
  };
}
