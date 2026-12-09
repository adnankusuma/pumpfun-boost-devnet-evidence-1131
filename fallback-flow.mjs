// Cantina #1131 fallback devnet evidence flow.
// Own-pool init_boost leaves virtual=0 (boost is migration-allocated), so:
//  - Pool 94aK... is a live devnet pool whose boost was allocated at migration and
//    fully burned by the global boost_authority (29 burns, total = phantom).
//  - We buy, attempt a burn as a non-authority (rejection = who controls burns),
//    then sell all: payout priced on phantom-inflated effective reserves.
//  - Control: our own pool 7armX... (virtual=0, no boost): buy+sell, phantom=0.
import { Connection, PublicKey, Keypair, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import anchor from "@coral-xyz/anchor";
import fs from "fs";
const conn = new Connection("https://api.devnet.solana.com", "confirmed");
conn.confirmTransaction = async (sig, commitment="confirmed") => {
  const deadline = Date.now()+90_000;
  while (Date.now()<deadline){
    const r = await conn.getSignatureStatuses([sig],{searchTransactionHistory:true});
    const st=r.value[0];
    if(st){ if(st.err) return {value:{err:st.err}}; const cs=st.confirmationStatus; if(cs==="finalized"||(commitment==="confirmed"&&cs==="confirmed")) return {value:{err:null}}; }
    await new Promise(res=>setTimeout(res,1500));
  }
  throw new Error("confirm timeout "+sig);
};
const AMM=new PublicKey("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA");
const TOKEN=new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const TOKEN22=new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const ATA_PROG=new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const WSOL=new PublicKey("So11111111111111111111111111111111111111112");
const GC=new PublicKey("ADyA8hdefvWN2dbGGWFotbzWxrAvLW83WG6QCVXvJKqw");
const FEE_CONFIG=new PublicKey("5PHirr8joyTMp9JMm6nW7hNDVyEYdkzDqazxPD7RaTjx");
const BUYBACK_ATA=new PublicKey("GYH1Gae1wJytMSvMvw8JVcv7nuAbxi8i9erNVbERnzXd");
const PHANTOM_POOL=new PublicKey("94aK47TUGgmw5UoHTajNNydQs293UuV7yfPs4s9KNdDc");
const CONTROL_POOL=new PublicKey("7armXSk7SRTzpVRBLyx8u7eEvBuWTbX2LCNPSZsDTyzA");
const logLines=[]; const log=(s="")=>{const l=`[${new Date().toISOString()}] ${s}`;console.log(l);logLines.push(l);};
const evidence={started:new Date().toISOString(),steps:[]};
const step=(n,d)=>{evidence.steps.push({name:n,...d});log(`STEP ${n}: ${JSON.stringify(d)}`);};
const ata=(o,m,p=TOKEN)=>PublicKey.findProgramAddressSync([o.toBuffer(),p.toBuffer(),m.toBuffer()],ATA_PROG)[0];
const pda=(seeds,prog=AMM)=>PublicKey.findProgramAddressSync(seeds,prog)[0];
async function tb(a){try{return BigInt((await conn.getTokenAccountBalance(a)).value.amount);}catch{return 0n;}}
async function sb(pk){return BigInt(await conn.getBalance(pk));}
function decodePool(data){
  const pk=(o)=>new PublicKey(data.subarray(o,o+32)).toBase58();
  const virtual=data.readBigUInt64LE(245)+(data.readBigInt64LE(253)<<64n);
  return {index:data.readUInt16LE(9),creator:pk(11),baseMint:pk(43),quoteMint:pk(75),lpMint:pk(107),poolBase:pk(139),poolQuote:pk(171),lpSupply:data.readBigUInt64LE(203).toString(),coinCreator:pk(211),virtual:virtual.toString(),protocolFees:data.readBigUInt64LE(271).toString(),creatorFees:data.readBigUInt64LE(279).toString()};
}
async function readings(poolAddr,trader,baseProg){
  const info=await conn.getAccountInfo(poolAddr); const p=decodePool(info.data);
  const baseMint=new PublicKey(p.baseMint);
  const boostAuth=pda([Buffer.from("boost_vault"),poolAddr.toBuffer()]);
  const boostVault=ata(boostAuth,WSOL);
  const [pb,pq,bv,tbse,tq,ts]=await Promise.all([tb(new PublicKey(p.poolBase)),tb(new PublicKey(p.poolQuote)),tb(boostVault),tb(ata(trader.publicKey,baseMint,baseProg)),tb(ata(trader.publicKey,WSOL)),sb(trader.publicKey)]);
  const virtual=BigInt(p.virtual), fees=BigInt(p.protocolFees)+BigInt(p.creatorFees);
  const boostAcct=virtual+fees, backing=pq+bv, effective=pq+virtual, phantom=boostAcct-bv;
  return {pool:poolAddr.toBase58(),baseMint:p.baseMint,virtual:virtual.toString(),protocolFees:p.protocolFees,creatorFees:p.creatorFees,fees:fees.toString(),boostAccounted:boostAcct.toString(),poolBaseVault:pb.toString(),poolQuoteVault:pq.toString(),boostVault:bv.toString(),boostVaultAddr:boostVault.toBase58(),backing:backing.toString(),effective:effective.toString(),phantom:phantom.toString(),lpSupply:p.lpSupply,traderBase:tbse.toString(),traderWsol:tq.toString(),traderSol:ts.toString()};
}
const load=(n)=>Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(new URL(`./${n}`,import.meta.url)))));
const creator=load("devnet-keypair.json"), traderA=load("traderA.json"), traderB=load("traderB.json");
log(`creator=${creator.publicKey.toBase58()} traderA=${traderA.publicKey.toBase58()} traderB=${traderB.publicKey.toBase58()}`);
log(`creator balance: ${await sb(creator.publicKey)} lamports`);
const idl=JSON.parse(fs.readFileSync("./pump_amm.json"));
const provider=new anchor.AnchorProvider(conn,new anchor.Wallet(creator),{commitment:"confirmed"});
const program=new anchor.Program(idl,provider);
async function send(tx,signers,label,skip=false){
  tx.feePayer=signers[0].publicKey; tx.recentBlockhash=(await conn.getLatestBlockhash("confirmed")).blockhash; tx.sign(...signers);
  const sig=await conn.sendRawTransaction(tx.serialize(),{skipPreflight:skip});
  const conf=await conn.confirmTransaction(sig,"confirmed");
  log(`${label} sig=${sig} err=${JSON.stringify(conf.value.err)}`);
  return {sig,err:conf.value.err};
}
async function ensureAta(owner,mint,prog,payer){
  const a=ata(owner,mint,prog);
  if(!(await conn.getAccountInfo(a))){
    const tx=new Transaction().add(new TransactionInstruction({programId:ATA_PROG,keys:[
      {pubkey:payer.publicKey,isSigner:true,isWritable:true},{pubkey:a,isSigner:false,isWritable:true},
      {pubkey:owner,isSigner:false,isWritable:false},{pubkey:mint,isSigner:false,isWritable:false},
      {pubkey:SystemProgram.programId,isSigner:false,isWritable:false},{pubkey:prog,isSigner:false,isWritable:false}],data:Buffer.from([0])}));
    await send(tx,[payer],`create ATA ${a.toBase58().slice(0,6)}`);
  }
  return a;
}
async function wrapIfNeeded(kp,target){
  const cur=await tb(ata(kp.publicKey,WSOL));
  if(cur>=BigInt(target)){log(`wrap skip ${kp.publicKey.toBase58().slice(0,6)} wsol=${cur}`);return;}
  const a=await ensureAta(kp.publicKey,WSOL,TOKEN,kp);
  const tx=new Transaction().add(SystemProgram.transfer({fromPubkey:kp.publicKey,toPubkey:a,lamports:target-Number(cur)}),
    new TransactionInstruction({programId:TOKEN,keys:[{pubkey:a,isSigner:false,isWritable:true}],data:Buffer.from([17])}));
  await send(tx,[kp],`wrap to ${target}`);
}
function uva(user){return pda([Buffer.from("user_volume_accumulator"),user.toBuffer()]);}
async function tradeAccounts(pool,trader,baseProg){
  const p=decodePool((await conn.getAccountInfo(pool)).data);
  const baseMint=new PublicKey(p.baseMint);
  await ensureAta(trader.publicKey,baseMint,baseProg,trader);
  await ensureAta(trader.publicKey,WSOL,TOKEN,trader);
  return {pool,user:trader.publicKey,globalConfig:GC,baseMint,quoteMint:WSOL,
    userBaseTokenAccount:ata(trader.publicKey,baseMint,baseProg),userQuoteTokenAccount:ata(trader.publicKey,WSOL),
    poolBaseTokenAccount:new PublicKey(p.poolBase),poolQuoteTokenAccount:new PublicKey(p.poolQuote),
    baseTokenProgram:baseProg,quoteTokenProgram:TOKEN,systemProgram:SystemProgram.programId,
    userVolumeAccumulator:uva(trader.publicKey),feeConfig:FEE_CONFIG,buybackFeeRecipient:BUYBACK_ATA,
    eventAuthority:pda([Buffer.from("__event_authority")]),program:AMM};
}
async function buyV2(pool,trader,baseProg,quoteIn){
  const accs=await tradeAccounts(pool,trader,baseProg);
  const ix=await program.methods.buyExactQuoteInV2(new anchor.BN(quoteIn),new anchor.BN(1)).accounts(accs).instruction();
  const {sig,err}=await send(new Transaction().add(ix),[trader],`buyExactQuoteInV2 pool=${pool.toBase58().slice(0,6)} quoteIn=${quoteIn}`);
  if(err) throw new Error("buy failed "+sig);
  return sig;
}
async function sellV2(pool,trader,baseProg){
  const accs=await tradeAccounts(pool,trader,baseProg);
  const bal=await tb(accs.userBaseTokenAccount);
  const ix=await program.methods.sellV2(new anchor.BN(bal.toString()),new anchor.BN(0)).accounts(accs).instruction();
  const {sig,err}=await send(new Transaction().add(ix),[trader],`sellV2 pool=${pool.toBase58().slice(0,6)} baseIn=${bal}`);
  if(err) throw new Error("sell failed "+sig);
  return {sig,baseIn:bal.toString()};
}
function skimMath(rPreSell,baseIn,payout){
  const baseInB=BigInt(baseIn), bVault=BigInt(rPreSell.poolBaseVault);
  const effA=BigInt(rPreSell.effective);
  const effF=BigInt(rPreSell.poolQuoteVault)+(BigInt(rPreSell.boostVault)-BigInt(rPreSell.fees));
  const grossA=baseInB*effA/(bVault+baseInB);
  const grossF=baseInB*effF/(bVault+baseInB);
  const fairNet=grossA===0n?0n:BigInt(payout)*grossF/grossA;
  return {effectiveActual:effA.toString(),effectiveFair:effF.toString(),grossActual:grossA.toString(),grossFair:grossF.toString(),grossSkim:(grossA-grossF).toString(),payout:payout.toString(),fairNetPayout:fairNet.toString(),netSkim:(BigInt(payout)-fairNet).toString()};
}
// ---- burn history summary (reconstructed earlier, burns-94aK.json) ----
const burns=JSON.parse(fs.readFileSync(new URL("./burns-94aK.json",import.meta.url)));
log(`BURN HISTORY pool=${burns.pool}: ${burns.burns.length} authorized burns by 33MxwC33Eqgmon152hBcpEYuXUmf2kaK1P74wVz3ry8k, total quote_amount_in=${burns.total}`);
step("burn_history",{count:burns.burns.length,total:burns.total,first:burns.burns[0].sig,last:burns.burns[burns.burns.length-1].sig});
// ---- phantom pool flow ----
const pInfo=decodePool((await conn.getAccountInfo(PHANTOM_POOL)).data);
const baseMintInfo=await conn.getAccountInfo(new PublicKey(pInfo.baseMint));
const baseProgP=baseMintInfo.owner.equals(TOKEN22)?TOKEN22:TOKEN;
log(`phantom pool baseMint=${pInfo.baseMint} baseProg=${baseProgP.toBase58()}`);
await wrapIfNeeded(traderA,120_000_000);
const r0=await readings(PHANTOM_POOL,traderA,baseProgP); log(`R0 phantom pool: ${JSON.stringify(r0)}`); step("readings_R0",r0);
const buySig=await buyV2(PHANTOM_POOL,traderA,baseProgP,50_000_000);
const r1=await readings(PHANTOM_POOL,traderA,baseProgP); log(`R1 post-buy: ${JSON.stringify(r1)}`); step("buy",{sig:buySig,quoteIn:"50000000",readings:r1});
// burn attempt as non-authority
const boostAuth=pda([Buffer.from("boost_vault"),PHANTOM_POOL.toBuffer()]);
await ensureAta(boostAuth,WSOL,TOKEN,traderA);
let burnAttempt=null;
{
  const ix=await program.methods.boostBuyAndBurn(new anchor.BN(1),new anchor.BN(0)).accounts({
    pool:PHANTOM_POOL,authority:traderA.publicKey,globalConfig:GC,baseMint:new PublicKey(pInfo.baseMint),quoteMint:WSOL,
    poolBaseTokenAccount:new PublicKey(pInfo.poolBase),poolQuoteTokenAccount:new PublicKey(pInfo.poolQuote),
    boostVaultAuthority:boostAuth,boostVault:ata(boostAuth,WSOL),baseTokenProgram:baseProgP,quoteTokenProgram:TOKEN,
  }).instruction();
  const tx=new Transaction().add(ix); tx.feePayer=traderA.publicKey; tx.recentBlockhash=(await conn.getLatestBlockhash("confirmed")).blockhash;
  const sim=await conn.simulateTransaction(tx,[traderA]);
  log(`burn attempt simulation err=${JSON.stringify(sim.value.err)} logs=${(sim.value.logs??[]).join(" | ")}`);
  const sent=await send(tx,[traderA],"boost_buy_and_burn attempt by non-authority",true);
  burnAttempt={sig:sent.sig,err:JSON.stringify(sent.err),simErr:JSON.stringify(sim.value.err),simLogs:(sim.value.logs??[]).slice(-6)};
}
step("burn_attempt_non_authority",burnAttempt);
const r2pre=await readings(PHANTOM_POOL,traderA,baseProgP);
const sellRes=await sellV2(PHANTOM_POOL,traderA,baseProgP);
const r2=await readings(PHANTOM_POOL,traderA,baseProgP); log(`R2 post-sell: ${JSON.stringify(r2)}`);
const payout=BigInt(r2.traderWsol)-BigInt(r2pre.traderWsol);
const math=skimMath(r2pre,sellRes.baseIn,payout);
log(`VERDICT phantom pool: payout=${payout} grossActual=${math.grossActual} grossFair=${math.grossFair} grossSkim=${math.grossSkim} netSkim=${math.netSkim} phantom=${r2pre.phantom}`);
step("sell",{...sellRes,readings:r2,math});
// ---- control pool flow ----
const cInfo=decodePool((await conn.getAccountInfo(CONTROL_POOL)).data);
const cMintInfo=await conn.getAccountInfo(new PublicKey(cInfo.baseMint));
const baseProgC=cMintInfo.owner.equals(TOKEN22)?TOKEN22:TOKEN;
await wrapIfNeeded(traderB,120_000_000);
const c0=await readings(CONTROL_POOL,traderB,baseProgC); log(`C0 control pool: ${JSON.stringify(c0)}`); step("control_readings_C0",c0);
const cBuy=await buyV2(CONTROL_POOL,traderB,baseProgC,50_000_000);
const c1=await readings(CONTROL_POOL,traderB,baseProgC); log(`C1 control post-buy: ${JSON.stringify(c1)}`); step("control_buy",{sig:cBuy,quoteIn:"50000000",readings:c1});
const cSell=await sellV2(CONTROL_POOL,traderB,baseProgC);
const c2=await readings(CONTROL_POOL,traderB,baseProgC); log(`C2 control post-sell: ${JSON.stringify(c2)}`);
const cPayout=BigInt(c2.traderWsol)-BigInt(c1.traderWsol);
const cMath=skimMath(c1,cSell.baseIn,cPayout);
log(`VERDICT control pool: payout=${cPayout} grossActual=${cMath.grossActual} grossFair=${cMath.grossFair} grossSkim=${cMath.grossSkim} phantom=${c1.phantom}`);
step("control_sell",{...cSell,readings:c2,math:cMath});
log("DONE fallback flow");
fs.writeFileSync(new URL("./evidence-fallback.json",import.meta.url),JSON.stringify(evidence,null,2));
fs.writeFileSync(new URL("./flow-log-fallback.txt",import.meta.url),logLines.join("\n"));
