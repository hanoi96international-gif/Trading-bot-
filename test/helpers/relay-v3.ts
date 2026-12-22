// A recorded answer of Relay's /quote/v2 in the shape of /quote/v3. The app has no key of its own to record one, so the
// shape is the documented one: https://docs.relay.link/references/api/api_guides/migrating-to-quote-v3 (read
// 22.12.2026): flat steps, the request id on the quote, other fees (a cost has a negative dollar value), the gas apart.
/* eslint-disable @typescript-eslint/no-explicit-any */
export function asQuoteV3(v2: any): any {
  const { fees, steps, details, ...rest } = structuredClone(v2);
  const part = (fee?: any) => ({
    usd: Number(fee?.amountUsd) ? `-${fee.amountUsd}` : '0',
    amount: fee?.amount ?? '0',
    amountFormatted: fee?.amountFormatted ?? '0',
  });
  const gas = fees?.gas;
  return {
    ...rest,
    requestId: steps[0].requestId,
    steps: steps.flatMap(({ items, requestId: _, ...step }: any) => items.map((item: any) => ({ ...step, status: item.status, data: item.data, check: item.check }))),
    fees: {
      execution: part(fees?.relayerGas),
      swap: part(),
      platform: part(fees?.relayerService),
      app: part(fees?.app),
      sponsored: part(),
      currency: fees?.relayer?.currency,
    },
    ...(gas && gas.amount !== '0' ? { originGas: { currency: gas.currency, amount: gas.amount, amountFormatted: gas.amountFormatted, amountUsd: gas.amountUsd } } : {}),
    details,
  };
}
