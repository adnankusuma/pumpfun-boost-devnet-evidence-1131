import { Connection, PublicKey } from "@solana/web3.js";
const conn = new Connection("https://api.devnet.solana.com", "confirmed");
const AMMS="pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
const BURN="105,68,6,175,0,7,35,162";
const pool=new PublicKey("94aK47TUGgmw5UoHTajNNydQs293UuV7yfPs4s9KNdDc");
const sigs=await conn.getSignaturesForAddress(pool,{limit:100});
let burns=[], total=0n;
for(const s of [...sigs].reverse()){
  const tx=await conn.getTransaction(s.signature,{maxSupportedTransactionVersion:0});
  if(!tx) continue;
  const keys=tx.transaction.message.staticAccountKeys.map(k=>k.toBase58());
  const loaded=[...(tx.meta?.loadedAddresses?.writable??[]),...(tx.meta?.loadedAddresses?.readonly??[])].map(k=>k.toBase58());
  const allKeys=[...keys,...loaded];
  const allIx=[...tx.transaction.message.compiledInstructions];
  for(const inner of (tx.meta?.innerInstructions??[])) allIx.push(...inner.instructions);
  for(const ix of allIx){
    if(allKeys[ix.programIdIndex]!==AMMS) continue;
    const data=Buffer.from(ix.data,"base64");
    if([...data.subarray(0,8)].join(",")!==BURN) continue;
    const amt=data.readBigUInt64LE(8), minBase=data.readBigUInt64LE(16);
    // token balance deltas
    const pre=new Map(), post=new Map();
    for(const b of tx.meta.preTokenBalances??[]) pre.set(b.accountIndex, b.uiTokenAmount.amount);
    for(const b of tx.meta.postTokenBalances??[]) post.set(b.accountIndex, b.uiTokenAmount.amount);
    const deltas={};
    for(const [i,v] of post){ const p=pre.get(i)??"0"; const d=BigInt(v)-BigInt(p); if(d!==0n) deltas[allKeys[i]]=d.toString(); }
    burns.push({sig:s.signature, slot:s.slot, signer:keys[0], amount:amt.toString(), minBase:minBase.toString(), deltas});
    total+=amt;
    console.log(s.signature, "amt", amt.toString(), "deltas", JSON.stringify(deltas));
  }
}
console.log("burns:",burns.length,"total quote_amount_in:",total.toString());
import fs from "fs"; fs.writeFileSync("burns-94aK.json", JSON.stringify({pool:pool.toBase58(),burns,total:total.toString()},null,2));
