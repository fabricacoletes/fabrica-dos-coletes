import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {runStorageProbe} from './storage-volume-probe.mjs';
assert.equal(process.env.CI,'true');assert.equal(process.env.GITHUB_ACTIONS,'true');
const root=await fs.mkdtemp(path.join(tmpdir(),'fdc-volume-ci-'));
const env={FDC_STORAGE_PROBE_ACTION:'auto',FDC_STORAGE_PROBE_ID:randomUUID(),RAILWAY_PROJECT_ID:'0eca9c65-548e-4363-85eb-4cb19edc7d7a',RAILWAY_ENVIRONMENT_ID:'aa8a3446-da13-45e0-9f38-886743a0308a',RAILWAY_SERVICE_ID:'fe3c4bb2-863d-4a5b-aedd-e8a3ad14d67c',RAILWAY_VOLUME_ID:'310dab56-d384-4e1d-8917-728014b580b0',RAILWAY_VOLUME_MOUNT_PATH:root,UPLOAD_DIR:root,RAILWAY_DEPLOYMENT_ID:'primeiro'};
try{
 assert.equal((await runStorageProbe({})).state,'DISABLED');
 await assert.rejects(runStorageProbe({...env,RAILWAY_PROJECT_ID:'outro'}),/não autorizado/);
 const first=await runStorageProbe(env);assert.equal(first.state,'CREATED');assert.equal(first.profileWithinVolume,true);
 const second=await runStorageProbe({...env,RAILWAY_DEPLOYMENT_ID:'segundo'});assert.equal(second.state,'VERIFIED');assert.equal(second.differentDeployment,true);assert.deepEqual(second.hashes,first.hashes);
 await assert.rejects(runStorageProbe({...env,UPLOADS_DIR:'/outro'}),/divergentes/);
 const fixture=path.join(root,'.fdc-storage-probe-'+env.FDC_STORAGE_PROBE_ID,'anexo.txt');await fs.writeFile(fixture,'corrompido');await assert.rejects(runStorageProbe(env),/Integridade/);
 await fs.writeFile(fixture,'FDC FIXTURE ISOLADA '+env.FDC_STORAGE_PROBE_ID+' anexo.txt\n');
 assert.equal((await runStorageProbe({...env,FDC_STORAGE_PROBE_ACTION:'cleanup'})).state,'CLEAN');
 assert.equal((await runStorageProbe({...env,FDC_STORAGE_PROBE_ACTION:'cleanup'})).remaining,0);
 console.log('STORAGE_VOLUME_PROBE_CI: 8 verificações aprovadas; não comprova volume Railway');
}finally{await fs.rm(root,{recursive:true,force:true});console.log('STORAGE_VOLUME_PROBE_CI_LIMPEZA: SUCCESS')}
