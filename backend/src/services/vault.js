import { Worker } from "node:worker_threads";
import sodium from "libsodium-wrappers-sumo";
import { Vault } from "../models/index.js";

// Сейф паролів учнів, перенесений з geo_CO_46.
//  - Під час створення генерується пара ключів X25519.
//  - Відкритий ключ лежить у базі відкрито: ним шифруються паролі під час реєстрації,
//    входу й зміни пароля (sealed box) без участі вчителя.
//  - Секретний ключ зашифровано ключем, виведеним з майстер-фрази (Argon2id).
//    Фраза ніде не зберігається, тож навіть з повною копією бази й .env паролі не прочитати.

export const MIN_PHRASE = 10;
const B64 = () => sodium.base64_variants.ORIGINAL;
const toB64 = (bytes) => sodium.to_base64(bytes, B64());
const fromB64 = (text) => sodium.from_base64(text, B64());

let cache; // undefined — ще не читали; null — сейфа немає
const ready = sodium.ready;

export async function getVault() {
  if (cache === undefined) cache = (await Vault.findById("main").lean()) || null;
  return cache;
}
export const vaultConfigured = async () => Boolean(await getVault());
export const resetVaultCache = () => { cache = undefined; };

function deriveKey(phrase, salt, opslimit, memlimit) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./kdf-worker.js", import.meta.url), { workerData: { phrase, salt, opslimit, memlimit } });
    worker.once("message", (key) => resolve(new Uint8Array(key)));
    worker.once("error", reject);
    worker.once("exit", (code) => code && reject(new Error(`Argon2id: потік завершився з кодом ${code}`)));
  });
}

async function storeKeys(phrase, publicKey, secretKey) {
  await ready;
  const opslimit = sodium.crypto_pwhash_OPSLIMIT_MODERATE;
  const memlimit = sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE;
  const salt = toB64(sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES));
  const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);
  const key = await deriveKey(phrase, salt, opslimit, memlimit);
  const encSecretKey = sodium.crypto_secretbox_easy(secretKey, nonce, key);
  sodium.memzero(key);
  await Vault.findByIdAndUpdate("main", {
    publicKey: toB64(publicKey), encSecretKey: toB64(encSecretKey), salt, nonce: toB64(nonce), opslimit, memlimit
  }, { upsert: true, setDefaultsOnInsert: true });
  resetVaultCache();
}

export async function createVault(phrase) {
  await ready;
  const { publicKey, privateKey } = sodium.crypto_box_keypair();
  await storeKeys(phrase, publicKey, privateKey);
  sodium.memzero(privateKey);
}

// Пара ключів для розшифрування або null, якщо фраза невірна.
export async function unlockVault(phrase) {
  await ready;
  const vault = await getVault();
  if (!vault) return null;
  const key = await deriveKey(phrase, vault.salt, vault.opslimit, vault.memlimit);
  let secretKey;
  try {
    secretKey = sodium.crypto_secretbox_open_easy(fromB64(vault.encSecretKey), fromB64(vault.nonce), key);
  } catch {
    return null;
  } finally {
    sodium.memzero(key);
  }
  return { publicKey: fromB64(vault.publicKey), privateKey: secretKey };
}

export async function changePhrase(oldPhrase, newPhrase) {
  const keys = await unlockVault(oldPhrase);
  if (!keys) return false;
  await storeKeys(newPhrase, keys.publicKey, keys.privateKey);
  forgetKeys(keys);
  return true;
}

export async function deleteVault() {
  await Vault.deleteOne({ _id: "main" });
  resetVaultCache();
}

export function forgetKeys(keys) {
  if (keys?.privateKey) sodium.memzero(keys.privateKey);
}

export async function sealPassword(plain) {
  await ready;
  const vault = await getVault();
  if (!vault) return null;
  return toB64(sodium.crypto_box_seal(String(plain), fromB64(vault.publicKey)));
}

export function openPassword(sealed, keys) {
  if (!sealed) return null;
  try {
    return sodium.to_string(sodium.crypto_box_seal_open(fromB64(sealed), keys.publicKey, keys.privateKey));
  } catch {
    return null;
  }
}
