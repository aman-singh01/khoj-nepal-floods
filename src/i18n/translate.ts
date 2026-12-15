import type { Locale } from "./locales";
import { en, type MessageKey } from "./messages/en";
import { ne } from "./messages/ne";

const DICTS: Record<Locale, Record<MessageKey, string>> = { en, ne };

export type TFunction = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Look up a message and fill {name} placeholders. Falls back to English, never to a bare key. */
export function makeT(locale: Locale): TFunction {
  const dict = DICTS[locale];
  return (key, vars) => {
    let s = dict[key] || en[key];
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  };
}

export function messagesFor(locale: Locale): Record<MessageKey, string> {
  return DICTS[locale];
}

import { SERVER_MESSAGE_KEYS } from "./server-messages";

/** Translate a known server sentence; unknown text is returned unchanged. */
export function translateServerMessage(t: TFunction, text: string | undefined): string | undefined {
  if (!text) return text;
  const key = SERVER_MESSAGE_KEYS[text];
  return key ? t(key) : text;
}
