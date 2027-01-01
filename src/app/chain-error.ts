// An error of the chain or of a service in words, and told apart: somebody said no, or nobody said anything. People read a
// different sentence then, and a bot looks again later instead of counting a fault (five of those switch it off).
import { isNoAnswer, revertMeaning } from '../chain.ts';
import { NoConnectionError, isSilentService } from '../no-connection.ts';

/** The reason in an error of ethers or of a node, without what stands around it. */
export function shortError(error: unknown): string {
  const e = error as { shortMessage?: string; message?: string; info?: { error?: { message?: string } }; error?: { message?: string } };
  const text = e?.info?.error?.message ?? e?.error?.message ?? e?.shortMessage ?? e?.message ?? String(error);
  const meaning = revertMeaning(error);
  return meaning ? `${text} (${meaning})` : text;
}

/** Nobody answered: no node of the chain, or not the service that was asked. */
export const isSilence = (error: unknown): boolean => isNoAnswer(error) || isSilentService(error);

/** Hung on an error that is made from another one: a silence stays one, whatever the new sentence says (isSilentService). */
export const silence = (error: unknown): { cause?: NoConnectionError } =>
  isSilence(error) ? { cause: new NoConnectionError(error instanceof Error ? shortError(error) : String(error)) } : {};

/**
 * Text and options of a new error: `no`, where the chain or a contract said so. Where nobody answered, only that, and what
 * is open now ("ob der Vertrag die Überweisung annimmt").
 */
export function refusal(no: string, open: string, error: unknown): [message: string, options: { cause?: NoConnectionError }] {
  return isSilence(error) ? [`Die Chain antwortet gerade nicht, ${open}, weiß die App nicht: ${shortError(error)}`, silence(error)] : [`${no}: ${shortError(error)}`, {}];
}
