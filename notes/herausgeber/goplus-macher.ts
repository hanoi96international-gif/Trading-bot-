// who made a token, as GoPlus says. args: chain:address …
const byChain = new Map<string, string[]>();
for (const arg of process.argv.slice(2)) { const [c, a] = arg.toLowerCase().split(':') as [string, string]; byChain.set(c, [...(byChain.get(c) ?? []), a]); }
for (const [chain, list] of byChain) for (const address of list) {
  const answer = await fetch(`https://api.gopluslabs.io/api/v1/token_security/${chain}?contract_addresses=${address}`, { signal: AbortSignal.timeout(20_000) }).then((r) => r.json()).catch((e) => ({ message: String(e) }));
  const t = answer.result?.[address];
  console.log(chain, address, t ? `${t.token_symbol} „${t.token_name}“ Ersteller ${t.creator_address} Besitzer ${t.owner_address} trust ${t.trust_list ?? '-'} rwa ${t.is_rwa ?? '-'} ${Object.keys(t).filter((k) => /rwa|fake|stock/.test(k)).map((k) => `${k}=${JSON.stringify(t[k]).slice(0, 80)}`).join(' ')}` : JSON.stringify(answer).slice(0, 160));
}
