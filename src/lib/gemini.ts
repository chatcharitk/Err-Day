import { GoogleGenAI } from "@google/genai";

/**
 * Google Gemini access for the AI reply inbox. The key lives only in Vercel
 * (GEMINI_API_KEY). The Google project must be on the PAID tier: on the free
 * tier Google may use what we send — customers' chats — to improve its products.
 */
export const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-helium";

export function gemini(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return apiKey ? new GoogleGenAI({ apiKey, httpOptions: { timeout: 25_000, retryOptions: { attempts: 3, initialDelay: 0.5, maxDelay: 4 } } }) : null;
}
