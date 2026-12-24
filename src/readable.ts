// What servers and the phone answer, in words. Inside the app the codes stay as they are (retries go by them): the texts
// are put into words where the user reads them, on the page, in the log and in notifications.

const inWords = (status: number): string => {
  if (!status) return 'keine Antwort';
  if (status === 429) return 'zu viele Anfragen, später noch einmal';
  if (status === 401 || status === 403) return `kein Zugang, Fehler ${status}`;
  if (status === 404) return 'nicht gefunden, Fehler 404';
  return status >= 500 ? `gerade gestört, Fehler ${status}` : `abgelehnt, Fehler ${status}`;
};

/** A text for the user without "HTTP 503" and the like. */
export function readable(text: string): string {
  if (!text.includes('HTTP ') && !text.includes('Java exception')) return text;
  return text
    .replace(/ antwortet mit HTTP (\d{1,3})\b/g, (_, code: string) => {
      const status = Number(code);
      if (!status) return ' antwortet nicht';
      if (status === 429) return ' begrenzt gerade die Anfragen';
      return status >= 500 ? ` ist gerade gestört (Fehler ${status})` : ` lehnt die Anfrage ab (Fehler ${status})`;
    })
    .replace(/(begrenzt die Anfragen|antwortet nicht) \(HTTP (\d{1,3}|–)\)/g, (_, what: string, code: string) => (code === '429' || !Number(code) ? what : `${what} (Fehler ${code})`))
    .replace(/\bHTTP (\d{1,3})\b/g, (_, code: string) => inWords(Number(code)))
    .replace(/\bHTTP ohne Antwort\b/g, 'keine Antwort')
    .replace(/Java exception was raised during method invocation/g, 'der Speicher des Handys antwortet nicht');
}
