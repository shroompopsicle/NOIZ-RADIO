import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrefetchJob,discardPrefetchJob,claimPrefetchJob} from '../src/prefetch.mjs';
const song={id:1,url:'song-a'};
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
test('claim a still-downloading prefetch without discarding or re-downloading it',async()=>{
 const gate=deferred();let cleanup=0,acquires=0;const asset={file:'a.m4a',cleanup:()=>{cleanup++;}};
 const job=createPrefetchJob(song,async()=>{acquires++;return gate.promise;});const claimed=claimPrefetchJob(job);gate.resolve(asset);
 assert.equal(await claimed,asset);assert.equal(acquires,1);assert.equal(cleanup,0);assert.equal(job.asset,null);
});
test('discard pending prefetch cleans eventual result exactly once',async()=>{
 const gate=deferred();let cleaned=0;const job=createPrefetchJob(song,()=>gate.promise);discardPrefetchJob(job);gate.resolve({cleanup:()=>{cleaned++;}});assert.equal(await job.promise,null);assert.equal(cleaned,1);
});
test('discard ready prefetch cleans once even if called twice',async()=>{
 let cleaned=0;const job=createPrefetchJob(song,async()=>({cleanup:()=>{cleaned++;}}));await job.promise;discardPrefetchJob(job);discardPrefetchJob(job);await Promise.resolve();assert.equal(cleaned,1);
});
test('skip aborts claimed pending job; metadata mutation cannot overwrite original queue entry',async()=>{
 const controller=new AbortController(),gate=deferred();let cleaned=0;const original={...song};const job=createPrefetchJob(original,async snapshot=>{snapshot.url='old-resolved-song';return gate.promise;});const result=claimPrefetchJob(job,controller.signal);controller.abort();gate.resolve({cleanup:()=>{cleaned++;}});assert.equal(await result,null);assert.equal(cleaned,1);assert.equal(original.url,song.url);
});
