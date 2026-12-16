const DB_NAME = 'engine-dept-interview-phase1';
const DB_VERSION = 1;
const ITERATIONS = 650000;
const encoder = new TextEncoder();
function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open(DB_NAME,DB_VERSION);r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains('meta'))db.createObjectStore('meta');if(!db.objectStoreNames.contains('sealed'))db.createObjectStore('sealed',{keyPath:'id'});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function tx(db,store,mode,fn){return new Promise((resolve,reject)=>{const t=db.transaction(store,mode),s=t.objectStore(store);let result;try{result=fn(s);}catch(e){reject(e);return;}t.oncomplete=()=>resolve(result);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||new Error('Transaction aborted'));});}
// Chunked conversion avoids argument-stack overflow on large encrypted guidance payloads.
function b64(buffer){const bytes=new Uint8Array(buffer);let binary='';const chunkSize=0x8000;for(let offset=0;offset<bytes.length;offset+=chunkSize){binary+=String.fromCharCode.apply(null,bytes.subarray(offset,Math.min(offset+chunkSize,bytes.length)));}return btoa(binary);}
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function derive(pass,salt){const key=await crypto.subtle.importKey('raw',encoder.encode(pass),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:ITERATIONS,hash:'SHA-256'},key,{name:'AES-GCM',length:256},true,['encrypt','decrypt']);}
async function readMeta(id){const db=await openDB();const value=await new Promise((res,rej)=>{const r=db.transaction('meta').objectStore('meta').get(id);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});db.close();return value;}
async function writeMeta(id,value){const db=await openDB();await tx(db,'meta','readwrite',s=>s.put(value,id));db.close();}
async function exportKey(key){return b64(await crypto.subtle.exportKey('raw',key));}
async function importKey(raw){return crypto.subtle.importKey('raw',unb64(raw),{name:'AES-GCM'},true,['encrypt','decrypt']);}
export async function unlockDevelopmentVault(){const raw=await readMeta('development-key');if(raw)return importKey(raw);const legacy=await readMeta('vault');if(legacy){const e=new Error(legacy.mode==='production-wrapped-key'?'PRODUCTION_VAULT_REQUIRES_PASSPHRASE':'LEGACY_VAULT_REQUIRES_PASSPHRASE');e.code=legacy.mode==='production-wrapped-key'?'PRODUCTION_VAULT_REQUIRES_PASSPHRASE':'LEGACY_VAULT_REQUIRES_PASSPHRASE';throw e;}const k=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);await writeMeta('development-key',await exportKey(k));await writeMeta('vault',{mode:'development-no-passphrase',createdAt:new Date().toISOString()});return k;}
export async function migrateLegacyVaultToDevelopment(pass){const k=await unlockVault(pass);await writeMeta('development-key',await exportKey(k));return k;}
export async function developmentVaultAvailable(){return !!(await readMeta('development-key'));}
export async function vaultExists(){return !!(await readMeta('vault'))||!!(await readMeta('development-key'));}
export async function createVault(pass){if(pass.length<8)throw new Error('Passphrase must contain at least 8 characters.');if(await vaultExists())throw new Error('Vault already exists.');const salt=crypto.getRandomValues(new Uint8Array(16));const key=await derive(pass,salt);const verifier=crypto.getRandomValues(new Uint8Array(32));const iv=crypto.getRandomValues(new Uint8Array(12));const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,verifier);const db=await openDB();await tx(db,'meta','readwrite',s=>s.put({salt:b64(salt),iv:b64(iv),verifier:b64(cipher),iterations:ITERATIONS},'vault'));db.close();return key;}
export async function unlockVault(pass){const db=await openDB();const meta=await new Promise((res,rej)=>{const r=db.transaction('meta').objectStore('meta').get('vault');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});db.close();if(!meta)throw new Error('No vault exists.');if(meta.mode==='production-wrapped-key'){if(meta.iterations!==ITERATIONS)throw new Error('Unsupported Production Vault KDF parameters.');const kek=await derive(pass,unb64(meta.salt));try{const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(meta.iv),additionalData:encoder.encode('ER-INTERVIEW-PRODUCTION-VAULT|1')},kek,unb64(meta.wrappedKey));return importKey(b64(raw));}catch{throw new Error('Incorrect passphrase or damaged Production Vault.');}}const key=await derive(pass,unb64(meta.salt));try{await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(meta.iv)},key,unb64(meta.verifier));return key;}catch{throw new Error('Incorrect passphrase or damaged vault.');}}
export async function sealObject(key,id,module,payload){const iv=crypto.getRandomValues(new Uint8Array(12));const aad=encoder.encode(`${id}|${module}|1`);const data=encoder.encode(JSON.stringify(payload));const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,data);const db=await openDB();await tx(db,'sealed','readwrite',s=>s.put({id,module,schemaVersion:1,iv:b64(iv),cipher:b64(cipher),updatedAt:new Date().toISOString()}));db.close();}
export async function openObject(key,id){const db=await openDB();const rec=await new Promise((res,rej)=>{const r=db.transaction('sealed').objectStore('sealed').get(id);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});db.close();if(!rec)return null;const aad=encoder.encode(`${rec.id}|${rec.module}|${rec.schemaVersion}`);const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(rec.iv),additionalData:aad},key,unb64(rec.cipher));return JSON.parse(new TextDecoder().decode(plain));}
export async function countRecords(){const db=await openDB();const n=await new Promise((res,rej)=>{const r=db.transaction('sealed').objectStore('sealed').count();r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});db.close();return n;}
export async function listSealedIds(){const db=await openDB();const ids=await new Promise((res,rej)=>{const r=db.transaction('sealed').objectStore('sealed').getAllKeys();r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});db.close();return ids;}
/**
 * Read-only detection and metadata listing for the legacy Engine Department Vault.
 * Call databaseExists() before any other legacy read so the adapter never creates
 * an empty legacy database merely to check whether one exists.
 */
export async function legacyVaultDatabaseExists() {
  if (typeof indexedDB.databases !== 'function') return null;
  const databases = await indexedDB.databases();
  return databases.some(item => item.name === DB_NAME);
}
export async function listSealedRecordMetadata() {
  const db = await openDB();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('sealed', 'readonly').objectStore('sealed').getAll();
      request.onsuccess = () => resolve(request.result.map(record => Object.freeze({
        id: record.id,
        module: record.module,
        schemaVersion: record.schemaVersion,
        updatedAt: record.updatedAt
      })));
      request.onerror = () => reject(request.error || new Error('Could not read legacy encrypted-record metadata.'));
    });
  } finally {
    db.close();
  }
}

export async function deleteSealed(key,id){const db=await openDB();await tx(db,'sealed','readwrite',s=>s.delete(id));db.close();}


// Production Vault wraps the existing random master key; sealed records are not rewritten.
async function wrapMasterKey(masterKey, passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < 12) throw new Error('Production passphrase must contain at least 12 characters.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const kek = await derive(passphrase, salt);
  const raw = await crypto.subtle.exportKey('raw', masterKey);
  const wrappedKey = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode('ER-INTERVIEW-PRODUCTION-VAULT|1') },
    kek,
    raw
  );
  return { mode: 'production-wrapped-key', version: 1, kdf: 'PBKDF2-HMAC-SHA-256', iterations: ITERATIONS,
    salt: b64(salt), iv: b64(iv), wrappedKey: b64(wrappedKey), updatedAt: new Date().toISOString() };
}
async function verifyAllSealed(masterKey, records) {
  const ids = new Set();
  for (const rec of records) {
    if (!rec || typeof rec.id !== 'string' || !rec.id || ids.has(rec.id) ||
        !['CE', 'EOW'].includes(rec.module) || rec.schemaVersion !== 1) {
      throw new Error('Vault contains a malformed or duplicate encrypted record.');
    }
    ids.add(rec.id);
    const aad = encoder.encode(`${rec.id}|${rec.module}|${rec.schemaVersion}`);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(rec.iv), additionalData: aad }, masterKey, unb64(rec.cipher));
    JSON.parse(new TextDecoder().decode(plain));
  }
  return ids.size;
}
export async function migrateDevelopmentVaultToProduction(passphrase) {
  const raw = await readMeta('development-key');
  if (!raw) throw new Error('Development Vault key not found; no migration was performed.');
  const masterKey = await importKey(raw);
  const records = await readAllSealed();
  const verifiedCount = await verifyAllSealed(masterKey, records);
  const wrapped = await wrapMasterKey(masterKey, passphrase);
  const db = await openDB();
  try {
    await new Promise((resolve, reject) => {
      const t = db.transaction('meta', 'readwrite');
      const store = t.objectStore('meta');
      store.put(wrapped, 'vault');
      store.delete('development-key');
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error || new Error('Production migration transaction failed.'));
      t.onabort = () => reject(t.error || new Error('Production migration transaction aborted.'));
    });
  } finally {
    db.close();
  }
  return { recordCount: verifiedCount };
}
async function readAllSealed() {
  const db = await openDB();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('sealed', 'readonly').objectStore('sealed').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not read encrypted records.'));
    });
  } finally {
    db.close();
  }
}
export async function restoreVaultSnapshot(backup, newPassphrase) {
  if (!backup || !backup.masterKey || !Array.isArray(backup.records)) {
    throw new Error('A verified backup object is required.');
  }
  const wrapped = await wrapMasterKey(backup.masterKey, newPassphrase);
  const count = await verifyAllSealed(backup.masterKey, backup.records);
  if (count !== backup.recordCount) throw new Error('Backup record count validation failed.');

  const db = await openDB();
  try {
    await new Promise((resolve, reject) => {
      const t = db.transaction(['meta', 'sealed'], 'readwrite');
      const meta = t.objectStore('meta');
      const sealed = t.objectStore('sealed');
      let metaCount;
      let sealedCount;
      let writesStarted = false;
      let failure = null;

      const abort = error => {
        if (failure) return;
        failure = error;
        try { t.abort(); } catch { reject(error); }
      };
      const maybeWrite = () => {
        if (metaCount === undefined || sealedCount === undefined || writesStarted || failure) return;
        if (metaCount !== 0 || sealedCount !== 0) {
          abort(new Error('Restore target is not empty. No data was changed.'));
          return;
        }
        writesStarted = true;
        meta.put(wrapped, 'vault');
        for (const record of backup.records) sealed.add(record);
      };

      const metaRequest = meta.count();
      const sealedRequest = sealed.count();
      metaRequest.onsuccess = () => { metaCount = metaRequest.result; maybeWrite(); };
      sealedRequest.onsuccess = () => { sealedCount = sealedRequest.result; maybeWrite(); };
      metaRequest.onerror = () => abort(metaRequest.error || new Error('Could not inspect Vault metadata.'));
      sealedRequest.onerror = () => abort(sealedRequest.error || new Error('Could not inspect encrypted records.'));
      t.oncomplete = () => resolve();
      t.onerror = () => reject(failure || t.error || new Error('Restore transaction failed.'));
      t.onabort = () => reject(failure || t.error || new Error('Restore transaction aborted.'));
    });
  } finally {
    db.close();
  }
  return { recordCount: count };
}
export async function vaultMode() {
  const meta = await readMeta('vault');
  if (meta?.mode === 'production-wrapped-key') return 'production';
  if (meta?.mode === 'development-no-passphrase' || await readMeta('development-key')) return 'development';
  if (meta) return 'legacy';
  return 'empty';
}
