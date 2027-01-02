import path from 'node:path';
import type { Page } from 'playwright-core';
import { hash, mkdir, save, round, type Options, type Timeline } from './common.ts';
import { record } from './record.ts';
import { composeMulticam, type MultiTrack } from './multicam.ts';
import { observeNative, type ObserverSpec } from './mobile/observe.ts';
import { screenSizes, type Direction } from './director-plan.ts';
import { protectPage, assertSurface, assertStart, assertFreshMarker, linkStatus } from './director-view.ts';
import { prepareProof, type GestureProof } from './gesture-proof.ts';

const options = {mode:'standard',aspect:'16:9',fps:60,sfx:true,'no-trim':true,'no-cards':true};

async function webReceiver(spec: Direction, r: Options, dir: string, ready: () => void, signal: AbortSignal) {
  const viewport = screenSizes[r.viewport as keyof typeof screenSizes];
  let screen: Page, source: Timeline, result: GestureProof, epochMs = 0, response = 0;
  const stop = () => { void screen?.context().close().catch(() => {}); };
  signal.addEventListener('abort',stop,{once:true});
  try {
    const board = {url:spec.url, directed:true, viewport, settleMs:1250, endHoldMs:1200,
      lang:spec.locale, steps:[{action:'wait', ms:0}]};
    await record(board, mkdir(dir), dir, options, {
      prepare: async p => { screen = p; signal.throwIfAborted(); await protectPage(p,spec); },
      start: async (start,tl) => { epochMs = start; source = tl; },
      afterStep: async () => {
        await assertSurface(screen,spec);
        const text = spec.plan.steps.at(-1).expect.text;
        await assertFreshMarker(screen, text);
        const check = await prepareProof(screen, {kind:'text',text,target:r.target});
        signal.throwIfAborted();
        ready();
        result = await check({x:0,y:0,w:1,h:1},40000);
        response = round((Date.now()-epochMs)/1000);
        source.events.push({step:0,type:'result',t:response,box:result.box,subject:'result',confidence:'high'});
      },
    });
    return {platform:'web' as const, dir, epochMs, response, box:result!.box};
  } finally { signal.removeEventListener('abort',stop); }
}

export function directorBoard(spec: Direction) {
  return {directed:true,url:spec.url,lang:spec.locale,viewport:spec.viewport,settleMs:1250,
    endHoldMs:1900,steps:[{action:'wait',ms:1400}, ...spec.plan.steps]};
}

// Every recording gets a new output tree. Never retry a gesture after an
// uncertain acknowledgement. In particular, one lost receiver cancels all.
export async function filmDirection(spec: Direction, out: string, dir: string, board: Options) {
  const file = path.join(out,'direction.json');
  const receipts: Options[] = [];
  const audit = (status: string, extra: Options={}) => save(file,{
    status, task:spec.task, taskId:spec.taskId, planHash:hash(JSON.stringify(spec.plan)),
    observedAt:spec.observation.observedAt,
    timing:board.steps.some((step:Options)=>step.spatial) ? 'retimed-spatial-drag' : 'real-time',
    ...extra, receipts,
  });
  save(path.join(out,'actions.json'),spec.plan);
  const abort = new AbortController();
  const signal = abort.signal;
  const cancel = () => abort.abort(Error('Recording cancelled. No action replayed.'));
  const timeout = setTimeout(cancel,240000);
  process.on('SIGINT',cancel);
  process.on('SIGTERM',cancel);
  let screen!: Page;
  let primarySource!: Timeline;
  let confirm!: (trigger: number) => void;
  const confirmed = new Promise<number>(resolve => { confirm = resolve; });
  const sync = spec.receivers.length > 0;
  const tracks = path.join(out,'tracks');
  const work: Promise<MultiTrack>[] = [];
  const stop = () => { void screen?.context().close().catch(() => {}); };
  signal.addEventListener('abort',stop,{once:true});
  const arm = (r: Options, i: number) => new Promise<void>((ready,reject) => {
    const dest = path.join(tracks,String(i+1));
    const capture = r.platform === 'web' ? webReceiver(spec,r,dest,ready,signal)
      : observeNative(r as ObserverSpec,dest,ready,signal,confirmed);
    work.push(capture);
    capture.catch(e => { reject(e); abort.abort(e); });
  });
  try {
    audit('preparing');
    // Build the test runner before starting shorter-lived observers.
    const receivers = [...spec.receivers].sort((a,b)=>Number(b.platform==='ios')-Number(a.platform==='ios'));
    for (const [i,r] of receivers.entries()) {
      signal.throwIfAborted();
      await arm(r,i);
    }
    signal.throwIfAborted();
    audit('recording');
    const primary = sync ? mkdir(path.join(tracks,'0')) : dir;
    const take = await record(board,primary,out,options,{
      start:async (_,tl) => { primarySource = tl; },
      prepare:async page => {
        screen = page;
        signal.throwIfAborted();
        await protectPage(page,spec);
      },
      beforeStep:async i => {
        signal.throwIfAborted();
        await assertSurface(screen,spec);
        const link = linkStatus(screen);
        if (link && (link.refused || (link.opened && link.opened === link.closed && !link.received)))
          throw Error('Live connection unavailable. Inspect the isolated service again.');
        if (i===1) {
          await assertStart(screen,spec);
          if (sync) await assertFreshMarker(screen,spec.plan.steps.at(-1).expect.text);
        }
      },
      afterStep:async (i,s,result) => {
        signal.throwIfAborted();
        if (s.expect && !result) throw Error('Missing outcome proof');
        if (result) receipts.push({step:i, action:s.action,...result});
        if (sync && result && i===board.steps.length-1) {
          const trigger = primarySource.events.findLast(e => e.step === i &&
            ['click','key','typing','drag'].includes(e.type));
          if (!trigger) throw Error('Missing final sender action');
          confirm(primarySource.calibration.epochMs + trigger.t * 1000);
        }
      },
      finish:async () => { await assertSurface(screen,spec); },
    });
    if (!receipts.length || receipts.at(-1)?.step !== board.steps.length-1)
      throw Error('The requested ending was not observed');
    const outputs = await Promise.all(work);
    signal.throwIfAborted();
    const inputs: MultiTrack[] = [{platform:'web',dir:primary,epochMs:take.tl.calibration.epochMs}, ...outputs];
    if (sync) audit('composing',{inputs});
    const product = sync ? await composeMulticam(inputs,dir,{...options,template:spec.template,locale:spec.locale}) : take;
    signal.throwIfAborted();
    audit('verified-actions',{captureId:product.tl.captureId, inputs, link:linkStatus(screen)});
    return product;
  } catch (e) {
    audit('failed',{retry:false,link:screen && linkStatus(screen)});
    throw signal.reason || e;
  } finally {
    abort.abort();
    clearTimeout(timeout);
    process.off('SIGINT',cancel);
    process.off('SIGTERM',cancel);
    await Promise.allSettled(work);
  }
}
