import { GoogleGenAI } from '@google/genai';
import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';

const LOGS_DIR = join(process.cwd(), 'logs');

// Ensure logs directory exists
if (!existsSync(LOGS_DIR)) {
  mkdirSync(LOGS_DIR, { recursive: true });
}

function logRequest(type: string, request: unknown, response: unknown) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `${timestamp}_${type}.json`;
  const filepath = join(LOGS_DIR, filename);

  const logData = {
    timestamp: new Date().toISOString(),
    type,
    request,
    response
  };

  writeFileSync(filepath, JSON.stringify(logData, null, 2));
  console.log(`[LOG] Saved request/response to ${filename}`);
}

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.error('GEMINI_API_KEY environment variable is required');
  process.exit(1);
}

const genAI = new GoogleGenAI({ apiKey });

export interface GeneratedName {
  name: string;
  reasoning: string;
}

export interface TokenUsage {
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
}

export interface GenerateNamesResult {
  names: GeneratedName[];
  tokenUsage: TokenUsage;
}

export interface DirectionResult {
  suggestion: string | null;
  tokenUsage: TokenUsage;
}

export interface GenerationContext {
  keywords: string[];
  customPrompt: string;
  previousNames: string[];
  rejectedNames: string[];
  favorites: string[];
  acceptedDirections: string[];
}

export async function generateNames(context: GenerationContext): Promise<GenerateNamesResult> {
  const prompt = buildGenerationPrompt(context);

  const requestConfig = {
    model: 'gemini-3-flash-preview',
    contents: prompt,
    config: {
      temperature: 0.9,
      topP: 0.95,
      maxOutputTokens: 8192,
    }
  };

  const response = await genAI.models.generateContent(requestConfig);

  const text = response.text ?? '';
  const tokenUsage: TokenUsage = {
    promptTokens: response.usageMetadata?.promptTokenCount ?? 0,
    candidatesTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
    totalTokens: response.usageMetadata?.totalTokenCount ?? 0,
  };

  logRequest('generateNames', requestConfig, {
    text,
    usageMetadata: response.usageMetadata
  });

  return {
    names: parseNamesResponse(text),
    tokenUsage
  };
}

function buildGenerationPrompt(context: GenerationContext): string {
  let prompt = `Du bist ein kreativer Firmennamen-Generator.`;

  // Custom prompt takes priority if provided
  if (context.customPrompt && context.customPrompt.trim()) {
    prompt += `\n\n${context.customPrompt}`;
  } else {
    prompt += ` Generiere genau 5 einzigartige, kreative Firmennamen.

Anforderungen:
- Die Namen sollen professionell und einprägsam sein
- Vermeide bereits generierte Namen
- Jeder Name braucht eine kurze Begründung`;
  }

  if (context.keywords.length > 0) {
    prompt += `\n\nWichtige Stichworte/Keywords vom Nutzer:
${context.keywords.map(k => `- ${k}`).join('\n')}`;
  }

  if (context.acceptedDirections.length > 0) {
    prompt += `\n\nAkzeptierte kreative Richtungen:
${context.acceptedDirections.map(d => `- ${d}`).join('\n')}`;
  }

  if (context.favorites.length > 0) {
    prompt += `\n\nDer Nutzer mag diese Namen besonders (als Inspiration, generiere ähnliche):
${context.favorites.map(f => `- ${f}`).join('\n')}`;
  }

  if (context.previousNames.length > 0) {
    prompt += `\n\nBereits generierte Namen (NICHT wiederholen):
${context.previousNames.join(', ')}`;
  }

  prompt += `

Generiere genau 10 Vorschläge.

Antworte im folgenden JSON-Format (nur das JSON, keine Erklärung):
{
  "names": [
    {"name": "Firmenname1", "reasoning": "Kurze Begründung"},
    {"name": "Firmenname2", "reasoning": "Kurze Begründung"},
    ...
  ]
}`;

  return prompt;
}

function parseNamesResponse(text: string): GeneratedName[] {
  try {
    // Extract JSON from response
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.error('No JSON found in response:', text);
      return [];
    }

    const parsed = JSON.parse(jsonMatch[0]);
    if (Array.isArray(parsed.names)) {
      return parsed.names.map((n: { name: string; reasoning: string }) => ({
        name: n.name || '',
        reasoning: n.reasoning || ''
      })).filter((n: GeneratedName) => n.name);
    }
    return [];
  } catch (error) {
    console.error('Error parsing names response:', error, text);
    return [];
  }
}

export async function generateDirectionSuggestion(context: GenerationContext): Promise<DirectionResult> {
  const prompt = `Du bist ein kreativer Firmennamen-Generator. Basierend auf dem bisherigen Verlauf, schlage eine neue kreative Richtung vor, die wir für zukünftige Namen erkunden könnten.

${context.customPrompt ? `Kontext des Nutzers: ${context.customPrompt}` : ''}
${context.keywords.length > 0 ? `Aktuelle Stichworte: ${context.keywords.join(', ')}` : ''}
${context.favorites.length > 0 ? `Beliebte Namen: ${context.favorites.join(', ')}` : ''}
${context.rejectedNames && context.rejectedNames.length > 0 ? `Abgelehnte Namen: ${context.rejectedNames.join(', ')}` : ''}
${context.acceptedDirections.length > 0 ? `Bereits akzeptierte Richtungen: ${context.acceptedDirections.join(', ')}` : ''}

Formuliere einen kurzen Vorschlag (1-2 Sätze) für eine neue kreative Richtung. Zum Beispiel:
- "Wie wäre es mit Namen, die auf lateinischen Wurzeln basieren?"
- "Sollen wir Kombinationen aus zwei Konzepten versuchen?"
- "Möchtest du Namen mit einem bestimmten Anfangsbuchstaben?"

Antworte nur mit dem Vorschlag, ohne Einleitung.`;

  const requestConfig = {
    model: 'gemini-3-flash-preview',
    contents: prompt,
    config: {
      temperature: 0.8,
      maxOutputTokens: 2048,
    }
  };

  const response = await genAI.models.generateContent(requestConfig);

  const text = response.text?.trim();
  const tokenUsage: TokenUsage = {
    promptTokens: response.usageMetadata?.promptTokenCount ?? 0,
    candidatesTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
    totalTokens: response.usageMetadata?.totalTokenCount ?? 0,
  };

  logRequest('generateDirection', requestConfig, {
    text,
    usageMetadata: response.usageMetadata
  });

  return {
    suggestion: text || null,
    tokenUsage
  };
}

export { genAI, logRequest };
