// What servers and the phone answer, in words. Inside the app the codes stay as they are (retries go by them): the texts
// are put into words where the user reads them, on the page, in the log and in notifications.

const inWords = (status: number): string => {
  if (!status) return 'keine Antwort';
  if (status === 429) return 'zu viele Anfragen, später noch einmal';
  if (status === 401 || status === 403) return `kein Zugang, Fehler ${status}`;
  if (status === 404) return 'nicht gefunden, Fehler 404';
  // (the server said yes, and what came with it was cut or empty)
  if (status >= 200 && status < 300) return 'unlesbare Antwort';
  return status >= 500 ? `gerade gestört, Fehler ${status}` : `abgelehnt, Fehler ${status}`;
};

/**
 * One line of a question to the user, with a text of somebody else in it (the name of a token, a message). Without line
 * breaks and characters nobody sees: a token could call itself "X⏎Du bekommst: 5 ETH", or turn the reading direction.
 */
export function plainLine(text: string): string {
  return text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cs}]/gu, ' ');
}

/** The name a token gives itself: short, on one line. */
export function tokenName(text: string): string {
  const name = plainLine(text).replace(/\s+/g, ' ').trim();
  return name.length > 24 ? `${name.slice(0, 24)}…` : name || 'ohne Namen';
}

/** What a service said, with its name before it unless it names itself ("KyberSwap: KyberSwap ist gerade gestört"). */
export function reasonOf(name: string, reason: string): string {
  return reason.startsWith(name) && !/^[\p{L}\d]/u.test(reason.slice(name.length)) ? reason : `${name}: ${reason}`;
}

/** What the browser engines say when code stumbles over an answer (Chromium, and Safari on the iPhone). */
const ENGINE =
  /(?:(?:Type|Syntax|Range|Reference)Error: )?(?:Cannot (?:read|set) propert(?:y|ies) (?:of|'[^']*' of) (?:null|undefined)(?: \([^)]*\))?|(?:null|undefined) is not an object(?: \([^)]*\))?|[\w.$]+ is not (?:a function|iterable|a constructor|defined)|Unexpected (?:token|end of|identifier|string|number)[^.]*?(?:JSON(?: input| at position \d+)?)|JSON Parse error: [^.]*|Cannot (?:convert|destructure|mix)[^.]*|Invalid array length)/g;

/** Short forms that keep their full stop before a bracket: "(usw.).", "(z. B.).", "(am 30.12.).". */
const SHORT_FORM = /(?:^|[^\p{L}])(?:usw|etc|bzw|Nr|Mio|Mrd|Tsd|Std|Min|Sek|Jh|ca|inkl|exkl|evtl|ggf|mind|max|\p{L}|\d+)$/u;

/** A text for the user without "HTTP 503" and the like. */
export function readable(text: string): string {
  // An error is a sentence of its own, and it often stands in brackets within another one: "(… nicht lesbar.). Die App …".
  return worded(text).replace(/\.\)(?=[.:,;])/g, (stop, at: number, whole: string) => (SHORT_FORM.test(whole.slice(0, at)) ? stop : ')'));
}

function worded(text: string): string {
  // (what ethers hangs on its messages: " (request=null, info={ … }, code=SERVER_ERROR, version=6.17.0)")
  text = text.replace(/ \([a-zA-Z]+=[^]*?\bversion=\d+\.\d+\.\d+\)/g, '');
  // (a mistake of the app over an answer it did not expect: the words of the engine help nobody)
  text = text.replace(ENGINE, 'die Antwort war unvollständig');
  if (!/HTTP |Java exception|Load failed|ailed to fetch|fetch failed|NetworkError/.test(text)) return text;
  return text
    // (what the browser engines say for "no connection")
    .replace(/ \((?:TypeError: )?(?:Load failed|Failed to fetch|fetch failed|NetworkError[^()]*)\)/g, '')
    .replace(/\b(?:TypeError: )?(?:Load failed|Failed to fetch|fetch failed)\b/g, 'keine Verbindung')
    .replace(/ antwortet mit HTTP (\d{1,3})\b/g, (_, code: string) => {
      const status = Number(code);
      if (!status) return ' antwortet nicht';
      if (status === 429) return ' begrenzt gerade die Anfragen';
      if (status >= 200 && status < 300) return ' antwortet unlesbar';
      return status >= 500 ? ` ist gerade gestört (Fehler ${status})` : ` lehnt die Anfrage ab (Fehler ${status})`;
    })
    .replace(/(begrenzt die Anfragen|antwortet nicht) \(HTTP (\d{1,3}|–)\)/g, (_, what: string, code: string) => (code === '429' || !Number(code) ? what : `${what} (Fehler ${code})`))
    .replace(/\bHTTP (\d{1,3})\b/g, (_, code: string) => inWords(Number(code)))
    .replace(/\bHTTP ohne Antwort\b/g, 'keine Antwort')
    .replace(/Java exception was raised during method invocation/g, 'der Speicher des Handys antwortet nicht');
}
